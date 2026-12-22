// Service worker: hace que la app abra sin señal y guarda la imagen satelital ya vista.
const APP = 'alb-app-v14';
const TESELAS = 'alb-teselas';
const MAX_TESELAS = 4000;
const ARCHIVOS = [
  './', 'index.html', 'css/app.css', 'js/config.js', 'js/capas.js', 'js/app.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
];

// Baja la versión completa de una vez, salteando las copias viejas del navegador y de GitHub.
// Si falta algún archivo no se instala: nunca se mezclan archivos de dos versiones.
async function bajar(archivo) {
  const propio = !archivo.startsWith('http');
  const r = await fetch(propio ? `${archivo}?v=${APP}` : archivo, { cache: 'reload' });
  if (!r.ok) throw new Error(`${archivo}: HTTP ${r.status}`);
  await (await caches.open(APP)).put(archivo, r);
}
self.addEventListener('install', e => {
  e.waitUntil(Promise.all(ARCHIVOS.map(bajar)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(claves => Promise.all(claves.filter(k => k !== APP && k !== TESELAS).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // La planilla (Apps Script) y los datos de prueba siempre van por la red
  if (/(^|\.)google(usercontent)?\.com$/.test(url.hostname) || url.pathname.endsWith('demo-snapshot.json')) return;
  if (url.hostname.endsWith('arcgisonline.com')) { e.respondWith(tesela(req)); return; }
  e.respondWith(archivoApp(req));
});

// Archivos de la app: siempre los de la versión instalada. Una versión nueva llega entera, con un
// sw.js nuevo (hay que cambiar APP en cada publicación), y la página se recarga sola (ver app.js).
async function archivoApp(req) {
  const guardado = await (await caches.open(APP)).match(req, { ignoreSearch: true });
  if (guardado) return guardado;
  return fetch(req).catch(() => new Response('Sin conexión', { status: 503 }));
}

// Imagen satelital: primero lo guardado; si no está, la red, y se guarda para la próxima.
async function tesela(req) {
  const cache = await caches.open(TESELAS);
  const guardada = await cache.match(req);
  if (guardada) return guardada;
  let r;
  try {
    r = await fetch(req);
  } catch (err) {
    return new Response('', { status: 504 });
  }
  // Si el celular se queda sin espacio, la imagen se muestra igual aunque no se guarde
  if (r.ok) cache.put(req, r.clone()).then(() => recortar(cache)).catch(() => {});
  return r;
}

let recortando = false;
async function recortar(cache) {
  if (recortando) return;
  recortando = true;
  try {
    const claves = await cache.keys();
    for (let i = 0; i < claves.length - MAX_TESELAS; i++) await cache.delete(claves[i]);
  } finally { recortando = false; }
}
