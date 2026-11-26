// 독서모임 시작 10분 전 Web Push 알림을 받아 띄우는 서비스워커.
// 탭이 닫혀있거나 다른 탭을 보고 있어도, 브라우저가 이 파일을 대신 깨워서 알림을 띄워준다.

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {};
  }
  const title = payload.title || 'bookStory';
  const options = {
    body: payload.body || '',
    icon: '/characters/owl-reading.png',
    badge: '/characters/owl-reading.png',
    data: { roomId: payload.room_id },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('/');
    })
  );
});
