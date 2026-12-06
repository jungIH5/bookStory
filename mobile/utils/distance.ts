// 두 좌표 사이의 직선거리(km) — 하버사인 공식. 웹(frontend/src/utils.js)의
// getDistance()와 동일한 수식.
export const getDistance = (
  lat1?: number | null, lon1?: number | null,
  lat2?: number | null, lon2?: number | null,
): number => {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 999999;
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) *
    Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return parseFloat((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
};

// 서울 25개 자치구 중심좌표(구청 기준) — 정확한 GPS 핀이 없어도 "영등포구" 같은 구
// 이름만 인식되면 구 단위로 가까운 동네 순서를 매길 수 있게 하기 위함.
export const SEOUL_DISTRICT_CENTERS: Record<string, [number, number]> = {
  '종로구': [37.5735, 126.9788], '중구': [37.5641, 126.9979], '용산구': [37.5326, 126.9903],
  '성동구': [37.5634, 127.0369], '광진구': [37.5385, 127.0823], '동대문구': [37.5744, 127.0396],
  '중랑구': [37.6063, 127.0925], '성북구': [37.5894, 127.0167], '강북구': [37.6396, 127.0257],
  '도봉구': [37.6688, 127.0471], '노원구': [37.6542, 127.0568], '은평구': [37.6027, 126.9291],
  '서대문구': [37.5791, 126.9368], '마포구': [37.5663, 126.9019], '양천구': [37.5169, 126.8664],
  '강서구': [37.5509, 126.8495], '구로구': [37.4954, 126.8874], '금천구': [37.4568, 126.8955],
  '영등포구': [37.5264, 126.8963], '동작구': [37.5124, 126.9393], '관악구': [37.4784, 126.9516],
  '서초구': [37.4836, 127.0327], '강남구': [37.5172, 127.0473], '송파구': [37.5145, 127.1059],
  '강동구': [37.5301, 127.1238],
};

const findSeoulDistrict = (locationText?: string | null): string | null => {
  if (!locationText) return null;
  return locationText.split(/\s+/).find((token) => SEOUL_DISTRICT_CENTERS[token]) || null;
};

interface LocatableLike {
  lat?: number | null;
  lng?: number | null;
  location?: string;
}

// 모임과의 거리를 추정한다 — 1) 둘 다 정확한 좌표가 있으면 그 좌표로 계산하고,
// 2) 아니면 둘 다 서울 자치구 이름을 인식할 수 있으면 그 구의 중심좌표로 대신 계산한다
// (자동완성에서 핀을 직접 안 찍고 "영등포구"라고만 입력해도 동작하게 하기 위함).
// 3) 그것도 안 되면 거리를 알 수 없는 것으로 처리한다.
export const getClubDistance = (user?: LocatableLike | null, club?: LocatableLike | null): number => {
  if (user?.lat && user?.lng && club?.lat && club?.lng) {
    return getDistance(user.lat, user.lng, club.lat, club.lng);
  }
  const userDistrict = findSeoulDistrict(user?.location);
  const clubDistrict = findSeoulDistrict(club?.location);
  if (userDistrict && clubDistrict) {
    const [lat1, lon1] = SEOUL_DISTRICT_CENTERS[userDistrict];
    const [lat2, lon2] = SEOUL_DISTRICT_CENTERS[clubDistrict];
    return getDistance(lat1, lon1, lat2, lon2);
  }
  return 999999;
};
