# Supabase setup

The app is prepared for Supabase Auth and PostgreSQL. Supabase stores the shared event data online, so an authorized admin can sign in from another computer. Do not put a database password or `service_role` secret in the frontend.

## Connect a free Supabase project

1. Create a Supabase project on the Free plan and save its database password in a password manager.
2. In the project dashboard, open **SQL Editor** and run the migrations in order: `database/migrations/202612030001_initial.sql`, then `database/migrations/202612040002_student_portal.sql`, then `database/migrations/202612040003_participant_led_program.sql`.
3. In **Authentication → Users**, create or invite the event administrator. Public sign-up is not enabled in this app.
4. Copy the project URL and the publishable/anon key from **Project Settings → API Keys**.
5. Copy `frontend/.env.example` to `frontend/.env.local`, fill in those two values, and restart the Vite dev server.
6. Sign in on the app. The first admin login creates the initial event and its three levels. Go to **Question library** to create and publish questions, and **Event settings** to publish the event for participants.

For a Free project, current Supabase limits include 500 MB database storage. Free projects can pause after a week of low activity and do not include automatic database backups; export important data regularly. Confirm the current limits in Supabase pricing before relying on the service for a live expo.

## Security/data layout

- Questions and correct answers are in separate protected database columns. Admin access uses Supabase Auth plus Postgres row-level security.
- Students join with the event code and receive a random session token. Only its SHA-256 hash is stored. Database RPC functions return participant-safe question data without answer keys and validate submissions/timers server-side.
- Participant names, teams, answer submissions, written responses, and organizer scores are stored in their own tables.
- Participants join at `/join/JOINCODE`, then click **Start programme** once. Each participant advances independently, their timer starts when they begin each question, submitted answers enable immediate Next, and unanswered questions auto-advance after a brief timeout message. Progress and submissions save to Supabase; unsent selections/text drafts survive refresh in the same browser. The participant results dashboard still uses prototype figures and is not yet wired to real scores.

## Run locally

From `frontend`, use `npm install` and `npm run dev`. Keep `.env.local` private; it is excluded by `.gitignore`.


