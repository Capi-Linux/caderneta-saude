/* Service worker: guarda o aplicativo para funcionar sem internet. Nenhum dado pessoal passa por aqui. */
const VERSION = 'caderneta-v1.3.0';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './js/app.js', './js/store.js', './js/parser.js', './js/ai.js', './js/scores.js', './js/ui.js', './js/native.js', './js/prevent.js',
  './vendor/capacitor.js', './vendor/pdf.min.js', './vendor/pdf.worker.min.js', './vendor/jszip.min.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/favicon-32.png'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // API da IA e fontes passam direto
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const cp = r.clone(); caches.open(VERSION).then(c => c.put(e.request, cp)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
