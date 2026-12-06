# maintenance/staff.py — PERSON 3: staff dashboard and maintenance board contact.
#
#   URL                                          Who
#   /maintenance/staff/dashboard                 staff   — their own dashboard
#   /maintenance/staff/availability   (POST)     staff   — set Available / Unavailable
#   /maintenance/board-contact        (POST)     admin   — maintenance board contact
import re
from datetime import datetime

from flask import flash, redirect, render_template, request, url_for
from flask_login import current_user
from sqlalchemy import inspect, text

from auth.decorators import role_required
from extensions import db
from maintenance import bp
from models import ROLE_ADMIN, ROLE_STAFF, Complaint, ComplaintStatus, StaffAssignment
from models.staff import AVAILABILITY_CHOICES, MaintenanceContact

PHONE_RE = re.compile(r"^\+?[0-9][0-9 \-]{6,18}$")


def clean_phone(raw):
    """'' -> None; a valid number -> itself; anything else -> ValueError."""
    raw = " ".join((raw or "").split())
    if not raw:
        return None
    if not PHONE_RE.match(raw):
        raise ValueError("Enter a valid phone number, e.g. +91 98450 12345")
    return raw


# ---------------------------------------------------------------- small upgrades
_schema_checked = False


@bp.before_app_request
def upgrade_and_route_staff():
    """Runs before every request.
    1. Once per app start: add the new complaints.contact_phone column if this
       database was created before it existed (create_all() only creates NEW
       tables, it never adds columns to old ones).
    2. Staff who open the home page land on their own dashboard."""
    global _schema_checked
    if not _schema_checked:
        columns = {c["name"] for c in inspect(db.engine).get_columns("complaints")}
        if "contact_phone" not in columns:
            with db.engine.begin() as conn:
                conn.execute(text("ALTER TABLE complaints ADD COLUMN contact_phone VARCHAR(20)"))
        _schema_checked = True

    if (request.endpoint == "index" and current_user.is_authenticated
            and current_user.role == ROLE_STAFF):
        return redirect(url_for("maintenance.staff_dashboard"))


@bp.app_template_global()
def maintenance_contact():
    """Usable in any template: {% set c = maintenance_contact() %}"""
    return db.session.get(MaintenanceContact, 1)


# ---------------------------------------------------------------- staff dashboard
def my_open_jobs(staff):
    """Complaints currently assigned to this staff member and not yet Fixed."""
    candidates = db.session.execute(
        db.select(Complaint).join(StaffAssignment)
        .where(StaffAssignment.staff_id == staff.id, Complaint.status != ComplaintStatus.FIXED)
        .order_by(Complaint.created_at).distinct()
    ).scalars().all()
    # "Assigned to me" means the LATEST assignment, not any past one.
    return [c for c in candidates if c.assigned_staff and c.assigned_staff.id == staff.id]


@bp.route("/staff/dashboard")
@role_required(ROLE_STAFF)
def staff_dashboard():
    jobs = my_open_jobs(current_user)
    working = [c for c in jobs if c.status == ComplaintStatus.WORKING]
    waiting = [c for c in jobs if c.status == ComplaintStatus.PENDING]

    month_start = datetime.now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    fixed_this_month = sum(
        1 for c in db.session.execute(
            db.select(Complaint).join(StaffAssignment)
            .where(StaffAssignment.staff_id == current_user.id,
                   Complaint.status == ComplaintStatus.FIXED,
                   Complaint.resolved_at >= month_start).distinct()
        ).scalars()
        if c.assigned_staff and c.assigned_staff.id == current_user.id
    )

    return render_template("maintenance/staff_dashboard.html",
                           working=working, waiting=waiting,
                           fixed_this_month=fixed_this_month,
                           contact=maintenance_contact(),
                           choices=AVAILABILITY_CHOICES)


@bp.route("/staff/availability", methods=["POST"])
@role_required(ROLE_STAFF)
def staff_availability():
    status = request.form.get("availability", "")
    if status not in AVAILABILITY_CHOICES:
        flash("Choose Available or Unavailable.", "danger")
    else:
        current_user.availability_status = status
        db.session.commit()
        flash(f"You're now shown as {status}.", "success")
    return redirect(url_for("maintenance.staff_dashboard"))


# ---------------------------------------------------------------- admin: board contact
@bp.route("/board-contact", methods=["POST"])
@role_required(ROLE_ADMIN)
def board_contact_update():
    name = " ".join(request.form.get("name", "").split())[:100]
    email = request.form.get("email", "").strip()[:120]
    try:
        phone = clean_phone(request.form.get("phone"))
    except ValueError as e:
        flash(str(e), "danger")
        return redirect(url_for("index"))
    if email and ("@" not in email or " " in email):
        flash("Enter a valid email address.", "danger")
        return redirect(url_for("index"))
    if not (name or phone or email):
        flash("Enter at least a name, phone or email.", "danger")
        return redirect(url_for("index"))

    contact = db.session.get(MaintenanceContact, 1) or MaintenanceContact(id=1)
    contact.name, contact.phone, contact.email = name or None, phone, email or None
    db.session.add(contact)
    db.session.commit()
    flash("Maintenance board contact saved.", "success")
    return redirect(url_for("index"))
