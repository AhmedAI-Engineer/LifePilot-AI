# LifePilot AI

Next.js 16 + React + TypeScript + Tailwind 4 · FastAPI · LangGraph · PostgreSQL + pgvector · Redis.

## Run with Docker
```bash
cp .env.example .env
python3 -c "import secrets;print('SECRET_KEY='+secrets.token_urlsafe(48))" >> .env
docker compose up --build
```
Open http://localhost:3000, create an account, and optionally "Load labelled demo data".

## Run without Docker
Needs Python 3.11+, Node 20.9+, PostgreSQL 16 with pgvector. Redis is optional.
```bash
# database (once), as a PostgreSQL superuser
psql -c "create role lifepilot login password 'lifepilot'"
createdb -O lifepilot lifepilot
psql -d lifepilot -c "create extension vector"
# terminal 1
cd backend && python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example .env        # remove REDIS_URL if you have no Redis
uvicorn app.main:app --port 8000
# terminal 2
cd frontend && npm ci && npm run dev
```
No PostgreSQL? Set `DATABASE_URL=sqlite:///./lifepilot.db` in `backend/.env`.

## Tests
```bash
cd backend && pytest                       # SQLite
TEST_DATABASE_URL=postgresql+psycopg://lifepilot:lifepilot@localhost/lifepilot_test pytest   # DROPS all tables in that database
cd ../frontend && npm run build            # includes type check
python e2e_browser.py                      # from the project root, with the app running
```

## Design notes
- **Assistant**: LangGraph `plan → authorise/execute`. Every tool call is stored, validated, permission-checked and run through one function.
- **Approval**: calls always need it. Bulk actions need it unless autonomy is "Automatic". "Ask" holds every change.
- **Streaming**: NDJSON over HTTP. Step events are live; the reply text is produced whole and paced for display.
- **WebSocket**: live refresh and notifications, authenticated by a 30-second ticket.
- **Worker**: due reminders, calls and automations live in PostgreSQL and are claimed with `SKIP LOCKED`.
- **Contracts**: interactive API docs at http://localhost:8000/docs.

## What is not done
- Google Calendar sync, Gmail, WhatsApp, Microsoft 365 and Slack are **not implemented**. Calendar transfer is by `.ics`.
- Without `ANTHROPIC_API_KEY` the assistant only understands a fixed set of command patterns and cannot read attachments. The Claude and Twilio paths have **not been tested against the live services**.
- Twilio calls speak one message. There is no two-way phone conversation or phone transcript.
- Memory search uses local word-hashing vectors (matches words, not meaning).
- Voice input depends on the browser's Web Speech API, and may send audio to the browser vendor.
- No database migrations (add Alembic before changing the schema on real data), no email verification or password reset.
- Login rate limiting is per API process.
- Drag-and-drop does not work on most touch screens; use the edit dialogs or status menus.
- ICS import skips recurring events. Editing a recurring event changes the whole series.
- The interface is in English only.
