# models/staff.py — PERSON 3: staff dashboard support.
#
# One NEW table (db.create_all() creates it automatically on an existing
# database, so nobody's data is touched):
#   maintenance_contacts  — the apartment's maintenance board contact (one row)
#
# Staff availability uses the existing users.availability_status column.
from datetime import datetime

from extensions import db

AVAILABLE = "Available"
UNAVAILABLE = "Unavailable"
AVAILABILITY_CHOICES = [AVAILABLE, UNAVAILABLE]


class MaintenanceContact(db.Model):
    """The maintenance board's contact details. Only one row (id=1)."""
    __tablename__ = "maintenance_contacts"
    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(100))
    phone = db.Column(db.String(20))
    email = db.Column(db.String(120))
    updated_at = db.Column(db.DateTime, default=datetime.now, onupdate=datetime.now)
