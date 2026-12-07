# Import every model here so db.create_all() knows about all tables.
from models.user import User, Flat, ROLE_RESIDENT, ROLE_GUARD, ROLE_ADMIN, ROLE_STAFF  # noqa: F401
from models.complaint import (  # noqa: F401
    Complaint, ComplaintCategory, StaffAssignment, ComplaintUpdate, ComplaintStatus,
)
from models.billing import Bill, BillItem, Payment, Receipt, BillStatus, ItemType  # noqa: F401
from models.community import CommunityEvent, CommunityStall, VisitorCount  # noqa: F401
from community_notice import CommunityAnnouncement, CommunityAttachment  # noqa: F401

from models.gate import GateLog, Visitor, VisitorApproval, VisitorPermission  # noqa: F401
from models.staff import MaintenanceContact  # noqa: F401  (Person 3: staff dashboard)
from models.guard import EmergencyIncident, PatrolLog  # noqa: F401
