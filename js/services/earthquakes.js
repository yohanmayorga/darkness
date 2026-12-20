/**
 * Servicio Sísmico Global para Darkness — Universe / Sismos.
 * Fuente: USGS Earthquake Hazards Program (GeoJSON público, gratuito, sin API key).
 * https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php
 */

const USGS_BASE = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary';
const CACHE_PREFIX = 'darkness_usgs_v1_';
const CACHE_TTL_MS = 2 * 60 * 1000; // 2 minutos

export const QUAKE_FEEDS = [
  { id: '2.5_day', label: 'M2.5+ · 24H', url: `${USGS_BASE}/2.5_day.geojson` },
  { id: 'all_day', label: 'Todos · 24H', url: `${USGS_BASE}/all_day.geojson` },
  { id: '4.5_week', label: 'M4.5+ · 7D', url: `${USGS_BASE}/4.5_week.geojson` },
  { id: 'significant_month', label: 'Fuertes · 30D', url: `${USGS_BASE}/significant_month.geojson` }
];

function readCache(key, ignoreExpiry = false) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!ignoreExpiry && parsed.expiresAt && Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(key, data) {
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify({
      data,
      fetchedAt: Date.now(),
      expiresAt: Date.now() + CACHE_TTL_MS
    }));
  } catch {
    // noop
  }
}

export function formatRelativeTimeEs(timestampMs) {
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(timestampMs || 0)) / 1000));
  if (diffSec < 60) return `hace ${diffSec} s`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `hace ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  return `hace ${days} d`;
}

export function getQuakeSeverity(mag) {
  const m = Number(mag) || 0;
  if (m >= 6.0) return { level: 'high', label: 'Fuerte' };
  if (m >= 4.5) return { level: 'mid', label: 'Moderado' };
  return { level: 'low', label: 'Leve' };
}

export async function fetchEarthquakes(feedId = '2.5_day', forceRefresh = false) {
  const feed = QUAKE_FEEDS.find(f => f.id === feedId) || QUAKE_FEEDS[0];
  if (!forceRefresh) {
    const cached = readCache(feed.id, false);
    if (cached && Array.isArray(cached.data)) {
      return {
        quakes: cached.data,
        feedId: feed.id,
        fromCache: true,
        fetchedAt: cached.fetchedAt,
        error: null
      };
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 11000);
    const res = await fetch(feed.url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const features = Array.isArray(json?.features) ? json.features : [];

    const quakes = features
      .filter(f => f?.geometry?.coordinates?.length >= 2)
      .map(f => {
        const [lon, lat, depthKm] = f.geometry.coordinates;
        const p = f.properties || {};
        return {
          id: String(f.id || `${lat}-${lon}-${p.time}`),
          mag: Number(p.mag) || 0,
          place: String(p.place || 'Ubicación sin especificar'),
          timeMs: Number(p.time) || Date.now(),
          lat: Number(lat),
          lon: Number(lon),
          depthKm: Number(depthKm) || 0,
          tsunami: Boolean(p.tsunami),
          alert: p.alert || null,
          felt: Number(p.felt) || 0,
          url: p.url || `https://earthquake.usgs.gov/earthquakes/eventpage/${encodeURIComponent(f.id || '')}/executive`
        };
      })
      .sort((a, b) => b.mag - a.mag);

    writeCache(feed.id, quakes);
    return {
      quakes,
      feedId: feed.id,
      fromCache: false,
      fetchedAt: Date.now(),
      error: null
    };
  } catch (err) {
    const stale = readCache(feed.id, true);
    if (stale && Array.isArray(stale.data)) {
      return {
        quakes: stale.data,
        feedId: feed.id,
        fromCache: true,
        fetchedAt: stale.fetchedAt,
        error: 'Sin conexión directa con USGS; mostrando últimos sismos en caché.'
      };
    }
    return {
      quakes: [],
      feedId: feed.id,
      fromCache: false,
      fetchedAt: Date.now(),
      error: 'No se pudo conectar con la API pública de USGS en este momento.'
    };
  }
}
