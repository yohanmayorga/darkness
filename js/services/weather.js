/**
 * Servicio Meteorológico & Cartográfico 3D para Darkness — Universe / Clima Global.
 * Fuentes gratuitas sin API key y compatibles con GitHub Pages / PWA / Capacitor:
 *  - World Atlas TopoJSON (countries-110m.json, con respaldo a land-110m.json)
 *  - Open-Meteo Forecast API (clima actual, zona horaria, pronóstico por hora y 7 días)
 *  - Open-Meteo Geocoding API (búsqueda instantánea de ciudades en todo el mundo)
 */

const COUNTRIES_TOPO_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json';
const LAND_TOPO_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2/land-110m.json';
const GEO_CACHE_KEY = 'darkness_globe_world_v1';
const WEATHER_CACHE_PREFIX = 'darkness_weather_v1_';
const WEATHER_TTL_MS = 15 * 60 * 1000; // 15 min

let memoryWorldGeo = null;

/**
 * Catálogo curado de ciudades principales para poblar el globo 3D
 * y permitir zoom rápido en todos los continentes.
 */
export const FEATURED_CITIES = [
  // América del Sur y Caribe
  { id: 'caracas', name: 'Caracas', country: 'Venezuela', lat: 10.4806, lon: -66.9036, tz: 'America/Caracas', priority: 1 },
  { id: 'maracaibo', name: 'Maracaibo', country: 'Venezuela', lat: 10.6545, lon: -71.6406, tz: 'America/Caracas', priority: 3 },
  { id: 'bogota', name: 'Bogotá', country: 'Colombia', lat: 4.7110, lon: -74.0721, tz: 'America/Bogota', priority: 1 },
  { id: 'medellin', name: 'Medellín', country: 'Colombia', lat: 6.2442, lon: -75.5812, tz: 'America/Bogota', priority: 3 },
  { id: 'quito', name: 'Quito', country: 'Ecuador', lat: -0.1807, lon: -78.4678, tz: 'America/Guayaquil', priority: 2 },
  { id: 'lima', name: 'Lima', country: 'Perú', lat: -12.0464, lon: -77.0428, tz: 'America/Lima', priority: 1 },
  { id: 'la-paz', name: 'La Paz', country: 'Bolivia', lat: -16.4897, lon: -68.1193, tz: 'America/La_Paz', priority: 2 },
  { id: 'santiago', name: 'Santiago', country: 'Chile', lat: -33.4489, lon: -70.6693, tz: 'America/Santiago', priority: 1 },
  { id: 'buenos-aires', name: 'Buenos Aires', country: 'Argentina', lat: -34.6037, lon: -58.3816, tz: 'America/Argentina/Buenos_Aires', priority: 1 },
  { id: 'montevideo', name: 'Montevideo', country: 'Uruguay', lat: -34.9011, lon: -56.1645, tz: 'America/Montevideo', priority: 2 },
  { id: 'asuncion', name: 'Asunción', country: 'Paraguay', lat: -25.2637, lon: -57.5759, tz: 'America/Asuncion', priority: 3 },
  { id: 'sao-paulo', name: 'São Paulo', country: 'Brasil', lat: -23.5505, lon: -46.6333, tz: 'America/Sao_Paulo', priority: 1 },
  { id: 'rio', name: 'Río de Janeiro', country: 'Brasil', lat: -22.9068, lon: -43.1729, tz: 'America/Sao_Paulo', priority: 1 },
  { id: 'brasilia', name: 'Brasilia', country: 'Brasil', lat: -15.7975, lon: -47.8919, tz: 'America/Sao_Paulo', priority: 2 },
  { id: 'manaos', name: 'Manaos', country: 'Brasil', lat: -3.1190, lon: -60.0217, tz: 'America/Manaus', priority: 2 },
  { id: 'habana', name: 'La Habana', country: 'Cuba', lat: 23.1136, lon: -82.3666, tz: 'America/Havana', priority: 2 },
  { id: 'santo-domingo', name: 'Santo Domingo', country: 'Rep. Dominicana', lat: 18.4861, lon: -69.9312, tz: 'America/Santo_Domingo', priority: 2 },
  { id: 'san-juan', name: 'San Juan', country: 'Puerto Rico', lat: 18.4655, lon: -66.1057, tz: 'America/Puerto_Rico', priority: 3 },

  // América del Norte y Centro
  { id: 'panama', name: 'Panamá', country: 'Panamá', lat: 8.9824, lon: -79.5199, tz: 'America/Panama', priority: 2 },
  { id: 'san-jose', name: 'San José', country: 'Costa Rica', lat: 9.9281, lon: -84.0907, tz: 'America/Costa_Rica', priority: 3 },
  { id: 'cdmx', name: 'Ciudad de México', country: 'México', lat: 19.4326, lon: -99.1332, tz: 'America/Mexico_City', priority: 1 },
  { id: 'monterrey', name: 'Monterrey', country: 'México', lat: 25.6866, lon: -100.3161, tz: 'America/Monterrey', priority: 3 },
  { id: 'miami', name: 'Miami', country: 'EE. UU.', lat: 25.7617, lon: -80.1918, tz: 'America/New_York', priority: 1 },
  { id: 'houston', name: 'Houston', country: 'EE. UU.', lat: 29.7604, lon: -95.3698, tz: 'America/Chicago', priority: 2 },
  { id: 'nyc', name: 'Nueva York', country: 'EE. UU.', lat: 40.7128, lon: -74.0060, tz: 'America/New_York', priority: 1 },
  { id: 'washington', name: 'Washington D. C.', country: 'EE. UU.', lat: 38.9072, lon: -77.0369, tz: 'America/New_York', priority: 2 },
  { id: 'chicago', name: 'Chicago', country: 'EE. UU.', lat: 41.8781, lon: -87.6298, tz: 'America/Chicago', priority: 1 },
  { id: 'denver', name: 'Denver', country: 'EE. UU.', lat: 39.7392, lon: -104.9903, tz: 'America/Denver', priority: 3 },
  { id: 'los-angeles', name: 'Los Ángeles', country: 'EE. UU.', lat: 34.0522, lon: -118.2437, tz: 'America/Los_Angeles', priority: 1 },
  { id: 'san-francisco', name: 'San Francisco', country: 'EE. UU.', lat: 37.7749, lon: -122.4194, tz: 'America/Los_Angeles', priority: 2 },
  { id: 'seattle', name: 'Seattle', country: 'EE. UU.', lat: 47.6062, lon: -122.3321, tz: 'America/Los_Angeles', priority: 3 },
  { id: 'toronto', name: 'Toronto', country: 'Canadá', lat: 43.6532, lon: -79.3832, tz: 'America/Toronto', priority: 1 },
  { id: 'montreal', name: 'Montreal', country: 'Canadá', lat: 45.5017, lon: -73.5673, tz: 'America/Toronto', priority: 3 },
  { id: 'vancouver', name: 'Vancouver', country: 'Canadá', lat: 49.2827, lon: -123.1207, tz: 'America/Vancouver', priority: 2 },
  { id: 'anchorage', name: 'Anchorage', country: 'EE. UU.', lat: 61.2181, lon: -149.9003, tz: 'America/Anchorage', priority: 2 },
  { id: 'honolulu', name: 'Honolulu', country: 'EE. UU.', lat: 21.3069, lon: -157.8583, tz: 'Pacific/Honolulu', priority: 2 },

  // Europa
  { id: 'reykjavik', name: 'Reikiavik', country: 'Islandia', lat: 64.1466, lon: -21.9426, tz: 'Atlantic/Reykjavik', priority: 2 },
  { id: 'dublin', name: 'Dublín', country: 'Irlanda', lat: 53.3498, lon: -6.2603, tz: 'Europe/Dublin', priority: 2 },
  { id: 'london', name: 'Londres', country: 'Reino Unido', lat: 51.5072, lon: -0.1276, tz: 'Europe/London', priority: 1 },
  { id: 'lisbon', name: 'Lisboa', country: 'Portugal', lat: 38.7223, lon: -9.1393, tz: 'Europe/Lisbon', priority: 1 },
  { id: 'madrid', name: 'Madrid', country: 'España', lat: 40.4168, lon: -3.7038, tz: 'Europe/Madrid', priority: 1 },
  { id: 'barcelona', name: 'Barcelona', country: 'España', lat: 41.3874, lon: 2.1686, tz: 'Europe/Madrid', priority: 2 },
  { id: 'paris', name: 'París', country: 'Francia', lat: 48.8566, lon: 2.3522, tz: 'Europe/Paris', priority: 1 },
  { id: 'amsterdam', name: 'Ámsterdam', country: 'Países Bajos', lat: 52.3676, lon: 4.9041, tz: 'Europe/Amsterdam', priority: 2 },
  { id: 'brussels', name: 'Bruselas', country: 'Bélgica', lat: 50.8503, lon: 4.3517, tz: 'Europe/Brussels', priority: 3 },
  { id: 'zurich', name: 'Zúrich', country: 'Suiza', lat: 47.3769, lon: 8.5417, tz: 'Europe/Zurich', priority: 3 },
  { id: 'berlin', name: 'Berlín', country: 'Alemania', lat: 52.5200, lon: 13.4050, tz: 'Europe/Berlin', priority: 1 },
  { id: 'milan', name: 'Milán', country: 'Italia', lat: 45.4642, lon: 9.1900, tz: 'Europe/Rome', priority: 3 },
  { id: 'rome', name: 'Roma', country: 'Italia', lat: 41.9028, lon: 12.4964, tz: 'Europe/Rome', priority: 1 },
  { id: 'vienna', name: 'Viena', country: 'Austria', lat: 48.2082, lon: 16.3738, tz: 'Europe/Vienna', priority: 2 },
  { id: 'prague', name: 'Praga', country: 'Chequia', lat: 50.0755, lon: 14.4378, tz: 'Europe/Prague', priority: 3 },
  { id: 'warsaw', name: 'Varsovia', country: 'Polonia', lat: 52.2297, lon: 21.0122, tz: 'Europe/Warsaw', priority: 2 },
  { id: 'stockholm', name: 'Estocolmo', country: 'Suecia', lat: 59.3293, lon: 18.0686, tz: 'Europe/Stockholm', priority: 2 },
  { id: 'oslo', name: 'Oslo', country: 'Noruega', lat: 59.9139, lon: 10.7522, tz: 'Europe/Oslo', priority: 3 },
  { id: 'helsinki', name: 'Helsinki', country: 'Finlandia', lat: 60.1699, lon: 24.9384, tz: 'Europe/Helsinki', priority: 2 },
  { id: 'athens', name: 'Atenas', country: 'Grecia', lat: 37.9838, lon: 23.7275, tz: 'Europe/Athens', priority: 1 },
  { id: 'bucharest', name: 'Bucarest', country: 'Rumania', lat: 44.4268, lon: 26.1025, tz: 'Europe/Bucharest', priority: 3 },
  { id: 'kyiv', name: 'Kiev', country: 'Ucrania', lat: 50.4501, lon: 30.5234, tz: 'Europe/Kyiv', priority: 2 },
  { id: 'moscow', name: 'Moscú', country: 'Rusia', lat: 55.7558, lon: 37.6173, tz: 'Europe/Moscow', priority: 1 },
  { id: 'istanbul', name: 'Estambul', country: 'Turquía', lat: 41.0082, lon: 28.9784, tz: 'Europe/Istanbul', priority: 1 },

  // África
  { id: 'casablanca', name: 'Casablanca', country: 'Marruecos', lat: 33.5731, lon: -7.5898, tz: 'Africa/Casablanca', priority: 1 },
  { id: 'algiers', name: 'Argel', country: 'Argelia', lat: 36.7538, lon: 3.0588, tz: 'Africa/Algiers', priority: 1 },
  { id: 'tunis', name: 'Túnez', country: 'Túnez', lat: 36.8065, lon: 10.1815, tz: 'Africa/Tunis', priority: 3 },
  { id: 'tripoli', name: 'Trípoli', country: 'Libia', lat: 32.8872, lon: 13.1913, tz: 'Africa/Tripoli', priority: 2 },
  { id: 'cairo', name: 'El Cairo', country: 'Egipto', lat: 30.0444, lon: 31.2357, tz: 'Africa/Cairo', priority: 1 },
  { id: 'dakar', name: 'Dakar', country: 'Senegal', lat: 14.7167, lon: -17.4677, tz: 'Africa/Dakar', priority: 1 },
  { id: 'accra', name: 'Acra', country: 'Ghana', lat: 5.6037, lon: -0.1870, tz: 'Africa/Accra', priority: 3 },
  { id: 'lagos', name: 'Lagos', country: 'Nigeria', lat: 6.5244, lon: 3.3792, tz: 'Africa/Lagos', priority: 1 },
  { id: 'kinshasa', name: 'Kinsasa', country: 'RD Congo', lat: -4.4419, lon: 15.2663, tz: 'Africa/Kinshasa', priority: 2 },
  { id: 'addis-ababa', name: 'Adís Abeba', country: 'Etiopía', lat: 9.0300, lon: 38.7400, tz: 'Africa/Addis_Ababa', priority: 2 },
  { id: 'nairobi', name: 'Nairobi', country: 'Kenia', lat: -1.2921, lon: 36.8219, tz: 'Africa/Nairobi', priority: 1 },
  { id: 'luanda', name: 'Luanda', country: 'Angola', lat: -8.8390, lon: 13.2894, tz: 'Africa/Luanda', priority: 2 },
  { id: 'johannesburg', name: 'Johannesburgo', country: 'Sudáfrica', lat: -26.2041, lon: 28.0473, tz: 'Africa/Johannesburg', priority: 2 },
  { id: 'cape-town', name: 'Ciudad del Cabo', country: 'Sudáfrica', lat: -33.9249, lon: 18.4241, tz: 'Africa/Johannesburg', priority: 1 },
  { id: 'antananarivo', name: 'Antananarivo', country: 'Madagascar', lat: -18.8792, lon: 47.5079, tz: 'Indian/Antananarivo', priority: 2 },

  // Medio Oriente
  { id: 'jerusalem', name: 'Jerusalén', country: 'Israel', lat: 31.7683, lon: 35.2137, tz: 'Asia/Jerusalem', priority: 2 },
  { id: 'riyadh', name: 'Riad', country: 'Arabia Saudita', lat: 24.7136, lon: 46.6753, tz: 'Asia/Riyadh', priority: 1 },
  { id: 'baghdad', name: 'Bagdad', country: 'Irak', lat: 33.3152, lon: 44.3661, tz: 'Asia/Baghdad', priority: 2 },
  { id: 'tehran', name: 'Teherán', country: 'Irán', lat: 35.6892, lon: 51.3890, tz: 'Asia/Tehran', priority: 1 },
  { id: 'dubai', name: 'Dubái', country: 'Emiratos Árabes', lat: 25.2048, lon: 55.2708, tz: 'Asia/Dubai', priority: 1 },
  { id: 'doha', name: 'Doha', country: 'Catar', lat: 25.2854, lon: 51.5310, tz: 'Asia/Qatar', priority: 3 },

  // Asia y Oceanía
  { id: 'tashkent', name: 'Taskent', country: 'Uzbekistán', lat: 41.2995, lon: 69.2401, tz: 'Asia/Tashkent', priority: 2 },
  { id: 'karachi', name: 'Karachi', country: 'Pakistán', lat: 24.8607, lon: 67.0011, tz: 'Asia/Karachi', priority: 2 },
  { id: 'delhi', name: 'Nueva Delhi', country: 'India', lat: 28.6139, lon: 77.2090, tz: 'Asia/Kolkata', priority: 1 },
  { id: 'mumbai', name: 'Bombay', country: 'India', lat: 19.0760, lon: 72.8777, tz: 'Asia/Kolkata', priority: 1 },
  { id: 'bangalore', name: 'Bangalore', country: 'India', lat: 12.9716, lon: 77.5946, tz: 'Asia/Kolkata', priority: 3 },
  { id: 'dhaka', name: 'Daca', country: 'Bangladés', lat: 23.8103, lon: 90.4125, tz: 'Asia/Dhaka', priority: 2 },
  { id: 'bangkok', name: 'Bangkok', country: 'Tailandia', lat: 13.7563, lon: 100.5018, tz: 'Asia/Bangkok', priority: 1 },
  { id: 'singapore', name: 'Singapur', country: 'Singapur', lat: 1.3521, lon: 103.8198, tz: 'Asia/Singapore', priority: 1 },
  { id: 'jakarta', name: 'Yakarta', country: 'Indonesia', lat: -6.2088, lon: 106.8456, tz: 'Asia/Jakarta', priority: 1 },
  { id: 'manila', name: 'Manila', country: 'Filipinas', lat: 14.5995, lon: 120.9842, tz: 'Asia/Manila', priority: 2 },
  { id: 'hong-kong', name: 'Hong Kong', country: 'China', lat: 22.3193, lon: 114.1694, tz: 'Asia/Hong_Kong', priority: 2 },
  { id: 'shanghai', name: 'Shanghái', country: 'China', lat: 31.2304, lon: 121.4737, tz: 'Asia/Shanghai', priority: 1 },
  { id: 'beijing', name: 'Pekín', country: 'China', lat: 39.9042, lon: 116.4074, tz: 'Asia/Shanghai', priority: 1 },
  { id: 'seoul', name: 'Seúl', country: 'Corea del Sur', lat: 37.5665, lon: 126.9780, tz: 'Asia/Seoul', priority: 1 },
  { id: 'tokyo', name: 'Tokio', country: 'Japón', lat: 35.6762, lon: 139.6503, tz: 'Asia/Tokyo', priority: 1 },
  { id: 'vladivostok', name: 'Vladivostok', country: 'Rusia', lat: 43.1155, lon: 131.8855, tz: 'Asia/Vladivostok', priority: 2 },
  { id: 'perth', name: 'Perth', country: 'Australia', lat: -31.9505, lon: 115.8605, tz: 'Australia/Perth', priority: 2 },
  { id: 'sydney', name: 'Sídney', country: 'Australia', lat: -33.8688, lon: 151.2093, tz: 'Australia/Sydney', priority: 1 },
  { id: 'melbourne', name: 'Melbourne', country: 'Australia', lat: -37.8136, lon: 144.9631, tz: 'Australia/Melbourne', priority: 2 },
  { id: 'auckland', name: 'Auckland', country: 'Nueva Zelanda', lat: -36.8485, lon: 174.7633, tz: 'Pacific/Auckland', priority: 1 }
];

/* ==========================================
   Decodificador TopoJSON -> Polígonos [lon, lat]
   ========================================== */
function decodeArc(arc, transform) {
  const { scale, translate } = transform;
  const pts = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < arc.length; i++) {
    x += arc[i][0];
    y += arc[i][1];
    const lon = x * scale[0] + translate[0];
    const lat = y * scale[1] + translate[1];
    pts.push([Number(lon.toFixed(2)), Number(lat.toFixed(2))]);
  }
  return pts;
}

function decodeRing(arcIndices, decodedArcs) {
  const coords = [];
  for (let i = 0; i < arcIndices.length; i++) {
    const idx = arcIndices[i];
    const arcPts = idx >= 0 ? decodedArcs[idx] : [...decodedArcs[~idx]].reverse();
    for (let j = i === 0 ? 0 : 1; j < arcPts.length; j++) {
      coords.push(arcPts[j]);
    }
  }
  return coords;
}

function extractPolygons(topology) {
  const decodedArcs = topology.arcs.map(a => decodeArc(a, topology.transform));
  const rings = [];

  const collect = (geom) => {
    if (!geom) return;
    if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
      geom.geometries.forEach(collect);
    } else if (geom.type === 'Polygon' && Array.isArray(geom.arcs)) {
      if (geom.arcs[0]) {
        const ring = decodeRing(geom.arcs[0], decodedArcs);
        if (ring.length >= 3) rings.push(ring);
      }
    } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.arcs)) {
      geom.arcs.forEach(poly => {
        if (poly[0]) {
          const ring = decodeRing(poly[0], decodedArcs);
          if (ring.length >= 3) rings.push(ring);
        }
      });
    }
  };

  if (topology.objects?.countries) {
    collect(topology.objects.countries);
  } else if (topology.objects?.land) {
    collect(topology.objects.land);
  }

  return rings;
}

/**
 * Carga y cachea los polígonos mundiales para renderizado 3D en esfera.
 */
export async function loadWorldGlobeGeometry() {
  if (memoryWorldGeo) return memoryWorldGeo;

  try {
    const raw = localStorage.getItem(GEO_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        memoryWorldGeo = parsed;
        return parsed;
      }
    }
  } catch {
    // noop
  }

  let topo = null;
  try {
    const res = await fetch(COUNTRIES_TOPO_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    topo = await res.json();
  } catch {
    const res = await fetch(LAND_TOPO_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    topo = await res.json();
  }

  const rings = extractPolygons(topo);
  memoryWorldGeo = rings;
  try {
    localStorage.setItem(GEO_CACHE_KEY, JSON.stringify(rings));
  } catch {
    // Ignorar si localStorage está lleno
  }
  return rings;
}

/* ==========================================
   Punto Subsolar Real (Terminador Día / Noche)
   ========================================== */
export function getSubsolarPoint(date = new Date()) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const n = jd - 2451545.0;
  const L = (280.460 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * (Math.PI / 180);
  const lambda = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * (Math.PI / 180);
  const epsilon = (23.439 - 0.0000004 * n) * (Math.PI / 180);
  const declRad = Math.asin(Math.sin(epsilon) * Math.sin(lambda));
  const lat = declRad * (180 / Math.PI);

  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  let lon = (12 - utcHours) * 15;
  while (lon > 180) lon -= 360;
  while (lon < -180) lon += 360;

  return { lat, lon };
}

export function isSolarDaylight(lat, lon, subsolar) {
  const deg = Math.PI / 180;
  const phi1 = lat * deg;
  const phi2 = subsolar.lat * deg;
  const dLon = (lon - subsolar.lon) * deg;
  const cosAngle = Math.sin(phi1) * Math.sin(phi2) + Math.cos(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return cosAngle > 0;
}

/* ==========================================
   Decodificación WMO Weather Code -> Español & Icono
   ========================================== */
export function getWeatherMeta(code, isDay = 1) {
  const c = Number(code);
  const day = Boolean(isDay);
  if (c === 0) return { label: day ? 'Despejado' : 'Noche despejada', icon: day ? 'sun' : 'moon', tone: day ? 'sun' : 'neutral' };
  if (c === 1) return { label: 'Mayormente despejado', icon: day ? 'cloudSun' : 'moon', tone: day ? 'sun' : 'neutral' };
  if (c === 2) return { label: 'Parcialmente nublado', icon: day ? 'cloudSun' : 'cloud', tone: 'neutral' };
  if (c === 3) return { label: 'Nublado', icon: 'cloud', tone: 'neutral' };
  if (c === 45 || c === 48) return { label: 'Niebla', icon: 'cloud', tone: 'neutral' };
  if (c >= 51 && c <= 57) return { label: 'Llovizna', icon: 'cloudRain', tone: 'rain' };
  if (c >= 61 && c <= 67) return { label: c >= 65 ? 'Lluvia fuerte' : 'Lluvia', icon: 'cloudRain', tone: 'rain' };
  if (c >= 71 && c <= 77) return { label: 'Nieve', icon: 'cloudSnow', tone: 'rain' };
  if (c >= 80 && c <= 82) return { label: c === 82 ? 'Chubascos intensos' : 'Chubascos', icon: 'cloudRain', tone: 'rain' };
  if (c === 85 || c === 86) return { label: 'Chubascos de nieve', icon: 'cloudSnow', tone: 'rain' };
  if (c >= 95) return { label: 'Tormenta eléctrica', icon: 'cloudLightning', tone: 'rain' };
  return { label: 'Condición variable', icon: 'cloud', tone: 'neutral' };
}

/* ==========================================
   Formateo de Hora Local en Cualquier Zona Horaria
   ========================================== */
export function formatCityLocalTime(tz, utcOffsetSeconds = 0, nowDate = new Date()) {
  if (tz) {
    try {
      const time = new Intl.DateTimeFormat('es-ES', {
        timeZone: tz,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).format(nowDate);
      const date = new Intl.DateTimeFormat('es-ES', {
        timeZone: tz,
        weekday: 'short',
        day: '2-digit',
        month: 'short'
      }).format(nowDate);
      return { time, date };
    } catch {
      // Fallback por offset
    }
  }
  const shifted = new Date(nowDate.getTime() + (Number(utcOffsetSeconds) || 0) * 1000);
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mm = String(shifted.getUTCMinutes()).padStart(2, '0');
  const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const mo = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  return { time: `${hh}:${mm}:${ss}`, date: `${dd}/${mo}` };
}

export function formatTemp(tempC, unit = 'C', showUnit = true) {
  const n = Number(tempC);
  if (!Number.isFinite(n)) return '—';
  const val = unit === 'F' ? (n * 9) / 5 + 32 : n;
  return showUnit ? `${Math.round(val)}°${unit}` : `${Math.round(val)}°`;
}

/* ==========================================
   API Open-Meteo: Clima Actual + Pronóstico
   ========================================== */
export async function fetchWeatherByCoords(lat, lon, forceRefresh = false) {
  const key = `${WEATHER_CACHE_PREFIX}${Number(lat).toFixed(2)}_${Number(lon).toFixed(2)}`;
  if (!forceRefresh) {
    try {
      const raw = localStorage.getItem(key);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.expiresAt > Date.now() && parsed.data) {
          return parsed.data;
        }
      }
    } catch {
      // noop
    }
  }

  const params = new URLSearchParams({
    latitude: Number(lat).toFixed(4),
    longitude: Number(lon).toFixed(4),
    current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m',
    hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max,sunrise,sunset',
    timezone: 'auto',
    forecast_days: '7'
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 11000);
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: controller.signal
  });
  clearTimeout(timer);

  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();

  // Normalizar las próximas 24 horas desde la hora actual de la ciudad
  const currentTimeStr = data?.current?.time || '';
  const hourlyTimes = data?.hourly?.time || [];
  let startIdx = 0;
  if (currentTimeStr && hourlyTimes.length) {
    const hourPrefix = currentTimeStr.slice(0, 13);
    const found = hourlyTimes.findIndex(t => t.startsWith(hourPrefix));
    if (found >= 0) startIdx = found;
  }

  const hourly = [];
  for (let i = startIdx; i < Math.min(hourlyTimes.length, startIdx + 24); i++) {
    hourly.push({
      time: hourlyTimes[i],
      hourLabel: hourlyTimes[i].slice(11, 16),
      tempC: data.hourly.temperature_2m?.[i],
      precipProb: data.hourly.precipitation_probability?.[i] ?? 0,
      weatherCode: data.hourly.weather_code?.[i] ?? 0,
      isDay: data.hourly.is_day?.[i] ?? 1
    });
  }

  const dailyTimes = data?.daily?.time || [];
  const daily = dailyTimes.map((dateStr, idx) => ({
    date: dateStr,
    weatherCode: data.daily.weather_code?.[idx] ?? 0,
    maxC: data.daily.temperature_2m_max?.[idx],
    minC: data.daily.temperature_2m_min?.[idx],
    precipProb: data.daily.precipitation_probability_max?.[idx] ?? 0,
    uvMax: data.daily.uv_index_max?.[idx] ?? null,
    sunrise: (data.daily.sunrise?.[idx] || '').slice(11, 16),
    sunset: (data.daily.sunset?.[idx] || '').slice(11, 16)
  }));

  const normalized = {
    lat: Number(lat),
    lon: Number(lon),
    timezone: data.timezone || '',
    timezoneAbbreviation: data.timezone_abbreviation || '',
    utcOffsetSeconds: Number(data.utc_offset_seconds) || 0,
    elevationM: Number(data.elevation) || 0,
    current: {
      time: currentTimeStr,
      tempC: data.current?.temperature_2m,
      feelsLikeC: data.current?.apparent_temperature,
      humidity: data.current?.relative_humidity_2m,
      precipitationMm: data.current?.precipitation ?? 0,
      weatherCode: data.current?.weather_code ?? 0,
      cloudCover: data.current?.cloud_cover ?? 0,
      pressureHpa: data.current?.surface_pressure,
      windKmH: data.current?.wind_speed_10m,
      isDay: data.current?.is_day ?? 1
    },
    hourly,
    daily,
    fetchedAt: Date.now()
  };

  try {
    localStorage.setItem(key, JSON.stringify({
      data: normalized,
      expiresAt: Date.now() + WEATHER_TTL_MS
    }));
  } catch {
    // noop
  }

  return normalized;
}

/* ==========================================
   API Open-Meteo: Búsqueda de Ciudades
   ========================================== */
export async function searchCities(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];

  const params = new URLSearchParams({
    name: q,
    count: '6',
    language: 'es',
    format: 'json'
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const res = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${params.toString()}`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    signal: controller.signal
  });
  clearTimeout(timer);

  if (!res.ok) return [];
  const json = await res.json();
  const results = Array.isArray(json?.results) ? json.results : [];
  return results.map(r => ({
    id: `geo-${r.id}`,
    name: r.name,
    admin: r.admin1 || '',
    country: r.country || '',
    lat: Number(r.latitude),
    lon: Number(r.longitude),
    tz: r.timezone || '',
    population: r.population || 0,
    isCustom: true
  }));
}

/* ==========================================
   Geocodificación Inversa (Sin API Key)
   Convierte cualquier clic en el globo en el nombre real de la ciudad / región / país / océano
   ========================================== */
export async function reverseGeocodeCoords(lat, lon) {
  const latStr = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
  const lonStr = `${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'O'}`;
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(lat.toFixed(4))}&longitude=${encodeURIComponent(lon.toFixed(4))}&localityLanguage=es`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();

    const locality = data.city || data.locality || data.principalSubdivision || '';
    const country = data.countryName || '';
    const ocean = data.localityInfo?.informative?.find(i => /oc[eé]ano|mar\b|bah[ií]a|golfo/i.test(i?.name || ''))?.name || '';

    if (locality && country) {
      return { name: locality, admin: data.principalSubdivision && data.principalSubdivision !== locality ? data.principalSubdivision : '', country };
    }
    if (country) {
      return { name: data.principalSubdivision || country, admin: '', country };
    }
    if (ocean) {
      return { name: ocean, admin: '', country: `${latStr}, ${lonStr}` };
    }
    return { name: `${latStr}, ${lonStr}`, admin: '', country: 'Ubicación global' };
  } catch {
    return { name: `${latStr}, ${lonStr}`, admin: '', country: 'Ubicación global' };
  }
}
