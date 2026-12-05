import { isScheduled, isDone } from '../utils/habits.js?v=3.3.0';

const ASSET_VER = '1.3.0';
const HEADERS_ENABLED_KEY = 'darkness_cyber_headers';

export const LOCK_COSMOS_IMG = `assets/img/cyber/cosmos.jpg?v=${ASSET_VER}`;

/**
 * Cada pestaña de Darkness tiene su propia ilustración cyberpunk exclusiva
 * y metadatos de protocolo HUD (sin botones de cambio manual en la esquina).
 */
export const MODULE_HERO_META = {
  dashboard: {
    sys: 'SYS.01',
    protocol: 'DOMINION // DISCIPLINE',
    img: `assets/img/cyber/dashboard.jpg?v=${ASSET_VER}`,
    focal: '74% 26%'
  },
  habits: {
    sys: 'SYS.02',
    protocol: 'PROTOCOL // EVOLUTION',
    img: `assets/img/cyber/reborn.jpg?v=${ASSET_VER}`,
    focal: '76% 30%'
  },
  tasks: {
    sys: 'SYS.03',
    protocol: 'TACTICAL // EXECUTION',
    img: `assets/img/cyber/body.jpg?v=${ASSET_VER}`,
    focal: '74% 24%'
  },
  body: {
    sys: 'SYS.04',
    protocol: 'BIOMETRICS // CHASSIS',
    img: `assets/img/cyber/tasks.jpg?v=${ASSET_VER}`,
    focal: '74% 24%'
  },
  reading: {
    sys: 'SYS.05',
    protocol: 'ARCHIVE // COGNITION',
    img: `assets/img/cyber/reading.jpg?v=${ASSET_VER}`,
    focal: '76% 48%'
  },
  journal: {
    sys: 'SYS.06',
    protocol: 'MEMORY // CORTEX',
    img: `assets/img/cyber/memento.jpg?v=${ASSET_VER}`,
    focal: '72% 26%'
  },
  finance: {
    sys: 'SYS.07',
    protocol: 'FORTRESS // COLD LOGIC',
    img: `assets/img/cyber/shiver.jpg?v=${ASSET_VER}`,
    focal: '74% 28%'
  },
  f1: {
    sys: 'SYS.08',
    protocol: 'TELEMETRY // PADDOCK',
    img: `assets/img/cyber/f1.jpg?v=${ASSET_VER}`,
    focal: '76% 52%'
  },
  settings: {
    sys: 'SYS.09',
    protocol: 'SYSTEM // KERNEL',
    img: `assets/img/cyber/settings.jpg?v=${ASSET_VER}`,
    focal: '76% 45%'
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
 * Encabezado panorámico Cyberpunk unificado para cualquiera de las 9 pestañas
 */
export function renderModuleHero({
  moduleKey = 'dashboard',
  eyebrow = '',
  title = '',
  subtitleHTML = '',
  spectrumBars = null,
  actionsHTML = ''
}) {
  const meta = MODULE_HERO_META[moduleKey] || MODULE_HERO_META.dashboard;

  if (!areCyberHeadersEnabled()) {
    return `
      <header class="page-header">
        <div class="page-title-group">
          ${eyebrow ? `<span class="page-eyebrow">${eyebrow}</span>` : ''}
          <h1 class="page-title">${title}</h1>
          ${subtitleHTML ? `<p class="page-subtitle">${subtitleHTML}</p>` : ''}
        </div>
        ${actionsHTML ? `<div class="page-actions">${actionsHTML}</div>` : ''}
      </header>
    `;
  }

  const bars = spectrumBars || computeTelemetryWave(moduleKey.length, 0.6, 46);

  return `
    <section class="cyber-stage" data-module-stage="${moduleKey}" aria-label="${title}">
      <div class="cyber-stage-art" aria-hidden="true">
        <img
          src="${meta.img}"
          alt=""
          class="cyber-stage-img"
          style="object-position:${meta.focal};"
          decoding="async"
        />
        <div class="cyber-stage-fade"></div>
      </div>

      <div class="cyber-stage-topbar">
        <div class="cyber-stage-brand">
          <span class="cyber-stage-brand-strong">DARKNESS</span>
          <span class="cyber-stage-brand-sep" aria-hidden="true"></span>
          <span class="cyber-stage-brand-sub">${meta.protocol}</span>
        </div>

        <div class="cyber-stage-status" aria-hidden="true">
          <span class="cyber-stage-sys mono">${meta.sys}</span>
          <span class="cyber-stage-sigil">${cyberSigilSVG(21)}</span>
        </div>
      </div>

      <div class="cyber-stage-body">
        <div class="cyber-stage-greeting">
          ${eyebrow ? `<span class="cyber-stage-eyebrow mono">${eyebrow}</span>` : ''}
          <h1 class="cyber-stage-display">${title}</h1>
          ${subtitleHTML ? `<p class="cyber-stage-sub">${subtitleHTML}</p>` : ''}
        </div>

        <div class="cyber-stage-telemetry">
          <div class="cyber-stage-wave-row">
            ${renderSpectrumBarsHTML(bars)}
            <span class="cyber-stage-timecode mono" data-cyber-timecode>${formatCyberTimecode()}</span>
          </div>
        </div>

        ${actionsHTML ? `<div class="cyber-stage-actions">${actionsHTML}</div>` : ''}
      </div>
    </section>
  `;
}

/**
 * Campo estelar HD + nebulosas vivas + estrellas con destello alternado (#pin-gate)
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
  let stars = [];
  let beacons = [];
  let nebulae = [];
  let meteor = null;

  const palette = [
    '250, 250, 255', // blanco diamante
    '210, 232, 255', // plata hielo
    '150, 212, 255', // azul estelar
    '248, 232, 150'  // destello dorado tenue
  ];

  const buildScene = () => {
    const count = Math.min(260, Math.max(130, Math.round((width * height) / 7200)));
    stars = Array.from({ length: count }, (_, idx) => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: Math.random() < 0.82 ? (0.42 + Math.random() * 0.72) : (1.0 + Math.random() * 0.65),
      minA: 0.12 + Math.random() * 0.22,
      maxA: 0.55 + Math.random() * 0.45,
      speed: 0.0014 + Math.random() * 0.0032,
      phase: (idx * 1.37) + Math.random() * Math.PI * 2,
      driftX: (Math.random() - 0.5) * 0.014,
      driftY: -(0.012 + Math.random() * 0.032),
      rgb: palette[Math.random() < 0.68 ? 0 : Math.floor(Math.random() * palette.length)]
    }));

    // Estrellas puntuales que aumentan su brillo suavemente por turnos (sin cruces ni exagerar)
    const beaconCount = Math.min(34, Math.max(20, Math.round((width * height) / 48000)));
    beacons = Array.from({ length: beaconCount }, (_, i) => ({
      x: (0.06 + 0.88 * ((i * 0.6180339887) % 1)) * width + (Math.random() - 0.5) * 40,
      y: (0.06 + 0.84 * Math.random()) * height,
      baseR: 0.68 + Math.random() * 0.52,
      speed: 0.00085 + (i % 5) * 0.00024,
      phase: (i / beaconCount) * Math.PI * 2 * 3.0 + Math.random() * 0.6,
      rgb: palette[i % 6 === 0 ? 3 : i % 3 === 0 ? 2 : 0]
    }));

    // Capas sutiles de nebulosa viva que respiran y se desplazan suavemente
    nebulae = [
      { cx: 0.34, cy: 0.38, rx: 0.34, ry: 0.16, angle: 0.42, rgb: '120, 175, 235', baseA: 0.048, speed: 0.00032, phase: 0.2 },
      { cx: 0.58, cy: 0.56, rx: 0.38, ry: 0.15, angle: 0.28, rgb: '165, 195, 240', baseA: 0.042, speed: 0.00026, phase: 2.1 },
      { cx: 0.46, cy: 0.46, rx: 0.26, ry: 0.11, angle: -0.35, rgb: '245, 220, 130', baseA: 0.024, speed: 0.00038, phase: 4.0 }
    ];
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

    // 1. Respiración suave de velos de nebulosa
    for (let n = 0; n < nebulae.length; n++) {
      const nb = nebulae[n];
      const breathe = reducedMotion ? 1 : (0.72 + 0.28 * Math.sin(now * nb.speed + nb.phase));
      const ox = reducedMotion ? 0 : Math.sin(now * 0.00012 + nb.phase) * 18;
      const oy = reducedMotion ? 0 : Math.cos(now * 0.00010 + nb.phase) * 12;
      const x = nb.cx * width + ox;
      const y = nb.cy * height + oy;
      const r = Math.max(width * nb.rx, height * nb.ry);

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(nb.angle);
      ctx.scale(1, (height * nb.ry) / Math.max(1, width * nb.rx));
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, `rgba(${nb.rgb}, ${(nb.baseA * breathe).toFixed(4)})`);
      g.addColorStop(0.55, `rgba(${nb.rgb}, ${(nb.baseA * 0.42 * breathe).toFixed(4)})`);
      g.addColorStop(1, `rgba(${nb.rgb}, 0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Campo de micro-estrellas nítidas centelleando fuera de fase
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (!reducedMotion) {
        s.x += s.driftX;
        s.y += s.driftY;
        if (s.y < -2) { s.y = height + 2; s.x = Math.random() * width; }
        if (s.x < -2) s.x = width + 2;
        if (s.x > width + 2) s.x = -2;
      }
      const wave = reducedMotion ? 0.65 : (0.5 + 0.5 * Math.sin(now * s.speed + s.phase));
      const alpha = s.minA + (s.maxA - s.minA) * wave;

      ctx.fillStyle = `rgba(${s.rgb}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // 3. Estrellas puntuales que aumentan un poco su brillo alternativamente (sin líneas en cruz)
    for (let i = 0; i < beacons.length; i++) {
      const b = beacons[i];
      const raw = reducedMotion ? 0.5 : (0.5 + 0.5 * Math.sin(now * b.speed + b.phase));
      const flare = Math.pow(raw, 3.2);
      const coreAlpha = 0.22 + 0.72 * flare;
      const coreR = b.baseR * (0.9 + 0.28 * flare);

      if (flare > 0.15) {
        const haloR = coreR * (2.2 + flare * 1.4);
        const halo = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, haloR);
        halo.addColorStop(0, `rgba(${b.rgb}, ${(0.22 * flare).toFixed(3)})`);
        halo.addColorStop(1, `rgba(${b.rgb}, 0)`);
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(b.x, b.y, haloR, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = `rgba(${b.rgb}, ${coreAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(b.x, b.y, coreR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4. Estela fugaz orbital ocasional
    if (!reducedMotion) {
      if (!meteor && Math.random() < 0.0045) {
        meteor = {
          x: width * (0.22 + Math.random() * 0.68),
          y: height * (0.05 + Math.random() * 0.36),
          vx: -(4.2 + Math.random() * 2.8),
          vy: 1.7 + Math.random() * 1.5,
          life: 0,
          maxLife: 32 + Math.random() * 18
        };
      }
      if (meteor) {
        meteor.x += meteor.vx;
        meteor.y += meteor.vy;
        meteor.life += 1;
        const fade = Math.sin((meteor.life / meteor.maxLife) * Math.PI);
        const grad = ctx.createLinearGradient(
          meteor.x,
          meteor.y,
          meteor.x - meteor.vx * 9,
          meteor.y - meteor.vy * 9
        );
        grad.addColorStop(0, `rgba(250, 250, 255, ${(0.78 * fade).toFixed(3)})`);
        grad.addColorStop(1, 'rgba(250, 250, 255, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(meteor.x, meteor.y);
        ctx.lineTo(meteor.x - meteor.vx * 9, meteor.y - meteor.vy * 9);
        ctx.stroke();
        if (meteor.life >= meteor.maxLife) meteor = null;
      }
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
