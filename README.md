# Register

Next.js App Router attendance and payroll application. Employee records, attendance, salary history, payroll snapshots, transactions, settings, corrections, audits, and backup metadata are stored in MongoDB. The browser is used only for an explicitly labelled unsaved attendance draft.

## Local setup

Requirements: Node.js 20.9 or newer and a MongoDB Atlas replica set cluster (database restore uses a transaction).

1. Copy `.env.example` to `.env.local` and set `MONGODB_URI`, `AUTH_SECRET`, and a separate random `SETUP_SECRET`. Use long, unique secrets; do not commit `.env.local`.
2. In Atlas, create a database user with read/write access for this database and restrict network access to your deployment. Do not use `0.0.0.0/0` for production.
3. Run `npm install`, then `npm run dev`.
4. Create the first administrator once by sending `POST /api/setup` JSON `{ "setupSecret": "...", "email": "owner@example.com", "password": "a-long-unique-password" }`. The password must be at least 14 characters. The endpoint refuses setup after the first administrator exists. Remove `SETUP_SECRET` from the environment after the owner account is created.
5. Sign in at `/login`. Admins use email; employees use their generated `EMP-...` ID. Employee passwords are shown once after creation or reset.

## Deploying to Vercel

Import this project into Vercel and configure `MONGODB_URI`, `AUTH_SECRET`, `APP_URL`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` in project environment settings. Generate one VAPID key pair with `npx web-push generate-vapid-keys --json`; keep the private key secret and use the same pair across deployments. Set the subject to an owned `mailto:` address or an HTTPS URL. Keep the Atlas network policy aligned with your deployment. Do not copy secrets into source code or client-side variables. Configure Atlas automated snapshots and retention in the Atlas project because those controls depend on the selected Atlas plan.

## Data and access

- Private APIs check the server session and role. The one-time setup endpoint uses its separate secret and refuses calls after an admin exists.
- Employee attendance/report queries derive the employee Mongo ID from the signed-in token; request parameters cannot select another employee. Employee responses omit salary, rates, payroll, and payment data.
- Password hashes use bcrypt with a cost of 12. Login failures are throttled per login/IP pair.
- Attendance has a unique employee/date index. Missing records remain missing until an admin explicitly saves a status.
- Employees keep one ID and login across dated company/site assignments. Admins transfer an employee from the employee edit dialog with a new company, site, effective date, and daily salary; attendance before the date remains with the old assignment, while attendance from that date uses the new assignment. Transfers are blocked when attendance already exists on/after the transfer date or payroll is finalized for the transfer month or later.
- Money is stored in integer paise. Salary rates are effective dated and company-specific; payroll, advances, and payments are separated by employee, company, and month. Finalized payroll stores its own calculation and rate snapshot. Reopening requires a reason and creates an audit event.
- Employee attendance uses one login and calendar. Each saved day shows its company/site, with a company filter when the employee has multiple assignments. A calendar day can only be recorded once per employee.
- Employees can enable browser push notifications from My Attendance. Admin attendance saves send a push when an employee's attendance status is first set or changed. Push delivery requires HTTPS, configured VAPID keys, browser permission, and a browser/device that supports web push. On iPhone/iPad, employees must add the app to the Home Screen and open it there before enabling notifications.
- The first database connection removes the legacy unique payroll index on employee/month and installs the company-aware index. Back up the production database before deploying this schema change.
- Backup exports use AES-256-GCM with a passphrase-derived key. The app cannot recover a lost passphrase. Restore requires the explicit phrase `RESTORE WORKFORCE DATA` and runs in a MongoDB transaction; administrator accounts are retained.

## Commands

- `npm run dev` - local development
- `npm run typecheck` - TypeScript check
- `npm test` - attendance and payroll calculation tests
- `npm run build` - optimized production build
- `npm audit` - dependency audit

Database-backed workflows require configured Atlas credentials; they cannot be meaningfully exercised without an authorized database. Set and test Atlas backup retention and restoration in the target Atlas project before production use.
