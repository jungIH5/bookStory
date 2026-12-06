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
