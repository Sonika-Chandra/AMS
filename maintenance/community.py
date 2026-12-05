from datetime import date, datetime, timedelta
from hmac import compare_digest
from secrets import token_hex

from flask import abort, jsonify, render_template, request, session
from flask_login import current_user, login_required
from sqlalchemy import func

from auth.decorators import role_required
from extensions import db
from maintenance import bp
from models import CommunityEvent, CommunityStall, ROLE_ADMIN, VisitorCount

STATS_CSRF_SESSION_KEY = "community_stats_csrf"


def verify_stats_csrf():
    token = session.get(STATS_CSRF_SESSION_KEY)
    provided = request.headers.get("X-CSRF-Token", "")
    if not token or not compare_digest(token, provided):
        abort(403)


def increment_visitor_count(day):
    record = db.session.execute(
        db.select(VisitorCount).where(VisitorCount.visit_date == day)
    ).scalar_one_or_none()
    if record:
        record.count += 1
    else:
        db.session.add(VisitorCount(visit_date=day, count=1))
    db.session.commit()


@bp.route("/community-stats")
@login_required
def community_stats():
    increment_visitor_count(date.today())
    if current_user.role == ROLE_ADMIN:
        session.setdefault(STATS_CSRF_SESSION_KEY, token_hex(32))
    return render_template("community_stats.html", today=date.today())


@bp.route("/community-stats/summary")
@login_required
def community_stats_summary():
    try:
        day = datetime.strptime(request.args.get("day", ""), "%Y-%m-%d").date()
    except ValueError:
        day = date.today()

    try:
        year = int(request.args.get("year", str(day.year)))
        if year < 1 or year > 9998:
            raise ValueError
    except (TypeError, ValueError):
        year = day.year

    monthly_counts = []
    for month in range(1, 13):
        start = date(year, month, 1)
        if month == 12:
            end = date(year + 1, 1, 1)
        else:
            end = date(year, month + 1, 1)
        total = db.session.execute(
            db.select(func.coalesce(func.sum(VisitorCount.count), 0)).where(
                VisitorCount.visit_date >= start,
                VisitorCount.visit_date < end,
            )
        ).scalar()
        monthly_counts.append(int(total or 0))

    daily_record = db.session.execute(
        db.select(VisitorCount).where(VisitorCount.visit_date == day)
    ).scalar_one_or_none()

    today = date.today()
    upcoming_through = today + timedelta(days=7)
    events = db.session.scalars(
        db.select(CommunityEvent)
        .where(CommunityEvent.event_date <= today)
        .order_by(CommunityEvent.event_date.desc(), CommunityEvent.id.desc())
        .limit(100)
    ).all()
    available_stalls = db.session.scalars(
        db.select(CommunityStall)
        .where(CommunityStall.start_date <= today, CommunityStall.end_date >= today)
        .order_by(CommunityStall.start_date, CommunityStall.title)
        .limit(100)
    ).all()
    upcoming_stalls = db.session.scalars(
        db.select(CommunityStall)
        .where(
            CommunityStall.start_date > today,
            CommunityStall.start_date <= upcoming_through,
            CommunityStall.end_date >= today,
        )
        .order_by(CommunityStall.start_date, CommunityStall.title)
        .limit(100)
    ).all()

    return jsonify({
        "day": day.isoformat(),
        "year": year,
        "daily_count": daily_record.count if daily_record else 0,
        "monthly_counts": monthly_counts,
        "can_manage": current_user.role == ROLE_ADMIN,
        "csrf_token": (
            session.get(STATS_CSRF_SESSION_KEY)
            if current_user.role == ROLE_ADMIN else None
        ),
        "events": [{
            "title": event.title,
            "details": event.details,
            "event_date": event.event_date.isoformat(),
        } for event in events],
        "available_stalls": [{
            "title": stall.title,
            "details": stall.details,
            "start_date": stall.start_date.isoformat(),
            "end_date": stall.end_date.isoformat(),
        } for stall in available_stalls],
        "upcoming_stalls": [{
            "title": stall.title,
            "details": stall.details,
            "start_date": stall.start_date.isoformat(),
            "end_date": stall.end_date.isoformat(),
        } for stall in upcoming_stalls],
    })


@bp.post("/community-stats/events")
@role_required(ROLE_ADMIN)
def create_community_event():
    verify_stats_csrf()
    title = request.form.get("title", "").strip()
    details = request.form.get("details", "").strip()
    try:
        event_date = date.fromisoformat(request.form.get("event_date", ""))
    except ValueError:
        return jsonify(error="Choose a valid event date."), 400

    if not 1 <= len(title) <= 150 or not 1 <= len(details) <= 10000:
        return jsonify(error="Enter a title up to 150 characters and details up to 10,000."), 400
    if event_date > date.today():
        return jsonify(error="The event date cannot be in the future."), 400

    db.session.add(CommunityEvent(title=title, details=details, event_date=event_date))
    db.session.commit()
    return jsonify(created=True), 201


@bp.post("/community-stats/stalls")
@role_required(ROLE_ADMIN)
def create_community_stall():
    verify_stats_csrf()
    title = request.form.get("title", "").strip()
    details = request.form.get("details", "").strip()
    try:
        start_date = date.fromisoformat(request.form.get("start_date", ""))
        end_date = date.fromisoformat(request.form.get("end_date", ""))
    except ValueError:
        return jsonify(error="Choose valid start and end dates."), 400

    if not 1 <= len(title) <= 150 or not 1 <= len(details) <= 10000:
        return jsonify(error="Enter a title up to 150 characters and details up to 10,000."), 400
    if start_date < date.today():
        return jsonify(error="The stall start date cannot be in the past."), 400
    if end_date < start_date:
        return jsonify(error="The end date must be on or after the start date."), 400

    db.session.add(CommunityStall(
        title=title, details=details, start_date=start_date, end_date=end_date
    ))
    db.session.commit()
    return jsonify(created=True), 201
