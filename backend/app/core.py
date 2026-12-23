"""Domain logic shared by the API, assistant and worker."""
import hashlib
import math
import re
from datetime import datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .models import (EMBED_DIM, Automation, Call, Event, Memory, Notification, Reminder,
                     Run, Task, User, now)

publishers: list = []  # callables(user_id) invoked after a user's data changes


def publish(user_id: int):
    for fn in publishers:
        fn(user_id)


def tz(user: User) -> ZoneInfo:
    return ZoneInfo(user.timezone)


def fmt(user: User, dt: datetime) -> str:
    return dt.astimezone(tz(user)).strftime("%a %d %b, %I:%M %p")


# ---------- memory ----------
def embed(text: str) -> list[float]:
    """Local hashed bag-of-words vector. Lexical similarity only, no external API."""
    v = [0.0] * EMBED_DIM
    for w in re.findall(r"\w+", text.lower()):
        w = w[:-1] if len(w) > 3 and w.endswith("s") else w
        v[int(hashlib.md5(w.encode()).hexdigest(), 16) % EMBED_DIM] += 1
    n = math.sqrt(sum(x * x for x in v)) or 1
    return [x / n for x in v]


def search_memory(db: Session, user: User, query: str, limit: int = 20) -> list[Memory]:
    q = embed(query)
    base = select(Memory).where(Memory.user_id == user.id)
    if db.bind.dialect.name == "postgresql":
        dist = Memory.embedding.cosine_distance(q)
        return list(db.scalars(base.where(dist < 0.95).order_by(dist).limit(limit)))
    scored = [(sum(a * b for a, b in zip(q, m.embedding)), m) for m in db.scalars(base)]
    return [m for s, m in sorted(scored, key=lambda p: -p[0]) if s > 0.05][:limit]


# ---------- calendar ----------
def _step(d: datetime, repeat: str, n: int, base: datetime) -> datetime:
    if repeat in ("daily", "weekdays"):
        return base + timedelta(days=n)
    if repeat == "weekly":
        return base + timedelta(weeks=n)
    y, m = divmod(base.month - 1 + n, 12)
    y, m = base.year + y, m + 1
    last = ((datetime(y + m // 12, m % 12 + 1, 1)) - timedelta(days=1)).day
    return base.replace(year=y, month=m, day=min(base.day, last))


def occurrences(user: User, e: Event, lo: datetime, hi: datetime):
    """Expand in local wall-clock time so recurrences survive DST changes."""
    if e.repeat == "none":
        if e.start < hi and e.end > lo:
            yield e.start, e.end
        return
    zone, length = tz(user), e.end - e.start
    base = e.start.astimezone(zone).replace(tzinfo=None)
    # jump close to the window so old series stay cheap
    gap = max(0, (lo - e.start - length).days - 2)
    n = gap // {"daily": 1, "weekdays": 1, "weekly": 7, "monthly": 32}[e.repeat]
    while True:
        local = _step(base, e.repeat, n, base).replace(tzinfo=zone)
        n += 1
        start = local.astimezone(timezone.utc)
        if start >= hi:
            return
        if (e.repeat != "weekdays" or local.weekday() < 5) and start + length > lo:
            yield start, start + length


def agenda(db: Session, user: User, lo: datetime, hi: datetime) -> list[dict]:
    out = []
    for e in db.scalars(select(Event).where(Event.user_id == user.id, Event.start < hi)):
        for s, f in occurrences(user, e, lo, hi):
            out.append({"id": e.id, "title": e.title, "description": e.description, "start": s,
                        "end": f, "repeat": e.repeat, "demo": e.demo,
                        "series_start": e.start, "series_end": e.end})
    out.sort(key=lambda x: x["start"])
    for i, a in enumerate(out):
        a["conflict"] = any(j != i and b["start"] < a["end"] and b["end"] > a["start"]
                            for j, b in enumerate(out))
    return out


def free_slots(db: Session, user: User, day, minutes: int = 30, ignore_id: int | None = None):
    """Gaps between 09:00 and 18:00 local, never in the past."""
    zone = tz(user)
    lo = datetime.combine(day, time(9), zone).astimezone(timezone.utc)
    hi = datetime.combine(day, time(18), zone).astimezone(timezone.utc)
    n = now()
    if n > lo:
        lo = n + timedelta(minutes=15 - n.minute % 15)
        lo = lo.replace(second=0, microsecond=0)
    cursor, slots = lo, []
    for ev in agenda(db, user, lo, hi):
        if ev["id"] == ignore_id:
            continue
        if ev["start"] - cursor >= timedelta(minutes=minutes):
            slots.append((cursor, ev["start"]))
        cursor = max(cursor, ev["end"])
    if hi - cursor >= timedelta(minutes=minutes):
        slots.append((cursor, hi))
    return slots


def next_free(db, user, after: datetime, minutes: int, ignore_id=None):
    day = after.astimezone(tz(user)).date()
    for i in range(14):
        for s, f in free_slots(db, user, day + timedelta(days=i), minutes, ignore_id):
            s = max(s, after)
            if f - s >= timedelta(minutes=minutes):
                return s
    return None


# ---------- automations ----------
def next_run(user: User, trigger: dict, after: datetime | None = None) -> datetime | None:
    if trigger.get("type") != "schedule":
        return None
    after = after or now()
    zone = tz(user)
    h, m = map(int, trigger.get("time", "09:00").split(":"))
    if trigger.get("every") == "hourly":
        c = after.replace(minute=m, second=0, microsecond=0)
        return c if c > after else c + timedelta(hours=1)
    day = after.astimezone(zone).date()
    for i in range(9):
        d = day + timedelta(days=i)
        c = datetime.combine(d, time(h, m), zone).astimezone(timezone.utc)
        every = trigger.get("every", "daily")
        if c <= after or (every == "weekdays" and d.weekday() > 4):
            continue
        if every == "weekly" and d.weekday() != trigger.get("weekday", 0):
            continue
        return c
    return None


def day_bounds(user: User, offset: int = 0):
    d = now().astimezone(tz(user)).date() + timedelta(days=offset)
    lo = datetime.combine(d, time(0), tz(user)).astimezone(timezone.utc)
    hi = datetime.combine(d + timedelta(days=1), time(0), tz(user)).astimezone(timezone.utc)
    return lo, hi


def open_tasks(db: Session, user: User) -> list[Task]:
    rank = {"urgent": 0, "high": 1, "medium": 2, "low": 3}
    far = datetime.max.replace(tzinfo=timezone.utc)
    rows = db.scalars(select(Task).where(Task.user_id == user.id, Task.status != "done"))
    return sorted(rows, key=lambda t: (rank[t.priority], t.due or far))


def briefing(db: Session, user: User) -> str:
    """Computed from stored data, so it works without any AI provider."""
    events = agenda(db, user, *day_bounds(user))
    tasks = open_tasks(db, user)
    overdue = [t for t in tasks if t.due and t.due < now()]
    parts = [f"You have {len(events)} event(s) today and {len(tasks)} open task(s)."]
    upcoming = [e for e in events if e["end"] > now()]
    if upcoming:
        parts.append(f"Next: {upcoming[0]['title']} ({fmt(user, upcoming[0]['start'])}).")
    if overdue:
        parts.append(f"{len(overdue)} overdue, starting with “{overdue[0].title}”.")
    elif tasks:
        parts.append(f"Top priority: “{tasks[0].title}”.")
    if any(e["conflict"] for e in events):
        parts.append("There is a scheduling conflict to resolve.")
    return " ".join(parts)


def notify(db: Session, user: User, title: str, body: str = "", kind: str = "info", ref_id=None):
    if user.prefs.get("notifications", {}).get(kind, True):
        db.add(Notification(user_id=user.id, title=title[:200], body=body, kind=kind, ref_id=ref_id))


def run_automation(db: Session, user: User, a: Automation) -> Run:
    log, status = [], "success"
    try:
        for c in a.conditions:
            if c["type"] == "open_tasks_over":
                ok = len(open_tasks(db, user)) > int(c.get("value", 0))
            elif c["type"] == "no_events_today":
                ok = not agenda(db, user, *day_bounds(user))
            else:  # weekdays_only
                ok = now().astimezone(tz(user)).weekday() < 5
            log.append(f"Condition {c['type']}: {'met' if ok else 'not met'}")
            if not ok:
                status = "skipped"
                break
        if status == "success":
            for act in a.actions:
                kind, text = act["type"], (act.get("text") or a.name)[:200]
                if kind == "notify":
                    notify(db, user, text, "From automation: " + a.name, "automation")
                elif kind == "create_task":
                    db.add(Task(user_id=user.id, title=text))
                elif kind == "create_reminder":
                    db.add(Reminder(user_id=user.id, title=text, due=now() + timedelta(hours=1)))
                elif kind == "briefing":
                    db.flush()
                    notify(db, user, "Daily briefing", briefing(db, user), "automation")
                else:
                    raise ValueError(f"Unknown action {kind}")
                log.append(f"Action {kind}: done")
    except Exception as exc:  # recorded so the user sees the failure
        status = "failed"
        log.append(f"Error: {exc}")
    run = Run(user_id=user.id, automation_id=a.id, status=status, log=log)
    db.add(run)
    return run


# ---------- calls ----------
def telephony_ready() -> bool:
    return bool(settings.twilio_account_sid and settings.twilio_auth_token and settings.twilio_from_number)


def place_call(db: Session, user: User, call: Call):
    phone = user.prefs.get("phone", "")
    if not user.prefs.get("permissions", {}).get("calls", False):
        call.status, call.detail = "blocked", "Call permission is off."
    elif telephony_ready() and phone:
        from xml.sax.saxutils import escape
        try:
            r = httpx.post(
                f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_account_sid}/Calls.json",
                auth=(settings.twilio_account_sid, settings.twilio_auth_token), timeout=20,
                data={"To": phone, "From": settings.twilio_from_number,
                      "Twiml": f"<Response><Say>{escape(call.title)}</Say></Response>"})
            r.raise_for_status()
            call.status, call.detail = "placed", "Phone call requested from Twilio."
        except httpx.HTTPError as exc:
            call.status, call.detail = "failed", f"Twilio error: {type(exc).__name__}"
    else:
        call.status = "rang_in_app"
        call.detail = "No phone call made (telephony or phone number not configured)."
    notify(db, user, f"Call: {call.title}", call.detail, "call", call.id)


# ---------- worker tick ----------
def tick(db: Session):
    """Process due work. Rows are locked so several workers never double-fire."""
    n, touched = now(), set()

    def due(model, *where):
        return list(db.scalars(select(model).where(*where).limit(100).with_for_update(skip_locked=True)))

    for r in due(Reminder, Reminder.due <= n, Reminder.fired.is_(False), Reminder.done.is_(False)):
        r.fired = True
        notify(db, db.get(User, r.user_id), r.title, "Reminder", "reminder", r.id)
        touched.add(r.user_id)
    for c in due(Call, Call.when <= n, Call.status == "scheduled"):
        place_call(db, db.get(User, c.user_id), c)
        touched.add(c.user_id)
    for a in due(Automation, Automation.next_run <= n, Automation.enabled.is_(True)):
        user = db.get(User, a.user_id)
        run_automation(db, user, a)
        a.next_run = next_run(user, a.trigger, n)
        touched.add(a.user_id)
    db.commit()
    for uid in touched:
        publish(uid)
