import os

os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "sqlite:///./test.db")
os.environ["RUN_WORKER_IN_API"] = "false"
os.environ["ANTHROPIC_API_KEY"] = ""
os.environ["REDIS_URL"] = ""
os.environ["TWILIO_ACCOUNT_SID"] = ""

import pytest
from fastapi.testclient import TestClient

from app.db import Base, engine
from app.main import app


@pytest.fixture
def make_client():
    Base.metadata.drop_all(engine)
    opened = []

    def make(email="a@example.com"):
        c = TestClient(app)
        c.__enter__()
        opened.append(c)
        r = c.post("/api/auth/register", json={"email": email, "password": "password123",
                                               "name": "Test", "timezone": "Asia/Karachi"})
        assert r.status_code == 201, r.text
        return c

    yield make
    for c in opened:
        c.__exit__(None, None, None)


@pytest.fixture
def client(make_client):
    return make_client()
