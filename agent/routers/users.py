import os
import secrets
import asyncpg
from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile, File
from pydantic import BaseModel, Field
from typing import Optional
import db
from auth import create_token, get_current_user_id, optional_user_id, hash_password, verify_password
from rate_limiter import limiter

router = APIRouter(prefix="/api/users")

UPLOADS_DIR = os.path.join(os.path.dirname(__file__), "..", "uploads", "voice_samples")
os.makedirs(UPLOADS_DIR, exist_ok=True)

MAX_VOICE_SIZE = 20 * 1024 * 1024  # 20MB

ALLOWED_AUDIO_TYPES = {
    "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-wav",
    "audio/ogg", "audio/webm", "video/webm", "audio/m4a",
}


class UserIn(BaseModel):
    name: str
    password: str = Field(min_length=4)
    gender: str = "기타"
    age: int = 20
    location: str = ""
    lat: Optional[float] = None
    lng: Optional[float] = None


class LoginIn(BaseModel):
    name: str
    password: str


class SetInitialPasswordIn(BaseModel):
    password: str = Field(min_length=4)


def _public_user(row) -> dict:
    """본인에게 돌려줄 전체 프로필(로그인/가입/수정 응답 전용) — password_hash만 제거."""
    d = dict(row)
    d.pop("password_hash", None)
    return d


def _public_profile(row) -> dict:
    """타인에게 공개해도 되는 최소 필드만 — 화이트리스트 방식.
    예전에는 _public_user()를 그대로 써서 lat/lng(정확한 집 위치), email, oauth_id,
    voice_sample 경로까지 인증 없이 누구나 /api/users/{id}로 긁어갈 수 있었다."""
    return {
        "id": row["id"],
        "name": row["name"],
        "location": row["location"],
        "profile_image": row["profile_image"],
    }


class UserUpdate(BaseModel):
    name: Optional[str] = None
    gender: Optional[str] = None
    age: Optional[int] = None
    location: Optional[str] = None
    lat: Optional[float] = None
    lng: Optional[float] = None
    stats_public: Optional[bool] = None
    allow_whisper: Optional[bool] = None
    profile_image: Optional[str] = None  # base64 데이터 URL, 빈 문자열이면 제거


@router.post("")
@limiter.limit("10/hour")
async def register_user(request: Request, body: UserIn, conn=Depends(db.get_db)):
    existing = await conn.fetchval("SELECT 1 FROM users WHERE name = $1", body.name)
    if existing:
        raise HTTPException(409, "이미 사용 중인 이름입니다.")
    # 위 체크와 실제 INSERT 사이에 동시에 같은 이름으로 가입하는 레이스가 있을 수 있다 —
    # DB의 유니크 인덱스(users_name_unique_idx)가 최종 방어선이므로 위반 시 409로 변환한다.
    try:
        row = await conn.fetchrow(
            """INSERT INTO users (name, password_hash, gender, age, location, lat, lng)
               VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *""",
            body.name, hash_password(body.password), body.gender, body.age, body.location, body.lat, body.lng,
        )
    except asyncpg.UniqueViolationError:
        raise HTTPException(409, "이미 사용 중인 이름입니다.")
    user = _public_user(row)
    token = create_token(user["id"])
    return {"user": user, "token": token}


@router.post("/login")
@limiter.limit("20/15minutes")
async def login_user(request: Request, body: LoginIn, conn=Depends(db.get_db)):
    rows = await conn.fetch(
        "SELECT * FROM users WHERE name = $1 ORDER BY created_at DESC", body.name,
    )
    if not rows:
        raise HTTPException(404, "해당 이름의 사용자를 찾을 수 없습니다.")

    needs_setup = False
    for row in rows:
        if row["password_hash"]:
            if verify_password(body.password, row["password_hash"]):
                user = _public_user(row)
                token = create_token(user["id"])
                return {"user": user, "token": token}
        else:
            needs_setup = True

    if needs_setup:
        raise HTTPException(409, "비밀번호가 설정되지 않은 소셜 로그인 계정입니다. 카카오/네이버/구글 로그인을 이용해주세요.")
    raise HTTPException(401, "이름 또는 비밀번호가 일치하지 않습니다.")


@router.post("/set-initial-password")
@limiter.limit("10/hour")
async def set_initial_password(
    request: Request,
    body: SetInitialPasswordIn,
    conn=Depends(db.get_db),
    user_id: int = Depends(get_current_user_id),
):
    """비밀번호 없이 가입한 계정(대부분 소셜 로그인)에 처음으로 비밀번호를 설정해, 이후 이름+비밀번호로도
    로그인할 수 있게 한다. 반드시 본인(로그인 토큰의 user_id) 계정에만 적용된다 — 예전에는 공개된
    표시 이름(name)만 알면 password_hash가 비어있는 아무 계정에나 비밀번호를 걸 수 있는 계정 탈취
    구멍이었다(이름은 게시글/댓글 등에서 누구나 볼 수 있으므로)."""
    row = await conn.fetchrow("SELECT * FROM users WHERE id = $1 AND password_hash IS NULL", user_id)
    if not row:
        raise HTTPException(400, "이미 비밀번호가 설정된 계정이거나 존재하지 않는 계정입니다.")
    updated = await conn.fetchrow(
        "UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING *",
        hash_password(body.password), user_id,
    )
    user = _public_user(updated)
    token = create_token(user["id"])
    return {"user": user, "token": token}


ADMIN_ACCOUNT_NAME = "테스트유저"
ADMIN_ENTRY_PASSWORD = os.getenv("ADMIN_ENTRY_PASSWORD", "2345")


class AdminLoginIn(BaseModel):
    password: str


@router.post("/admin-login")
@limiter.limit("5/minute")
async def admin_login(request: Request, body: AdminLoginIn, conn=Depends(db.get_db)):
    """고정된 관리자 계정으로 진입. 일반 로그인/회원가입과는 별개의 우회 경로."""
    # secrets.compare_digest로 타이밍 공격(문자가 맞을 때마다 비교가 조금씩 느려지는 걸로
    # 한 글자씩 추측)을 막는다 — 4자리 고정 비밀번호라 레이트리밋만으론 부족하다.
    if not secrets.compare_digest(body.password, ADMIN_ENTRY_PASSWORD):
        raise HTTPException(401, "비밀번호가 일치하지 않습니다.")

    row = await conn.fetchrow(
        "SELECT * FROM users WHERE name = $1 ORDER BY created_at DESC LIMIT 1", ADMIN_ACCOUNT_NAME,
    )
    if not row:
        row = await conn.fetchrow(
            """INSERT INTO users (name, is_admin, gender, age, location)
               VALUES ($1, TRUE, '기타', 20, '서울') RETURNING *""",
            ADMIN_ACCOUNT_NAME,
        )
    elif not row["is_admin"]:
        row = await conn.fetchrow(
            "UPDATE users SET is_admin = TRUE WHERE id = $1 RETURNING *", row["id"],
        )

    user = _public_user(row)
    token = create_token(user["id"])
    return {"user": user, "token": token}


@router.get("/{user_id}/stats")
async def get_user_stats(
    user_id: int,
    conn=Depends(db.get_db),
    caller_id: Optional[int] = Depends(optional_user_id),
):
    row = await conn.fetchrow("""
        SELECT
            u.id, u.name, u.stats_public,
            COUNT(DISTINCT rb.id)::int AS books_count,
            COALESCE(SUM(rl.duration_seconds), 0)::int AS total_seconds
        FROM users u
        LEFT JOIN read_books rb ON rb.user_id = u.id
        LEFT JOIN reading_logs rl ON rl.user_id = u.id
        WHERE u.id = $1
        GROUP BY u.id, u.name, u.stats_public
    """, user_id)
    if not row:
        raise HTTPException(404, "사용자를 찾을 수 없습니다.")
    d = dict(row)
    # 본인이 "독서 통계 공개"를 꺼뒀으면 본인 외에는 숫자를 못 보게 가린다 —
    # 예전엔 이 플래그를 응답에 담아주기만 하고 실제로 걸러내진 않았다.
    if not d["stats_public"] and caller_id != user_id:
        d["books_count"] = None
        d["total_seconds"] = None
    return d


@router.get("/{user_id}")
async def get_user(user_id: int, conn=Depends(db.get_db)):
    row = await conn.fetchrow("SELECT * FROM users WHERE id = $1", user_id)
    if not row:
        raise HTTPException(404, "사용자를 찾을 수 없습니다.")
    return _public_profile(row)


@router.patch("/{user_id}")
async def update_user(
    user_id: int,
    body: UserUpdate,
    conn=Depends(db.get_db),
    current_user_id: int = Depends(get_current_user_id),
):
    if user_id != current_user_id:
        raise HTTPException(403, "권한이 없습니다.")

    fields = {k: v for k, v in body.model_dump().items() if v is not None}
    if not fields:
        row = await conn.fetchrow("SELECT * FROM users WHERE id = $1", user_id)
        return _public_user(row)

    if fields.get("profile_image") and len(fields["profile_image"]) > MAX_IMAGE_SIZE:
        raise HTTPException(400, "이미지 크기가 너무 큽니다. (최대 5MB)")

    set_clause = ", ".join(f"{k} = ${i+2}" for i, k in enumerate(fields))
    values = list(fields.values())
    row = await conn.fetchrow(
        f"UPDATE users SET {set_clause} WHERE id = $1 RETURNING *",
        user_id, *values,
    )
    if not row:
        raise HTTPException(404, "사용자를 찾을 수 없습니다.")
    return _public_user(row)


ALBUM_LIMIT = 5
MAX_IMAGE_SIZE = 5 * 1024 * 1024  # 5MB (base64 문자열 기준)


class AlbumImageIn(BaseModel):
    image_data: str  # base64 data URL


@router.get("/{user_id}/album")
async def get_album(user_id: int, conn=Depends(db.get_db)):
    rows = await conn.fetch(
        "SELECT id, image_data, created_at FROM user_images WHERE user_id=$1 ORDER BY created_at DESC",
        user_id,
    )
    return [dict(r) for r in rows]


@router.post("/{user_id}/album")
async def add_album_image(
    user_id: int,
    body: AlbumImageIn,
    conn=Depends(db.get_db),
    current_user_id: int = Depends(get_current_user_id),
):
    if current_user_id != user_id:
        raise HTTPException(403, "본인만 추가할 수 있습니다.")
    if len(body.image_data) > MAX_IMAGE_SIZE:
        raise HTTPException(400, "이미지 크기가 너무 큽니다. (최대 5MB)")
    count = await conn.fetchval("SELECT COUNT(*) FROM user_images WHERE user_id=$1", user_id)
    if count >= ALBUM_LIMIT:
        raise HTTPException(400, f"앨범은 최대 {ALBUM_LIMIT}장까지 저장할 수 있습니다.")
    row = await conn.fetchrow(
        "INSERT INTO user_images (user_id, image_data) VALUES ($1,$2) RETURNING id, image_data, created_at",
        user_id, body.image_data,
    )
    return dict(row)


@router.delete("/{user_id}/album/{image_id}")
async def delete_album_image(
    user_id: int,
    image_id: int,
    conn=Depends(db.get_db),
    current_user_id: int = Depends(get_current_user_id),
):
    if current_user_id != user_id:
        raise HTTPException(403, "본인만 삭제할 수 있습니다.")
    await conn.execute(
        "DELETE FROM user_images WHERE id=$1 AND user_id=$2", image_id, user_id,
    )
    return {"deleted": True}


@router.get("/{user_id}/relation")
async def get_relation(
    user_id: int,
    conn=Depends(db.get_db),
    current_user_id: int = Depends(get_current_user_id),
):
    is_blocked = await conn.fetchval(
        "SELECT EXISTS(SELECT 1 FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2)",
        current_user_id, user_id,
    )
    return {"is_blocked": is_blocked}


@router.post("/{user_id}/block")
async def block_user(
    user_id: int,
    conn=Depends(db.get_db),
    current_user_id: int = Depends(get_current_user_id),
):
    if current_user_id == user_id:
        raise HTTPException(400, "자기 자신을 차단할 수 없습니다.")
    await conn.execute(
        "INSERT INTO user_blocks (blocker_id, blocked_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
        current_user_id, user_id,
    )
    return {"blocked": True}


@router.delete("/{user_id}/block")
async def unblock_user(
    user_id: int,
    conn=Depends(db.get_db),
    current_user_id: int = Depends(get_current_user_id),
):
    await conn.execute(
        "DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2",
        current_user_id, user_id,
    )
    return {"blocked": False}


@router.post("/{user_id}/voice-sample")
async def upload_voice_sample(
    user_id: int,
    file: UploadFile = File(...),
    conn=Depends(db.get_db),
    current_user_id: int = Depends(get_current_user_id),
):
    if current_user_id != user_id:
        raise HTTPException(403, "본인만 등록할 수 있습니다.")
    if file.content_type not in ALLOWED_AUDIO_TYPES:
        raise HTTPException(400, "지원하지 않는 오디오 형식입니다.")

    content = await file.read()
    if len(content) > MAX_VOICE_SIZE:
        raise HTTPException(400, "파일 크기는 20MB 이하여야 합니다.")

    suffix = os.path.splitext(file.filename or "sample")[1] or ".wav"
    save_path = os.path.join(UPLOADS_DIR, f"user_{user_id}{suffix}")

    with open(save_path, "wb") as f:
        f.write(content)

    await conn.execute(
        "UPDATE users SET voice_sample = $1 WHERE id = $2",
        save_path, user_id,
    )
    return {"message": "목소리 샘플이 등록되었습니다."}
