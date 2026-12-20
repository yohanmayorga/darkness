import {
  AU_IN_KM,
  INNER_PLANETS,
  dateToJulianDay,
  julianDayToDate,
  getPlanetElementsAtJD,
  computeHeliocentricPosition,
  sampleOrbitPoints3D,
  fetchNeoWatchFeed,
  fetchNeoOrbitalDetail,
  getNasaApiKey,
  hasCustomNasaApiKey,
  setNasaApiKey,
  clearUniverseCache
} from '../services/universe.js?v=1.1.0';
import {
  FEATURED_CITIES,
  loadWorldGlobeGeometry,
  getSubsolarPoint,
  isSolarDaylight,
  getWeatherMeta,
  formatCityLocalTime,
  formatTemp,
  fetchWeatherByCoords,
  searchCities,
  reverseGeocodeCoords
} from '../services/weather.js?v=1.1.0';
import {
  QUAKE_FEEDS,
  fetchEarthquakes,
  formatRelativeTimeEs,
  getQuakeSeverity
} from '../services/earthquakes.js?v=1.0.0';
import {
  SPACEX_PADS,
  fetchSpaceXLaunches,
  formatLaunchCountdown
} from '../services/spacex.js?v=1.0.0';
import { todayISO } from '../services/db.js?v=6.9.6';
import { icon } from './icons.js?v=3.7.0';
import { hudFrameOrnaments, cyberSubStrip } from './hudFrame.js?v=1.3.1';
import { renderModuleHero } from './cyberArt.js?v=1.9.3';
import { openModal, closeModal } from './modal.js?v=1.4.0';
import { showToast } from './toast.js?v=1.4.0';
import { escapeHTML } from '../utils/text.js?v=4.3.0';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/**
 * Registro extensible de capas/modos de la plataforma unificada Universe.
 * Para añadir nuevas APIs espaciales en el futuro (DONKI, ISS, EONET, Luna, Marte...),
 * basta agregar una entrada aquí con su altitud de cámara y su panel HUD.
 */
export const UNIVERSE_LAYERS = [
  {
    id: 'planet',
    label: 'Planeta · Clima & Sismos',
    shortLabel: 'Planeta',
    source: 'Open-Meteo · USGS 3D',
    icon: 'globe',
    targetSpaceBlend: 0
  },
  {
    id: 'spacex',
    label: 'SpaceX · Lanzamientos',
    shortLabel: 'SpaceX',
    source: 'Launch Library 2',
    icon: 'rocket',
    targetSpaceBlend: 0
  },
  {
    id: 'asteroids',
    label: 'Asteroides · NEOs',
    shortLabel: 'Asteroides',
    source: 'NASA NeoWs · JPL',
    icon: 'orbit',
    targetSpaceBlend: 1
  }
];

const STARFIELD = Array.from({ length: 190 }, (_, idx) => {
  const s1 = Math.sin(idx * 17.31 + 31.7) * 43758.5453;
  const s2 = Math.sin(idx * 63.77 + 12.3) * 24634.6345;
  const s3 = Math.sin(idx * 29.11 + 8.9) * 15731.743;
  return {
    u: s1 - Math.floor(s1),
    v: s2 - Math.floor(s2),
    r: 0.45 + (s3 - Math.floor(s3)) * 1.35,
    a: 0.18 + (s2 - Math.floor(s2)) * 0.72
  };
});

/* ==========================================
   Estado Unificado del Escenario Universe
   ========================================== */
const state = {
  // Capa activa y transición continua Planeta (0) <-> Espacio (1)
  activeLayer: 'planet',
  spaceBlend: 0,       // valor animado actual [0..1]
  targetSpaceBlend: 0, // objetivo [0..1]
  isFullscreen: false,

  // ---- Estado del Globo Terrestre (base de toda la plataforma) ----
  worldRings: null,
  geoLoading: false,
  rotLat: 16,
  rotLon: -55,
  globeZoom: 1.0,
  targetLat: null,
  targetLon: null,
  targetGlobeZoom: null,
  velLat: 0,
  velLon: 0,
  autoRotate: true,
  showTerminator: true,
  showBorders: true,
  showGraticule: true,

  // Clima & Ciudad seleccionada
  selectedCity: FEATURED_CITIES[0], // Caracas por defecto
  customCities: [],
  tempPin: null,
  hoveredCityId: null,
  weatherData: null,
  weatherLoading: false,
  weatherError: null,
  tempUnit: 'C',
  planetPanelOpen: true,
  projectedCityPins: [],
  searchResults: [],
  searchTimer: null,

  // ---- Estado Espacial / Asteroides NASA NeoWs ----
  watchDate: '',
  spanDays: 7,
  neoLoading: false,
  neoLoadedOnce: false,
  neos: [],
  feedMeta: null,
  selectedNeoId: null,
  hoveredNeoId: null,
  spaceViewMode: 'orrery3d', // 'orrery3d' | 'radar2d'
  focusTarget: 'sun',        // 'sun' | 'earth' | 'selected'
  showAllOrbits: false,
  onlyHazardousVis: false,
  showZVectors: true,
  yaw: -0.68,
  pitch: 0.52,
  zoomAU: 1.52,
  panelOffsetX: 0,
  camCenter: { x: 0, y: 0, z: 0 },
  simJD: dateToJulianDay(new Date()),
  isPlaying: true,
  simSpeedDaysPerSec: 0,
  radarSweepAngle: 0,
  planetOrbitPolylines: new Map(),
  neoOrbitPolylines: new Map(),
  projectedNeoTargets: [],
  neoPanelOpen: true,
  neoFilter: 'all', // 'all' | 'pha' | 'close10' | 'large100'
  neoSort: 'distance', // 'distance' | 'size' | 'velocity' | 'date'
  neoSearch: '',

  // ---- Estado Sísmico / USGS (integrado en el mismo globo Planeta) ----
  showQuakesOnPlanet: true,
  planetCardTab: 'weather', // 'weather' | 'quakes'
  quakeFeedId: '2.5_day',
  quakeLoading: false,
  quakeLoadedOnce: false,
  quakeError: null,
  quakes: [],
  selectedQuakeId: null,
  hoveredQuakeId: null,
  quakePanelOpen: true,
  quakeSearch: '',
  projectedQuakePins: [],

  // ---- Estado SpaceX / Launch Library 2 ----
  spacexLoading: false,
  spacexLoadedOnce: false,
  spacexNotice: null,
  spacexLaunches: [],
  selectedLaunchId: null,
  spacexPanelOpen: true,
  projectedPadPins: [],
  pulsePhase: 0,

  // Interacción mouse / touch / pinch unificada
  activePointers: new Map(),
  isDragging: false,
  dragMoved: false,
  dragStartX: 0,
  dragStartY: 0,
  lastPointerX: 0,
  lastPointerY: 0,
  dragStartYaw: 0,
  dragStartPitch: 0,
  lastPinchDist: null,

  // Ciclo de vida
  rafId: null,
  clockTimer: null,
  lastTs: 0,
  cleanupFns: []
};

/* ==========================================
   Utilidades Matemáticas y de Paleta
   ========================================== */
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function normalizeLon(lon) {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

function clampLat(lat) {
  return clamp(lat, -85, 85);
}

function fmtNum(val, decimals = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-ES', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
}

function fmtInt(val) {
  const n = Math.round(Number(val));
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-ES');
}

function formatDiameterRange(neo) {
  if (!neo || (!neo.diameterMinM && !neo.diameterMaxM)) return '—';
  if (neo.diameterMaxM >= 1000) {
    return `${fmtNum(neo.diameterMinM / 1000, 2)} – ${fmtNum(neo.diameterMaxM / 1000, 2)} km`;
  }
  return `${fmtInt(neo.diameterMinM)} – ${fmtInt(neo.diameterMaxM)} m`;
}

function formatSimDateUTC(jd) {
  const iso = julianDayToDate(jd).toISOString();
  return `${iso.slice(0, 10)} · ${iso.slice(11, 16)} UTC`;
}

function readPalette() {
  const cs = getComputedStyle(document.documentElement);
  const pick = (name) => cs.getPropertyValue(name).trim();
  return {
    spaceBg: pick('--univ-space-bg'),
    gradInner: pick('--univ-space-grad-inner'),
    gradOuter: pick('--univ-space-grad-outer'),
    starInk: pick('--univ-star-ink'),
    // Globo
    oceanHi: pick('--univ-globe-ocean-hi'),
    oceanMid: pick('--univ-globe-ocean-mid'),
    oceanEdge: pick('--univ-globe-ocean-edge'),
    land: pick('--univ-globe-land'),
    landStroke: pick('--univ-globe-land-stroke'),
    graticule: pick('--univ-globe-graticule'),
    equator: pick('--univ-globe-equator'),
    atmosphere: pick('--univ-globe-atmosphere'),
    rim: pick('--univ-globe-rim'),
    night: pick('--univ-globe-night'),
    terminator: pick('--univ-globe-terminator'),
    cityDay: pick('--univ-globe-city-day'),
    cityNight: pick('--univ-globe-city-night'),
    cityActive: pick('--univ-globe-city-active'),
    cityGlow: pick('--univ-globe-city-glow'),
    // Espacio
    gridRing: pick('--univ-grid-ring'),
    gridAxis: pick('--univ-grid-axis'),
    eclipticDrop: pick('--univ-ecliptic-drop'),
    sunCore: pick('--univ-sun-core'),
    sunGlow: pick('--univ-sun-glow'),
    mercury: pick('--univ-mercury'),
    venus: pick('--univ-venus'),
    earth: pick('--univ-earth'),
    earthGlow: pick('--univ-earth-glow'),
    earthOrbit: pick('--univ-earth-orbit'),
    mars: pick('--univ-mars'),
    moon: pick('--univ-moon'),
    planetOrbit: pick('--univ-planet-orbit'),
    neoNominal: pick('--univ-neo-nominal'),
    neoNominalOrbit: pick('--univ-neo-nominal-orbit'),
    neoPha: pick('--univ-neo-pha'),
    neoPhaOrbit: pick('--univ-neo-pha-orbit'),
    neoPhaGlow: pick('--univ-neo-pha-glow'),
    neoSelected: pick('--univ-neo-selected'),
    neoSelectedOrbit: pick('--univ-neo-selected-orbit'),
    labelFg: pick('--univ-label-fg'),
    labelMuted: pick('--univ-label-muted'),
    labelBg: pick('--univ-label-bg'),
    radarSweep: pick('--univ-radar-sweep'),
    quakeLow: pick('--univ-quake-low'),
    quakeMid: pick('--univ-quake-mid'),
    quakeHigh: pick('--univ-quake-high'),
    quakeGlowHigh: pick('--univ-quake-glow-high'),
    quakeGlowMid: pick('--univ-quake-glow-mid'),
    spacexPad: pick('--univ-spacex-pad'),
    spacexArc: pick('--univ-spacex-arc'),
    spacexGlow: pick('--univ-spacex-glow')
  };
}

let cachedPalette = null;

function getAllCities() {
  const byId = new Map();
  FEATURED_CITIES.forEach(c => byId.set(c.id, c));
  state.customCities.forEach(c => byId.set(c.id, c));
  if (state.tempPin) {
    byId.set(state.tempPin.id, state.tempPin);
  }
  return Array.from(byId.values());
}

function getSelectedNeo() {
  if (!state.neos.length) return null;
  return state.neos.find(n => n.id === state.selectedNeoId) || state.neos[0];
}

function getSizeReferenceLabel(avgMeters) {
  if (!(avgMeters > 0)) return { label: 'Sin estimación óptica', pct: 8 };
  if (avgMeters < 15) return { label: 'Escala autobús / cápsula (~12 m)', pct: 16 };
  if (avgMeters < 45) return { label: 'Escala edificio de 10 pisos (~35 m)', pct: 32 };
  if (avgMeters < 95) return { label: 'Escala Boeing 747 (~70 m)', pct: 48 };
  if (avgMeters < 220) return { label: 'Escala estadio olímpico (~140 m)', pct: 65 };
  if (avgMeters < 480) return { label: 'Escala Torre Eiffel (~330 m)', pct: 82 };
  return { label: 'Escala planetesimal mayor (> 500 m)', pct: 100 };
}

function getFilteredNeos() {
  const q = state.neoSearch.trim().toLowerCase();
  const list = state.neos.filter(neo => {
    if (state.neoFilter === 'pha' && !neo.isHazardous) return false;
    if (state.neoFilter === 'close10' && !(neo.missDistanceLD <= 10)) return false;
    if (state.neoFilter === 'large100' && !(neo.diameterMaxM >= 100)) return false;
    if (q) {
      const hay = `${neo.name} ${neo.id} ${neo.elements?.classCode || ''} ${neo.elements?.className || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  list.sort((a, b) => {
    if (state.neoSort === 'size') return (b.diameterAvgM || 0) - (a.diameterAvgM || 0);
    if (state.neoSort === 'velocity') return (b.velocityKmS || 0) - (a.velocityKmS || 0);
    if (state.neoSort === 'date') return (a.approachEpochMs || 0) - (b.approachEpochMs || 0);
    return (a.missDistanceLD || 0) - (b.missDistanceLD || 0);
  });
  return list;
}

function rebuildOrbitCache() {
  state.planetOrbitPolylines.clear();
  state.neoOrbitPolylines.clear();
  INNER_PLANETS.forEach(p => {
    const el = getPlanetElementsAtJD(p, state.simJD);
    state.planetOrbitPolylines.set(p.id, sampleOrbitPoints3D(el, 120));
  });
  state.neos.forEach(neo => {
    if (neo.elements) {
      state.neoOrbitPolylines.set(neo.id, sampleOrbitPoints3D(neo.elements, 108));
    }
  });
}

/* ==========================================
   Proyecciones 3D: Esfera (Globo) y Espacio (Orrery)
   ========================================== */
function projectSphere(latDeg, lonDeg, cx, cy, R, cosLat0, sinLat0, lon0Rad) {
  const phi = latDeg * DEG2RAD;
  const lam = lonDeg * DEG2RAD;
  const dLam = lam - lon0Rad;
  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const cosDLam = Math.cos(dLam);
  const cosC = sinLat0 * sinPhi + cosLat0 * cosPhi * cosDLam;
  return {
    x: cx + R * cosPhi * Math.sin(dLam),
    y: cy - R * (cosLat0 * sinPhi - sinLat0 * cosPhi * cosDLam),
    visible: cosC >= 0,
    cosC
  };
}

function unprojectSphere(sx, sy, cx, cy, R) {
  const x = (sx - cx) / R;
  const y = (cy - sy) / R;
  const rho = Math.hypot(x, y);
  if (rho > 1) return null;
  const c = Math.asin(rho);
  const sinC = Math.sin(c);
  const cosC = Math.cos(c);
  const phi0 = state.rotLat * DEG2RAD;
  const lam0 = state.rotLon * DEG2RAD;
  const sinPhi0 = Math.sin(phi0);
  const cosPhi0 = Math.cos(phi0);
  if (rho < 1e-6) return { lat: state.rotLat, lon: state.rotLon };
  const phi = Math.asin(cosC * sinPhi0 + (y * sinC * cosPhi0) / rho);
  const lam = lam0 + Math.atan2(x * sinC, rho * cosPhi0 * cosC - y * sinPhi0 * sinC);
  return { lat: clampLat(phi * RAD2DEG), lon: normalizeLon(lam * RAD2DEG) };
}

function projectSpace3D(pt, center, width, height, scalePxPerAU) {
  const dx = pt.x - center.x;
  const dy = pt.y - center.y;
  const dz = pt.z - center.z;
  const cosY = Math.cos(state.yaw);
  const sinY = Math.sin(state.yaw);
  const cosP = Math.cos(state.pitch);
  const sinP = Math.sin(state.pitch);
  const rx = dx * cosY - dy * sinY;
  const ry = dx * sinY + dy * cosY;
  const camX = rx;
  const camY = ry * sinP - dz * cosP;
  const camZ = ry * cosP + dz * sinP;
  const camDistAU = Math.max(2.6, state.zoomAU * 2.8);
  const denom = camDistAU + camZ * 0.55;
  if (denom <= 0.15) return null;
  const persp = camDistAU / denom;
  return {
    sx: width * 0.5 + camX * scalePxPerAU * persp,
    sy: height * 0.5 + camY * scalePxPerAU * persp,
    depth: camZ,
    persp
  };
}

function drawPolyline3D(ctx, points, center, w, h, scale, strokeStyle, lineWidth = 1, dash = []) {
  if (!points || points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = strokeStyle;
  ctx.lineWidth = lineWidth;
  if (dash.length) ctx.setLineDash(dash);
  ctx.beginPath();
  let started = false;
  for (let i = 0; i < points.length; i++) {
    const p = projectSpace3D(points[i], center, w, h, scale);
    if (!p) { started = false; continue; }
    if (!started) { ctx.moveTo(p.sx, p.sy); started = true; }
    else ctx.lineTo(p.sx, p.sy);
  }
  ctx.stroke();
  ctx.restore();
}

/* ==========================================
   Renderizado de la Tierra (Usado tanto en Planeta como en la Transición hacia el Espacio)
   ========================================== */
function drawEarthSphere(ctx, cx, cy, R, pal, { showLabelsAlpha = 1, detailAlpha = 1 } = {}) {
  if (R < 2) return;
  const lat0Rad = state.rotLat * DEG2RAD;
  const lon0Rad = state.rotLon * DEG2RAD;
  const cosLat0 = Math.cos(lat0Rad);
  const sinLat0 = Math.sin(lat0Rad);
  const subsolar = getSubsolarPoint(new Date());

  // Halo atmosférico
  ctx.save();
  const atmo = ctx.createRadialGradient(cx, cy, R * 0.86, cx, cy, R * 1.18);
  atmo.addColorStop(0, pal.atmosphere);
  atmo.addColorStop(1, 'transparent');
  ctx.fillStyle = atmo;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();

  // Océano con sombreado 3D
  const oceanGrad = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.28, R * 0.08, cx, cy, R * 1.04);
  oceanGrad.addColorStop(0, pal.oceanHi);
  oceanGrad.addColorStop(0.58, pal.oceanMid);
  oceanGrad.addColorStop(1, pal.oceanEdge);
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(cx - R - 2, cy - R - 2, R * 2 + 4, R * 2 + 4);

  // Retícula geográfica
  if (state.showGraticule && R > 45) {
    ctx.save();
    ctx.globalAlpha = detailAlpha;
    ctx.lineWidth = 0.85;
    ctx.strokeStyle = pal.graticule;
    for (let lon = -180; lon < 180; lon += 30) {
      ctx.beginPath();
      let pen = false;
      for (let lat = -85; lat <= 85; lat += 4) {
        const p = projectSphere(lat, lon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
        if (p.visible) {
          if (!pen) { ctx.moveTo(p.x, p.y); pen = true; }
          else ctx.lineTo(p.x, p.y);
        } else pen = false;
      }
      ctx.stroke();
    }
    for (let lat = -60; lat <= 60; lat += 30) {
      ctx.beginPath();
      const isEq = lat === 0;
      ctx.strokeStyle = isEq ? pal.equator : pal.graticule;
      ctx.lineWidth = isEq ? 1.15 : 0.85;
      let pen = false;
      for (let lon = -180; lon <= 180; lon += 4) {
        const p = projectSphere(lat, lon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
        if (p.visible) {
          if (!pen) { ctx.moveTo(p.x, p.y); pen = true; }
          else ctx.lineTo(p.x, p.y);
        } else pen = false;
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Continentes y fronteras reales
  if (state.worldRings && state.worldRings.length > 0 && R > 10) {
    ctx.save();
    ctx.fillStyle = pal.land;
    ctx.strokeStyle = state.showBorders && R > 40 ? pal.landStroke : pal.land;
    ctx.lineWidth = state.globeZoom > 2.2 ? 1.0 : 0.72;
    ctx.lineJoin = 'round';
    const rings = state.worldRings;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      if (ring.length < 3) continue;
      let anyVisible = false;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < ring.length; i++) {
        const pt = ring[i];
        const p = projectSphere(pt[1], pt[0], cx, cy, R, cosLat0, sinLat0, lon0Rad);
        if (p.cosC > -0.02) {
          anyVisible = true;
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        } else if (started) {
          const dx = p.x - cx;
          const dy = p.y - cy;
          const d = Math.hypot(dx, dy) || 1;
          ctx.lineTo(cx + (dx / d) * R, cy + (dy / d) * R);
        }
      }
      if (anyVisible && started) {
        ctx.closePath();
        ctx.fill();
        if (state.showBorders && R > 40) ctx.stroke();
      }
    }
    ctx.restore();
  }

  // Sombra nocturna real (Terminador Solar)
  if (state.showTerminator && R > 18) {
    ctx.save();
    const antiLat = -subsolar.lat;
    const antiLon = normalizeLon(subsolar.lon + 180);
    const antiProj = projectSphere(antiLat, antiLon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
    const nX = antiProj.x - cx;
    const nY = antiProj.y - cy;
    const nLen = Math.hypot(nX, nY);
    const ncx = antiProj.visible ? antiProj.x : cx + (nX / (nLen || 1)) * R * 1.15;
    const ncy = antiProj.visible ? antiProj.y : cy + (nY / (nLen || 1)) * R * 1.15;
    const nightGrad = ctx.createRadialGradient(ncx, ncy, R * 0.12, ncx, ncy, R * 1.38);
    nightGrad.addColorStop(0, pal.night);
    nightGrad.addColorStop(0.72, pal.night);
    nightGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = nightGrad;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    if (R > 60) {
      const subPhi = subsolar.lat * DEG2RAD;
      const subLam = subsolar.lon * DEG2RAD;
      const uX = Math.cos(subPhi) * Math.cos(subLam);
      const uY = Math.cos(subPhi) * Math.sin(subLam);
      const uZ = Math.sin(subPhi);
      const vLen = Math.hypot(-uY, uX) || 1;
      const v1X = -uY / vLen;
      const v1Y = uX / vLen;
      const v2X = uY * 0 - uZ * v1Y;
      const v2Y = uZ * v1X - uX * 0;
      const v2Z = uX * v1Y - uY * v1X;

      ctx.strokeStyle = pal.terminator;
      ctx.globalAlpha = detailAlpha;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let pen = false;
      for (let deg = 0; deg <= 360; deg += 4) {
        const a = deg * DEG2RAD;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const px = ca * v1X + sa * v2X;
        const py = ca * v1Y + sa * v2Y;
        const pz = sa * v2Z;
        const lat = Math.asin(clamp(pz, -1, 1)) * RAD2DEG;
        const lon = Math.atan2(py, px) * RAD2DEG;
        const tp = projectSphere(lat, lon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
        if (tp.visible) {
          if (!pen) { ctx.moveTo(tp.x, tp.y); pen = true; }
          else ctx.lineTo(tp.x, tp.y);
        } else pen = false;
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Ciudades principales con anti-solape (solo en modo Planeta)
  state.projectedCityPins = [];
  if (showLabelsAlpha > 0.04 && R > 75 && state.activeLayer === 'planet') {
    const cities = getAllCities();
    const maxPriority = state.globeZoom >= 1.85 ? 3 : (state.globeZoom >= 1.15 ? 2 : 1);
    const now = new Date();
    const ranked = cities
      .filter(city => {
        const isSel = state.selectedCity && city.id === state.selectedCity.id;
        const isHov = state.hoveredCityId === city.id;
        return isSel || isHov || city.isCustom || city.isTemp || (city.priority || 1) <= maxPriority;
      })
      .sort((a, b) => {
        const score = (c) => {
          if (state.selectedCity && c.id === state.selectedCity.id) return 0;
          if (state.hoveredCityId === c.id) return 1;
          if (c.isTemp || c.isCustom) return 2;
          return 10 + (c.priority || 3);
        };
        return score(a) - score(b);
      });

    const boxes = [];
    const collides = (box) => boxes.some(b =>
      box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y
    );

    ctx.save();
    ctx.globalAlpha = showLabelsAlpha;
    for (let i = 0; i < ranked.length; i++) {
      const city = ranked[i];
      const isSel = state.selectedCity && city.id === state.selectedCity.id;
      const isHov = state.hoveredCityId === city.id;
      const p = projectSphere(city.lat, city.lon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
      if (!p.visible || p.cosC < 0.06) continue;

      const isDay = isSolarDaylight(city.lat, city.lon, subsolar);
      const radius = isSel ? 5.6 : (isHov ? 4.6 : ((city.priority || 2) === 1 ? 3.5 : 2.8));

      state.projectedCityPins.push({
        city,
        sx: p.x,
        sy: p.y,
        hitRadius: isSel ? 20 : 15
      });

      if (isSel || isHov) {
        const glow = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, isSel ? 19 : 13);
        glow.addColorStop(0, pal.cityGlow);
        glow.addColorStop(1, 'transparent');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.x, p.y, isSel ? 19 : 13, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = isSel ? pal.cityActive : (isDay ? pal.cityDay : pal.cityNight);
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.fill();

      if (isSel) {
        ctx.strokeStyle = pal.cityActive;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
        ctx.stroke();
      }

      const showTime = isSel || state.globeZoom >= 2.0;
      const labelText = showTime && city.tz
        ? `${city.name} · ${formatCityLocalTime(city.tz, 0, now).time.slice(0, 5)}`
        : city.name;
      ctx.font = isSel
        ? '600 11px "IBM Plex Mono", monospace'
        : (city.priority === 1 ? '600 9.5px "IBM Plex Mono", monospace' : '500 9px "IBM Plex Mono", monospace');
      const tw = ctx.measureText(labelText).width;
      const lx = p.x + radius + 5;
      const ly = p.y + 3;
      const box = { x: lx - 3, y: ly - 10, w: tw + 8, h: 14 };

      if (isSel || isHov || !collides(box)) {
        boxes.push(box);
        if (isSel || isHov) {
          ctx.fillStyle = pal.labelBg;
          ctx.fillRect(box.x, box.y, box.w, box.h);
          ctx.strokeStyle = isSel ? pal.cityActive : pal.landStroke;
          ctx.lineWidth = 0.75;
          ctx.strokeRect(box.x, box.y, box.w, box.h);
        }
        ctx.fillStyle = isSel ? pal.cityActive : (isDay ? pal.labelFg : pal.cityNight);
        ctx.fillText(labelText, lx, ly);
      }
    }
    ctx.restore();
  }

  // Capa de Sismos pulsantes en rojo sobre el MISMO globo de Planeta / Clima
  state.projectedQuakePins = [];
  if (showLabelsAlpha > 0.04 && R > 75 && state.activeLayer === 'planet' && state.showQuakesOnPlanet) {
    const nowPulse = state.pulsePhase;
    ctx.save();
    ctx.globalAlpha = showLabelsAlpha;
    const list = state.quakes.slice(0, 140);
    for (let i = 0; i < list.length; i++) {
      const q = list[i];
      const p = projectSphere(q.lat, q.lon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
      if (!p.visible || p.cosC < 0.05) continue;

      const sev = getQuakeSeverity(q.mag);
      const isSel = state.selectedQuakeId === q.id;
      const isHov = state.hoveredQuakeId === q.id;
      const color = sev.level === 'high' ? pal.quakeHigh : (sev.level === 'mid' ? pal.quakeMid : pal.quakeLow);
      const baseR = Math.max(3, Math.min(13, (q.mag - 1.2) * 2.2)) * (isSel ? 1.25 : 1);

      state.projectedQuakePins.push({ quake: q, sx: p.x, sy: p.y, hitRadius: Math.max(14, baseR + 8) });

      // Onda sísmica pulsante
      if (sev.level !== 'low' || isSel) {
        const wave = ((nowPulse * 0.7 + (i * 0.19)) % 1);
        const ringR = baseR + wave * (sev.level === 'high' ? 28 : 18);
        ctx.save();
        ctx.strokeStyle = color;
        ctx.globalAlpha = showLabelsAlpha * (1 - wave) * (isSel ? 0.95 : 0.65);
        ctx.lineWidth = isSel ? 2 : 1.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      if (isSel || sev.level === 'high') {
        const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, baseR * 2.6);
        g.addColorStop(0, sev.level === 'high' ? pal.quakeGlowHigh : pal.quakeGlowMid);
        g.addColorStop(1, 'transparent');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(p.x, p.y, baseR * 2.6, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, baseR, 0, Math.PI * 2);
      ctx.fill();

      if (isSel || isHov || q.mag >= 5.2) {
        ctx.font = isSel ? '600 10.5px "IBM Plex Mono", monospace' : '500 9px "IBM Plex Mono", monospace';
        const tag = `M${q.mag.toFixed(1)}`;
        const tw = ctx.measureText(tag).width;
        const lx = p.x + baseR + 5;
        const ly = p.y + 3;
        ctx.fillStyle = pal.labelBg;
        ctx.fillRect(lx - 3, ly - 10, tw + 6, 13);
        ctx.fillStyle = isSel ? color : pal.labelFg;
        ctx.fillText(tag, lx, ly);
      }
    }
    ctx.restore();
  }

  // Capa de Plataformas & Trayectorias de Lanzamiento SpaceX sobre el globo
  state.projectedPadPins = [];
  if (showLabelsAlpha > 0.04 && R > 75 && state.activeLayer === 'spacex') {
    const selLaunch = state.spacexLaunches.find(l => l.id === state.selectedLaunchId) || state.spacexLaunches[0];
    ctx.save();
    ctx.globalAlpha = showLabelsAlpha;
    for (let i = 0; i < SPACEX_PADS.length; i++) {
      const pad = SPACEX_PADS[i];
      const p = projectSphere(pad.lat, pad.lon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
      if (!p.visible || p.cosC < 0.05) continue;

      const isSelPad = selLaunch && selLaunch.padCode === pad.code;
      state.projectedPadPins.push({ pad, sx: p.x, sy: p.y, hitRadius: 20 });

      // Trayectoria orbital proyectada según acimut real
      const az = (pad.azimuthDeg || 75) * DEG2RAD;
      const arcPts = [];
      for (let s = 0; s <= 18; s++) {
        const d = s * 1.45;
        const aLat = clampLat(pad.lat + Math.cos(az) * d);
        const aLon = normalizeLon(pad.lon + (Math.sin(az) * d) / Math.max(0.25, Math.cos(pad.lat * DEG2RAD)));
        arcPts.push(projectSphere(aLat, aLon, cx, cy, R + (s * 1.8), cosLat0, sinLat0, lon0Rad));
      }
      ctx.save();
      ctx.strokeStyle = pal.spacexArc;
      ctx.lineWidth = isSelPad ? 2.1 : 1.15;
      ctx.setLineDash([4, 4]);
      ctx.lineDashOffset = -state.pulsePhase * 18;
      ctx.beginPath();
      let pen = false;
      for (const ap of arcPts) {
        if (ap.visible) {
          if (!pen) { ctx.moveTo(ap.x, ap.y); pen = true; }
          else ctx.lineTo(ap.x, ap.y);
        } else pen = false;
      }
      ctx.stroke();
      ctx.restore();

      // Halo y rombo táctico de la plataforma
      const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, isSelPad ? 22 : 13);
      g.addColorStop(0, pal.spacexGlow);
      g.addColorStop(1, 'transparent');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSelPad ? 22 : 13, 0, Math.PI * 2);
      ctx.fill();

      const dr = isSelPad ? 6.5 : 4.8;
      ctx.fillStyle = isSelPad ? pal.cityActive : pal.spacexPad;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - dr);
      ctx.lineTo(p.x + dr, p.y);
      ctx.lineTo(p.x, p.y + dr);
      ctx.lineTo(p.x - dr, p.y);
      ctx.closePath();
      ctx.fill();

      ctx.font = isSelPad ? '600 10.5px "IBM Plex Mono", monospace' : '500 9.5px "IBM Plex Mono", monospace';
      const label = pad.code;
      const tw = ctx.measureText(label).width;
      const lx = p.x + dr + 6;
      const ly = p.y + 3;
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(lx - 4, ly - 10, tw + 8, 14);
      ctx.strokeStyle = isSelPad ? pal.cityActive : pal.spacexPad;
      ctx.lineWidth = 0.75;
      ctx.strokeRect(lx - 4, ly - 10, tw + 8, 14);
      ctx.fillStyle = isSelPad ? pal.cityActive : pal.labelFg;
      ctx.fillText(label, lx, ly);
    }
    ctx.restore();
  }

  ctx.restore(); // Fin clip esfera

  // Contorno fino orbital
  ctx.save();
  ctx.strokeStyle = pal.rim;
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/* ==========================================
   Renderizado de la Capa Espacial (Asteroides & Órbitas)
   ========================================== */
function drawSpaceOrreryLayer(ctx, w, h, pal, alpha, blend) {
  ctx.save();
  ctx.globalAlpha = alpha;

  const jd = state.simJD;
  const selected = getSelectedNeo();
  const planetPositions = new Map();
  INNER_PLANETS.forEach(p => {
    planetPositions.set(p.id, computeHeliocentricPosition(getPlanetElementsAtJD(p, jd), jd));
  });
  const earthPos = planetPositions.get('earth') || { x: 1, y: 0, z: 0 };

  const visibleNeos = state.onlyHazardousVis
    ? state.neos.filter(n => n.isHazardous || n.id === selected?.id)
    : state.neos;
  const neoPositions = new Map();
  visibleNeos.forEach(neo => {
    neoPositions.set(neo.id, computeHeliocentricPosition(neo.elements, jd));
  });

  // Centro de cámara interpolado
  let targetCenter = { x: 0, y: 0, z: 0 };
  if (state.focusTarget === 'earth') targetCenter = earthPos;
  else if (state.focusTarget === 'selected' && selected) {
    targetCenter = neoPositions.get(selected.id) || computeHeliocentricPosition(selected.elements, jd);
  }
  state.camCenter.x += (targetCenter.x - state.camCenter.x) * 0.18;
  state.camCenter.y += (targetCenter.y - state.camCenter.y) * 0.18;
  state.camCenter.z += (targetCenter.z - state.camCenter.z) * 0.18;

  const center = state.camCenter;
  const scale = (Math.min(w, h) * 0.42) / Math.max(0.18, state.zoomAU);

  // Rejilla polar eclíptica
  [0.5, 1.0, 1.5, 2.0, 2.5].forEach(rAU => {
    const pts = [];
    for (let s = 0; s <= 72; s++) {
      const a = (s / 72) * Math.PI * 2;
      pts.push({ x: Math.cos(a) * rAU, y: Math.sin(a) * rAU, z: 0 });
    }
    drawPolyline3D(ctx, pts, center, w, h, scale, pal.gridRing, 1, [3, 5]);
  });
  drawPolyline3D(ctx, [{ x: -2.6, y: 0, z: 0 }, { x: 2.6, y: 0, z: 0 }], center, w, h, scale, pal.gridAxis, 1);
  drawPolyline3D(ctx, [{ x: 0, y: -2.6, z: 0 }, { x: 0, y: 2.6, z: 0 }], center, w, h, scale, pal.gridAxis, 1);

  // Órbitas planetarias
  INNER_PLANETS.forEach(p => {
    const poly = state.planetOrbitPolylines.get(p.id);
    drawPolyline3D(ctx, poly, center, w, h, scale, p.id === 'earth' ? pal.earthOrbit : pal.planetOrbit, p.id === 'earth' ? 1.45 : 1.05);
  });

  // Órbitas de NEOs
  visibleNeos.forEach(neo => {
    const isSel = selected && neo.id === selected.id;
    const isHov = state.hoveredNeoId === neo.id;
    if (!state.showAllOrbits && !isSel && !isHov) return;
    const poly = state.neoOrbitPolylines.get(neo.id);
    const stroke = isSel
      ? pal.neoSelectedOrbit
      : isHov
        ? (neo.isHazardous ? pal.neoPha : pal.labelFg)
        : (neo.isHazardous ? pal.neoPhaOrbit : pal.neoNominalOrbit);
    drawPolyline3D(ctx, poly, center, w, h, scale, stroke, isSel ? 1.9 : (isHov ? 1.4 : 1), isHov && !isSel ? [4, 3] : []);
  });

  // Vector Tierra <-> Asteroide seleccionado
  if (selected) {
    const selPos = neoPositions.get(selected.id) || computeHeliocentricPosition(selected.elements, jd);
    drawPolyline3D(ctx, [earthPos, selPos], center, w, h, scale, pal.neoSelectedOrbit, 1.1, [4, 4]);
    const mid = projectSpace3D(
      { x: (earthPos.x + selPos.x) * 0.5, y: (earthPos.y + selPos.y) * 0.5, z: (earthPos.z + selPos.z) * 0.5 },
      center, w, h, scale
    );
    const dAU = Math.hypot(selPos.x - earthPos.x, selPos.y - earthPos.y, selPos.z - earthPos.z);
    if (mid && mid.sx > 30 && mid.sx < w - 90 && mid.sy > 20 && mid.sy < h - 20) {
      ctx.font = '500 10px "IBM Plex Mono", monospace';
      const txt = `Δ ${dAU.toFixed(3)} AU`;
      const tw = ctx.measureText(txt).width;
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(mid.sx - 4, mid.sy - 11, tw + 8, 15);
      ctx.fillStyle = pal.neoSelected;
      ctx.fillText(txt, mid.sx, mid.sy);
    }
  }

  // Pilares Z hacia la eclíptica
  if (state.showZVectors) {
    visibleNeos.forEach(neo => {
      const pos = neoPositions.get(neo.id);
      if (!pos || Math.abs(pos.z) < 0.008) return;
      const isSel = selected && neo.id === selected.id;
      if (!isSel && !state.showAllOrbits && visibleNeos.length > 36 && !neo.isHazardous) return;
      drawPolyline3D(ctx, [pos, { x: pos.x, y: pos.y, z: 0 }], center, w, h, scale, isSel ? pal.neoSelectedOrbit : pal.eclipticDrop, isSel ? 1.2 : 0.8, [2, 2]);
    });
  }

  // Cola de render por profundidad
  const queue = [];
  const sunP = projectSpace3D({ x: 0, y: 0, z: 0 }, center, w, h, scale);
  if (sunP) queue.push({ type: 'sun', proj: sunP, depth: sunP.depth });

  let earthProjRef = null;
  INNER_PLANETS.forEach(p => {
    const pos = planetPositions.get(p.id);
    const proj = projectSpace3D(pos, center, w, h, scale);
    if (proj) {
      queue.push({ type: 'planet', planet: p, proj, depth: proj.depth });
      if (p.id === 'earth') earthProjRef = proj;
    }
  });

  state.projectedNeoTargets = [];
  visibleNeos.forEach(neo => {
    const pos = neoPositions.get(neo.id);
    const proj = projectSpace3D(pos, center, w, h, scale);
    if (proj) {
      queue.push({ type: 'neo', neo, proj, depth: proj.depth });
      state.projectedNeoTargets.push({
        id: neo.id,
        sx: proj.sx,
        sy: proj.sy,
        hitRadius: neo.id === selected?.id ? 16 : 13
      });
    }
  });

  queue.sort((a, b) => b.depth - a.depth);
  queue.forEach(item => {
    const { sx, sy } = item.proj;
    if (sx < -40 || sx > w + 40 || sy < -40 || sy > h + 40) return;

    if (item.type === 'sun') {
      const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, 26);
      glow.addColorStop(0, pal.sunGlow);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.sunCore;
      ctx.beginPath();
      ctx.arc(sx, sy, 6.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '600 10px "IBM Plex Mono", monospace';
      ctx.fillStyle = pal.labelFg;
      ctx.fillText('SOL', sx + 9, sy + 3);
      return;
    }

    if (item.type === 'planet') {
      const p = item.planet;
      // Mientras dura la transición desde Planeta, la Tierra real se encarga de llegar hasta su posición orbital
      if (p.id === 'earth' && blend < 0.995) {
        return;
      }
      if (p.id === 'earth') {
        drawEarthSphere(ctx, sx, sy, 9.5, pal, { showLabelsAlpha: 0, detailAlpha: 0.4 });
        ctx.font = '600 10.5px "IBM Plex Mono", monospace';
        ctx.fillStyle = pal.earth;
        ctx.fillText('TIERRA', sx + 13, sy + 3);
        return;
      }
      const pColor = p.id === 'mercury' ? pal.mercury : p.id === 'venus' ? pal.venus : pal.mars;
      ctx.fillStyle = pColor;
      ctx.beginPath();
      ctx.arc(sx, sy, p.radiusPx, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = '500 9.5px "IBM Plex Mono", monospace';
      ctx.fillStyle = pal.labelMuted;
      ctx.fillText(p.name.toUpperCase(), sx + p.radiusPx + 5, sy + 3);
      return;
    }

    const neo = item.neo;
    const isSel = selected && neo.id === selected.id;
    const isHov = state.hoveredNeoId === neo.id;
    const baseR = isSel ? 5.2 : (neo.isHazardous ? 3.8 : 2.9);

    if (neo.isHazardous || isSel) {
      const halo = ctx.createRadialGradient(sx, sy, 1, sx, sy, isSel ? 18 : 11);
      halo.addColorStop(0, isSel ? pal.sunGlow : pal.neoPhaGlow);
      halo.addColorStop(1, 'transparent');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sx, sy, isSel ? 18 : 11, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = isSel ? pal.neoSelected : (neo.isHazardous ? pal.neoPha : pal.neoNominal);
    ctx.beginPath();
    ctx.arc(sx, sy, baseR, 0, Math.PI * 2);
    ctx.fill();

    if (isSel || isHov) {
      const box = isSel ? 10 : 8;
      ctx.strokeStyle = isSel ? pal.neoSelected : pal.labelFg;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(sx - box, sy - box + 4); ctx.lineTo(sx - box, sy - box); ctx.lineTo(sx - box + 4, sy - box);
      ctx.moveTo(sx + box - 4, sy - box); ctx.lineTo(sx + box, sy - box); ctx.lineTo(sx + box, sy - box + 4);
      ctx.moveTo(sx + box, sy + box - 4); ctx.lineTo(sx + box, sy + box); ctx.lineTo(sx + box - 4, sy + box);
      ctx.moveTo(sx - box + 4, sy + box); ctx.lineTo(sx - box, sy + box); ctx.lineTo(sx - box, sy + box - 4);
      ctx.stroke();

      ctx.font = '600 10.5px "IBM Plex Mono", monospace';
      const tag = `${neo.shortName} · ${fmtNum(neo.missDistanceLD, 1)} LD`;
      const tw = ctx.measureText(tag).width;
      const lx = Math.min(w - tw - 12, Math.max(8, sx + 13));
      const ly = Math.max(18, sy - 7);
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(lx - 4, ly - 11, tw + 8, 15);
      ctx.strokeStyle = isSel ? pal.neoSelectedOrbit : pal.gridAxis;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(lx - 4, ly - 11, tw + 8, 15);
      ctx.fillStyle = isSel ? pal.neoSelected : pal.labelFg;
      ctx.fillText(tag, lx, ly);
    }
  });

  ctx.restore();
  return earthProjRef;
}

function drawSpaceRadarLayer(ctx, w, h, pal, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  const cx = w * 0.5;
  const cy = h * 0.5;
  const selected = getSelectedNeo();
  const visibleNeos = state.onlyHazardousVis
    ? state.neos.filter(n => n.isHazardous || n.id === selected?.id)
    : state.neos;

  const maxDataLD = Math.max(12, ...visibleNeos.map(n => Math.min(80, n.missDistanceLD || 10)));
  const maxRadarLD = maxDataLD <= 20 ? 20 : (maxDataLD <= 40 ? 40 : 75);
  const maxRadiusPx = Math.min(w, h) * 0.42;
  const ldToR = (ld) => (Math.sqrt(clamp(ld, 0.05, maxRadarLD * 1.06)) / Math.sqrt(maxRadarLD)) * maxRadiusPx;

  if (typeof ctx.createConicGradient === 'function') {
    const sweep = ctx.createConicGradient(state.radarSweepAngle, cx, cy);
    sweep.addColorStop(0, pal.radarSweep);
    sweep.addColorStop(0.14, 'transparent');
    sweep.addColorStop(1, 'transparent');
    ctx.fillStyle = sweep;
    ctx.beginPath();
    ctx.arc(cx, cy, maxRadiusPx, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.strokeStyle = pal.gridRing;
  ctx.lineWidth = 1;
  for (let deg = 0; deg < 360; deg += 30) {
    const rad = deg * DEG2RAD;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(rad) * maxRadiusPx, cy + Math.sin(rad) * maxRadiusPx);
    ctx.stroke();
  }

  const rings = maxRadarLD <= 20 ? [1, 5, 10, 20] : (maxRadarLD <= 40 ? [1, 5, 15, 40] : [1, 5, 20, 50, 75]);
  rings.forEach(ringLD => {
    const r = ldToR(ringLD);
    const isLunar = ringLD === 1;
    ctx.save();
    ctx.strokeStyle = isLunar ? pal.earthOrbit : pal.gridAxis;
    ctx.lineWidth = isLunar ? 1.4 : 1;
    if (isLunar) ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = '500 9.5px "IBM Plex Mono", monospace';
    ctx.fillStyle = isLunar ? pal.earth : pal.labelMuted;
    ctx.fillText(isLunar ? '1.0 LD (LUNA)' : `${ringLD} LD`, cx + 5, cy - r + 11);
    ctx.restore();
  });

  // Luna
  const moonAng = ((state.simJD - 2451550.1) / 29.530588853) * Math.PI * 2;
  const mx = cx + Math.cos(moonAng) * ldToR(1);
  const my = cy + Math.sin(moonAng) * ldToR(1);
  ctx.fillStyle = pal.moon;
  ctx.beginPath();
  ctx.arc(mx, my, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.font = '500 9px "IBM Plex Mono", monospace';
  ctx.fillStyle = pal.labelMuted;
  ctx.fillText('LUNA', mx + 6, my + 3);

  state.projectedNeoTargets = [];
  visibleNeos.forEach(neo => {
    const r = ldToR(neo.missDistanceLD || 1);
    const ang = neo.radarAngleRad || 0;
    const sx = cx + Math.cos(ang) * r;
    const sy = cy + Math.sin(ang) * r;
    const isSel = selected && neo.id === selected.id;
    const isHov = state.hoveredNeoId === neo.id;

    state.projectedNeoTargets.push({ id: neo.id, sx, sy, hitRadius: isSel ? 16 : 13 });

    if (isSel) {
      ctx.save();
      ctx.strokeStyle = pal.neoSelectedOrbit;
      ctx.lineWidth = 1.15;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(sx, sy);
      ctx.stroke();
      ctx.restore();
    }

    if (neo.isHazardous || isSel) {
      const glow = ctx.createRadialGradient(sx, sy, 1, sx, sy, isSel ? 16 : 10);
      glow.addColorStop(0, isSel ? pal.sunGlow : pal.neoPhaGlow);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(sx, sy, isSel ? 16 : 10, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = isSel ? pal.neoSelected : (neo.isHazardous ? pal.neoPha : pal.neoNominal);
    ctx.beginPath();
    ctx.arc(sx, sy, isSel ? 5.2 : (neo.isHazardous ? 3.8 : 3.0), 0, Math.PI * 2);
    ctx.fill();

    if (isSel || isHov || neo.missDistanceLD < 5) {
      ctx.font = isSel ? '600 10.5px "IBM Plex Mono", monospace' : '500 9.5px "IBM Plex Mono", monospace';
      const txt = `${neo.shortName} (${fmtNum(neo.missDistanceLD, 2)} LD)`;
      const tw = ctx.measureText(txt).width;
      const lx = Math.min(w - tw - 10, Math.max(8, sx + 11));
      const ly = Math.max(16, sy - 6);
      ctx.fillStyle = pal.labelBg;
      ctx.fillRect(lx - 3, ly - 10, tw + 6, 14);
      ctx.fillStyle = isSel ? pal.neoSelected : (neo.isHazardous ? pal.neoPha : pal.labelFg);
      ctx.fillText(txt, lx, ly);
    }
  });

  ctx.restore();
}

/* ==========================================
   Frame Unificado con Transición Planeta <-> Espacio
   ========================================== */
function renderUnifiedFrame(ts) {
  const canvas = document.getElementById('univ-unified-canvas');
  if (!canvas || !document.body.contains(canvas)) {
    destroyUniverseStage();
    return;
  }

  const dtSec = state.lastTs ? Math.min(0.06, (ts - state.lastTs) / 1000) : 0.016;
  state.lastTs = ts;

  // Animación continua de altitud (0 = Planeta, 1 = Espacio)
  const diffBlend = state.targetSpaceBlend - state.spaceBlend;
  if (Math.abs(diffBlend) > 0.002) {
    state.spaceBlend += diffBlend * Math.min(1, dtSec * 3.8);
  } else {
    state.spaceBlend = state.targetSpaceBlend;
  }
  const eased = smoothstep(0, 1, state.spaceBlend);

  // Simulación orbital y pulsos sísmicos/trayectorias
  state.pulsePhase += dtSec;
  if (state.isPlaying) {
    state.simJD += (state.simSpeedDaysPerSec === 0 ? dtSec / 86400 : state.simSpeedDaysPerSec * dtSec);
    state.radarSweepAngle = (state.radarSweepAngle + dtSec * 1.15) % (Math.PI * 2);
  }

  // Rotación/vuelo de la Tierra (modo planeta)
  if (!state.isDragging && state.spaceBlend < 0.5) {
    if (state.targetLat !== null && state.targetLon !== null) {
      let dLon = state.targetLon - state.rotLon;
      if (dLon > 180) dLon -= 360;
      if (dLon < -180) dLon += 360;
      const dLat = state.targetLat - state.rotLat;
      const dZoom = state.targetGlobeZoom !== null ? state.targetGlobeZoom - state.globeZoom : 0;
      const k = Math.min(1, dtSec * 6.5);
      state.rotLat = clampLat(state.rotLat + dLat * k);
      state.rotLon = normalizeLon(state.rotLon + dLon * k);
      if (state.targetGlobeZoom !== null) state.globeZoom += dZoom * k;
      if (Math.abs(dLat) < 0.08 && Math.abs(dLon) < 0.08 && Math.abs(dZoom) < 0.01) {
        state.rotLat = state.targetLat;
        state.rotLon = state.targetLon;
        if (state.targetGlobeZoom !== null) state.globeZoom = state.targetGlobeZoom;
        state.targetLat = null;
        state.targetLon = null;
        state.targetGlobeZoom = null;
      }
    } else if (Math.abs(state.velLon) > 0.02 || Math.abs(state.velLat) > 0.02) {
      state.rotLon = normalizeLon(state.rotLon + state.velLon * dtSec * 60);
      state.rotLat = clampLat(state.rotLat + state.velLat * dtSec * 60);
      const damp = Math.pow(0.92, dtSec * 60);
      state.velLon *= damp;
      state.velLat *= damp;
    } else if (state.autoRotate && state.globeZoom <= 1.18) {
      state.rotLon = normalizeLon(state.rotLon + dtSec * 1.3);
    }
  } else if (state.autoRotate && state.spaceBlend >= 0.5) {
    // La Tierra sigue girando suavemente mientras se ve desde el espacio
    state.rotLon = normalizeLon(state.rotLon + dtSec * 4.5);
  }

  // Sizing HiDPI
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(280, Math.floor(rect.width));
  const h = Math.max(360, Math.floor(rect.height));
  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }

  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);
  if (!cachedPalette) cachedPalette = readPalette();
  const pal = cachedPalette;

  // 1. Fondo cósmico y estrellas (más intensas al alejarse al espacio)
  const bgGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, 16, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  bgGrad.addColorStop(0, pal.gradInner || pal.spaceBg);
  bgGrad.addColorStop(1, pal.gradOuter || pal.spaceBg);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  const starBoost = 0.65 + eased * 0.35;
  ctx.save();
  ctx.fillStyle = pal.starInk;
  for (let i = 0; i < STARFIELD.length; i++) {
    const s = STARFIELD[i];
    ctx.globalAlpha = clamp(s.a * starBoost, 0.08, 1);
    ctx.beginPath();
    ctx.arc(s.u * w, s.v * h, s.r * (0.9 + eased * 0.25), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // 2. Capa espacial y Tierra centradas ópticamente en el área visible (descontando panel derecho abierto)
  const rightPanelOpen = (state.activeLayer === 'planet' && state.planetPanelOpen)
    || (state.activeLayer === 'spacex' && state.spacexPanelOpen)
    || (state.activeLayer === 'asteroids' && state.neoPanelOpen);
  const targetOffsetX = (rightPanelOpen && w >= 961) ? 182 : 0;
  state.panelOffsetX += (targetOffsetX - state.panelOffsetX) * Math.min(1, dtSec * 8);

  ctx.save();
  ctx.translate(-state.panelOffsetX, 0);

  const spaceAlpha = smoothstep(0.18, 0.92, eased);
  let targetEarthProj = null;
  if (spaceAlpha > 0.01) {
    if (state.spaceViewMode === 'radar2d') {
      drawSpaceRadarLayer(ctx, w, h, pal, spaceAlpha);
    } else {
      targetEarthProj = drawSpaceOrreryLayer(ctx, w, h, pal, spaceAlpha, eased);
    }
  }

  // 3. Planeta Tierra vivo y continuo (se encoge hacia el espacio / se agranda al volver a Planeta)
  const planetFullR = Math.min(w - state.panelOffsetX * 1.4, h) * 0.455 * state.globeZoom;
  const labelFade = 1 - smoothstep(0.05, 0.40, eased);
  const detailFade = 1 - smoothstep(0.25, 0.85, eased);

  if (state.spaceViewMode === 'radar2d') {
    const earthTargetR = 16;
    const R = planetFullR + (earthTargetR - planetFullR) * eased;
    drawEarthSphere(ctx, w * 0.5, h * 0.5, R, pal, { showLabelsAlpha: labelFade, detailAlpha: detailFade });
  } else if (eased < 0.995) {
    const tx = targetEarthProj ? targetEarthProj.sx : w * 0.5;
    const ty = targetEarthProj ? targetEarthProj.sy : h * 0.5;
    const earthOrbitR = 9.5;
    const cx = w * 0.5 + (tx - w * 0.5) * eased;
    const cy = h * 0.5 + (ty - h * 0.5) * eased;
    const R = planetFullR + (earthOrbitR - planetFullR) * eased;
    drawEarthSphere(ctx, cx, cy, R, pal, { showLabelsAlpha: labelFade, detailAlpha: detailFade });
  }

  ctx.restore(); // Fin translate de centrado óptico

  ctx.restore();

  // Telemetría de barra inferior y dossier kepleriano en vivo
  const statusEl = document.getElementById('univ-hud-telemetry');
  if (statusEl) {
    if (eased < 0.5) {
      const latL = `${Math.abs(state.rotLat).toFixed(1)}°${state.rotLat >= 0 ? 'N' : 'S'}`;
      const lonL = `${Math.abs(state.rotLon).toFixed(1)}°${state.rotLon >= 0 ? 'E' : 'O'}`;
      statusEl.textContent = `${latL} · ${lonL} · ${state.globeZoom.toFixed(2)}×`;
    } else {
      statusEl.textContent = formatSimDateUTC(state.simJD);
    }
  }

  if (eased >= 0.5 && state.neos.length > 0) {
    const sel = getSelectedNeo();
    if (sel) {
      const pos = computeHeliocentricPosition(sel.elements, state.simJD);
      const earthPos = computeHeliocentricPosition(getPlanetElementsAtJD(INNER_PLANETS[2], state.simJD), state.simJD);
      const dAU = Math.hypot(pos.x - earthPos.x, pos.y - earthPos.y, pos.z - earthPos.z);
      const xyzEl = document.getElementById('univ-live-xyz');
      const rEl = document.getElementById('univ-live-r-sun');
      const dEl = document.getElementById('univ-live-delta-earth');
      if (xyzEl) xyzEl.textContent = `X ${pos.x >= 0 ? '+' : ''}${pos.x.toFixed(4)} · Y ${pos.y >= 0 ? '+' : ''}${pos.y.toFixed(4)} · Z ${pos.z >= 0 ? '+' : ''}${pos.z.toFixed(4)} AU`;
      if (rEl) rEl.textContent = `${pos.r.toFixed(4)} AU`;
      if (dEl) dEl.textContent = `${dAU.toFixed(4)} AU (${fmtNum((dAU * AU_IN_KM) / 1e6, 2)} M km)`;
    }
  }

  state.rafId = requestAnimationFrame(renderUnifiedFrame);
}

/* ==========================================
   HTML de los Paneles Contextuales (Planeta & Asteroides)
   ========================================== */
function renderPlanetCardInnerHTML() {
  const city = state.selectedCity;
  const data = state.weatherData;
  const unit = state.tempUnit;
  if (!city) {
    return `<div class="univ-wx-empty">Toca cualquier ciudad o lugar en el planeta.</div>`;
  }

  const tz = data?.timezone || city.tz || '';
  const { time, date } = formatCityLocalTime(tz, data?.utcOffsetSeconds || 0, new Date());
  const cur = data?.current;
  const meta = cur ? getWeatherMeta(cur.weatherCode, cur.isDay) : null;
  const daily = data?.daily || [];
  const todayInfo = daily[0] || null;
  const gMin = daily.length ? Math.min(...daily.map(d => d.minC ?? 0)) : 0;
  const gMax = daily.length ? Math.max(...daily.map(d => d.maxC ?? 10)) : 10;
  const span = Math.max(1, gMax - gMin);

  return `
    <div class="univ-wx-head">
      <div class="univ-wx-title-wrap">
        <div class="univ-wx-location-line">
          ${icon('mapPin')}
          <strong class="univ-wx-city">${escapeHTML(city.name)}</strong>
        </div>
        <div class="univ-wx-sub mono">
          ${escapeHTML(city.country || '')}${city.admin ? ` · ${escapeHTML(city.admin)}` : ''}
        </div>
      </div>
      <div class="univ-wx-head-btns">
        <button type="button" class="univ-wx-unit-btn mono" id="btn-wx-unit" title="Cambiar °C / °F">°${unit}</button>
        <button type="button" class="univ-wx-close-btn" id="btn-wx-close" aria-label="Ocultar panel">${icon('close')}</button>
      </div>
    </div>

    <div class="univ-wx-clock-row">
      <div>
        <div class="univ-wx-clock mono" id="univ-wx-local-time">${escapeHTML(time)}</div>
        <div class="univ-wx-date mono" id="univ-wx-local-date">${escapeHTML(date)}</div>
      </div>
      <span class="badge ${cur?.isDay ? 'badge-silver' : 'badge-warning'} mono">
        ${cur ? (cur.isDay ? 'DÍA' : 'NOCHE') : 'UTC'}
      </span>
    </div>

    ${state.weatherLoading ? `
      <div class="univ-wx-loading mono">ACTUALIZANDO DATOS DEL DÍA...</div>
    ` : state.weatherError ? `
      <div class="univ-wx-empty">
        <p>${escapeHTML(state.weatherError)}</p>
        <button type="button" class="btn btn-secondary" id="btn-wx-retry" style="margin-top:8px;">${icon('refresh')} Reintentar</button>
      </div>
    ` : cur ? `
      <div class="univ-wx-current">
        <div class="univ-wx-temp-block">
          <span class="univ-wx-hero-icon ${meta?.tone === 'sun' ? 'is-sun' : meta?.tone === 'rain' ? 'is-rain' : ''}">${icon(meta?.icon || 'cloud')}</span>
          <span class="univ-wx-temp mono">${formatTemp(cur.tempC, unit, false)}<small>°${unit}</small></span>
        </div>
        <div class="univ-wx-cond-meta">
          <strong>${escapeHTML(meta?.label || '—')}</strong>
          <span class="mono">Sensación ${formatTemp(cur.feelsLikeC, unit)}</span>
        </div>
      </div>

      <div class="univ-wx-metrics mono">
        <div><span>Humedad</span><strong>${cur.humidity != null ? `${Math.round(cur.humidity)}%` : '—'}</strong></div>
        <div><span>Viento</span><strong>${cur.windKmH != null ? `${Math.round(cur.windKmH)} km/h` : '—'}</strong></div>
        <div><span>Presión</span><strong>${cur.pressureHpa != null ? `${Math.round(cur.pressureHpa)} hPa` : '—'}</strong></div>
        <div><span>Nubes</span><strong>${cur.cloudCover != null ? `${Math.round(cur.cloudCover)}%` : '—'}</strong></div>
      </div>

      ${todayInfo ? `
        <div class="univ-wx-sun-strip mono">
          <span>${icon('sun')} ${escapeHTML(todayInfo.sunrise || '—')}</span>
          <span>UV máx. <strong>${todayInfo.uvMax != null ? Number(todayInfo.uvMax).toFixed(1) : '—'}</strong></span>
          <span>${icon('moon')} ${escapeHTML(todayInfo.sunset || '—')}</span>
        </div>
      ` : ''}

      <div class="univ-wx-section">
        <div class="univ-wx-sec-title mono">PRÓXIMAS HORAS</div>
        <div class="univ-wx-hourly-strip">
          ${(data.hourly || []).slice(0, 12).map((h, idx) => {
            const hm = getWeatherMeta(h.weatherCode, h.isDay);
            return `
              <div class="univ-wx-hour-item ${idx === 0 ? 'is-now' : ''}">
                <span class="mono">${idx === 0 ? 'AHORA' : escapeHTML(h.hourLabel)}</span>
                <span class="univ-wx-mini-ico ${hm.tone === 'sun' ? 'is-sun' : hm.tone === 'rain' ? 'is-rain' : ''}">${icon(hm.icon)}</span>
                <strong class="mono">${formatTemp(h.tempC, unit)}</strong>
                ${h.precipProb > 0 ? `<small class="mono">${h.precipProb}%</small>` : `<small class="mono">&nbsp;</small>`}
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <div class="univ-wx-section">
        <div class="univ-wx-sec-title mono">PRONÓSTICO 7 DÍAS</div>
        <div class="univ-wx-daily-list">
          ${daily.map((d, idx) => {
            const dm = getWeatherMeta(d.weatherCode, 1);
            const dtObj = new Date(`${d.date}T12:00:00Z`);
            const dayName = idx === 0 ? 'Hoy' : WEEKDAYS_SHORT[dtObj.getUTCDay()];
            const leftPct = Math.max(0, ((d.minC - gMin) / span) * 100);
            const widthPct = Math.max(8, ((d.maxC - d.minC) / span) * 100);
            return `
              <div class="univ-wx-day-row">
                <span class="univ-wx-day-name mono">${dayName}</span>
                <span class="univ-wx-mini-ico ${dm.tone === 'sun' ? 'is-sun' : dm.tone === 'rain' ? 'is-rain' : ''}">${icon(dm.icon)}</span>
                <span class="univ-wx-day-rain mono">${d.precipProb > 0 ? `${d.precipProb}%` : ''}</span>
                <span class="univ-wx-day-min mono">${formatTemp(d.minC, unit, false)}</span>
                <div class="univ-wx-range-track"><span class="univ-wx-range-fill" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;"></span></div>
                <span class="univ-wx-day-max mono">${formatTemp(d.maxC, unit, false)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

function renderAsteroidsCardInnerHTML() {
  const sel = getSelectedNeo();
  const filtered = getFilteredNeos();
  const phaCount = state.neos.filter(n => n.isHazardous).length;
  const closest = state.neos.reduce((b, n) => (!b || n.missDistanceLD < b.missDistanceLD ? n : b), null);

  return `
    <div class="univ-wx-head">
      <div class="univ-wx-title-wrap">
        <div class="univ-wx-location-line">
          ${icon('orbit')}
          <strong class="univ-wx-city">Asteroides & NEOs</strong>
        </div>
        <div class="univ-wx-sub mono">
          ${state.neoLoading ? 'Sincronizando NASA NeoWs...' : `${state.neos.length} detectados · ${phaCount} PHA${closest ? ` · Mín. ${fmtNum(closest.missDistanceLD, 1)} LD` : ''}`}
        </div>
      </div>
      <div class="univ-wx-head-btns">
        <button type="button" class="univ-wx-unit-btn mono" id="btn-neo-key" title="API Key NASA">${hasCustomNasaApiKey() ? 'PRO' : 'KEY'}</button>
        <button type="button" class="univ-wx-close-btn" id="btn-neo-close" aria-label="Ocultar panel">${icon('close')}</button>
      </div>
    </div>

    ${state.feedMeta?.rateLimitNotice ? `
      <div class="univ-neo-mini-notice mono">${escapeHTML(state.feedMeta.rateLimitNotice)}</div>
    ` : ''}

    <!-- Ventana de fecha y selector Sistema Solar / Radar -->
    <div class="univ-neo-controls-row">
      <input type="date" id="univ-neo-date" class="form-input univ-neo-date mono" value="${escapeHTML(state.watchDate)}" aria-label="Fecha NEO" />
      <button type="button" class="univ-neo-pill mono ${state.spaceViewMode === 'orrery3d' ? 'active' : ''}" data-space-mode="orrery3d">3D</button>
      <button type="button" class="univ-neo-pill mono ${state.spaceViewMode === 'radar2d' ? 'active' : ''}" data-space-mode="radar2d">Radar</button>
      <button type="button" class="univ-neo-pill mono" id="btn-neo-sync" title="Refrescar NASA">${icon('refresh')}</button>
    </div>

    ${state.spaceViewMode === 'orrery3d' ? `
      <div class="univ-neo-controls-row">
        <button type="button" class="univ-neo-pill mono ${state.focusTarget === 'sun' ? 'active' : ''}" data-space-focus="sun">SOL</button>
        <button type="button" class="univ-neo-pill mono ${state.focusTarget === 'earth' ? 'active' : ''}" data-space-focus="earth">TIERRA</button>
        <button type="button" class="univ-neo-pill mono ${state.focusTarget === 'selected' ? 'active' : ''}" data-space-focus="selected">OBJETO</button>
        <button type="button" class="univ-neo-pill mono ${state.showAllOrbits ? 'active' : ''}" id="btn-neo-orbits">Órbitas</button>
        <button type="button" class="univ-neo-pill mono ${state.onlyHazardousVis ? 'active' : ''}" id="btn-neo-pha">PHA</button>
      </div>
    ` : ''}

    ${sel ? `
      <div class="univ-neo-selected-box">
        <div class="univ-neo-sel-top">
          <span class="badge ${sel.isHazardous ? 'badge-danger' : 'badge-success'} mono">${sel.isHazardous ? 'PHA' : 'NOMINAL'}</span>
          <span class="badge badge-silver mono">${escapeHTML(sel.elements?.classCode || 'NEO')}</span>
          <a href="${escapeHTML(sel.jplUrl)}" target="_blank" rel="noopener noreferrer" class="univ-neo-ext mono" title="Ver en JPL">${icon('external')} JPL</a>
        </div>
        <strong class="univ-neo-sel-name">${escapeHTML(sel.name)}</strong>
        <div class="univ-wx-metrics mono" style="margin-top:6px;">
          <div><span>Dist. Mín</span><strong>${fmtNum(sel.missDistanceLD, 2)} LD</strong></div>
          <div><span>Velocidad</span><strong>${fmtNum(sel.velocityKmS, 1)} km/s</strong></div>
          <div><span>Diámetro</span><strong>${formatDiameterRange(sel).replace(/\s*m$/, 'm')}</strong></div>
          <div><span>Paso</span><strong>${escapeHTML((sel.approachDate || '').slice(5) || '—')}</strong></div>
        </div>
      </div>
    ` : ''}

    <!-- Lista compacta de objetos detectados -->
    <div class="univ-neo-filter-row">
      <input type="search" id="univ-neo-search" class="form-input univ-neo-search" placeholder="Filtrar asteroide..." value="${escapeHTML(state.neoSearch)}" />
      <button type="button" class="univ-neo-pill mono ${state.neoFilter === 'all' ? 'active' : ''}" data-neo-filter="all">Todos</button>
      <button type="button" class="univ-neo-pill mono ${state.neoFilter === 'pha' ? 'active' : ''}" data-neo-filter="pha">PHA</button>
    </div>

    <div class="univ-neo-list">
      ${filtered.length === 0 ? `<div class="univ-wx-empty">Sin objetos en este filtro.</div>` : filtered.map(neo => `
        <button type="button" class="univ-neo-item ${sel && neo.id === sel.id ? 'is-selected' : ''}" data-neo-pick="${escapeHTML(neo.id)}">
          <span class="univ-status-pip ${neo.isHazardous ? 'is-pha' : 'is-nominal'}"></span>
          <span class="univ-neo-item-main">
            <strong>${escapeHTML(neo.shortName)}</strong>
            <small class="mono">${fmtNum(neo.missDistanceLD, 2)} LD · ${fmtNum(neo.velocityKmS, 1)} km/s</small>
          </span>
          <span class="mono univ-neo-item-tag">${neo.isHazardous ? 'PHA' : escapeHTML(neo.elements?.classCode || 'NEO')}</span>
        </button>
      `).join('')}
    </div>

    <!-- Controles de velocidad orbital -->
    <div class="univ-neo-controls-row" style="padding-top:4px;border-top:1px solid var(--border-subtle);">
      <button type="button" class="univ-neo-pill mono" id="btn-neo-play">${state.isPlaying ? icon('pause') : icon('play')}</button>
      <button type="button" class="univ-neo-pill mono ${state.simSpeedDaysPerSec === 0 ? 'active' : ''}" data-neo-speed="0">REAL</button>
      <button type="button" class="univ-neo-pill mono ${state.simSpeedDaysPerSec === 5 ? 'active' : ''}" data-neo-speed="5">5d/s</button>
      <button type="button" class="univ-neo-pill mono ${state.simSpeedDaysPerSec === 25 ? 'active' : ''}" data-neo-speed="25">25d/s</button>
      <button type="button" class="univ-neo-pill mono" id="btn-neo-now">HOY</button>
    </div>
  `;
}

/* ==========================================
   Paneles y Vistas Detalladas: Sismos (USGS)
   ========================================== */
function getSelectedQuake() {
  if (!state.quakes.length) return null;
  return state.quakes.find(q => q.id === state.selectedQuakeId) || state.quakes[0];
}

function getFilteredQuakes() {
  const q = state.quakeSearch.trim().toLowerCase();
  if (!q) return state.quakes;
  return state.quakes.filter(item => item.place.toLowerCase().includes(q) || `m${item.mag.toFixed(1)}`.includes(q));
}

function renderQuakesCardInnerHTML() {
  const sel = getSelectedQuake();
  const filtered = getFilteredQuakes();
  const strongCount = state.quakes.filter(q => q.mag >= 4.5).length;

  return `
    <div class="univ-wx-head">
      <div class="univ-wx-title-wrap">
        <div class="univ-wx-location-line">
          ${icon('activity')}
          <strong class="univ-wx-city">Sismos Globales</strong>
        </div>
        <div class="univ-wx-sub mono">
          ${state.quakeLoading ? 'Consultando USGS...' : `${state.quakes.length} eventos · ${strongCount} M4.5+`}
        </div>
      </div>
      <div class="univ-wx-head-btns">
        <button type="button" class="univ-wx-unit-btn" id="btn-quake-refresh" title="Actualizar USGS">${icon('refresh')}</button>
        <button type="button" class="univ-wx-close-btn" id="btn-quake-close" aria-label="Ocultar panel">${icon('close')}</button>
      </div>
    </div>

    <div class="univ-neo-controls-row">
      ${QUAKE_FEEDS.map(f => `
        <button type="button" class="univ-neo-pill mono ${state.quakeFeedId === f.id ? 'active' : ''}" data-quake-feed="${f.id}">${escapeHTML(f.label)}</button>
      `).join('')}
    </div>

    ${state.quakeError ? `<div class="univ-neo-mini-notice mono">${escapeHTML(state.quakeError)}</div>` : ''}

    ${sel ? (() => {
      const sev = getQuakeSeverity(sel.mag);
      const sevClass = sev.level === 'high' ? 'badge-danger' : (sev.level === 'mid' ? 'badge-warning' : 'badge-silver');
      return `
        <div class="univ-neo-selected-box">
          <div class="univ-neo-sel-top">
            <span class="badge ${sevClass} mono">M ${sel.mag.toFixed(1)} · ${sev.label.toUpperCase()}</span>
            ${sel.tsunami ? `<span class="badge badge-danger mono">TSUNAMI</span>` : ''}
            <a href="${escapeHTML(sel.url)}" target="_blank" rel="noopener noreferrer" class="univ-neo-ext mono">${icon('external')} USGS</a>
          </div>
          <strong class="univ-neo-sel-name">${escapeHTML(sel.place)}</strong>
          <div class="univ-wx-metrics mono" style="margin-top:6px;">
            <div><span>Prof.</span><strong>${sel.depthKm.toFixed(1)} km</strong></div>
            <div><span>Hace</span><strong>${escapeHTML(formatRelativeTimeEs(sel.timeMs))}</strong></div>
            <div><span>Lat</span><strong>${sel.lat.toFixed(2)}°</strong></div>
            <div><span>Lon</span><strong>${sel.lon.toFixed(2)}°</strong></div>
          </div>
        </div>
      `;
    })() : ''}

    <div class="univ-neo-filter-row">
      <input type="search" id="univ-quake-search" class="form-input univ-neo-search" placeholder="Buscar región o país..." value="${escapeHTML(state.quakeSearch)}" />
    </div>

    <div class="univ-neo-list">
      ${filtered.length === 0 ? `<div class="univ-wx-empty">Sin sismos registrados en este filtro.</div>` : filtered.slice(0, 60).map(q => {
        const sev = getQuakeSeverity(q.mag);
        return `
          <button type="button" class="univ-neo-item ${sel && q.id === sel.id ? 'is-selected' : ''}" data-quake-pick="${escapeHTML(q.id)}">
            <span class="univ-quake-badge is-${sev.level} mono">${q.mag.toFixed(1)}</span>
            <span class="univ-neo-item-main">
              <strong>${escapeHTML(q.place)}</strong>
              <small class="mono">${q.depthKm.toFixed(1)} km prof. · ${escapeHTML(formatRelativeTimeEs(q.timeMs))}</small>
            </span>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

function renderQuakesBelowHTML() {
  if (state.activeLayer !== 'planet' || !state.showQuakesOnPlanet) return '';
  const total = state.quakes.length;
  const maxQuake = state.quakes[0] || null;
  const avgDepth = total ? state.quakes.reduce((s, q) => s + q.depthKm, 0) / total : 0;
  const tsunamiCount = state.quakes.filter(q => q.tsunami).length;
  const filtered = getFilteredQuakes();

  return `
    <div class="univ-below-asteroids">
      <div class="grid-kpi">
        <div class="kpi-card univ-kpi-card is-cyber-highlight">
          <div class="kpi-top"><span>Sismos Registrados</span>${icon('activity')}</div>
          <div class="kpi-value mono">${total}</div>
          <div class="kpi-meta mono">${escapeHTML(QUAKE_FEEDS.find(f => f.id === state.quakeFeedId)?.label || 'USGS')}</div>
        </div>
        <div class="kpi-card univ-kpi-card ${maxQuake && maxQuake.mag >= 6 ? 'is-pha-alert' : ''}">
          <div class="kpi-top"><span>Mayor Magnitud</span>${icon('alert')}</div>
          <div class="kpi-value mono">${maxQuake ? `M ${maxQuake.mag.toFixed(1)}` : '—'}</div>
          <div class="kpi-meta">${maxQuake ? escapeHTML(maxQuake.place) : 'Sin datos'}</div>
        </div>
        <div class="kpi-card univ-kpi-card">
          <div class="kpi-top"><span>Profundidad Media</span>${icon('radar')}</div>
          <div class="kpi-value mono">${total ? `${avgDepth.toFixed(1)} km` : '—'}</div>
          <div class="kpi-meta">Corteza / manto superior</div>
        </div>
        <div class="kpi-card univ-kpi-card ${tsunamiCount > 0 ? 'is-pha-alert' : ''}">
          <div class="kpi-top"><span>Alertas de Tsunami</span>${icon('globe')}</div>
          <div class="kpi-value mono">${tsunamiCount}</div>
          <div class="kpi-meta">${tsunamiCount > 0 ? 'Eventos con bandera tsunami' : 'Sin alertas activas'}</div>
        </div>
      </div>

      <section class="card cyber-frame-wrap univ-table-card">
        ${hudFrameOrnaments()}
        <div class="univ-table-header">
          <div>
            <h2 class="card-title">${icon('activity')} Registro Sísmico Global (${filtered.length})</h2>
            <p class="text-secondary" style="font-size:0.78rem;margin-top:2px;">Datos en tiempo real de USGS Earthquake Hazards Program. Toca una fila para volar al epicentro.</p>
          </div>
        </div>
        <div class="univ-table-scroll">
          <table class="univ-table">
            <thead>
              <tr>
                <th>Magnitud</th>
                <th>Lugar / Región</th>
                <th>Profundidad</th>
                <th>Coordenadas</th>
                <th>Momento</th>
                <th>Enlace</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.slice(0, 80).map(q => {
                const sev = getQuakeSeverity(q.mag);
                return `
                  <tr class="univ-neo-row ${state.selectedQuakeId === q.id ? 'is-selected' : ''}" data-quake-row-id="${escapeHTML(q.id)}">
                    <td class="mono"><span class="badge ${sev.level === 'high' ? 'badge-danger' : (sev.level === 'mid' ? 'badge-warning' : 'badge-silver')}">M ${q.mag.toFixed(1)}</span></td>
                    <td><strong>${escapeHTML(q.place)}</strong>${q.tsunami ? ' <span class="badge badge-danger mono">TSUNAMI</span>' : ''}</td>
                    <td class="mono">${q.depthKm.toFixed(1)} km</td>
                    <td class="mono">${q.lat.toFixed(2)}°, ${q.lon.toFixed(2)}°</td>
                    <td class="mono">${escapeHTML(formatRelativeTimeEs(q.timeMs))}</td>
                    <td class="mono"><a href="${escapeHTML(q.url)}" target="_blank" rel="noopener noreferrer" class="univ-neo-ext">${icon('external')} USGS</a></td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;
}

function bindQuakesCardEvents(root) {
  root.querySelector('#btn-quake-close')?.addEventListener('click', () => {
    state.planetCardTab = 'weather';
    syncLayerUI(root);
  });
  root.querySelector('#btn-quake-refresh')?.addEventListener('click', () => ensureQuakesLoaded(root, true));
  root.querySelectorAll('[data-quake-feed]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.quakeFeedId = btn.dataset.quakeFeed;
      ensureQuakesLoaded(root, true);
    });
  });
  root.querySelector('#univ-quake-search')?.addEventListener('input', (e) => {
    state.quakeSearch = e.target.value || '';
    updateQuakesCard(root);
  });
  root.querySelectorAll('[data-quake-pick]').forEach(btn => {
    btn.addEventListener('click', () => selectQuakeById(root, btn.dataset.quakePick));
  });
}

function bindQuakesBelowEvents(root) {
  root.querySelectorAll('[data-quake-row-id]').forEach(row => {
    row.addEventListener('click', () => {
      selectQuakeById(root, row.dataset.quakeRowId);
      root.querySelector('#univ-platform')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}

function updateQuakesCard(root) {
  const card = root.querySelector('#univ-quakes-card');
  if (card) {
    card.innerHTML = renderQuakesCardInnerHTML();
    bindQuakesCardEvents(root);
  }
  updateBelowStage(root);
  syncLayerUI(root);
}

async function ensureQuakesLoaded(root, force = false) {
  if (!force && state.quakeLoadedOnce && state.quakes.length > 0) return;
  state.quakeLoading = true;
  updateQuakesCard(root);

  const res = await fetchEarthquakes(state.quakeFeedId, force);
  state.quakeLoading = false;
  state.quakeLoadedOnce = true;
  state.quakes = res.quakes || [];
  state.quakeError = res.error || null;
  if (!state.selectedQuakeId || !state.quakes.some(q => q.id === state.selectedQuakeId)) {
    state.selectedQuakeId = state.quakes[0]?.id || null;
  }
  updateQuakesCard(root);
}

function selectQuakeById(root, quakeId) {
  const target = state.quakes.find(q => q.id === quakeId);
  if (!target) return;
  state.selectedQuakeId = target.id;
  state.planetCardTab = 'quakes';
  state.planetPanelOpen = true;
  state.quakePanelOpen = true;
  flyGlobeTo(target.lat, target.lon, Math.max(state.globeZoom, 2.0));
  updateQuakesCard(root);
}

/* ==========================================
   Paneles y Vistas Detalladas: SpaceX (Launch Library 2)
   ========================================== */
function getSelectedLaunch() {
  if (!state.spacexLaunches.length) return null;
  return state.spacexLaunches.find(l => l.id === state.selectedLaunchId) || state.spacexLaunches[0];
}

function renderSpaceXCardInnerHTML() {
  const sel = getSelectedLaunch();
  return `
    <div class="univ-wx-head">
      <div class="univ-wx-title-wrap">
        <div class="univ-wx-location-line">
          ${icon('rocket')}
          <strong class="univ-wx-city">SpaceX</strong>
        </div>
        <div class="univ-wx-sub mono">
          ${state.spacexLoading ? 'Consultando lanzamientos...' : `${state.spacexLaunches.length} misiones · Launch Library 2`}
        </div>
      </div>
      <div class="univ-wx-head-btns">
        <button type="button" class="univ-wx-unit-btn" id="btn-sx-refresh" title="Actualizar SpaceX">${icon('refresh')}</button>
        <button type="button" class="univ-wx-close-btn" id="btn-sx-close" aria-label="Ocultar panel">${icon('close')}</button>
      </div>
    </div>

    <!-- Chips rápidos de plataformas de lanzamiento -->
    <div class="univ-neo-controls-row">
      ${SPACEX_PADS.map(pad => `
        <button type="button" class="univ-neo-pill mono ${sel && sel.padCode === pad.code ? 'active' : ''}" data-sx-pad="${pad.code}">${escapeHTML(pad.code)}</button>
      `).join('')}
    </div>

    ${state.spacexNotice ? `<div class="univ-neo-mini-notice mono">${escapeHTML(state.spacexNotice)}</div>` : ''}

    ${sel ? `
      <div class="univ-neo-selected-box">
        <div class="univ-neo-sel-top">
          <span class="badge badge-silver mono">${escapeHTML(sel.statusAbbrev)}</span>
          <span class="badge badge-silver mono">${escapeHTML(sel.orbit)}</span>
          <a href="${escapeHTML(sel.infoUrl)}" target="_blank" rel="noopener noreferrer" class="univ-neo-ext mono">${icon('external')} Info</a>
        </div>
        <strong class="univ-neo-sel-name">${escapeHTML(sel.missionName)}</strong>
        <div class="univ-sx-countdown mono" id="univ-sx-countdown">${escapeHTML(formatLaunchCountdown(sel.net))}</div>
        <p class="univ-sx-desc">${escapeHTML(sel.missionDesc.slice(0, 150))}${sel.missionDesc.length > 150 ? '…' : ''}</p>
        <div class="univ-wx-metrics mono" style="margin-top:6px;grid-template-columns:repeat(2,minmax(0,1fr));">
          <div><span>Cohete</span><strong>${escapeHTML(sel.rocket)}</strong></div>
          <div><span>Plataforma</span><strong>${escapeHTML(sel.padCode)}</strong></div>
        </div>
      </div>
    ` : ''}

    <div class="univ-neo-list">
      ${state.spacexLaunches.map(l => `
        <button type="button" class="univ-neo-item ${sel && l.id === sel.id ? 'is-selected' : ''}" data-sx-pick="${escapeHTML(l.id)}">
          <span class="univ-status-pip is-spacex"></span>
          <span class="univ-neo-item-main">
            <strong>${escapeHTML(l.missionName)}</strong>
            <small class="mono">${escapeHTML(l.rocket)} · ${escapeHTML(l.padCode)} · ${escapeHTML((l.net || '').slice(0, 10) || 'TBD')}</small>
          </span>
          <span class="mono univ-neo-item-tag">${escapeHTML(l.orbit)}</span>
        </button>
      `).join('')}
    </div>
  `;
}

function renderSpaceXBelowHTML() {
  if (state.activeLayer !== 'spacex') return '';
  const next = state.spacexLaunches[0] || null;
  const uniqueVehicles = new Set(state.spacexLaunches.map(l => l.rocket)).size;

  return `
    <div class="univ-below-asteroids">
      <div class="grid-kpi">
        <div class="kpi-card univ-kpi-card is-cyber-highlight">
          <div class="kpi-top"><span>Próximo Despegue</span>${icon('rocket')}</div>
          <div class="kpi-value mono">${next ? escapeHTML(formatLaunchCountdown(next.net)) : '—'}</div>
          <div class="kpi-meta">${next ? escapeHTML(next.missionName) : 'Sin lanzamientos'}</div>
        </div>
        <div class="kpi-card univ-kpi-card">
          <div class="kpi-top"><span>Misiones en Lista</span>${icon('flag')}</div>
          <div class="kpi-value mono">${state.spacexLaunches.length}</div>
          <div class="kpi-meta">Manifiesto Launch Library 2</div>
        </div>
        <div class="kpi-card univ-kpi-card">
          <div class="kpi-top"><span>Plataformas Activas</span>${icon('mapPin')}</div>
          <div class="kpi-value mono">${SPACEX_PADS.length}</div>
          <div class="kpi-meta">LC-39A · SLC-40 · SLC-4E · Starbase</div>
        </div>
        <div class="kpi-card univ-kpi-card">
          <div class="kpi-top"><span>Vehículos Distintos</span>${icon('zap')}</div>
          <div class="kpi-value mono">${uniqueVehicles || 1}</div>
          <div class="kpi-meta">Falcon 9 · Heavy · Starship</div>
        </div>
      </div>

      <section class="card cyber-frame-wrap univ-table-card">
        ${hudFrameOrnaments()}
        <div class="univ-table-header">
          <div>
            <h2 class="card-title">${icon('rocket')} Próximos Lanzamientos SpaceX (${state.spacexLaunches.length})</h2>
            <p class="text-secondary" style="font-size:0.78rem;margin-top:2px;">Haz clic en cualquier misión para volar a su plataforma y ver su trayectoria proyectada en el globo.</p>
          </div>
        </div>
        <div class="univ-table-scroll">
          <table class="univ-table">
            <thead>
              <tr>
                <th>Misión</th>
                <th>Cohete</th>
                <th>Plataforma</th>
                <th>Órbita</th>
                <th>Estado</th>
                <th>Fecha (UTC)</th>
              </tr>
            </thead>
            <tbody>
              ${state.spacexLaunches.map(l => `
                <tr class="univ-neo-row ${state.selectedLaunchId === l.id ? 'is-selected' : ''}" data-sx-row-id="${escapeHTML(l.id)}">
                  <td><strong>${escapeHTML(l.missionName)}</strong><div class="univ-row-sub">${escapeHTML(l.padLocation)}</div></td>
                  <td class="mono">${escapeHTML(l.rocket)}</td>
                  <td class="mono">${escapeHTML(l.padCode)}</td>
                  <td class="mono">${escapeHTML(l.orbit)}</td>
                  <td class="mono"><span class="badge badge-silver">${escapeHTML(l.statusAbbrev)}</span></td>
                  <td class="mono">${escapeHTML((l.net || '').replace('T', ' ').slice(0, 16) || 'TBD')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;
}

function bindSpaceXCardEvents(root) {
  root.querySelector('#btn-sx-close')?.addEventListener('click', () => {
    state.spacexPanelOpen = false;
    syncLayerUI(root);
  });
  root.querySelector('#btn-sx-refresh')?.addEventListener('click', () => ensureSpaceXLoaded(root, true));
  root.querySelectorAll('[data-sx-pad]').forEach(btn => {
    btn.addEventListener('click', () => {
      const pad = SPACEX_PADS.find(p => p.code === btn.dataset.sxPad);
      if (pad) {
        flyGlobeTo(pad.lat, pad.lon, 2.35);
        const matchLaunch = state.spacexLaunches.find(l => l.padCode === pad.code);
        if (matchLaunch) state.selectedLaunchId = matchLaunch.id;
        updateSpaceXCard(root);
      }
    });
  });
  root.querySelectorAll('[data-sx-pick]').forEach(btn => {
    btn.addEventListener('click', () => selectLaunchById(root, btn.dataset.sxPick));
  });
}

function bindSpaceXBelowEvents(root) {
  root.querySelectorAll('[data-sx-row-id]').forEach(row => {
    row.addEventListener('click', () => {
      selectLaunchById(root, row.dataset.sxRowId);
      root.querySelector('#univ-platform')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}

function updateSpaceXCard(root) {
  const card = root.querySelector('#univ-spacex-card');
  if (card) {
    card.innerHTML = renderSpaceXCardInnerHTML();
    bindSpaceXCardEvents(root);
  }
  updateBelowStage(root);
  syncLayerUI(root);
}

async function ensureSpaceXLoaded(root, force = false) {
  if (!force && state.spacexLoadedOnce && state.spacexLaunches.length > 0) return;
  state.spacexLoading = true;
  updateSpaceXCard(root);

  const res = await fetchSpaceXLaunches(force);
  state.spacexLoading = false;
  state.spacexLoadedOnce = true;
  state.spacexLaunches = res.launches || [];
  state.spacexNotice = res.notice || null;
  if (!state.selectedLaunchId || !state.spacexLaunches.some(l => l.id === state.selectedLaunchId)) {
    state.selectedLaunchId = state.spacexLaunches[0]?.id || null;
  }
  const sel = getSelectedLaunch();
  if (sel && state.activeLayer === 'spacex') {
    flyGlobeTo(sel.lat, sel.lon, Math.max(state.globeZoom, 1.85));
  }
  updateSpaceXCard(root);
}

function selectLaunchById(root, launchId) {
  const target = state.spacexLaunches.find(l => l.id === launchId);
  if (!target) return;
  state.selectedLaunchId = target.id;
  state.spacexPanelOpen = true;
  flyGlobeTo(target.lat, target.lon, Math.max(state.globeZoom, 2.25));
  updateSpaceXCard(root);
}

/* ==========================================
   Actualización de DOM sin Interrumpir la Animación
   ========================================== */
function syncLayerUI(root) {
  const isPlanet = state.activeLayer === 'planet';
  const isSpaceX = state.activeLayer === 'spacex';
  const isAsteroids = state.activeLayer === 'asteroids';
  const showWxCard = isPlanet && state.planetPanelOpen && state.planetCardTab === 'weather';
  const showQuakeCard = isPlanet && state.planetPanelOpen && state.planetCardTab === 'quakes';

  root.querySelectorAll('[data-layer]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.layer === state.activeLayer);
  });

  const searchWrap = root.querySelector('.univ-globe-top-left');
  if (searchWrap) searchWrap.classList.toggle('is-hidden', !isPlanet);

  root.querySelector('#univ-wx-card')?.classList.toggle('is-hidden', !showWxCard);
  root.querySelector('#univ-quakes-card')?.classList.toggle('is-hidden', !showQuakeCard);
  root.querySelector('#univ-spacex-card')?.classList.toggle('is-hidden', !isSpaceX || !state.spacexPanelOpen);
  root.querySelector('#univ-neo-card')?.classList.toggle('is-hidden', !isAsteroids || !state.neoPanelOpen);

  root.querySelector('#btn-stage-quakes')?.classList.toggle('is-quake-active', state.showQuakesOnPlanet);

  const reopenBtn = root.querySelector('#btn-panel-reopen');
  if (reopenBtn) {
    const needsReopen = (isPlanet && !state.planetPanelOpen)
      || (isSpaceX && !state.spacexPanelOpen)
      || (isAsteroids && !state.neoPanelOpen);
    reopenBtn.classList.toggle('is-visible', needsReopen);
    reopenBtn.innerHTML = isPlanet
      ? `${icon('cloudSun')} Clima & Sismos`
      : isSpaceX
        ? `${icon('rocket')} SpaceX`
        : `${icon('orbit')} Asteroides`;
  }

  root.querySelectorAll('[data-ctrl-scope="planet"]').forEach(el => {
    el.classList.toggle('is-hidden', isAsteroids);
  });
}

function updatePlanetCard(root) {
  const card = root.querySelector('#univ-wx-card');
  if (!card) return;
  card.innerHTML = renderPlanetCardInnerHTML();
  bindPlanetCardEvents(root);
  syncLayerUI(root);
}

function renderNeoTableRowsHTML(filteredList, selectedId) {
  if (!filteredList.length) {
    return `
      <tr>
        <td colspan="7" style="text-align:center;padding:24px;" class="text-secondary">
          Ningún objeto coincide con los filtros activos.
        </td>
      </tr>
    `;
  }
  return filteredList.map(neo => {
    const isSel = neo.id === selectedId;
    return `
      <tr class="univ-neo-row ${isSel ? 'is-selected' : ''}" data-neo-row-id="${escapeHTML(neo.id)}">
        <td>
          <div class="univ-row-name">
            <span class="univ-status-pip ${neo.isHazardous ? 'is-pha' : 'is-nominal'}"></span>
            <div>
              <strong>${escapeHTML(neo.name)}</strong>
              <span class="univ-row-sub mono">SPK ${escapeHTML(neo.id)}</span>
            </div>
          </div>
        </td>
        <td class="mono"><span class="badge ${neo.isHazardous ? 'badge-danger' : 'badge-silver'}">${neo.isHazardous ? 'PHA' : 'NOMINAL'}</span></td>
        <td class="mono">${escapeHTML(neo.elements?.classCode || 'NEO')}</td>
        <td class="mono"><strong>${fmtNum(neo.missDistanceLD, 2)} LD</strong><div class="univ-row-sub">${fmtInt(neo.missDistanceKm)} km</div></td>
        <td class="mono">${formatDiameterRange(neo)}</td>
        <td class="mono">${fmtNum(neo.velocityKmS, 2)} km/s</td>
        <td class="mono">${escapeHTML(neo.approachDate || '—')}</td>
      </tr>
    `;
  }).join('');
}

function renderAsteroidsBelowHTML() {
  if (state.activeLayer !== 'asteroids') return '';

  const total = state.neos.length;
  const phaCount = state.neos.filter(n => n.isHazardous).length;
  const closest = state.neos.reduce((b, n) => (!b || n.missDistanceLD < b.missDistanceLD ? n : b), null);
  const fastest = state.neos.reduce((b, n) => (!b || n.velocityKmS > b.velocityKmS ? n : b), null);
  const largest = state.neos.reduce((b, n) => (!b || n.diameterMaxM > b.diameterMaxM ? n : b), null);
  const sel = getSelectedNeo();
  const filtered = getFilteredNeos();

  const el = sel?.elements || {};
  const sizeRef = sel ? getSizeReferenceLabel(sel.diameterAvgM) : null;
  const pos = sel ? computeHeliocentricPosition(el, state.simJD) : null;
  const earthPos = computeHeliocentricPosition(getPlanetElementsAtJD(INNER_PLANETS[2], state.simJD), state.simJD);
  const liveDeltaAU = pos ? Math.hypot(pos.x - earthPos.x, pos.y - earthPos.y, pos.z - earthPos.z) : 0;

  return `
    <div class="univ-below-asteroids">
      ${state.feedMeta?.rateLimitNotice ? `
        <div class="univ-notice-banner">
          ${icon('alert')}
          <span>${escapeHTML(state.feedMeta.rateLimitNotice)}</span>
          <button type="button" class="btn btn-secondary univ-notice-btn" id="btn-below-neo-key">${icon('key')} Configurar API Key</button>
        </div>
      ` : ''}

      <div class="grid-kpi">
        <div class="kpi-card univ-kpi-card is-cyber-highlight">
          <div class="kpi-top"><span>Objetos Cercanos (NEOs)</span>${icon('orbit')}</div>
          <div class="kpi-value mono">${total}</div>
          <div class="kpi-meta mono">${state.feedMeta ? (state.feedMeta.startDate === state.feedMeta.endDate ? `Ventana ${escapeHTML(state.feedMeta.startDate)}` : `${escapeHTML(state.feedMeta.startDate)} → ${escapeHTML(state.feedMeta.endDate)}`) : 'Consultando NASA NeoWs...'}</div>
        </div>
        <div class="kpi-card univ-kpi-card ${phaCount > 0 ? 'is-pha-alert' : ''}">
          <div class="kpi-top"><span>Alerta Riesgo (PHA)</span>${icon('alert')}</div>
          <div class="kpi-value mono">${phaCount}</div>
          <div class="kpi-meta">${phaCount > 0 ? `${phaCount} potencialmente peligroso${phaCount === 1 ? '' : 's'}` : '0 amenazas clasificadas PHA'}</div>
        </div>
        <div class="kpi-card univ-kpi-card">
          <div class="kpi-top"><span>Máxima Proximidad</span>${icon('radar')}</div>
          <div class="kpi-value mono">${closest ? `${fmtNum(closest.missDistanceLD, 2)} LD` : '—'}</div>
          <div class="kpi-meta mono">${closest ? `${escapeHTML(closest.shortName)} · ${fmtInt(closest.missDistanceKm)} km` : 'Sin datos'}</div>
        </div>
        <div class="kpi-card univ-kpi-card">
          <div class="kpi-top"><span>Pico Cinético & Escala</span>${icon('zap')}</div>
          <div class="kpi-value mono">${fastest ? `${fmtNum(fastest.velocityKmS, 2)} km/s` : '—'}</div>
          <div class="kpi-meta mono">${largest ? `Máx. Ø ${fmtInt(largest.diameterMaxM)} m (${escapeHTML(largest.shortName)})` : 'Sin telemetría'}</div>
        </div>
      </div>

      ${sel ? `
        <section class="card cyber-frame-wrap univ-dossier-card">
          ${hudFrameOrnaments()}
          <div class="univ-dossier-grid">
            <div class="univ-dossier-left">
              <div class="univ-inspector-badges">
                <span class="badge ${sel.isHazardous ? 'badge-danger' : 'badge-success'} mono">${sel.isHazardous ? 'PHA // RIESGO POTENCIAL' : 'NOMINAL // ÓRBITA SEGURA'}</span>
                <span class="badge badge-silver mono">CLASE ${escapeHTML(el.classCode || 'NEO')}</span>
                <span class="badge badge-silver mono">SPK ${escapeHTML(sel.id)}</span>
              </div>
              <h3 class="univ-inspector-title">${escapeHTML(sel.name)}</h3>
              <p class="univ-inspector-class-desc">${escapeHTML(el.className || 'NEO')} — ${escapeHTML(el.classDesc || '')}</p>

              <div class="univ-live-box" style="margin-top:10px;">
                <div class="univ-live-box-top">
                  <span class="mono">TELEMETRÍA ESPACIAL EN VIVO</span>
                  <span class="univ-orb-source mono">${el.source === 'jpl' ? 'EFEMÉRIDES JPL' : 'KEPLER EST.'}</span>
                </div>
                <div class="univ-live-xyz mono" id="univ-live-xyz">
                  X ${pos.x >= 0 ? '+' : ''}${pos.x.toFixed(4)} · Y ${pos.y >= 0 ? '+' : ''}${pos.y.toFixed(4)} · Z ${pos.z >= 0 ? '+' : ''}${pos.z.toFixed(4)} AU
                </div>
                <div class="univ-live-subgrid mono">
                  <div><span>Dist. al Sol (r)</span><strong id="univ-live-r-sun">${pos.r.toFixed(4)} AU</strong></div>
                  <div><span>Dist. actual a Tierra (Δ)</span><strong id="univ-live-delta-earth">${liveDeltaAU.toFixed(4)} AU (${fmtNum((liveDeltaAU * AU_IN_KM) / 1e6, 2)} M km)</strong></div>
                </div>
              </div>

              <div class="univ-size-bar-wrap" style="margin-top:10px;">
                <div class="univ-size-bar-head"><span>Diámetro Estimado</span><strong class="mono">${formatDiameterRange(sel)}</strong></div>
                <div class="univ-size-track"><div class="univ-size-fill" style="width:${sizeRef.pct}%"></div></div>
                <div class="univ-size-caption">${escapeHTML(sizeRef.label)}</div>
              </div>
            </div>

            <div class="univ-dossier-right">
              <div class="univ-spec-section">
                <div class="univ-spec-heading mono">ENCUENTRO CERCANO REGISTRADO</div>
                <div class="univ-spec-grid">
                  <div class="univ-spec-cell"><span class="univ-spec-label">Distancia Mínima</span><strong class="univ-spec-val mono">${fmtNum(sel.missDistanceLD, 2)} LD</strong><small class="univ-spec-sub mono">${fmtInt(sel.missDistanceKm)} km</small></div>
                  <div class="univ-spec-cell"><span class="univ-spec-label">Velocidad Relativa</span><strong class="univ-spec-val mono">${fmtNum(sel.velocityKmS, 2)} km/s</strong><small class="univ-spec-sub mono">${fmtInt(sel.velocityKmH)} km/h</small></div>
                  <div class="univ-spec-cell"><span class="univ-spec-label">Fecha Aproximación</span><strong class="univ-spec-val mono">${escapeHTML(sel.approachDate || '—')}</strong><small class="univ-spec-sub mono">${escapeHTML(sel.approachDateFull || 'UTC')}</small></div>
                  <div class="univ-spec-cell"><span class="univ-spec-label">Magnitud Abs. (H)</span><strong class="univ-spec-val mono">${sel.magnitudeH != null ? fmtNum(sel.magnitudeH, 2) : '—'}</strong><small class="univ-spec-sub mono">${fmtNum(sel.missDistanceAU, 5)} AU</small></div>
                </div>
              </div>

              <div class="univ-spec-section" style="margin-top:10px;">
                <div class="univ-spec-heading mono">ELEMENTOS KEPLERIANOS (HELIO-ECLÍPTICA)</div>
                <div class="univ-kepler-grid mono">
                  <div><span>Semieje Mayor (a)</span><strong>${fmtNum(el.a, 4)} AU</strong></div>
                  <div><span>Excentricidad (e)</span><strong>${fmtNum(el.e, 4)}</strong></div>
                  <div><span>Inclinación (i)</span><strong>${fmtNum(el.i, 2)}°</strong></div>
                  <div><span>Nodo Ascendente (Ω)</span><strong>${fmtNum(el.node, 2)}°</strong></div>
                  <div><span>Arg. Perihelio (ω)</span><strong>${fmtNum(el.periArg, 2)}°</strong></div>
                  <div><span>Período Orbital</span><strong>${fmtInt(el.periodDays)} d (${fmtNum((el.periodDays || 0) / 365.25, 2)} a)</strong></div>
                  <div><span>Perihelio / Afelio</span><strong>${fmtNum(el.perihelionAU, 3)} / ${fmtNum(el.aphelionAU, 3)} AU</strong></div>
                  <div><span>MOID Terrestre</span><strong>${el.moidAU != null ? `${fmtNum(el.moidAU, 4)} AU` : '—'}</strong></div>
                </div>
              </div>

              <div class="univ-inspector-actions" style="margin-top:10px;">
                <button type="button" class="btn btn-secondary" id="btn-below-focus">${icon('target')} Enfocar en 3D</button>
                <button type="button" class="btn btn-secondary" id="btn-below-jump">${icon('clock')} Ir al Encuentro</button>
                <a href="${escapeHTML(sel.jplUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary">${icon('external')} JPL SBDB</a>
              </div>
            </div>
          </div>
        </section>
      ` : ''}

      <section class="card cyber-frame-wrap univ-table-card">
        ${hudFrameOrnaments()}
        <div class="univ-table-header">
          <div>
            <h2 class="card-title">${icon('radar')} Registro Completo de Objetos Cercanos (${filtered.length})</h2>
            <p class="text-secondary" style="font-size:0.78rem;margin-top:2px;">
              Selecciona cualquier asteroide para trazar su elipse kepleriana 3D arriba. (<span class="mono">1 LD = 384,400 km</span>)
            </p>
          </div>
          <div class="univ-table-filters">
            <input type="search" id="univ-below-search" class="form-input univ-search-input" placeholder="Buscar asteroide o ID SPK..." value="${escapeHTML(state.neoSearch)}" />
            <select id="univ-below-filter" class="form-input univ-select mono" aria-label="Filtrar objetos">
              <option value="all" ${state.neoFilter === 'all' ? 'selected' : ''}>Todos (${total})</option>
              <option value="pha" ${state.neoFilter === 'pha' ? 'selected' : ''}>Solo PHA (${phaCount})</option>
              <option value="close10" ${state.neoFilter === 'close10' ? 'selected' : ''}>Proximidad ≤ 10 LD</option>
              <option value="large100" ${state.neoFilter === 'large100' ? 'selected' : ''}>Diámetro ≥ 100 m</option>
            </select>
            <select id="univ-below-sort" class="form-input univ-select mono" aria-label="Ordenar por">
              <option value="distance" ${state.neoSort === 'distance' ? 'selected' : ''}>Orden: Más cercanos</option>
              <option value="size" ${state.neoSort === 'size' ? 'selected' : ''}>Orden: Mayor tamaño</option>
              <option value="velocity" ${state.neoSort === 'velocity' ? 'selected' : ''}>Orden: Más veloces</option>
              <option value="date" ${state.neoSort === 'date' ? 'selected' : ''}>Orden: Fecha de paso</option>
            </select>
          </div>
        </div>
        <div class="univ-table-scroll">
          <table class="univ-table">
            <thead>
              <tr>
                <th>Objeto / Designación</th>
                <th>Estado</th>
                <th>Clase</th>
                <th>Distancia Mín.</th>
                <th>Diámetro Est.</th>
                <th>Velocidad</th>
                <th>Aproximación</th>
              </tr>
            </thead>
            <tbody id="univ-below-tbody">
              ${renderNeoTableRowsHTML(filtered, sel?.id)}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `;
}

function bindBelowStageEvents(root) {
  root.querySelector('#btn-below-neo-key')?.addEventListener('click', () => openNasaKeyModal(root));
  root.querySelector('#btn-below-focus')?.addEventListener('click', () => {
    state.spaceViewMode = 'orrery3d';
    state.focusTarget = 'selected';
    state.zoomAU = Math.min(state.zoomAU, 0.95);
    root.querySelector('#univ-platform')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    updateAsteroidsCard(root);
  });
  root.querySelector('#btn-below-jump')?.addEventListener('click', () => {
    const sel = getSelectedNeo();
    if (!sel) return;
    state.simJD = dateToJulianDay(sel.approachEpochMs || Date.now());
    state.simSpeedDaysPerSec = 0;
    showToast(`Tiempo orbital situado en encuentro de ${sel.shortName}`);
    root.querySelector('#univ-platform')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  const refreshRows = () => {
    const tbody = root.querySelector('#univ-below-tbody');
    if (tbody) {
      tbody.innerHTML = renderNeoTableRowsHTML(getFilteredNeos(), getSelectedNeo()?.id);
      tbody.querySelectorAll('[data-neo-row-id]').forEach(r => {
        r.addEventListener('click', () => selectNeoById(root, r.dataset.neoRowId));
      });
    }
  };
  root.querySelector('#univ-below-search')?.addEventListener('input', (e) => {
    state.neoSearch = e.target.value || '';
    refreshRows();
  });
  root.querySelector('#univ-below-filter')?.addEventListener('change', (e) => {
    state.neoFilter = e.target.value || 'all';
    refreshRows();
  });
  root.querySelector('#univ-below-sort')?.addEventListener('change', (e) => {
    state.neoSort = e.target.value || 'distance';
    refreshRows();
  });
  root.querySelectorAll('[data-neo-row-id]').forEach(r => {
    r.addEventListener('click', () => selectNeoById(root, r.dataset.neoRowId));
  });
}

function updateBelowStage(root) {
  const below = root.querySelector('#univ-below-stage');
  if (!below) return;
  if (state.activeLayer === 'asteroids') {
    below.innerHTML = renderAsteroidsBelowHTML();
    bindBelowStageEvents(root);
  } else if (state.activeLayer === 'planet' && state.showQuakesOnPlanet) {
    below.innerHTML = renderQuakesBelowHTML();
    bindQuakesBelowEvents(root);
  } else if (state.activeLayer === 'spacex') {
    below.innerHTML = renderSpaceXBelowHTML();
    bindSpaceXBelowEvents(root);
  } else {
    below.innerHTML = '';
  }
}

function updateAsteroidsCard(root) {
  const card = root.querySelector('#univ-neo-card');
  if (card) {
    card.innerHTML = renderAsteroidsCardInnerHTML();
    bindAsteroidsCardEvents(root);
  }
  updateBelowStage(root);
  syncLayerUI(root);
}

function flyGlobeTo(lat, lon, zoom = 2.05) {
  state.velLat = 0;
  state.velLon = 0;
  state.targetLat = clampLat(lat);
  state.targetLon = normalizeLon(lon);
  state.targetGlobeZoom = clamp(zoom, 0.85, 6.0);
}

async function selectCityAndLoadWeather(root, city, { fly = true, zoom = 2.05, force = false } = {}) {
  if (state.activeLayer === 'planet' && state.showQuakesOnPlanet) {
    state.planetCardTab = 'weather';
  }
  state.selectedCity = city;
  state.planetPanelOpen = true;
  if (city.isTemp) {
    state.tempPin = city;
  } else {
    state.tempPin = null;
    if (city.isCustom && !state.customCities.some(c => c.id === city.id)) {
      state.customCities.push(city);
      if (state.customCities.length > 8) state.customCities.shift();
    }
  }
  if (fly) flyGlobeTo(city.lat, city.lon, Math.max(state.globeZoom, zoom));

  state.weatherLoading = true;
  state.weatherError = null;
  updatePlanetCard(root);

  try {
    const data = await fetchWeatherByCoords(city.lat, city.lon, force);
    if (state.selectedCity?.id === city.id) {
      state.weatherData = data;
      state.weatherLoading = false;
      updatePlanetCard(root);
    }
  } catch {
    if (state.selectedCity?.id === city.id) {
      state.weatherLoading = false;
      state.weatherError = 'No se pudo consultar Open-Meteo.';
      updatePlanetCard(root);
    }
  }
}

async function ensureNeoDataLoaded(root, force = false) {
  if (!state.watchDate) state.watchDate = todayISO();
  if (!force && state.neoLoadedOnce && state.neos.length > 0) return;

  state.neoLoading = true;
  updateAsteroidsCard(root);

  const result = await fetchNeoWatchFeed({
    dateISO: state.watchDate,
    spanDays: state.spanDays,
    forceRefresh: force
  });

  state.neoLoading = false;
  state.neoLoadedOnce = true;
  state.neos = result.neos || [];
  state.feedMeta = result;

  if (!state.selectedNeoId || !state.neos.some(n => n.id === state.selectedNeoId)) {
    const apophis = state.neos.find(n => n.id === '2099942' || /apophis/i.test(n.name));
    const firstPha = state.neos.find(n => n.isHazardous);
    state.selectedNeoId = (apophis || firstPha || state.neos[0])?.id || null;
  }
  rebuildOrbitCache();
  updateAsteroidsCard(root);
}

async function selectNeoById(root, neoId) {
  const target = state.neos.find(n => n.id === neoId);
  if (!target) return;
  state.selectedNeoId = target.id;
  state.neoPanelOpen = true;
  updateAsteroidsCard(root);

  if (target.elements?.source !== 'jpl') {
    try {
      const exact = await fetchNeoOrbitalDetail(target.id);
      if (exact) {
        target.elements = exact;
        state.neoOrbitPolylines.set(target.id, sampleOrbitPoints3D(exact, 108));
        if (state.selectedNeoId === target.id) updateAsteroidsCard(root);
      }
    } catch { /* conservar estimada */ }
  }
}

function openNasaKeyModal(root) {
  const currentKey = hasCustomNasaApiKey() ? getNasaApiKey() : '';
  openModal({
    title: 'API Key NASA Open APIs',
    contentHTML: `
      <form id="form-nasa-key-unified">
        <p class="text-secondary" style="font-size:0.84rem;line-height:1.5;margin-bottom:14px;">
          Por defecto <strong>Universe</strong> usa <code class="mono">DEMO_KEY</code> con caché local. Para <strong>1,000 req/h</strong> en todas las capas NASA (asteroides y futuras integraciones), agrega tu clave gratuita de <a href="https://api.nasa.gov" target="_blank" rel="noopener noreferrer" style="text-decoration:underline;">api.nasa.gov</a>.
        </p>
        <div class="form-group">
          <label class="form-label" for="input-nasa-key-u">NASA API Key</label>
          <input type="password" id="input-nasa-key-u" class="form-input mono" placeholder="DEMO_KEY" value="${escapeHTML(currentKey)}" autocomplete="off" />
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px;">
          <button type="button" class="btn btn-secondary" id="btn-nasa-demo-u">Usar DEMO_KEY</button>
          <button type="submit" class="btn btn-primary">Guardar y Sincronizar</button>
        </div>
      </form>
    `,
    onMount: (m) => {
      m.querySelector('#btn-nasa-demo-u')?.addEventListener('click', () => {
        setNasaApiKey('');
        clearUniverseCache();
        closeModal();
        showToast('Restablecida DEMO_KEY de NASA');
        ensureNeoDataLoaded(root, true);
      });
      m.querySelector('#form-nasa-key-u')?.addEventListener('submit', (e) => {
        e.preventDefault();
        const val = m.querySelector('#input-nasa-key-u')?.value || '';
        setNasaApiKey(val);
        clearUniverseCache();
        closeModal();
        showToast('Credencial NASA actualizada');
        ensureNeoDataLoaded(root, true);
      });
    }
  });
}

/* ==========================================
   Eventos de Paneles y Dock Unificado
   ========================================== */
function bindPlanetCardEvents(root) {
  root.querySelector('#btn-wx-close')?.addEventListener('click', () => {
    state.planetPanelOpen = false;
    syncLayerUI(root);
  });
  root.querySelector('#btn-wx-unit')?.addEventListener('click', () => {
    state.tempUnit = state.tempUnit === 'C' ? 'F' : 'C';
    updatePlanetCard(root);
  });
  root.querySelector('#btn-wx-retry')?.addEventListener('click', () => {
    if (state.selectedCity) selectCityAndLoadWeather(root, state.selectedCity, { fly: false, force: true });
  });
}

function bindAsteroidsCardEvents(root) {
  root.querySelector('#btn-neo-close')?.addEventListener('click', () => {
    state.neoPanelOpen = false;
    syncLayerUI(root);
  });
  root.querySelector('#btn-neo-key')?.addEventListener('click', () => openNasaKeyModal(root));
  root.querySelector('#btn-neo-sync')?.addEventListener('click', () => ensureNeoDataLoaded(root, true));
  root.querySelector('#univ-neo-date')?.addEventListener('change', (e) => {
    const val = e.target.value;
    if (!val) return;
    state.watchDate = val;
    state.simJD = dateToJulianDay(Date.parse(`${val}T12:00:00Z`) || Date.now());
    ensureNeoDataLoaded(root, true);
  });
  root.querySelectorAll('[data-space-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.spaceViewMode = btn.dataset.spaceMode;
      updateAsteroidsCard(root);
    });
  });
  root.querySelectorAll('[data-space-focus]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.focusTarget = btn.dataset.spaceFocus;
      if (state.focusTarget === 'earth') state.zoomAU = Math.min(state.zoomAU, 0.78);
      if (state.focusTarget === 'sun') state.zoomAU = 1.85;
      if (state.focusTarget === 'selected') state.zoomAU = Math.min(state.zoomAU, 1.05);
      updateAsteroidsCard(root);
    });
  });
  root.querySelector('#btn-neo-orbits')?.addEventListener('click', (e) => {
    state.showAllOrbits = !state.showAllOrbits;
    e.currentTarget.classList.toggle('active', state.showAllOrbits);
  });
  root.querySelector('#btn-neo-pha')?.addEventListener('click', (e) => {
    state.onlyHazardousVis = !state.onlyHazardousVis;
    e.currentTarget.classList.toggle('active', state.onlyHazardousVis);
  });
  root.querySelector('#univ-neo-search')?.addEventListener('input', (e) => {
    state.neoSearch = e.target.value || '';
    const listEl = root.querySelector('.univ-neo-list');
    if (listEl) {
      const filtered = getFilteredNeos();
      const sel = getSelectedNeo();
      listEl.innerHTML = filtered.length === 0
        ? `<div class="univ-wx-empty">Sin objetos en este filtro.</div>`
        : filtered.map(neo => `
          <button type="button" class="univ-neo-item ${sel && neo.id === sel.id ? 'is-selected' : ''}" data-neo-pick="${escapeHTML(neo.id)}">
            <span class="univ-status-pip ${neo.isHazardous ? 'is-pha' : 'is-nominal'}"></span>
            <span class="univ-neo-item-main">
              <strong>${escapeHTML(neo.shortName)}</strong>
              <small class="mono">${fmtNum(neo.missDistanceLD, 2)} LD · ${fmtNum(neo.velocityKmS, 1)} km/s</small>
            </span>
            <span class="mono univ-neo-item-tag">${neo.isHazardous ? 'PHA' : escapeHTML(neo.elements?.classCode || 'NEO')}</span>
          </button>
        `).join('');
      listEl.querySelectorAll('[data-neo-pick]').forEach(b => {
        b.addEventListener('click', () => selectNeoById(root, b.dataset.neoPick));
      });
    }
  });
  root.querySelectorAll('[data-neo-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.neoFilter = btn.dataset.neoFilter;
      updateAsteroidsCard(root);
    });
  });
  root.querySelectorAll('[data-neo-pick]').forEach(btn => {
    btn.addEventListener('click', () => selectNeoById(root, btn.dataset.neoPick));
  });
  root.querySelector('#btn-neo-play')?.addEventListener('click', (e) => {
    state.isPlaying = !state.isPlaying;
    e.currentTarget.innerHTML = state.isPlaying ? icon('pause') : icon('play');
  });
  root.querySelectorAll('[data-neo-speed]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.simSpeedDaysPerSec = Number(btn.dataset.neoSpeed) || 0;
      state.isPlaying = true;
      updateAsteroidsCard(root);
    });
  });
  root.querySelector('#btn-neo-now')?.addEventListener('click', () => {
    state.simJD = dateToJulianDay(new Date());
    state.simSpeedDaysPerSec = 0;
    state.isPlaying = true;
    updateAsteroidsCard(root);
  });
}

function switchLayer(root, layerId) {
  const layer = UNIVERSE_LAYERS.find(l => l.id === layerId);
  if (!layer) return;
  state.activeLayer = layer.id;
  state.targetSpaceBlend = layer.targetSpaceBlend;
  if (layer.id === 'asteroids') {
    state.neoPanelOpen = true;
    syncLayerUI(root);
    updateBelowStage(root);
    ensureNeoDataLoaded(root, false);
  } else if (layer.id === 'earthquakes') {
    state.quakePanelOpen = true;
    syncLayerUI(root);
    updateBelowStage(root);
    ensureQuakesLoaded(root, false);
  } else if (layer.id === 'spacex') {
    state.spacexPanelOpen = true;
    syncLayerUI(root);
    updateBelowStage(root);
    ensureSpaceXLoaded(root, false);
  } else {
    syncLayerUI(root);
    updateBelowStage(root);
  }
}

/* ==========================================
   Renderizado Principal & Montaje
   ========================================== */
export function renderUniverseStageHTML() {
  const quickCities = [
    FEATURED_CITIES[0],  // Caracas
    FEATURED_CITIES[24], // Nueva York
    FEATURED_CITIES[40], // Madrid
    FEATURED_CITIES[38], // Londres
    FEATURED_CITIES[95], // Tokio
    FEATURED_CITIES[98]  // Sídney
  ];

  const isPlanet = state.activeLayer === 'planet';
  const heroSummary = isPlanet
    ? `Plataforma planetaria: <span class="cyber-tw-ok">101 ciudades</span> monitoreadas · ciclo solar día/noche en vivo · <span class="cyber-tw-hi">Open-Meteo 3D</span>.`
    : `Vigilancia espacial: <span class="cyber-tw-ok">${state.neos.length} asteroides</span> cercanos · motor kepleriano 3D activo (${hasCustomNasaApiKey() ? '<span class="cyber-tw-hi">API Key NASA Pro</span>' : 'DEMO_KEY'}).`;

  return `
    ${renderModuleHero({
      moduleKey: 'universe',
      eyebrow: 'DEEP SPACE // PLATAFORMA PLANETARIA',
      title: 'Universe',
      subtitleHTML: `Centro unificado Tierra ↔ Espacio · <strong class="mono">CLIMA GLOBAL & NASA OPEN APIS</strong>`,
      cyberSummaryHTML: heroSummary,
      actionsHTML: `
        <div class="univ-hero-actions">
          <button type="button" class="btn btn-secondary" id="btn-hero-nasa-key" title="Configurar API Key de api.nasa.gov">
            ${icon('key')} ${hasCustomNasaApiKey() ? 'API Key Activa' : 'API Key NASA'}
          </button>
          <button type="button" class="btn btn-primary" id="btn-hero-fullscreen">
            ${icon('maximize')} Pantalla Completa
          </button>
        </div>
      `
    })}

    ${cyberSubStrip({
      code: 'SYS.09 // COSMOS',
      spec: 'UNIFIED_PLANET_SPACE_ENGINE // WEATHER & NASA NEOWS',
      tag: 'U09 · LIVE'
    })}

    <div class="univ-platform ${state.isFullscreen ? 'is-fullscreen' : ''}" id="univ-platform">
      <canvas id="univ-unified-canvas" aria-label="Plataforma espacial interactiva Universe: Tierra, clima y asteroides"></canvas>

      <!-- Dock flotante unificado superior-central (extensible para futuras APIs) -->
      <nav class="univ-dock" aria-label="Capas de Universe">
        <span class="univ-dock-brand mono">UNIVERSE</span>
        <div class="univ-dock-pills" role="tablist">
          ${UNIVERSE_LAYERS.map(layer => `
            <button
              type="button"
              role="tab"
              aria-selected="${state.activeLayer === layer.id}"
              class="univ-dock-btn ${state.activeLayer === layer.id ? 'active' : ''}"
              data-layer="${layer.id}"
              title="${escapeHTML(layer.source)}"
            >
              ${icon(layer.icon)}
              <span>${escapeHTML(layer.shortLabel)}</span>
            </button>
          `).join('')}
        </div>
      </nav>

      <!-- Buscador de ciudades (solo en modo Planeta) -->
      <div class="univ-globe-top-left ${state.activeLayer !== 'planet' ? 'is-hidden' : ''}">
        <div class="univ-globe-search-wrap">
          <div class="univ-globe-search-box">
            ${icon('search')}
            <input type="search" id="univ-globe-search" class="univ-globe-search-input" placeholder="Buscar ciudad del mundo..." autocomplete="off" />
          </div>
          <div class="univ-globe-search-results" id="univ-globe-search-results"></div>
        </div>
        <div class="univ-globe-quick-chips">
          ${quickCities.filter(Boolean).map(c => `
            <button type="button" class="univ-globe-chip mono" data-quick-city="${c.id}">${escapeHTML(c.name)}</button>
          `).join('')}
        </div>
      </div>

      <!-- Controles de cámara compartidos -->
      <div class="univ-globe-controls">
        <button type="button" class="univ-globe-ctrl-btn mono ${state.isFullscreen ? 'active' : ''}" id="btn-stage-fullscreen" title="Pantalla completa" aria-label="Pantalla completa">
          ${state.isFullscreen ? icon('minimize') : icon('maximize')}
        </button>
        <button type="button" class="univ-globe-ctrl-btn mono" id="btn-stage-zoom-in" title="Acercar" aria-label="Acercar">+</button>
        <button type="button" class="univ-globe-ctrl-btn mono" id="btn-stage-zoom-out" title="Alejar" aria-label="Alejar">−</button>
        <button type="button" class="univ-globe-ctrl-btn mono" id="btn-stage-reset" title="Restablecer vista" aria-label="Restablecer vista">RST</button>
        <button type="button" class="univ-globe-ctrl-btn mono ${state.showTerminator ? 'active' : ''}" id="btn-stage-terminator" data-ctrl-scope="planet" title="Ciclo día / noche real">
          ${icon('sun')}
        </button>
        <button type="button" class="univ-globe-ctrl-btn mono ${state.showQuakesOnPlanet ? 'is-quake-active' : ''}" id="btn-stage-quakes" data-ctrl-scope="planet" title="Mostrar / ocultar sismos en rojo (USGS)">
          ${icon('activity')}
        </button>
        <button type="button" class="univ-globe-ctrl-btn mono ${state.autoRotate ? 'active' : ''}" id="btn-stage-autorotate" title="Auto-rotación">
          ${icon('refresh')}
        </button>
      </div>

      <!-- Botón para reabrir panel contextual -->
      <button type="button" class="univ-wx-reopen-btn mono" id="btn-panel-reopen">
        ${icon('cloudSun')} Clima & Hora
      </button>

      <!-- Panel flotante de Planeta / Clima -->
      <aside class="univ-wx-card ${state.activeLayer !== 'planet' || !state.planetPanelOpen ? 'is-hidden' : ''}" id="univ-wx-card" aria-label="Clima y hora local">
        ${renderPlanetCardInnerHTML()}
      </aside>

      <!-- Panel flotante de Sismos / USGS -->
      <aside class="univ-wx-card univ-neo-card ${state.activeLayer !== 'earthquakes' || !state.quakePanelOpen ? 'is-hidden' : ''}" id="univ-quakes-card" aria-label="Sismos globales en tiempo real">
        ${renderQuakesCardInnerHTML()}
      </aside>

      <!-- Panel flotante de SpaceX / Launch Library 2 -->
      <aside class="univ-wx-card univ-neo-card ${state.activeLayer !== 'spacex' || !state.spacexPanelOpen ? 'is-hidden' : ''}" id="univ-spacex-card" aria-label="Lanzamientos y plataformas SpaceX">
        ${renderSpaceXCardInnerHTML()}
      </aside>

      <!-- Panel flotante de Asteroides / NASA NeoWs -->
      <aside class="univ-wx-card univ-neo-card ${state.activeLayer !== 'asteroids' || !state.neoPanelOpen ? 'is-hidden' : ''}" id="univ-neo-card" aria-label="Telemetría de asteroides">
        ${renderAsteroidsCardInnerHTML()}
      </aside>

      <!-- Telemetría inferior -->
      <div class="univ-globe-bottom-hud mono">
        <span id="univ-hud-telemetry">16.0°N · 55.0°O · 1.00×</span>
        <span class="univ-globe-hint">Arrastra para rotar · Pellizca/Rueda para zoom · Toca ciudades, sismos, plataformas o asteroides</span>
      </div>
    </div>

      <!-- Sección detallada contextual bajo el visor -->
    <div id="univ-below-stage">${state.activeLayer === 'asteroids' ? renderAsteroidsBelowHTML() : (state.activeLayer === 'planet' && state.showQuakesOnPlanet) ? renderQuakesBelowHTML() : state.activeLayer === 'spacex' ? renderSpaceXBelowHTML() : ''}</div>
  `;
}

export function destroyUniverseStage() {
  if (state.rafId) {
    cancelAnimationFrame(state.rafId);
    state.rafId = null;
  }
  if (state.clockTimer) {
    clearInterval(state.clockTimer);
    state.clockTimer = null;
  }
  if (state.searchTimer) {
    clearTimeout(state.searchTimer);
    state.searchTimer = null;
  }
  while (state.cleanupFns.length) {
    const fn = state.cleanupFns.pop();
    try { fn(); } catch { /* noop */ }
  }
  document.body.classList.remove('univ-globe-fullscreen-lock');
}

export function mountUniverseStage(root) {
  destroyUniverseStage();
  cachedPalette = readPalette();
  if (!state.watchDate) state.watchDate = todayISO();

  const platform = root.querySelector('#univ-platform');
  const canvas = root.querySelector('#univ-unified-canvas');
  if (!platform || !canvas) return;

  // Tema y limpieza al salir de #/universe
  const onThemeChange = () => { cachedPalette = readPalette(); };
  const onHashLeave = () => {
    if (!window.location.hash.startsWith('#/universe')) destroyUniverseStage();
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape' && state.isFullscreen) {
      state.isFullscreen = false;
      platform.classList.remove('is-fullscreen');
      document.body.classList.remove('univ-globe-fullscreen-lock');
      const fsBtn = root.querySelector('#btn-stage-fullscreen');
      if (fsBtn) {
        fsBtn.classList.remove('active');
        fsBtn.innerHTML = icon('maximize');
      }
    }
  };
  window.addEventListener('darkness:theme-changed', onThemeChange);
  window.addEventListener('hashchange', onHashLeave);
  document.addEventListener('keydown', onKeyDown);
  state.cleanupFns.push(
    () => window.removeEventListener('darkness:theme-changed', onThemeChange),
    () => window.removeEventListener('hashchange', onHashLeave),
    () => document.removeEventListener('keydown', onKeyDown)
  );

  // Botones del Dock unificado (con transición animada Planeta <-> Espacio)
  root.querySelectorAll('[data-layer]').forEach(btn => {
    btn.addEventListener('click', () => switchLayer(root, btn.dataset.layer));
  });

  // Búsqueda mundial de ciudades
  const searchInput = root.querySelector('#univ-globe-search');
  const resultsBox = root.querySelector('#univ-globe-search-results');
  const hideResults = () => {
    if (resultsBox) {
      resultsBox.innerHTML = '';
      resultsBox.classList.remove('open');
    }
  };
  searchInput?.addEventListener('input', (e) => {
    const q = e.target.value || '';
    if (state.searchTimer) clearTimeout(state.searchTimer);
    if (q.trim().length < 2) { hideResults(); return; }
    state.searchTimer = setTimeout(async () => {
      try {
        const list = await searchCities(q);
        state.searchResults = list;
        if (!resultsBox) return;
        if (!list.length) {
          resultsBox.innerHTML = `<div class="univ-globe-search-empty">Sin coincidencias</div>`;
          resultsBox.classList.add('open');
          return;
        }
        resultsBox.innerHTML = list.map((c, idx) => `
          <button type="button" class="univ-globe-search-item" data-geo-idx="${idx}">
            ${icon('mapPin')}
            <span><strong>${escapeHTML(c.name)}</strong><small>${escapeHTML([c.admin, c.country].filter(Boolean).join(', '))}</small></span>
          </button>
        `).join('');
        resultsBox.classList.add('open');
        resultsBox.querySelectorAll('[data-geo-idx]').forEach(b => {
          b.addEventListener('click', () => {
            const chosen = state.searchResults[Number(b.dataset.geoIdx)];
            if (!chosen) return;
            hideResults();
            if (searchInput) searchInput.value = '';
            selectCityAndLoadWeather(root, chosen, { fly: true, zoom: 2.85 });
          });
        });
      } catch { hideResults(); }
    }, 280);
  });

  const onDocClick = (e) => {
    if (!root.querySelector('.univ-globe-search-wrap')?.contains(e.target)) hideResults();
  };
  document.addEventListener('click', onDocClick);
  state.cleanupFns.push(() => document.removeEventListener('click', onDocClick));

  // Chips rápidos de ciudades
  root.querySelectorAll('[data-quick-city]').forEach(btn => {
    btn.addEventListener('click', () => {
      const city = FEATURED_CITIES.find(c => c.id === btn.dataset.quickCity);
      if (city) selectCityAndLoadWeather(root, city, { fly: true, zoom: 2.15 });
    });
  });

  // Controles de cámara compartidos
  root.querySelector('#btn-stage-fullscreen')?.addEventListener('click', (e) => {
    state.isFullscreen = !state.isFullscreen;
    platform.classList.toggle('is-fullscreen', state.isFullscreen);
    document.body.classList.toggle('univ-globe-fullscreen-lock', state.isFullscreen);
    e.currentTarget.classList.toggle('active', state.isFullscreen);
    e.currentTarget.innerHTML = state.isFullscreen ? icon('minimize') : icon('maximize');
  });

  root.querySelector('#btn-stage-zoom-in')?.addEventListener('click', () => {
    if (state.spaceBlend < 0.5) {
      state.targetGlobeZoom = null;
      state.globeZoom = Math.min(6.0, state.globeZoom * 1.28);
    } else {
      state.zoomAU = Math.max(0.22, state.zoomAU * 0.78);
    }
  });

  root.querySelector('#btn-stage-zoom-out')?.addEventListener('click', () => {
    if (state.spaceBlend < 0.5) {
      state.targetGlobeZoom = null;
      state.globeZoom = Math.max(0.85, state.globeZoom / 1.28);
    } else {
      state.zoomAU = Math.min(4.2, state.zoomAU * 1.28);
    }
  });

  root.querySelector('#btn-stage-reset')?.addEventListener('click', () => {
    if (state.spaceBlend < 0.5) {
      state.targetGlobeZoom = 1.0;
      state.targetLat = 16;
      state.targetLon = state.selectedCity ? state.selectedCity.lon : -55;
      state.velLat = 0;
      state.velLon = 0;
      state.showTerminator = true;
      state.autoRotate = true;
      state.planetPanelOpen = true;
      root.querySelector('#btn-stage-terminator')?.classList.add('active');
      root.querySelector('#btn-stage-autorotate')?.classList.add('active');
      syncLayerUI(root);
      showToast('Vista del planeta restablecida');
    } else {
      state.yaw = -0.68;
      state.pitch = 0.52;
      state.zoomAU = 1.52;
      state.focusTarget = 'sun';
      state.camCenter = { x: 0, y: 0, z: 0 };
      state.spaceViewMode = 'orrery3d';
      state.showAllOrbits = false;
      state.onlyHazardousVis = false;
      state.showZVectors = true;
      state.simJD = dateToJulianDay(new Date());
      state.simSpeedDaysPerSec = 0;
      state.isPlaying = true;
      state.neoFilter = 'all';
      state.neoSort = 'distance';
      state.neoSearch = '';
      state.neoPanelOpen = true;
      const apophis = state.neos.find(n => n.id === '2099942' || /apophis/i.test(n.name));
      state.selectedNeoId = (apophis || state.neos[0])?.id || null;
      rebuildOrbitCache();
      updateAsteroidsCard(root);
      showToast('Vista orbital restablecida (Apophis)');
    }
  });

  root.querySelector('#btn-stage-terminator')?.addEventListener('click', (e) => {
    state.showTerminator = !state.showTerminator;
    e.currentTarget.classList.toggle('active', state.showTerminator);
  });

  root.querySelector('#btn-stage-quakes')?.addEventListener('click', () => {
    state.showQuakesOnPlanet = !state.showQuakesOnPlanet;
    if (!state.showQuakesOnPlanet && state.planetCardTab === 'quakes') {
      state.planetCardTab = 'weather';
    } else if (state.showQuakesOnPlanet) {
      ensureQuakesLoaded(root, false);
    }
    updateBelowStage(root);
    syncLayerUI(root);
  });

  root.querySelector('#btn-stage-autorotate')?.addEventListener('click', (e) => {
    state.autoRotate = !state.autoRotate;
    e.currentTarget.classList.toggle('active', state.autoRotate);
  });

  root.querySelector('#btn-panel-reopen')?.addEventListener('click', () => {
    if (state.activeLayer === 'planet') state.planetPanelOpen = true;
    else if (state.activeLayer === 'earthquakes') state.quakePanelOpen = true;
    else if (state.activeLayer === 'spacex') state.spacexPanelOpen = true;
    else state.neoPanelOpen = true;
    syncLayerUI(root);
  });

  // Botones del Hero cyberpunk
  root.querySelector('#btn-hero-nasa-key')?.addEventListener('click', () => openNasaKeyModal(root));
  root.querySelector('#btn-hero-fullscreen')?.addEventListener('click', () => {
    state.isFullscreen = true;
    platform.classList.add('is-fullscreen');
    document.body.classList.add('univ-globe-fullscreen-lock');
    const fsBtn = root.querySelector('#btn-stage-fullscreen');
    if (fsBtn) {
      fsBtn.classList.add('active');
      fsBtn.innerHTML = icon('minimize');
    }
  });

  bindPlanetCardEvents(root);
  bindQuakesCardEvents(root);
  bindSpaceXCardEvents(root);
  bindAsteroidsCardEvents(root);
  if (state.activeLayer === 'asteroids') bindBelowStageEvents(root);
  if (state.activeLayer === 'earthquakes') bindQuakesBelowEvents(root);
  if (state.activeLayer === 'spacex') bindSpaceXBelowEvents(root);

  // Interacción unificada Pointer / Touch / Pinch / Wheel sobre el Canvas
  const findCityPin = (clientX, clientY) => {
    const r = canvas.getBoundingClientRect();
    const x = clientX - r.left + state.panelOffsetX;
    const y = clientY - r.top;
    let best = null;
    let bestD = Infinity;
    for (const p of state.projectedCityPins) {
      const d = Math.hypot(x - p.sx, y - p.sy);
      if (d <= p.hitRadius && d < bestD) { best = p; bestD = d; }
    }
    return best;
  };

  const findNeoPin = (clientX, clientY) => {
    const r = canvas.getBoundingClientRect();
    const x = clientX - r.left + state.panelOffsetX;
    const y = clientY - r.top;
    let best = null;
    let bestD = Infinity;
    for (const t of state.projectedNeoTargets) {
      const d = Math.hypot(x - t.sx, y - t.sy);
      if (d <= t.hitRadius && d < bestD) { best = t; bestD = d; }
    }
    return best;
  };

  canvas.addEventListener('pointerdown', (e) => {
    state.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    state.targetLat = null;
    state.targetLon = null;
    state.targetGlobeZoom = null;

    if (state.activePointers.size === 1) {
      state.isDragging = true;
      state.dragMoved = false;
      state.dragStartX = e.clientX;
      state.dragStartY = e.clientY;
      state.lastPointerX = e.clientX;
      state.lastPointerY = e.clientY;
      state.dragStartYaw = state.yaw;
      state.dragStartPitch = state.pitch;
      state.velLat = 0;
      state.velLon = 0;
      state.lastPinchDist = null;
    } else if (state.activePointers.size === 2) {
      const pts = Array.from(state.activePointers.values());
      state.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      state.dragMoved = true;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (state.activePointers.has(e.pointerId)) {
      state.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (state.activePointers.size === 2) {
      const pts = Array.from(state.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (state.lastPinchDist && dist > 10) {
        const ratio = dist / state.lastPinchDist;
        if (state.spaceBlend < 0.5) {
          state.globeZoom = clamp(state.globeZoom * ratio, 0.85, 6.0);
        } else {
          state.zoomAU = clamp(state.zoomAU / ratio, 0.22, 4.2);
        }
      }
      state.lastPinchDist = dist;
      return;
    }

    if (state.isDragging && state.activePointers.size === 1) {
      if (Math.hypot(e.clientX - state.dragStartX, e.clientY - state.dragStartY) > 4) {
        state.dragMoved = true;
      }
      if (state.spaceBlend < 0.5) {
        const dx = e.clientX - state.lastPointerX;
        const dy = e.clientY - state.lastPointerY;
        const sens = 0.28 / Math.pow(state.globeZoom, 0.85);
        state.rotLon = normalizeLon(state.rotLon - dx * sens);
        state.rotLat = clampLat(state.rotLat + dy * sens);
        state.velLon = -dx * sens * 0.7;
        state.velLat = dy * sens * 0.7;
        state.lastPointerX = e.clientX;
        state.lastPointerY = e.clientY;
      } else if (state.spaceViewMode === 'orrery3d') {
        const dx = e.clientX - state.dragStartX;
        const dy = e.clientY - state.dragStartY;
        state.yaw = state.dragStartYaw - dx * 0.0075;
        state.pitch = clamp(state.dragStartPitch + dy * 0.0065, 0.06, 1.52);
      }
      return;
    }

    if (state.spaceBlend < 0.5) {
      const hit = findCityPin(e.clientX, e.clientY);
      state.hoveredCityId = hit ? hit.city.id : null;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    } else {
      const hit = findNeoPin(e.clientX, e.clientY);
      state.hoveredNeoId = hit ? hit.id : null;
      canvas.style.cursor = hit ? 'pointer' : 'grab';
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    const wasClick = state.isDragging && !state.dragMoved && state.activePointers.size <= 1;
    state.activePointers.delete(e.pointerId);
    canvas.releasePointerCapture?.(e.pointerId);
    if (state.activePointers.size < 2) state.lastPinchDist = null;
    if (state.activePointers.size === 0) state.isDragging = false;
    if (!wasClick) return;

    if (state.spaceBlend < 0.5) {
      const r = canvas.getBoundingClientRect();
      const px = e.clientX - r.left + state.panelOffsetX;
      const py = e.clientY - r.top;

      if (state.activeLayer === 'planet' && state.showQuakesOnPlanet) {
        let bestQ = null;
        let bestD = Infinity;
        for (const item of state.projectedQuakePins) {
          const d = Math.hypot(px - item.sx, py - item.sy);
          if (d <= item.hitRadius && d < bestD) { bestQ = item; bestD = d; }
        }
        if (bestQ) {
          selectQuakeById(root, bestQ.quake.id);
          return;
        }
      }

      if (state.activeLayer === 'spacex') {
        let bestPad = null;
        let bestD = Infinity;
        for (const item of state.projectedPadPins) {
          const d = Math.hypot(px - item.sx, py - item.sy);
          if (d <= item.hitRadius && d < bestD) { bestPad = item; bestD = d; }
        }
        if (bestPad) {
          const match = state.spacexLaunches.find(l => l.padCode === bestPad.pad.code);
          if (match) selectLaunchById(root, match.id);
          else flyGlobeTo(bestPad.pad.lat, bestPad.pad.lon, 2.35);
        }
        return;
      }

      const pin = findCityPin(e.clientX, e.clientY);
      if (pin) {
        selectCityAndLoadWeather(root, pin.city, { fly: true, zoom: Math.max(2.1, state.globeZoom) });
        return;
      }
      const R = Math.min(r.width - state.panelOffsetX * 1.4, r.height) * 0.455 * state.globeZoom;
      const geo = unprojectSphere(px, py, r.width * 0.5, r.height * 0.5, R);
      if (geo) {
        const latTag = `${Math.abs(geo.lat).toFixed(2)}°${geo.lat >= 0 ? 'N' : 'S'}`;
        const lonTag = `${Math.abs(geo.lon).toFixed(2)}°${geo.lon >= 0 ? 'E' : 'O'}`;
        const tempId = `spot-${geo.lat.toFixed(2)}-${geo.lon.toFixed(2)}`;
        const spot = { id: tempId, name: `${latTag}, ${lonTag}`, country: 'Consultando ubicación...', lat: geo.lat, lon: geo.lon, isTemp: true };
        selectCityAndLoadWeather(root, spot, { fly: true, zoom: Math.max(1.85, state.globeZoom) });
        reverseGeocodeCoords(geo.lat, geo.lon).then(place => {
          if (state.selectedCity?.id !== tempId) return;
          const updated = { ...spot, name: place.name, admin: place.admin || '', country: place.country || '' };
          state.selectedCity = updated;
          state.tempPin = updated;
          updatePlanetCard(root);
        });
      }
    } else {
      const hit = findNeoPin(e.clientX, e.clientY);
      if (hit) selectNeoById(root, hit.id);
    }
  });

  canvas.addEventListener('pointercancel', (e) => {
    state.activePointers.delete(e.pointerId);
    state.isDragging = false;
    state.lastPinchDist = null;
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (state.spaceBlend < 0.5) {
      state.targetGlobeZoom = null;
      state.globeZoom = clamp(state.globeZoom * (e.deltaY > 0 ? 0.88 : 1.14), 0.85, 6.0);
    } else if (state.spaceViewMode === 'orrery3d') {
      state.zoomAU = clamp(state.zoomAU * (e.deltaY > 0 ? 1.12 : 0.89), 0.22, 4.2);
    }
  }, { passive: false });

  // Cargar geometría mundial
  if (!state.worldRings && !state.geoLoading) {
    state.geoLoading = true;
    loadWorldGlobeGeometry()
      .then(rings => { state.worldRings = rings; state.geoLoading = false; })
      .catch(() => { state.geoLoading = false; showToast('No se pudo cargar el mapa vectorial.'); });
  }

  // Cargar clima y sismos en vivo en paralelo sobre el mismo globo
  if (state.selectedCity) {
    selectCityAndLoadWeather(root, state.selectedCity, { fly: false, force: false });
  }
  if (state.showQuakesOnPlanet) {
    ensureQuakesLoaded(root, false);
  }
  if (state.activeLayer === 'asteroids') ensureNeoDataLoaded(root, false);
  if (state.activeLayer === 'spacex') ensureSpaceXLoaded(root, false);

  // Reloj en vivo de la ciudad y cuenta regresiva SpaceX
  state.clockTimer = setInterval(() => {
    const city = state.selectedCity;
    if (city) {
      const { time, date } = formatCityLocalTime(state.weatherData?.timezone || city.tz || '', state.weatherData?.utcOffsetSeconds || 0, new Date());
      const tEl = document.getElementById('univ-wx-local-time');
      const dEl = document.getElementById('univ-wx-local-date');
      if (tEl) tEl.textContent = time;
      if (dEl) dEl.textContent = date;
    }
    const selLaunch = getSelectedLaunch();
    const sxCd = document.getElementById('univ-sx-countdown');
    if (sxCd && selLaunch) {
      sxCd.textContent = formatLaunchCountdown(selLaunch.net);
    }
  }, 1000);

  syncLayerUI(root);
  state.lastTs = 0;
  state.rafId = requestAnimationFrame(renderUnifiedFrame);
}
