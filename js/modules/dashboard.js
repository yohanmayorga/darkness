import { getStore, saveStore, todayISO } from '../services/db.js?v=6.9.5';
import { icon } from '../components/icons.js?v=3.3.0';
import { showToast } from '../components/toast.js?v=1.4.0';
import { renderMementoSidebar } from '../components/memento.js?v=7.1.0';
import { escapeHTML, stripHTML, formatDateDMY } from '../utils/text.js?v=4.3.0';
import { addDays, isValidISO, isScheduled, isDone, normalizeHabit } from '../utils/habits.js?v=5.3.0';
import { hudFrameOrnaments, cyberSubStrip } from '../components/hudFrame.js?v=1.5.0';
import {
  renderModuleHero,
  formatCyberTimecode
} from '../components/cyberArt.js?v=2.0.0';

const DECALOGUE = [
  'Habla con una voz profunda y lenta',
  'Apégate a tus hábitos diarios',
  'Haz ejercicios regularmente para mantenerte en forma',
  'Conecta con personas en las que te quieres convertir',
  'Consume contenido que te ayude a mejorar',
  'Evita quejarte, en lugar de eso, enfócate en encontrar soluciones',
  'El mundo no te debe nada y tú no le debes nada',
  'Viste siempre bien. Usa ropa oscura que te haga sentir con confianza',
  'Usa una colonia atractiva y masculina',
  'Manten una actitud seria y misteriosa. No seas un libro abierto'
];

const WORLD_CLOCKS = [
  { id: 'nyc', label: 'Nueva York', tz: 'America/New_York' },
  { id: 'arg', label: 'Argentina', tz: 'America/Argentina/Buenos_Aires' },
  { id: 'mad', label: 'Madrid', tz: 'Europe/Madrid' },
  { id: 'sel', label: 'Seúl', tz: 'Asia/Seoul' },
  { id: 'tyo', label: 'Tokyo', tz: 'Asia/Tokyo' },
  { id: 'pek', label: 'Pekín', tz: 'Asia/Shanghai' }
];

let clockInterval = null;

function formatWorldClock(now, tz) {
  const time = new Intl.DateTimeFormat('es-ES', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(now);
  const weekday = new Intl.DateTimeFormat('es-ES', {
    timeZone: tz,
    weekday: 'short'
  }).format(now).replace('.', '');
  const day = new Intl.DateTimeFormat('es-ES', {
    timeZone: tz,
    day: '2-digit'
  }).format(now);
  return { time, dayLabel: `${weekday} ${day}` };
}

function updateClockBar() {
  const bar = document.getElementById('dash-clock-bar');
  if (!bar) {
    if (clockInterval) {
      clearInterval(clockInterval);
      clockInterval = null;
    }
    return;
  }

  const now = new Date();
  const dayStr = new Intl.DateTimeFormat('es-ES', { weekday: 'short' }).format(now).replace('.', '');
  const dateStr = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric' }).format(now).replace('.', '');
  const timeStr = new Intl.DateTimeFormat('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).format(now);

  const dateEl = bar.querySelector('[data-clock-date]');
  const timeEl = bar.querySelector('[data-clock-time]');
  if (dateEl) dateEl.textContent = `${dayStr} · ${dateStr}`;
  if (timeEl) timeEl.textContent = timeStr;

  WORLD_CLOCKS.forEach(c => {
    const info = formatWorldClock(now, c.tz);
    const timeEl = bar.querySelector(`[data-tz="${c.id}"]`);
    const dayEl = bar.querySelector(`[data-tz-day="${c.id}"]`);
    if (timeEl) timeEl.textContent = info.time;
    if (dayEl) dayEl.textContent = info.dayLabel;
  });

  const stageTc = document.querySelector('[data-cyber-timecode]');
  if (stageTc) {
    stageTc.textContent = formatCyberTimecode(now);
  }
}

export function renderDashboard(container) {
  const store = getStore();
  const today = todayISO();

  // Actualizar columna derecha Memento Mori
  renderMementoSidebar();

  // 1. Métricas de Hábitos (sólo cuentan los programados para hoy) + Racha histórica real
  const normalizedHabits = (store.habits || []).map(h => normalizeHabit({ ...h }, today));
  const todayHabits = normalizedHabits.filter(h => isScheduled(h, today));
  const totalHabits = todayHabits.length;
  const completedToday = todayHabits.filter(h => isDone(h, today)).length;
  const habitsPct = totalHabits > 0 ? Math.round((completedToday / totalHabits) * 100) : 0;

  // Fechas históricas reales con al menos 1 hábito completado (sin límite de 46 días)
  const loggedDatesSet = new Set();
  let earliestHabitDate = today;
  normalizedHabits.forEach(h => {
    if (isValidISO(h.startDate) && h.startDate < earliestHabitDate) {
      earliestHabitDate = h.startDate;
    }
    Object.entries(h.logs || {}).forEach(([iso, done]) => {
      if (done && isValidISO(iso) && iso <= today) {
        loggedDatesSet.add(iso);
        if (iso < earliestHabitDate) earliestHabitDate = iso;
      }
    });
  });

  const totalLoggedDays = loggedDatesSet.size;
  let dailyStreak = 0;
  if (totalLoggedDays > 0) {
    let cursor = loggedDatesSet.has(today) ? today : addDays(today, -1);
    for (let i = 0; i < 5000 && cursor >= earliestHabitDate; i++) {
      if (loggedDatesSet.has(cursor)) {
        dailyStreak++;
      } else {
        const anyScheduled = normalizedHabits.some(h => isScheduled(h, cursor));
        if (anyScheduled) break;
      }
      cursor = addDays(cursor, -1);
    }
  }

  // 2. Métricas Corporales
  const sortedBody = [...store.bodyMetrics].sort((a, b) => b.date.localeCompare(a.date));
  const latestBody = sortedBody[0] || { weightKg: 0, bodyFatPct: 0, waistCm: 0 };
  const weightDiff = store.profile.targetWeightKg
    ? (latestBody.weightKg - store.profile.targetWeightKg).toFixed(1)
    : '0.0';

  // 3. Lectura en curso (sincroniza libros ya iniciados sin fecha de fin)
  let booksMutated = false;
  (store.books || []).forEach(b => {
    if (b.endDate && b.status !== 'Terminado') {
      b.status = 'Terminado';
      booksMutated = true;
    } else if (!b.endDate && b.startDate && b.startDate <= today && b.status === 'Por leer') {
      b.status = 'Leyendo';
      booksMutated = true;
    }
  });
  if (booksMutated) saveStore(store);
  const activeBook = store.books.find(b => b.status === 'Leyendo') || null;

  // 4. Finanzas
  const fin = store.finance;
  const accounts = fin?.accounts;
  const totalTengo = accounts
    ? ['bank', 'binance', 'bolivares', 'cash', 'other'].reduce((acc, k) => acc + (Number(accounts[k]) || 0), 0)
    : null;
  const totalObligations = fin
    ? (fin.projectedExpenses || []).reduce((a, b) => a + (Number(b.amount) || 0), 0)
      + (fin.debts || []).reduce((a, b) => a + (Number(b.amount) || 0), 0)
    : 0;
  const realMoney = totalTengo !== null ? totalTengo - totalObligations : null;

  const totalIncome = store.transactions
    .filter(t => t.type === 'income')
    .reduce((acc, t) => acc + Number(t.amount || 0), 0);
  const totalExpense = store.transactions
    .filter(t => t.type === 'expense')
    .reduce((acc, t) => acc + Number(t.amount || 0), 0);
  const balance = totalTengo !== null ? totalTengo : (totalIncome - totalExpense);
  const currency = store.profile.currency || 'USD';

  // 5. Última entrada del diario
  const latestJournal = [...store.journalEntries].sort((a, b) => b.date.localeCompare(a.date))[0];

  const renderClockNode = c => `
    <div class="cyber-clock-node" title="${c.label}">
      <span class="cyber-clock-city">${c.label}</span>
      <span class="cyber-clock-time" data-tz="${c.id}">--:--</span>
      <span class="cyber-clock-day" data-tz-day="${c.id}">--- --</span>
    </div>
  `;

  const streakSummaryHTML = dailyStreak > 0
    ? (totalLoggedDays > dailyStreak
        ? `Racha actual: <strong class="mono">${dailyStreak}</strong> ${dailyStreak === 1 ? 'día seguido' : 'días seguidos'} (<strong class="mono">${totalLoggedDays}</strong> días cumplidos en total)`
        : `Racha actual: <strong class="mono">${dailyStreak}</strong> ${dailyStreak === 1 ? 'día seguido' : 'días seguidos'} cumpliendo hábitos`)
    : (totalLoggedDays > 0
        ? `Historial: <strong class="mono">${totalLoggedDays}</strong> ${totalLoggedDays === 1 ? 'día cumplido' : 'días cumplidos'}`
        : 'Sin días registrados aún');

  const rawProfileName = (store.profile.name || '').trim();
  const jpDisplayName = !rawProfileName
    ? 'オペレーター'
    : /^yohan(\b|\s)/i.test(rawProfileName)
      ? rawProfileName.replace(/^yohan/i, 'ヨハン')
      : rawProfileName;

  const pendingHabitsCount = Math.max(0, totalHabits - completedToday);

  const heroStageHTML = renderModuleHero({
    moduleKey: 'dashboard',
    eyebrow: `${today} · ${escapeHTML(rawProfileName || 'DARKNESS')}`,
    title: `こんにちは、${escapeHTML(jpDisplayName)}`,
    subtitleHTML: streakSummaryHTML,
    actionsHTML: `
      <a href="#/journal/new" class="btn btn-secondary">${icon('journal')} Escribir en Diario</a>
      <a href="#/habits" class="btn btn-primary">${icon('habits')} Ir a Hábitos</a>
    `
  });

  const latestJournalExcerpt = latestJournal
    ? (() => {
        const plain = stripHTML(latestJournal.content || '').trim();
        return plain.length > 90 ? `${plain.slice(0, 90)}…` : plain;
      })()
    : '';

  container.innerHTML = `
    <section class="cyber-clock-bar" id="dash-clock-bar" aria-label="Fecha, hora local y relojes mundiales">
      ${WORLD_CLOCKS.slice(0, 3).map(renderClockNode).join('')}
      <div class="cyber-clock-main">
        <span class="cyber-clock-main-date" data-clock-date>--- · -- --- ----</span>
        <span class="cyber-clock-main-time" data-clock-time>--:--:--</span>
      </div>
      ${WORLD_CLOCKS.slice(3, 6).map(renderClockNode).join('')}
    </section>

    ${heroStageHTML}

    <section class="grid-kpi" aria-label="Resumen del día">
      <a href="#/habits" class="kpi-card">
        <div class="kpi-top">
          <span>Hábitos de Hoy</span>
          ${icon('habits')}
        </div>
        <div class="kpi-value">${completedToday}/${totalHabits}</div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${habitsPct}%"></div>
        </div>
        <div class="kpi-meta">
          <span class="mono">${habitsPct}%</span>
          <span>· ${pendingHabitsCount > 0 ? `Faltan ${pendingHabitsCount}` : 'Todo completado'}</span>
        </div>
      </a>

      <a href="#/body" class="kpi-card">
        <div class="kpi-top">
          <span>Peso Corporal</span>
          ${icon('body')}
        </div>
        <div class="kpi-value">${latestBody.weightKg || '--'} <small style="font-size:0.78rem;font-weight:400;">kg</small></div>
        <div class="kpi-meta">
          <span>Grasa: <strong class="mono">${latestBody.bodyFatPct || '--'}%</strong></span>
          <span>· Meta: <strong class="mono">${store.profile.targetWeightKg}kg</strong> (${weightDiff > 0 ? '+' + weightDiff : weightDiff})</span>
        </div>
      </a>

      <a href="#/finance" class="kpi-card">
        <div class="kpi-top">
          <span>${realMoney !== null ? 'Disponible para gastar' : 'Balance Neto'}</span>
          ${icon('finance')}
        </div>
        <div class="kpi-value ${realMoney !== null ? (realMoney >= 0 ? 'text-success' : 'text-danger') : ''}">
          ${currency} ${Math.round(realMoney !== null ? realMoney : balance).toLocaleString('en-US')}
        </div>
        <div class="kpi-meta">
          ${realMoney !== null
            ? `Dinero ahorita: <span class="mono">${currency} ${Math.round(totalTengo).toLocaleString('en-US')}</span>`
            : `<span class="text-success mono">+${Math.round(totalIncome).toLocaleString('en-US')}</span> <span>/</span> <span class="text-danger mono">-${Math.round(totalExpense).toLocaleString('en-US')}</span>`}
        </div>
      </a>

      <a href="#/reading" class="kpi-card">
        <div class="kpi-top">
          <span>Lectura Activa</span>
          ${icon('reading')}
        </div>
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          ${activeBook?.coverUrl
            ? `<img src="${escapeHTML(activeBook.coverUrl)}" alt="${escapeHTML(activeBook.title)}" style="width:32px;height:46px;object-fit:cover;border-radius:var(--radius-sm);border:1px solid var(--border-subtle);flex-shrink:0;" />`
            : ''}
          <div style="min-width:0;display:flex;flex-direction:column;gap:2px;">
            <div class="kpi-value" style="font-size:0.9rem;font-family:var(--font-sans);font-weight:600;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
              ${activeBook ? escapeHTML(activeBook.title) : 'Sin lectura activa'}
            </div>
            ${activeBook?.author ? `<span class="text-muted" style="font-size:0.74rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHTML(activeBook.author)}</span>` : ''}
          </div>
        </div>
        <div class="kpi-meta">
          ${activeBook
            ? `<span class="badge badge-silver">${escapeHTML(activeBook.modality)}</span>${activeBook.startDate ? ` <span class="mono">${formatDateDMY(activeBook.startDate)}</span>` : ''}`
            : 'Agrega un libro en Lectura'}
        </div>
      </a>

      <a href="#/journal" class="kpi-card">
        <div class="kpi-top">
          <span>Última Reflexión</span>
          ${icon('journal')}
        </div>
        <div class="kpi-value" style="font-size:0.9rem;font-family:var(--font-sans);font-weight:600;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">
          ${latestJournal ? escapeHTML(latestJournal.title) : 'Sin entradas aún'}
        </div>
        ${latestJournalExcerpt
          ? `<p class="text-secondary" style="font-size:0.74rem;line-height:1.35;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHTML(latestJournalExcerpt)}</p>`
          : ''}
        <div class="kpi-meta">
          ${latestJournal ? `<span class="mono">${formatDateDMY(latestJournal.date)}</span>` : 'Escribe tu primera entrada'}
        </div>
      </a>
    </section>

    <!-- Check-in rápido de hábitos a todo el ancho -->
    <section class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <h2 class="card-title">${icon('habits')} Check-in Rápido de Hoy</h2>
        <a href="#/habits" class="btn btn-ghost btn-sm">Panel completo →</a>
      </div>
      <div id="dash-habits-list" class="dash-habits-strip">
        ${todayHabits.length === 0 ? `<div class="empty-state">Hoy no tienes hábitos programados.</div>` : ''}
        ${todayHabits.map(rawHabit => {
          const h = normalizeHabit({ ...rawHabit }, today);
          const done = isDone(h, today);
          return `
            <div class="dash-habit-chip ${done ? 'done' : ''}">
              <button type="button" class="habit-check-btn ${done ? 'done' : ''}" data-habit-id="${h.id}" aria-label="Marcar ${escapeHTML(h.name)}">
                ${icon('check')}
              </button>
              <span class="dash-habit-icon" aria-hidden="true">${icon(h.icon || 'habits')}</span>
              <span class="dash-habit-name">${escapeHTML(h.name)}</span>
            </div>
          `;
        }).join('')}
      </div>
    </section>

    <!-- Decálogo Personal -->
    <section class="card cyber-frame-wrap" style="margin-bottom:16px;">
      ${hudFrameOrnaments()}
      <div class="card-header">
        <h2 class="card-title">${icon('shield')} Decálogo Personal</h2>
        <span class="cyber-tag">CODE.10</span>
      </div>
      <ol class="decalogue-grid">
        ${DECALOGUE.map((rule, idx) => `
          <li class="decalogue-item">
            <span class="decalogue-num mono">${String(idx + 1).padStart(2, '0')}</span>
            <span class="decalogue-text">${escapeHTML(rule)}</span>
          </li>
        `).join('')}
      </ol>
    </section>
  `;

  // Eventos de check rápido de hábitos
  container.querySelectorAll('[data-habit-id]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-habit-id');
      const currentStore = getStore();
      const habit = currentStore.habits.find(item => item.id === id);
      if (!habit) return;
      if (!habit.logs) habit.logs = {};
      if (habit.logs[today]) delete habit.logs[today];
      else habit.logs[today] = true;
      saveStore(currentStore);
      showToast(habit.logs[today] ? `Hábito completado: ${habit.name}` : `Hábito desmarcado`);
      renderDashboard(container);
    });
  });

  if (clockInterval) clearInterval(clockInterval);
  updateClockBar();
  clockInterval = setInterval(updateClockBar, 1000);
}
