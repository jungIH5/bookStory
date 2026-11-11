"""YES24 Open API 공용 헬퍼.
카카오 책 검색 결과엔 페이지 수가 아예 없어서(Kakao API 자체에 그 필드가 없음), 보강용 두 번째
검색 소스로 추가했다. detail=Y로 호출하면 검색 결과에서 바로 페이지 수를 받아올 수 있다."""
import os
import re
import httpx

YES24_API_KEY = os.getenv("YES24_API_KEY")
YES24_BASE_URL = "https://apis.yes24.com/v1/goods"


def _clean_author(raw: str) -> str:
    """"로버트 C. 마틴 저/박재호,이해영 역" 같은 표기에서 저자명만 뽑아낸다."""
    author = (raw or "").split("/")[0].strip()
    return re.sub(r"\s*(저|지음|글)\s*$", "", author).strip()


def yes24_item_to_book(item: dict) -> dict:
    """YES24 상품 1건을 공용 book dict로 변환."""
    price = item.get("salePrice") or item.get("shopPrice") or 0
    pages = item.get("pages")
    return {
        "title": item.get("title", ""),
        "author": _clean_author(item.get("author")),
        "image": item.get("cover", ""),
        "isbn": item.get("isbn13") or item.get("isbn10") or "",
        "publisher": item.get("publisher", ""),
        "description": (item.get("contentDetail") or {}).get("bookIntroduction") or "",
        "pubdate": (item.get("publishDate") or "").replace("-", ""),
        "discount": str(int(price)) if isinstance(price, (int, float)) and price > 0 else "",
        "pages": pages if isinstance(pages, int) and pages > 0 else 0,
    }


async def search_yes24_books(query: str, size: int = 20, page: int = 1) -> list:
    """YES24 상품 검색 API 호출(detail=Y로 페이지 수까지 함께 받는다).
    키가 없거나 호출이 실패해도 예외를 던지지 않고 빈 리스트를 반환한다."""
    if not query or not YES24_API_KEY:
        return []
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{YES24_BASE_URL}/itemList",
                params={
                    "query": query,
                    "page": max(1, page),
                    "pageSize": max(1, min(size, 100)),
                    "detail": "Y",
                },
                headers={"X-Api-Key": YES24_API_KEY},
            )
    except httpx.HTTPError:
        return []
    if resp.status_code != 200:
        return []
    data = resp.json()
    if not data.get("success"):
        return []
    return data.get("data", {}).get("items", [])


async def fetch_yes24_by_isbn(isbn13: str):
    """ISBN13 단건 상세 조회 — 바코드 스캔 등으로 ISBN을 이미 알고 있을 때 쓴다.
    못 찾거나 실패하면 None."""
    if not isbn13 or not YES24_API_KEY:
        return None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.get(
                f"{YES24_BASE_URL}/itemDetail",
                params={"searchType": "ISBN13", "query": isbn13, "detail": "Y"},
                headers={"X-Api-Key": YES24_API_KEY},
            )
    except httpx.HTTPError:
        return None
    if resp.status_code != 200:
        return None
    data = resp.json()
    if not data.get("success"):
        return None
    items = data.get("data", {}).get("items", [])
    return yes24_item_to_book(items[0]) if items else None
