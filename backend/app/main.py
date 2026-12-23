import asyncio
import json
import logging
import re
import time
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends, FastAPI, HTTPException, Request, Response, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, PlainTextResponse, StreamingResponse
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from . import assistant, core, models as m, nlp, schemas as s
from .config import settings
from .db import SessionLocal, get_db, init_db
from .worker import loop_forever, redis_client

sockets: dict[int, set[asyncio.Queue]] = defaultdict(set)


@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    loop = asyncio.get_running_loop()
    r = redis_client()
    tasks = []

    def local(uid: int):
        for q in list(sockets.get(uid, ())):
            loop.call_soon_threadsafe(q.put_nowait, "changed")

    core.publishers.clear()
    if r:
        core.publishers.append(lambda uid: r.publish("lifepilot", uid))

        def listen():
            p = r.pubsub(ignore_subscribe_messages=True)
            p.subscribe("lifepilot")
            while not stop.is_set():
                if msg := p.get_message(timeout=1):
                    local(int(msg["data"]))

        tasks.append(loop.run_in_executor(None, listen))
    else:
        core.publishers.append(local)
    stop = __import__("threading").Event()
    if settings.run_worker_in_api:
        tasks.append(loop.run_in_executor(None, loop_forever, stop))
    yield
    stop.set()
    await asyncio.gather(*tasks, return_exceptions=True)


app = FastAPI(title="LifePilot AI", lifespan=lifespan)


@app.middleware("http")
async def csrf_guard(request: Request, call_next):
    origin = request.headers.get("origin")
    if request.method not in ("GET", "HEAD", "OPTIONS") and origin and origin not in settings.origins:
        return JSONResponse({"detail": "Origin not allowed"}, 403)
    return await call_next(request)


# ---------- auth ----------
def make_token(user: m.User, kind: str, ttl: timedelta) -> str:
    return jwt.encode({"sub": str(user.id), "v": user.token_version, "k": kind,
                       "exp": datetime.now(timezone.utc) + ttl}, settings.secret_key, "HS256")


def read_token(db: Session, token: str, kind: str) -> m.User:
    try:
        data = jwt.decode(token, settings.secret_key, ["HS256"])
        user = db.get(m.User, int(data["sub"]))
        assert data["k"] == kind and user and user.token_version == data["v"]
        return user
    except (jwt.PyJWTError, AssertionError, KeyError, ValueError):
        raise HTTPException(401, "Please sign in")


def current_user(request: Request, db: Session = Depends(get_db)) -> m.User:
    return read_token(db, request.cookies.get("lp_session", ""), "session")


def sign_in(response: Response, user: m.User):
    response.set_cookie("lp_session", make_token(user, "session", timedelta(days=7)), max_age=604800,
                        httponly=True, samesite="lax", secure=settings.cookie_secure)


def me_view(u: m.User) -> dict:
    p = s.SettingsIn(name=u.name, timezone=u.timezone, **u.prefs).model_dump()
    return {"id": u.id, "email": u.email, **p}


attempts: dict[str, list[float]] = defaultdict(list)


@app.post("/api/auth/register", status_code=201)
def register(body: s.Register, response: Response, db: Session = Depends(get_db)):
    email = body.email.lower()
    if db.scalar(select(m.User).where(m.User.email == email)):
        raise HTTPException(409, "An account with this email already exists")
    user = m.User(email=email, name=body.name, timezone=body.timezone, prefs={},
                  password_hash=bcrypt.hashpw(body.password.encode(), bcrypt.gensalt()).decode())
    db.add(user)
    db.commit()
    sign_in(response, user)
    return me_view(user)


@app.post("/api/auth/login")
def login(body: s.Login, request: Request, response: Response, db: Session = Depends(get_db)):
    key = f"{request.client.host}:{body.email.lower()}"
    attempts[key] = [t for t in attempts[key] if time.time() - t < 300]
    if len(attempts[key]) >= 8:
        raise HTTPException(429, "Too many attempts. Try again in a few minutes.")
    user = db.scalar(select(m.User).where(m.User.email == body.email.lower()))
    if not user or not bcrypt.checkpw(body.password.encode()[:72], user.password_hash.encode()):
        attempts[key].append(time.time())
        raise HTTPException(401, "Wrong email or password")
    attempts.pop(key, None)
    sign_in(response, user)
    return me_view(user)


@app.post("/api/auth/logout")
def logout(response: Response):
    response.delete_cookie("lp_session")
    return {"ok": True}


@app.post("/api/auth/logout-all")
def logout_all(response: Response, user=Depends(current_user), db: Session = Depends(get_db)):
    user.token_version += 1
    db.commit()
    response.delete_cookie("lp_session")
    return {"ok": True}


@app.post("/api/auth/password")
def password(body: s.PasswordIn, response: Response, user=Depends(current_user), db: Session = Depends(get_db)):
    if not bcrypt.checkpw(body.current.encode(), user.password_hash.encode()):
        raise HTTPException(400, "Current password is wrong")
    user.password_hash = bcrypt.hashpw(body.new.encode(), bcrypt.gensalt()).decode()
    user.token_version += 1
    db.commit()
    sign_in(response, user)
    return {"ok": True}


@app.get("/api/me")
def me(user=Depends(current_user)):
    return me_view(user)


@app.put("/api/me")
def update_me(body: s.SettingsIn, user=Depends(current_user), db: Session = Depends(get_db)):
    data = body.model_dump()
    moved = data["timezone"] != user.timezone
    user.name, user.timezone = data.pop("name"), data.pop("timezone")
    user.prefs = data
    if moved:
        for a in db.scalars(select(m.Automation).where(m.Automation.user_id == user.id)):
            a.next_run = core.next_run(user, a.trigger)
    db.commit()
    return me_view(user)


@app.delete("/api/me")
def delete_me(body: s.Login, response: Response, user=Depends(current_user), db: Session = Depends(get_db)):
    if body.email.lower() != user.email or not bcrypt.checkpw(body.password.encode(), user.password_hash.encode()):
        raise HTTPException(400, "Email or password is wrong")
    db.execute(delete(m.User).where(m.User.id == user.id))
    db.commit()
    response.delete_cookie("lp_session")
    return {"ok": True}


# ---------- CRUD ----------
def row(obj) -> dict:
    return {c.name: getattr(obj, c.name) for c in obj.__table__.columns if c.name not in ("user_id", "embedding")}


def owned(db: Session, model, id: int, user: m.User):
    obj = db.get(model, id)
    if not obj or obj.user_id != user.id:
        raise HTTPException(404, "Not found")
    return obj


def prepare(db, user, model, data: dict) -> dict:
    if data.get("goal_id"):
        owned(db, m.Goal, data["goal_id"], user)
    for k in ("due", "when", "start", "end", "target_date"):
        if data.get(k) and not data[k].tzinfo:
            data[k] = data[k].replace(tzinfo=core.tz(user))
    if model is m.Memory:
        data["embedding"] = core.embed(data["content"])
    if model is m.Automation:
        data["next_run"] = core.next_run(user, data["trigger"]) if data["enabled"] else None
    return data


def crud(path: str, model, schema, order):
    def listing(user=Depends(current_user), db: Session = Depends(get_db)):
        return [row(o) for o in db.scalars(select(model).where(model.user_id == user.id).order_by(order))]

    def create(body: schema, user=Depends(current_user), db: Session = Depends(get_db)):
        obj = model(user_id=user.id, **prepare(db, user, model, body.model_dump()))
        db.add(obj)
        db.commit()
        core.publish(user.id)
        return row(obj)

    def update(id: int, body: schema, user=Depends(current_user), db: Session = Depends(get_db)):
        obj = owned(db, model, id, user)
        data = prepare(db, user, model, body.model_dump())
        if model is m.Task:
            obj.completed_at = (obj.completed_at or m.now()) if data["status"] == "done" else None
        if model is m.Reminder and data["due"] != obj.due:
            obj.fired = False
        if model is m.Call:
            obj.status, obj.detail = "scheduled", ""
        for k, v in data.items():
            setattr(obj, k, v)
        db.commit()
        core.publish(user.id)
        return row(obj)

    def remove(id: int, user=Depends(current_user), db: Session = Depends(get_db)):
        db.delete(owned(db, model, id, user))
        db.commit()
        core.publish(user.id)
        return {"ok": True}

    app.get(f"/api/{path}", name=f"list_{path}")(listing)
    app.post(f"/api/{path}", status_code=201, name=f"create_{path}")(create)
    app.put(f"/api/{path}/{{id}}", name=f"update_{path}")(update)
    app.delete(f"/api/{path}/{{id}}", name=f"delete_{path}")(remove)


crud("events", m.Event, s.EventIn, m.Event.start)
crud("tasks", m.Task, s.TaskIn, m.Task.id)
crud("goals", m.Goal, s.GoalIn, m.Goal.id)
crud("reminders", m.Reminder, s.ReminderIn, m.Reminder.due)
crud("memories", m.Memory, s.MemoryIn, m.Memory.id.desc())
crud("calls", m.Call, s.CallIn, m.Call.when.desc())
crud("automations", m.Automation, s.AutomationIn, m.Automation.id.desc())


@app.get("/api/memory-search")
def memory_search(q: str, user=Depends(current_user), db: Session = Depends(get_db)):
    return [row(x) for x in core.search_memory(db, user, q[:200])]


@app.get("/api/search")
def search(q: str, user=Depends(current_user), db: Session = Depends(get_db)):
    q = q[:100].strip()
    if not q:
        return []
    out = []
    for model, field, page in [(m.Task, "title", "tasks"), (m.Event, "title", "calendar"),
                               (m.Reminder, "title", ""), (m.Memory, "content", "memory"),
                               (m.Goal, "title", "tasks"), (m.Automation, "name", "automations"),
                               (m.Conversation, "title", "assistant"), (m.Call, "title", "calls")]:
        col = getattr(model, field)
        for o in db.scalars(select(model).where(model.user_id == user.id, col.icontains(q, autoescape=True)).limit(5)):
            out.append({"type": model.__name__, "id": o.id, "label": getattr(o, field), "page": "/" + page})
    return out


# ---------- calendar ----------
@app.get("/api/agenda")
def get_agenda(start: datetime, end: datetime, user=Depends(current_user), db: Session = Depends(get_db)):
    if not (start.tzinfo and end.tzinfo and timedelta(0) < end - start <= timedelta(days=62)):
        raise HTTPException(422, "Range must be offset-aware and at most 62 days")
    return core.agenda(db, user, start, end)


@app.post("/api/events/{id}/reschedule")
def reschedule(id: int, user=Depends(current_user), db: Session = Depends(get_db)):
    """Move a one-off event to the next free 9–6 slot."""
    e = owned(db, m.Event, id, user)
    if e.repeat != "none":
        raise HTTPException(400, "Edit a recurring series directly")
    length = e.end - e.start
    slot = core.next_free(db, user, max(e.start, m.now()), int(length.total_seconds() // 60), e.id)
    if not slot:
        raise HTTPException(409, "No free slot in the next two weeks")
    e.start, e.end = slot, slot + length
    db.commit()
    core.publish(user.id)
    return row(e)


def ics_text(v: str) -> str:
    return v.replace("\\", "\\\\").replace("\r", "").replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;")


@app.get("/api/calendar.ics")
def export_ics(user=Depends(current_user), db: Session = Depends(get_db)):
    f = "%Y%m%dT%H%M%S"
    lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//LifePilot//EN"]
    rules = {"daily": "DAILY", "weekly": "WEEKLY", "monthly": "MONTHLY", "weekdays": "WEEKLY;BYDAY=MO,TU,WE,TH,FR"}
    for e in db.scalars(select(m.Event).where(m.Event.user_id == user.id)):
        z = core.tz(user)
        lines += ["BEGIN:VEVENT", f"UID:{e.id}@lifepilot", f"DTSTAMP:{m.now():{f}}Z",
                  f"DTSTART;TZID={user.timezone}:{e.start.astimezone(z):{f}}",
                  f"DTEND;TZID={user.timezone}:{e.end.astimezone(z):{f}}", f"SUMMARY:{ics_text(e.title)}"]
        if e.repeat != "none":
            lines.append("RRULE:FREQ=" + rules[e.repeat])
        lines.append("END:VEVENT")
    return PlainTextResponse("\r\n".join(lines + ["END:VCALENDAR"]), media_type="text/calendar",
                             headers={"Content-Disposition": "attachment; filename=lifepilot.ics"})


@app.post("/api/calendar/import")
async def import_ics(file: UploadFile, user=Depends(current_user), db: Session = Depends(get_db)):
    """Imports one-off events. Recurrence rules are skipped and counted."""
    from zoneinfo import ZoneInfo
    raw = await file.read(1_000_001)
    if len(raw) > 1_000_000:
        raise HTTPException(413, "File is larger than 1 MB")
    text = re.sub(r"\r?\n[ \t]", "", raw.decode("utf-8", "replace"))
    added = skipped = 0
    for block in re.findall(r"BEGIN:VEVENT(.*?)END:VEVENT", text, re.S)[:500]:
        f = {k.split(";")[0]: (k, v.strip()) for k, v in (l.split(":", 1) for l in block.splitlines() if ":" in l)}
        try:
            if "RRULE" in f:
                raise ValueError

            def when(name):
                key, v = f[name]
                if v.endswith("Z"):
                    return datetime.strptime(v, "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
                zone = re.search(r"TZID=([^;:]+)", key)
                return datetime.strptime(v, "%Y%m%dT%H%M%S").replace(
                    tzinfo=ZoneInfo(zone[1]) if zone else core.tz(user))

            data = s.EventIn(title=f["SUMMARY"][1].replace("\\,", ",").replace("\\;", ";")[:200],
                             start=when("DTSTART"), end=when("DTEND"))
            if not db.scalar(select(m.Event).where(m.Event.user_id == user.id, m.Event.title == data.title,
                                                   m.Event.start == data.start)):
                db.add(m.Event(user_id=user.id, **data.model_dump()))
                added += 1
        except (KeyError, ValueError, OSError):
            skipped += 1
    db.commit()
    core.publish(user.id)
    return {"added": added, "skipped": skipped}


# ---------- home ----------
@app.get("/api/overview")
def overview(user=Depends(current_user), db: Session = Depends(get_db)):
    lo, hi = core.day_bounds(user)
    tasks = core.open_tasks(db, user)
    done = db.scalar(select(func.count()).select_from(m.Task).where(
        m.Task.user_id == user.id, m.Task.completed_at >= lo, m.Task.completed_at < hi))
    reminders = db.scalars(select(m.Reminder).where(m.Reminder.user_id == user.id, m.Reminder.done.is_(False))
                           .order_by(m.Reminder.due).limit(6))
    events = core.agenda(db, user, lo, hi)
    overdue = sum(1 for t in tasks if t.due and t.due < m.now())
    suggestions = []
    if any(e["conflict"] for e in events):
        suggestions.append("Find free time today")
    if overdue:
        suggestions.append("Follow up on unfinished tasks")
    if tasks:
        suggestions.append("Organize my day")
    suggestions += ["Remind me tomorrow at 8 AM to plan the day", "Add task review my goals"]
    return {"briefing": core.briefing(db, user), "events": events, "tasks": [row(t) for t in tasks[:6]],
            "reminders": [row(r) for r in reminders], "open": len(tasks), "done_today": done,
            "overdue": overdue, "suggestions": suggestions[:4]}


@app.get("/api/notifications")
def notifications(user=Depends(current_user), db: Session = Depends(get_db)):
    q = select(m.Notification).where(m.Notification.user_id == user.id).order_by(m.Notification.id.desc()).limit(30)
    return [row(n) for n in db.scalars(q)]


@app.post("/api/notifications/read")
def read_notifications(user=Depends(current_user), db: Session = Depends(get_db)):
    for n in db.scalars(select(m.Notification).where(m.Notification.user_id == user.id, m.Notification.read.is_(False))):
        n.read = True
    db.commit()
    return {"ok": True}


# ---------- assistant ----------
@app.post("/api/chat")
def chat(body: s.ChatIn, user=Depends(current_user)):
    db = SessionLocal()
    try:
        u = db.get(m.User, user.id)
        if body.conversation_id:
            conv = owned(db, m.Conversation, body.conversation_id, u)
        else:
            conv = m.Conversation(user_id=u.id, title=body.text[:60])
            db.add(conv)
            db.commit()
    except Exception:
        db.close()
        raise

    def stream():
        try:
            for ev in assistant.run(db, u, conv.id, body.text, body.attachment_ids):
                yield json.dumps(ev) + "\n"
                time.sleep(0.015 if ev["type"] == "token" else 0.1)
        except Exception:
            logging.getLogger("lifepilot").exception("chat failed")
            db.rollback()
            yield json.dumps({"type": "error", "text": "Something went wrong. Please retry."}) + "\n"
        finally:
            db.close()

    return StreamingResponse(stream(), media_type="application/x-ndjson", headers={"Cache-Control": "no-cache"})


@app.get("/api/conversations")
def conversations(user=Depends(current_user), db: Session = Depends(get_db)):
    q = select(m.Conversation).where(m.Conversation.user_id == user.id).order_by(m.Conversation.id.desc())
    return [row(c) for c in db.scalars(q)]


@app.get("/api/conversations/{id}")
def conversation(id: int, user=Depends(current_user), db: Session = Depends(get_db)):
    owned(db, m.Conversation, id, user)
    msgs = db.scalars(select(m.Message).where(m.Message.conversation_id == id).order_by(m.Message.id))
    acts = db.scalars(select(m.Action).where(m.Action.conversation_id == id).order_by(m.Action.id))
    return {"messages": [row(x) for x in msgs],
            "actions": [{**row(a), "label": assistant.TOOLS[a.tool][4]} for a in acts]}


@app.delete("/api/conversations/{id}")
def delete_conversation(id: int, user=Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, m.Conversation, id, user))
    db.commit()
    return {"ok": True}


@app.post("/api/actions/{id}")
def decide(id: int, body: s.Decision, user=Depends(current_user), db: Session = Depends(get_db)):
    a = db.scalar(select(m.Action).where(m.Action.id == id, m.Action.user_id == user.id).with_for_update())
    if not a:
        raise HTTPException(404, "Not found")
    if a.status != "pending":
        raise HTTPException(409, f"Already {a.status}")
    if body.decision == "edit":
        try:
            assistant.TOOLS[a.tool][0].model_validate(body.args or {})
        except ValueError:
            raise HTTPException(422, "Those details are not valid for this action")
        a.args = body.args
    elif body.decision == "approve":
        assistant.execute(db, user, a)
    else:
        a.status = "rejected" if body.decision == "reject" else "cancelled"
    db.commit()
    core.publish(user.id)
    return {**row(a), "label": assistant.TOOLS[a.tool][4]}


@app.post("/api/attachments", status_code=201)
async def attach(file: UploadFile, user=Depends(current_user), db: Session = Depends(get_db)):
    if not re.search(r"\.(txt|md|csv|json|ics|log)$", file.filename or "", re.I):
        raise HTTPException(415, "Only text files: txt, md, csv, json, ics, log")
    data = await file.read(500_001)
    if len(data) > 500_000:
        raise HTTPException(413, "File is larger than 500 KB")
    a = m.Attachment(user_id=user.id, name=file.filename[:200], text=data.decode("utf-8", "replace").replace("\0", ""))
    db.add(a)
    db.commit()
    return {"id": a.id, "name": a.name}


# ---------- automations ----------
@app.post("/api/automations/draft")
def draft(body: s.Text, user=Depends(current_user)):
    return s.AutomationIn.model_validate(nlp.parse_automation(body.text[:200])).model_dump()


@app.post("/api/automations/{id}/run")
def run_now(id: int, user=Depends(current_user), db: Session = Depends(get_db)):
    if not assistant.allowed(user, "create_automation"):
        raise HTTPException(403, "Automation permission is off")
    run = core.run_automation(db, user, owned(db, m.Automation, id, user))
    db.commit()
    core.publish(user.id)
    return row(run)


@app.get("/api/runs")
def runs(user=Depends(current_user), db: Session = Depends(get_db)):
    q = select(m.Run).where(m.Run.user_id == user.id).order_by(m.Run.id.desc()).limit(50)
    return [row(r) for r in db.scalars(q)]


@app.put("/api/calls/{id}/transcript")
def transcript(id: int, body: s.Transcript, user=Depends(current_user), db: Session = Depends(get_db)):
    c = owned(db, m.Call, id, user)
    c.transcript = [line[:2000] for line in body.transcript]
    if c.status in ("scheduled", "rang_in_app"):
        c.status = "completed"
    db.commit()
    return row(c)


# ---------- integrations, data ----------
@app.get("/api/integrations")
def integrations(user=Depends(current_user)):
    ai, tel = bool(settings.anthropic_api_key), core.telephony_ready()
    item = lambda name, status, detail, perm: {"name": name, "status": status, "detail": detail, "permission": perm}
    off = "Not built yet. Needs an OAuth app and sync code."
    return [
        item("Anthropic (Claude)", "configured" if ai else "not_configured",
             "Key present on the server." if ai else "Set ANTHROPIC_API_KEY on the server.",
             "Receives your messages, briefing, matching memories and attached text."),
        item("Twilio telephony", "configured" if tel else "not_configured",
             "Credentials present; not verified until a call succeeds." if tel else "Set the three TWILIO_ variables.",
             "Places calls to your saved number when call permission is on."),
        item("Calendar file (.ics)", "available", "Import or export with Google, Outlook or Apple Calendar.", "Manual, one-off transfer."),
        *[item(n, "unavailable", off, "No access to your account.") for n in
          ("Google Calendar sync", "Gmail", "WhatsApp", "Microsoft 365", "Slack")],
    ]


@app.get("/api/export")
def export(user=Depends(current_user), db: Session = Depends(get_db)):
    from fastapi.encoders import jsonable_encoder
    data = {"profile": me_view(user)}
    for model in (m.Event, m.Task, m.Goal, m.Reminder, m.Memory, m.Automation, m.Run, m.Call,
                  m.Conversation, m.Message, m.Action, m.Attachment, m.Notification):
        data[model.__tablename__] = [row(x) for x in db.scalars(select(model).where(model.user_id == user.id))]
    return JSONResponse(jsonable_encoder(data), headers={"Content-Disposition": "attachment; filename=lifepilot.json"})


@app.post("/api/demo")
def load_demo(user=Depends(current_user), db: Session = Depends(get_db)):
    wipe_demo(db, user)
    lo, _ = core.day_bounds(user)
    at = lambda h, d=0: lo + timedelta(days=d, hours=h)
    goal = m.Goal(user_id=user.id, title="[Demo] Ship portfolio project", demo=True, progress=20)
    db.add(goal)
    db.flush()
    db.add_all([
        m.Event(user_id=user.id, title="[Demo] Team stand-up", start=at(10), end=at(10.5), repeat="weekdays", demo=True),
        m.Event(user_id=user.id, title="[Demo] Design review", start=at(14), end=at(15), demo=True),
        m.Event(user_id=user.id, title="[Demo] Mentor catch-up", start=at(14.5), end=at(15.5), demo=True),
        m.Task(user_id=user.id, title="[Demo] Draft project README", priority="high", status="doing", goal_id=goal.id,
               due=at(17), subtasks=[{"title": "Outline", "done": True}, {"title": "Screenshots", "done": False}], demo=True),
        m.Task(user_id=user.id, title="[Demo] Reply to recruiter", priority="urgent", due=at(12, -1), demo=True),
        m.Task(user_id=user.id, title="[Demo] Record demo video", goal_id=goal.id, due=at(16, 3), demo=True),
        m.Reminder(user_id=user.id, title="[Demo] Drink water", due=at(16, 1), demo=True),
        m.Memory(user_id=user.id, category="preference", content="[Demo] Prefers deep work before noon",
                 embedding=core.embed("Prefers deep work before noon"), demo=True),
    ])
    db.commit()
    core.publish(user.id)
    return {"ok": True}


def wipe_demo(db, user):
    for model in (m.Task, m.Goal, m.Event, m.Reminder, m.Memory):
        db.execute(delete(model).where(model.user_id == user.id, model.demo.is_(True)))


@app.delete("/api/demo")
def clear_demo(user=Depends(current_user), db: Session = Depends(get_db)):
    wipe_demo(db, user)
    db.commit()
    core.publish(user.id)
    return {"ok": True}


# ---------- live updates ----------
@app.get("/api/ws-ticket")
def ws_ticket(user=Depends(current_user)):
    return {"ticket": make_token(user, "ws", timedelta(seconds=30))}


@app.websocket("/ws")
async def ws(socket: WebSocket, ticket: str = ""):
    if socket.headers.get("origin") not in (None, *settings.origins):
        return await socket.close(4403)
    try:
        with SessionLocal() as db:
            uid = read_token(db, ticket, "ws").id
    except HTTPException:
        return await socket.close(4401)
    await socket.accept()
    q: asyncio.Queue = asyncio.Queue()
    sockets[uid].add(q)

    async def send():
        while True:
            await socket.send_text(await q.get())

    sender = asyncio.create_task(send())
    try:
        while True:
            await socket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        sender.cancel()
        sockets[uid].discard(q)


@app.get("/api/health")
def health(db: Session = Depends(get_db)):
    db.execute(select(1))
    return {"ok": True}
