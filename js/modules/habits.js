import { getStore, saveStore, generateId, todayISO } from '../services/db.js?v=6.9.5';
import { icon } from '../components/icons.js?v=3.3.0';
import { openModal, closeModal } from '../components/modal.js?v=1.4.0';
import { showToast } from '../components/toast.js?v=1.4.0';
import { escapeHTML } from '../utils/text.js?v=1.4.0';
import { hudFrameOrnaments, asideCyberDecal, cyberSubStrip } from '../components/hudFrame.js?v=1.3.1';
import { attachChartZoom, formatZoomLabel } from '../utils/chartZoom.js?v=1.0.0';
import { renderModuleHero } from '../components/cyberArt.js?v=1.9.2';
import {
  addDays, parseISO, isValidISO,
  ALL_DAYS, WORK_DAYS, WEEKEND_DAYS, WEEK_ORDER, DAY_SHORT, DAY_LETTER,
  TIME_OF_DAY, TIME_ORDER, HABIT_CATEGORIES, HABIT_ICONS,
  isScheduled, isDone, offReason, dayStats, rangeSeries, aggregate,
  habitRate, habitStreak, bestStreak,
  formatShort, formatLong, scheduleLabel, pctText, generateAdvice, generateHabitSummary,
  generateCyberHabitTelemetry
} from '../utils/habits.js?v=5.3.0';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const CAL_WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const RANGES = [
  { key: 7, label: '7D' },
  { key: 30, label: '30D' },
  { key: 90, label: '90D' },
  { key: 'all', label: 'Todo' }
];

// Estado de la vista mientras navegas por la app
const state = { selectedDate: null, calYear: null, calMonth: null, range: 'all', zoom: 1, habitFilter: 'all' };

const esc = v => escapeHTML(String(v ?? ''));

/* ==========================================================================
   Punto de entrada
   ========================================================================== */
export function renderHabits(container) {
  const store = getStore();
  const habits = store.habits || [];
  const today = todayISO();

  if (!state.selectedDate || state.selectedDate > today) state.selectedDate = today;
  if (state.habitFilter !== 'all' && !habits.some(h => h.id === state.habitFilter)) {
    state.habitFilter = 'all';
  }
  const selectedHabit = state.habitFilter === 'all' ? null : habits.find(h => h.id === state.habitFilter) || null;
  const chartHabits = selectedHabit ? [selectedHabit] : habits;
  if (state.calYear === null) {
    const d = parseISO(state.selectedDate);
    state.calYear = d.getFullYear();
    state.calMonth = d.getMonth();
  }

  const todayStat = dayStats(habits, today);

  // Promedio diario de todo el histórico (días con al menos 1 hábito programado hasta hoy)
  let allTimeDailyAvg = null;
  if (habits.length) {
    let earliest = today;
    habits.forEach(h => {
      if (isValidISO(h.startDate) && h.startDate < earliest) earliest = h.startDate;
    });
    if (earliest <= today) {
      const allDaysWithSchedule = rangeSeries(habits, earliest, today).filter(d => d.pct !== null);
      if (allDaysWithSchedule.length) {
        allTimeDailyAvg = allDaysWithSchedule.reduce((sum, d) => sum + d.pct, 0) / allDaysWithSchedule.length;
      }
    }
  }

  const avgLvlClass = allTimeDailyAvg === null
    ? ''
    : allTimeDailyAvg >= 0.8
      ? 'is-high'
      : allTimeDailyAvg >= 0.4
        ? 'is-mid'
        : 'is-low';

  const headerAvgHTML = allTimeDailyAvg !== null
    ? `<span class="cyber-stage-title-sep" aria-hidden="true">|</span><span class="cyber-stage-title-pct ${avgLvlClass}">${pctText(allTimeDailyAvg)}</span><span class="cyber-stage-title-meta">promedio de cumplimiento</span>`
    : '';

  container.innerHTML = `
    ${renderModuleHero({
      moduleKey: 'habits',
      eyebrow: `DISCIPLINA DIARIA · ${today}`,
      title: 'Hábitos',
      titleHTML: `Hábitos${headerAvgHTML}`,
      subtitleHTML: `Sólo cuentan los programados para cada día · Hoy <strong class="mono">${todayStat.done}/${todayStat.total}</strong> completados`,
      cyberSummaryHTML: generateCyberHabitTelemetry(habits, today, allTimeDailyAvg),
      actionsHTML: `
        <button type="button" class="btn btn-secondary" id="btn-manage-habits">${icon('settings')} Gestionar hábitos</button>
        <button type="button" class="btn btn-primary" id="btn-new-habit">${icon('plus')} Nuevo hábito</button>
      `
    })}

    ${cyberSubStrip({
      code: 'SYS.02 // SYNC',
      spec: 'HABIT_PROTOCOL // DAILY DISCIPLINE MATRIX',
      tag: 'U02 · RX-02'
    })}

    <section class="habit-visual-grid">
      <div class="card habit-daily-cyber-card cyber-frame-wrap">
        ${hudFrameOrnaments()}
        ${buildDailyCyberProgress(habits, today)}
      </div>

      <div class="card habit-chart-card cyber-frame-wrap">
        ${hudFrameOrnaments()}
        <div class="card-header" style="flex-wrap:wrap;gap:8px;">
          <h2 class="card-title">${icon('dashboard')} Evolución del cumplimiento</h2>
          <div class="habit-chart-controls">
            ${habits.length ? `
              <select id="select-habit-filter" class="habit-filter-select" aria-label="Filtrar gráfica por hábito">
                <option value="all"${!selectedHabit ? ' selected' : ''}>Todos los hábitos</option>
                ${habits.map(h => `<option value="${esc(h.id)}"${state.habitFilter === h.id ? ' selected' : ''}>${esc(h.name)}</option>`).join('')}
              </select>
            ` : ''}
            <div style="display:inline-flex;align-items:center;gap:2px;" role="group" aria-label="Zoom de la gráfica">
              <button type="button" class="btn btn-secondary btn-sm" id="btn-hc-zoom-out" title="Alejar zoom">−</button>
              <button type="button" class="btn btn-secondary btn-sm mono" id="btn-hc-zoom-reset" title="Restablecer zoom">${formatZoomLabel(state.zoom)}</button>
              <button type="button" class="btn btn-secondary btn-sm" id="btn-hc-zoom-in" title="Acercar zoom">+</button>
            </div>
            <div class="habit-range" role="group" aria-label="Rango de la gráfica">
              ${RANGES.map(r => `
                <button type="button" class="habit-range-btn ${state.range === r.key ? 'active' : ''}" data-range="${r.key}">${r.label}</button>
              `).join('')}
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-hc-reset-filters" title="Restablecer hábito, rango y zoom">Borrar filtros</button>
          </div>
        </div>
        ${buildChart(chartHabits, today, selectedHabit)}
        ${buildAdvice(habits, today, selectedHabit)}
      </div>
    </section>

    ${buildKpis(habits, today)}

    <div class="habit-layout">
      <section class="card habit-day">${buildDayPanel(habits, today)}</section>
      <aside class="habit-aside">
        <section class="card habit-calendar" aria-label="Calendario de cumplimiento">${buildCalendar(habits, today)}</section>
        <section class="card habit-summary-card" aria-label="Resumen general de hábitos">${buildHabitsSummary(habits, today)}</section>
        ${asideCyberDecal({ code: 'SYS.01', label: 'HABIT PROTOCOL', tag: 'STREAK // SYNC' })}
      </aside>
    </div>
  `;

  bindEvents(container, today);
}

/* ==========================================================================
   Gráfica de evolución (barras diarias + media móvil de 7 días)
   ========================================================================== */
function buildChart(habits, today, selectedHabit = null) {
  if (!habits.length) {
    return `<div class="empty-state">Crea tu primer hábito para empezar a medir tu evolución.</div>`;
  }

  const earliest = habits.reduce((min, h) => (h.startDate < min ? h.startDate : min), today);
  let from = state.range === 'all' ? earliest : addDays(today, -(state.range - 1));
  if (state.range === 'all' && from > addDays(today, -6)) from = addDays(today, -6);

  const series = rangeSeries(habits, from, today);
  const withData = series.filter(d => d.pct !== null);
  const summary = aggregate(series);

  if (!withData.length || from > today) {
    return `<div class="empty-state">Aún no hay días registrados en este rango.</div>`;
  }

  const W = 1000;
  const H = 200;
  const n = series.length;
  const slot = W / n;
  const barW = Math.min(slot * 0.64, 46);

  // Media móvil de 7 días (sólo días con hábitos programados)
  const avgPoints = [];
  series.forEach((d, i) => {
    const win = series.slice(Math.max(0, i - 6), i + 1).filter(x => x.pct !== null);
    if (d.pct === null || !win.length) return;
    const avg = win.reduce((a, x) => a + x.pct, 0) / win.length;
    avgPoints.push(`${(i * slot + slot / 2).toFixed(2)},${(H - avg * H).toFixed(2)}`);
  });

  const bars = series.map((d, i) => {
    const x = (i * slot + (slot - barW) / 2).toFixed(2);
    const hitX = (i * slot).toFixed(2);
    const label = d.pct === null
      ? `${formatShort(d.iso)} · Sin hábitos programados`
      : `${formatShort(d.iso)} · ${d.done}/${d.total} · ${pctText(d.pct)}`;
    const cls = ['hc-bar'];
    if (d.pct === 1) cls.push('is-full');
    if (d.pct !== null) {
      if (d.pct >= 0.8) cls.push('is-high');
      else if (d.pct >= 0.4) cls.push('is-mid');
      else cls.push('is-low');
    }
    if (d.iso === state.selectedDate) cls.push('is-selected');
    let bar = '';
    if (d.pct !== null) {
      const h = Math.max(d.pct * H, 3);
      bar = `<rect class="${cls.join(' ')}" x="${x}" y="${(H - h).toFixed(2)}" width="${barW.toFixed(2)}" height="${h.toFixed(2)}" rx="2"/>`;
    }
    return `${bar}<rect class="hc-hit" x="${hitX}" y="0" width="${slot.toFixed(2)}" height="${H}" data-day="${d.iso}"><title>${label}</title></rect>`;
  }).join('');

  const mid = series[Math.floor((n - 1) / 2)];
  const xLabels = n > 1
    ? `<span>${formatShort(series[0].iso)}</span>${n > 6 ? `<span>${formatShort(mid.iso)}</span>` : ''}<span>${formatShort(today)}</span>`
    : `<span>${formatShort(today)}</span>`;

  return `
    <div class="hc-summary">
      <span class="hc-summary-value mono">${pctText(summary.rate)}</span>
      <span class="text-muted">${selectedHabit ? `cumplimiento de <strong>${esc(selectedHabit.name)}</strong>` : 'promedio del período'} · <span class="mono">${summary.done}/${summary.total}</span> cumplidos</span>
    </div>
    <div class="hc-wrap">
      <div class="hc-yaxis mono" aria-hidden="true"><span>100%</span><span>50%</span><span>0%</span></div>
      <div class="hc-scroll-wrap">
        <div class="hc-plot" style="width:${state.zoom * 100}%;min-width:100%;">
          <svg class="hc-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Cumplimiento diario">
          <defs>
            <linearGradient id="hc-grad-high" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stop-color="var(--status-success-bg)" />
              <stop offset="100%" stop-color="var(--status-success)" />
            </linearGradient>
            <linearGradient id="hc-grad-mid" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stop-color="var(--cyber-yellow-border)" />
              <stop offset="100%" stop-color="var(--cyber-yellow)" />
            </linearGradient>
            <linearGradient id="hc-grad-low" x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stop-color="var(--status-danger-bg)" />
              <stop offset="100%" stop-color="var(--status-danger)" />
            </linearGradient>
          </defs>
          <line class="hc-grid" x1="0" y1="0.5" x2="${W}" y2="0.5"/>
          <line class="hc-grid" x1="0" y1="${H / 2}" x2="${W}" y2="${H / 2}"/>
          <line class="hc-grid" x1="0" y1="${H - 0.5}" x2="${W}" y2="${H - 0.5}"/>
          ${bars}
          ${avgPoints.length > 1 ? `<polyline class="hc-line" points="${avgPoints.join(' ')}"/>` : ''}
        </svg>
        <div class="hc-xaxis mono">${xLabels}</div>
        </div>
      </div>
    </div>
    <div class="hc-legend">
      <span><i class="hc-key-bar"></i>Cumplimiento diario</span>
      <span><i class="hc-key-full"></i>Día completo</span>
      <span><i class="hc-key-line"></i>Media móvil 7 días</span>
    </div>
  `;
}

function buildAdvice(habits, today, selectedHabit = null) {
  if (!habits.length) return '';
  const label = selectedHabit
    ? `RESUMEN DEL HÁBITO · ${esc(selectedHabit.name).toUpperCase()}`
    : 'CONSEJO DE HOY';
  const tips = selectedHabit
    ? generateHabitSummary(selectedHabit, today)
    : generateAdvice(habits, today);
  return `
    <div class="habit-advice">
      <span class="habit-advice-label mono">${label}</span>
      ${tips.map(t => `<p>${t}</p>`).join('')}
    </div>
  `;
}

/* ==========================================================================
   Reactor Cyberpunk de Progreso Diario (1/4 derecho junto a la gráfica)
   ========================================================================== */
function buildDailyCyberProgress(habits, today) {
  const iso = state.selectedDate || today;
  const isToday = iso === today;
  const stats = dayStats(habits, iso);
  const scheduled = habits.filter(h => isScheduled(h, iso));
  const doneCount = stats.done;
  const totalCount = stats.total;
  const pendingCount = Math.max(0, totalCount - doneCount);
  const ratio = stats.pct ?? 0;
  const pctNum = totalCount ? Math.round(ratio * 100) : null;

  let tone = 'idle';
  let statusCode = 'STANDBY';
  let strokeVar = 'var(--hud-accent)';
  if (totalCount > 0) {
    if (ratio >= 1) {
      tone = 'max';
      statusCode = 'SYNC // MAX';
      strokeVar = 'var(--status-success)';
    } else if (ratio >= 0.8) {
      tone = 'high';
      statusCode = 'OPTIMAL';
      strokeVar = 'var(--status-success)';
    } else if (ratio >= 0.4) {
      tone = 'mid';
      statusCode = 'ACTIVE';
      strokeVar = 'var(--cyber-yellow)';
    } else {
      tone = 'low';
      statusCode = 'LOW PWR';
      strokeVar = 'var(--status-danger)';
    }
  }

  // Ordenar completados primero para que los segmentos iluminados avancen en sentido horario
  const ordered = [...scheduled].sort((a, b) => Number(isDone(b, iso)) - Number(isDone(a, iso)));
  const cx = 140;
  const cy = 140;

  // 12 marcas radiales en el anillo exterior
  const outerTicks = Array.from({ length: 12 }, (_, idx) => {
    const deg = idx * 30;
    const major = idx % 3 === 0;
    const y1 = major ? 24 : 27;
    const y2 = 34;
    return `<line x1="${cx}" y1="${y1}" x2="${cx}" y2="${y2}" stroke="${major ? 'var(--hud-accent)' : 'var(--hud-border-strong)'}" stroke-width="${major ? '1.6' : '1'}" transform="rotate(${deg} ${cx} ${cy})" />`;
  }).join('');

  // Anillo segmentado: 1 segmento por cada hábito programado del día
  const segR = 82;
  const segC = 2 * Math.PI * segR;
  const segmentsSVG = ordered.length
    ? ordered.map((h, i) => {
        const done = isDone(h, iso);
        const slot = segC / ordered.length;
        const gap = ordered.length === 1 ? 0 : Math.min(6, slot * 0.22);
        const dash = Math.max(2, slot - gap);
        const angle = -90 + (i * 360) / ordered.length;
        return `
          <circle
            class="hcyber-seg ${done ? 'is-done' : 'is-pending'}"
            cx="${cx}" cy="${cy}" r="${segR}"
            fill="none"
            stroke="${done ? strokeVar : 'var(--hud-border)'}"
            stroke-width="${done ? '6.5' : '4.5'}"
            stroke-dasharray="${dash.toFixed(2)} ${(segC - dash).toFixed(2)}"
            transform="rotate(${angle.toFixed(2)} ${cx} ${cy})"
            ${done ? 'filter="url(#hcyber-glow)"' : ''}
          >
            <title>${esc(h.name)} · ${done ? 'Completado' : 'Pendiente'}</title>
          </circle>
        `;
      }).join('')
    : `<circle cx="${cx}" cy="${cy}" r="${segR}" fill="none" stroke="var(--hud-border-subtle)" stroke-width="4" stroke-dasharray="8 6" />`;

  // Arco interno de progreso continuo
  const innerR = 68;
  const innerC = 2 * Math.PI * innerR;
  const innerFill = innerC * ratio;

  // Hexágono interior
  const hexR = 52;
  const hexPoints = Array.from({ length: 6 }, (_, i) => {
    const a = ((i * 60 - 90) * Math.PI) / 180;
    return `${(cx + hexR * Math.cos(a)).toFixed(1)},${(cy + hexR * Math.sin(a)).toFixed(1)}`;
  }).join(' ');

  // Telemetría inferior: barra de carga, pulso visual de 7 días y comparativa vs ayer
  const last7Series = rangeSeries(habits, addDays(iso, -6), iso);
  const prevStats = dayStats(habits, addDays(iso, -1));
  const deltaYesterday = stats.pct !== null && prevStats.pct !== null
    ? Math.round((stats.pct - prevStats.pct) * 100)
    : null;
  const deltaLabel = deltaYesterday === null
    ? '--'
    : deltaYesterday > 0
      ? `+${deltaYesterday}%`
      : `${deltaYesterday}%`;
  const deltaCls = deltaYesterday === null
    ? ''
    : deltaYesterday > 0
      ? 'is-up'
      : deltaYesterday < 0
        ? 'is-down'
        : '';
  const chargeCells = 10;
  const litCells = totalCount ? Math.round(ratio * chargeCells) : 0;

  return `
    <div class="card-header">
      <h2 class="card-title">${icon('habits')} ${isToday ? 'Progreso Hoy' : `Día ${formatShort(iso)}`}</h2>
      <span class="cyber-tag">${isToday ? 'SYNC.24H' : 'LOG.DAY'}</span>
    </div>
    <div class="habit-cyber-stage is-tone-${tone}" style="--hcyber-color:${strokeVar};">
      <svg class="hcyber-svg" viewBox="0 0 280 280" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Progreso diario de hábitos: ${pctNum !== null ? `${pctNum}% (${doneCount} de ${totalCount})` : 'sin hábitos programados'}">
        <defs>
          <filter id="hcyber-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="2.4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <linearGradient id="hcyber-radar-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="${strokeVar}" stop-opacity="0.32" />
            <stop offset="100%" stop-color="${strokeVar}" stop-opacity="0" />
          </linearGradient>
        </defs>

        <!-- Telemetría de esquinas -->
        <text x="8" y="14" class="hcyber-micro">CORE // HAB.01</text>
        <g>
          <circle cx="268" cy="11" r="2.8" fill="${strokeVar}" class="hcyber-led-pulse" />
          <text x="260" y="14" text-anchor="end" class="hcyber-micro">${statusCode}</text>
        </g>
        <text x="8" y="272" class="hcyber-micro">DONE: ${String(doneCount).padStart(2, '0')}/${String(totalCount).padStart(2, '0')}</text>
        <text x="272" y="272" text-anchor="end" class="hcyber-micro">PEND: ${String(pendingCount).padStart(2, '0')}</text>

        <!-- Esquineros tácticos del visor -->
        <g stroke="var(--hud-border-strong)" stroke-width="1" fill="none" opacity="0.65">
          <polyline points="8,24 8,36 16,36" />
          <polyline points="272,24 272,36 264,36" />
          <polyline points="8,256 8,244 16,244" />
          <polyline points="272,256 272,244 264,244" />
        </g>

        <!-- Anillo exterior giratorio (sentido horario) -->
        <g class="hcyber-ring-outer">
          <circle cx="${cx}" cy="${cy}" r="110" fill="none" stroke="var(--hud-border)" stroke-width="1" stroke-dasharray="18 8 4 8" />
          <circle cx="${cx}" cy="${cy}" r="103" fill="none" stroke="var(--hud-border-subtle)" stroke-width="0.8" stroke-dasharray="2 5" />
          ${outerTicks}
        </g>

        <!-- Anillo medio contrarrotatorio con nodos orbitales -->
        <g class="hcyber-ring-mid">
          <circle cx="${cx}" cy="${cy}" r="94" fill="none" stroke="var(--hud-border-strong)" stroke-width="1.2" stroke-dasharray="34 16 8 16" opacity="0.8" />
          <circle cx="${cx}" cy="46" r="3" fill="${strokeVar}" filter="url(#hcyber-glow)" />
          <circle cx="${cx}" cy="234" r="2.4" fill="var(--hud-accent)" opacity="0.85" />
        </g>

        <!-- Haz de escaneo radar -->
        <g class="hcyber-radar-sweep">
          <path d="M ${cx} ${cy} L ${cx} 74 A 66 66 0 0 1 186 93 Z" fill="url(#hcyber-radar-grad)" />
          <line x1="${cx}" y1="${cy}" x2="${cx}" y2="74" stroke="${strokeVar}" stroke-width="1.1" opacity="0.65" />
        </g>

        <!-- Anillo segmentado por hábito -->
        ${segmentsSVG}

        <!-- Arco interno de progreso continuo -->
        <circle cx="${cx}" cy="${cy}" r="${innerR}" fill="none" stroke="var(--hud-border-subtle)" stroke-width="2.5" />
        ${totalCount > 0 ? `
          <circle
            class="hcyber-progress-arc"
            cx="${cx}" cy="${cy}" r="${innerR}"
            fill="none"
            stroke="${strokeVar}"
            stroke-width="3.5"
            stroke-linecap="round"
            stroke-dasharray="${innerFill.toFixed(2)} ${innerC.toFixed(2)}"
            transform="rotate(-90 ${cx} ${cy})"
            filter="url(#hcyber-glow)"
          />
        ` : ''}

        <!-- Hexágono giratorio + halo pulsante del núcleo -->
        <g class="hcyber-hex-spin">
          <polygon points="${hexPoints}" fill="none" stroke="var(--hud-border-strong)" stroke-width="1" stroke-dasharray="6 4" opacity="0.7" />
        </g>
        <circle cx="${cx}" cy="${cy}" r="45" fill="var(--hud-bg-elevated)" stroke="${strokeVar}" stroke-width="1" opacity="0.22" class="hcyber-core-pulse" />
        <circle cx="${cx}" cy="${cy}" r="43" fill="var(--hud-bg-elevated)" stroke="var(--hud-border-strong)" stroke-width="1" />

        <!-- Lectura numérica central -->
        <text x="${cx}" y="${cy + 3}" text-anchor="middle" class="hcyber-pct-val">${pctNum !== null ? `${pctNum}%` : '--'}</text>
        <text x="${cx}" y="${cy + 20}" text-anchor="middle" class="hcyber-pct-sub">${totalCount ? `${doneCount}/${totalCount} OK` : 'SIN META'}</text>
      </svg>

      <!-- Módulo inferior: carga SYNC, espectro 7D y comparativa vs ayer -->
      <div class="hcyber-telemetry">
        <div class="hcyber-power-row" aria-hidden="true">
          <span class="hcyber-power-label mono">SYNC</span>
          <div class="hcyber-power-cells">
            ${Array.from({ length: chargeCells }, (_, idx) => {
              const isLit = idx < litCells;
              const isLead = isLit && idx === litCells - 1 && litCells < chargeCells;
              return `<span class="hcyber-cell${isLit ? ' is-lit' : ''}${isLead ? ' is-lead' : ''}"></span>`;
            }).join('')}
          </div>
        </div>

        <div class="hcyber-pulse-box">
          <div class="hcyber-pulse-head mono">
            <span>PULSO 7D</span>
            <span class="hcyber-delta ${deltaCls}">VS AYER: <strong>${deltaLabel}</strong></span>
          </div>
          <div class="hcyber-pulse-bars" role="img" aria-label="Cumplimiento de los últimos 7 días">
            ${last7Series.map(d => {
              const p = d.pct === null ? 0 : Math.round(d.pct * 100);
              const isCurrent = d.iso === iso;
              const letter = DAY_LETTER[parseISO(d.iso).getDay()] || '·';
              const lvl = d.pct === null ? 'none' : d.pct >= 0.8 ? 'high' : d.pct >= 0.4 ? 'mid' : 'low';
              return `
                <div class="hcyber-pbar-col${isCurrent ? ' is-current' : ''}" title="${formatShort(d.iso)} · ${d.pct === null ? 'Sin hábitos' : `${d.done}/${d.total} (${p}%)`}">
                  <div class="hcyber-pbar-track">
                    <span class="hcyber-pbar-fill is-${lvl}" style="height:${d.pct === null ? 0 : Math.max(p, 8)}%;"></span>
                  </div>
                  <span class="hcyber-pbar-day mono">${letter}</span>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>

      <div class="hcyber-footer">
        <div class="hcyber-eq" aria-hidden="true">
          <i></i><i></i><i></i><i></i><i></i>
        </div>
        <span class="hcyber-footer-status mono">
          ${totalCount === 0
            ? 'SIN HÁBITOS'
            : pendingCount === 0
              ? 'PROTOCOLO 100%'
              : `${pendingCount} ${pendingCount === 1 ? 'PENDIENTE' : 'PENDIENTES'}`}
        </span>
      </div>
    </div>
  `;
}

/* ==========================================================================
   KPIs
   ========================================================================== */
function complianceClass(pct) {
  if (pct === null || pct === undefined) return '';
  if (pct >= 0.8) return 'kpi-lvl-high';
  if (pct >= 0.4) return 'kpi-lvl-mid';
  return 'kpi-lvl-low';
}

function buildKpis(habits, today) {
  const t = dayStats(habits, today);
  const w = aggregate(rangeSeries(habits, addDays(today, -6), today));
  const m = aggregate(rangeSeries(habits, addDays(today, -29), today));
  const streaks = habits
    .filter(h => !h.endDate || h.endDate >= today)
    .map(h => ({ h, s: habitStreak(h, today) }))
    .sort((a, b) => b.s - a.s);
  const top = streaks[0];
  const streakCls = !top || top.s === 0 ? 'kpi-lvl-low' : top.s >= 14 ? 'kpi-lvl-high' : top.s >= 5 ? 'kpi-lvl-mid' : '';

  return `
    <section class="grid-kpi">
      <div class="kpi-card ${complianceClass(t.pct)}">
        <div class="kpi-top"><span>Hoy</span>${icon('habits')}</div>
        <div class="kpi-value">${t.total ? `${t.done}/${t.total}` : '—'} <small class="kpi-small">${pctText(t.pct)}</small></div>
        <div class="progress-track"><div class="progress-fill" style="width:${Math.round((t.pct || 0) * 100)}%"></div></div>
      </div>
      <div class="kpi-card ${complianceClass(w.rate)}">
        <div class="kpi-top"><span>Últimos 7 días</span>${icon('calendar')}</div>
        <div class="kpi-value">${pctText(w.rate)}</div>
        <div class="kpi-meta"><span class="mono">${w.done}/${w.total}</span> cumplidos</div>
      </div>
      <div class="kpi-card ${complianceClass(m.rate)}">
        <div class="kpi-top"><span>Últimos 30 días</span>${icon('calendar')}</div>
        <div class="kpi-value">${pctText(m.rate)}</div>
        <div class="kpi-meta"><span class="mono">${m.done}/${m.total}</span> cumplidos</div>
      </div>
      <div class="kpi-card ${streakCls}">
        <div class="kpi-top"><span>Mejor racha activa</span>${icon('flame')}</div>
        <div class="kpi-value">${top ? top.s : 0} <small class="kpi-small">días</small></div>
        <div class="kpi-meta">${top && top.s > 0 ? esc(top.h.name) : 'Sin racha activa'}</div>
      </div>
    </section>
  `;
}

function buildHabitsSummary(habits, today) {
  const header = `
    <div class="card-header">
      <h2 class="card-title">${icon('dashboard')} Resumen General</h2>
      <span class="cyber-tag">HAB</span>
    </div>
  `;
  if (!habits.length) {
    return `${header}<p class="body-summary-text">Aún no tienes hábitos registrados. Crea uno con el botón superior.</p>`;
  }

  const todayScheduled = habits.filter(h => isScheduled(h, today));
  const pendingToday = todayScheduled.filter(h => !isDone(h, today));
  const t = dayStats(habits, today);
  const w = aggregate(rangeSeries(habits, addDays(today, -6), today));
  const m = aggregate(rangeSeries(habits, addDays(today, -29), today));

  const weakest = habits
    .filter(h => !h.endDate || h.endDate >= today)
    .map(h => ({ h, rate: habitRate(h, 30, today).rate }))
    .filter(x => x.rate !== null)
    .sort((a, b) => a.rate - b.rate)[0];

  const trendText = w.rate !== null && m.rate !== null
    ? (w.rate >= m.rate
      ? `Vas <strong class="mono text-success">+${Math.round((w.rate - m.rate) * 100)}%</strong> sobre tu media de 30 días.`
      : `Estás <strong class="mono text-danger">${Math.round((w.rate - m.rate) * 100)}%</strong> bajo tu media de 30 días.`)
    : 'Completa algunos días para analizar tu tendencia.';

  return `
    ${header}
    <div class="habit-summary-metrics">
      <p>
        Hoy llevas <strong class="mono">${t.done}/${t.total}</strong> (<strong class="mono">${pctText(t.pct)}</strong>).
        ${pendingToday.length === 0
          ? '<span class="text-success">¡Día completado!</span>'
          : `Te faltan <strong class="mono">${pendingToday.length}</strong> por marcar hoy:`}
      </p>
      ${pendingToday.length > 0 ? `
        <div class="habit-summary-pending">
          ${pendingToday.slice(0, 6).map(h => `<span class="badge badge-silver">${esc(h.name)}</span>`).join('')}
          ${pendingToday.length > 6 ? `<span class="badge mono">+${pendingToday.length - 6}</span>` : ''}
        </div>
      ` : ''}
      <p>${trendText}</p>
      ${weakest ? `<p>Foco sugerido: <strong>${esc(weakest.h.name)}</strong> (<span class="mono">${pctText(weakest.rate)}</span> en 30D).</p>` : ''}
    </div>
  `;
}

/* ==========================================================================
   Panel del día (por defecto: hoy)
   ========================================================================== */
function buildDayPanel(habits, today) {
  const iso = state.selectedDate;
  const isToday = iso === today;
  const label = isToday ? 'Hoy' : iso === addDays(today, -1) ? 'Ayer' : 'Día anterior';
  const stats = dayStats(habits, iso);
  const scheduled = habits.filter(h => isScheduled(h, iso));
  const off = habits.filter(h => !isScheduled(h, iso));
  const pct = Math.round((stats.pct || 0) * 100);

  return `
    <div class="hday-head">
      <button type="button" class="btn-icon" data-day-nav="-1" aria-label="Día anterior">${icon('chevronLeft')}</button>
      <div class="hday-title">
        <span class="hday-label">${label}</span>
        <span class="hday-date">${formatLong(iso)}</span>
      </div>
      <button type="button" class="btn-icon" data-day-nav="1" aria-label="Día siguiente" ${isToday ? 'disabled' : ''}>${icon('chevronRight')}</button>
    </div>

    ${!isToday ? `
      <div class="hday-notice">
        <span>Estás corrigiendo un día anterior.</span>
        <button type="button" class="btn btn-ghost btn-sm" data-go-today>Volver a hoy</button>
      </div>` : ''}

    <div class="hday-progress">
      <div class="hday-score mono">${stats.total ? `${pct}%` : '—'}</div>
      <div class="hday-progress-body">
        <span class="text-secondary">${stats.total
          ? `${stats.done} de ${stats.total} hábitos programados${stats.done === stats.total ? ' · día completo' : ''}`
          : 'No hay hábitos programados para este día'}</span>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>
    </div>

    <div class="hday-grid">
      ${scheduled.map(h => {
        const done = isDone(h, iso);
        const streak = habitStreak(h, today);
        const meta = [h.target, `Racha ${streak}d`].filter(Boolean).map(esc).join(' · ');
        return `
          <button type="button" class="hday-item ${done ? 'done' : ''}" data-toggle-habit="${h.id}" aria-pressed="${done}">
            <span class="habit-check-btn ${done ? 'done' : ''}" aria-hidden="true">${icon('check')}</span>
            <span class="hday-item-icon" aria-hidden="true">${icon(h.icon || 'habits')}</span>
            <span class="hday-item-body">
              <span class="hday-item-name">${esc(h.name)}</span>
              <span class="hday-item-meta">${meta}</span>
            </span>
          </button>`;
      }).join('')}
    </div>

    ${off.length ? `
      <details class="hday-off">
        <summary>No cuentan este día <span class="mono">(${off.length})</span></summary>
        ${off.map(h => `
          <div class="hday-off-item">
            <span>${esc(h.name)}</span>
            <span class="text-muted">${esc(offReason(h, iso))}</span>
          </div>`).join('')}
      </details>` : ''}
  `;
}

/* ==========================================================================
   Calendario con mapa de calor de cumplimiento
   ========================================================================== */
function buildCalendar(habits, today) {
  const y = state.calYear;
  const m = state.calMonth;
  const offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const pad = n => String(n).padStart(2, '0');

  let cells = CAL_WEEKDAYS.map(w => `<span class="hcal-weekday">${w}</span>`).join('');
  for (let i = 0; i < offset; i++) cells += '<span class="hcal-day empty"></span>';

  const monthSeries = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${y}-${pad(m + 1)}-${pad(d)}`;
    const cls = ['hcal-day'];
    let title = formatLong(iso);
    if (iso > today) {
      cls.push('is-future');
    } else {
      const s = dayStats(habits, iso);
      monthSeries.push(s);
      if (s.pct !== null) {
        const lvl = s.pct === 1 ? 4 : s.pct >= 0.67 ? 3 : s.pct >= 0.34 ? 2 : s.pct > 0 ? 1 : 0;
        cls.push(`lvl-${lvl}`);
        title += ` · ${s.done}/${s.total} (${pctText(s.pct)})`;
      }
    }
    if (iso === today) cls.push('is-today');
    if (iso === state.selectedDate) cls.push('is-selected');
    cells += `<button type="button" class="${cls.join(' ')}" data-cal-day="${iso}" title="${title}" ${iso > today ? 'disabled' : ''}>${d}</button>`;
  }

  const monthAgg = aggregate(monthSeries);
  const isCurrentMonth = y === parseISO(today).getFullYear() && m === parseISO(today).getMonth();

  return `
    <div class="hcal-header">
      <span class="hcal-title">${MONTHS[m]} <span class="text-muted">${y}</span></span>
      <div class="hcal-nav">
        <button type="button" class="btn-icon" data-cal="prev" aria-label="Mes anterior">${icon('chevronLeft')}</button>
        <button type="button" class="btn-icon hcal-today-btn" data-cal="today" title="Ir a hoy">Hoy</button>
        <button type="button" class="btn-icon" data-cal="next" aria-label="Mes siguiente" ${isCurrentMonth ? 'disabled' : ''}>${icon('chevronRight')}</button>
      </div>
    </div>
    <div class="hcal-grid">${cells}</div>
    <div class="hcal-footer">
      <span>Mes: <span class="mono">${pctText(monthAgg.rate)}</span></span>
      <span class="hcal-scale" aria-hidden="true">
        0%<i class="lvl-0"></i><i class="lvl-1"></i><i class="lvl-2"></i><i class="lvl-3"></i><i class="lvl-4"></i>100%
      </span>
    </div>
  `;
}

/* ==========================================================================
   Gestión de hábitos
   ========================================================================== */
function habitStatus(h, today) {
  if (h.endDate && h.endDate < today) return { label: 'Finalizado', cls: '' };
  if (h.startDate > today) return { label: 'Programado', cls: 'badge-warning' };
  return { label: 'Activo', cls: 'badge-success' };
}

function buildManager(habits, today) {
  return `
    <div class="card-header">
      <h2 class="card-title">${icon('settings')} Gestionar hábitos</h2>
      <span class="text-muted mono hman-count">${habits.length} ${habits.length === 1 ? 'hábito' : 'hábitos'}</span>
    </div>
    ${!habits.length ? `<div class="empty-state">No tienes hábitos todavía.</div>` : `
      <div class="hman-list">
        ${habits.map(h => {
          const st = habitStatus(h, today);
          const r30 = habitRate(h, addDays(today, -29), today);
          return `
            <div class="hman-row">
              <div class="hman-main">
                <div class="hman-name">${esc(h.name)} <span class="badge ${st.cls}">${st.label}</span></div>
                ${h.target ? `<div class="hman-sub"><span>${esc(h.target)}</span></div>` : ''}
              </div>
              <div class="hman-days" aria-label="${scheduleLabel(h.days)}" title="${scheduleLabel(h.days)}">
                ${WEEK_ORDER.map(d => `<span class="${h.days.includes(d) ? 'on' : ''}">${DAY_LETTER[d]}</span>`).join('')}
              </div>
              <div class="hman-range mono">
                <span>Desde ${formatShort(h.startDate)}</span>
                <span>${h.endDate ? `Hasta ${formatShort(h.endDate)}` : 'Indefinido'}</span>
              </div>
              <div class="hman-stats mono">
                <span title="Cumplimiento últimos 30 días">${pctText(r30.rate)} <small>30d</small></span>
                <span title="Racha actual / mejor racha">${habitStreak(h, today)}d <small>/ ${bestStreak(h, today)}d</small></span>
              </div>
              <div class="hman-actions">
                <button type="button" class="btn-icon" data-edit-habit="${h.id}" aria-label="Editar ${esc(h.name)}">${icon('edit')}</button>
                <button type="button" class="btn-icon" data-delete-habit="${h.id}" aria-label="Eliminar ${esc(h.name)}">${icon('trash')}</button>
              </div>
            </div>`;
        }).join('')}
      </div>
    `}
  `;
}

/* ==========================================================================
   Modal crear / editar
   ========================================================================== */
function openHabitForm(container, existing = null) {
  const today = todayISO();
  const h = existing || {
    name: '', category: 'General', timeOfDay: 'anytime', target: '', icon: 'habits',
    days: [...ALL_DAYS], startDate: today, endDate: ''
  };
  const currentIcon = h.icon || 'habits';
  const presets = [
    { key: 'all', label: 'Todos los días', days: ALL_DAYS },
    { key: 'work', label: 'Lunes a viernes', days: WORK_DAYS },
    { key: 'weekend', label: 'Fines de semana', days: WEEKEND_DAYS }
  ];

  openModal({
    title: existing ? 'Editar hábito' : 'Nuevo hábito',
    contentHTML: `
      <form id="form-habit" novalidate>
        <div class="form-group">
          <label class="form-label" for="hf-name">Nombre del hábito</label>
          <input type="text" id="hf-name" name="name" class="form-input" placeholder="Ej. Meditación 15 min" value="${esc(h.name)}" maxlength="80" required />
        </div>
        <div class="form-group">
          <label class="form-label" for="hf-target">Meta o detalle (opcional)</label>
          <input type="text" id="hf-target" name="target" class="form-input" placeholder="Ej. 3 L al día" value="${esc(h.target)}" maxlength="60" />
        </div>

        <div class="form-group">
          <span class="form-label">Ícono</span>
          <div class="hf-icons" role="group" aria-label="Seleccionar ícono del hábito">
            ${HABIT_ICONS.map(ic => `
              <button type="button" class="hf-icon-btn ${currentIcon === ic.id ? 'on' : ''}" data-habit-icon="${ic.id}" title="${ic.label}" aria-label="${ic.label}" aria-pressed="${currentIcon === ic.id}">
                ${icon(ic.id)}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="form-group">
          <span class="form-label">¿Qué días cuenta?</span>
          <div class="hf-presets">
            ${presets.map(p => `<button type="button" class="filter-tab" data-preset="${p.days.join(',')}">${p.label}</button>`).join('')}
          </div>
          <div class="hf-days" role="group" aria-label="Días de la semana">
            ${WEEK_ORDER.map(d => `
              <button type="button" class="hf-day ${h.days.includes(d) ? 'on' : ''}" data-day="${d}" aria-pressed="${h.days.includes(d)}" title="${DAY_SHORT[d]}">${DAY_SHORT[d]}</button>
            `).join('')}
          </div>
          <span class="hf-days-summary text-muted" id="hf-days-summary"></span>
        </div>

        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="hf-start">Cuenta desde <span class="mono text-muted" id="hf-start-dmy">(${formatShort(h.startDate)})</span></label>
            <input type="date" id="hf-start" name="startDate" class="form-input" value="${h.startDate}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="hf-end">Hasta <span class="mono text-muted" id="hf-end-dmy">${h.endDate ? `(${formatShort(h.endDate)})` : ''}</span></label>
            <input type="date" id="hf-end" name="endDate" class="form-input" value="${h.endDate}" ${h.endDate ? '' : 'disabled'} />
            <label class="hf-check">
              <input type="checkbox" id="hf-indef" ${h.endDate ? '' : 'checked'} /> Indefinido
            </label>
          </div>
        </div>
        <p class="hf-error text-danger" id="hf-error" hidden></p>

        <div class="modal-footer">
          <button type="button" class="btn btn-secondary" id="cancel-habit">Cancelar</button>
          <button type="submit" class="btn btn-primary">${existing ? 'Guardar cambios' : 'Crear hábito'}</button>
        </div>
      </form>
    `,
    onMount: modal => {
      const form = modal.querySelector('#form-habit');
      const dayBtns = [...modal.querySelectorAll('.hf-day')];
      const iconBtns = [...modal.querySelectorAll('[data-habit-icon]')];
      let selectedIcon = currentIcon;
      iconBtns.forEach(btn => btn.addEventListener('click', () => {
        selectedIcon = btn.dataset.habitIcon;
        iconBtns.forEach(b => {
          const active = b.dataset.habitIcon === selectedIcon;
          b.classList.toggle('on', active);
          b.setAttribute('aria-pressed', active);
        });
      }));
      const presetBtns = [...modal.querySelectorAll('[data-preset]')];
      const summary = modal.querySelector('#hf-days-summary');
      const startInput = modal.querySelector('#hf-start');
      const startDmy = modal.querySelector('#hf-start-dmy');
      const endInput = modal.querySelector('#hf-end');
      const endDmy = modal.querySelector('#hf-end-dmy');
      const indef = modal.querySelector('#hf-indef');
      const errorEl = modal.querySelector('#hf-error');

      startInput?.addEventListener('change', () => {
        if (startDmy) startDmy.textContent = isValidISO(startInput.value) ? `(${formatShort(startInput.value)})` : '';
      });
      endInput?.addEventListener('change', () => {
        if (endDmy) endDmy.textContent = isValidISO(endInput.value) ? `(${formatShort(endInput.value)})` : '';
      });

      const selectedDays = () => dayBtns.filter(b => b.classList.contains('on')).map(b => Number(b.dataset.day));
      const syncDays = () => {
        const days = selectedDays();
        const key = [...days].sort().join(',');
        presetBtns.forEach(b => b.classList.toggle('active', b.dataset.preset === key));
        dayBtns.forEach(b => b.setAttribute('aria-pressed', b.classList.contains('on')));
        summary.textContent = days.length ? scheduleLabel(days) : 'Selecciona al menos un día';
      };

      dayBtns.forEach(b => b.addEventListener('click', () => { b.classList.toggle('on'); syncDays(); }));
      presetBtns.forEach(p => p.addEventListener('click', () => {
        const days = p.dataset.preset.split(',').map(Number);
        dayBtns.forEach(b => b.classList.toggle('on', days.includes(Number(b.dataset.day))));
        syncDays();
      }));
      indef.addEventListener('change', () => {
        endInput.disabled = indef.checked;
        if (indef.checked) endInput.value = '';
        else endInput.focus();
      });
      syncDays();

      modal.querySelector('#cancel-habit').addEventListener('click', closeModal);
      form.addEventListener('submit', e => {
        e.preventDefault();
        const fd = new FormData(form);
        const name = String(fd.get('name') || '').trim();
        const days = selectedDays().sort();
        const startDate = String(fd.get('startDate') || '');
        const endDate = indef.checked ? '' : String(endInput.value || '');

        const fail = msg => { errorEl.textContent = msg; errorEl.hidden = false; };
        if (!name) return fail('Escribe un nombre para el hábito.');
        if (!days.length) return fail('Selecciona al menos un día de la semana.');
        if (!isValidISO(startDate)) return fail('Indica desde cuándo cuenta el hábito.');
        if (!indef.checked && !isValidISO(endDate)) return fail('Indica la fecha final o marca "Indefinido".');
        if (endDate && endDate < startDate) return fail('La fecha final no puede ser anterior a la inicial.');

        const data = {
          name,
          icon: selectedIcon,
          category: existing?.category || 'General',
          timeOfDay: existing?.timeOfDay || 'anytime',
          target: String(fd.get('target') || '').trim(),
          days, startDate, endDate
        };

        const current = getStore();
        if (existing) {
          const target = current.habits.find(x => x.id === existing.id);
          if (target) Object.assign(target, data);
        } else {
          current.habits.push({ id: generateId('hab'), ...data, logs: {}, createdAt: new Date().toISOString() });
        }
        saveStore(current);
        closeModal();
        showToast(existing ? 'Hábito actualizado' : 'Hábito creado');
        renderHabits(container);
      });
    }
  });
}

/* ==========================================================================
   Eventos
   ========================================================================== */
function selectDate(iso) {
  state.selectedDate = iso;
  const d = parseISO(iso);
  state.calYear = d.getFullYear();
  state.calMonth = d.getMonth();
}

function openManageHabitsModal(container, today) {
  const habits = getStore().habits || [];
  openModal({
    title: 'Gestionar Hábitos',
    contentHTML: `<div class="habit-manage-modal">${buildManager(habits, today)}</div>`,
    onMount: (modal) => {
      modal.querySelectorAll('[data-edit-habit]').forEach(btn => btn.addEventListener('click', () => {
        const h = getStore().habits.find(x => x.id === btn.dataset.editHabit);
        if (h) openHabitForm(container, h);
      }));
      modal.querySelectorAll('[data-delete-habit]').forEach(btn => btn.addEventListener('click', () => {
        const current = getStore();
        const h = current.habits.find(x => x.id === btn.dataset.deleteHabit);
        if (!h) return;
        if (!window.confirm(`¿Eliminar "${h.name}" y todo su historial? Si sólo quieres dejar de contarlo, edítalo y ponle fecha final.`)) return;
        current.habits = current.habits.filter(x => x.id !== h.id);
        saveStore(current);
        showToast('Hábito eliminado');
        closeModal();
        renderHabits(container);
      }));
    }
  });
}

function bindEvents(container, today) {
  const rerender = () => renderHabits(container);

  container.querySelector('#btn-manage-habits')?.addEventListener('click', () => openManageHabitsModal(container, today));
  container.querySelector('#btn-new-habit')?.addEventListener('click', () => openHabitForm(container));

  container.querySelector('#select-habit-filter')?.addEventListener('change', (e) => {
    state.habitFilter = e.target.value || 'all';
    rerender();
  });

  container.querySelector('#btn-hc-reset-filters')?.addEventListener('click', () => {
    state.habitFilter = 'all';
    state.range = 'all';
    state.zoom = 1;
    rerender();
  });

  container.querySelectorAll('[data-range]').forEach(btn => btn.addEventListener('click', () => {
    const v = btn.dataset.range;
    state.range = v === 'all' ? 'all' : Number(v);
    rerender();
  }));

  // Zoom de la gráfica (botones, rueda del mouse y pellizco táctil)
  const updateHabitZoom = (restoreScroll) => {
    const plotEl = container.querySelector('.hc-plot');
    const zoomBtn = container.querySelector('#btn-hc-zoom-reset');
    if (plotEl) plotEl.style.width = `${state.zoom * 100}%`;
    if (zoomBtn) zoomBtn.textContent = formatZoomLabel(state.zoom);
    if (typeof restoreScroll === 'function') restoreScroll();
  };

  container.querySelector('#btn-hc-zoom-in')?.addEventListener('click', () => {
    state.zoom = Math.min(6, Number((state.zoom + 0.5).toFixed(2)));
    updateHabitZoom();
  });
  container.querySelector('#btn-hc-zoom-out')?.addEventListener('click', () => {
    state.zoom = Math.max(1, Number((state.zoom - 0.5).toFixed(2)));
    updateHabitZoom();
  });
  container.querySelector('#btn-hc-zoom-reset')?.addEventListener('click', () => {
    state.zoom = 1;
    updateHabitZoom();
  });

  attachChartZoom(container.querySelector('.hc-scroll-wrap'), {
    getZoom: () => state.zoom,
    setZoom: (z) => { state.zoom = z; },
    minZoom: 1,
    maxZoom: 6,
    step: 0.25,
    onZoomChange: (_nextZoom, restoreScroll) => updateHabitZoom(restoreScroll)
  });

  // Clic en una barra de la gráfica: abrir ese día
  container.querySelectorAll('.hc-hit[data-day]').forEach(el => el.addEventListener('click', () => {
    selectDate(el.dataset.day);
    rerender();
  }));

  // Navegación de días
  container.querySelectorAll('[data-day-nav]').forEach(btn => btn.addEventListener('click', () => {
    const next = addDays(state.selectedDate, Number(btn.dataset.dayNav));
    if (next > today) return;
    selectDate(next);
    rerender();
  }));
  container.querySelector('[data-go-today]')?.addEventListener('click', () => { selectDate(today); rerender(); });

  // Marcar / desmarcar
  container.querySelectorAll('[data-toggle-habit]').forEach(btn => btn.addEventListener('click', () => {
    const current = getStore();
    const h = current.habits.find(x => x.id === btn.dataset.toggleHabit);
    if (!h) return;
    const iso = state.selectedDate;
    if (h.logs[iso]) delete h.logs[iso];
    else h.logs[iso] = true;
    saveStore(current);
    rerender();
  }));

  // Calendario
  container.querySelectorAll('[data-cal]').forEach(btn => btn.addEventListener('click', () => {
    const action = btn.dataset.cal;
    if (action === 'today') {
      selectDate(today);
    } else {
      const d = new Date(state.calYear, state.calMonth + (action === 'prev' ? -1 : 1), 1);
      state.calYear = d.getFullYear();
      state.calMonth = d.getMonth();
    }
    rerender();
  }));
  container.querySelectorAll('[data-cal-day]').forEach(btn => btn.addEventListener('click', () => {
    if (btn.dataset.calDay > today) return;
    selectDate(btn.dataset.calDay);
    rerender();
    if (window.matchMedia('(max-width: 920px)').matches) {
      container.querySelector('.habit-day')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }));

  // Gestión
  container.querySelectorAll('[data-edit-habit]').forEach(btn => btn.addEventListener('click', () => {
    const h = getStore().habits.find(x => x.id === btn.dataset.editHabit);
    if (h) openHabitForm(container, h);
  }));
  container.querySelectorAll('[data-delete-habit]').forEach(btn => btn.addEventListener('click', () => {
    const current = getStore();
    const h = current.habits.find(x => x.id === btn.dataset.deleteHabit);
    if (!h) return;
    if (!window.confirm(`¿Eliminar "${h.name}" y todo su historial? Si sólo quieres dejar de contarlo, edítalo y ponle fecha final.`)) return;
    current.habits = current.habits.filter(x => x.id !== h.id);
    saveStore(current);
    showToast('Hábito eliminado');
    rerender();
  }));
}
