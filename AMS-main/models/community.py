from datetime import date

from extensions import db


class VisitorCount(db.Model):
    __tablename__ = "visitor_counts"

    id = db.Column(db.Integer, primary_key=True)
    visit_date = db.Column(db.Date, nullable=False, unique=True)
    count = db.Column(db.Integer, nullable=False, default=0)


class CommunityEvent(db.Model):
    __tablename__ = "community_events"

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(150), nullable=False)
    details = db.Column(db.Text, nullable=False)
    event_date = db.Column(db.Date, nullable=False, index=True)


class CommunityStall(db.Model):
    __tablename__ = "community_stalls"
    __table_args__ = (
        db.CheckConstraint("end_date >= start_date", name="ck_stall_date_range"),
    )

    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(150), nullable=False)
    details = db.Column(db.Text, nullable=False)
    start_date = db.Column(db.Date, nullable=False, index=True)
    end_date = db.Column(db.Date, nullable=False, index=True)


class ApartmentSettings(db.Model):
    __tablename__ = "apartment_settings"

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(80), nullable=False)
