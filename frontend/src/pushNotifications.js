import { API_URL } from './api';

// VAPID 공개키(base64url)를 pushManager.subscribe()가 요구하는 Uint8Array로 변환.
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));
}

export function isPushSupported() {
  return 'serviceWorker' in navigator && 'PushManager' in window;
}

export async function getExistingPushSubscription() {
  if (!isPushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return null;
  return reg.pushManager.getSubscription();
}

export async function subscribeToPush(token) {
  if (!isPushSupported()) throw new Error('이 브라우저는 알림을 지원하지 않습니다.');

  const keyRes = await fetch(`${API_URL}/api/push/vapid-public-key`);
  const { publicKey } = await keyRes.json();
  if (!publicKey) throw new Error('알림 기능이 아직 설정되지 않았습니다.');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('알림 권한이 거부되었습니다.');

  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(publicKey),
  });

  const subscribeRes = await fetch(`${API_URL}/api/push/subscribe`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(sub.toJSON()),
  });
  if (!subscribeRes.ok) {
    // 서버에 구독을 못 남겼으면 브라우저만 구독된 채로 남아 "알림 켜짐"으로 보이지만 실제로는
    // 아무것도 안 온다 — 조용히 실패하지 않도록 브라우저 쪽도 되돌리고 에러를 던진다.
    await sub.unsubscribe();
    throw new Error('알림 등록에 실패했습니다. 다시 시도해주세요.');
  }

  return sub;
}

export async function unsubscribeFromPush(token) {
  const sub = await getExistingPushSubscription();
  if (!sub) return;
  try {
    await fetch(`${API_URL}/api/push/subscribe?endpoint=${encodeURIComponent(sub.endpoint)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } finally {
    await sub.unsubscribe();
  }
}
