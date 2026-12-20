import { isScheduled, isDone } from '../utils/habits.js?v=3.3.0';

const ASSET_VER = '1.4.0';
const HEADERS_ENABLED_KEY = 'darkness_cyber_headers';

export const LOCK_COSMOS_IMG = `assets/img/cyber/lock_cyber.jpg?v=${ASSET_VER}`;

/**
 * Cada pestaña de Darkness tiene su propia ilustración cyberpunk exclusiva
 * y metadatos de protocolo HUD (sin botones de cambio manual en la esquina).
 */
export const MODULE_HERO_META = {
  dashboard: {
    num: '01',
    unit: 'U01 // RX-01',
    jp: '統制 // CORE',
    sys: 'SYS.01',
    protocol: 'DOMINION // DISCIPLINE',
    img: `assets/img/cyber/settings.jpg?v=${ASSET_VER}`,
    focal: '76% 45%'
  },
  habits: {
    num: '02',
    unit: 'U02 // RX-02',
    jp: '習慣 // SYNC',
    sys: 'SYS.02',
    protocol: 'PROTOCOL // EVOLUTION',
    img: `assets/img/cyber/reborn.jpg?v=${ASSET_VER}`,
    focal: '76% 30%'
  },
  tasks: {
    num: '03',
    unit: 'U03 // RX-03',
    jp: '作戦 // OPS',
    sys: 'SYS.03',
    protocol: 'TACTICAL // EXECUTION',
    img: `assets/img/cyber/body.jpg?v=${ASSET_VER}`,
    focal: '74% 24%'
  },
  body: {
    num: '04',
    unit: 'U04 // RX-04',
    jp: '生体 // BIO',
    sys: 'SYS.04',
    protocol: 'BIOMETRICS // CHASSIS',
    img: `assets/img/cyber/tasks.jpg?v=${ASSET_VER}`,
    focal: '74% 24%'
  },
  reading: {
    num: '05',
    unit: 'U05 // RX-05',
    jp: '知識 // DATA',
    sys: 'SYS.05',
    protocol: 'ARCHIVE // COGNITION',
    img: `assets/img/cyber/reading.jpg?v=${ASSET_VER}`,
    focal: '76% 48%'
  },
  journal: {
    num: '06',
    unit: 'U06 // RX-06',
    jp: '記憶 // LOG',
    sys: 'SYS.06',
    protocol: 'MEMORY // CORTEX',
    img: `assets/img/cyber/memento.jpg?v=${ASSET_VER}`,
    focal: '72% 26%'
  },
  finance: {
    num: '07',
    unit: 'U07 // RX-07',
    jp: '資産 // VAULT',
    sys: 'SYS.07',
    protocol: 'FORTRESS // COLD LOGIC',
    img: `assets/img/cyber/shiver.jpg?v=${ASSET_VER}`,
    focal: '74% 28%'
  },
  f1: {
    num: '08',
    unit: 'U08 // RX-08',
    jp: '計測 // AERO',
    sys: 'SYS.08',
    protocol: 'TELEMETRY // PADDOCK',
    img: `assets/img/cyber/f1.jpg?v=${ASSET_VER}`,
    focal: '76% 52%'
  },
  universe: {
    num: '09',
    unit: 'U09 // RX-09',
    jp: '宇宙 // COSMOS',
    sys: 'SYS.09',
    protocol: 'DEEP SPACE // ORBITAL',
    img: `assets/img/cyber/cosmos.jpg?v=${ASSET_VER}`,
    focal: '50% 45%'
  },
  settings: {
    num: '10',
    unit: 'U10 // RX-10',
    jp: '中枢 // ROOT',
    sys: 'SYS.10',
    protocol: 'SYSTEM // KERNEL',
    img: `assets/img/cyber/dashboard.jpg?v=${ASSET_VER}`,
    focal: '74% 26%'
  }
};

export function areCyberHeadersEnabled() {
  return localStorage.getItem(HEADERS_ENABLED_KEY) !== '0';
}

export function setCyberHeadersEnabled(enabled) {
  localStorage.setItem(HEADERS_ENABLED_KEY, enabled ? '1' : '0');
  window.dispatchEvent(new CustomEvent('darkness:headers-changed', { detail: { enabled } }));
}

/**
 * Emblema geométrico angular superior derecho
 */
export function cyberSigilSVG(size = 22) {
  return `
    <svg class="cyber-sigil-svg" viewBox="0 0 32 32" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">
      <path d="M16 3 L26 23 L16 18 L6 23 Z" />
      <path d="M5 28 L16 19 L27 28" />
      <circle cx="16" cy="12.5" r="1.8" fill="currentColor" stroke="none" />
    </svg>
  `;
}

/**
 * Formatea un contador estilo código de tiempo cyberpunk: 0:HH:MM:SS
 */
export function formatCyberTimecode(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `0:${hh}:${mm}:${ss}`;
}

/**
 * Espectrograma basado en cumplimiento diario de hábitos (últimos N días)
 */
export function computeHabitSpectrum(store, todayStr, barCount = 46) {
  const habits = Array.isArray(store?.habits) ? store.habits : [];
  const baseDate = todayStr ? new Date(`${todayStr}T12:00:00`) : new Date();
  const bars = [];

  for (let i = barCount - 1; i >= 0; i--) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const scheduled = habits.filter(h => isScheduled(h, iso));
    const done = scheduled.filter(h => isDone(h, iso)).length;
    const hasActivity = scheduled.length > 0 && done > 0;
    const ratio = scheduled.length > 0 ? done / scheduled.length : 0;
    const idlePulse = 0.09 + ((Math.sin(i * 0.65) + 1) * 0.05) + ((i % 5 === 0) ? 0.05 : 0);
    const amp = hasActivity ? Math.max(0.24, ratio) : idlePulse;

    bars.push({
      active: hasActivity,
      isToday: i === 0,
      amp: Math.min(1, Number(amp.toFixed(3))),
      tip: scheduled.length > 0 ? `${iso} · ${done}/${scheduled.length} (${Math.round(ratio * 100)}%)` : `${iso} · Sin hábitos`
    });
  }
  return bars;
}

/**
 * Espectrograma basado en actividad por fechas (Diario, Finanzas, Cuerpo, etc.)
 */
export function computeDateActivitySpectrum(datesList = [], todayStr = '', barCount = 46, unitLabel = 'reg.') {
  const counts = new Map();
  datesList.forEach(raw => {
    const iso = String(raw || '').slice(0, 10);
    if (iso) counts.set(iso, (counts.get(iso) || 0) + 1);
  });
  const maxVal = Math.max(1, ...counts.values());
  const baseDate = todayStr ? new Date(`${todayStr}T12:00:00`) : new Date();
  const bars = [];

  for (let i = barCount - 1; i >= 0; i--) {
    const d = new Date(baseDate);
    d.setDate(baseDate.getDate() - i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const count = counts.get(iso) || 0;
    const idlePulse = 0.10 + ((Math.sin(i * 0.58) + 1) * 0.06) + ((i % 4 === 0) ? 0.05 : 0);
    const amp = count > 0 ? Math.max(0.32, Math.min(1, 0.25 + (count / maxVal) * 0.75)) : idlePulse;
    bars.push({
      active: count > 0,
      isToday: i === 0,
      amp: Number(amp.toFixed(3)),
      tip: count > 0 ? `${iso} · ${count} ${unitLabel}` : `${iso}`
    });
  }
  return bars;
}

/**
 * Espectrograma sintético determinista para módulos de estado/telemetría (Tareas, Lectura, F1, Ajustes)
 */
export function computeTelemetryWave(seed = 1, activeRatio = 0.65, barCount = 46) {
  const litLimit = Math.round(Math.max(0.12, Math.min(1, activeRatio)) * barCount);
  return Array.from({ length: barCount }, (_, idx) => {
    const wave = Math.abs(Math.sin((idx + seed * 3) * 0.44) * 0.62 + Math.cos((idx + seed) * 0.92) * 0.38);
    const isLit = idx < litLimit;
    const amp = isLit ? Math.max(0.24, Math.min(1, 0.22 + wave * 0.78)) : (0.10 + wave * 0.16);
    return {
      active: isLit,
      isToday: idx === Math.max(0, litLimit - 1),
      amp: Number(amp.toFixed(3)),
      tip: ''
    };
  });
}

/**
 * Renderiza la tira de barras verticales espejadas
 */
export function renderSpectrumBarsHTML(bars) {
  return `
    <div class="cyber-spectrum" aria-hidden="true">
      <div class="cyber-spectrum-bars">
        ${bars.map((b, idx) => {
          const topPx = Math.max(2, Math.round(b.amp * 14));
          const botPx = Math.max(2, Math.round(b.amp * 20));
          const cls = [
            'cyber-spec-col',
            b.active ? 'is-active' : 'is-idle',
            b.isToday ? 'is-today' : ''
          ].filter(Boolean).join(' ');
          const titleAttr = b.tip ? ` title="${b.tip.replace(/"/g, '&quot;')}"` : '';
          return `
            <span class="${cls}" style="--spec-up:${topPx}px;--spec-dn:${botPx}px;--spec-idx:${idx};"${titleAttr}>
              <i class="cyber-spec-up"></i>
              <i class="cyber-spec-dot"></i>
              <i class="cyber-spec-dn"></i>
            </span>
          `;
        }).join('')}
      </div>
    </div>
  `;
}

/**
 * Bordes de blindaje técnico Mecha / Cyberpunk con relación de aspecto 1:1 en las esquinas
 * (sin deformar ni apretar círculos, cruces, ranuras ni ángulos de 45°) y rieles centrales elásticos.
 * Utiliza tonos gunmetal/obsidiana oscuros con biseles plata sutiles (sin bloques blancos en modo oscuro).
 */
export function renderHeaderArmorSVG() {
  const ventTicks = Array.from({ length: 11 }, (_, idx) => {
    const x = 92 + idx * 5;
    return `<line x1="${x}" y1="3" x2="${x}" y2="11" />`;
  }).join('');

  return `
    <div class="cyber-hdr-armor" aria-hidden="true">
      <!-- ESQUINA SUPERIOR IZQUIERDA (proporción fija 1:1, 240x52 — todas las diagonales a 45° exactos) -->
      <svg class="cyber-hdr-piece cyber-hdr-tl" viewBox="0 0 240 52">
        <!-- Placa blindada escalonada en gunmetal oscuro (bisel diagonal: |dx|=|dy|=28) -->
        <polygon
          points="10,0 236,0 222,14 82,14 54,42 0,42 0,10"
          fill="var(--cyber-hdr-plate-hi)"
          stroke="var(--cyber-hdr-edge-hi)"
          stroke-width="1"
        />
        <!-- Sub-placa interior obsidiana (bordes a 45° exactos: |dx|=|dy|=10) -->
        <polygon
          points="92,14 218,14 208,24 102,24"
          fill="var(--cyber-hdr-plate-mid)"
          stroke="var(--cyber-hdr-stroke-dim)"
          stroke-width="0.9"
        />
        <!-- Costuras internas de paneles a 45° y 90° exactos -->
        <g fill="none" stroke="var(--cyber-hdr-seam)" stroke-width="1.4">
          <polyline points="46,0 46,21 0,21" />
          <line x1="86" y1="0" x2="86" y2="14" />
          <line x1="154" y1="0" x2="154" y2="14" />
          <line x1="40" y1="21" x2="56" y2="37" />
        </g>
        <!-- Rejilla de ventilación ||||||||||| -->
        <g stroke="var(--cyber-hdr-detail)" stroke-width="1.5" opacity="0.85">
          ${ventTicks}
        </g>
        <!-- Cruces (+), cuadro técnico y pernos concéntricos perfectamente redondos -->
        <g fill="none" stroke="var(--cyber-hdr-detail)" stroke-width="1.25">
          <path d="M16,7 H24 M20,3 V11" />
          <path d="M62,19 H70 M66,15 V23" />
          <rect x="24" y="13" width="9" height="7" />
          <circle cx="11" cy="31" r="3.4" />
          <circle cx="172" cy="7" r="3.2" />
        </g>
        <circle cx="11" cy="31" r="1.3" fill="var(--cyber-hdr-detail)" />
        <circle cx="172" cy="7" r="1.2" fill="var(--cyber-hdr-detail)" />
        <!-- Pernos traseros en sub-placa (5 sensores circulares) -->
        <g stroke="var(--cyber-hdr-stroke)" stroke-width="1" fill="var(--cyber-hdr-plate-dark)">
          <circle cx="114" cy="19" r="2.7" />
          <circle cx="126" cy="19" r="2.7" />
          <circle cx="138" cy="19" r="2.7" />
          <circle cx="150" cy="19" r="2.7" />
          <circle cx="162" cy="19" r="2.7" />
        </g>
        <g fill="var(--cyber-hdr-detail)">
          <circle cx="114" cy="19" r="1" />
          <circle cx="126" cy="19" r="1" />
          <circle cx="138" cy="19" r="1" />
          <circle cx="150" cy="19" r="1" />
          <circle cx="162" cy="19" r="1" />
        </g>
        <!-- Línea guía interior fina paralela a 45° exactos (offset uniforme de 5px; dx=20, dy=-20) -->
        <polyline points="12,47 56,47 76,27 204,27" fill="none" stroke="var(--cyber-hdr-stroke)" stroke-width="1" />
        <rect x="118" y="25.8" width="28" height="2.4" fill="var(--cyber-hdr-detail)" />
      </svg>

      <!-- RIEL CENTRAL SUPERIOR (solo trazos horizontales para estirar sin deformar nada) -->
      <div class="cyber-hdr-midrail cyber-hdr-midrail-top">
        <span class="cyber-hdr-midrail-notch"></span>
      </div>

      <!-- ESQUINA SUPERIOR DERECHA (proporción fija 1:1, 156x48 — todas las diagonales paralelas a 45°) -->
      <svg class="cyber-hdr-piece cyber-hdr-tr" viewBox="0 0 156 48">
        <!-- Placa gunmetal superior con caída paralela a 45° (exterior dx=44,dy=44; interior dx=33,dy=33) -->
        <polygon
          points="0,0 112,0 156,44 141,44 108,11 11,11"
          fill="var(--cyber-hdr-plate-hi)"
          stroke="var(--cyber-hdr-edge-hi)"
          stroke-width="1"
        />
        <!-- Bloque esquinero exterior con franjas diagonales a 45° -->
        <polygon points="120,0 156,0 156,36" fill="var(--cyber-hdr-plate-mid)" />
        <g stroke="var(--cyber-hdr-stroke-dim)" stroke-width="1.6">
          <line x1="128" y1="0" x2="156" y2="28" />
          <line x1="136" y1="0" x2="156" y2="20" />
          <line x1="144" y1="0" x2="156" y2="12" />
        </g>
        <!-- Perno y línea guía interna paralela a 45° (dx=26, dy=26) -->
        <circle cx="88" cy="5.5" r="2.6" fill="none" stroke="var(--cyber-hdr-detail)" stroke-width="1.1" />
        <circle cx="88" cy="5.5" r="1" fill="var(--cyber-hdr-detail)" />
        <rect x="34" y="4.2" width="26" height="2.4" fill="var(--cyber-hdr-seam)" />
        <polyline points="4,16 106,16 132,42 140,42" fill="none" stroke="var(--cyber-hdr-stroke)" stroke-width="1" />
        <rect x="52" y="14.8" width="22" height="2.4" fill="var(--cyber-hdr-detail)" />
      </svg>

      <!-- ESQUINA INFERIOR IZQUIERDA (proporción fija 1:1, 184x46 — todas las diagonales paralelas a 45°) -->
      <svg class="cyber-hdr-piece cyber-hdr-bl" viewBox="0 0 184 46">
        <!-- Triángulo exterior con franjas a 45° -->
        <polygon points="0,10 36,46 0,46" fill="var(--cyber-hdr-plate-mid)" />
        <g stroke="var(--cyber-hdr-stroke-dim)" stroke-width="1.6">
          <line x1="0" y1="18" x2="28" y2="46" />
          <line x1="0" y1="26" x2="20" y2="46" />
          <line x1="0" y1="34" x2="12" y2="46" />
        </g>
        <!-- Placa diagonal y zócalo inferior en gunmetal (ambos cantos a 45° exactos: dx=dy=33 y dx=dy=44) -->
        <polygon
          points="0,2 11,2 44,35 182,35 171,46 44,46"
          fill="var(--cyber-hdr-plate-hi)"
          stroke="var(--cyber-hdr-edge-hi)"
          stroke-width="1"
        />
        <!-- Costura a 45° exactos (dx=11, dy=11), cuadro, cruz (+) y chevrons ◄◄◄◄ -->
        <line x1="86" y1="35" x2="97" y2="46" stroke="var(--cyber-hdr-seam)" stroke-width="1.4" />
        <rect x="66" y="38.2" width="7" height="5" fill="none" stroke="var(--cyber-hdr-detail)" stroke-width="1.15" />
        <path d="M104,40.5 H110 M107,37.5 V43.5" stroke="var(--cyber-hdr-detail)" stroke-width="1.2" />
        <g fill="var(--cyber-hdr-detail)" opacity="0.88">
          <polygon points="118,40.5 124,37.2 124,43.8" />
          <polygon points="128,40.5 134,37.2 134,43.8" />
          <polygon points="138,40.5 144,37.2 144,43.8" />
          <polygon points="148,40.5 154,37.2 154,43.8" />
        </g>
        <!-- Línea guía superior paralela a 45° exactos (offset uniforme de 5px; dx=26, dy=26) -->
        <polyline points="20,4 46,30 168,30" fill="none" stroke="var(--cyber-hdr-stroke)" stroke-width="1" />
        <rect x="92" y="28.8" width="26" height="2.4" fill="var(--cyber-hdr-detail)" />
      </svg>

      <!-- RIEL CENTRAL INFERIOR (elástico sin deformación) -->
      <div class="cyber-hdr-midrail cyber-hdr-midrail-bottom">
        <span class="cyber-hdr-midrail-bar"></span>
      </div>

      <!-- ESQUINA INFERIOR DERECHA (proporción fija 1:1, 224x50 — todas las diagonales paralelas a 45°) -->
      <svg class="cyber-hdr-piece cyber-hdr-br" viewBox="0 0 224 50">
        <!-- Placa blindada escalonada inferior derecha (biseles a 45° exactos: |dx|=|dy|=14 y |dx|=|dy|=28) -->
        <polygon
          points="0,50 14,36 154,36 182,8 224,8 224,40 214,50"
          fill="var(--cyber-hdr-plate-hi)"
          stroke="var(--cyber-hdr-edge-hi)"
          stroke-width="1"
        />
        <!-- Sub-placa gunmetal interior (bordes a 45° exactos: |dx|=|dy|=10) -->
        <polygon
          points="24,36 148,36 158,26 34,26"
          fill="var(--cyber-hdr-plate-mid)"
          stroke="var(--cyber-hdr-stroke-dim)"
          stroke-width="0.9"
        />
        <!-- Costuras internas a 45° y 90° exactos -->
        <g fill="none" stroke="var(--cyber-hdr-seam)" stroke-width="1.4">
          <polyline points="178,50 178,27 224,27" />
          <line x1="124" y1="36" x2="138" y2="50" />
          <line x1="166" y1="22" x2="184" y2="40" />
        </g>
        <!-- Pernos concéntricos redondos, ranura y cruz (+) -->
        <g fill="none" stroke="var(--cyber-hdr-detail)" stroke-width="1.2">
          <circle cx="88" cy="43" r="3.2" />
          <circle cx="211" cy="39" r="3.3" />
          <path d="M154,28 H162 M158,24 V32" />
          <rect x="140" y="40.5" width="26" height="4" />
        </g>
        <circle cx="88" cy="43" r="1.2" fill="var(--cyber-hdr-detail)" />
        <circle cx="211" cy="39" r="1.2" fill="var(--cyber-hdr-detail)" />
        <rect x="192" y="15" width="20" height="2.6" fill="var(--cyber-hdr-detail)" opacity="0.75" />
        <!-- Línea guía interna paralela a 45° exactos (dx=17, dy=-17) -->
        <polyline points="28,21 159,21 176,4 212,4" fill="none" stroke="var(--cyber-hdr-stroke)" stroke-width="1" />
        <rect x="70" y="19.8" width="30" height="2.4" fill="var(--cyber-hdr-detail)" />
      </svg>

      <!-- Flancos laterales discretos -->
      <span class="cyber-hdr-flank cyber-hdr-flank-l"></span>
      <span class="cyber-hdr-flank cyber-hdr-flank-r"></span>
    </div>
  `;
}

/**
 * Encabezado panorámico Cyberpunk unificado para cualquiera de las 9 pestañas
 */
export function renderModuleHero({
  moduleKey = 'dashboard',
  eyebrow = '',
  title = '',
  titleHTML = '',
  subtitleHTML = '',
  cyberSummaryHTML = '',
  actionsHTML = ''
}) {
  const meta = MODULE_HERO_META[moduleKey] || MODULE_HERO_META.dashboard;
  const displayTitle = titleHTML || title;
  const fallbackLog = subtitleHTML || `SYS.LOG // PROTOCOLO ${meta.protocol} EN LÍNEA · TELEMETRÍA ACTIVA.`;
  const summaryMarkup = cyberSummaryHTML || fallbackLog;
  const armorMarkup = renderHeaderArmorSVG();

  if (!areCyberHeadersEnabled()) {
    return `
      <header class="page-header cyber-armored-page-header">
        ${armorMarkup}
        <div class="page-title-group">
          ${eyebrow ? `<span class="page-eyebrow">${eyebrow}</span>` : ''}
          <h1 class="page-title">${displayTitle}</h1>
          ${subtitleHTML ? `<p class="page-subtitle">${subtitleHTML}</p>` : ''}
        </div>
        ${actionsHTML ? `<div class="page-actions">${actionsHTML}</div>` : ''}
      </header>
    `;
  }

  return `
    <section class="cyber-stage" data-module-stage="${moduleKey}" aria-label="${title}">
      ${armorMarkup}
      <div class="cyber-stage-art" aria-hidden="true">
        <img
          src="${meta.img}"
          alt=""
          class="cyber-stage-img"
          style="object-position:${meta.focal};"
          decoding="async"
        />
        <div class="cyber-stage-fade"></div>

        <!-- Overlay HUD vectorial estilo RX-09 / SHIFT U01 / Brand 04 -->
        <svg class="cyber-stage-hud-svg" viewBox="0 0 900 220" preserveAspectRatio="none">
          <path d="M 320 14 H 510 L 548 52 H 740" fill="none" stroke="currentColor" stroke-width="0.9" opacity="0.34" />
          <path d="M 320 14 H 510 L 548 52 H 740" fill="none" class="cyber-stage-trace-pulse" />
          <line x1="518" y1="22" x2="540" y2="44" stroke="currentColor" stroke-width="2.6" opacity="0.6" />
          <circle cx="320" cy="14" r="2.2" fill="currentColor" opacity="0.6" />
          <circle cx="740" cy="52" r="2.2" fill="currentColor" opacity="0.6" />

          <g fill="none" stroke="currentColor" stroke-width="1" opacity="0.45" class="cyber-stage-chevrons">
            <polygon points="562,64 571,64 571,73" />
            <polygon points="574,76 583,76 583,85" />
            <polygon points="586,88 595,88 595,97" />
          </g>

          <!-- Mira cuadrada [ + ] -->
          <g fill="none" stroke="currentColor" stroke-width="1.1" opacity="0.48" class="cyber-stage-reticle">
            <path d="M 652 132 V 125 H 659 M 675 125 H 682 V 132 M 682 148 V 155 H 675 M 659 155 H 652 V 148" />
            <path d="M 664 140 H 670 M 667 137 V 143" />
          </g>

          <!-- Marcas + -->
          <path d="M 862 110 H 874 M 868 104 V 116" stroke="currentColor" stroke-width="1" opacity="0.45" />
        </svg>

        <span class="cyber-stage-outline-num" aria-hidden="true">${meta.num || '01'}</span>
      </div>

      <div class="cyber-stage-topbar">
        <div class="cyber-stage-brand">
          <span class="cyber-stage-brand-strong">DARKNESS</span>
          <span class="cyber-stage-brand-sep" aria-hidden="true"></span>
          <span class="cyber-stage-brand-sub">${meta.protocol}</span>
          <span class="cyber-stage-unit-pill mono" aria-hidden="true">${meta.unit || meta.sys}</span>
          <span class="cyber-stage-jp mono" aria-hidden="true">${meta.jp || ''}</span>
          <span class="cyber-stage-brand-sep cyber-stage-time-sep" aria-hidden="true"></span>
          <span class="cyber-stage-timecode mono" data-cyber-timecode>${formatCyberTimecode()}</span>
        </div>

        <div class="cyber-stage-topright">
          ${actionsHTML ? `<div class="cyber-stage-actions">${actionsHTML}</div>` : ''}
          <div class="cyber-stage-status" aria-hidden="true">
            <span class="cyber-stage-xbox">✕</span>
            <span class="cyber-stage-sys mono">${meta.sys}</span>
            <span class="cyber-stage-sigil">${cyberSigilSVG(20)}</span>
          </div>
        </div>
      </div>

      <div class="cyber-stage-body">
        <div class="cyber-stage-greeting">
          ${eyebrow ? `<span class="cyber-stage-eyebrow mono"><i class="cyber-eyebrow-tri" aria-hidden="true"></i>${eyebrow}</span>` : ''}
          <h1 class="cyber-stage-display">${displayTitle}</h1>
          ${subtitleHTML ? `<p class="cyber-stage-sub">${subtitleHTML}</p>` : ''}
        </div>

        <div class="cyber-stage-telemetry">
          <div class="cyber-stage-log">
            <span class="cyber-tw-prompt mono" aria-hidden="true">&gt;_</span>
            <div class="cyber-tw-body mono">
              <span class="cyber-tw-out">${summaryMarkup}</span><span class="cyber-tw-caret is-idle" aria-hidden="true"></span>
            </div>
          </div>
        </div>
      </div>

      <div class="cyber-stage-footrail" aria-hidden="true">
        <span class="cyber-stage-foot-stripes"></span>
        <span class="cyber-stage-foot-dots"><i></i><i></i><i></i><i></i></span>
        <span class="cyber-stage-foot-code mono">${meta.unit || meta.sys} // STREAM.LIVE</span>
      </div>
    </section>
  `;
}

/**
 * Malla cibernética oscura de nodos y líneas de conexión en tiempo real (#pin-gate)
 * Mantiene el centro despejado para el retrato principal y teje redes en los flancos.
 */
export function initPinStarfield(canvas) {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = 0;
  let nodes = [];

  const spawnNodeX = () => {
    // Concentrar nodos en los flancos izquierdo (0-32%) y derecho (68-100%) para no tapar el rostro central
    return Math.random() < 0.5
      ? (0.03 + Math.random() * 0.29) * width
      : (0.68 + Math.random() * 0.29) * width;
  };

  const buildScene = () => {
    const count = Math.min(64, Math.max(32, Math.round((width * height) / 24000)));
    nodes = Array.from({ length: count }, (_, idx) => ({
      x: spawnNodeX(),
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.22,
      vy: (Math.random() - 0.5) * 0.22,
      r: idx % 7 === 0 ? 2.0 : 1.25,
      isAccent: idx % 11 === 0,
      phase: idx * 0.9 + Math.random() * Math.PI * 2
    }));
  };

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    width = window.innerWidth || 1280;
    height = window.innerHeight || 800;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    buildScene();
  };

  const drawFrame = (now) => {
    if (!document.documentElement.classList.contains('app-locked')) {
      rafId = 0;
      return;
    }

    ctx.clearRect(0, 0, width, height);
    const linkDist = Math.min(165, Math.max(110, width * 0.11));
    const linkDistSq = linkDist * linkDist;

    // Actualizar posiciones
    if (!reducedMotion) {
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        n.x += n.vx;
        n.y += n.vy;
        if (n.y < 12 || n.y > height - 12) n.vy *= -1;
        if (n.x < 12 || n.x > width - 12) n.vx *= -1;
        // Mantener el corredor central (35% - 65%) libre para el arte principal
        if (n.x > width * 0.35 && n.x < width * 0.5) { n.x = width * 0.35; n.vx = -Math.abs(n.vx); }
        if (n.x >= width * 0.5 && n.x < width * 0.65) { n.x = width * 0.65; n.vx = Math.abs(n.vx); }
      }
    }

    // 1. Líneas de conexión entre nodos cercanos
    ctx.lineWidth = 0.75;
    for (let i = 0; i < nodes.length; i++) {
      const a = nodes[i];
      for (let j = i + 1; j < nodes.length; j++) {
        const b = nodes[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dSq = dx * dx + dy * dy;
        if (dSq < linkDistSq) {
          const ratio = 1 - Math.sqrt(dSq) / linkDist;
          const alpha = (0.18 * ratio).toFixed(3);
          ctx.strokeStyle = `rgba(214, 222, 236, ${alpha})`;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }

    // 2. Nodos de red (plata/titanio y micro-destello ámbar básico puntual)
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const pulse = reducedMotion ? 0.7 : (0.45 + 0.55 * Math.sin(now * 0.0018 + n.phase));
      const rgb = n.isAccent ? '245, 230, 66' : '226, 232, 242';
      const alpha = n.isAccent ? (0.25 + 0.45 * pulse) : (0.22 + 0.36 * pulse);
      ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
      ctx.fill();
    }

    if (!reducedMotion) {
      rafId = requestAnimationFrame(drawFrame);
    }
  };

  resize();
  window.addEventListener('resize', resize);
  if (reducedMotion) {
    drawFrame(0);
  } else {
    rafId = requestAnimationFrame(drawFrame);
  }

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    window.removeEventListener('resize', resize);
  };
}
