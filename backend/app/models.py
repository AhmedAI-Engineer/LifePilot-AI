from datetime import datetime, timezone

from pgvector.sqlalchemy import Vector
from sqlalchemy import JSON, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base, UTCDateTime

EMBED_DIM = 256
now = lambda: datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(100))
    name: Mapped[str] = mapped_column(String(80))
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    token_version: Mapped[int] = mapped_column(default=0)
    prefs: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now)


class Owned:
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(UTCDateTime, default=now)


class Event(Owned, Base):
    __tablename__ = "events"
    title: Mapped[str] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text, default="")
    start: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    end: Mapped[datetime] = mapped_column(UTCDateTime)
    repeat: Mapped[str] = mapped_column(String(12), default="none")
    demo: Mapped[bool] = mapped_column(default=False)


class Goal(Owned, Base):
    __tablename__ = "goals"
    title: Mapped[str] = mapped_column(String(200))
    target_date: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    progress: Mapped[int] = mapped_column(default=0)  # used when no tasks are linked
    demo: Mapped[bool] = mapped_column(default=False)


class Task(Owned, Base):
    __tablename__ = "tasks"
    title: Mapped[str] = mapped_column(String(200))
    notes: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(12), default="todo")
    priority: Mapped[str] = mapped_column(String(8), default="medium")
    due: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    subtasks: Mapped[list] = mapped_column(JSON, default=list)
    goal_id: Mapped[int | None] = mapped_column(ForeignKey("goals.id", ondelete="SET NULL"), nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True)
    demo: Mapped[bool] = mapped_column(default=False)


class Reminder(Owned, Base):
    __tablename__ = "reminders"
    title: Mapped[str] = mapped_column(String(200))
    due: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    done: Mapped[bool] = mapped_column(default=False)
    fired: Mapped[bool] = mapped_column(default=False)
    demo: Mapped[bool] = mapped_column(default=False)


class Memory(Owned, Base):
    __tablename__ = "memories"
    category: Mapped[str] = mapped_column(String(20))
    content: Mapped[str] = mapped_column(Text)
    embedding: Mapped[list] = mapped_column(Vector(EMBED_DIM).with_variant(JSON(), "sqlite"))
    demo: Mapped[bool] = mapped_column(default=False)


class Automation(Owned, Base):
    __tablename__ = "automations"
    name: Mapped[str] = mapped_column(String(200))
    trigger: Mapped[dict] = mapped_column(JSON)
    conditions: Mapped[list] = mapped_column(JSON, default=list)
    actions: Mapped[list] = mapped_column(JSON)
    enabled: Mapped[bool] = mapped_column(default=True)
    next_run: Mapped[datetime | None] = mapped_column(UTCDateTime, nullable=True, index=True)


class Run(Owned, Base):
    __tablename__ = "automation_runs"
    automation_id: Mapped[int] = mapped_column(ForeignKey("automations.id", ondelete="CASCADE"))
    status: Mapped[str] = mapped_column(String(12))
    log: Mapped[list] = mapped_column(JSON, default=list)


class Call(Owned, Base):
    __tablename__ = "calls"
    title: Mapped[str] = mapped_column(String(200))
    when: Mapped[datetime] = mapped_column(UTCDateTime, index=True)
    status: Mapped[str] = mapped_column(String(20), default="scheduled")
    detail: Mapped[str] = mapped_column(Text, default="")
    transcript: Mapped[list] = mapped_column(JSON, default=list)


class Conversation(Owned, Base):
    __tablename__ = "conversations"
    title: Mapped[str] = mapped_column(String(200))


class Message(Owned, Base):
    __tablename__ = "messages"
    conversation_id: Mapped[int] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(10))
    content: Mapped[str] = mapped_column(Text)
    steps: Mapped[list] = mapped_column(JSON, default=list)


class Action(Owned, Base):
    """A tool call proposed by the assistant."""
    __tablename__ = "actions"
    conversation_id: Mapped[int] = mapped_column(ForeignKey("conversations.id", ondelete="CASCADE"), index=True)
    message_id: Mapped[int | None] = mapped_column(nullable=True)  # reply that proposed it
    tool: Mapped[str] = mapped_column(String(40))
    args: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(12), default="pending")
    result: Mapped[str] = mapped_column(Text, default="")


class Attachment(Owned, Base):
    __tablename__ = "attachments"
    name: Mapped[str] = mapped_column(String(200))
    text: Mapped[str] = mapped_column(Text)


class Notification(Owned, Base):
    __tablename__ = "notifications"
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(String(20), default="info")
    ref_id: Mapped[int | None] = mapped_column(nullable=True)
    read: Mapped[bool] = mapped_column(default=False)
