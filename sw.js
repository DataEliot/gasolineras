// Surtidor: abre al instante y aguanta la mala cobertura.
// - La página: red primero, pero si tarda más de 2,5 s se abre la copia guardada.
// - La base de gasolineras: copia guardada al momento y se renueva por detrás (los precios en directo van encima).
// - Días pasados (no cambian), Leaflet e iconos: copia guardada.
// - Precios en directo, rutas, buscadores y teselas: siempre red, sin tocar.
const CACHE = 'surtidor-v10', CDN = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/';
const BASE = ['./', 'manifest.webmanifest', 'icono-v2-192.png', CDN + 'leaflet.min.css', CDN + 'leaflet.min.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET') return;
  const copia = () => caches.match(e.request, {ignoreSearch: true});
  const red = () => fetch(e.request).then(r => {if (r.ok) {const c = r.clone(); e.waitUntil(caches.open(CACHE).then(k => k.put(e.request, c)))} return r});
  if (e.request.mode === 'navigate' && u.origin === location.origin) {
    const r = red(); r.catch(() => {});
    e.respondWith(Promise.race([r, new Promise((_, no) => setTimeout(no, 2500))]).catch(async () => await copia() || await caches.match('./') || r));
  } else if (u.origin === location.origin && u.pathname.endsWith('data.json')) {
    e.respondWith(copia().then(c => {const r = red(); if (c) {e.waitUntil(r.catch(() => {})); return c} return r}));
  } else if (u.origin === location.origin || u.href.startsWith(CDN) || /EstacionesTerrestresHist\/FiltroMunicipio/.test(u.pathname)) {
    e.respondWith(copia().then(c => c || red()));
  }
});
