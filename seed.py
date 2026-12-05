# seed.py — sample data so you can demo Person 3's module immediately.
# Run:  python seed.py      (adds missing sample data without deleting records)
from datetime import date, datetime, timedelta

from app import app
from extensions import db
from models import (ROLE_ADMIN, ROLE_GUARD, ROLE_RESIDENT, ROLE_STAFF, Bill, BillItem,
                    Complaint, ComplaintCategory, ComplaintStatus, ComplaintUpdate,
                    Flat, ItemType, StaffAssignment, User)

with app.app_context():
    db.create_all()

    flats = {}
    for number in ["A-101", "A-102", "B-201", "B-202"]:
        flat = db.session.execute(
            db.select(Flat).filter_by(number=number)
        ).scalar_one_or_none()
        if flat is None:
            flat = Flat(number=number)
            db.session.add(flat)
        flats[number] = flat
    db.session.flush()

    def user(name, email, role, flat=None):
        existing = db.session.execute(
            db.select(User).filter_by(email=email)
        ).scalar_one_or_none()
        if existing:
            return existing
        u = User(name=name, email=email, role=role, flat=flat)
        u.set_password("password")
        db.session.add(u)
        return u

    user("Asha Admin", "admin@ams.test", ROLE_ADMIN)
    user("Riya Resident", "riya@ams.test", ROLE_RESIDENT, flats["A-101"])
    user("Karan Resident", "karan@ams.test", ROLE_RESIDENT, flats["A-102"])
    user("Prakash Plumber", "plumber@ams.test", ROLE_STAFF)
    user("Elina Electrician", "electrician@ams.test", ROLE_STAFF)
    user("Gopal Guard", "guard@ams.test", ROLE_GUARD)

    for name in ["Plumbing", "Electrical", "Carpentry", "Cleaning", "Other"]:
        category = db.session.execute(
            db.select(ComplaintCategory).filter_by(name=name)
        ).scalar_one_or_none()
        if category is None:
            db.session.add(ComplaintCategory(name=name))

    last_month = (date.today().replace(day=1) - timedelta(days=1))
    billing_month = last_month.strftime("%Y-%m")
    old = db.session.execute(
        db.select(Bill).filter_by(flat_id=flats["A-101"].id, billing_month=billing_month)
    ).scalar_one_or_none()
    if old is None:
        old = Bill(flat=flats["A-101"], billing_month=billing_month,
                   due_date=last_month.replace(day=10))
        old.items += [BillItem(item_type=ItemType.MAINTENANCE, description="Monthly maintenance",
                               amount_paise=2500_00),
                      BillItem(item_type=ItemType.WATER, description="Water charges",
                               amount_paise=350_00)]
        db.session.add(old)

    db.session.flush()
    admin = db.session.execute(
        db.select(User).filter_by(email="admin@ams.test")
    ).scalar_one()
    categories = db.session.execute(
        db.select(ComplaintCategory).order_by(ComplaintCategory.id)
    ).scalars().all()
    staff_members = db.session.execute(
        db.select(User).where(User.role == ROLE_STAFF).order_by(User.id)
    ).scalars().all()
    flat_numbers = list(flats)

    for index, staff in enumerate(staff_members):
        title = f"Sample completed maintenance job for {staff.name}"
        exists = db.session.execute(
            db.select(Complaint.id)
            .join(StaffAssignment)
            .where(Complaint.title == title, StaffAssignment.staff_id == staff.id)
        ).scalar_one_or_none()
        if exists is not None:
            continue

        complaint = Complaint(
            title=title,
            description="Sample maintenance work completed and checked by the assigned staff member.",
            status=ComplaintStatus.FIXED,
            category_id=categories[index % len(categories)].id,
            flat_id=flats[flat_numbers[index % len(flat_numbers)]].id,
            raised_by_id=admin.id,
            resolved_at=datetime.now(),
        )
        db.session.add(complaint)
        db.session.flush()
        db.session.add(StaffAssignment(
            complaint_id=complaint.id,
            staff_id=staff.id,
            assigned_by_id=admin.id,
            note="Sample completed job",
        ))
        db.session.add(ComplaintUpdate(
            complaint_id=complaint.id,
            author_id=staff.id,
            status=ComplaintStatus.FIXED,
            message="Job completed: Sample maintenance work completed and checked.",
        ))

    db.session.commit()
    print("Added missing demo data. Existing records and passwords were preserved.")
    print("New demo accounts use password: password")
    print("  admin@ams.test | riya@ams.test | karan@ams.test")
    print("  plumber@ams.test | electrician@ams.test | guard@ams.test")
# Running this adds sample users, flats, complaint categories, and a bill for demonstration.