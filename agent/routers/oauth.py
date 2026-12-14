import os
import httpx
import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Query
from db import get_db
from auth import create_token

router = APIRouter(prefix="/api/auth", tags=["auth"])

KAKAO_CLIENT_ID = os.getenv("KAKAO_CLIENT_ID", "")
NAVER_CLIENT_ID = os.getenv("NAVER_OAUTH_CLIENT_ID", "")
NAVER_CLIENT_SECRET = os.getenv("NAVER_OAUTH_CLIENT_SECRET", "")
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")


@router.post("/kakao/callback")
async def kakao_callback(code: str = Query(...), redirect_uri: str = Query(None), conn=Depends(get_db)):
    if not KAKAO_CLIENT_ID:
        raise HTTPException(400, "카카오 OAuth가 설정되지 않았습니다.")

    async with httpx.AsyncClient() as client:
        token_res = await client.post(
            "https://kauth.kakao.com/oauth/token",
            data={
                "grant_type": "authorization_code",
                "client_id": KAKAO_CLIENT_ID,
                "redirect_uri": redirect_uri or os.getenv("FRONTEND_URL", "http://localhost:8080"),
                "code": code,
            },
        )
        if not token_res.is_success:
            raise HTTPException(400, "카카오 토큰 교환 실패")

        access_token = token_res.json().get("access_token")
        user_res = await client.get(
            "https://kapi.kakao.com/v2/user/me",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if not user_res.is_success:
            raise HTTPException(400, "카카오 사용자 정보 조회 실패")

        d = user_res.json()
        oauth_id = str(d["id"])
        account = d.get("kakao_account", {})
        name = account.get("profile", {}).get("nickname") or f"카카오{oauth_id[:6]}"
        email = account.get("email", "") or None
        # 카카오가 "이 이메일이 실제로 본인 소유임을 확인했다"고 보장하는 플래그.
        email_verified = bool(account.get("is_email_verified"))

    return await _get_or_create(conn, "kakao", oauth_id, name, email, email_verified)


@router.post("/naver/callback")
async def naver_callback(code: str = Query(...), redirect_uri: str = Query(None), conn=Depends(get_db)):
    if not NAVER_CLIENT_ID:
        raise HTTPException(400, "네이버 OAuth가 설정되지 않았습니다.")

    async with httpx.AsyncClient() as client:
        token_res = await client.get(
            "https://nid.naver.com/oauth2.0/token",
            params={
                "grant_type": "authorization_code",
                "client_id": NAVER_CLIENT_ID,
                "client_secret": NAVER_CLIENT_SECRET,
                "redirect_uri": redirect_uri or os.getenv("FRONTEND_URL", "http://localhost:8080"),
                "code": code,
                "state": "bookstory",
            },
        )
        if not token_res.is_success:
            raise HTTPException(400, "네이버 토큰 교환 실패")

        access_token = token_res.json().get("access_token")
        user_res = await client.get(
            "https://openapi.naver.com/v1/nid/me",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if not user_res.is_success:
            raise HTTPException(400, "네이버 사용자 정보 조회 실패")

        d = user_res.json().get("response", {})
        oauth_id = d.get("id", "")
        name = d.get("name") or d.get("nickname") or f"네이버{oauth_id[:6]}"
        email = d.get("email") or None
        # 네이버 프로필 API는 별도의 "이메일 인증됨" 플래그를 내려주지 않는다 — 네이버 계정 자체가
        # 본인 이메일로 가입된 것이 보장되므로, email이 존재하면 인증된 것으로 간주한다.
        email_verified = bool(email)

    return await _get_or_create(conn, "naver", oauth_id, name, email, email_verified)


@router.post("/google/callback")
async def google_callback(code: str = Query(...), redirect_uri: str = Query(None), conn=Depends(get_db)):
    if not GOOGLE_CLIENT_ID:
        raise HTTPException(400, "구글 OAuth가 설정되지 않았습니다.")

    async with httpx.AsyncClient() as client:
        token_res = await client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": GOOGLE_CLIENT_ID,
                "client_secret": GOOGLE_CLIENT_SECRET,
                "redirect_uri": redirect_uri or os.getenv("FRONTEND_URL", "http://localhost:8080"),
                "grant_type": "authorization_code",
            },
        )
        if not token_res.is_success:
            raise HTTPException(400, "구글 토큰 교환 실패")

        access_token = token_res.json().get("access_token")
        user_res = await client.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if not user_res.is_success:
            raise HTTPException(400, "구글 사용자 정보 조회 실패")

        d = user_res.json()
        oauth_id = d.get("id", "")
        name = d.get("name") or f"구글{oauth_id[:6]}"
        email = d.get("email") or None
        # 구글이 이 이메일 주소의 소유를 확인했는지 여부.
        email_verified = bool(d.get("verified_email"))

    return await _get_or_create(conn, "google", oauth_id, name, email, email_verified)


async def _get_or_create(conn, provider: str, oauth_id: str, name: str, email, email_verified: bool = False):
    row = await conn.fetchrow(
        "SELECT * FROM users WHERE oauth_provider = $1 AND oauth_id = $2",
        provider, oauth_id,
    )

    # provider가 이메일 소유를 확인해준 경우에만 "같은 이메일 = 같은 사람"으로 보고 기존 계정에
    # 자동으로 연결한다. 미인증 이메일을 믿고 연결하면, provider가 검증 안 된 이메일 주소를
    # 그대로 돌려주는 경우 그 이메일을 쓰는 기존 계정에 로그인당할 수 있다(계정 탈취).
    if not row and email and email_verified:
        row = await conn.fetchrow(
            "SELECT * FROM users WHERE email = $1", email
        )
        if row:
            row = await conn.fetchrow(
                "UPDATE users SET oauth_provider=$1, oauth_id=$2 WHERE id=$3 RETURNING *",
                provider, oauth_id, row["id"],
            )

    if not row:
        # users.name에는 유니크 인덱스가 있으므로, 이미 쓰이는 닉네임이면 충돌한다 —
        # oauth_id 뒷자리를 붙여 재시도하고, 그마저 겹치면(사실상 불가능하지만) provider+oauth_id로
        # 완전히 유일한 이름을 만든다.
        candidates = [name, f"{name}{oauth_id[-4:]}", f"{name}_{provider}_{oauth_id}"]
        for candidate_name in candidates:
            try:
                row = await conn.fetchrow(
                    "INSERT INTO users (name, oauth_provider, oauth_id, email) VALUES ($1,$2,$3,$4) RETURNING *",
                    candidate_name, provider, oauth_id, email,
                )
                break
            except asyncpg.UniqueViolationError:
                continue

    token = create_token(row["id"])
    user_dict = {k: v for k, v in dict(row).items() if k not in ("oauth_id", "password_hash")}
    return {"token": token, "user": user_dict}
