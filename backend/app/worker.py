"""Durable scheduler. State lives in PostgreSQL, so restarts lose nothing.
Run separately with `python -m app.worker` (set RUN_WORKER_IN_API=false)."""
import logging
import threading

from .config import settings
from .core import publishers, tick
from .db import SessionLocal, init_db


def redis_client():
    if not settings.redis_url:
        return None
    import redis
    try:
        r = redis.from_url(settings.redis_url)
        r.ping()
        return r
    except redis.RedisError:
        logging.warning("Redis unreachable; live push limited to this process")
        return None


def loop_forever(stop: threading.Event, interval: float = 3):
    while not stop.is_set():
        try:
            with SessionLocal() as db:
                tick(db)
        except Exception:
            logging.exception("worker tick failed")
        stop.wait(interval)


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    init_db()
    if r := redis_client():
        publishers.append(lambda uid: r.publish("lifepilot", uid))
    loop_forever(threading.Event())
