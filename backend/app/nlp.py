"""Deterministic intent parser used when no AI provider key is configured."""
import re
from datetime import datetime, time, timedelta, timezone

from .core import tz
from .models import User, now

DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
TIME = r"\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b|\bat\s+(\d{1,2})(?::(\d{2}))?\b"


def parse_when(user: User, text: str) -> tuple[datetime | None, str]:
    """Return (UTC datetime or None, text with the time phrase removed)."""
    rest, local = text, now().astimezone(tz(user))
    rel = re.search(r"\bin\s+(\d+)\s*(minute|min|hour|day)s?\b", rest, re.I)
    if rel:
        unit = {"min": "minutes", "minute": "minutes", "hour": "hours", "day": "days"}[rel[2].lower()]
        return now() + timedelta(**{unit: min(int(rel[1]), 10000)}), rest.replace(rel[0], "")
    day = None
    m = re.search(r"\b(today|tonight|tomorrow)\b", rest, re.I)
    if m:
        day = local.date() + timedelta(days=1 if m[1].lower() == "tomorrow" else 0)
    else:
        m = re.search(r"\b(?:on\s+|next\s+)?(" + "|".join(DAYS) + r")\b", rest, re.I)
        if m:
            day = local.date() + timedelta(days=(DAYS.index(m[1].lower()) - local.weekday()) % 7 or 7)
    if m:
        rest = rest.replace(m[0], "")
    t = re.search(TIME, rest, re.I)
    clock = None
    if t:
        h, mi = int(t[1] or t[4]), int(t[2] or t[5] or 0)
        ap = (t[3] or "").lower()
        if ap:
            h = h % 12 + (12 if ap == "pm" else 0) if 1 <= h <= 12 else 99
        if h < 24 and mi < 60:
            clock, rest = time(h, mi), rest.replace(t[0], "")
    if day is None and clock is None:
        return None, rest
    when = datetime.combine(day or local.date(), clock or time(9), tz(user))
    if day is None and when <= local:
        when += timedelta(days=1)
    return when.astimezone(timezone.utc), rest


def _clean(s: str, *prefixes: str) -> str:
    for p in prefixes:
        s = re.sub(p, "", s, flags=re.I)
    return re.sub(r"\s+", " ", s).strip(" .,!?:-")[:200]


def parse_automation(text: str) -> dict:
    low = text.lower()
    every = ("hourly" if "hour" in low else "weekdays" if "weekday" in low
             else "weekly" if "week" in low or any(d in low for d in DAYS) else "daily")
    t = re.search(TIME, text, re.I)
    hour, minute = 8, 0
    if t:
        hour, minute = int(t[1] or t[4]), int(t[2] or t[5] or 0)
        if t[3]:
            hour = hour % 12 + (12 if t[3].lower() == "pm" else 0)
    trigger = {"type": "schedule", "every": every, "time": f"{hour % 24:02d}:{minute % 60:02d}"}
    if every == "weekly":
        trigger["weekday"] = next((i for i, d in enumerate(DAYS) if d in low), 0)
    what = _clean(re.sub(TIME, "", text, flags=re.I),
                  r"^.*?\bautomation\b\s*(for|to|that)?",
                  r"\b(every|each)\s+(day|weekday|week|hour|morning|evening|" + "|".join(DAYS) + r")s?\b",
                  r"\b(daily|weekly|hourly)\b", r"\bremind me to\b") or "Daily routine"
    if re.search(r"brief|routine|summary|plan my day", low):
        actions = [{"type": "briefing", "text": what}]
    elif "task" in low:
        actions = [{"type": "create_task", "text": what}]
    else:
        actions = [{"type": "notify", "text": what}]
    return {"name": what[:1].upper() + what[1:], "trigger": trigger, "conditions": [], "actions": actions}


def plan(user: User, text: str) -> list[dict]:
    low = text.lower().strip()
    when, rest = parse_when(user, text)
    iso = when.isoformat() if when else None
    call = lambda tool, **args: [{"tool": tool, "args": args}]

    if "automat" in low or re.search(r"\bevery (day|week|weekday|morning|hour)", low):
        return call("create_automation", **parse_automation(text))
    if low.startswith("remind me") or "set a reminder" in low:
        title = _clean(rest, r"^\s*(please )?(remind me|set a reminder)", r"^\s*(to|about|for)\b") or "Reminder"
        return call("create_reminder", title=title, due=iso) if iso else []
    if re.search(r"\bcall me\b|schedule a call", low):
        title = _clean(rest, r"^.*?(call me|schedule a call)", r"^\s*(to|about|for)\b") or "Wake-up call"
        return call("schedule_call", title=title, when=iso) if iso else []
    if re.search(r"free (time|slot)|when am i free", low):
        return call("find_free_time", date=iso)
    if re.search(r"organi[sz]e|plan (my|the) day|schedule my (meetings|tasks|day)", low):
        return call("organize_day", date=iso)
    if re.search(r"follow[ -]?up|unfinished", low):
        return call("follow_up")
    if "interview" in low and re.search(r"prep|ready", low):
        return call("prepare_interview", when=iso)
    if re.match(r"(please )?(remember|note) ", low):
        return call("remember", content=_clean(text, r"^\s*(please )?(remember|note)( that)?"),
                    category="preference")
    if m := re.match(r"(?:add|create|new) (?:a )?(task|goal)\b(.*)", rest.strip(), re.I):
        title = _clean(m[2], r"^\s*(to|called|:)")
        if not title:
            return []
        return (call("create_goal", title=title) if m[1].lower() == "goal"
                else call("create_task", title=title, due=iso))
    if iso and re.match(r"(schedule|book|add|create|set up|put)\b", low):
        title = _clean(rest, r"^\s*(schedule|book|add|create|set up|put)\b", r"^\s*(a|an)\b",
                       r"\b(to|on|in) (my )?calendar\b")
        return call("create_event", title=title or "Meeting", start=iso, minutes=60)
    if re.search(r"agenda|my schedule|briefing|what('s| is) (on )?(today|my day)", low):
        return call("briefing")
    return []
