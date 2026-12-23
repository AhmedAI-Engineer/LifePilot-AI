import json
from datetime import datetime, timedelta, timezone

from app.core import tick
from app.db import SessionLocal


def now():
    return datetime.now(timezone.utc)


def chat(c, text, **kw):
    r = c.post("/api/chat", json={"text": text, **kw})
    assert r.status_code == 200, r.text
    events = [json.loads(line) for line in r.text.splitlines()]
    assert events[-1]["type"] == "done", events
    detail = c.get(f"/api/conversations/{events[-1]['conversation_id']}").json()
    return "".join(e.get("text", "") for e in events if e["type"] == "token"), detail


def settings(c, **kw):
    me = c.get("/api/me").json()
    me.pop("id"), me.pop("email")
    assert c.put("/api/me", json={**me, **kw}).status_code == 200


def work():
    with SessionLocal() as db:
        tick(db)


def test_auth_required_and_login(client):
    client.post("/api/auth/logout")
    assert client.get("/api/tasks").status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "nope"}).status_code == 401
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "password123"}).status_code == 200
    assert client.get("/api/tasks").status_code == 200


def test_logout_all_revokes_old_token(client):
    old = client.cookies.get("lp_session")
    client.post("/api/auth/logout-all")
    client.cookies.set("lp_session", old)
    assert client.get("/api/me").status_code == 401


def test_users_cannot_touch_each_others_data(make_client):
    a, b = make_client("a@example.com"), make_client("b@example.com")
    task = a.post("/api/tasks", json={"title": "private"}).json()
    goal = a.post("/api/goals", json={"title": "mine"}).json()
    assert b.get("/api/tasks").json() == []
    assert b.put(f"/api/tasks/{task['id']}", json={"title": "x"}).status_code == 404
    assert b.delete(f"/api/tasks/{task['id']}").status_code == 404
    assert b.post("/api/tasks", json={"title": "x", "goal_id": goal["id"]}).status_code == 404


def test_validation_and_csrf(client):
    assert client.post("/api/tasks", json={"title": "  "}).status_code == 422
    t = now().isoformat()
    assert client.post("/api/events", json={"title": "bad", "start": t, "end": t}).status_code == 422
    assert client.post("/api/tasks", json={"title": "x"}, headers={"origin": "https://evil.test"}).status_code == 403


def test_reminder_command_and_worker(client):
    text, _ = chat(client, "Remind me tomorrow at 8 AM to stretch")
    assert "08:00 AM" in text
    r = client.get("/api/reminders").json()[0]
    assert r["title"] == "stretch" and "T03:00:00" in r["due"]  # 8 AM Karachi
    client.put(f"/api/reminders/{r['id']}", json={"title": "stretch", "due": (now() - timedelta(minutes=1)).isoformat()})
    work()
    work()
    assert [n["title"] for n in client.get("/api/notifications").json()] == ["stretch"]


def test_call_needs_approval_and_permission(client):
    _, d = chat(client, "Call me at 7 AM")
    assert d["actions"][0]["status"] == "failed" and client.get("/api/calls").json() == []  # permission off
    settings(client, permissions={"calls": True})
    _, d = chat(client, "Call me at 7 AM")
    aid = d["actions"][0]["id"]
    args = {**d["actions"][0]["args"], "title": "Gym"}
    assert client.post(f"/api/actions/{aid}", json={"decision": "edit", "args": args}).status_code == 200
    assert client.post(f"/api/actions/{aid}", json={"decision": "approve"}).json()["status"] == "done"
    assert client.post(f"/api/actions/{aid}", json={"decision": "approve"}).status_code == 409
    assert client.get("/api/calls").json()[0]["title"] == "Gym"


def test_reject_leaves_no_data(client):
    client.post("/api/tasks", json={"title": "write report"})
    _, d = chat(client, "Organize my day")
    client.post(f"/api/actions/{d['actions'][0]['id']}", json={"decision": "reject"})
    assert client.get("/api/events").json() == []


def test_autonomy_ask_holds_safe_writes(client):
    settings(client, autonomy="ask")
    _, d = chat(client, "Add task buy milk")
    assert d["actions"][0]["status"] == "pending" and client.get("/api/tasks").json() == []


def test_all_example_commands_map_to_tools(client):
    settings(client, permissions={"calls": True})
    client.post("/api/tasks", json={"title": "late", "due": (now() - timedelta(days=1)).isoformat()})
    for command, tool in [
        ("Organize my day", "organize_day"), ("Schedule my meetings", "organize_day"),
        ("Follow up on unfinished tasks", "follow_up"), ("Prepare me for my interview", "prepare_interview"),
        ("Call me at 7 AM", "schedule_call"), ("Find free time in my calendar", "find_free_time"),
        ("Create an automation for my daily routine", "create_automation"),
        ("Remember that I like tea", "remember"), ("Schedule design review on Friday at 3 PM", "create_event"),
    ]:
        _, d = chat(client, command)
        a = d["actions"][-1]
        assert a["tool"] == tool, command
        if a["status"] == "pending":
            a = client.post(f"/api/actions/{a['id']}", json={"decision": "approve"}).json()
        assert a["status"] == "done", (command, a["result"])


def test_recurrence_conflict_and_reschedule(client):
    start = (now() + timedelta(days=2)).replace(hour=5, minute=0, second=0, microsecond=0)  # 10 AM local
    ev = lambda title, repeat: client.post("/api/events", json={
        "title": title, "start": start.isoformat(), "end": (start + timedelta(hours=1)).isoformat(),
        "repeat": repeat}).json()
    ev("series", "daily")
    one = ev("one", "none")
    q = {"start": start.isoformat(), "end": (start + timedelta(days=3)).isoformat()}
    items = client.get("/api/agenda", params=q).json()
    assert len(items) == 4 and sum(i["conflict"] for i in items) == 2
    assert client.post(f"/api/events/{one['id']}/reschedule").status_code == 200
    assert not any(i["conflict"] for i in client.get("/api/agenda", params=q).json())


def test_automation_run_history_and_schedule(client):
    spec = client.post("/api/automations/draft", json={"text": "every weekday at 8 am remind me to review inbox"}).json()
    assert spec["trigger"]["every"] == "weekdays" and spec["trigger"]["time"] == "08:00"
    a = client.post("/api/automations", json=spec).json()
    assert a["next_run"]
    assert client.post(f"/api/automations/{a['id']}/run").json()["status"] == "success"
    assert len(client.get("/api/runs").json()) == 1
    paused = client.put(f"/api/automations/{a['id']}", json={**spec, "enabled": False}).json()
    assert paused["next_run"] is None


def test_memory_search(client):
    for c in ("Sara is my manager", "I run on Sunday mornings"):
        client.post("/api/memories", json={"category": "person", "content": c})
    assert client.get("/api/memory-search", params={"q": "who is my manager"}).json()[0]["content"].startswith("Sara")


def test_ics_round_trip_attachments_demo_export(client):
    start = now().replace(microsecond=0) + timedelta(days=1)
    client.post("/api/events", json={"title": "A, B", "start": start.isoformat(),
                                     "end": (start + timedelta(hours=1)).isoformat()})
    ics = client.get("/api/calendar.ics").text
    client.delete(f"/api/events/{client.get('/api/events').json()[0]['id']}")
    assert client.post("/api/calendar/import", files={"file": ("c.ics", ics)}).json()["added"] == 1
    assert client.get("/api/events").json()[0]["title"] == "A, B"
    assert client.post("/api/attachments", files={"file": ("x.exe", b"1")}).status_code == 415
    assert client.post("/api/attachments", files={"file": ("x.txt", b"hi")}).status_code == 201
    client.post("/api/demo")
    assert client.get("/api/overview").json()["open"] == 3
    client.delete("/api/demo")
    assert client.get("/api/overview").json()["open"] == 0
    assert "events" in client.get("/api/export").json()


def test_websocket_receives_changes(client):
    ticket = client.get("/api/ws-ticket").json()["ticket"]
    with client.websocket_connect(f"/ws?ticket={ticket}") as ws:
        client.post("/api/tasks", json={"title": "ping"})
        assert ws.receive_text() == "changed"


def test_actions_are_linked_to_their_reply_and_account_deletion(client):
    _, d = chat(client, "Add task link check")
    assert d["actions"][0]["message_id"] == d["messages"][-1]["id"]
    r = client.request("DELETE", "/api/me", json={"email": "a@example.com", "password": "password123"})
    assert r.status_code == 200
    assert client.post("/api/auth/login", json={"email": "a@example.com", "password": "password123"}).status_code == 401
