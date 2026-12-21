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
const DARKNESS_UID = (process.env.DARKNESS_UID || '').trim();
const DARKNESS_EMAIL = (process.env.DARKNESS_EMAIL || '').trim();
const CACHE_TTL_MS = Number(process.env.DARKNESS_CACHE_TTL_MS ?? 5000);
const MCP_TRANSPORT = (process.env.MCP_TRANSPORT || (process.env.PORT ? 'http' : 'stdio')).trim().toLowerCase();
const PORT = Number(process.env.PORT || 8080);
const MCP_AUTH_TOKEN = (process.env.MCP_AUTH_TOKEN || '').trim();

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
        projectId: serviceAccount.project_id || FIREBASE_PROJECT_ID
      });
    } else {
      // Cloud Run / entorno GCP con Application Default Credentials
      admin.initializeApp({
        credential: admin.credential.applicationDefault(),
        projectId: FIREBASE_PROJECT_ID
      });
    }
  }

  firestoreDb = admin.firestore();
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
function createDarknessMcpServer() {
  const server = new McpServer({
    name: 'darkness-firestore-mcp',
    version: '1.1.0'
  });

  server.tool(
    'get_summary',
    'Resumen ejecutivo de Darkness: perfil, cumplimiento de hábitos (hoy/7d/30d), peso actual, lectura en curso, balance financiero del mes y tareas pendientes.',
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
        const tasks = Array.isArray(data.tasks) ? data.tasks : [];

        const lastBody = bodyMetrics.length ? bodyMetrics[bodyMetrics.length - 1] : null;
        const prevBody = bodyMetrics.length > 1 ? bodyMetrics[bodyMetrics.length - 2] : null;

        const monthTx = transactions.filter((t) => t.date >= monthStart && t.date <= today);
        const monthIncome = monthTx.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount || 0), 0);
        const monthExpense = monthTx.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount || 0), 0);

        const readingNow = books.filter((b) => String(b.status || '').toLowerCase() === 'leyendo');
        const pendingTasks = tasks.filter((t) => !t.done && !t.completed);

        return okJson({
          updatedAt,
          today,
          profile: {
            name: data.profile?.name || '',
            currency: data.profile?.currency || 'USD',
            heightCm: data.profile?.heightCm ?? null,
            targetWeightKg: data.profile?.targetWeightKg ?? null,
            monthlyBudget: data.profile?.monthlyBudget ?? null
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
            budgetUsedPct:
              data.profile?.monthlyBudget > 0
                ? Number(((monthExpense / Number(data.profile.monthlyBudget)) * 100).toFixed(1))
                : null,
            accounts: data.finance?.accounts || null
          },
          journalEntriesCount: Array.isArray(data.journalEntries) ? data.journalEntries.length : 0,
          pendingTasksCount: pendingTasks.length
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
    'Consulta entradas del diario personal filtrables por fecha, estado de ánimo, etiqueta o texto (excluye archivos adjuntos pesados).',
    {
      from: z.string().optional().describe('Fecha inicio YYYY-MM-DD.'),
      to: z.string().optional().describe('Fecha fin YYYY-MM-DD.'),
      mood: z.string().optional().describe('Filtrar por estado de ánimo.'),
      tag: z.string().optional().describe('Filtrar por etiqueta.'),
      search: z.string().optional().describe('Texto a buscar en título o contenido.'),
      limit: z.number().int().min(1).max(200).optional().describe('Máximo de entradas más recientes (default: 30).'),
      refresh: z.boolean().optional()
    },
    async ({ from, to, mood, tag, search, limit = 30, refresh = false }) => {
      try {
        const { data, updatedAt } = await loadDarknessStore({ refresh });
        let entries = [...(Array.isArray(data.journalEntries) ? data.journalEntries : [])].sort((a, b) =>
          String(b.date || '').localeCompare(String(a.date || ''))
        );

        if (isValidISO(from)) entries = entries.filter((e) => String(e.date || '') >= from);
        if (isValidISO(to)) entries = entries.filter((e) => String(e.date || '') <= to);
        if (mood) {
          const m = mood.trim().toLowerCase();
          entries = entries.filter((e) => String(e.mood || '').toLowerCase().includes(m));
        }
        if (tag) {
          const t = tag.trim().toLowerCase();
          entries = entries.filter((e) => Array.isArray(e.tags) && e.tags.some((x) => String(x).toLowerCase() === t));
        }
        if (search) {
          const q = search.trim().toLowerCase();
          entries = entries.filter(
            (e) =>
              String(e.title || '').toLowerCase().includes(q) ||
              String(e.content || '').toLowerCase().includes(q)
          );
        }

        entries = entries.slice(0, limit);

        return okJson({
          updatedAt,
          count: entries.length,
          entries: entries.map((e) => ({
            id: e.id,
            date: e.date,
            title: e.title,
            mood: e.mood || '',
            tags: e.tags || [],
            content: e.content || '',
            hasAttachment: Boolean(e.attachmentName || e.attachmentData)
          }))
        });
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
          monthlyBudget: data.profile?.monthlyBudget ?? null,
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

  server.tool(
    'get_tasks',
    'Consulta listas y tareas de Darkness.',
    {
      status: z.enum(['all', 'pending', 'done']).optional().describe('Filtrar por estado (default: pending).'),
      listId: z.string().optional().describe('Filtrar por ID de lista.'),
      refresh: z.boolean().optional()
    },
    async ({ status = 'pending', listId, refresh = false }) => {
      try {
        const { data, updatedAt } = await loadDarknessStore({ refresh });
        const lists = Array.isArray(data.taskLists) ? data.taskLists : [];
        let tasks = Array.isArray(data.tasks) ? [...data.tasks] : [];

        if (listId) tasks = tasks.filter((t) => t.listId === listId);
        if (status === 'pending') tasks = tasks.filter((t) => !t.done && !t.completed);
        if (status === 'done') tasks = tasks.filter((t) => Boolean(t.done || t.completed));

        return okJson({
          updatedAt,
          lists,
          count: tasks.length,
          tasks
        });
      } catch (err) {
        return errText(err);
      }
    }
  );

  return server;
}

/* ==========================================================================
   Autenticación Bearer en modo HTTP (comparación en tiempo constante)
   ========================================================================== */
function isAuthorized(req) {
  const header = String(req.headers.authorization || '');
  const prefix = 'Bearer ';
  if (!header.startsWith(prefix)) return false;
  const provided = header.slice(prefix.length).trim();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(MCP_AUTH_TOKEN, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    const MAX_BYTES = 1024 * 1024;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BYTES) {
        reject(new Error('Body demasiado grande'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve(undefined);
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

/* ==========================================================================
   Arranque: modo stdio (local) o HTTP Streamable (Google Cloud Run)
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
    const urlPath = (req.url || '/').split('?')[0];

    if (req.method === 'GET' && urlPath === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'darkness-mcp' }));
      return;
    }

    if (urlPath !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    if (!isAuthorized(req)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Unauthorized' }));
      return;
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json', Allow: 'POST' });
      res.end(JSON.stringify({ error: 'Method not allowed (stateless MCP HTTP)' }));
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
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
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Internal server error' }));
      }
    }
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    logErr(`Servidor MCP de Darkness escuchando en :${PORT}/mcp (solo lectura, HTTPS via Cloud Run).`);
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
