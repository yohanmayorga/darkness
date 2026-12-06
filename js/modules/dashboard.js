import { getStore, saveStore, todayISO } from '../services/db.js?v=6.9.5';
import { icon } from '../components/icons.js?v=3.3.0';
import { showToast } from '../components/toast.js?v=1.4.0';
import { renderMementoSidebar } from '../components/memento.js?v=1.6.0';
import { escapeHTML, stripHTML, formatDateDMY } from '../utils/text.js?v=4.3.0';
import { addDays, isValidISO, isScheduled, isDone, normalizeHabit } from '../utils/habits.js?v=5.2.0';
import { hudFrameOrnaments } from '../components/hudFrame.js?v=1.0.0';
import { fetchSeasonOverview, parseRaceDateTime, resolveRaceTimeline } from '../services/f1.js?v=1.1.0';
import { getTeamMeta } from '../components/f1Teams.js?v=1.0.0';
import {
  renderModuleHero,
  formatCyberTimecode
} from '../components/cyberArt.js?v=1.7.0';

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
  const pendingTasksCount = (store.tasks || []).filter(t => t.status !== 'done').length;
  const highTasksCount = (store.tasks || []).filter(t => t.priority === 'high' && t.status !== 'done').length;
  const liqAmount = realMoney !== null ? realMoney : balance;
  const fmtQuickMoney = val => new Intl.NumberFormat('es-ES', {
    style: 'currency',
    currency,
    maximumFractionDigits: 0
  }).format(Number(val) || 0);

  const dashHabSpan = habitsPct >= 80
    ? `<span class="cyber-tw-ok">${completedToday}/${totalHabits} hábitos (${habitsPct}%)</span>`
    : habitsPct >= 40
      ? `<span class="cyber-tw-warn">${completedToday}/${totalHabits} hábitos (${habitsPct}%)</span>`
      : `<span class="cyber-tw-err">${completedToday}/${totalHabits} hábitos (${habitsPct}%)</span>`;

  const dashLiqSpan = liqAmount >= 0
    ? `<span class="cyber-tw-ok">${escapeHTML(fmtQuickMoney(liqAmount))}</span>`
    : `<span class="cyber-tw-err">${escapeHTML(fmtQuickMoney(liqAmount))}</span>`;

  const dashTaskSpan = highTasksCount > 0
    ? `<span class="cyber-tw-err">${highTasksCount} tarea(s) crítica(s)</span>`
    : pendingTasksCount > 0
      ? `<span class="cyber-tw-warn">${pendingTasksCount} tarea(s) en cola</span>`
      : `<span class="cyber-tw-ok">cola táctica despejada</span>`;

  const dashBookFragment = activeBook
    ? ` · enlace cognitivo en <span class="cyber-tw-hi">${escapeHTML(activeBook.title)}</span>`
    : '';

  const dashBodyFragment = latestBody.weightKg > 0
    ? ` · chasis en <span class="cyber-tw-hi">${latestBody.weightKg} kg</span>`
    : '';

  const dashCyberSummaryHTML = `CORE.OVERVIEW // Sincronización diaria en ${dashHabSpan}, racha activa de <span class="cyber-tw-hi">${dailyStreak}d</span>, liquidez neta en ${dashLiqSpan} y ${dashTaskSpan}${dashBodyFragment}${dashBookFragment}. ${pendingHabitsCount > 0 ? `Foco inmediato: cerrar <span class="cyber-tw-err">${pendingHabitsCount} protocolo(s)</span> antes del corte nocturno.` : `Todos los sistemas del día operan al <span class="cyber-tw-ok">100% de eficiencia</span>.`}`;

  const heroStageHTML = renderModuleHero({
    moduleKey: 'dashboard',
    eyebrow: `${today} · OPERADOR: ${escapeHTML(rawProfileName || 'DARKNESS')}`,
    title: `こんにちは、${escapeHTML(jpDisplayName)}`,
    subtitleHTML: `${streakSummaryHTML} · Hoy: <strong class="mono">${completedToday}/${totalHabits}</strong> hábitos (${habitsPct}%)`,
    cyberSummaryHTML: dashCyberSummaryHTML,
    actionsHTML: `
      <a href="#/journal/new" class="btn btn-secondary">${icon('journal')} Escribir en Diario</a>
      <a href="#/habits" class="btn btn-primary">${icon('habits')} Ir a Hábitos</a>
    `
  });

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

    <section class="cyber-hud-strip" aria-hidden="true">
      <div class="cyber-hud-left">
        <span class="cyber-tag">SYS // ACTIVE</span>
        <svg class="cyber-barcode" viewBox="0 0 88 12" width="62" height="10" fill="currentColor">
          <rect x="0" y="0" width="3" height="12"/><rect x="5" y="0" width="1" height="12"/><rect x="8" y="0" width="4" height="12"/>
          <rect x="14" y="0" width="2" height="12"/><rect x="18" y="0" width="1" height="12"/><rect x="21" y="0" width="5" height="12"/>
          <rect x="28" y="0" width="2" height="12"/><rect x="32" y="0" width="3" height="12"/><rect x="37" y="0" width="1" height="12"/>
          <rect x="40" y="0" width="4" height="12"/><rect x="46" y="0" width="2" height="12"/><rect x="50" y="0" width="3" height="12"/>
          <rect x="55" y="0" width="1" height="12"/><rect x="58" y="0" width="5" height="12"/><rect x="65" y="0" width="2" height="12"/>
          <rect x="69" y="0" width="4" height="12"/><rect x="75" y="0" width="1" height="12"/><rect x="78" y="0" width="3" height="12"/>
          <rect x="83" y="0" width="5" height="12"/>
        </svg>
        <span class="cyber-hud-hide-sm">&gt;&gt; SURVIVAL_INDEX // SEC_01</span>
      </div>
      <div class="cyber-hazard-bar cyber-hud-hide-sm"></div>
      <div class="cyber-hud-right">
        <span class="cyber-crosses">✕ ✕</span>
        <span>»»»</span>
      </div>
    </section>

    <section class="grid-kpi">
      <div class="kpi-card cyber-reticle-wrap">
        <svg class="cyber-reticle-bg" viewBox="0 0 100 100" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="50" cy="50" r="42" stroke-width="1.5" stroke-dasharray="18 6 8 6"/>
          <circle cx="50" cy="50" r="28" stroke-width="2" stroke-dasharray="28 10"/>
          <circle cx="50" cy="50" r="12" stroke-width="1.5"/>
          <line x1="50" y1="0" x2="50" y2="100" stroke-width="1"/>
          <line x1="0" y1="50" x2="100" y2="50" stroke-width="1"/>
        </svg>
        <div class="kpi-top">
          <span>Hábitos de Hoy</span>
          ${icon('habits')}
        </div>
        <div class="kpi-value">${completedToday}/${totalHabits}</div>
        <div class="progress-track">
          <div class="progress-fill" style="width: ${habitsPct}%"></div>
        </div>
        <div class="kpi-meta"><span class="mono">${habitsPct}%</span> completado hoy</div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span>Peso Corporal</span>
          ${icon('body')}
        </div>
        <div class="kpi-value">${latestBody.weightKg || '--'} <small style="font-size:0.78rem;font-weight:400;">kg</small></div>
        <div class="kpi-meta">
          <span>Grasa: <strong class="mono">${latestBody.bodyFatPct || '--'}%</strong></span>
          <span>· Meta: <strong class="mono">${store.profile.targetWeightKg}kg</strong> (${weightDiff > 0 ? '+' + weightDiff : weightDiff})</span>
        </div>
      </div>

      <div class="kpi-card">
        <div class="kpi-top">
          <span>Lectura Activa</span>
          ${icon('reading')}
        </div>
        <div class="kpi-value" style="font-size:0.96rem;font-family:var(--font-sans);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${activeBook ? activeBook.title : 'Sin lectura activa'}
        </div>
        <div class="kpi-meta">
          ${activeBook ? `<span class="badge badge-silver">${activeBook.modality}</span> <span class="mono">${activeBook.status}</span>` : 'Agrega un libro en #/reading'}
        </div>
      </div>

      <div class="kpi-card">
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
      </div>
    </section>

    <!-- Resumen F1 (1/4) + Decálogo Personal (3/4) -->
    <div class="dash-decalogue-f1-grid">
      <section class="card cyber-frame-wrap dash-f1-card" id="dash-f1-card">
        ${hudFrameOrnaments()}
        <div class="card-header">
          <h2 class="card-title">${icon('flag')} Fórmula 1</h2>
          <a href="#/f1" class="btn btn-ghost btn-sm">Ver F1 →</a>
        </div>
        <div class="dash-f1-body" id="dash-f1-body">
          <div class="empty-state" style="padding:18px 8px;">Sincronizando F1...</div>
        </div>
      </section>

      <section class="card cyber-frame-wrap">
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
    </div>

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

    <div class="grid-2">
      <!-- Lectura + Diario -->
        <section class="card">
          <div class="card-header">
            <h2 class="card-title">${icon('reading')} Libro en Curso</h2>
            <a href="#/reading" class="btn btn-ghost btn-sm">Biblioteca →</a>
          </div>
          ${activeBook ? `
            <div class="book-card">
              <div class="book-header">
                <div class="book-cover">
                  ${activeBook.coverUrl ? `<img src="${activeBook.coverUrl}" alt="${activeBook.title}"/>` : 'LIBRO'}
                </div>
                <div class="book-info">
                  <div class="book-title">${activeBook.title}</div>
                  <div class="book-author">${activeBook.author}</div>
                  <div class="book-badges">
                    <span class="badge badge-silver">${activeBook.modality}</span>
                    <span class="badge mono">Inicio: ${activeBook.startDate ? formatDateDMY(activeBook.startDate) : 'N/A'}</span>
                  </div>
                </div>
              </div>
              ${activeBook.comments ? `<div class="book-notes">"${activeBook.comments}"</div>` : ''}
            </div>
          ` : `<div class="empty-state">No hay libros activos.</div>`}
        </section>

        <section class="card">
          <div class="card-header">
            <h2 class="card-title">${icon('journal')} Última Reflexión del Diario</h2>
            <a href="#/journal" class="btn btn-ghost btn-sm">Abrir diario →</a>
          </div>
          ${latestJournal ? `
            <div>
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">
                <strong style="font-size:0.84rem;font-weight:500;">${latestJournal.title}</strong>
                <span class="badge mono">${formatDateDMY(latestJournal.date)}</span>
              </div>
              <p class="text-secondary" style="font-size:0.8rem;line-height:1.5;">${(() => {
                const plain = stripHTML(latestJournal.content || '');
                return escapeHTML(plain.length > 220 ? plain.slice(0, 220) + '…' : plain);
              })()}</p>
            </div>
          ` : `<div class="empty-state">Aún no hay entradas en el diario.</div>`}
        </section>
    </div>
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

  hydrateDashboardF1Card(container);
}

async function hydrateDashboardF1Card(container) {
  const body = container.querySelector('#dash-f1-body');
  if (!body) return;

  try {
    const data = await fetchSeasonOverview('current', false);
    if (!document.body.contains(body)) return;

    const top3 = (data.driverStandings || []).slice(0, 3);
    const leaderTeam = data.constructorStandings?.[0] || null;
    const lastRace = data.lastRace || null;
    const lastWinner = lastRace?.Results?.[0] || null;
    const { nextRace } = resolveRaceTimeline(data.races || []);

    const nextDate = nextRace ? parseRaceDateTime(nextRace.date, nextRace.time) : null;
    const nextLabel = nextDate
      ? new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(nextDate)
      : '—';

    const leaderTeamMeta = leaderTeam ? getTeamMeta(leaderTeam.Constructor) : null;

    body.innerHTML = `
      <div class="dash-f1-block">
        <span class="dash-f1-label">Top 3 Mundial · ${escapeHTML(data.season)}</span>
        ${top3.length ? `
          <div class="dash-f1-top3">
            ${top3.map(d => {
              const tm = getTeamMeta(d.Constructors?.[0]);
              return `
                <div class="dash-f1-driver-row ${d.position === '1' ? 'is-p1' : ''}" style="--f1-team-color:${tm.colorVar}">
                  <span><strong>P${escapeHTML(d.position)}</strong> ${escapeHTML(d.Driver.code || d.Driver.familyName)}</span>
                  <span class="f1-mono">${escapeHTML(d.points)} pts</span>
                </div>
              `;
            }).join('')}
          </div>
        ` : `<div class="dash-f1-race-mini"><span>Sin clasificación aún</span></div>`}
      </div>

      ${leaderTeam ? `
        <div class="dash-f1-block">
          <span class="dash-f1-label">Escudería Líder</span>
          <div class="dash-f1-team-row" style="--f1-team-color:${leaderTeamMeta.colorVar}">
            <span class="dash-f1-team-name">
              ${leaderTeamMeta.svg}
              <span>${escapeHTML(leaderTeam.Constructor.name)}</span>
            </span>
            <span class="f1-mono">${escapeHTML(leaderTeam.points)} pts</span>
          </div>
        </div>
      ` : ''}

      <div class="dash-f1-block">
        <span class="dash-f1-label">Última Carrera</span>
        <div class="dash-f1-race-mini">
          ${lastRace
            ? `<strong>${escapeHTML(lastRace.raceName)}</strong><span>${lastWinner ? `P1: ${escapeHTML(lastWinner.Driver.code || lastWinner.Driver.familyName)}` : 'Sin ganador'}</span>`
            : `<strong>Sin carreras</strong><span>Temporada por iniciar</span>`}
        </div>
      </div>

      <div class="dash-f1-block">
        <span class="dash-f1-label">Próxima Carrera</span>
        <div class="dash-f1-race-mini">
          ${nextRace
            ? `<strong>R${escapeHTML(nextRace.round)} · ${escapeHTML(nextRace.raceName)}</strong><span>${escapeHTML(nextLabel)}</span>`
            : `<strong>Temporada cerrada</strong><span>${escapeHTML(String((data.races || []).length))} rondas</span>`}
        </div>
      </div>
    `;
  } catch {
    if (document.body.contains(body)) {
      body.innerHTML = `<div class="empty-state" style="padding:14px 8px;">No se pudo cargar F1. <a href="#/f1" style="text-decoration:underline;">Abrir sección</a></div>`;
    }
  }
}
