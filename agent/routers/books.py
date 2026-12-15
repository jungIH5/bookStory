import asyncio
import re
import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from typing import Optional

from db import get_db
from graphs.book_analysis import book_analysis_graph
from auth import get_current_user_id, optional_user_id
from kakao_books import search_kakao_books, kakao_doc_to_book
from yes24_books import search_yes24_books, yes24_item_to_book, fetch_yes24_by_isbn

router = APIRouter(prefix="/api/books")

_TAG_RE = re.compile(r"<[^>]+>")


def _strip(text: str) -> str:
    return _TAG_RE.sub("", text or "")


def _merge_book_sources(*item_lists) -> list:
    """여러 검색 소스의 결과를 ISBN 기준으로 합친다. 같은 책이 여러 소스에서 나오면 먼저 나온 항목을
    기준으로 유지하되, 비어있는 필드는 뒤에 나온 소스의 값으로 채운다 — 예를 들어 카카오 결과엔
    pages가 아예 없는데 YES24 결과엔 있으면, 중복이라고 버리지 않고 그 값으로 보강한다."""
    merged = []
    by_isbn = {}
    for items in item_lists:
        for item in items:
            isbn = (item.get("isbn") or "").replace("-", "")
            if isbn and isbn in by_isbn:
                existing = by_isbn[isbn]
                for key, value in item.items():
                    if value and not existing.get(key):
                        existing[key] = value
                continue
            item = dict(item)
            merged.append(item)
            if isbn:
                by_isbn[isbn] = item
    return merged


def _ol_to_naver(doc: dict) -> dict:
    cover_i = doc.get("cover_i")
    isbns = doc.get("isbn") or []
    # OpenLibrary는 한 책에 여러 판본의 ISBN-10/13이 뒤섞여 내려오고 순서도 들쭉날쭉하다.
    # 카카오/YES24 변환 함수와 마찬가지로 13자리를 우선해야, _merge_book_sources()가 ISBN으로
    # 매칭할 때 같은 책인데 10자리 쪽을 골라 매칭에 실패하는 일이 없다(그러면 pages 등 보강 데이터가
    # 조용히 못 붙는다).
    isbn13 = next((i for i in isbns if len(i) == 13), (isbns[0] if isbns else ""))
    return {
        "title": doc.get("title", ""),
        "author": (doc.get("author_name") or [""])[0],
        "image": f"https://covers.openlibrary.org/b/id/{cover_i}-M.jpg" if cover_i else "",
        "isbn": isbn13,
        "publisher": ((doc.get("publisher") or [""])[0]),
        "description": "",
        "pubdate": str(doc.get("first_publish_year", "")),
        "pages": doc.get("number_of_pages_median") or 0,
    }


@router.get("/search")
async def search_books(query: str, page: int = 1, display: int = 20):
    if not query:
        raise HTTPException(400, "query is required")

    page = max(1, page)
    display = max(1, min(display, 50))  # 카카오 책 검색은 페이지당 최대 50건

    tasks = [search_kakao_books(query, size=display, page=page)]
    # YES24/OpenLibrary 보강 결과는 중복 방지가 페이지 간에 걸치면 복잡해지므로 첫 페이지에서만 덧붙인다
    if page == 1:
        tasks.append(search_yes24_books(query, size=display, page=page))

        async def _fetch_openlibrary():
            async with httpx.AsyncClient(timeout=8.0) as client:
                return await client.get(
                    "https://openlibrary.org/search.json",
                    params={"q": query, "limit": display, "fields": "title,author_name,isbn,cover_i,publisher,first_publish_year,number_of_pages_median"},
                )
        tasks.append(_fetch_openlibrary())
    results = await asyncio.gather(*tasks, return_exceptions=True)

    kakao_data = results[0] if not isinstance(results[0], Exception) else {"documents": [], "meta": {}}
    kakao_items = [kakao_doc_to_book(d) for d in kakao_data.get("documents", [])]
    meta = kakao_data.get("meta") or {}

    yes24_items = []
    ol_items = []
    if page == 1 and len(results) > 2:
        yes24_raw = results[1] if not isinstance(results[1], Exception) else []
        yes24_items = [yes24_item_to_book(it) for it in yes24_raw]

        ol_resp = results[2]
        if not isinstance(ol_resp, Exception) and ol_resp.status_code == 200:
            ol_docs = ol_resp.json().get("docs", [])
            ol_items = [_ol_to_naver(doc) for doc in ol_docs]

    # 카카오를 우선 유지하되, YES24/OpenLibrary에만 있는 필드(특히 카카오엔 아예 없는 pages)는
    # 같은 ISBN의 카카오 항목에 보강해 넣는다 — 그냥 버리던 예전 방식과 달리 정보 손실이 없다.
    items = _merge_book_sources(kakao_items, yes24_items, ol_items)

    return {
        "items": items,
        "total": meta.get("total_count", 0),
        "start": (page - 1) * display + 1,
        "display": display,
        "page": page,
        "has_more": not meta.get("is_end", True),
    }


@router.get("/by-isbn")
async def get_book_by_isbn(isbn: str):
    """ISBN13 단건 조회 — 바코드를 스캔해 ISBN 숫자를 이미 알아낸 경우 쓴다(스캔/디코딩 자체는
    이 API의 역할이 아니고, 프론트에서 카메라로 바코드를 읽어 ISBN 문자열을 뽑아낸 뒤 호출해야 한다).
    YES24 우선 조회, 못 찾으면 카카오로 재시도."""
    isbn = (isbn or "").replace("-", "").strip()
    if not isbn:
        raise HTTPException(400, "isbn is required")

    book = await fetch_yes24_by_isbn(isbn)
    if book:
        return book

    kakao_data = await search_kakao_books(isbn, size=1, sort="accuracy")
    docs = kakao_data.get("documents", [])
    if docs:
        return kakao_doc_to_book(docs[0])

    raise HTTPException(404, "해당 ISBN으로 책을 찾을 수 없습니다.")


@router.get("/analyze")
async def analyze_book(title: str, author: str = ""):
    if not title:
        raise HTTPException(400, "title is required")

    result = await book_analysis_graph.ainvoke({
        "title": _strip(title),
        "author": author,
        "book_metadata": {},
        "blog_reviews": [],
        "retry_count": 0,
        "review_quality": "",
        "analysis": "",
        "pages": 250,
        "thematic_questions": [],
        "shift_questions": [],
    })

    return {
        "analysis": result.get("analysis", ""),
        "pages": result.get("pages", 250),
        "questions": {
            "thematic": result.get("thematic_questions", []),
            "perspective_shift": result.get("shift_questions", []),
        },
    }


class ReadBookIn(BaseModel):
    title: str
    author: str = ""
    image: str = ""
    publisher: str = ""
    isbn: str = ""
    pages: int = 250
    description: str = ""
    impression: str = ""
    is_public: bool = True
    status: str = "finished"


@router.post("/read")
async def register_read_book(
    body: ReadBookIn,
    conn=Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    row = await conn.fetchrow(
        """INSERT INTO read_books (title, author, image, publisher, isbn, pages, description, impression, is_public, user_id, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *""",
        _strip(body.title), body.author, body.image, body.publisher, body.isbn,
        body.pages, _strip(body.description), body.impression, body.is_public, user_id, body.status,
    )
    return dict(row)


class StatusIn(BaseModel):
    status: str  # 'reading' | 'finished'


@router.patch("/read/{book_id}/status")
async def update_book_status(
    book_id: int,
    body: StatusIn,
    conn=Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    row = await conn.fetchrow(
        "UPDATE read_books SET status = $1 WHERE id = $2 AND user_id = $3 RETURNING *",
        body.status, book_id, user_id,
    )
    if not row:
        raise HTTPException(404, "책을 찾을 수 없거나 권한이 없습니다.")
    return dict(row)


class PagesIn(BaseModel):
    pages: int


@router.patch("/read/{book_id}/pages")
async def update_book_pages(
    book_id: int,
    body: PagesIn,
    conn=Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    row = await conn.fetchrow(
        "UPDATE read_books SET pages = $1 WHERE id = $2 AND user_id = $3 RETURNING *",
        body.pages, book_id, user_id,
    )
    if not row:
        raise HTTPException(404, "책을 찾을 수 없거나 권한이 없습니다.")
    return dict(row)


class ImpressionIn(BaseModel):
    impression: str = ""
    is_public: bool = True


@router.put("/read/{book_id}/impression")
async def update_impression(
    book_id: int,
    body: ImpressionIn,
    conn=Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    row = await conn.fetchrow(
        "UPDATE read_books SET impression = $1, is_public = $2 WHERE id = $3 AND user_id = $4 RETURNING *",
        body.impression, body.is_public, book_id, user_id,
    )
    if not row:
        raise HTTPException(404, "책을 찾을 수 없거나 권한이 없습니다.")
    return dict(row)


@router.delete("/read/{book_id}")
async def delete_read_book(
    book_id: int,
    conn=Depends(get_db),
    user_id: int = Depends(get_current_user_id),
):
    row = await conn.fetchrow("SELECT user_id FROM read_books WHERE id = $1", book_id)
    if not row:
        raise HTTPException(404, "책을 찾을 수 없습니다.")
    if row["user_id"] is not None and row["user_id"] != user_id:
        raise HTTPException(403, "삭제 권한이 없습니다.")
    await conn.execute("DELETE FROM read_books WHERE id = $1", book_id)
    return {"deleted": True, "id": book_id}


@router.get("/read")
async def get_read_books(
    user_id: Optional[int] = None,
    conn=Depends(get_db),
    requester_id: Optional[int] = Depends(optional_user_id),
):
    if user_id:
        rows = await conn.fetch("""
            SELECT rb.*, COALESCE(rl.duration_seconds, 0) AS my_seconds
            FROM read_books rb
            LEFT JOIN reading_logs rl ON rl.read_book_id = rb.id
            WHERE rb.user_id = $1
            ORDER BY rb.read_at DESC
        """, user_id)
    else:
        rows = await conn.fetch("""
            SELECT rb.*, COALESCE(rl.duration_seconds, 0) AS my_seconds
            FROM read_books rb
            LEFT JOIN reading_logs rl ON rl.read_book_id = rb.id
            ORDER BY rb.read_at DESC
        """)
    books = [dict(r) for r in rows]
    # 비공개 감상평은 본인 요청일 때만 내려준다 — 목록 자체(제목/저자 등)는 계속 공개.
    for b in books:
        if not b.get("is_public") and b.get("user_id") != requester_id:
            b["impression"] = None
    return books
