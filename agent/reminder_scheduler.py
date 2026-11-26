"""독서모임 시작 10분 전 Web Push 알림 스케줄러.

기존 dive.py의 _auto_close_stale_rooms는 "누군가 API를 호출할 때" 돌기 때문에, 아무도 요청을
안 보내는 순간엔 절대 실행되지 않는다. 하지만 알림은 그 순간에 아무도 앱을 보고 있지 않아도
먼저 가서 띄워줘야 하는 것이라 — 요청과 무관하게 스스로 깨어나는 백그라운드 스케줄러가 필요하다.
APScheduler로 1분마다 돌며, 시작 10분 전 구간에 들어온 방을 찾아 참가자들에게 푸시를 보낸다.
"""
import asyncio
import json
import logging
import os
from datetime import datetime, timedelta

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from pywebpush import webpush, WebPushException

from db import get_pool

_log = logging.getLogger("bookstory.reminder")

VAPID_PRIVATE_KEY = os.getenv("VAPID_PRIVATE_KEY", "")
VAPID_CLAIM_EMAIL = os.getenv("VAPID_CLAIM_EMAIL", "mailto:admin@example.com")

REMINDER_MINUTES_BEFORE = 10

scheduler = AsyncIOScheduler()


async def _send_push(conn, sub, room_title: str, room_id: int):
    def _do_send():
        return webpush(
            subscription_info={
                "endpoint": sub["endpoint"],
                "keys": {"p256dh": sub["p256dh"], "auth": sub["auth"]},
            },
            data=json.dumps({
                "title": "독서모임이 곧 시작해요",
                "body": f"'{room_title}' 모임이 {REMINDER_MINUTES_BEFORE}분 후 시작됩니다.",
                "room_id": room_id,
            }),
            vapid_private_key=VAPID_PRIVATE_KEY,
            vapid_claims={"sub": VAPID_CLAIM_EMAIL},
        )
    try:
        # pywebpush(requests 기반)는 동기 호출이라, 그대로 부르면 이벤트 루프를 블로킹한다.
        await asyncio.to_thread(_do_send)
    except WebPushException as e:
        status = getattr(e.response, "status_code", None)
        if status in (404, 410):
            # 브라우저가 구독을 해지했거나 만료됨 — 계속 재시도하지 않도록 지운다.
            await conn.execute("DELETE FROM push_subscriptions WHERE endpoint=$1", sub["endpoint"])
        else:
            _log.warning("push 전송 실패(%s): %s", status, e)


async def _check_and_send_reminders():
    pool = get_pool()
    if not pool or not VAPID_PRIVATE_KEY:
        return
    async with pool.acquire() as conn:
        window_start = datetime.now() + timedelta(minutes=REMINDER_MINUTES_BEFORE)
        window_end = window_start + timedelta(minutes=1)
        rooms = await conn.fetch(
            """SELECT id, title FROM dive_rooms
               WHERE status != 'ended' AND reminder_sent = FALSE
                 AND scheduled_at >= $1 AND scheduled_at < $2""",
            window_start, window_end,
        )
        for room in rooms:
            participant_ids = await conn.fetch(
                "SELECT DISTINCT user_id FROM dive_participants WHERE room_id=$1", room["id"],
            )
            user_ids = [p["user_id"] for p in participant_ids if p["user_id"] is not None]
            if user_ids:
                subs = await conn.fetch(
                    "SELECT * FROM push_subscriptions WHERE user_id = ANY($1::int[])", user_ids,
                )
                for sub in subs:
                    await _send_push(conn, sub, room["title"], room["id"])
            # 참가자가 없어도(아무도 안 받아도) 다시 체크하지 않도록 항상 플래그는 세운다.
            await conn.execute("UPDATE dive_rooms SET reminder_sent = TRUE WHERE id=$1", room["id"])


def start_scheduler():
    scheduler.add_job(_check_and_send_reminders, "interval", minutes=1, id="dive_reminder_check", misfire_grace_time=55)
    scheduler.start()


def stop_scheduler():
    scheduler.shutdown(wait=False)
