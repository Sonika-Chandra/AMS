# AMS — Apartment Management System

AMS is a Flask application for running an apartment community. It brings together visitor entry, maintenance requests, billing, and community announcements in one SQLite database. Each user signs in with a role and sees the pages relevant to their work.

## What you can do

| Role | Features |
|---|---|
| **Administrator** | View total bills and collections, unpaid flats, visitor counts for a selected day, and unresolved complaints. Generate monthly bills, assign maintenance jobs, publish notices with attachments, and manage community events and stalls. |
| **Resident** | Invite an expected visitor, raise and track a maintenance complaint, view bills for your flat, make a simulated payment, download receipts, and read community notices. |
| **Security guard** | View expected visitors, request resident approval for walk-ins, and check visitors in and out. |
| **Maintenance staff** | View assigned jobs, record progress, and add completion details with photo proof. |

**Community Stats** shows monthly visitor activity, collections by purpose, events, and stalls. Visitor totals count actual check-ins by Indian Standard Time. An invitation or a page refresh adds zero visits.

## Technology

- **Backend** — Python, Flask, Flask-Login, and Flask-SQLAlchemy
- **Frontend** — HTML, CSS, JavaScript, and Jinja templates
- **Storage** — SQLite. Complaint photos are stored under `instance/uploads/complaints/`. Notice attachments are stored in the database.

## Clone and run

You need **Git** and **Python 3**. Run the commands in the folder where you want to clone the project. If you've already cloned it, open a terminal in the clone root and skip the first two lines.

### Windows PowerShell

~~~powershell
git clone https://github.com/Sonika-Chandra/AMS.git
cd AMS
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
python app.py
~~~

If PowerShell blocks virtual environment activation, run the last two commands using the environment's Python directly:

~~~powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
~~~

### macOS or Linux

~~~bash
git clone https://github.com/Sonika-Chandra/AMS.git
cd AMS
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python app.py
~~~

Open [http://127.0.0.1:5000](http://127.0.0.1:5000). Press **Ctrl+C** in the terminal to stop Flask. Run `python app.py` again to restart it.

## Demo accounts and data

The bundled database contains a fictional year of Bengaluru apartment activity, from **6 December 2025 to 5 December 2026**, plus a few upcoming entries. It includes 1,200 gate check-ins, 73 bills, 59 payments, 40 complaints, and 24 announcements. Each maintenance staff member has a sample completed job visible under **My assigned jobs**.

Use **`password`** as the password for these local demo accounts.

| Role | Email | What to try |
|---|---|---|
| Admin | `admin@ams.test` | Open the dashboard and Community Stats. Select 5 December 2026 for daily activity or 2026 for monthly activity. |
| Resident | `nh26-riya@ams.test` | Review walk-in requests for the demo flat, invite a visitor, or view bills and notices. |
| Guard | `guard@ams.test` | Register a walk-in on the guard home dashboard, see the resident’s decision, and record entry and exit. |
| Staff | `nh26-plumber@ams.test` | Open My assigned jobs to see the sample maintenance assignments. |

## SQLite setup

The default database is **`instance/uploads/ams.db`**. It ships with this version of the repo, so you can sign in after starting Flask. Use `seed.py` only when you want to add the starter accounts, flats, and bill to the selected database. Flask creates missing tables at startup. Changes to existing columns require a migration.

To use another existing SQLite file, set `AMS_DATABASE_URI` in the same terminal before starting Flask.

**PowerShell**

~~~powershell
$dbPath = (Resolve-Path '.\instance\uploads\ams.db' -ErrorAction Stop).Path.Replace('\', '/')
$env:AMS_DATABASE_URI = "sqlite:///$dbPath"
python app.py
~~~

**macOS or Linux**

~~~bash
AMS_DATABASE_URI="sqlite:///$PWD/instance/uploads/ams.db" python app.py
~~~

These examples assume you placed the alternate file at `instance/uploads/ams.db`. To restore the default in PowerShell, run `Remove-Item Env:AMS_DATABASE_URI -ErrorAction SilentlyContinue` and restart Flask. Keep working databases with real records and private uploads out of public commits.

## Main pages

| URL | Purpose |
|---|---|
| `/login` | Sign in |
| `/` | Role-specific home page, including the admin overview |
| `/admin/dashboard` | Redirects admins to the dashboard on the home page |
| `/visitors/invite` | Resident visitor invitation |
| `/visitors/approvals` | Resident decisions for walk-ins at their flat |
| `/gate/check-in` | Guard check-in and check-out |
| `/maintenance/complaints` | Helpdesk and assigned jobs |
| `/maintenance/bills` | Bills and simulated payments |
| `/maintenance/payments` | Payment history and receipts |
| `/community-stats` | Visitor and collections charts, events, and stalls |
| `/community-notice-board` | Announcements and attachments |

## Project layout

| Path | Responsibility |
|---|---|
| `app.py`, `config.py`, `extensions.py` | Application setup, configuration, and shared database and login objects |
| `auth/` | Login, logout, and role checks |
| `models/` | Accounts, flats, billing, complaints, gate activity, and community data |
| `operations.py` | Admin dashboard, visitor invitations, and gate workflow |
| `maintenance/` | Complaints, billing, payments, and community statistics |
| `community_notice.py` | Announcement publishing, feed, and attachment access |
| `templates/`, `frontend/`, `static/` | Flask templates, standalone HTML pages, CSS, and JavaScript |
| `seed.py` | Starter demo records |

See [Person 3's module guide](README_PERSON3.md) and [Person 4's integration guide](readme_PERSON4.md) for ownership and module details. The commands above apply to the database bundled with this repo.

## Troubleshooting

| Symptom | What to check |
|---|---|
| Python can't find `app.py` or `requirements.txt` | Run from the clone root. |
| `ModuleNotFoundError` for Flask or Flask-SQLAlchemy | Install `requirements.txt` with the same Python interpreter you use to start the app. |
| Demo login fails or charts are empty | Check which file `AMS_DATABASE_URI` points to. Clear it to use the bundled dataset, then restart Flask. |
| SQLite cannot open the database | Check that the configured path exists and that your user can access the containing folder. |
| Port 5000 is in use | Stop the existing Flask process or run `python -m flask --app app run --port 5001` and open [http://127.0.0.1:5001](http://127.0.0.1:5001). |

AMS is a local prototype with simulated payments and demo credentials. Configure a private `SECRET_KEY`, disable debug mode, and use a production WSGI server before hosting it.

## Guard dashboard

The **Guard dashboard** is the guard’s home screen. To demo a walk-in with the bundled database, sign in as `guard@ams.test` and register a visitor for **NH26-A-101**, the flat assigned to `nh26-riya@ams.test`. Include a name, purpose and category. A JPEG, PNG or WebP photo is optional.

In a separate browser profile or private window, sign in as the resident, open **Visitor approvals**, and select **Accept** or **Reject**. Requests appear in the app. The open approvals page and guard dashboard update automatically. The guard receives an on-screen message when the resident responds. An accepted walk-in gets a single-use, eight-digit passcode valid for 30 minutes. Confirm it to record entry, then use **Check out** when the visitor leaves. The guard can renew an expired pass before entry.

For an existing resident invitation, click **Request resident approval** when the visitor arrives. The resident’s decision is required before entry. The **Visitor history** table displays decisions and entry and exit times in IST. Filter by visitor name, flat, or entry date, and use **Load older visits** to browse older records. Recent rejection decisions appear in the arrivals list. Community Stats counts actual check-ins.

On startup, AMS adds any missing gate tables to the configured SQLite database. Existing visits are retained, and older entries without a recorded decision display **Legacy entry**. With the bundled database, you can sign in without running the seed script.

### Guard dashboard tabs

- **Gate & Visitors** contains registration, resident approval, check-in, checkout, and visitor history.
- **Patrolling & Surveillance** records patrol rounds and manual surveillance observations with the location, notes, guard and timestamp.
- **Emergency Response** logs incidents separately, with status updates and notes for responding and resolution. It is an internal incident log and does not contact emergency services.
