from datetime import date, datetime, time, timedelta, timezone
from hmac import compare_digest
from pathlib import Path
from secrets import token_hex

from flask import Blueprint, abort, flash, jsonify, redirect, request, send_from_directory, session, url_for
from flask_login import current_user, login_required

from auth.decorators import role_required
from extensions import db
from models import Bill, BillItem, BillStatus, Complaint, ComplaintStatus, Flat, Payment
from models import ROLE_ADMIN, ROLE_GUARD, ROLE_RESIDENT
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.exc import IntegrityError
from models.community import ApartmentSettings
from models.gate import GateLog, Visitor, utc_now

bp = Blueprint("operations", __name__)
IST = timezone(timedelta(hours=5, minutes=30))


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
    return send_from_directory(Path(bp.root_path) / "frontend", "gate_check_in.html")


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


@bp.get("/gate/check-in/data")
@role_required(ROLE_GUARD)
def check_in_data():
    flats = db.session.scalars(db.select(Flat).where(Flat.is_active).order_by(Flat.number))
    expected = db.session.scalars(
        db.select(Visitor).join(Flat).outerjoin(GateLog)
        .where(Visitor.approval_status == "Approved", Flat.is_active, GateLog.id.is_(None))
        .order_by(Visitor.id.desc())
    )
    inside = db.session.scalars(db.select(GateLog).where(GateLog.check_out_at.is_(None))
                                .order_by(GateLog.check_in_at.desc()))
    return jsonify(
        csrf_token=visit_token(),
        flats=[{"id": flat.id, "number": flat.number} for flat in flats],
        expected=[{"id": visitor.id, "name": visitor.visitor_name, "flat": visitor.flat.number}
                  for visitor in expected],
        inside=[{"id": log.id, "name": log.visitor.visitor_name, "flat": log.visitor.flat.number}
                for log in inside],
    )


@bp.post("/gate/check-in/data")
@role_required(ROLE_GUARD)
def check_in():
    verify_visit_token()
    if request.form.get("visitor_id"):
        visitor_id = request.form.get("visitor_id", type=int)
        visitor = db.session.get(Visitor, visitor_id) if visitor_id else None
        if not visitor or visitor.approval_status != "Approved" or not visitor.flat.is_active:
            return jsonify(error="Choose an approved visitor."), 400
    else:
        name, purpose = visitor_fields()
        flat_id = request.form.get("flat_id", type=int)
        flat = db.session.get(Flat, flat_id) if flat_id else None
        if not 1 <= len(name) <= 100 or not 1 <= len(purpose) <= 150 or not flat or not flat.is_active:
            return jsonify(error="Enter a visitor name, purpose and active flat."), 400
        visitor = Visitor(visitor_name=name, purpose=purpose, flat_id=flat.id,
                          approval_status="Walk-in")
        db.session.add(visitor)
        db.session.flush()
    db.session.add(GateLog(visitor_id=visitor.id, checked_in_by_user_id=current_user.id))
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify(error="That visitor has already been checked in."), 409
    return jsonify(saved=True), 201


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
