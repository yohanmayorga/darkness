/**
 * Servicio Aeroespacial de Darkness — Módulo Universe.
 * Fuentes actuales:
 *  - NASA NeoWs (Near Earth Object Web Service — api.nasa.gov/neo/rest/v1)
 *  - Motor Kepleriano 3D local (Ecuación de Kepler + Efemérides JPL Standish para planetas interiores)
 *
 * Diseñado como hub extensible para incorporar futuras APIs espaciales (DONKI, APOD, EONET, ISS, etc.).
 */

const NASA_NEO_BASE = 'https://api.nasa.gov/neo/rest/v1';
const NASA_KEY_STORAGE = 'darkness_nasa_api_key';
const CACHE_PREFIX = 'darkness_univ_v1_';

const TTL_FEED_MS = 2 * 60 * 60 * 1000;        // 2 horas para el feed diario de NEOs
const TTL_ORBIT_DETAIL_MS = 14 * 24 * 60 * 60 * 1000; // 14 días para elementos orbitales individuales

export const AU_IN_KM = 149597870.7;
export const LD_IN_KM = 384400.0;
export const AU_IN_LD = AU_IN_KM / LD_IN_KM;
const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const GAUSS_K_DEG_PER_DAY = 0.9856076686; // Constante gravitacional gaussiana en grados/día

/* ==========================================
   Gestión de API Key de la NASA
   ========================================== */
export function getNasaApiKey() {
  try {
    const custom = (localStorage.getItem(NASA_KEY_STORAGE) || '').trim();
    return custom || 'DEMO_KEY';
  } catch {
    return 'DEMO_KEY';
  }
}

export function hasCustomNasaApiKey() {
  const key = getNasaApiKey();
  return Boolean(key && key !== 'DEMO_KEY');
}

export function setNasaApiKey(rawKey) {
  const clean = String(rawKey || '').trim();
  try {
    if (!clean || clean === 'DEMO_KEY') {
      localStorage.removeItem(NASA_KEY_STORAGE);
    } else {
      localStorage.setItem(NASA_KEY_STORAGE, clean);
    }
  } catch {
    // noop
  }
  return getNasaApiKey();
}

/* ==========================================
   Caché en localStorage con fallback resiliente
   ========================================== */
function readCache(key, ignoreExpiry = false) {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (!ignoreExpiry && parsed.expiresAt && Date.now() > parsed.expiresAt) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(key, data, ttlMs) {
  const payload = {
    data,
    fetchedAt: Date.now(),
    expiresAt: Date.now() + ttlMs
  };
  try {
    localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(payload));
  } catch {
    try {
      clearUniverseCache();
      localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(payload));
    } catch {
      // Ignorar si la cuota de almacenamiento está saturada
    }
  }
}

export function clearUniverseCache() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
    }
    keys.forEach(k => localStorage.removeItem(k));
  } catch {
    // noop
  }
}

/* ==========================================
   Conversión Temporal y Efemérides Planetarias JPL
   ========================================== */

/**
 * Convierte Date o timestamp ms a Día Juliano (JD).
 * J2000.0 (2000-01-01T12:00:00Z) = 2451545.0
 */
export function dateToJulianDay(dateInput = new Date()) {
  const ms = dateInput instanceof Date ? dateInput.getTime() : Number(dateInput);
  return ms / 86400000 + 2440587.5;
}

export function julianDayToDate(jd) {
  return new Date((Number(jd) - 2440587.5) * 86400000);
}

/**
 * Elementos keplerianos J2000 + tasas seculares por siglo juliano (Standish / NASA JPL)
 * para los planetas del Sistema Solar Interior.
 */
export const INNER_PLANETS = [
  {
    id: 'mercury',
    name: 'Mercurio',
    code: 'MER',
    colorVar: '--univ-mercury',
    radiusPx: 3.2,
    a0: 0.38709927, aDot: 0.00000037,
    e0: 0.20563593, eDot: 0.00001906,
    i0: 7.00497902, iDot: -0.00594749,
    L0: 252.25032350, LDot: 149472.67411175,
    wBar0: 77.45779628, wBarDot: 0.16047689,
    node0: 48.33076593, nodeDot: -0.12534081
  },
  {
    id: 'venus',
    name: 'Venus',
    code: 'VEN',
    colorVar: '--univ-venus',
    radiusPx: 4.1,
    a0: 0.72333566, aDot: 0.00000390,
    e0: 0.00677672, eDot: -0.00004107,
    i0: 3.39467605, iDot: -0.00078890,
    L0: 181.97909950, LDot: 58517.81538729,
    wBar0: 131.60246718, wBarDot: 0.00268329,
    node0: 76.67984255, nodeDot: -0.27769418
  },
  {
    id: 'earth',
    name: 'Tierra',
    code: 'TER',
    colorVar: '--univ-earth',
    orbitColorVar: '--univ-earth-orbit',
    radiusPx: 4.8,
    a0: 1.00000261, aDot: 0.00000562,
    e0: 0.01671123, eDot: -0.00004392,
    i0: -0.00001531, iDot: -0.01294668,
    L0: 100.46457166, LDot: 35999.37244981,
    wBar0: 102.93768193, wBarDot: 0.32327364,
    node0: 0.0, nodeDot: 0.0
  },
  {
    id: 'mars',
    name: 'Marte',
    code: 'MAR',
    colorVar: '--univ-mars',
    radiusPx: 3.8,
    a0: 1.52371034, aDot: 0.00001847,
    e0: 0.09339410, eDot: 0.00007882,
    i0: 1.84969142, iDot: -0.00813131,
    L0: -4.55343205, LDot: 19140.30268499,
    wBar0: -23.94362959, wBarDot: 0.44441088,
    node0: 49.55953891, nodeDot: -0.29257343
  }
];

function normalizeAngleDeg(deg) {
  let a = deg % 360;
  if (a < 0) a += 360;
  return a;
}

/**
 * Obtiene elementos keplerianos osculantes para un planeta interior en el Día Juliano dado.
 */
export function getPlanetElementsAtJD(planet, jd) {
  const T = (jd - 2451545.0) / 36525.0;
  const a = planet.a0 + planet.aDot * T;
  const e = Math.max(0, Math.min(0.99, planet.e0 + planet.eDot * T));
  const i = planet.i0 + planet.iDot * T;
  const L = planet.L0 + planet.LDot * T;
  const wBar = planet.wBar0 + planet.wBarDot * T;
  const node = planet.node0 + planet.nodeDot * T;
  const periArg = wBar - node;
  const meanAnomaly = normalizeAngleDeg(L - wBar);

  return {
    a,
    e,
    i,
    node,
    periArg,
    meanAnomaly,
    epochJD: jd,
    meanMotionDegPerDay: GAUSS_K_DEG_PER_DAY / Math.pow(a, 1.5)
  };
}

/**
 * Resuelve la Ecuación de Kepler M = E - e * sin(E) con Newton-Raphson.
 * @param {number} meanAnomalyRad en radianes
 * @param {number} e excentricidad (0 <= e < 1)
 * @returns {number} anomalía excéntrica E en radianes
 */
export function solveKeplerElliptic(meanAnomalyRad, e) {
  let M = meanAnomalyRad % (2 * Math.PI);
  if (M > Math.PI) M -= 2 * Math.PI;
  if (M < -Math.PI) M += 2 * Math.PI;

  let E = e > 0.8 ? Math.PI : M + e * Math.sin(M);
  for (let iter = 0; iter < 10; iter++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const dE = f / (fp || 1e-9);
    E -= dE;
    if (Math.abs(dE) < 1e-11) break;
  }
  return E;
}

/**
 * Transforma coordenadas en el plano orbital (xOrb, yOrb) a heliocéntricas eclípticas 3D (x, y, z) en AU.
 */
function orbitalPlaneToEcliptic3D(xOrb, yOrb, iDeg, nodeDeg, periArgDeg) {
  const i = iDeg * DEG2RAD;
  const O = nodeDeg * DEG2RAD;
  const w = periArgDeg * DEG2RAD;

  const cosO = Math.cos(O);
  const sinO = Math.sin(O);
  const cosw = Math.cos(w);
  const sinw = Math.sin(w);
  const cosi = Math.cos(i);
  const sini = Math.sin(i);

  const P1 = cosO * cosw - sinO * sinw * cosi;
  const P2 = sinO * cosw + cosO * sinw * cosi;
  const P3 = sinw * sini;

  const Q1 = -cosO * sinw - sinO * cosw * cosi;
  const Q2 = -sinO * sinw + cosO * cosw * cosi;
  const Q3 = cosw * sini;

  return {
    x: P1 * xOrb + Q1 * yOrb,
    y: P2 * xOrb + Q2 * yOrb,
    z: P3 * xOrb + Q3 * yOrb
  };
}

/**
 * Calcula la posición heliocéntrica eclíptica 3D (x, y, z) en AU para un conjunto de elementos orbitales en un JD dado.
 */
export function computeHeliocentricPosition(elements, jd) {
  if (!elements || !(elements.a > 0)) {
    return { x: 0, y: 0, z: 0, r: 0, trueAnomalyDeg: 0 };
  }
  const a = Number(elements.a);
  const e = Math.max(0, Math.min(0.995, Number(elements.e) || 0));
  const epochJD = Number(elements.epochJD) || 2451545.0;
  const nDeg = Number(elements.meanMotionDegPerDay) || (GAUSS_K_DEG_PER_DAY / Math.pow(a, 1.5));
  const dtDays = jd - epochJD;

  const currentMDeg = normalizeAngleDeg((Number(elements.meanAnomaly) || 0) + nDeg * dtDays);
  const E = solveKeplerElliptic(currentMDeg * DEG2RAD, e);

  const cosE = Math.cos(E);
  const sinE = Math.sin(E);
  const sqrtOneMinusE2 = Math.sqrt(Math.max(0, 1 - e * e));

  const xOrb = a * (cosE - e);
  const yOrb = a * sqrtOneMinusE2 * sinE;
  const r = a * (1 - e * cosE);
  const trueAnomalyDeg = normalizeAngleDeg(Math.atan2(yOrb, xOrb) * RAD2DEG);

  const pos = orbitalPlaneToEcliptic3D(
    xOrb,
    yOrb,
    Number(elements.i) || 0,
    Number(elements.node) || 0,
    Number(elements.periArg) || 0
  );

  return {
    x: pos.x,
    y: pos.y,
    z: pos.z,
    r,
    trueAnomalyDeg
  };
}

/**
 * Genera puntos 3D a lo largo de toda la elipse orbital para renderizado fluido en Canvas.
 */
export function sampleOrbitPoints3D(elements, segments = 108) {
  if (!elements || !(elements.a > 0)) return [];
  const a = Number(elements.a);
  const e = Math.max(0, Math.min(0.995, Number(elements.e) || 0));
  const iDeg = Number(elements.i) || 0;
  const nodeDeg = Number(elements.node) || 0;
  const periArgDeg = Number(elements.periArg) || 0;
  const sqrtOneMinusE2 = Math.sqrt(Math.max(0, 1 - e * e));

  const pts = [];
  for (let s = 0; s <= segments; s++) {
    const E = (s / segments) * Math.PI * 2;
    const xOrb = a * (Math.cos(E) - e);
    const yOrb = a * sqrtOneMinusE2 * Math.sin(E);
    pts.push(orbitalPlaneToEcliptic3D(xOrb, yOrb, iDeg, nodeDeg, periArgDeg));
  }
  return pts;
}

export function getEarthPositionAtJD(jd) {
  const earthDef = INNER_PLANETS[2];
  const el = getPlanetElementsAtJD(earthDef, jd);
  return computeHeliocentricPosition(el, jd);
}

/* ==========================================
   Normalización y Estimación de Respaldo para NEOs
   ========================================== */

const ORBIT_CLASS_LABELS = {
  APO: { name: 'Apolo (Apollo)', desc: 'Cruza la órbita terrestre con semieje mayor > 1.0 AU' },
  AMO: { name: 'Amor', desc: 'Se aproxima desde el exterior sin cruzar la órbita de la Tierra' },
  ATE: { name: 'Atón (Aten)', desc: 'Cruza la órbita terrestre pero permanece mayormente en el interior (< 1.0 AU)' },
  IEO: { name: 'Atira (Interior)', desc: 'Órbita contenida completamente dentro de la órbita de la Tierra' }
};

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || 'neo');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function parseOrbitalDataFromJPL(orbitalData) {
  if (!orbitalData || !orbitalData.semi_major_axis) return null;
  const a = Number(orbitalData.semi_major_axis);
  if (!(a > 0)) return null;
  const e = Number(orbitalData.eccentricity) || 0;
  const i = Number(orbitalData.inclination) || 0;
  const node = Number(orbitalData.ascending_node_longitude) || 0;
  const periArg = Number(orbitalData.perihelion_argument) || 0;
  const meanAnomaly = Number(orbitalData.mean_anomaly) || 0;
  const epochJD = Number(orbitalData.epoch_osculation) || 2460600.5;
  const meanMotionDegPerDay = Number(orbitalData.mean_motion) || (GAUSS_K_DEG_PER_DAY / Math.pow(a, 1.5));
  const periodDays = Number(orbitalData.orbital_period) || (360 / meanMotionDegPerDay);
  const moidAU = orbitalData.minimum_orbit_intersection != null
    ? Number(orbitalData.minimum_orbit_intersection)
    : null;
  const qPeri = Number(orbitalData.perihelion_distance) || (a * (1 - e));
  const QAphe = Number(orbitalData.aphelion_distance) || (a * (1 + e));
  const classCode = (orbitalData.orbit_class?.orbit_class_type || '').toUpperCase();
  const classMeta = ORBIT_CLASS_LABELS[classCode] || {
    name: classCode || 'NEO Heliocéntrico',
    desc: orbitalData.orbit_class?.orbit_class_description || 'Objeto cercano a la Tierra monitoreado por JPL/CNEOS'
  };

  return {
    a,
    e,
    i,
    node,
    periArg,
    meanAnomaly,
    epochJD,
    meanMotionDegPerDay,
    periodDays,
    moidAU,
    perihelionAU: qPeri,
    aphelionAU: QAphe,
    orbitId: orbitalData.orbit_id || '—',
    determinationDate: orbitalData.orbit_determination_date || '',
    classCode: classCode || 'NEO',
    className: classMeta.name,
    classDesc: classMeta.desc,
    source: 'jpl'
  };
}

/**
 * Si el feed resumido de la NASA no incluye orbital_data para un objeto antes de pedir su ficha individual,
 * construye una órbita kepleriana aproximada físicamente consistente que sitúa al asteroide a su distancia
 * real de la Tierra en el instante del máximo acercamiento.
 */
function synthesizeApproximateElements(rawNeo, approach) {
  const seed = hashSeed(rawNeo.id || rawNeo.name);
  const approachMs = Number(approach?.epoch_date_close_approach)
    || (approach?.close_approach_date ? Date.parse(`${approach.close_approach_date}T12:00:00Z`) : Date.now());
  const approachJD = dateToJulianDay(approachMs);
  const earthAtApproach = getEarthPositionAtJD(approachJD);
  const earthLonDeg = normalizeAngleDeg(Math.atan2(earthAtApproach.y, earthAtApproach.x) * RAD2DEG);

  const velKmS = Number(approach?.relative_velocity?.kilometers_per_second) || 14;
  const missAU = Number(approach?.miss_distance?.astronomical) || 0.03;

  // Estimar excentricidad y semieje mayor coherentes con la velocidad relativa de encuentro
  const e = Math.min(0.68, Math.max(0.09, 0.10 + (velKmS / 48) * 0.52));
  const aOffset = ((seed % 100) / 100) * 0.85 - 0.12; // ~0.88 a 1.73 AU
  const a = Math.max(0.76, Math.min(2.35, 1.0 + aOffset + (velKmS > 20 ? 0.35 : 0.12)));
  const i = Math.min(34, Math.max(1.2, (velKmS * 0.72) + ((seed % 17) - 8) * 0.6));

  // Ajustar nodo y argumento para que pase junto a la longitud de la Tierra en approachJD
  const node = normalizeAngleDeg(earthLonDeg + ((seed % 2 === 0 ? 1 : -1) * missAU * 45));
  const trueAnomAtEarth = a * (1 - e) < 1.0
    ? Math.acos(Math.max(-1, Math.min(1, (a * (1 - e * e) / Math.max(0.5, earthAtApproach.r + missAU) - 1) / Math.max(0.05, e)))) * RAD2DEG
    : 0;
  const signedNu = (seed % 2 === 0 ? 1 : -1) * (Number.isFinite(trueAnomAtEarth) ? trueAnomAtEarth : 0);
  const periArg = normalizeAngleDeg(earthLonDeg - node - signedNu);

  // Anomalía media correspondiente a esa anomalía verdadera en approachJD
  const nuRad = signedNu * DEG2RAD;
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nuRad / 2), Math.sqrt(1 + e) * Math.cos(nuRad / 2));
  const MRad = E - e * Math.sin(E);
  const meanAnomaly = normalizeAngleDeg(MRad * RAD2DEG);
  const meanMotionDegPerDay = GAUSS_K_DEG_PER_DAY / Math.pow(a, 1.5);
  const periodDays = 360 / meanMotionDegPerDay;
  const qPeri = a * (1 - e);
  const classCode = a >= 1.0 ? (qPeri < 1.017 ? 'APO' : 'AMO') : 'ATE';
  const classMeta = ORBIT_CLASS_LABELS[classCode];

  return {
    a,
    e,
    i,
    node,
    periArg,
    meanAnomaly,
    epochJD: approachJD,
    meanMotionDegPerDay,
    periodDays,
    moidAU: missAU,
    perihelionAU: qPeri,
    aphelionAU: a * (1 + e),
    orbitId: 'EST',
    determinationDate: '',
    classCode,
    className: classMeta.name,
    classDesc: classMeta.desc,
    source: 'estimated'
  };
}

function normalizeNeoObject(rawNeo, refDateISO = '') {
  const approaches = Array.isArray(rawNeo.close_approach_data) ? rawNeo.close_approach_data : [];
  const earthApproaches = approaches.filter(c => !c.orbiting_body || c.orbiting_body === 'Earth');
  const chosenApproach = earthApproaches.find(c => c.close_approach_date === refDateISO)
    || earthApproaches[0]
    || approaches[0]
    || {};

  const diamMeters = rawNeo.estimated_diameter?.meters || {};
  const minM = Number(diamMeters.estimated_diameter_min) || 0;
  const maxM = Number(diamMeters.estimated_diameter_max) || minM;
  const avgM = minM && maxM ? (minM + maxM) / 2 : (maxM || minM || 0);

  const missLunar = Number(chosenApproach.miss_distance?.lunar) || 0;
  const missKm = Number(chosenApproach.miss_distance?.kilometers) || (missLunar * LD_IN_KM);
  const missAU = Number(chosenApproach.miss_distance?.astronomical) || (missKm / AU_IN_KM);

  const velKmS = Number(chosenApproach.relative_velocity?.kilometers_per_second) || 0;
  const velKmH = Number(chosenApproach.relative_velocity?.kilometers_per_hour) || (velKmS * 3600);

  const approachEpochMs = Number(chosenApproach.epoch_date_close_approach)
    || (chosenApproach.close_approach_date ? Date.parse(`${chosenApproach.close_approach_date}T12:00:00Z`) : Date.now());

  // Buscar primero en orbital_data embebido o en caché local de órbitas JPL individuales
  let elements = parseOrbitalDataFromJPL(rawNeo.orbital_data);
  if (!elements) {
    const cachedOrb = readCache(`orb_${rawNeo.id}`, true);
    if (cachedOrb?.data) {
      elements = parseOrbitalDataFromJPL(cachedOrb.data);
    }
  }
  if (!elements) {
    elements = synthesizeApproximateElements(rawNeo, chosenApproach);
  }

  // Ángulo polar determinista/físico para el Radar Geocéntrico Tierra–Luna
  const approachJD = dateToJulianDay(approachEpochMs);
  const helioAtApproach = computeHeliocentricPosition(elements, approachJD);
  const earthAtApproach = getEarthPositionAtJD(approachJD);
  const dx = helioAtApproach.x - earthAtApproach.x;
  const dy = helioAtApproach.y - earthAtApproach.y;
  const radarAngleRad = (Math.abs(dx) + Math.abs(dy) > 1e-6)
    ? Math.atan2(dy, dx)
    : ((hashSeed(rawNeo.id) % 360) * DEG2RAD);

  const rawName = String(rawNeo.name || rawNeo.designation || `NEO-${rawNeo.id}`).trim();
  const cleanShortName = rawName.replace(/^\(\d+\)\s*/, '').replace(/[()]/g, '').trim() || rawName;

  return {
    id: String(rawNeo.id || rawNeo.neo_reference_id),
    name: rawName,
    shortName: cleanShortName,
    jplUrl: rawNeo.nasa_jpl_url || `https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${encodeURIComponent(rawNeo.id || rawName)}`,
    magnitudeH: Number(rawNeo.absolute_magnitude_h) || null,
    isHazardous: Boolean(rawNeo.is_potentially_hazardous_asteroid),
    isSentry: Boolean(rawNeo.is_sentry_object),
    diameterMinM: minM,
    diameterMaxM: maxM,
    diameterAvgM: avgM,
    approachDate: chosenApproach.close_approach_date || refDateISO || '',
    approachDateFull: chosenApproach.close_approach_date_full || chosenApproach.close_approach_date || '',
    approachEpochMs,
    velocityKmS: velKmS,
    velocityKmH: velKmH,
    missDistanceLD: missLunar,
    missDistanceKm: missKm,
    missDistanceAU: missAU,
    radarAngleRad,
    elements
  };
}

/* ==========================================
   Catálogo Científico JPL de Respaldo (Offline / Cuota DEMO_KEY agotada)
   ========================================== */
function buildFallbackCatalogDataset(refDateISO) {
  const nowMs = Date.parse(`${refDateISO}T12:00:00Z`) || Date.now();
  const refJD = dateToJulianDay(nowMs);
  const earthNow = getEarthPositionAtJD(refJD);

  const FAMOUS_JPL_NEOS = [
    {
      id: '2099942',
      name: '99942 Apophis (2004 MN4)',
      absolute_magnitude_h: 19.7,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 310, estimated_diameter_max: 375 } },
      orbital_data: {
        orbit_id: '216',
        epoch_osculation: '2460600.5',
        semi_major_axis: '0.922438',
        eccentricity: '0.191195',
        inclination: '3.339',
        ascending_node_longitude: '203.958',
        perihelion_argument: '126.676',
        mean_anomaly: '115.42',
        orbital_period: '323.59',
        minimum_orbit_intersection: '0.00025',
        orbit_class: { orbit_class_type: 'ATE' }
      },
      velKmS: 7.42
    },
    {
      id: '2101955',
      name: '101955 Bennu (1999 RQ36)',
      absolute_magnitude_h: 20.19,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 480, estimated_diameter_max: 510 } },
      orbital_data: {
        orbit_id: '149',
        epoch_osculation: '2460600.5',
        semi_major_axis: '1.126391',
        eccentricity: '0.203745',
        inclination: '6.0349',
        ascending_node_longitude: '2.0608',
        perihelion_argument: '66.223',
        mean_anomaly: '245.80',
        orbital_period: '436.65',
        minimum_orbit_intersection: '0.0032',
        orbit_class: { orbit_class_type: 'APO' }
      },
      velKmS: 6.14
    },
    {
      id: '2162173',
      name: '162173 Ryugu (1999 JU3)',
      absolute_magnitude_h: 19.25,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 865, estimated_diameter_max: 935 } },
      orbital_data: {
        orbit_id: '122',
        epoch_osculation: '2460600.5',
        semi_major_axis: '1.18956',
        eccentricity: '0.19028',
        inclination: '5.8837',
        ascending_node_longitude: '251.589',
        perihelion_argument: '211.446',
        mean_anomaly: '38.15',
        orbital_period: '473.89',
        minimum_orbit_intersection: '0.00064',
        orbit_class: { orbit_class_type: 'APO' }
      },
      velKmS: 8.76
    },
    {
      id: '2001862',
      name: '1862 Apollo (1932 HA)',
      absolute_magnitude_h: 16.08,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 1400, estimated_diameter_max: 1650 } },
      orbital_data: {
        orbit_id: '168',
        epoch_osculation: '2460600.5',
        semi_major_axis: '1.47021',
        eccentricity: '0.55987',
        inclination: '6.353',
        ascending_node_longitude: '35.639',
        perihelion_argument: '285.986',
        mean_anomaly: '192.40',
        orbital_period: '651.14',
        minimum_orbit_intersection: '0.0258',
        orbit_class: { orbit_class_type: 'APO' }
      },
      velKmS: 17.85
    },
    {
      id: '2000433',
      name: '433 Eros (1898 DQ)',
      absolute_magnitude_h: 10.31,
      is_potentially_hazardous_asteroid: false,
      estimated_diameter: { meters: { estimated_diameter_min: 16200, estimated_diameter_max: 17400 } },
      orbital_data: {
        orbit_id: '659',
        epoch_osculation: '2460600.5',
        semi_major_axis: '1.45827',
        eccentricity: '0.22273',
        inclination: '10.828',
        ascending_node_longitude: '304.289',
        perihelion_argument: '178.929',
        mean_anomaly: '74.12',
        orbital_period: '643.21',
        minimum_orbit_intersection: '0.1486',
        orbit_class: { orbit_class_type: 'AMO' }
      },
      velKmS: 5.95
    },
    {
      id: '2025143',
      name: '25143 Itokawa (1998 SF36)',
      absolute_magnitude_h: 19.2,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 320, estimated_diameter_max: 535 } },
      orbital_data: {
        orbit_id: '144',
        epoch_osculation: '2460600.5',
        semi_major_axis: '1.32412',
        eccentricity: '0.28016',
        inclination: '1.6213',
        ascending_node_longitude: '69.077',
        perihelion_argument: '162.82',
        mean_anomaly: '308.40',
        orbital_period: '556.36',
        minimum_orbit_intersection: '0.0129',
        orbit_class: { orbit_class_type: 'APO' }
      },
      velKmS: 9.18
    },
    {
      id: '2004179',
      name: '4179 Toutatis (1989 AC)',
      absolute_magnitude_h: 15.23,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 2400, estimated_diameter_max: 4600 } },
      orbital_data: {
        orbit_id: '332',
        epoch_osculation: '2460600.5',
        semi_major_axis: '2.5446',
        eccentricity: '0.6245',
        inclination: '0.446',
        ascending_node_longitude: '125.35',
        perihelion_argument: '277.82',
        mean_anomaly: '18.6',
        orbital_period: '1482.6',
        minimum_orbit_intersection: '0.0063',
        orbit_class: { orbit_class_type: 'APO' }
      },
      velKmS: 11.92
    },
    {
      id: '2003200',
      name: '3200 Phaethon (1983 TB)',
      absolute_magnitude_h: 14.32,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 4900, estimated_diameter_max: 5800 } },
      orbital_data: {
        orbit_id: '782',
        epoch_osculation: '2460600.5',
        semi_major_axis: '1.27137',
        eccentricity: '0.88983',
        inclination: '22.259',
        ascending_node_longitude: '265.20',
        perihelion_argument: '322.19',
        mean_anomaly: '164.5',
        orbital_period: '523.51',
        minimum_orbit_intersection: '0.0194',
        orbit_class: { orbit_class_type: 'APO' }
      },
      velKmS: 31.40
    },
    {
      id: '2065803',
      name: '65803 Didymos (1996 GT)',
      absolute_magnitude_h: 18.16,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 750, estimated_diameter_max: 810 } },
      orbital_data: {
        orbit_id: '231',
        epoch_osculation: '2460600.5',
        semi_major_axis: '1.6442',
        eccentricity: '0.3836',
        inclination: '3.408',
        ascending_node_longitude: '73.19',
        perihelion_argument: '319.31',
        mean_anomaly: '122.7',
        orbital_period: '770.1',
        minimum_orbit_intersection: '0.0398',
        orbit_class: { orbit_class_type: 'APO' }
      },
      velKmS: 10.65
    },
    {
      id: '2001566',
      name: '1566 Icarus (1949 MA)',
      absolute_magnitude_h: 16.9,
      is_potentially_hazardous_asteroid: true,
      estimated_diameter: { meters: { estimated_diameter_min: 1000, estimated_diameter_max: 1400 } },
      orbital_data: {
        orbit_id: '418',
        epoch_osculation: '2460600.5',
        semi_major_axis: '1.0780',
        eccentricity: '0.8269',
        inclination: '22.82',
        ascending_node_longitude: '87.96',
        perihelion_argument: '31.41',
        mean_anomaly: '215.3',
        orbital_period: '408.8',
        minimum_orbit_intersection: '0.0341',
        orbit_class: { orbit_class_type: 'APO' }
      },
      velKmS: 29.5
    }
  ];

  const items = FAMOUS_JPL_NEOS.map((item, idx) => {
    const el = parseOrbitalDataFromJPL(item.orbital_data);
    const pos = computeHeliocentricPosition(el, refJD);
    const distAU = Math.max(
      Number(item.orbital_data.minimum_orbit_intersection) || 0.01,
      Math.hypot(pos.x - earthNow.x, pos.y - earthNow.y, pos.z - earthNow.z)
    );
    const raw = {
      ...item,
      close_approach_data: [
        {
          close_approach_date: refDateISO,
          close_approach_date_full: `${refDateISO} ${String(3 + (idx % 12) * 2).padStart(2, '0')}:15`,
          epoch_date_close_approach: nowMs + idx * 7200000,
          relative_velocity: {
            kilometers_per_second: String(item.velKmS),
            kilometers_per_hour: String((item.velKmS * 3600).toFixed(1))
          },
          miss_distance: {
            astronomical: distAU.toFixed(5),
            lunar: (distAU * AU_IN_LD).toFixed(2),
            kilometers: Math.round(distAU * AU_IN_KM).toString()
          },
          orbiting_body: 'Earth'
        }
      ]
    };
    const normalized = normalizeNeoObject(raw, refDateISO);
    normalized.isCatalogRef = true;
    return normalized;
  });

  items.sort((a, b) => a.missDistanceLD - b.missDistanceLD);
  return items;
}

function mergeWithFamousCatalog(liveNeos, refDateISO) {
  const seen = new Set(liveNeos.map(n => n.id));
  const refs = buildFallbackCatalogDataset(refDateISO).filter(r => !seen.has(r.id));
  return [...liveNeos, ...refs].sort((a, b) => a.missDistanceLD - b.missDistanceLD);
}

/* ==========================================
   Consultas a la API Pública de la NASA (NeoWs)
   ========================================== */

function offsetDateISO(isoDate, deltaDays) {
  const base = new Date(`${isoDate}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + deltaDays);
  return base.toISOString().slice(0, 10);
}

/**
 * Obtiene el feed de asteroides cercanos a la Tierra en torno a una fecha.
 * @param {object} opts
 * @param {string} opts.dateISO Fecha central YYYY-MM-DD
 * @param {number} opts.spanDays 1 (solo ese día, recomendado para DEMO_KEY), 3 (±1 día) o 7 (±3 días)
 * @param {boolean} opts.forceRefresh Ignorar caché vigente
 */
export async function fetchNeoWatchFeed({ dateISO, spanDays = 1, forceRefresh = false } = {}) {
  const safeSpan = spanDays === 7 ? 7 : (spanDays === 3 ? 3 : 1);
  const half = Math.floor(safeSpan / 2);
  const startDate = half > 0 ? offsetDateISO(dateISO, -half) : dateISO;
  const endDate = half > 0 ? offsetDateISO(dateISO, half) : dateISO;
  const cacheKey = `feed_${startDate}_${endDate}`;

  if (!forceRefresh) {
    const cached = readCache(cacheKey, false);
    if (cached && Array.isArray(cached.data?.rawNeos)) {
      const liveNeos = cached.data.rawNeos
        .map(item => normalizeNeoObject(item.raw, item.dateKey));
      const neos = mergeWithFamousCatalog(liveNeos, dateISO);
      return {
        neos,
        startDate,
        endDate,
        fromCache: true,
        stale: false,
        fallbackCatalog: false,
        fetchedAt: cached.fetchedAt,
        rateLimitNotice: null
      };
    }
  }

  const apiKey = getNasaApiKey();
  const url = `${NASA_NEO_BASE}/feed?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}&detailed=true&api_key=${encodeURIComponent(apiKey)}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!res.ok) {
      const err = new Error(res.status === 429 ? 'NASA_RATE_LIMIT' : `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }

    const json = await res.json();
    const byDate = json?.near_earth_objects || {};
    const seen = new Set();
    const rawNeos = [];

    Object.keys(byDate).sort().forEach(dateKey => {
      const list = Array.isArray(byDate[dateKey]) ? byDate[dateKey] : [];
      list.forEach(raw => {
        if (!raw || !raw.id || seen.has(raw.id)) return;
        seen.add(raw.id);
        if (raw.orbital_data) {
          writeCache(`orb_${raw.id}`, raw.orbital_data, TTL_ORBIT_DETAIL_MS);
        }
        rawNeos.push({ dateKey, raw });
      });
    });

    writeCache(cacheKey, { rawNeos }, TTL_FEED_MS);

    const liveNeos = rawNeos
      .map(item => normalizeNeoObject(item.raw, item.dateKey));
    const neos = mergeWithFamousCatalog(liveNeos, dateISO);

    return {
      neos,
      startDate,
      endDate,
      fromCache: false,
      stale: false,
      fallbackCatalog: false,
      fetchedAt: Date.now(),
      rateLimitNotice: null
    };
  } catch (err) {
    // 1. Intentar caché expirada de la misma ventana
    const staleCache = readCache(cacheKey, true);
    if (staleCache && Array.isArray(staleCache.data?.rawNeos)) {
      const liveNeos = staleCache.data.rawNeos
        .map(item => normalizeNeoObject(item.raw, item.dateKey));
      const neos = mergeWithFamousCatalog(liveNeos, dateISO);
      return {
        neos,
        startDate,
        endDate,
        fromCache: true,
        stale: true,
        fallbackCatalog: false,
        fetchedAt: staleCache.fetchedAt,
        rateLimitNotice: err?.status === 429
          ? 'Límite horario de DEMO_KEY alcanzado; mostrando últimos datos reales en caché.'
          : 'Sin conexión directa con api.nasa.gov; mostrando telemetría guardada en caché.'
      };
    }

    // 2. Respaldo científico con objetos reales del catálogo JPL para mantener el visor 3D 100% operativo
    const fallbackNeos = buildFallbackCatalogDataset(dateISO);
    const reason = err?.status === 429
      ? 'Límite público de DEMO_KEY alcanzado en api.nasa.gov. Mostrando catálogo orbital de referencia JPL (configura tu API Key gratuita de NASA para consultas ilimitadas).'
      : 'No se pudo conectar con api.nasa.gov en este momento. Mostrando catálogo orbital de referencia JPL.';

    return {
      neos: fallbackNeos,
      startDate,
      endDate,
      fromCache: false,
      stale: true,
      fallbackCatalog: true,
      fetchedAt: Date.now(),
      rateLimitNotice: reason
    };
  }
}

/**
 * Obtiene los elementos orbitales exactos de JPL para un asteroide individual
 * cuando el feed rápido no haya incluido orbital_data.
 */
export async function fetchNeoOrbitalDetail(neoId) {
  if (!neoId) return null;
  const cached = readCache(`orb_${neoId}`, false);
  if (cached?.data) {
    return parseOrbitalDataFromJPL(cached.data);
  }

  const apiKey = getNasaApiKey();
  const url = `${NASA_NEO_BASE}/neo/${encodeURIComponent(neoId)}?api_key=${encodeURIComponent(apiKey)}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: controller.signal
  });
  clearTimeout(timer);

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }

  const json = await res.json();
  if (json?.orbital_data) {
    writeCache(`orb_${neoId}`, json.orbital_data, TTL_ORBIT_DETAIL_MS);
    return parseOrbitalDataFromJPL(json.orbital_data);
  }
  return null;
}
