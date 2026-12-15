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
        # 예전엔 "정확히 10분~11분 전"이라는 1분짜리 슬라이스만 봤다 — 틱이 한 번이라도
        # 밀리거나(재시작, 느린 쿼리 등) 55초를 넘기면 그 방은 그 슬라이스가 다시 돌아오지
        # 않아 영영 알림을 못 받았다. 대신 "아직 안 보냈고, 10분 이내로 다가온 모든 방"을
        # 매번 다시 조회하는 방식으로 바꿔 놓치면 다음 틱에 바로 따라잡게 한다. 다만 아주
        # 오래 방치된(스윕이 안 된) 과거 시각 방까지 뒤늦게 쏘는 건 막기 위해 하한도 둔다.
        due_before = datetime.now() + timedelta(minutes=REMINDER_MINUTES_BEFORE)
        not_before = datetime.now() - timedelta(hours=1)
        rooms = await conn.fetch(
            """SELECT id, title FROM dive_rooms
               WHERE status != 'ended' AND reminder_sent = FALSE
                 AND scheduled_at <= $1 AND scheduled_at > $2""",
            due_before, not_before,
        )
        for room in rooms:
            try:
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
            except Exception:
                # 한 방에서 예기치 않은 에러(DB 일시 오류 등)가 나도, 같은 틱의 나머지 방들은
                # 계속 처리돼야 한다 — 여기서 reminder_sent를 안 세워서 다음 틱에 재시도된다.
                _log.exception("방 %s 리마인더 처리 중 오류", room["id"])


def start_scheduler():
    scheduler.add_job(_check_and_send_reminders, "interval", minutes=1, id="dive_reminder_check", misfire_grace_time=55)
    scheduler.start()


def stop_scheduler():
    scheduler.shutdown(wait=False)
