import os
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
import db
from auth import get_current_user_id

router = APIRouter(prefix="/api/push", tags=["push"])

VAPID_PUBLIC_KEY = os.getenv("VAPID_PUBLIC_KEY", "")


@router.get("/vapid-public-key")
async def get_vapid_public_key():
    """프론트가 pushManager.subscribe()에 쓸 공개키. 비어있으면 Web Push가 설정 안 된 것."""
    return {"publicKey": VAPID_PUBLIC_KEY}


class SubscribeIn(BaseModel):
    endpoint: str
    keys: dict


@router.post("/subscribe")
async def subscribe(
    body: SubscribeIn,
    conn=Depends(db.get_db),
    user_id: int = Depends(get_current_user_id),
):
    p256dh = body.keys.get("p256dh", "")
    auth = body.keys.get("auth", "")
    if not body.endpoint or not p256dh or not auth:
        raise HTTPException(400, "잘못된 구독 정보입니다.")
    await conn.execute(
        """INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (endpoint) DO UPDATE SET user_id=$1, p256dh=$3, auth=$4""",
        user_id, body.endpoint, p256dh, auth,
    )
    return {"subscribed": True}


@router.delete("/subscribe")
async def unsubscribe(
    endpoint: str,
    conn=Depends(db.get_db),
    user_id: int = Depends(get_current_user_id),
):
    await conn.execute(
        "DELETE FROM push_subscriptions WHERE endpoint=$1 AND user_id=$2",
        endpoint, user_id,
    )
    return {"unsubscribed": True}
