import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import admin from 'firebase-admin';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

/* ==========================================================================
   Configuración por variables de entorno
   ========================================================================== */
const SERVICE_ACCOUNT_PATH =
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH ||
  process.env.GOOGLE_APPLICATION_CREDENTIALS ||
  '';

const FIREBASE_PROJECT_ID = (process.env.FIREBASE_PROJECT_ID || 'darknessweb').trim();
const FIREBASE_STORAGE_BUCKET = (
  process.env.FIREBASE_STORAGE_BUCKET || `${FIREBASE_PROJECT_ID}.firebasestorage.app`
).trim();
const DARKNESS_UID = (process.env.DARKNESS_UID || '').trim();
const DARKNESS_EMAIL = (process.env.DARKNESS_EMAIL || '').trim();
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODEL = (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim();
const MAX_AUDIO_BYTES = Number(process.env.DARKNESS_MAX_AUDIO_BYTES || 15 * 1024 * 1024); // 15 MB inline
const CACHE_TTL_MS = Number(process.env.DARKNESS_CACHE_TTL_MS ?? 5000);
const MCP_TRANSPORT = (process.env.MCP_TRANSPORT || (process.env.PORT ? 'http' : 'stdio')).trim().toLowerCase();
const PORT = Number(process.env.PORT || 8080);
const MCP_AUTH_TOKEN = (process.env.MCP_AUTH_TOKEN || '').trim();
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
const ACCESS_TOKEN_TTL_SEC = 3600; // 1 hora
const REFRESH_TOKEN_TTL_SEC = 60 * 60 * 24 * 30; // 30 días
const AUTH_CODE_TTL_SEC = 300; // 5 minutos

function logErr(...args) {
  // En MCP stdio, los logs siempre van a stderr para no corromper el canal JSON-RPC de stdout
  console.error('[darkness-mcp]', ...args);
}

/* ==========================================================================
   Inicialización de Firebase Admin (solo lectura sobre users/{uid})
   - En Google Cloud Run usa Application Default Credentials (sin archivo JSON).
   - En local usa FIREBASE_SERVICE_ACCOUNT_PATH / GOOGLE_APPLICATION_CREDENTIALS.
   ========================================================================== */
let firestoreDb = null;
let storageBucket = null;
let authClient = null;
let resolvedUid = DARKNESS_UID || null;
let cache = { data: null, updatedAt: '', fetchedAt: 0 };

function initFirebase() {
  if (firestoreDb) return;

  if (admin.apps.length === 0) {
    if (SERVICE_ACCOUNT_PATH) {
      const absPath = path.resolve(SERVICE_ACCOUNT_PATH);
      if (!fs.existsSync(absPath)) {
        throw new Error(`No se encontró el archivo de credenciales en: ${absPath}`);
      }
      const serviceAccount = JSON.parse(fs.readFileSync(absPath, 'utf8'));
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id || FIREBASE_PROJECT_ID,
        storageBucket: FIREBASE_STORAGE_BUCKET
      });
    } else {
      // Cloud Run / entorno GCP con Application Default Credentials
      admin.initializeApp({
        credential: admin.credential.applicationDefault(),
        projectId: FIREBASE_PROJECT_ID,
        storageBucket: FIREBASE_STORAGE_BUCKET
      });
    }
  }

  firestoreDb = admin.firestore();
  storageBucket = admin.storage().bucket(FIREBASE_STORAGE_BUCKET);
  authClient = admin.auth();
}

async function getTargetUid() {
  if (resolvedUid) return resolvedUid;
  initFirebase();

  if (DARKNESS_EMAIL) {
    const userRecord = await authClient.getUserByEmail(DARKNESS_EMAIL);
    resolvedUid = userRecord.uid;
    return resolvedUid;
  }

  throw new Error(
    'Falta DARKNESS_UID (o DARKNESS_EMAIL) para identificar tu documento en Firestore (users/{uid}).'
  );
}

/**
 * Limpia referencias a multimedia (__media__:...) y cadenas data: en base64
 * para evitar enviar imágenes/audios pesados al contexto del modelo.
 */
function stripMedia(node) {
  if (typeof node === 'string') {
    if (node.startsWith('__media__:')) return '[media_omitida]';
    if (node.startsWith('data:') && node.length > 256) return '[adjunto_base64_omitido]';
    return node;
  }
  if (Array.isArray(node)) return node.map(stripMedia);
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === 'attachmentData' || k === 'coverUrl' || k === 'photoData' || k === 'voiceNoteData') {
        if (typeof v === 'string' && (v.startsWith('__media__:') || v.startsWith('data:'))) {
          out[k] = v ? '[media_omitida]' : '';
          continue;
        }
      }
      out[k] = stripMedia(v);
    }
    return out;
  }
  return node;
}

async function loadDarknessStore({ refresh = false } = {}) {
  const now = Date.now();
  if (!refresh && CACHE_TTL_MS > 0 && cache.data && now - cache.fetchedAt < CACHE_TTL_MS) {
    return cache;
  }

  initFirebase();
  const uid = await getTargetUid();
  const snap = await firestoreDb.collection('users').doc(uid).get();

  if (!snap.exists) {
    throw new Error(`No existe el documento users/${uid} en Firestore.`);
  }

  const raw = snap.data() || {};
  const payload = stripMedia(raw.payload || {});
  const updatedAt = raw.updatedAt || payload._updatedAt || '';

  cache = { data: payload, updatedAt, fetchedAt: now };
  return cache;
}

/* ==========================================================================
   Utilidades de fechas y hábitos (alineadas con js/utils/habits.js)
   ========================================================================== */
const pad = (n) => String(n).padStart(2, '0');
const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayISO = () => toISO(new Date());

function parseISO(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISO(d);
}

function isValidISO(v) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
}

function isHabitScheduled(h, iso) {
  const days = Array.isArray(h.days) && h.days.length > 0 ? h.days.map(Number) : [0, 1, 2, 3, 4, 5, 6];
  if (isValidISO(h.startDate) && iso < h.startDate) return false;
  if (isValidISO(h.endDate) && iso > h.endDate) return false;
  return days.includes(parseISO(iso).getDay());
}

function isHabitDone(h, iso) {
  return Boolean(h?.logs && h.logs[iso]);
}

function habitStatsInRange(h, from, to) {
  let done = 0;
  let total = 0;
  const start = isValidISO(h.startDate) && from < h.startDate ? h.startDate : from;
  for (let iso = start; iso <= to; iso = addDays(iso, 1)) {
    if (!isHabitScheduled(h, iso)) continue;
    total++;
    if (isHabitDone(h, iso)) done++;
  }
  return {
    done,
    total,
    pct: total > 0 ? Number(((done / total) * 100).toFixed(1)) : null
  };
}

function currentHabitStreak(h, refIso = todayISO()) {
  let streak = 0;
  const limitStart = isValidISO(h.startDate) ? h.startDate : addDays(refIso, -365);
  let iso = refIso;
  if (isHabitScheduled(h, iso) && !isHabitDone(h, iso)) {
    iso = addDays(iso, -1);
  }
  let guard = 0;
  while (iso >= limitStart && guard < 400) {
    if (isHabitScheduled(h, iso)) {
      if (isHabitDone(h, iso)) {
        streak++;
      } else {
        break;
      }
    }
    iso = addDays(iso, -1);
    guard++;
  }
  return streak;
}

function summarizeHabitsRange(habits, from, to) {
  let done = 0;
  let total = 0;
  for (let iso = from; iso <= to; iso = addDays(iso, 1)) {
    for (const h of habits) {
      if (!isHabitScheduled(h, iso)) continue;
      total++;
      if (isHabitDone(h, iso)) done++;
    }
  }
  return {
    from,
    to,
    done,
    total,
    pct: total > 0 ? Number(((done / total) * 100).toFixed(1)) : null
  };
}

function okJson(obj) {
  return {
    content: [{ type: 'text', text: JSON.stringify(obj, null, 2) }]
  };
}

function errText(err) {
  return {
    isError: true,
    content: [{ type: 'text', text: `Error en darkness-mcp: ${err?.message || String(err)}` }]
  };
}

/* ==========================================================================
   Fábrica del servidor MCP (permite reutilizar en stdio y HTTP sin estado)
   ========================================================================== */
function normalizeVoiceMime(mimeType = '', storagePath = '') {
  const m = String(mimeType || '').split(';')[0].trim().toLowerCase();
  if (m && m.startsWith('audio/')) {
    if (m === 'audio/m4a' || m === 'audio/x-m4a') return 'audio/mp4';
    return m;
  }
  const p = String(storagePath || '').toLowerCase();
  if (p.endsWith('.m4a') || p.endsWith('.mp4') || p.endsWith('.aac')) return 'audio/mp4';
  if (p.endsWith('.ogg') || p.endsWith('.opus')) return 'audio/ogg';
  if (p.endsWith('.wav')) return 'audio/wav';
  if (p.endsWith('.mp3')) return 'audio/mpeg';
  return 'audio/webm';
}

function extractVoiceTranscriptSummary(vn, includeTranscripts = true) {
  const t = vn?.transcript && typeof vn.transcript === 'object' ? vn.transcript : null;
  const cleanTranscript = String(t?.cleanTranscript || vn?.cleanTranscript || '').trim();
  const summary = String(t?.summary || vn?.summary || '').trim();
  const keyTopics = Array.isArray(t?.keyTopics)
    ? t.keyTopics
    : Array.isArray(vn?.keyTopics)
      ? vn.keyTopics
      : [];
  const detectedMood = String(t?.detectedMood || vn?.detectedMood || '').trim();
  const transcribedAt = String(t?.transcribedAt || vn?.transcribedAt || '').trim();
  const hasTranscript = Boolean(cleanTranscript || summary);

  const out = {
    id: vn?.id || '',
    title: vn?.title || '',
    durationSec: Number(vn?.duration) || 0,
    hasAudio: Boolean(vn?.storagePath),
    hasTranscript,
    summary,
    keyTopics,
    detectedMood,
    transcribedAt
  };
  if (includeTranscripts) {
    out.cleanTranscript = cleanTranscript;
  }
  return out;
}

async function transcribeAudioWithGemini({ buffer, mimeType, entryTitle = '', entryDate = '', noteTitle = '', includeRaw = false }) {
  if (!GEMINI_API_KEY) {
    throw new Error(
      'Falta GEMINI_API_KEY en el servidor Cloud Run. Agrégala como variable de entorno para poder transcribir audios.'
    );
  }
  if (!buffer || !buffer.length) {
    throw new Error('El archivo de audio está vacío.');
  }
  if (buffer.length > MAX_AUDIO_BYTES) {
    throw new Error(
      `El audio pesa ${(buffer.length / (1024 * 1024)).toFixed(1)} MB y supera el límite inline de ${(MAX_AUDIO_BYTES / (1024 * 1024)).toFixed(0)} MB.`
    );
  }

  const prompt = [
    'Eres un asistente personal experto en convertir notas de voz espontáneas de un diario personal (en español) en texto claro, fiel y fácil de leer.',
    'Contexto de la nota:',
    `- Fecha de la entrada: ${entryDate || 'sin fecha'}`,
    `- Título de la entrada: ${entryTitle || 'sin título'}`,
    `- Título de la pista de audio: ${noteTitle || 'sin título'}`,
    '',
    'Instrucciones estrictas:',
    '1. Escucha con atención todo el audio. El usuario habla de forma natural, puede usar muletillas ("eh", "este", "o sea", "bueno"), repetirse, pausar o saltar de un tema a otro.',
    '2. "cleanTranscript": redacta todo lo que dijo el usuario en español natural y entendible, eliminando muletillas y repeticiones innecesarias, corrigiendo puntuación y separando en párrafos por tema. Mantén la primera persona y NO inventes hechos ni consejos.',
    '3. "summary": resumen ejecutivo conciso en 2 a 5 oraciones o viñetas (separadas por salto de línea) con lo esencial de la reflexión.',
    '4. "keyTopics": lista de 2 a 6 temas breves mencionados (por ejemplo: personas, trabajo, decisiones, emociones, planes).',
    '5. "detectedMood": estado de ánimo principal percibido en el relato y tono de voz (ej: "reflexivo", "aliviado", "ansioso", "nostálgico", "tranquilo", "motivado").',
    includeRaw
      ? '6. "rawTranscript": transcripción fiel de lo que se escucha en el audio.'
      : '6. "rawTranscript": devuelve una cadena vacía "".',
    '7. Responde ÚNICAMENTE con un objeto JSON válido que cumpla exactamente este esquema.'
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(GEMINI_MODEL)}:generateContent`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': GEMINI_API_KEY
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            {
              inlineData: {
                mimeType,
                data: buffer.toString('base64')
              }
            }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            summary: { type: 'STRING' },
            cleanTranscript: { type: 'STRING' },
            rawTranscript: { type: 'STRING' },
            keyTopics: {
              type: 'ARRAY',
              items: { type: 'STRING' }
            },
            detectedMood: { type: 'STRING' }
          },
          required: ['summary', 'cleanTranscript', 'keyTopics', 'detectedMood']
        }
      }
    })
  });

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(`Gemini API HTTP ${resp.status}: ${errBody.slice(0, 300)}`);
  }

  const json = await resp.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  if (!text) {
    throw new Error('Gemini API no devolvió contenido para este audio.');
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Respuesta JSON inválida de Gemini API: ${text.slice(0, 200)}`);
  }

  const result = {
    summary: String(parsed.summary || '').trim(),
    cleanTranscript: String(parsed.cleanTranscript || '').trim(),
    keyTopics: Array.isArray(parsed.keyTopics)
      ? parsed.keyTopics.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
      : [],
    detectedMood: String(parsed.detectedMood || '').trim(),
    transcribedAt: new Date().toISOString(),
    model: GEMINI_MODEL
  };
  if (includeRaw && parsed.rawTranscript) {
    result.rawTranscript = String(parsed.rawTranscript).trim();
  }
  return result;
}

async function transcribePendingVoiceNotes({
  entryId,
  entryIds,
  from,
  to,
  limit = 5,
  force = false,
  includeRaw = false
} = {}) {
  if (!GEMINI_API_KEY) {
    throw new Error(
      'Falta configurar GEMINI_API_KEY en el servidor (Cloud Run). Sin ella no se pueden transcribir los audios.'
    );
  }

  initFirebase();
  const uid = await getTargetUid();
  const docRef = firestoreDb.collection('users').doc(uid);
  const snap = await docRef.get();
  if (!snap.exists) {
    throw new Error(`No existe el documento users/${uid} en Firestore.`);
  }

  const allowedIds = Array.isArray(entryIds) ? new Set(entryIds.map(String)) : null;
  const rawDoc = snap.data() || {};
  const allEntries = Array.isArray(rawDoc.payload?.journalEntries)
    ? rawDoc.payload.journalEntries.map((e) => ({
        ...e,
        voiceNotes: Array.isArray(e.voiceNotes) ? e.voiceNotes.map((v) => ({ ...v })) : []
      }))
    : [];

  const candidates = [];
  for (let ei = 0; ei < allEntries.length; ei++) {
    const e = allEntries[ei];
    if (entryId && String(e.id) !== String(entryId)) continue;
    if (allowedIds && !allowedIds.has(String(e.id))) continue;
    if (!entryId && !allowedIds && isValidISO(from) && String(e.date || '') < from) continue;
    if (!entryId && !allowedIds && isValidISO(to) && String(e.date || '') > to) continue;

    for (let vi = 0; vi < e.voiceNotes.length; vi++) {
      const vn = e.voiceNotes[vi];
      if (!vn?.storagePath) continue;
      const already = Boolean(vn?.transcript?.cleanTranscript || vn?.transcript?.summary);
      if (already && !force) continue;
      candidates.push({ ei, vi, date: e.date || '' });
    }
  }

  // Procesar primero las más recientes
  candidates.sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const toProcess = candidates.slice(0, limit);
  const remainingPending = Math.max(0, candidates.length - toProcess.length);

  if (!toProcess.length) {
    return {
      ok: true,
      processed: 0,
      transcribed: 0,
      errors: 0,
      remainingPending: 0,
      message: 'No hay audios pendientes de transcripción para ese filtro.',
      results: []
    };
  }

  const results = [];
  let modified = false;

  for (const item of toProcess) {
    const entry = allEntries[item.ei];
    const vn = entry.voiceNotes[item.vi];
    try {
      const [buffer] = await storageBucket.file(vn.storagePath).download();
      const mimeType = normalizeVoiceMime(vn.mimeType, vn.storagePath);
      const transcript = await transcribeAudioWithGemini({
        buffer,
        mimeType,
        entryTitle: entry.title || '',
        entryDate: entry.date || '',
        noteTitle: vn.title || '',
        includeRaw
      });

      vn.transcript = transcript;
      modified = true;

      results.push({
        status: 'transcribed',
        entryId: entry.id,
        entryDate: entry.date || '',
        entryTitle: entry.title || '',
        voiceNoteId: vn.id || '',
        voiceNoteTitle: vn.title || '',
        durationSec: Number(vn.duration) || 0,
        ...transcript
      });
    } catch (err) {
      results.push({
        status: 'error',
        entryId: entry.id,
        entryDate: entry.date || '',
        entryTitle: entry.title || '',
        voiceNoteId: vn.id || '',
        voiceNoteTitle: vn.title || '',
        error: err?.message || String(err)
      });
    }
  }

  if (modified) {
    await docRef.update({
      'payload.journalEntries': allEntries,
      updatedAt: new Date().toISOString()
    });
    // Invalidar caché en memoria para que get_journal devuelva inmediatamente las transcripciones
    cache.fetchedAt = 0;
  }

  return {
    ok: true,
    processed: results.length,
    transcribed: results.filter((r) => r.status === 'transcribed').length,
    errors: results.filter((r) => r.status === 'error').length,
    remainingPending,
    results
  };
}

function createDarknessMcpServer() {
  const server = new McpServer({
    name: 'darkness-firestore-mcp',
    version: '1.3.0'
  });

  server.tool(
    'get_summary',
    'Resumen ejecutivo de Darkness: perfil, cumplimiento de hábitos (hoy/7d/30d), peso actual, lectura en curso y balance financiero del mes.',
    {
      refresh: z.boolean().optional().describe('Si es true, ignora la caché y lee de nuevo desde Firestore.')
    },
    async ({ refresh = false }) => {
      try {
        const { data, updatedAt } = await loadDarknessStore({ refresh });
        const today = todayISO();
        const monthStart = `${today.slice(0, 7)}-01`;

        const habits = Array.isArray(data.habits) ? data.habits : [];
        const bodyMetrics = [...(Array.isArray(data.bodyMetrics) ? data.bodyMetrics : [])].sort((a, b) =>
          String(a.date || '').localeCompare(String(b.date || ''))
        );
        const books = Array.isArray(data.books) ? data.books : [];
        const transactions = Array.isArray(data.transactions) ? data.transactions : [];

        const lastBody = bodyMetrics.length ? bodyMetrics[bodyMetrics.length - 1] : null;
        const prevBody = bodyMetrics.length > 1 ? bodyMetrics[bodyMetrics.length - 2] : null;

        const monthTx = transactions.filter((t) => t.date >= monthStart && t.date <= today);
        const monthIncome = monthTx.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
        const monthExpense = monthTx.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);

        const readingNow = books.filter((b) => String(b.status || '').toLowerCase() === 'leyendo');

        return okJson({
          updatedAt,
          today,
          profile: {
            name: data.profile?.name || '',
            currency: data.profile?.currency || 'USD',
            heightCm: data.profile?.heightCm ?? null,
            targetWeightKg: data.profile?.targetWeightKg ?? null
          },
          habits: {
            totalHabits: habits.length,
            today: summarizeHabitsRange(habits, today, today),
            last7Days: summarizeHabitsRange(habits, addDays(today, -6), today),
            last30Days: summarizeHabitsRange(habits, addDays(today, -29), today)
          },
          body: lastBody
            ? {
                latest: lastBody,
                deltaWeightKg:
                  prevBody && lastBody.weightKg != null && prevBody.weightKg != null
                    ? Number((Number(lastBody.weightKg) - Number(prevBody.weightKg)).toFixed(2))
                    : null,
                totalRecords: bodyMetrics.length
              }
            : null,
          reading: {
            currentlyReading: readingNow.map((b) => ({
              title: b.title,
              author: b.author,
              modality: b.modality,
              progressPct:
                b.totalPages > 0 ? Number(((Number(b.currentPage || 0) / Number(b.totalPages)) * 100).toFixed(1)) : null,
              currentPage: b.currentPage,
              totalPages: b.totalPages
            })),
            finishedCount: books.filter((b) => String(b.status || '').toLowerCase() === 'terminado').length,
            totalBooks: books.length
          },
          finance: {
            monthStart,
            monthIncome: Number(monthIncome.toFixed(2)),
            monthExpense: Number(monthExpense.toFixed(2)),
            monthNet: Number((monthIncome - monthExpense).toFixed(2)),
            accounts: data.finance?.accounts || null
          },
          journalEntriesCount: Array.isArray(data.journalEntries) ? data.journalEntries.length : 0
        });
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'get_habits',
    'Lista los hábitos, rachas actuales y porcentaje de cumplimiento en un rango de fechas.',
    {
      days: z.number().int().min(1).max(365).optional().describe('Últimos N días si no se indica from/to (default: 30).'),
      from: z.string().optional().describe('Fecha inicio YYYY-MM-DD.'),
      to: z.string().optional().describe('Fecha fin YYYY-MM-DD.'),
      includeLogs: z.boolean().optional().describe('Incluir los logs diarios dentro del rango (default: false).'),
      refresh: z.boolean().optional()
    },
    async ({ days = 30, from, to, includeLogs = false, refresh = false }) => {
      try {
        const { data, updatedAt } = await loadDarknessStore({ refresh });
        const endIso = isValidISO(to) ? to : todayISO();
        const startIso = isValidISO(from) ? from : addDays(endIso, -(days - 1));
        const habits = Array.isArray(data.habits) ? data.habits : [];

        const items = habits.map((h) => {
          const stats = habitStatsInRange(h, startIso, endIso);
          const entry = {
            id: h.id,
            name: h.name,
            category: h.category || '',
            timeOfDay: h.timeOfDay || 'anytime',
            target: h.target || '',
            days: h.days || [0, 1, 2, 3, 4, 5, 6],
            startDate: h.startDate || '',
            endDate: h.endDate || '',
            streak: currentHabitStreak(h, endIso),
            rangeStats: stats
          };
          if (includeLogs) {
            const logs = {};
            for (const [k, v] of Object.entries(h.logs || {})) {
              if (k >= startIso && k <= endIso && v) logs[k] = v;
            }
            entry.logs = logs;
          }
          return entry;
        });

        return okJson({
          updatedAt,
          overall: summarizeHabitsRange(habits, startIso, endIso),
          habits: items
        });
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'get_body_metrics',
    'Consulta el historial corporal (peso, % grasa, músculo, cintura, IMC, agua, etc.) con estadísticas de evolución.',
    {
      from: z.string().optional().describe('Fecha inicio YYYY-MM-DD.'),
      to: z.string().optional().describe('Fecha fin YYYY-MM-DD.'),
      limit: z.number().int().min(1).max(500).optional().describe('Máximo de registros más recientes (default: 60).'),
      refresh: z.boolean().optional()
    },
    async ({ from, to, limit = 60, refresh = false }) => {
      try {
        const { data, updatedAt } = await loadDarknessStore({ refresh });
        let list = [...(Array.isArray(data.bodyMetrics) ? data.bodyMetrics : [])].sort((a, b) =>
          String(a.date || '').localeCompare(String(b.date || ''))
        );

        if (isValidISO(from)) list = list.filter((m) => String(m.date || '') >= from);
        if (isValidISO(to)) list = list.filter((m) => String(m.date || '') <= to);
        if (list.length > limit) list = list.slice(list.length - limit);

        const weights = list.map((m) => Number(m.weightKg)).filter((n) => Number.isFinite(n));
        const fats = list.map((m) => Number(m.bodyFatPct)).filter((n) => Number.isFinite(n));

        return okJson({
          updatedAt,
          targetWeightKg: data.profile?.targetWeightKg ?? null,
          count: list.length,
          summary: {
            weight: weights.length
              ? {
                  first: weights[0],
                  latest: weights[weights.length - 1],
                  min: Math.min(...weights),
                  max: Math.max(...weights),
                  delta: Number((weights[weights.length - 1] - weights[0]).toFixed(2))
                }
              : null,
            bodyFatPct: fats.length
              ? {
                  first: fats[0],
                  latest: fats[fats.length - 1],
                  min: Math.min(...fats),
                  max: Math.max(...fats),
                  delta: Number((fats[fats.length - 1] - fats[0]).toFixed(2))
                }
              : null
          },
          records: list
        });
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'get_reading',
    'Consulta la biblioteca de lectura de Darkness (libros actuales, terminados, por leer, progreso, calificaciones y notas).',
    {
      status: z.string().optional().describe('Filtrar por estado: Leyendo, Terminado, Por leer.'),
      modality: z.string().optional().describe('Filtrar por modalidad: Físico, Kindle, Audiolibro, PDF/Digital.'),
      refresh: z.boolean().optional()
    },
    async ({ status, modality, refresh = false }) => {
      try {
        const { data, updatedAt } = await loadDarknessStore({ refresh });
        let books = Array.isArray(data.books) ? [...data.books] : [];

        if (status) {
          const s = status.trim().toLowerCase();
          books = books.filter((b) => String(b.status || '').toLowerCase() === s);
        }
        if (modality) {
          const m = modality.trim().toLowerCase();
          books = books.filter((b) => String(b.modality || '').toLowerCase() === m);
        }

        return okJson({
          updatedAt,
          count: books.length,
          books: books.map((b) => ({
            id: b.id,
            title: b.title,
            author: b.author,
            modality: b.modality,
            status: b.status,
            startDate: b.startDate || '',
            endDate: b.endDate || '',
            currentPage: b.currentPage ?? 0,
            totalPages: b.totalPages ?? 0,
            rating: b.rating ?? 0,
            comments: b.comments || ''
          }))
        });
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'get_journal',
    'Consulta entradas del diario personal filtrables por fecha, estado de ánimo, etiqueta o texto. Incluye transcripciones limpias y resúmenes de notas de voz; si hay audios nuevos pendientes y autoTranscribe está activo (default: true), los transcribe automáticamente y los guarda en Firestore antes de responder.',
    {
      from: z.string().optional().describe('Fecha inicio YYYY-MM-DD.'),
      to: z.string().optional().describe('Fecha fin YYYY-MM-DD.'),
      mood: z.string().optional().describe('Filtrar por estado de ánimo.'),
      tag: z.string().optional().describe('Filtrar por etiqueta.'),
      search: z.string().optional().describe('Texto a buscar en título, contenido o transcripciones de audio.'),
      includeTranscripts: z
        .boolean()
        .optional()
        .describe('Incluir el texto completo cleanTranscript de las notas de voz (default: true).'),
      autoTranscribe: z
        .boolean()
        .optional()
        .describe('Si es true (default), transcribe automáticamente audios pendientes encontrados en las entradas devueltas.'),
      maxAutoTranscribe: z
        .number()
        .int()
        .min(1)
        .max(5)
        .optional()
        .describe('Máximo de audios pendientes a auto-transcribir en una sola consulta de get_journal (default: 3, máx: 5).'),
      limit: z.number().int().min(1).max(200).optional().describe('Máximo de entradas más recientes (default: 30).'),
      refresh: z.boolean().optional()
    },
    async ({
      from,
      to,
      mood,
      tag,
      search,
      includeTranscripts = true,
      autoTranscribe = true,
      maxAutoTranscribe = 3,
      limit = 30,
      refresh = false
    }) => {
      try {
        let storeSnap = await loadDarknessStore({ refresh });
        const filterEntries = (rawEntries) => {
          let list = [...(Array.isArray(rawEntries) ? rawEntries : [])].sort((a, b) =>
            String(b.date || '').localeCompare(String(a.date || ''))
          );
          if (isValidISO(from)) list = list.filter((e) => String(e.date || '') >= from);
          if (isValidISO(to)) list = list.filter((e) => String(e.date || '') <= to);
          if (mood) {
            const m = mood.trim().toLowerCase();
            list = list.filter((e) => String(e.mood || '').toLowerCase().includes(m));
          }
          if (tag) {
            const t = tag.trim().toLowerCase();
            list = list.filter((e) => Array.isArray(e.tags) && e.tags.some((x) => String(x).toLowerCase() === t));
          }
          if (search) {
            const q = search.trim().toLowerCase();
            list = list.filter((e) => {
              if (String(e.title || '').toLowerCase().includes(q)) return true;
              if (String(e.content || '').toLowerCase().includes(q)) return true;
              const voices = Array.isArray(e.voiceNotes) ? e.voiceNotes : [];
              return voices.some((v) => {
                const t = v?.transcript || {};
                return (
                  String(v?.title || '').toLowerCase().includes(q) ||
                  String(t.summary || '').toLowerCase().includes(q) ||
                  String(t.cleanTranscript || '').toLowerCase().includes(q) ||
                  (Array.isArray(t.keyTopics) && t.keyTopics.some((k) => String(k).toLowerCase().includes(q)))
                );
              });
            });
          }
          return list.slice(0, limit);
        };

        let entries = filterEntries(storeSnap.data.journalEntries);
        let autoTranscribeInfo = null;

        if (autoTranscribe && GEMINI_API_KEY) {
          const pendingIds = entries
            .filter((e) =>
              (Array.isArray(e.voiceNotes) ? e.voiceNotes : []).some(
                (vn) => vn?.storagePath && !(vn?.transcript?.cleanTranscript || vn?.transcript?.summary)
              )
            )
            .map((e) => String(e.id));

          if (pendingIds.length > 0) {
            try {
              const autoRes = await transcribePendingVoiceNotes({
                entryIds: pendingIds,
                limit: maxAutoTranscribe
              });
              autoTranscribeInfo = {
                attempted: autoRes.processed,
                transcribed: autoRes.transcribed,
                errors: autoRes.errors,
                remainingPending: autoRes.remainingPending
              };
              if (autoRes.errors > 0) {
                autoTranscribeInfo.errorDetails = autoRes.results
                  .filter((r) => r.status === 'error')
                  .map((r) => ({ entryDate: r.entryDate, voiceNoteTitle: r.voiceNoteTitle, error: r.error }));
              }
              if (autoRes.transcribed > 0) {
                storeSnap = await loadDarknessStore({ refresh: true });
                entries = filterEntries(storeSnap.data.journalEntries);
              }
            } catch (err) {
              autoTranscribeInfo = {
                attempted: 0,
                transcribed: 0,
                errors: 1,
                error: err?.message || String(err)
              };
            }
          }
        }

        const payload = {
          updatedAt: storeSnap.updatedAt,
          count: entries.length,
          entries: entries.map((e) => {
            const voiceNotes = Array.isArray(e.voiceNotes)
              ? e.voiceNotes.map((vn) => extractVoiceTranscriptSummary(vn, includeTranscripts))
              : [];
            return {
              id: e.id,
              date: e.date,
              title: e.title,
              mood: e.mood || '',
              tags: e.tags || [],
              content: e.content || '',
              hasAttachment: Boolean(e.attachmentName || e.attachmentData),
              hasVoiceNotes: voiceNotes.length > 0,
              voiceNotesCount: voiceNotes.length,
              voiceNotesPendingTranscript: voiceNotes.filter((v) => v.hasAudio && !v.hasTranscript).length,
              voiceNotes
            };
          })
        };
        if (autoTranscribeInfo) {
          payload.autoTranscribe = autoTranscribeInfo;
        }
        return okJson(payload);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'transcribe_journal_audio',
    'Transcribe y limpia (sin muletillas, con resumen y temas clave) notas de voz del diario almacenadas en Firebase Storage usando Gemini API, y guarda el resultado en Firestore para consultas futuras.',
    {
      entryId: z.string().optional().describe('ID de una entrada específica del diario para transcribir sus audios.'),
      from: z.string().optional().describe('Fecha inicio YYYY-MM-DD (opcional si no se pasa entryId).'),
      to: z.string().optional().describe('Fecha fin YYYY-MM-DD (opcional si no se pasa entryId).'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(15)
        .optional()
        .describe('Máximo de audios a transcribir en esta llamada (default: 5, máx: 15).'),
      force: z
        .boolean()
        .optional()
        .describe('Si es true, vuelve a transcribir audios que ya tienen transcripción guardada (default: false).'),
      includeRaw: z
        .boolean()
        .optional()
        .describe('Si es true, también pide y devuelve rawTranscript literal (default: false).')
    },
    async ({ entryId, from, to, limit = 5, force = false, includeRaw = false }) => {
      try {
        const result = await transcribePendingVoiceNotes({
          entryId,
          from,
          to,
          limit,
          force,
          includeRaw
        });
        return okJson(result);
      } catch (err) {
        return errText(err);
      }
    }
  );

  server.tool(
    'get_finance',
    'Consulta movimientos financieros, totales por categoría, cuentas, deudas, cuentas por cobrar y proyecciones.',
    {
      from: z.string().optional().describe('Fecha inicio YYYY-MM-DD.'),
      to: z.string().optional().describe('Fecha fin YYYY-MM-DD.'),
      type: z.enum(['income', 'expense']).optional().describe('Filtrar por tipo de movimiento.'),
      category: z.string().optional().describe('Filtrar por categoría.'),
      account: z.string().optional().describe('Filtrar por cuenta.'),
      limit: z.number().int().min(1).max(500).optional().describe('Máximo de transacciones más recientes (default: 100).'),
      refresh: z.boolean().optional()
    },
    async ({ from, to, type, category, account, limit = 100, refresh = false }) => {
      try {
        const { data, updatedAt } = await loadDarknessStore({ refresh });
        let txs = [...(Array.isArray(data.transactions) ? data.transactions : [])].sort((a, b) =>
          String(b.date || '').localeCompare(String(a.date || ''))
        );

        if (isValidISO(from)) txs = txs.filter((t) => String(t.date || '') >= from);
        if (isValidISO(to)) txs = txs.filter((t) => String(t.date || '') <= to);
        if (type) txs = txs.filter((t) => t.type === type);
        if (category) {
          const c = category.trim().toLowerCase();
          txs = txs.filter((t) => String(t.category || '').toLowerCase().includes(c));
        }
        if (account) {
          const a = account.trim().toLowerCase();
          txs = txs.filter((t) => String(t.account || '').toLowerCase().includes(a));
        }

        const income = txs.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
        const expense = txs.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);
        const expenseByCategory = {};
        for (const t of txs) {
          if (t.type !== 'expense') continue;
          const key = t.category || 'Sin categoría';
          expenseByCategory[key] = Number(((expenseByCategory[key] || 0) + Number(t.amount || 0)).toFixed(2));
        }

        return okJson({
          updatedAt,
          currency: data.profile?.currency || 'USD',
          summary: {
            transactionCount: txs.length,
            income: Number(income.toFixed(2)),
            expense: Number(expense.toFixed(2)),
            net: Number((income - expense).toFixed(2)),
            expenseByCategory
          },
          financeState: data.finance || null,
          transactions: txs.slice(0, limit).map((t) => ({
            id: t.id,
            date: t.date,
            type: t.type,
            amount: t.amount,
            category: t.category,
            account: t.account,
            description: t.description || ''
          }))
        });
      } catch (err) {
        return errText(err);
      }
    }
  );

  return server;
}

/* ==========================================================================
   Utilidades OAuth 2.1 sin estado (HMAC firmado con clave derivada de MCP_AUTH_TOKEN)
   Compatible con Gemini Connected Apps (RFC 9728 + RFC 8414 + DCR + PKCE S256)
   ========================================================================== */
function getSigningKey() {
  return crypto.createHash('sha256').update(`darkness-mcp-oauth-v1:${MCP_AUTH_TOKEN}`).digest();
}

function base64UrlEncode(buf) {
  return Buffer.from(buf).toString('base64url');
}

function base64UrlDecode(str) {
  return Buffer.from(String(str), 'base64url');
}

function signPayload(obj) {
  const payload = base64UrlEncode(JSON.stringify(obj));
  const sig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySignedPayload(token, expectedType) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSigningKey()).update(payload).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const obj = JSON.parse(base64UrlDecode(payload).toString('utf8'));
    if (!obj || obj.typ !== expectedType) return null;
    if (typeof obj.exp === 'number' && Math.floor(Date.now() / 1000) > obj.exp) return null;
    return obj;
  } catch {
    return null;
  }
}

function safeEqualText(aText, bText) {
  const a = Buffer.from(String(aText || ''), 'utf8');
  const b = Buffer.from(String(bText || ''), 'utf8');
  if (a.length === 0 || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function verifyPkceS256(codeVerifier, codeChallenge) {
  if (!codeVerifier || !codeChallenge) return false;
  const computed = crypto.createHash('sha256').update(String(codeVerifier)).digest('base64url');
  return safeEqualText(computed, codeChallenge);
}

function getBaseUrl(req) {
  if (PUBLIC_BASE_URL) return PUBLIC_BASE_URL;
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `${proto}://${host}`;
}

function escapeHtml(s) {
  return String(s || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Mcp-Session-Id, MCP-Protocol-Version');
  res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id');
}

function sendJson(res, status, obj, extraHeaders = {}) {
  setCorsHeaders(res);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders });
  res.end(JSON.stringify(obj));
}

function renderAuthorizePage({ params, error = '' }) {
  const hiddenInputs = [
    'client_id',
    'redirect_uri',
    'response_type',
    'state',
    'scope',
    'code_challenge',
    'code_challenge_method',
    'resource'
  ]
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .map((k) => `<input type="hidden" name="${k}" value="${escapeHtml(params[k])}">`)
    .join('\n');

  return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Darkness MCP · Autorizar conexión</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: grid;
      place-items: center;
      background: #0a0a0b;
      color: #f4f4f5;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      padding: 20px;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: #121215;
      border: 1px solid #27272a;
      border-radius: 14px;
      padding: 28px 24px;
    }
    .brand {
      font-size: 12px;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: #a1a1aa;
      margin-bottom: 10px;
    }
    h1 { font-size: 20px; font-weight: 600; margin: 0 0 8px; }
    p { font-size: 13px; line-height: 1.5; color: #a1a1aa; margin: 0 0 20px; }
    label { display: block; font-size: 12px; color: #d4d4d8; margin-bottom: 6px; }
    input[type="password"] {
      width: 100%;
      padding: 12px 14px;
      border-radius: 10px;
      border: 1px solid #3f3f46;
      background: #09090b;
      color: #f4f4f5;
      font-size: 16px;
      margin-bottom: 14px;
    }
    input[type="password"]:focus { outline: none; border-color: #d4d4d8; }
    button {
      width: 100%;
      min-height: 44px;
      border: 0;
      border-radius: 10px;
      background: #f4f4f5;
      color: #09090b;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
    }
    button:hover { background: #e4e4e7; }
    .err {
      background: rgba(239, 68, 68, 0.12);
      border: 1px solid rgba(239, 68, 68, 0.35);
      color: #fca5a5;
      font-size: 13px;
      padding: 10px 12px;
      border-radius: 8px;
      margin-bottom: 14px;
    }
    .note { margin-top: 14px; font-size: 11px; color: #71717a; text-align: center; }
  </style>
</head>
<body>
  <main class="card">
    <div class="brand">Darkness · MCP</div>
    <h1>Autorizar acceso de solo lectura</h1>
    <p>Gemini solicita conectarse a tus datos de Darkness en Firestore (hábitos, cuerpo, lectura, diario y finanzas).</p>
    ${error ? `<div class="err">${escapeHtml(error)}</div>` : ''}
    <form method="POST" action="/oauth/authorize">
      ${hiddenInputs}
      <label for="secret">Token secreto (MCP_AUTH_TOKEN)</label>
      <input id="secret" name="secret" type="password" autocomplete="off" required placeholder="Pega tu MCP_AUTH_TOKEN">
      <button type="submit">Autorizar conexión</button>
    </form>
    <div class="note">Acceso de solo lectura · No modifica ni borra tus datos</div>
  </main>
</body>
</html>`;
}

/* ==========================================================================
   Autenticación Bearer en modo HTTP:
   acepta tanto MCP_AUTH_TOKEN estático como access_token OAuth 2.1 firmado
   ========================================================================== */
function isAuthorized(req) {
  const header = String(req.headers.authorization || '');
  const prefix = 'Bearer ';
  if (!header.startsWith(prefix)) return false;
  const provided = header.slice(prefix.length).trim();
  if (!provided) return false;
  if (safeEqualText(provided, MCP_AUTH_TOKEN)) return true;
  return Boolean(verifySignedPayload(provided, 'access'));
}

function readRawBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Body demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readParsedBody(req) {
  const raw = (await readRawBody(req)).trim();
  if (!raw) return {};
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  if (ct.includes('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(raw).entries());
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('JSON inválido');
  }
}

/* ==========================================================================
   Arranque: modo stdio (local) o HTTP Streamable + OAuth 2.1 (Cloud Run)
   ========================================================================== */
async function startStdio() {
  const server = createDarknessMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  logErr('Servidor MCP de Darkness listo (solo lectura, transporte stdio).');
}

async function startHttp() {
  if (!MCP_AUTH_TOKEN || MCP_AUTH_TOKEN.length < 16) {
    throw new Error(
      'En modo HTTP es obligatorio definir MCP_AUTH_TOKEN (mínimo 16 caracteres) para proteger tus datos.'
    );
  }

  const httpServer = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || '/', getBaseUrl(req));
    const urlPath = parsedUrl.pathname;
    const baseUrl = getBaseUrl(req);

    if (req.method === 'OPTIONS') {
      setCorsHeaders(res);
      res.writeHead(204);
      res.end();
      return;
    }

    // 1. Health check
    if (req.method === 'GET' && urlPath === '/health') {
      sendJson(res, 200, { ok: true, service: 'darkness-mcp' });
      return;
    }

    // 2. RFC 9728: OAuth Protected Resource Metadata
    if (
      req.method === 'GET' &&
      (urlPath === '/.well-known/oauth-protected-resource' ||
        urlPath === '/.well-known/oauth-protected-resource/mcp')
    ) {
      sendJson(res, 200, {
        resource: `${baseUrl}/mcp`,
        authorization_servers: [baseUrl],
        bearer_methods_supported: ['header'],
        scopes_supported: ['darkness:read']
      });
      return;
    }

    // 3. RFC 8414: OAuth Authorization Server Metadata (y alias OpenID)
    if (
      req.method === 'GET' &&
      (urlPath === '/.well-known/oauth-authorization-server' ||
        urlPath === '/.well-known/oauth-authorization-server/mcp' ||
        urlPath === '/.well-known/openid-configuration')
    ) {
      sendJson(res, 200, {
        issuer: baseUrl,
        authorization_endpoint: `${baseUrl}/oauth/authorize`,
        token_endpoint: `${baseUrl}/oauth/token`,
        registration_endpoint: `${baseUrl}/oauth/register`,
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
        scopes_supported: ['darkness:read']
      });
      return;
    }

    // 4. RFC 7591: Dynamic Client Registration (DCR)
    if (req.method === 'POST' && urlPath === '/oauth/register') {
      try {
        const body = await readParsedBody(req);
        const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
        const clientId = `darkness-client-${crypto.randomBytes(8).toString('hex')}`;
        sendJson(res, 201, {
          client_id: clientId,
          client_id_issued_at: Math.floor(Date.now() / 1000),
          client_name: body.client_name || 'Gemini Connected App',
          redirect_uris: redirectUris,
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
          token_endpoint_auth_method: body.token_endpoint_auth_method || 'none'
        });
      } catch (err) {
        sendJson(res, 400, { error: 'invalid_client_metadata', error_description: err.message });
      }
      return;
    }

    // 5. OAuth Authorization Endpoint (GET muestra formulario; POST valida MCP_AUTH_TOKEN)
    if (urlPath === '/oauth/authorize') {
      if (req.method === 'GET') {
        const params = Object.fromEntries(parsedUrl.searchParams.entries());
        if (!params.redirect_uri || !params.client_id) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Faltan client_id o redirect_uri.');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(renderAuthorizePage({ params }));
        return;
      }

      if (req.method === 'POST') {
        let params;
        try {
          params = await readParsedBody(req);
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end(err.message);
          return;
        }

        if (!params.redirect_uri || !params.client_id) {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Faltan client_id o redirect_uri.');
          return;
        }

        if (!safeEqualText(String(params.secret || '').trim(), MCP_AUTH_TOKEN)) {
          res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(renderAuthorizePage({ params, error: 'Token secreto incorrecto. Verifica tu MCP_AUTH_TOKEN.' }));
          return;
        }

        const nowSec = Math.floor(Date.now() / 1000);
        const code = signPayload({
          typ: 'code',
          cid: String(params.client_id),
          uri: String(params.redirect_uri),
          cc: String(params.code_challenge || ''),
          ccm: String(params.code_challenge_method || ''),
          scp: String(params.scope || 'darkness:read'),
          iat: nowSec,
          exp: nowSec + AUTH_CODE_TTL_SEC
        });

        let redirectUrl;
        try {
          redirectUrl = new URL(params.redirect_uri);
        } catch {
          res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('redirect_uri inválida.');
          return;
        }
        redirectUrl.searchParams.set('code', code);
        if (params.state) redirectUrl.searchParams.set('state', params.state);

        res.writeHead(302, { Location: redirectUrl.toString() });
        res.end();
        return;
      }

      sendJson(res, 405, { error: 'method_not_allowed' });
      return;
    }

    // 6. OAuth Token Endpoint (authorization_code + refresh_token, PKCE S256)
    if (req.method === 'POST' && urlPath === '/oauth/token') {
      try {
        const body = await readParsedBody(req);
        const grantType = String(body.grant_type || '');
        const nowSec = Math.floor(Date.now() / 1000);

        if (grantType === 'authorization_code') {
          const codeData = verifySignedPayload(String(body.code || ''), 'code');
          if (!codeData) {
            sendJson(res, 400, { error: 'invalid_grant', error_description: 'Código inválido o expirado.' });
            return;
          }
          if (body.redirect_uri && body.redirect_uri !== codeData.uri) {
            sendJson(res, 400, { error: 'invalid_grant', error_description: 'redirect_uri no coincide.' });
            return;
          }
          if (codeData.cc) {
            if (codeData.ccm && codeData.ccm !== 'S256') {
              sendJson(res, 400, { error: 'invalid_grant', error_description: 'Solo se soporta PKCE S256.' });
              return;
            }
            if (!verifyPkceS256(body.code_verifier, codeData.cc)) {
              sendJson(res, 400, { error: 'invalid_grant', error_description: 'Verificación PKCE fallida.' });
              return;
            }
          }

          const accessToken = signPayload({
            typ: 'access',
            cid: codeData.cid,
            scp: codeData.scp || 'darkness:read',
            iat: nowSec,
            exp: nowSec + ACCESS_TOKEN_TTL_SEC
          });
          const refreshToken = signPayload({
            typ: 'refresh',
            cid: codeData.cid,
            scp: codeData.scp || 'darkness:read',
            iat: nowSec,
            exp: nowSec + REFRESH_TOKEN_TTL_SEC
          });

          sendJson(res, 200, {
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: ACCESS_TOKEN_TTL_SEC,
            refresh_token: refreshToken,
            scope: codeData.scp || 'darkness:read'
          });
          return;
        }

        if (grantType === 'refresh_token') {
          const refreshData = verifySignedPayload(String(body.refresh_token || ''), 'refresh');
          if (!refreshData) {
            sendJson(res, 400, { error: 'invalid_grant', error_description: 'refresh_token inválido o expirado.' });
            return;
          }

          const accessToken = signPayload({
            typ: 'access',
            cid: refreshData.cid,
            scp: refreshData.scp || 'darkness:read',
            iat: nowSec,
            exp: nowSec + ACCESS_TOKEN_TTL_SEC
          });
          const newRefreshToken = signPayload({
            typ: 'refresh',
            cid: refreshData.cid,
            scp: refreshData.scp || 'darkness:read',
            iat: nowSec,
            exp: nowSec + REFRESH_TOKEN_TTL_SEC
          });

          sendJson(res, 200, {
            access_token: accessToken,
            token_type: 'Bearer',
            expires_in: ACCESS_TOKEN_TTL_SEC,
            refresh_token: newRefreshToken,
            scope: refreshData.scp || 'darkness:read'
          });
          return;
        }

        sendJson(res, 400, { error: 'unsupported_grant_type' });
      } catch (err) {
        sendJson(res, 400, { error: 'invalid_request', error_description: err.message });
      }
      return;
    }

    // 7. MCP Endpoint
    if (urlPath !== '/mcp') {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    if (!isAuthorized(req)) {
      sendJson(
        res,
        401,
        { error: 'unauthorized', error_description: 'Se requiere autenticación OAuth Bearer.' },
        {
          'WWW-Authenticate': `Bearer realm="darkness-mcp", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`
        }
      );
      return;
    }

    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'Method not allowed (stateless MCP HTTP)' }, { Allow: 'POST' });
      return;
    }

    let body;
    try {
      body = await readParsedBody(req);
    } catch (err) {
      sendJson(res, 400, { error: err.message });
      return;
    }

    const server = createDarknessMcpServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    });

    res.on('close', () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      logErr('Error procesando solicitud MCP HTTP:', err?.message || err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      }
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    logErr(`Servidor MCP de Darkness escuchando en :${PORT}/mcp (OAuth 2.1 + PKCE + DCR, solo lectura).`);
  });
}

async function main() {
  if (MCP_TRANSPORT === 'http') {
    await startHttp();
  } else {
    await startStdio();
  }
}

main().catch((err) => {
  logErr('Error fatal:', err?.message || err);
  process.exit(1);
});
