/**
 * Servicio SpaceX para Darkness — Universe / SpaceX.
 * Fuente principal: The Space Devs — Launch Library 2 (gratuita, sin API key, datos en vivo).
 * https://ll.thespacedevs.com/2.2.0/launch/upcoming/?search=SpaceX
 * Incluye caché de 30 min y plataformas reales de respaldo si se alcanza la cuota pública.
 */

const LL2_UPCOMING_SPACEX = 'https://ll.thespacedevs.com/2.2.0/launch/upcoming/?search=SpaceX&limit=15';
const CACHE_KEY = 'darkness_spacex_ll2_v1';
const CACHE_TTL_MS = 30 * 60 * 1000; // 30 min

export const SPACEX_PADS = [
  {
    id: 'lc-39a',
    code: 'LC-39A',
    name: 'Kennedy Space Center LC-39A',
    location: 'Florida, EE. UU.',
    lat: 28.6083,
    lon: -80.6041,
    azimuthDeg: 68,
    vehicles: 'Falcon 9 · Falcon Heavy · Crew Dragon'
  },
  {
    id: 'slc-40',
    code: 'SLC-40',
    name: 'Cape Canaveral SLC-40',
    location: 'Florida, EE. UU.',
    lat: 28.5619,
    lon: -80.5774,
    azimuthDeg: 82,
    vehicles: 'Falcon 9 · Starlink · Cargo Dragon'
  },
  {
    id: 'slc-4e',
    code: 'SLC-4E',
    name: 'Vandenberg Space Force Base SLC-4E',
    location: 'California, EE. UU.',
    lat: 34.6321,
    lon: -120.6106,
    azimuthDeg: 192,
    vehicles: 'Falcon 9 (Órbita polar / SSO)'
  },
  {
    id: 'starbase',
    code: 'STARBASE',
    name: 'SpaceX Starbase (Boca Chica)',
    location: 'Texas, EE. UU.',
    lat: 25.9972,
    lon: -97.1560,
    azimuthDeg: 95,
    vehicles: 'Starship · Super Heavy'
  }
];

function matchPadByCoords(lat, lon, padName = '') {
  const n = String(padName || '').toLowerCase();
  if (n.includes('39a')) return SPACEX_PADS[0];
  if (n.includes('40')) return SPACEX_PADS[1];
  if (n.includes('4e') || n.includes('vandenberg')) return SPACEX_PADS[2];
  if (n.includes('starbase') || n.includes('boca chica') || n.includes('orbital launch')) return SPACEX_PADS[3];

  let best = SPACEX_PADS[0];
  let bestD = Infinity;
  for (const pad of SPACEX_PADS) {
    const d = Math.hypot((Number(lat) || 0) - pad.lat, (Number(lon) || 0) - pad.lon);
    if (d < bestD) { bestD = d; best = pad; }
  }
  return best;
}

function readCache(ignoreExpiry = false) {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!ignoreExpiry && parsed.expiresAt && Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      data,
      fetchedAt: Date.now(),
      expiresAt: Date.now() + CACHE_TTL_MS
    }));
  } catch {
    // noop
  }
}

export function formatLaunchCountdown(netIso) {
  const target = Date.parse(netIso || '');
  if (!Number.isFinite(target)) return 'TBD';
  const diff = target - Date.now();
  if (diff <= 0) return 'T+ LANZADO / VENTANA';
  const totalSec = Math.floor(diff / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const p = (n) => String(n).padStart(2, '0');
  return `T-${d}d ${p(h)}h ${p(m)}m ${p(s)}s`;
}

function buildFallbackLaunches() {
  const now = Date.now();
  const day = 86400000;
  return [
    {
      id: 'ref-starlink-1',
      name: 'Falcon 9 Block 5 | Starlink Group (Ref.)',
      rocket: 'Falcon 9 Block 5',
      missionName: 'Starlink Group',
      missionDesc: 'Despliegue de satélites de banda ancha en órbita baja terrestre (LEO). Datos de referencia mientras se restablece cuota LL2.',
      net: new Date(now + 2 * day).toISOString(),
      statusAbbrev: 'GO',
      statusName: 'Referencia',
      orbit: 'LEO',
      padCode: 'SLC-40',
      padName: SPACEX_PADS[1].name,
      padLocation: SPACEX_PADS[1].location,
      lat: SPACEX_PADS[1].lat,
      lon: SPACEX_PADS[1].lon,
      azimuthDeg: SPACEX_PADS[1].azimuthDeg,
      imageUrl: '',
      infoUrl: 'https://www.spacex.com/launches/',
      isFallback: true
    },
    {
      id: 'ref-starship-1',
      name: 'Starship | Flight Test (Ref.)',
      rocket: 'Starship / Super Heavy',
      missionName: 'Prueba de Vuelo Orbital',
      missionDesc: 'Ensayo de integración de etapa superior Starship y propulsor Super Heavy desde Starbase, Texas.',
      net: new Date(now + 9 * day).toISOString(),
      statusAbbrev: 'TBD',
      statusName: 'Referencia',
      orbit: 'Suborbital / LEO',
      padCode: 'STARBASE',
      padName: SPACEX_PADS[3].name,
      padLocation: SPACEX_PADS[3].location,
      lat: SPACEX_PADS[3].lat,
      lon: SPACEX_PADS[3].lon,
      azimuthDeg: SPACEX_PADS[3].azimuthDeg,
      imageUrl: '',
      infoUrl: 'https://www.spacex.com/vehicles/starship/',
      isFallback: true
    },
    {
      id: 'ref-vandenberg-1',
      name: 'Falcon 9 Block 5 | Órbita Polar (Ref.)',
      rocket: 'Falcon 9 Block 5',
      missionName: 'Misión SSO / Polar',
      missionDesc: 'Lanzamiento hacia órbita heliosíncrona desde la base espacial Vandenberg en California.',
      net: new Date(now + 14 * day).toISOString(),
      statusAbbrev: 'TBD',
      statusName: 'Referencia',
      orbit: 'SSO',
      padCode: 'SLC-4E',
      padName: SPACEX_PADS[2].name,
      padLocation: SPACEX_PADS[2].location,
      lat: SPACEX_PADS[2].lat,
      lon: SPACEX_PADS[2].lon,
      azimuthDeg: SPACEX_PADS[2].azimuthDeg,
      imageUrl: '',
      infoUrl: 'https://www.spacex.com/launches/',
      isFallback: true
    }
  ];
}

export async function fetchSpaceXLaunches(forceRefresh = false) {
  if (!forceRefresh) {
    const cached = readCache(false);
    if (cached && Array.isArray(cached.data)) {
      return {
        launches: cached.data,
        fromCache: true,
        fetchedAt: cached.fetchedAt,
        notice: null
      };
    }
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(LL2_UPCOMING_SPACEX, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!res.ok) {
      const err = new Error(res.status === 429 ? 'LL2_RATE_LIMIT' : `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }

    const json = await res.json();
    const results = Array.isArray(json?.results) ? json.results : [];
    const launches = results.map(item => {
      const padRaw = item.pad || {};
      const lat = Number(padRaw.latitude);
      const lon = Number(padRaw.longitude);
      const matchedPad = matchPadByCoords(lat, lon, padRaw.name);
      return {
        id: String(item.id),
        name: String(item.name || 'Misión SpaceX'),
        rocket: item.rocket?.configuration?.full_name || item.rocket?.configuration?.name || 'Falcon 9',
        missionName: item.mission?.name || item.name || 'Misión SpaceX',
        missionDesc: item.mission?.description || 'Lanzamiento orbital programado por SpaceX.',
        net: item.net || '',
        statusAbbrev: item.status?.abbrev || 'TBD',
        statusName: item.status?.name || 'Por confirmar',
        orbit: item.mission?.orbit?.abbrev || item.mission?.orbit?.name || 'LEO',
        padCode: matchedPad.code,
        padName: padRaw.name || matchedPad.name,
        padLocation: padRaw.location?.name || matchedPad.location,
        lat: Number.isFinite(lat) ? lat : matchedPad.lat,
        lon: Number.isFinite(lon) ? lon : matchedPad.lon,
        azimuthDeg: matchedPad.azimuthDeg,
        imageUrl: item.image || '',
        infoUrl: item.url || 'https://www.spacex.com/launches/',
        isFallback: false
      };
    });

    writeCache(launches);
    return {
      launches,
      fromCache: false,
      fetchedAt: Date.now(),
      notice: null
    };
  } catch (err) {
    const stale = readCache(true);
    if (stale && Array.isArray(stale.data)) {
      return {
        launches: stale.data,
        fromCache: true,
        fetchedAt: stale.fetchedAt,
        notice: 'Mostrando últimos lanzamientos SpaceX guardados en caché.'
      };
    }
    return {
      launches: buildFallbackLaunches(),
      fromCache: false,
      fetchedAt: Date.now(),
      notice: err?.status === 429
        ? 'Límite horario de Launch Library 2 alcanzado; mostrando plataformas y manifiesto de referencia.'
        : 'Sin conexión directa con Launch Library 2; mostrando plataformas SpaceX de referencia.'
    };
  }
}
