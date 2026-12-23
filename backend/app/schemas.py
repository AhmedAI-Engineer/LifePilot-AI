from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Title = Field(min_length=1, max_length=200)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def valid_tz(v: str) -> str:
    try:
        ZoneInfo(v)
    except (ZoneInfoNotFoundError, ValueError):
        raise ValueError("Unknown time zone")
    return v


class Register(Strict):
    email: str = Field(pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=254)
    password: str = Field(min_length=8, max_length=72)
    name: str = Field(min_length=1, max_length=80)
    timezone: str = "UTC"
    _tz = field_validator("timezone")(valid_tz)


class Login(Strict):
    email: str = Field(max_length=254)
    password: str = Field(max_length=72)


class Notifications(Strict):
    reminder: bool = True
    automation: bool = True
    call: bool = True


class Permissions(Strict):
    calendar: bool = True
    tasks: bool = True
    memory: bool = True
    automations: bool = True
    calls: bool = False


class SettingsIn(Strict):
    name: str = Field(min_length=1, max_length=80)
    timezone: str
    language: str = Field("English", max_length=30)
    autonomy: Literal["ask", "balanced", "auto"] = "balanced"
    notifications: Notifications = Notifications()
    permissions: Permissions = Permissions()
    phone: str = Field("", pattern=r"^(\+[1-9]\d{6,14})?$")
    voice: str = Field("", max_length=100)
    voice_rate: float = Field(1.0, ge=0.5, le=2)
    speak_replies: bool = False
    _tz = field_validator("timezone")(valid_tz)


class PasswordIn(Strict):
    current: str = Field(max_length=72)
    new: str = Field(min_length=8, max_length=72)


class EventIn(Strict):
    title: str = Title
    description: str = Field("", max_length=2000)
    start: datetime
    end: datetime
    repeat: Literal["none", "daily", "weekdays", "weekly", "monthly"] = "none"

    @model_validator(mode="after")
    def order(self):
        if not (self.start.tzinfo and self.end.tzinfo):
            raise ValueError("Times must include a UTC offset")
        if not 0 < (self.end - self.start).total_seconds() <= 7 * 86400:
            raise ValueError("End must be after start (7 days at most)")
        return self


class Subtask(Strict):
    title: str = Title
    done: bool = False


class TaskIn(Strict):
    title: str = Title
    notes: str = Field("", max_length=4000)
    status: Literal["todo", "doing", "done"] = "todo"
    priority: Literal["low", "medium", "high", "urgent"] = "medium"
    due: datetime | None = None
    subtasks: list[Subtask] = Field([], max_length=50)
    goal_id: int | None = None


class GoalIn(Strict):
    title: str = Title
    target_date: datetime | None = None
    progress: int = Field(0, ge=0, le=100)


class ReminderIn(Strict):
    title: str = Title
    due: datetime
    done: bool = False


class MemoryIn(Strict):
    category: Literal["preference", "person", "routine", "commitment", "goal", "work"]
    content: str = Field(min_length=1, max_length=2000)


class CallIn(Strict):
    title: str = Title
    when: datetime


class Trigger(Strict):
    type: Literal["schedule", "manual"]
    every: Literal["hourly", "daily", "weekdays", "weekly"] | None = None
    time: str = Field("09:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    weekday: int | None = Field(None, ge=0, le=6)


class Condition(Strict):
    type: Literal["open_tasks_over", "no_events_today", "weekdays_only"]
    value: int = Field(0, ge=0, le=1000)


class Step(Strict):
    type: Literal["notify", "create_task", "create_reminder", "briefing"]
    text: str = Field("", max_length=200)


class AutomationIn(Strict):
    name: str = Title
    trigger: Trigger
    conditions: list[Condition] = Field([], max_length=5)
    actions: list[Step] = Field(min_length=1, max_length=10)
    enabled: bool = True


class ChatIn(Strict):
    text: str = Field(min_length=1, max_length=4000)
    conversation_id: int | None = None
    attachment_ids: list[int] = Field([], max_length=5)


class Text(Strict):
    text: str = Field(min_length=1, max_length=4000)


class Decision(Strict):
    decision: Literal["approve", "reject", "cancel", "edit"]
    args: dict | None = None


class Transcript(Strict):
    transcript: list[str] = Field(max_length=500)
