// ============================================================
// sw.js — Service Worker ligero para PWA Finanzas
// Cachea únicamente activos estáticos del shell; nunca /api/...
// ============================================================

const CACHE_NAME = 'finanzas-static-v1';
const STATIC_ASSETS = [
    '/',
    '/index.html',
    '/style.css',
    '/app.js',
    '/manifest.json',
    '/icon.svg',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(STATIC_ASSETS))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
            ))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const request = event.request;

    // Solo cachear peticiones GET del mismo origen
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return;

    // Nunca cachear endpoints de la API ni documentación/health para mantener saldos en tiempo real
    if (
        url.pathname.startsWith('/api') ||
        url.pathname.startsWith('/docs') ||
        url.pathname.startsWith('/redoc') ||
        url.pathname === '/openapi.json' ||
        url.pathname === '/health'
    ) {
        return;
    }

    // Estrategia Network-First con fallback a caché para archivos estáticos
    event.respondWith(
        fetch(request)
            .then((networkResponse) => {
                if (networkResponse && networkResponse.status === 200) {
                    const responseToCache = networkResponse.clone();
                    caches.open(CACHE_NAME).then((cache) => {
                        cache.put(request, responseToCache);
                    });
                }
                return networkResponse;
            })
            .catch(() => caches.match(request, { ignoreSearch: true }))
    );
});
