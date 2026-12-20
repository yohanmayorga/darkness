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
import { icon } from './icons.js?v=3.6.0';
import { escapeHTML } from '../utils/text.js?v=4.3.0';
import { showToast } from './toast.js?v=1.4.0';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const GLOBE_STARS = Array.from({ length: 160 }, (_, idx) => {
  const s1 = Math.sin(idx * 17.31 + 31.7) * 43758.5453;
  const s2 = Math.sin(idx * 63.77 + 12.3) * 24634.6345;
  const s3 = Math.sin(idx * 29.11 + 8.9) * 15731.743;
  return {
    u: s1 - Math.floor(s1),
    v: s2 - Math.floor(s2),
    r: 0.45 + (s3 - Math.floor(s3)) * 1.25,
    a: 0.16 + (s2 - Math.floor(s2)) * 0.62
  };
});

const WEEKDAYS_SHORT = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const globeState = {
  worldRings: null,
  geoLoading: false,
  geoError: false,

  // Rotación y zoom del globo
  rotLat: 16,      // latitud centrada en pantalla (grados)
  rotLon: -55,     // longitud centrada en pantalla (grados)
  zoom: 1.0,       // 0.85 = globo entero; hasta 6.0 = zoom regional/ciudades
  targetLat: null,
  targetLon: null,
  targetZoom: null,
  velLat: 0,
  velLon: 0,
  autoRotate: true,
  showTerminator: true,
  showBorders: true,
  showGraticule: true,
  isFullscreen: false,

  // Interacción mouse / táctil / pinch
  activePointers: new Map(),
  isDragging: false,
  dragMoved: false,
  dragStartX: 0,
  dragStartY: 0,
  lastPointerX: 0,
  lastPointerY: 0,
  lastPinchDist: null,

  // Ciudad seleccionada & datos meteorológicos
  selectedCity: FEATURED_CITIES[0], // Caracas por defecto
  customCities: [],       // Solo ciudades buscadas por el usuario
  tempPin: null,          // Un único pin temporal si se hace clic libre (nunca acumula "Punto ...")
  hoveredCityId: null,
  weatherData: null,
  weatherLoading: false,
  weatherError: null,
  tempUnit: 'C',
  panelOpen: true,
  projectedPins: [],

  // Búsqueda
  searchResults: [],
  searchTimer: null,

  // Ciclo de vida
  rafId: null,
  clockTimer: null,
  lastTs: 0,
  cleanupFns: []
};

function normalizeLon(lon) {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

function clampLat(lat) {
  return Math.max(-85, Math.min(85, lat));
}

function readGlobePalette() {
  const cs = getComputedStyle(document.documentElement);
  const pick = (name) => cs.getPropertyValue(name).trim();
  return {
    spaceBg: pick('--univ-space-bg'),
    gradInner: pick('--univ-space-grad-inner'),
    gradOuter: pick('--univ-space-grad-outer'),
    starInk: pick('--univ-star-ink'),
    oceanHi: pick('--univ-globe-ocean-hi'),
    oceanMid: pick('--univ-globe-ocean-mid'),
    oceanEdge: pick('--univ-globe-ocean-edge'),
    land: pick('--univ-globe-land'),
    landStroke: pick('--univ-globe-land-stroke'),
    border: pick('--univ-globe-border'),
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
    labelFg: pick('--univ-label-fg'),
    labelMuted: pick('--univ-label-muted'),
    labelBg: pick('--univ-label-bg')
  };
}

let cachedPalette = null;

function getAllCities() {
  const byId = new Map();
  FEATURED_CITIES.forEach(c => byId.set(c.id, c));
  globeState.customCities.forEach(c => byId.set(c.id, c));
  if (globeState.tempPin) {
    byId.set(globeState.tempPin.id, globeState.tempPin);
  }
  return Array.from(byId.values());
}

/* ==========================================
   Proyección Ortográfica Esférica (3D)
   ========================================== */
function projectSphere(latDeg, lonDeg, cx, cy, R, cosLat0, sinLat0, lon0Rad) {
  const phi = latDeg * DEG2RAD;
  const lam = lonDeg * DEG2RAD;
  const dLam = lam - lon0Rad;

  const sinPhi = Math.sin(phi);
  const cosPhi = Math.cos(phi);
  const cosDLam = Math.cos(dLam);

  const cosC = sinLat0 * sinPhi + cosLat0 * cosPhi * cosDLam;
  const x = cx + R * cosPhi * Math.sin(dLam);
  const y = cy - R * (cosLat0 * sinPhi - sinLat0 * cosPhi * cosDLam);

  return { x, y, visible: cosC >= 0, cosC };
}

function unprojectSphere(sx, sy, cx, cy, R) {
  const x = (sx - cx) / R;
  const y = (cy - sy) / R;
  const rho = Math.hypot(x, y);
  if (rho > 1) return null;

  const c = Math.asin(rho);
  const sinC = Math.sin(c);
  const cosC = Math.cos(c);

  const phi0 = globeState.rotLat * DEG2RAD;
  const lam0 = globeState.rotLon * DEG2RAD;
  const sinPhi0 = Math.sin(phi0);
  const cosPhi0 = Math.cos(phi0);

  if (rho < 1e-6) {
    return { lat: globeState.rotLat, lon: globeState.rotLon };
  }

  const phi = Math.asin(cosC * sinPhi0 + (y * sinC * cosPhi0) / rho);
  const lam = lam0 + Math.atan2(x * sinC, rho * cosPhi0 * cosC - y * sinPhi0 * sinC);

  return {
    lat: clampLat(phi * RAD2DEG),
    lon: normalizeLon(lam * RAD2DEG)
  };
}

/* ==========================================
   Dibujo del Globo Terrestre Gigante
   ========================================== */
function drawGlobeFrame(ctx, w, h, pal) {
  // 1. Fondo espacial con estrellas
  const spaceGrad = ctx.createRadialGradient(w * 0.5, h * 0.5, 16, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
  spaceGrad.addColorStop(0, pal.gradInner || pal.spaceBg);
  spaceGrad.addColorStop(1, pal.gradOuter || pal.spaceBg);
  ctx.fillStyle = spaceGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.fillStyle = pal.starInk;
  for (let i = 0; i < GLOBE_STARS.length; i++) {
    const s = GLOBE_STARS[i];
    ctx.globalAlpha = s.a;
    ctx.beginPath();
    ctx.arc(s.u * w, s.v * h, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Radio gigante proporcional a la pantalla
  const baseR = Math.min(w, h) * 0.455;
  const R = baseR * globeState.zoom;
  const cx = w * 0.5;
  const cy = h * 0.5;

  const lat0Rad = globeState.rotLat * DEG2RAD;
  const lon0Rad = globeState.rotLon * DEG2RAD;
  const cosLat0 = Math.cos(lat0Rad);
  const sinLat0 = Math.sin(lat0Rad);

  const subsolar = getSubsolarPoint(new Date());

  // 2. Halo atmosférico exterior
  ctx.save();
  const atmo = ctx.createRadialGradient(cx, cy, R * 0.88, cx, cy, R * 1.14);
  atmo.addColorStop(0, pal.atmosphere);
  atmo.addColorStop(1, 'transparent');
  ctx.fillStyle = atmo;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 3. Recorte circular dentro de la esfera terrestre
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();

  // Océano con sombreado esférico sutil
  const oceanGrad = ctx.createRadialGradient(
    cx - R * 0.28,
    cy - R * 0.28,
    R * 0.08,
    cx,
    cy,
    R * 1.04
  );
  oceanGrad.addColorStop(0, pal.oceanHi);
  oceanGrad.addColorStop(0.58, pal.oceanMid);
  oceanGrad.addColorStop(1, pal.oceanEdge);
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(cx - R - 2, cy - R - 2, R * 2 + 4, R * 2 + 4);

  // 4. Retícula de paralelos y meridianos
  if (globeState.showGraticule) {
    ctx.save();
    // Meridianos cada 30°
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
        } else {
          pen = false;
        }
      }
      ctx.stroke();
    }

    // Paralelos cada 30° (Ecuador resaltado)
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
        } else {
          pen = false;
        }
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Continentes y fronteras reales (World Atlas TopoJSON)
  if (globeState.worldRings && globeState.worldRings.length > 0) {
    ctx.save();
    ctx.fillStyle = pal.land;
    ctx.strokeStyle = globeState.showBorders ? pal.landStroke : pal.land;
    ctx.lineWidth = globeState.zoom > 2.2 ? 1.0 : 0.72;
    ctx.lineJoin = 'round';

    const rings = globeState.worldRings;
    for (let r = 0; r < rings.length; r++) {
      const ring = rings[r];
      const len = ring.length;
      if (len < 3) continue;

      // Descartar rápido polígonos completamente en el hemisferio oculto
      let anyVisible = false;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < len; i++) {
        const pt = ring[i];
        const p = projectSphere(pt[1], pt[0], cx, cy, R, cosLat0, sinLat0, lon0Rad);
        if (p.cosC > -0.02) {
          anyVisible = true;
          if (!started) {
            ctx.moveTo(p.x, p.y);
            started = true;
          } else {
            ctx.lineTo(p.x, p.y);
          }
        } else if (started) {
          // Proyectar punto de borde sobre el horizonte del círculo para evitar cortes bruscos
          const dx = p.x - cx;
          const dy = p.y - cy;
          const d = Math.hypot(dx, dy) || 1;
          ctx.lineTo(cx + (dx / d) * R, cy + (dy / d) * R);
        }
      }
      if (anyVisible && started) {
        ctx.closePath();
        ctx.fill();
        if (globeState.showBorders) ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 6. Sombra nocturna en tiempo real (Terminador Solar)
  if (globeState.showTerminator) {
    ctx.save();
    const antiLat = -subsolar.lat;
    const antiLon = normalizeLon(subsolar.lon + 180);

    // Trazar hemisferio nocturno mediante una malla ortogonal ligera de celdas suaves
    ctx.beginPath();
    const termPts = [];
    const subPhi = subsolar.lat * DEG2RAD;
    const subLam = subsolar.lon * DEG2RAD;

    // Construir el gran círculo del terminador a 90° del punto subsolar
    const uX = Math.cos(subPhi) * Math.cos(subLam);
    const uY = Math.cos(subPhi) * Math.sin(subLam);
    const uZ = Math.sin(subPhi);

    // Dos vectores ortogonales al eje solar
    const vLen = Math.hypot(-uY, uX) || 1;
    const v1X = -uY / vLen;
    const v1Y = uX / vLen;
    const v1Z = 0;
    const v2X = uY * v1Z - uZ * v1Y;
    const v2Y = uZ * v1X - uX * v1Z;
    const v2Z = uX * v1Y - uY * v1X;

    // Renderizar sombra usando degradado radial aproximado orientado al punto antisolar
    const antiProj = projectSphere(antiLat, antiLon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
    const nX = antiProj.x - cx;
    const nY = antiProj.y - cy;
    const nLen = Math.hypot(nX, nY);

    const nightCenterX = antiProj.visible ? antiProj.x : cx + (nX / (nLen || 1)) * R * 1.15;
    const nightCenterY = antiProj.visible ? antiProj.y : cy + (nY / (nLen || 1)) * R * 1.15;
    const nightGrad = ctx.createRadialGradient(
      nightCenterX,
      nightCenterY,
      R * 0.12,
      nightCenterX,
      nightCenterY,
      R * 1.38
    );
    nightGrad.addColorStop(0, pal.night);
    nightGrad.addColorStop(0.72, pal.night);
    nightGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = nightGrad;
    ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

    // Línea del terminador solar visible
    for (let deg = 0; deg <= 360; deg += 4) {
      const a = deg * DEG2RAD;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const px = ca * v1X + sa * v2X;
      const py = ca * v1Y + sa * v2Y;
      const pz = ca * v1Z + sa * v2Z;
      const lat = Math.asin(Math.max(-1, Math.min(1, pz))) * RAD2DEG;
      const lon = Math.atan2(py, px) * RAD2DEG;
      termPts.push(projectSphere(lat, lon, cx, cy, R, cosLat0, sinLat0, lon0Rad));
    }

    ctx.strokeStyle = pal.terminator;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    let pen = false;
    for (let i = 0; i < termPts.length; i++) {
      const tp = termPts[i];
      if (tp.visible) {
        if (!pen) { ctx.moveTo(tp.x, tp.y); pen = true; }
        else ctx.lineTo(tp.x, tp.y);
      } else {
        pen = false;
      }
    }
    ctx.stroke();
    ctx.restore();
  }

  // 7. Pines de ciudades sobre la esfera (con detección de colisión para mostrar más nombres sin encimar)
  const cities = getAllCities();
  const maxPriority = globeState.zoom >= 1.85 ? 3 : (globeState.zoom >= 1.15 ? 2 : 1);
  const now = new Date();
  globeState.projectedPins = [];

  // Ordenar por relevancia: seleccionada > hover > buscadas > prioridad 1 > 2 > 3
  const rankedCities = cities
    .filter(city => {
      const isSel = globeState.selectedCity && city.id === globeState.selectedCity.id;
      const isHov = globeState.hoveredCityId === city.id;
      return isSel || isHov || city.isCustom || city.isTemp || (city.priority || 1) <= maxPriority;
    })
    .sort((a, b) => {
      const score = (c) => {
        if (globeState.selectedCity && c.id === globeState.selectedCity.id) return 0;
        if (globeState.hoveredCityId === c.id) return 1;
        if (c.isTemp || c.isCustom) return 2;
        return 10 + (c.priority || 3);
      };
      return score(a) - score(b);
    });

  const labelBoxes = [];
  const collides = (box) => labelBoxes.some(b =>
    box.x < b.x + b.w && box.x + box.w > b.x && box.y < b.y + b.h && box.y + box.h > b.y
  );

  for (let i = 0; i < rankedCities.length; i++) {
    const city = rankedCities[i];
    const isSel = globeState.selectedCity && city.id === globeState.selectedCity.id;
    const isHov = globeState.hoveredCityId === city.id;

    const p = projectSphere(city.lat, city.lon, cx, cy, R, cosLat0, sinLat0, lon0Rad);
    if (!p.visible || p.cosC < 0.06) continue;

    const isDay = isSolarDaylight(city.lat, city.lon, subsolar);
    const radius = isSel ? 5.6 : (isHov ? 4.6 : ((city.priority || 2) === 1 ? 3.5 : 2.8));

    globeState.projectedPins.push({
      city,
      sx: p.x,
      sy: p.y,
      hitRadius: isSel ? 20 : 15
    });

    ctx.save();
    if (isSel || isHov) {
      const glow = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, isSel ? 19 : 13);
      glow.addColorStop(0, pal.cityGlow);
      glow.addColorStop(1, 'transparent');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, isSel ? 19 : 13, 0, Math.PI * 2);
      ctx.fill();
    }

    // Punto principal
    ctx.fillStyle = isSel ? pal.cityActive : (isDay ? pal.cityDay : pal.cityNight);
    ctx.beginPath();
    ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
    ctx.fill();

    // Anillo táctico para ciudad seleccionada
    if (isSel) {
      ctx.strokeStyle = pal.cityActive;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 10, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Etiqueta legible con anti-colisión (siempre visible la seleccionada/hover)
    const showTime = isSel || globeState.zoom >= 2.0;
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

    const canDrawLabel = isSel || isHov || !collides(box);
    if (canDrawLabel) {
      labelBoxes.push(box);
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
    ctx.restore();
  }

  ctx.restore(); // Fin del clip circular de la Tierra

  // 8. Borde orbital de la esfera
  ctx.save();
  ctx.strokeStyle = pal.rim;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/* ==========================================
   Loop de Animación + Física de Rotación / Fly-To
   ========================================== */
function animateGlobe(ts) {
  const canvas = document.getElementById('univ-weather-globe-canvas');
  if (!canvas || !document.body.contains(canvas)) {
    stopGlobeLoop();
    return;
  }

  const dtSec = globeState.lastTs ? Math.min(0.06, (ts - globeState.lastTs) / 1000) : 0.016;
  globeState.lastTs = ts;

  if (!globeState.isDragging) {
    if (globeState.targetLat !== null && globeState.targetLon !== null) {
      // Animación suave de vuelo hacia una ciudad
      let dLon = globeState.targetLon - globeState.rotLon;
      if (dLon > 180) dLon -= 360;
      if (dLon < -180) dLon += 360;
      const dLat = globeState.targetLat - globeState.rotLat;
      const dZoom = globeState.targetZoom !== null ? globeState.targetZoom - globeState.zoom : 0;

      const k = Math.min(1, dtSec * 6.5);
      globeState.rotLat = clampLat(globeState.rotLat + dLat * k);
      globeState.rotLon = normalizeLon(globeState.rotLon + dLon * k);
      if (globeState.targetZoom !== null) {
        globeState.zoom += dZoom * k;
      }

      if (Math.abs(dLat) < 0.08 && Math.abs(dLon) < 0.08 && Math.abs(dZoom) < 0.01) {
        globeState.rotLat = globeState.targetLat;
        globeState.rotLon = globeState.targetLon;
        if (globeState.targetZoom !== null) globeState.zoom = globeState.targetZoom;
        globeState.targetLat = null;
        globeState.targetLon = null;
        globeState.targetZoom = null;
      }
    } else {
      // Inercia tras soltar el ratón/dedo
      if (Math.abs(globeState.velLon) > 0.02 || Math.abs(globeState.velLat) > 0.02) {
        globeState.rotLon = normalizeLon(globeState.rotLon + globeState.velLon * dtSec * 60);
        globeState.rotLat = clampLat(globeState.rotLat + globeState.velLat * dtSec * 60);
        const damp = Math.pow(0.92, dtSec * 60);
        globeState.velLon *= damp;
        globeState.velLat *= damp;
      } else if (globeState.autoRotate && !globeState.panelOpen) {
        globeState.rotLon = normalizeLon(globeState.rotLon + dtSec * 2.8);
      } else if (globeState.autoRotate && globeState.zoom <= 1.15) {
        globeState.rotLon = normalizeLon(globeState.rotLon + dtSec * 1.4);
      }
    }
  }

  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(280, Math.floor(rect.width));
  const h = Math.max(320, Math.floor(rect.height));

  if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
  }

  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(dpr, dpr);
  if (!cachedPalette) cachedPalette = readGlobePalette();
  drawGlobeFrame(ctx, w, h, cachedPalette);
  ctx.restore();

  const coordsChip = document.getElementById('univ-globe-coords');
  if (coordsChip) {
    const latLabel = `${Math.abs(globeState.rotLat).toFixed(1)}°${globeState.rotLat >= 0 ? 'N' : 'S'}`;
    const lonLabel = `${Math.abs(globeState.rotLon).toFixed(1)}°${globeState.rotLon >= 0 ? 'E' : 'O'}`;
    coordsChip.textContent = `${latLabel} · ${lonLabel} · ${globeState.zoom.toFixed(2)}×`;
  }

  globeState.rafId = requestAnimationFrame(animateGlobe);
}

function stopGlobeLoop() {
  if (globeState.rafId) {
    cancelAnimationFrame(globeState.rafId);
    globeState.rafId = null;
  }
  if (globeState.clockTimer) {
    clearInterval(globeState.clockTimer);
    globeState.clockTimer = null;
  }
}

export function destroyWeatherGlobe() {
  stopGlobeLoop();
  if (globeState.searchTimer) {
    clearTimeout(globeState.searchTimer);
    globeState.searchTimer = null;
  }
  while (globeState.cleanupFns.length) {
    const fn = globeState.cleanupFns.pop();
    try { fn(); } catch { /* noop */ }
  }
  document.body.classList.remove('univ-globe-fullscreen-lock');
}

/* ==========================================
   Selección de Ciudad & Carga de Clima
   ========================================== */
function flyToCoords(lat, lon, targetZoom = 1.95) {
  globeState.velLat = 0;
  globeState.velLon = 0;
  globeState.targetLat = clampLat(lat);
  globeState.targetLon = normalizeLon(lon);
  globeState.targetZoom = Math.max(0.85, Math.min(6.0, targetZoom));
}

function updateLiveCityClock() {
  const data = globeState.weatherData;
  const city = globeState.selectedCity;
  const tz = data?.timezone || city?.tz || '';
  const offset = data?.utcOffsetSeconds || 0;
  const { time, date } = formatCityLocalTime(tz, offset, new Date());

  const tEl = document.getElementById('univ-wx-local-time');
  const dEl = document.getElementById('univ-wx-local-date');
  if (tEl) tEl.textContent = time;
  if (dEl) dEl.textContent = date;
}

function renderWeatherCardInnerHTML() {
  const city = globeState.selectedCity;
  const data = globeState.weatherData;
  const unit = globeState.tempUnit;

  if (!city) {
    return `<div class="univ-wx-empty">Selecciona o busca una ciudad en el globo para ver su clima y hora local.</div>`;
  }

  const tz = data?.timezone || city.tz || '';
  const { time, date } = formatCityLocalTime(tz, data?.utcOffsetSeconds || 0, new Date());
  const cur = data?.current;
  const meta = cur ? getWeatherMeta(cur.weatherCode, cur.isDay) : null;

  const daily = data?.daily || [];
  const globalMin = daily.length ? Math.min(...daily.map(d => d.minC ?? 0)) : 0;
  const globalMax = daily.length ? Math.max(...daily.map(d => d.maxC ?? 10)) : 10;
  const span = Math.max(1, globalMax - globalMin);

  return `
    <div class="univ-wx-head">
      <div class="univ-wx-title-wrap">
        <div class="univ-wx-location-line">
          ${icon('mapPin')}
          <strong class="univ-wx-city">${escapeHTML(city.name)}</strong>
        </div>
        <div class="univ-wx-sub mono">
          ${escapeHTML(city.country || '')}${city.admin ? ` · ${escapeHTML(city.admin)}` : ''} · ${city.lat.toFixed(2)}°, ${city.lon.toFixed(2)}°
        </div>
      </div>
      <div class="univ-wx-head-btns">
        <button type="button" class="univ-wx-unit-btn mono" id="btn-wx-unit" title="Cambiar °C / °F">°${unit}</button>
        <button type="button" class="univ-wx-close-btn" id="btn-wx-close" title="Ocultar panel" aria-label="Ocultar panel">
          ${icon('close')}
        </button>
      </div>
    </div>

    <!-- Reloj Local en Vivo -->
    <div class="univ-wx-clock-row">
      <div>
        <div class="univ-wx-clock mono" id="univ-wx-local-time">${escapeHTML(time)}</div>
        <div class="univ-wx-date mono" id="univ-wx-local-date">${escapeHTML(date)}</div>
      </div>
      <span class="badge ${cur?.isDay ? 'badge-silver' : 'badge-warning'} mono">
        ${cur ? (cur.isDay ? 'DÍA' : 'NOCHE') : escapeHTML(tz.split('/').pop() || 'UTC')}
      </span>
    </div>

    ${globeState.weatherLoading ? `
      <div class="univ-wx-loading mono">
        <span>CONECTANDO CON OPEN-METEO...</span>
      </div>
    ` : globeState.weatherError ? `
      <div class="univ-wx-empty">
        <p>${escapeHTML(globeState.weatherError)}</p>
        <button type="button" class="btn btn-secondary" id="btn-wx-retry" style="margin-top:8px;">${icon('refresh')} Reintentar</button>
      </div>
    ` : cur ? `
      <!-- Condición Actual -->
      <div class="univ-wx-current">
        <div class="univ-wx-temp-block">
          <span class="univ-wx-hero-icon ${meta?.tone === 'sun' ? 'is-sun' : meta?.tone === 'rain' ? 'is-rain' : ''}">
            ${icon(meta?.icon || 'cloud')}
          </span>
          <span class="univ-wx-temp mono">${formatTemp(cur.tempC, unit, false)}<small>°${unit}</small></span>
        </div>
        <div class="univ-wx-cond-meta">
          <strong>${escapeHTML(meta?.label || '—')}</strong>
          <span class="mono">Sensación ${formatTemp(cur.feelsLikeC, unit)}</span>
        </div>
      </div>

      <!-- Métricas Rápidas -->
      <div class="univ-wx-metrics mono">
        <div>
          <span>Humedad</span>
          <strong>${cur.humidity != null ? `${Math.round(cur.humidity)}%` : '—'}</strong>
        </div>
        <div>
          <span>Viento</span>
          <strong>${cur.windKmH != null ? `${Math.round(cur.windKmH)} km/h` : '—'}</strong>
        </div>
        <div>
          <span>Presión</span>
          <strong>${cur.pressureHpa != null ? `${Math.round(cur.pressureHpa)} hPa` : '—'}</strong>
        </div>
        <div>
          <span>Nubes</span>
          <strong>${cur.cloudCover != null ? `${Math.round(cur.cloudCover)}%` : '—'}</strong>
        </div>
      </div>

      <!-- Pronóstico Próximas 12 Horas -->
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

      <!-- Pronóstico 7 Días -->
      <div class="univ-wx-section">
        <div class="univ-wx-sec-title mono">PRONÓSTICO 7 DÍAS</div>
        <div class="univ-wx-daily-list">
          ${daily.map((d, idx) => {
            const dm = getWeatherMeta(d.weatherCode, 1);
            const dtObj = new Date(`${d.date}T12:00:00Z`);
            const dayName = idx === 0 ? 'Hoy' : WEEKDAYS_SHORT[dtObj.getUTCDay()];
            const leftPct = Math.max(0, ((d.minC - globalMin) / span) * 100);
            const widthPct = Math.max(8, ((d.maxC - d.minC) / span) * 100);
            return `
              <div class="univ-wx-day-row">
                <span class="univ-wx-day-name mono">${dayName}</span>
                <span class="univ-wx-mini-ico ${dm.tone === 'sun' ? 'is-sun' : dm.tone === 'rain' ? 'is-rain' : ''}" title="${escapeHTML(dm.label)}">${icon(dm.icon)}</span>
                <span class="univ-wx-day-rain mono">${d.precipProb > 0 ? `${d.precipProb}%` : ''}</span>
                <span class="univ-wx-day-min mono">${formatTemp(d.minC, unit, false)}</span>
                <div class="univ-wx-range-track">
                  <span class="univ-wx-range-fill" style="left:${leftPct.toFixed(1)}%;width:${widthPct.toFixed(1)}%;"></span>
                </div>
                <span class="univ-wx-day-max mono">${formatTemp(d.maxC, unit, false)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>
    ` : ''}
  `;
}

function updateWeatherCardDOM(root) {
  const card = root.querySelector('#univ-wx-card');
  if (!card) return;
  card.classList.toggle('is-hidden', !globeState.panelOpen);
  card.innerHTML = renderWeatherCardInnerHTML();

  const toggleBtn = root.querySelector('#btn-wx-reopen');
  if (toggleBtn) {
    toggleBtn.classList.toggle('is-visible', !globeState.panelOpen);
  }

  bindWeatherCardButtons(root);
}

function bindWeatherCardButtons(root) {
  root.querySelector('#btn-wx-close')?.addEventListener('click', () => {
    globeState.panelOpen = false;
    updateWeatherCardDOM(root);
  });

  root.querySelector('#btn-wx-unit')?.addEventListener('click', () => {
    globeState.tempUnit = globeState.tempUnit === 'C' ? 'F' : 'C';
    updateWeatherCardDOM(root);
  });

  root.querySelector('#btn-wx-retry')?.addEventListener('click', () => {
    if (globeState.selectedCity) {
      selectCityAndLoadWeather(root, globeState.selectedCity, { force: true, fly: false });
    }
  });
}

async function selectCityAndLoadWeather(root, city, { fly = true, zoom = 2.05, force = false } = {}) {
  globeState.selectedCity = city;
  globeState.panelOpen = true;
  if (city.isTemp) {
    globeState.tempPin = city;
  } else {
    globeState.tempPin = null;
    if (city.isCustom && !globeState.customCities.some(c => c.id === city.id)) {
      globeState.customCities.push(city);
      if (globeState.customCities.length > 8) globeState.customCities.shift();
    }
  }

  if (fly) {
    flyToCoords(city.lat, city.lon, Math.max(globeState.zoom, zoom));
  }

  globeState.weatherLoading = true;
  globeState.weatherError = null;
  updateWeatherCardDOM(root);

  try {
    const data = await fetchWeatherByCoords(city.lat, city.lon, force);
    if (globeState.selectedCity?.id === city.id) {
      globeState.weatherData = data;
      globeState.weatherLoading = false;
      updateWeatherCardDOM(root);
    }
  } catch {
    if (globeState.selectedCity?.id === city.id) {
      globeState.weatherLoading = false;
      globeState.weatherError = 'No se pudo consultar el clima en Open-Meteo. Verifica tu conexión.';
      updateWeatherCardDOM(root);
    }
  }
}

/* ==========================================
   HTML y Eventos del Globo Gigante
   ========================================== */
export function renderWeatherGlobeHTML() {
  const quickCities = [
    FEATURED_CITIES[0], // Caracas
    FEATURED_CITIES[10], // Nueva York
    FEATURED_CITIES[16], // Madrid
    FEATURED_CITIES[18], // Londres
    FEATURED_CITIES[37], // Tokio
    FEATURED_CITIES[38]  // Sídney
  ];

  return `
    <div class="univ-globe-stage ${globeState.isFullscreen ? 'is-fullscreen' : ''}" id="univ-globe-stage">
      <canvas id="univ-weather-globe-canvas" aria-label="Globo terráqueo 3D interactivo de clima mundial"></canvas>

      <!-- Barra flotante superior izquierda: Buscador de ciudades + chips rápidos -->
      <div class="univ-globe-top-left">
        <div class="univ-globe-search-wrap">
          <div class="univ-globe-search-box">
            ${icon('search')}
            <input
              type="search"
              id="univ-globe-search"
              class="univ-globe-search-input"
              placeholder="Buscar cualquier ciudad del mundo..."
              autocomplete="off"
            />
          </div>
          <div class="univ-globe-search-results" id="univ-globe-search-results"></div>
        </div>

        <div class="univ-globe-quick-chips">
          ${quickCities.map(c => `
            <button type="button" class="univ-globe-chip mono" data-quick-city="${c.id}">
              ${escapeHTML(c.name)}
            </button>
          `).join('')}
        </div>
      </div>

      <!-- Barra flotante superior derecha: Capas, Zoom & Pantalla Completa -->
      <div class="univ-globe-controls">
        <button type="button" class="univ-globe-ctrl-btn mono ${globeState.isFullscreen ? 'active' : ''}" id="btn-globe-fullscreen" title="Pantalla completa" aria-label="Pantalla completa">
          ${globeState.isFullscreen ? icon('minimize') : icon('maximize')}
        </button>
        <button type="button" class="univ-globe-ctrl-btn mono" id="btn-globe-zoom-in" title="Acercar" aria-label="Acercar">+</button>
        <button type="button" class="univ-globe-ctrl-btn mono" id="btn-globe-zoom-out" title="Alejar" aria-label="Alejar">−</button>
        <button type="button" class="univ-globe-ctrl-btn mono" id="btn-globe-reset" title="Vista global" aria-label="Vista global">RST</button>
        <button type="button" class="univ-globe-ctrl-btn mono ${globeState.showTerminator ? 'active' : ''}" id="btn-globe-terminator" title="Ciclo día / noche real">
          ${icon('sun')}
        </button>
        <button type="button" class="univ-globe-ctrl-btn mono ${globeState.autoRotate ? 'active' : ''}" id="btn-globe-autorotate" title="Auto-rotación">
          ${icon('refresh')}
        </button>
      </div>

      <!-- Botón para reabrir panel si el usuario lo ocultó -->
      <button type="button" class="univ-wx-reopen-btn mono ${!globeState.panelOpen ? 'is-visible' : ''}" id="btn-wx-reopen">
        ${icon('cloudSun')} Clima & Hora
      </button>

      <!-- Tarjeta flotante de clima, hora local y pronóstico -->
      <aside class="univ-wx-card ${!globeState.panelOpen ? 'is-hidden' : ''}" id="univ-wx-card" aria-label="Clima y pronóstico de la ciudad seleccionada">
        ${renderWeatherCardInnerHTML()}
      </aside>

      <!-- Telemetría inferior de coordenadas del centro del globo -->
      <div class="univ-globe-bottom-hud mono">
        <span id="univ-globe-coords">16.0°N · 55.0°O · 1.00×</span>
        <span class="univ-globe-hint">Arrastra para rotar · Pellizca/Rueda para zoom · Toca una ciudad o punto</span>
      </div>
    </div>
  `;
}

export function mountWeatherGlobe(root) {
  destroyWeatherGlobe();
  cachedPalette = readGlobePalette();

  const stage = root.querySelector('#univ-globe-stage');
  const canvas = root.querySelector('#univ-weather-globe-canvas');
  if (!stage || !canvas) return;

  // Escuchar cambios de tema (Oscuro <-> Claro)
  const onThemeChange = () => {
    cachedPalette = readGlobePalette();
  };
  window.addEventListener('darkness:theme-changed', onThemeChange);
  globeState.cleanupFns.push(() => window.removeEventListener('darkness:theme-changed', onThemeChange));

  // Salir de pantalla completa con Escape
  const onKeyDown = (e) => {
    if (e.key === 'Escape' && globeState.isFullscreen) {
      globeState.isFullscreen = false;
      stage.classList.remove('is-fullscreen');
      document.body.classList.remove('univ-globe-fullscreen-lock');
      const fsBtn = root.querySelector('#btn-globe-fullscreen');
      if (fsBtn) {
        fsBtn.classList.remove('active');
        fsBtn.innerHTML = icon('maximize');
      }
    }
  };
  document.addEventListener('keydown', onKeyDown);
  globeState.cleanupFns.push(() => document.removeEventListener('keydown', onKeyDown));

  // Búsqueda de ciudades con Open-Meteo Geocoding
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
    if (globeState.searchTimer) clearTimeout(globeState.searchTimer);
    if (q.trim().length < 2) {
      hideResults();
      return;
    }

    globeState.searchTimer = setTimeout(async () => {
      try {
        const list = await searchCities(q);
        globeState.searchResults = list;
        if (!resultsBox) return;
        if (!list.length) {
          resultsBox.innerHTML = `<div class="univ-globe-search-empty">Sin ciudades encontradas para "${escapeHTML(q)}"</div>`;
          resultsBox.classList.add('open');
          return;
        }
        resultsBox.innerHTML = list.map((c, idx) => `
          <button type="button" class="univ-globe-search-item" data-geo-idx="${idx}">
            ${icon('mapPin')}
            <span>
              <strong>${escapeHTML(c.name)}</strong>
              <small>${escapeHTML([c.admin, c.country].filter(Boolean).join(', '))}</small>
            </span>
          </button>
        `).join('');
        resultsBox.classList.add('open');

        resultsBox.querySelectorAll('[data-geo-idx]').forEach(btn => {
          btn.addEventListener('click', () => {
            const chosen = globeState.searchResults[Number(btn.dataset.geoIdx)];
            if (!chosen) return;
            hideResults();
            if (searchInput) searchInput.value = '';
            selectCityAndLoadWeather(root, chosen, { fly: true, zoom: 2.85 });
          });
        });
      } catch {
        hideResults();
      }
    }, 280);
  });

  // Cerrar resultados al hacer clic fuera
  const onDocClick = (e) => {
    if (!root.querySelector('.univ-globe-search-wrap')?.contains(e.target)) {
      hideResults();
    }
  };
  document.addEventListener('click', onDocClick);
  globeState.cleanupFns.push(() => document.removeEventListener('click', onDocClick));

  // Chips rápidos de ciudades
  root.querySelectorAll('[data-quick-city]').forEach(btn => {
    btn.addEventListener('click', () => {
      const city = FEATURED_CITIES.find(c => c.id === btn.dataset.quickCity);
      if (city) {
        selectCityAndLoadWeather(root, city, { fly: true, zoom: 2.15 });
      }
    });
  });

  // Controles de cámara y capas
  root.querySelector('#btn-globe-fullscreen')?.addEventListener('click', (e) => {
    globeState.isFullscreen = !globeState.isFullscreen;
    stage.classList.toggle('is-fullscreen', globeState.isFullscreen);
    document.body.classList.toggle('univ-globe-fullscreen-lock', globeState.isFullscreen);
    e.currentTarget.classList.toggle('active', globeState.isFullscreen);
    e.currentTarget.innerHTML = globeState.isFullscreen ? icon('minimize') : icon('maximize');
  });

  root.querySelector('#btn-globe-zoom-in')?.addEventListener('click', () => {
    globeState.targetZoom = null;
    globeState.zoom = Math.min(6.0, globeState.zoom * 1.28);
  });

  root.querySelector('#btn-globe-zoom-out')?.addEventListener('click', () => {
    globeState.targetZoom = null;
    globeState.zoom = Math.max(0.85, globeState.zoom / 1.28);
  });

  root.querySelector('#btn-globe-reset')?.addEventListener('click', () => {
    globeState.targetZoom = 1.0;
    globeState.targetLat = 16;
    globeState.targetLon = globeState.selectedCity ? globeState.selectedCity.lon : -55;
  });

  root.querySelector('#btn-globe-terminator')?.addEventListener('click', (e) => {
    globeState.showTerminator = !globeState.showTerminator;
    e.currentTarget.classList.toggle('active', globeState.showTerminator);
  });

  root.querySelector('#btn-globe-autorotate')?.addEventListener('click', (e) => {
    globeState.autoRotate = !globeState.autoRotate;
    e.currentTarget.classList.toggle('active', globeState.autoRotate);
  });

  root.querySelector('#btn-wx-reopen')?.addEventListener('click', () => {
    globeState.panelOpen = true;
    updateWeatherCardDOM(root);
  });

  bindWeatherCardButtons(root);

  // Interacciones del globo (Mouse Drag, Touch Drag, Pinch-to-Zoom, Wheel, Tap en ciudad/punto)
  const findPinAt = (clientX, clientY) => {
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = null;
    let bestD = Infinity;
    for (let i = 0; i < globeState.projectedPins.length; i++) {
      const p = globeState.projectedPins[i];
      const d = Math.hypot(x - p.sx, y - p.sy);
      if (d <= p.hitRadius && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    return best;
  };

  canvas.addEventListener('pointerdown', (e) => {
    globeState.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    canvas.setPointerCapture?.(e.pointerId);
    globeState.targetLat = null;
    globeState.targetLon = null;
    globeState.targetZoom = null;

    if (globeState.activePointers.size === 1) {
      globeState.isDragging = true;
      globeState.dragMoved = false;
      globeState.dragStartX = e.clientX;
      globeState.dragStartY = e.clientY;
      globeState.lastPointerX = e.clientX;
      globeState.lastPointerY = e.clientY;
      globeState.velLat = 0;
      globeState.velLon = 0;
      globeState.lastPinchDist = null;
    } else if (globeState.activePointers.size === 2) {
      const pts = Array.from(globeState.activePointers.values());
      globeState.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      globeState.dragMoved = true;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (globeState.activePointers.has(e.pointerId)) {
      globeState.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (globeState.activePointers.size === 2) {
      const pts = Array.from(globeState.activePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (globeState.lastPinchDist && dist > 10) {
        const ratio = dist / globeState.lastPinchDist;
        globeState.zoom = Math.max(0.85, Math.min(6.0, globeState.zoom * ratio));
      }
      globeState.lastPinchDist = dist;
      return;
    }

    if (globeState.isDragging && globeState.activePointers.size === 1) {
      const dx = e.clientX - globeState.lastPointerX;
      const dy = e.clientY - globeState.lastPointerY;
      if (Math.hypot(e.clientX - globeState.dragStartX, e.clientY - globeState.dragStartY) > 4) {
        globeState.dragMoved = true;
      }

      const sensitivity = 0.28 / Math.pow(globeState.zoom, 0.85);
      const dLon = -dx * sensitivity;
      const dLat = dy * sensitivity;
      globeState.rotLon = normalizeLon(globeState.rotLon + dLon);
      globeState.rotLat = clampLat(globeState.rotLat + dLat);
      globeState.velLon = dLon * 0.7;
      globeState.velLat = dLat * 0.7;
      globeState.lastPointerX = e.clientX;
      globeState.lastPointerY = e.clientY;
      return;
    }

    const hit = findPinAt(e.clientX, e.clientY);
    globeState.hoveredCityId = hit ? hit.city.id : null;
    canvas.style.cursor = hit ? 'pointer' : 'grab';
  });

  const releasePointer = (e) => {
    const wasClick = globeState.isDragging && !globeState.dragMoved && globeState.activePointers.size <= 1;
    globeState.activePointers.delete(e.pointerId);
    canvas.releasePointerCapture?.(e.pointerId);
    if (globeState.activePointers.size < 2) {
      globeState.lastPinchDist = null;
    }
    if (globeState.activePointers.size === 0) {
      globeState.isDragging = false;
    }

    if (wasClick) {
      const pinHit = findPinAt(e.clientX, e.clientY);
      if (pinHit) {
        selectCityAndLoadWeather(root, pinHit.city, { fly: true, zoom: Math.max(2.1, globeState.zoom) });
        return;
      }

      // Permitir hacer clic en cualquier punto del globo y resolver su nombre real (sin dejar "Punto ...")
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const R = Math.min(rect.width, rect.height) * 0.455 * globeState.zoom;
      const geo = unprojectSphere(x, y, rect.width * 0.5, rect.height * 0.5, R);
      if (geo) {
        const latTag = `${Math.abs(geo.lat).toFixed(2)}°${geo.lat >= 0 ? 'N' : 'S'}`;
        const lonTag = `${Math.abs(geo.lon).toFixed(2)}°${geo.lon >= 0 ? 'E' : 'O'}`;
        const tempId = `spot-${geo.lat.toFixed(2)}-${geo.lon.toFixed(2)}`;
        const spot = {
          id: tempId,
          name: `${latTag}, ${lonTag}`,
          country: 'Consultando ubicación...',
          lat: geo.lat,
          lon: geo.lon,
          isTemp: true
        };
        selectCityAndLoadWeather(root, spot, { fly: true, zoom: Math.max(1.85, globeState.zoom) });
        reverseGeocodeCoords(geo.lat, geo.lon).then(place => {
          if (globeState.selectedCity?.id !== tempId) return;
          const updated = {
            ...spot,
            name: place.name,
            admin: place.admin || '',
            country: place.country || ''
          };
          globeState.selectedCity = updated;
          globeState.tempPin = updated;
          updateWeatherCardDOM(root);
        });
      }
    }
  };

  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', (e) => {
    globeState.activePointers.delete(e.pointerId);
    globeState.isDragging = false;
    globeState.lastPinchDist = null;
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    globeState.targetZoom = null;
    const factor = e.deltaY > 0 ? 0.88 : 1.14;
    globeState.zoom = Math.max(0.85, Math.min(6.0, globeState.zoom * factor));
  }, { passive: false });

  // Cargar geometría mundial TopoJSON (continentes y fronteras)
  if (!globeState.worldRings && !globeState.geoLoading) {
    globeState.geoLoading = true;
    loadWorldGlobeGeometry()
      .then(rings => {
        globeState.worldRings = rings;
        globeState.geoLoading = false;
      })
      .catch(() => {
        globeState.geoLoading = false;
        globeState.geoError = true;
        showToast('No se pudo descargar el mapa vectorial del globo.');
      });
  }

  // Cargar clima inicial de la ciudad seleccionada sin bloquear el render del globo
  if (globeState.selectedCity) {
    selectCityAndLoadWeather(root, globeState.selectedCity, { fly: false, force: false });
  }

  // Reloj en vivo ticking cada segundo
  globeState.clockTimer = setInterval(updateLiveCityClock, 1000);

  // Iniciar animación del globo 3D
  globeState.lastTs = 0;
  globeState.rafId = requestAnimationFrame(animateGlobe);
}
