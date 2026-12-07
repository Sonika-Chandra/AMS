# AMS – Person 4 Admin Dashboard and Integration

Person 4 owns the admin overview and coordinates how the resident, gate, maintenance, and administration features share one Flask app, one login system, and one SQLite database.

## Run it

From the repository root in PowerShell, with the virtual environment active:

```powershell
python -m pip install -r requirements.txt
python app.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000). Flask uses `instance/uploads/ams.db` by default and creates missing tables when it starts. If you're starting a disposable demo from scratch and need sample accounts, run `python seed.py` before starting Flask. **Seeding drops and recreates the tables.** For an existing or supplied database, start Flask directly.

| Role | Demo email |
|---|---|
| Admin | `admin@ams.test` |
| Resident | `riya@ams.test` |
| Guard | `guard@ams.test` |
| Maintenance staff | `plumber@ams.test` |

The seeded accounts use `password` for local demos. In the optional Bengaluru merged dataset, `nh26-riya@ams.test` can view one demo flat's billing and helpdesk history.

## What Person 4 owns

| Area | Files and responsibilities |
|---|---|
| Shared application | `app.py` registers the blueprints. `config.py` holds the database and upload settings. `extensions.py` provides the shared SQLAlchemy and Flask-Login objects. |
| Accounts and roles | `auth/` provides login and role checks. `models/user.py` provides shared `User` and `Flat` models. Keep `User.role`, `User.flat_id`, and `Flat.number` compatible with the maintenance routes. |
| Admin dashboard | `operations.py`, `frontend/admin_dashboard.html`, and `static/js/operations.js` provide the live dashboard in the Person 4 update. The dashboard shows bills, collections, unpaid flats, visits for a selected date, and complaint status. |
| Community features | `community_notice.py` handles announcements and attachments. `maintenance/community.py` provides Community Stats, events, and stalls. |
| Shared frontend | `templates/base.html`, `templates/home.html`, and the shared files under `static/` provide navigation, styling, and links for each role. |

Keep Person 3's maintenance blueprint registered and preserve its configuration keys for complaint uploads and late fees. See [Person 3's README](README_PERSON3.md) for complaint, billing, payment, and receipt routes.

## Routes

| Method | URL | Access and purpose |
|---|---|---|
| GET | `/admin/dashboard` | Admin overview |
| GET | `/admin/dashboard/data?day=YYYY-MM-DD` | Admin dashboard data for the selected date |
| GET | `/community-stats` | Signed-in users can view community summaries |
| GET | `/community-stats/summary` | Summary data filtered by day and year |
| GET | `/community-notice-board` | Signed-in users can read published notices |
| POST | `/community-notice-board/announcements` | Admin publishes a notice and optional attachments |
| GET | `/community-notice-board/attachments/<id>` | Signed-in users can access published attachments |
| GET | `/visitors/invite` | Resident registers an expected visitor through the form |
| GET | `/gate/check-in` | Guard records check-ins and check-outs through the form |

The dashboard and gate routes require the Person 4 SQLite and frontend update. GitHub `main` at `22f72ef` includes the maintenance, notice-board, and Community Stats routes. Its legacy visitor counter measures page opens. The Person 4 update uses actual `gate_logs` entries for visitor reports.

## Database and reporting

| Summary | Source and counting rule |
|---|---|
| Unpaid flats | Count distinct flats with unpaid bills. A flat with two unpaid bills counts once. |
| Collections | Sum successful mock payments. Group fully paid bill items by purpose. Store money in paise and display it in rupees. |
| Visitor activity | Count gate check-ins by local Bengaluru date. Expected visitors, check-outs, and page refreshes add zero visits. |
| Complaint status | Group complaints by status. Pending and Working On It count as unresolved. |
| Notice board | Announcements and their uploaded files are persisted in the community announcement and attachment tables. |

Keep `instance/` local. Commit models and schema changes through the team's Git workflow. Flask's table creation handles missing tables. Use a migration for changes to existing columns.

## Integration checks

- Submit a resident complaint, assign it as admin, and update it as the assigned worker. Verify the admin complaint summary reflects the change.
- Pay a demo bill as a resident. Verify collections increase and the flat's unpaid balance updates.
- Register a visitor as a resident and check them in as a guard. Verify the selected day's total increases once.
- Publish an announcement with an attachment as admin. Verify a resident can read and download it and that publishing is restricted to admins.
- Verify a resident receives a forbidden response when accessing the admin dashboard data route.

## Remaining scope

The role plan also assigns administrative management of residents, flats, guards, and staff. Dedicated management screens and deployment are follow-up integration work. Demo payments are simulated.
