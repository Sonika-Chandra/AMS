from extensions import db
from models.gate import utc_now


class PatrolLog(db.Model):
    __tablename__ = "patrol_logs"

    id = db.Column(db.Integer, primary_key=True)
    guard_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    logged_at = db.Column(db.DateTime, nullable=False, default=utc_now)
    kind = db.Column(db.String(24), nullable=False)
    location = db.Column(db.String(120), nullable=False)
    notes = db.Column(db.String(1200), nullable=False)

    guard = db.relationship("User")


class EmergencyIncident(db.Model):
    __tablename__ = "emergency_incidents"

    id = db.Column(db.Integer, primary_key=True)
    reported_by_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    reported_at = db.Column(db.DateTime, nullable=False, default=utc_now)
    kind = db.Column(db.String(24), nullable=False)
    location = db.Column(db.String(120), nullable=False)
    details = db.Column(db.String(1200), nullable=False)
    status = db.Column(db.String(15), nullable=False, default="Open")
    response_notes = db.Column(db.String(1200))
    response_at = db.Column(db.DateTime)
    resolved_at = db.Column(db.DateTime)
    resolution_notes = db.Column(db.String(1200))

    reported_by = db.relationship("User")
