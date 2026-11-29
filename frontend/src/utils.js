export const stripHtml = (str) => str?.replace(/<\/?[^>]+(>|$)/g, '') ?? '';

export const getDistance = (lat1, lon1, lat2, lon2) => {
  if (!lat1 || !lon1 || !lat2 || !lon2) return 999999;
  const R = 6371;
  const dLat = (parseFloat(lat2) - parseFloat(lat1)) * Math.PI / 180;
  const dLon = (parseFloat(lon2) - parseFloat(lon1)) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(parseFloat(lat1) * Math.PI / 180) *
    Math.cos(parseFloat(lat2) * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return parseFloat((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
};

export const formatTimer = (seconds) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60).toString().padStart(2, '0');
  const s = (seconds % 60).toString().padStart(2, '0');
  return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
};

export const formatReadingTime = (seconds) => {
  if (!seconds || seconds < 60) return seconds > 0 ? `${seconds}초` : '-';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}분`;
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return m > 0 ? `${h}시간 ${m}분` : `${h}시간`;
};

export const renderMarkdown = (text) => {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/^## (.+)$/gm, '<span style="font-size:0.9375rem;font-weight:900;color:#3A3070;display:block;margin:6px 0 2px">$1</span>')
    .replace(/\n/g, '<br>');
};

// 로그인한 유저가 있으면 Authorization 헤더를, 없으면 빈 객체를 반환한다 — fetch 호출마다
// `user?.token ? {...} : {}` 조건문을 반복해서 쓰던 걸 한 곳으로 모았다. extra로 Content-Type 등
// 다른 헤더를 같이 넘길 수 있다.
export const authHeaders = (user, extra = {}) =>
  user?.token ? { Authorization: `Bearer ${user.token}`, ...extra } : extra;

export const getValidUserId = (user) => {
  if (!user?.id) return null;
  const n = parseInt(user.id);
  return !isNaN(n) && n > 0 ? n : null;
};

export const searchKakaoLocation = (keyword, onResults, onLoading) => {
  if (!keyword.trim()) { onResults([]); return; }
  if (!window.kakao?.maps?.services) return;
  onLoading(true);
  const ps = new window.kakao.maps.services.Places();
  ps.keywordSearch(keyword, (data, status) => {
    onResults(status === window.kakao.maps.services.Status.OK ? data : []);
    onLoading(false);
  });
};
