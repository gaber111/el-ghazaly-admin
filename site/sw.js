/* إشعارات لوحة الغزالي — بيستقبل الإشعار ويظهره، وبيفتح اللوحة لما تدوس عليه */
self.addEventListener('install', function (e) { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });

self.addEventListener('push', function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { title: 'الغزالي', body: event.data ? event.data.text() : '' }; }
  var title = data.title || 'الغزالي';
  var body = data.body || 'فيه حاجة جديدة على اللوحة';
  var tag = data.tag || 'gz';
  event.waitUntil((async function () {
    await self.registration.showNotification(title, {
      body: body,
      tag: tag,
      dir: 'rtl',
      lang: 'ar',
      icon: '/assets/img/icon-192.png',
      badge: '/assets/img/icon-192.png',
      data: { url: data.url || '/#/orders' },
      vibrate: [80, 40, 80]
    });
    try {
      var cs = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' });
      cs.forEach(function (c) { c.postMessage({ gzPush: { title: title, body: body, at: Date.now() } }); });
    } catch (e) {}
  })());
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || '/#/orders';
  event.waitUntil((async function () {
    var cs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (var i = 0; i < cs.length; i++) {
      if (cs[i].url.indexOf(self.location.origin) === 0) {
        try { await cs[i].focus(); cs[i].postMessage({ gzGo: target }); return; } catch (e) {}
      }
    }
    await self.clients.openWindow(target);
  })());
});
