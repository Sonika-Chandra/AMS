from datetime import datetime, timezone

from extensions import db


def utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


class Visitor(db.Model):
    __tablename__ = "visitors"

    id = db.Column(db.Integer, primary_key=True)
    visitor_name = db.Column(db.String(100), nullable=False)
    phone = db.Column(db.String(30))
    flat_id = db.Column(db.Integer, db.ForeignKey("flats.id"), nullable=False)
    invited_by_user_id = db.Column(db.Integer, db.ForeignKey("users.id"))
    purpose = db.Column(db.String(150), nullable=False)
    expected_at = db.Column(db.DateTime)
    approval_status = db.Column(db.String(20), nullable=False)

    flat = db.relationship("Flat")


class GateLog(db.Model):
    """One actual visit, with entry and optional exit timestamps in UTC."""

    __tablename__ = "gate_logs"
    __table_args__ = (db.UniqueConstraint("visitor_id"),)

    id = db.Column(db.Integer, primary_key=True)
    visitor_id = db.Column(db.Integer, db.ForeignKey("visitors.id"), nullable=False)
    check_in_at = db.Column(db.DateTime, nullable=False, default=utc_now, index=True)
    check_out_at = db.Column(db.DateTime)
    checked_in_by_user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    checked_out_by_user_id = db.Column(db.Integer, db.ForeignKey("users.id"))

    visitor = db.relationship("Visitor")


class VisitorPermission(db.Model):
    """A guard's entry decision for an expected visitor or walk-in."""

    __tablename__ = "visitor_permissions"
    __table_args__ = (db.CheckConstraint("decision IN ('Granted', 'Denied')",
                                         name="ck_visitor_permission_decision"),)

    visitor_id = db.Column(db.Integer, db.ForeignKey("visitors.id"), primary_key=True)
    guard_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    decision = db.Column(db.String(12), nullable=False)
    decided_at = db.Column(db.DateTime, nullable=False, default=utc_now)


class VisitorApproval(db.Model):
    """A resident decision requested by a guard for a walk-in."""

    __tablename__ = "visitor_approvals"

    visitor_id = db.Column(db.Integer, db.ForeignKey("visitors.id"), primary_key=True)
    requested_by_user_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    requested_at = db.Column(db.DateTime, nullable=False, default=utc_now)
    category = db.Column(db.String(20), nullable=False)
    photo = db.deferred(db.Column(db.LargeBinary))
    decision = db.Column(db.String(10), nullable=False, default="Pending")
    decided_by_user_id = db.Column(db.Integer, db.ForeignKey("users.id"))
    decided_at = db.Column(db.DateTime)
    passcode = db.Column(db.String(8))
    pass_expires_at = db.Column(db.DateTime)
