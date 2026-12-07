from datetime import date, datetime, time, timedelta, timezone
from hmac import compare_digest
from io import BytesIO
from pathlib import Path
from secrets import randbelow, token_hex

from flask import (
    Blueprint, abort, flash, jsonify, redirect, render_template, request, send_file,
    send_from_directory, session, url_for,
)
from PIL import Image, ImageOps
from flask_login import current_user, login_required

from auth.decorators import role_required
from extensions import db
from models import Bill, BillItem, BillStatus, Complaint, ComplaintStatus, EmergencyIncident, Flat, PatrolLog, Payment, User
from models import ROLE_ADMIN, ROLE_GUARD, ROLE_RESIDENT
from sqlalchemy.dialects.sqlite import insert
from models.community import ApartmentSettings
from models.gate import GateLog, Visitor, VisitorApproval, VisitorPermission, utc_now

bp = Blueprint("operations", __name__)
IST = timezone(timedelta(hours=5, minutes=30))
VISITOR_CATEGORIES = ("Guest", "Delivery", "Service", "Other")
PASS_DURATION = timedelta(minutes=30)


DEFAULT_APARTMENT_NAME = "ABC Apartments"
APARTMENT_NAME_TOKEN = "apartment_name_csrf"


def apartment_name():
    settings = db.session.get(ApartmentSettings, 1)
    return settings.name if settings else DEFAULT_APARTMENT_NAME


@bp.app_context_processor
def apartment_brand():
    context = {"apartment_name": apartment_name()}
    if request.endpoint == "index" and current_user.is_authenticated and current_user.role == ROLE_ADMIN:
        if APARTMENT_NAME_TOKEN not in session:
            session[APARTMENT_NAME_TOKEN] = token_hex(32)
        context["apartment_name_csrf"] = session[APARTMENT_NAME_TOKEN]
    return context


@bp.get("/apartment/name")
@login_required
def apartment_name_data():
    return jsonify(name=apartment_name())


@bp.post("/admin/apartment/name")
@role_required(ROLE_ADMIN)
def update_apartment_name():
    token = session.get(APARTMENT_NAME_TOKEN)
    supplied = request.form.get("csrf_token", "")
    if not token or not compare_digest(token.encode(), supplied.encode()):
        abort(403)

    name = " ".join(request.form.get("apartment_name", "").split())
    if not 1 <= len(name) <= 80:
        flash("Enter an apartment name between 1 and 80 characters.", "warning")
        return redirect(url_for("index"))

    statement = insert(ApartmentSettings).values(id=1, name=name)
    db.session.execute(statement.on_conflict_do_update(
        index_elements=[ApartmentSettings.id], set_={"name": name}
    ))
    db.session.commit()
    flash("Apartment name updated.", "success")
    return redirect(url_for("index"))


def local_today():
    return datetime.now(IST).date()


def utc_start(day):
    return datetime.combine(day, time.min, IST).astimezone(timezone.utc).replace(tzinfo=None)


def visit_count(start, end):
    return db.session.scalar(db.select(db.func.count(GateLog.id)).where(
        GateLog.check_in_at >= utc_start(start), GateLog.check_in_at < utc_start(end),
    ))


def collections_by_purpose():
    paid_bills = db.select(Payment.bill_id).distinct()
    rows = db.session.execute(db.select(BillItem.item_type, db.func.sum(BillItem.amount_paise))
                              .where(BillItem.bill_id.in_(paid_bills))
                              .group_by(BillItem.item_type).order_by(BillItem.item_type))
    return [{"purpose": purpose, "amount_paise": amount} for purpose, amount in rows]


@bp.errorhandler(413)
def gate_upload_too_large(_error):
    return jsonify(error="Choose a smaller photograph. The upload limit is 5 MB."), 413


@bp.after_request
def private_response(response):
    response.cache_control.no_store = True
    return response


@bp.get("/admin/dashboard")
@role_required(ROLE_ADMIN)
def dashboard():
    return redirect(url_for("index"))


@bp.get("/admin/dashboard/data")
@role_required(ROLE_ADMIN)
def dashboard_data():
    try:
        day = date.fromisoformat(request.args.get("day", local_today().isoformat()))
        next_day = day + timedelta(days=1)
        utc_start(day)
    except (ValueError, OverflowError):
        return jsonify(error="Choose a valid visitor date."), 400

    outstanding = db.func.coalesce(db.func.sum(BillItem.amount_paise), 0)
    unpaid = db.session.execute(
        db.select(Flat.number, db.func.count(db.distinct(Bill.id)), outstanding, db.func.min(Bill.due_date))
        .join(Bill, Bill.flat_id == Flat.id)
        .outerjoin(BillItem, BillItem.bill_id == Bill.id)
        .where(Bill.status == BillStatus.UNPAID)
        .group_by(Flat.id, Flat.number).order_by(Flat.number)
    )
    unpaid_flats = [{"flat": flat, "bills": bills, "amount_paise": amount,
                     "oldest_due_date": due.isoformat()} for flat, bills, amount, due in unpaid]
    statuses = dict(db.session.execute(
        db.select(Complaint.status, db.func.count(Complaint.id)).group_by(Complaint.status)
    ).all())
    complaints = db.session.execute(
        db.select(Complaint.title, Flat.number, Complaint.status)
        .join(Flat, Flat.id == Complaint.flat_id)
        .where(Complaint.status.in_([ComplaintStatus.PENDING, ComplaintStatus.WORKING]))
        .order_by(Complaint.id.desc())
    )
    return jsonify(
        day=day.isoformat(), daily_count=visit_count(day, next_day),
        bill_count=db.session.scalar(db.select(db.func.count(Bill.id))),
        billed_paise=db.session.scalar(db.select(db.func.coalesce(db.func.sum(BillItem.amount_paise), 0))),
        collected_paise=db.session.scalar(db.select(db.func.coalesce(db.func.sum(Payment.amount_paise), 0))),
        unpaid_flats=unpaid_flats,
        complaint_statuses=[{"status": status, "count": statuses.get(status, 0)} for status in ComplaintStatus.ALL],
        unresolved=[{"title": title, "flat": flat, "status": status} for title, flat, status in complaints],
    )


@bp.get("/gate/check-in")
@role_required(ROLE_GUARD)
def check_in_page():
    return render_template("guard/visitors.html")


def visit_token():
    if "gate_csrf" not in session:
        session["gate_csrf"] = token_hex(32)
    return session["gate_csrf"]


def verify_visit_token():
    token = session.get("gate_csrf")
    supplied = request.headers.get("X-CSRF-Token", "")
    if not token or not compare_digest(token.encode(), supplied.encode()):
        abort(403)


def visitor_fields():
    return tuple(request.form.get(key, "").strip() for key in ("visitor_name", "purpose"))


def utc_iso(timestamp):
    return timestamp.replace(tzinfo=timezone.utc).isoformat() if timestamp else None


def gate_queue():
    return (
        db.select(Visitor, Flat.number)
        .join(Flat, Flat.id == Visitor.flat_id)
        .outerjoin(GateLog, GateLog.visitor_id == Visitor.id)
        .outerjoin(VisitorApproval, VisitorApproval.visitor_id == Visitor.id)
        .where(Visitor.approval_status.in_(("Approved", "Walk-in")),
               VisitorApproval.visitor_id.is_(None),
               Flat.is_active, GateLog.id.is_(None))
    )


def occupied_flats():
    return db.select(Flat).where(
        Flat.is_active,
        Flat.residents.any(db.and_(User.role == ROLE_RESIDENT, User.is_active)),
    )


def walk_in_requests():
    return (
        db.select(Visitor, Flat.number, VisitorApproval, VisitorApproval.photo.is_not(None))
        .join(Flat, Flat.id == Visitor.flat_id)
        .join(VisitorApproval, VisitorApproval.visitor_id == Visitor.id)
        .outerjoin(GateLog, GateLog.visitor_id == Visitor.id)
        .where(Flat.is_active, GateLog.id.is_(None))
        .order_by(Visitor.id.desc())
    )


def serialize_walk_in(visitor, flat, approval, has_photo, *, show_pass=False):
    code = None
    if show_pass and approval.pass_expires_at and approval.pass_expires_at > utc_now():
        code = approval.passcode
    return {
        "id": visitor.id, "name": visitor.visitor_name, "flat": flat,
        "purpose": visitor.purpose, "category": approval.category,
        "source": "Resident invite" if visitor.invited_by_user_id else "Walk-in",
        "resident_decision": approval.decision,
        "requested_at": utc_iso(approval.requested_at),
        "photo_url": url_for(".visitor_photo", visitor_id=visitor.id) if has_photo else None,
        "passcode": code,
        "pass_expires_at": utc_iso(approval.pass_expires_at) if code else None,
    }


def read_visitor_photo(upload):
    if not upload or not upload.filename:
        return None
    with Image.open(upload.stream, formats=("JPEG", "PNG", "WEBP")) as photo:
        if photo.width * photo.height > 20_000_000:
            raise ValueError("Photo dimensions are too large.")
        photo = ImageOps.exif_transpose(photo).convert("RGB")
        photo.thumbnail((1600, 1600))
        output = BytesIO()
        photo.save(output, "JPEG", quality=85)
        return output.getvalue()


def new_visitor_pass(now):
    return {
        "passcode": f"{randbelow(100_000_000):08d}",
        "pass_expires_at": now + PASS_DURATION,
    }


@bp.get("/gate/check-in/data")
@role_required(ROLE_GUARD)
def check_in_data():
    flats = db.session.scalars(occupied_flats().order_by(Flat.number))
    waiting = db.session.execute(gate_queue().order_by(Visitor.id.desc()))
    expected = [
        {"id": visitor.id, "name": visitor.visitor_name, "flat": flat, "purpose": visitor.purpose,
         "expected_at": utc_iso(visitor.expected_at), "permission": "Approval not requested",
         "source": "Walk-in" if visitor.approval_status == "Walk-in" else "Resident invite"}
        for visitor, flat in waiting
    ]
    active_walk_ins = walk_in_requests().where(VisitorApproval.decision != "Rejected")
    rejected_walk_ins = walk_in_requests().where(VisitorApproval.decision == "Rejected").limit(25)
    for query in (active_walk_ins, rejected_walk_ins):
        expected.extend(serialize_walk_in(*row, show_pass=True) for row in db.session.execute(query))
    expected.sort(key=lambda record: record["id"], reverse=True)
    inside = db.session.execute(
        db.select(GateLog, Visitor.visitor_name, Flat.number)
        .join(Visitor, Visitor.id == GateLog.visitor_id)
        .join(Flat, Flat.id == Visitor.flat_id)
        .where(GateLog.check_out_at.is_(None)).order_by(GateLog.check_in_at.desc())
    )
    today = local_today()
    return jsonify(
        csrf_token=visit_token(),
        flats=[{"id": flat.id, "number": flat.number} for flat in flats],
        expected=expected,
        checked_in_today=visit_count(today, today + timedelta(days=1)),
        inside=[{"id": log.id, "name": name, "flat": flat, "check_in_at": utc_iso(log.check_in_at)}
                for log, name, flat in inside],
    )


@bp.post("/gate/walk-ins")
@role_required(ROLE_GUARD)
def register_walk_in():
    verify_visit_token()
    name, purpose = visitor_fields()
    flat_id = request.form.get("flat_id", type=int)
    category = request.form.get("category")
    flat = None
    if flat_id is not None and 0 < flat_id <= 2**31 - 1:
        flat = db.session.scalar(occupied_flats().where(Flat.id == flat_id))
    if not (1 <= len(name) <= 100 and 1 <= len(purpose) <= 150
            and category in VISITOR_CATEGORIES and flat):
        return jsonify(error="Enter a visitor name, purpose, category and an occupied flat."), 400
    try:
        photo = read_visitor_photo(request.files.get("photo"))
    except (Image.DecompressionBombError, OSError, ValueError):
        return jsonify(error="Choose a valid JPEG, PNG or WebP photo up to 20 megapixels."), 400

    visitor = Visitor(visitor_name=name, purpose=purpose, flat_id=flat.id, approval_status="Walk-in")
    db.session.add(visitor)
    db.session.flush()
    db.session.add(VisitorApproval(
        visitor_id=visitor.id, requested_by_user_id=current_user.id, category=category, photo=photo,
    ))
    db.session.commit()
    return jsonify(saved=True, visitor_id=visitor.id), 201


@bp.get("/visitors/approvals")
@role_required(ROLE_RESIDENT)
def approvals_page():
    return send_from_directory(Path(bp.root_path) / "frontend", "visitor_approvals.html")


@bp.get("/visitors/approvals/data")
@role_required(ROLE_RESIDENT)
def approvals_data():
    query = walk_in_requests().where(
        Visitor.flat_id == current_user.flat_id, VisitorApproval.decision == "Pending",
    )
    requests = [serialize_walk_in(*row) for row in db.session.execute(query)]
    return jsonify(requests=requests, csrf_token=visit_token())


@bp.post("/visitors/approvals/<int:visitor_id>")
@role_required(ROLE_RESIDENT)
def decide_walk_in(visitor_id):
    verify_visit_token()
    decision = request.form.get("decision")
    if decision not in ("Accepted", "Rejected"):
        return jsonify(error="Choose Accept or Reject."), 400
    eligible = db.select(Visitor.id).join(Flat).where(
        Visitor.id == visitor_id, Visitor.flat_id == current_user.flat_id, Flat.is_active,
    ).exists()
    now = utc_now()
    changes = new_visitor_pass(now) if decision == "Accepted" else {}
    result = db.session.execute(db.update(VisitorApproval).where(
        VisitorApproval.visitor_id == visitor_id, VisitorApproval.decision == "Pending", eligible,
    ).values(decision=decision, decided_by_user_id=current_user.id, decided_at=now, **changes))
    if result.rowcount != 1:
        db.session.rollback()
        return jsonify(error="This request is unavailable or already decided."), 409
    db.session.commit()
    return jsonify(saved=True)


@bp.get("/visitors/<int:visitor_id>/photo")
@role_required(ROLE_GUARD, ROLE_RESIDENT)
def visitor_photo(visitor_id):
    query = db.select(VisitorApproval.photo).join(Visitor).where(
        VisitorApproval.visitor_id == visitor_id,
    )
    if current_user.role == ROLE_RESIDENT:
        query = query.where(Visitor.flat_id == current_user.flat_id)
    photo = db.session.scalar(query)
    if photo is None:
        abort(404)
    response = send_file(BytesIO(photo), mimetype="image/jpeg")
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@bp.post("/gate/visitors/<int:visitor_id>/renew-pass")
@role_required(ROLE_GUARD)
def renew_pass(visitor_id):
    verify_visit_token()
    now = utc_now()
    eligible = walk_in_requests().where(Visitor.id == visitor_id).exists()
    result = db.session.execute(db.update(VisitorApproval).where(
        VisitorApproval.visitor_id == visitor_id, VisitorApproval.decision == "Accepted",
        VisitorApproval.pass_expires_at <= now, eligible,
    ).values(**new_visitor_pass(now)))
    if result.rowcount != 1:
        db.session.rollback()
        return jsonify(error="Only expired passes for accepted visitors awaiting entry can be renewed."), 409
    db.session.commit()
    return jsonify(saved=True)


@bp.post("/gate/visitors/<int:visitor_id>/request-approval")
@role_required(ROLE_GUARD)
def request_visitor_approval(visitor_id):
    verify_visit_token()
    eligible = gate_queue().where(
        Visitor.id == visitor_id,
        Flat.id.in_(occupied_flats().with_only_columns(Flat.id)),
    )
    candidates = db.select(
        db.literal(visitor_id), db.literal(current_user.id),
        db.literal(utc_now(), type_=db.DateTime), db.literal("Guest"), db.literal("Pending"),
    ).where(eligible.exists())
    statement = insert(VisitorApproval).from_select(
        ["visitor_id", "requested_by_user_id", "requested_at", "category", "decision"], candidates,
    ).on_conflict_do_nothing(index_elements=[VisitorApproval.visitor_id])
    result = db.session.execute(statement)
    if result.rowcount != 1:
        db.session.rollback()
        return jsonify(error="Approval was already requested or this flat has no active resident."), 409
    db.session.commit()
    return jsonify(saved=True), 201


@bp.post("/gate/check-in/data")
@role_required(ROLE_GUARD)
def check_in():
    verify_visit_token()
    visitor_id = request.form.get("visitor_id", type=int)
    if visitor_id is None or not 0 < visitor_id <= 2**31 - 1:
        return jsonify(error="Select a visitor to check in."), 400
    code = request.form.get("passcode", "").strip()
    now = utc_now()
    approved_walk_in = walk_in_requests().where(
        Visitor.id == visitor_id, VisitorApproval.decision == "Accepted",
        VisitorApproval.pass_expires_at > now, VisitorApproval.passcode == code,
    ).exists()
    candidates = db.select(
        db.literal(visitor_id), db.literal(current_user.id),
        db.literal(now, type_=db.DateTime),
    ).where(approved_walk_in)
    statement = insert(GateLog).from_select(
        ["visitor_id", "checked_in_by_user_id", "check_in_at"], candidates,
    ).on_conflict_do_nothing(index_elements=[GateLog.visitor_id])
    result = db.session.execute(statement)
    if result.rowcount != 1:
        db.session.rollback()
        return jsonify(error="Check the approval and passcode, or refresh if the visitor has already entered."), 409
    db.session.execute(db.update(VisitorApproval).where(
        VisitorApproval.visitor_id == visitor_id,
    ).values(passcode=None, pass_expires_at=None))
    db.session.commit()
    return jsonify(saved=True), 201


@bp.get("/gate/history")
@role_required(ROLE_GUARD)
def gate_history():
    before = request.args.get("before", type=int)
    query = (
        db.select(GateLog, Visitor.visitor_name, Visitor.purpose, Flat.number,
                  VisitorPermission.decision, VisitorApproval.decision, VisitorApproval.category)
        .join(Visitor, Visitor.id == GateLog.visitor_id)
        .join(Flat, Flat.id == Visitor.flat_id)
        .outerjoin(VisitorPermission, VisitorPermission.visitor_id == Visitor.id)
        .outerjoin(VisitorApproval, VisitorApproval.visitor_id == Visitor.id)
    )
    query_text = request.args.get("q", "").strip()[:100]
    if query_text:
        query = query.where(db.or_(Visitor.visitor_name.icontains(query_text, autoescape=True),
                                   Flat.number.icontains(query_text, autoescape=True)))
    day_text = request.args.get("day", "")
    if day_text:
        try:
            start = date.fromisoformat(day_text)
            query = query.where(GateLog.check_in_at >= utc_start(start),
                                GateLog.check_in_at < utc_start(start + timedelta(days=1)))
        except (ValueError, OverflowError):
            return jsonify(error="Choose a valid visit date."), 400
    if before is not None:
        cursor = db.session.get(GateLog, before)
        if cursor is None:
            return jsonify(error="This history page is no longer available."), 400
        query = query.where(db.or_(GateLog.check_in_at < cursor.check_in_at,
            db.and_(GateLog.check_in_at == cursor.check_in_at, GateLog.id < cursor.id)))
    rows = db.session.execute(query.order_by(GateLog.check_in_at.desc(), GateLog.id.desc()).limit(26)).all()
    return jsonify(
        visits=[{"name": name, "purpose": purpose, "flat": flat, "check_in_at": utc_iso(log.check_in_at),
                 "check_out_at": utc_iso(log.check_out_at), "permission": resident or decision or "Legacy entry",
                 "category": category}
                for log, name, purpose, flat, decision, resident, category in rows[:25]],
        before=rows[24][0].id if len(rows) > 25 else None,
    )


@bp.post("/gate/check-out/<int:log_id>")
@role_required(ROLE_GUARD)
def check_out(log_id):
    verify_visit_token()
    result = db.session.execute(db.update(GateLog)
        .where(GateLog.id == log_id, GateLog.check_out_at.is_(None))
        .values(check_out_at=utc_now(), checked_out_by_user_id=current_user.id))
    if result.rowcount != 1:
        db.session.rollback()
        return jsonify(error="That visitor is no longer checked in."), 409
    db.session.commit()
    return jsonify(saved=True)


@bp.get("/visitors/invite")
@role_required(ROLE_RESIDENT)
def invite_page():
    return send_from_directory(Path(bp.root_path) / "frontend", "visitor_invite.html")


@bp.get("/visitors/invite/data")
@role_required(ROLE_RESIDENT)
def invite_data():
    return jsonify(csrf_token=visit_token())


@bp.post("/visitors/invite/data")
@role_required(ROLE_RESIDENT)
def invite():
    verify_visit_token()
    name, purpose = visitor_fields()
    phone = request.form.get("phone", "").strip()
    entered_time = request.form.get("expected_at", "")
    try:
        expected = datetime.fromisoformat(entered_time) if entered_time else None
        if expected is not None:
            if expected.tzinfo is not None:
                raise ValueError
            expected = expected.replace(tzinfo=IST).astimezone(timezone.utc).replace(tzinfo=None)
    except (ValueError, OverflowError):
        return jsonify(error="Choose a valid expected arrival time."), 400
    if not 1 <= len(name) <= 100 or not 1 <= len(purpose) <= 150 or len(phone) > 30:
        return jsonify(error="Enter a visitor name and purpose and check the phone length."), 400
    if not current_user.flat or not current_user.flat.is_active:
        return jsonify(error="Your account needs an active flat to invite a visitor."), 400
    db.session.add(Visitor(visitor_name=name, purpose=purpose, phone=phone or None,
                           expected_at=expected, flat_id=current_user.flat_id,
                           invited_by_user_id=current_user.id, approval_status="Approved"))
    db.session.commit()
    return jsonify(saved=True), 201


PATROL_TYPES = ("Patrol round", "Surveillance observation")
INCIDENT_TYPES = ("Medical", "Fire", "Security", "Utility", "Other")


def local_log_time(value):
    return value.replace(tzinfo=timezone.utc).astimezone(IST).strftime("%d %b %Y, %H:%M IST")


def verify_guard_log_form():
    token = session.get("gate_csrf", "")
    supplied = request.form.get("csrf_token", "")
    if not token or not compare_digest(token.encode(), supplied.encode()):
        abort(403)


def guard_log_fields(types):
    kind = request.form.get("kind", "")
    location = request.form.get("location", "").strip()
    notes = request.form.get("notes", "").strip()
    if kind not in types or not 1 <= len(location) <= 120 or not 1 <= len(notes) <= 1200:
        return None
    return kind, location, notes


@bp.route("/gate/patrols", methods=["GET", "POST"])
@role_required(ROLE_GUARD)
def patrols():
    if request.method == "POST":
        verify_guard_log_form()
        values = guard_log_fields(PATROL_TYPES)
        if values is None:
            flash("Choose a valid type and enter a location and notes.", "warning")
        else:
            kind, location, notes = values
            db.session.add(PatrolLog(kind=kind, location=location, notes=notes, guard_id=current_user.id))
            db.session.commit()
            flash("Patrol or observation recorded.", "success")
        return redirect(url_for(".patrols"))

    records = db.paginate(db.select(PatrolLog).order_by(PatrolLog.id.desc()),
                          per_page=20, error_out=False)
    return render_template("guard/patrols.html", records=records, types=PATROL_TYPES,
                           csrf_token=visit_token(), log_time=local_log_time)


@bp.route("/gate/emergencies", methods=["GET", "POST"])
@role_required(ROLE_GUARD)
def emergencies():
    if request.method == "POST":
        verify_guard_log_form()
        values = guard_log_fields(INCIDENT_TYPES)
        if values is None:
            flash("Choose a valid incident type and enter a location and description.", "warning")
        else:
            kind, location, details = values
            db.session.add(EmergencyIncident(kind=kind, location=location, details=details,
                                             reported_by_id=current_user.id))
            db.session.commit()
            flash("Emergency incident logged.", "success")
        return redirect(url_for(".emergencies"))

    records = db.paginate(
        db.select(EmergencyIncident).order_by(
            (EmergencyIncident.status == "Resolved"), EmergencyIncident.id.desc(),
        ),
        per_page=20, error_out=False,
    )
    return render_template("guard/emergencies.html", records=records, types=INCIDENT_TYPES,
                           csrf_token=visit_token(), log_time=local_log_time)


@bp.post("/gate/emergencies/<int:incident_id>/status")
@role_required(ROLE_GUARD)
def update_emergency(incident_id):
    verify_guard_log_form()
    action = request.form.get("action")
    notes = request.form.get("notes", "").strip()
    if not 1 <= len(notes) <= 1200:
        flash("Enter a short note describing the action taken.", "warning")
        return redirect(url_for(".emergencies"))

    now = utc_now()
    if action == "respond":
        allowed = ("Open",)
        changes = dict(status="Responding", response_notes=notes, response_at=now)
    elif action == "resolve":
        allowed = ("Open", "Responding")
        changes = dict(status="Resolved", resolution_notes=notes, resolved_at=now)
    else:
        abort(400)

    result = db.session.execute(db.update(EmergencyIncident).where(
        EmergencyIncident.id == incident_id, EmergencyIncident.status.in_(allowed),
    ).values(**changes))
    if result.rowcount == 1:
        db.session.commit()
        flash("Incident status updated.", "success")
    else:
        db.session.rollback()
        flash("The incident status has changed. Review the current record.", "warning")
    return redirect(url_for(".emergencies"))
