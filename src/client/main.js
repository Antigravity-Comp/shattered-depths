import { TILE, TILE_NAMES } from '../engine/constants.js';
import { getDailySeed } from '../engine/rng.js';
import { idx, inBounds, bfsShortestPath } from '../engine/fov.js';
import { HERO_CLASSES, RELICS, CONSUMABLES } from '../engine/content.js';
import {
  createGame,
  applyAction,
  chooseBotAction,
  getHeroStats,
  serializeGameSummary,
} from '../engine/game.js';
import { ProceduralAudio } from './audio.js';
import { DungeonRenderer } from './renderer.js';

const params = new URLSearchParams(window.location.search);
const initialClass = params.get('class') || 'vanguard';
const initialSeed = params.get('seed') || getDailySeed();

const canvas = document.getElementById('game-canvas');
const minimapCanvas = document.getElementById('minimap-canvas');
const audio = new ProceduralAudio();
const renderer = new DungeonRenderer(canvas, minimapCanvas);

let state = createGame({
  seed: initialSeed,
  heroClass: initialClass,
  mode: 'standard',
});

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

let dashMode = false;
let autoBotActive = params.get('autobot') === '1';
let botAccumulator = 0;

function dispatchAction(action) {
  audio.ensureContext();
  dashMode = false;
  applyAction(state, action);
  renderer.ingestEvents(state.events, audio);
  const bossAlive = state.floor.enemies.some((e) => e.hp > 0 && e.isBoss);
  audio.setBossIntensity(bossAlive);
  syncHud();
}

function startNewRun(opts = {}) {
  autoBotActive = false;
  dashMode = false;
  const classSelect = document.getElementById('class-select');
  const seedInput = document.getElementById('seed-input');
  const heroClass = opts.heroClass || classSelect.value || 'vanguard';
  const seed = opts.seed || seedInput.value.trim() || getDailySeed();
  seedInput.value = seed;
  classSelect.value = heroClass;

  state = createGame({
    seed,
    heroClass,
    mode: opts.mode || 'standard',
  });
  window.__GAME_STATE__ = state;
  renderer.ingestEvents(state.events, audio);
  syncHud();
}

function syncHud() {
  window.__GAME_STATE__ = state;
  const stats = getHeroStats(state);
  const { hero, floor } = state;

  document.getElementById('floor-badge').textContent = `FLOOR ${state.floorNum}/${state.maxFloors} · ${floor.biome.name.toUpperCase()}`;
  document.getElementById('seed-display').textContent = state.seed;
  document.getElementById('turn-display').textContent = `Turn ${state.turn} · Score ${state.stats.score}`;

  const hpPct = Math.max(0, Math.min(100, (hero.hp / stats.maxHp) * 100));
  document.getElementById('hp-bar-fill').style.width = `${hpPct}%`;
  document.getElementById('hp-text').textContent =
    hero.shield > 0 ? `${hero.hp}/${stats.maxHp} (+${hero.shield} SHD)` : `${hero.hp}/${stats.maxHp}`;

  const xpPct = Math.max(0, Math.min(100, (hero.xp / hero.nextXp) * 100));
  document.getElementById('xp-bar-fill').style.width = `${xpPct}%`;
  document.getElementById('xp-text').textContent = `Lv.${hero.level} (${hero.xp}/${hero.nextXp} XP)`;

  document.getElementById('stat-atk').textContent = stats.atk;
  document.getElementById('stat-def').textContent = stats.def;
  document.getElementById('stat-crit').textContent = `${Math.round(stats.crit * 100)}%`;
  document.getElementById('stat-eva').textContent = `${Math.round(stats.evasion * 100)}%`;
  document.getElementById('stat-gold').textContent = hero.gold;
  document.getElementById('stat-keys').textContent = hero.keys;

  document.getElementById('gear-weapon').innerHTML = `<strong>${escapeHtml(stats.weapon.name)}</strong><span>${escapeHtml(stats.weapon.desc)}</span>`;
  document.getElementById('gear-armor').innerHTML = `<strong>${escapeHtml(stats.armor.name)}</strong><span>${escapeHtml(stats.armor.desc)}</span>`;

  // Relics list
  const relicsEl = document.getElementById('relics-list');
  if (hero.relics.length === 0) {
    relicsEl.innerHTML = '<div class="muted-hint">Unlock floor Vaults with Golden Keys to claim Synergistic Relics.</div>';
  } else {
    relicsEl.innerHTML = hero.relics
      .map((rId) => {
        const r = RELICS[rId];
        return `<div class="relic-chip" style="border-color:${escapeHtml(r.color)}" title="${escapeHtml(r.desc)}"><span style="color:${escapeHtml(r.color)}">◆</span> ${escapeHtml(r.name)}</div>`;
      })
      .join('');
  }

  // Action buttons
  const btnDash = document.getElementById('btn-dash');
  btnDash.textContent =
    hero.cooldowns.dash > 0
      ? `[E] Dash (${hero.cooldowns.dash}t)`
      : dashMode
      ? '[E] Click/Dir to Dash!'
      : '[E] Tactical Dash';
  btnDash.disabled = hero.cooldowns.dash > 0;
  btnDash.classList.toggle('active-mode', dashMode);

  const btnSkill = document.getElementById('btn-skill');
  btnSkill.textContent =
    hero.cooldowns.classSkill > 0
      ? `[R] ${stats.cls.skillName} (${hero.cooldowns.classSkill}t)`
      : `[R] ${stats.cls.skillName}`;
  btnSkill.title = stats.cls.skillDesc;
  btnSkill.disabled = hero.cooldowns.classSkill > 0;

  const btnWave = document.getElementById('btn-wave');
  btnWave.textContent =
    hero.cooldowns.shockwave > 0
      ? `[F] Shockwave (${hero.cooldowns.shockwave}t)`
      : '[F] Shockwave';
  btnWave.disabled = hero.cooldowns.shockwave > 0;

  const curTile = floor.tiles[idx(floor.width, hero.x, hero.y)];
  const btnWait = document.getElementById('btn-wait');
  if (curTile === TILE.STAIRS) {
    btnWait.textContent = '[Space] Descend Stairs ▼';
    btnWait.classList.add('highlight-exit');
  } else if (curTile === TILE.EXIT_PORTAL) {
    btnWait.textContent = '[Space] Enter Ascension Portal ★';
    btnWait.classList.add('highlight-exit');
  } else {
    btnWait.textContent = '[Space] Brace (+3 SHD)';
    btnWait.classList.remove('highlight-exit');
  }

  // Belt Consumables [1-4]
  const beltEl = document.getElementById('belt-slots');
  beltEl.innerHTML = [0, 1, 2, 3]
    .map((slot) => {
      const cId = hero.consumables[slot];
      if (!cId) {
        return `<button class="belt-btn empty" disabled>[${slot + 1}] Empty</button>`;
      }
      const def = CONSUMABLES[cId];
      return `<button class="belt-btn" data-slot="${slot}" title="${def.desc}" style="border-color:${def.color}">[${slot + 1}] ${def.short}</button>`;
    })
    .join('');

  beltEl.querySelectorAll('.belt-btn[data-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      dispatchAction({ type: 'use_item', index: Number(btn.dataset.slot) });
    });
  });

  // Combat Log
  const logEl = document.getElementById('combat-log');
  logEl.innerHTML = state.combatLog
    .slice(-14)
    .reverse()
    .map(
      (entry) =>
        `<div class="log-line log-${escapeHtml(entry.tone)}"><small>T${Number(entry.turn)}</small> ${escapeHtml(entry.text)}</div>`
    )
    .join('');

  // Auto-Bot button state
  const botBtn = document.getElementById('btn-autobot');
  botBtn.textContent = autoBotActive ? '⚡ Auto-Bot: ON [B]' : '🤖 Auto-Bot [B]';
  botBtn.classList.toggle('active-mode', autoBotActive);

  // Level-up Perk Modal
  const perkModal = document.getElementById('perk-modal');
  if (state.pendingPerkChoices.length > 0 && state.status === 'playing') {
    perkModal.classList.remove('hidden');
    const container = document.getElementById('perk-choices');
    container.innerHTML = state.pendingPerkChoices
      .map(
        (p, i) => `
        <button class="perk-card" data-perk-idx="${i}">
          <div class="perk-key">[${i + 1}]</div>
          <div class="perk-title">${p.name}</div>
          <div class="perk-desc">${p.desc}</div>
        </button>`
      )
      .join('');
    container.querySelectorAll('.perk-card').forEach((card) => {
      card.addEventListener('click', () => {
        dispatchAction({ type: 'choose_perk', index: Number(card.dataset.perkIdx) });
      });
    });
  } else {
    perkModal.classList.add('hidden');
  }

  // End-of-Run Summary Modal
  const endModal = document.getElementById('end-modal');
  if (state.status === 'victory' || state.status === 'gameover') {
    autoBotActive = false;
    endModal.classList.remove('hidden');
    document.getElementById('end-title').textContent =
      state.status === 'victory' ? '★ SHATTERED DEPTHS CONQUERED! ★' : '☠ FALLEN IN THE DEPTHS ☠';
    document.getElementById('end-title').className =
      state.status === 'victory' ? 'victory-text' : 'gameover-text';
    document.getElementById('end-subtitle').textContent =
      state.status === 'victory'
        ? `Ascended past Malakor on Turn ${state.turn} as ${hero.name}!`
        : state.deathReason || 'Your expedition has ended.';
    document.getElementById('end-summary').innerHTML = `
      <div><span>Final Score</span><strong>${Number(state.stats.score)}</strong></div>
      <div><span>Floor Reached</span><strong>${Number(state.floorNum)} (${escapeHtml(floor.biome.name)})</strong></div>
      <div><span>Enemies Slain</span><strong>${Number(state.stats.kills)} (Bosses: ${Number(state.stats.bossKills)})</strong></div>
      <div><span>Telegraphs Dodged</span><strong>${Number(state.stats.dodgedTelegraphs)}</strong></div>
      <div><span>Vaults Unlocked</span><strong>${Number(state.stats.vaultsOpened)}</strong></div>
      <div><span>Run Seed</span><strong>${escapeHtml(state.seed)}</strong></div>
    `;
  } else {
    endModal.classList.add('hidden');
  }
}

// Keyboard Controls
window.addEventListener('keydown', (e) => {
  if (document.activeElement && document.activeElement.tagName === 'INPUT') return;

  if (state.pendingPerkChoices.length > 0) {
    if (e.key === '1' || e.key === '2' || e.key === '3') {
      e.preventDefault();
      dispatchAction({ type: 'choose_perk', index: Number(e.key) - 1 });
      return;
    }
  }

  const key = e.key.toLowerCase();
  const dirMap = {
    arrowup: [0, -1],
    w: [0, -1],
    k: [0, -1],
    arrowdown: [0, 1],
    s: [0, 1],
    j: [0, 1],
    arrowleft: [-1, 0],
    a: [-1, 0],
    h: [-1, 0],
    arrowright: [1, 0],
    d: [1, 0],
    l: [1, 0],
  };

  if (dirMap[key]) {
    e.preventDefault();
    const [dx, dy] = dirMap[key];
    if (e.shiftKey || dashMode) {
      dispatchAction({ type: 'dash', dx, dy });
    } else {
      dispatchAction({ type: 'move', dx, dy });
    }
    return;
  }

  if (key === 'e') {
    e.preventDefault();
    if (state.hero.cooldowns.dash === 0) {
      dispatchAction({ type: 'dash', dx: state.hero.facing.dx, dy: state.hero.facing.dy });
    }
  } else if (key === 'r') {
    e.preventDefault();
    dispatchAction({ type: 'skill', slot: 'class' });
  } else if (key === 'f') {
    e.preventDefault();
    dispatchAction({ type: 'skill', slot: 'shockwave' });
  } else if (key === ' ' || key === 'enter' || key === 'g' || key === '.') {
    e.preventDefault();
    dispatchAction({ type: 'interact' });
  } else if (key >= '1' && key <= '4') {
    e.preventDefault();
    dispatchAction({ type: 'use_item', index: Number(key) - 1 });
  } else if (key === 'b') {
    e.preventDefault();
    autoBotActive = !autoBotActive;
    syncHud();
  }
});

// Mouse Hover Inspection & Click-to-Act
canvas.addEventListener('mousemove', (e) => {
  const t = renderer.screenToTile(e.clientX, e.clientY);
  renderer.hoverTile = t;
  const inspector = document.getElementById('hover-inspector');
  if (!t || !inBounds(state.floor.width, state.floor.height, t.x, t.y)) {
    renderer.previewPath = null;
    inspector.textContent = 'Hover any tile to inspect enemies, telegraphs, shrines, or click to move.';
    return;
  }

  const { floor, hero } = state;
  const ci = idx(floor.width, t.x, t.y);
  if (!floor.explored[ci]) {
    renderer.previewPath = null;
    inspector.textContent = `[${t.x},${t.y}] Unexplored Shadow`;
    return;
  }

  const enemy = floor.visible[ci]
    ? floor.enemies.find((en) => en.hp > 0 && en.x === t.x && en.y === t.y)
    : null;
  const item = floor.visible[ci]
    ? floor.groundItems.find((it) => it.x === t.x && it.y === t.y)
    : null;
  const prop = floor.visible[ci]
    ? floor.props.find((pr) => pr.hp > 0 && pr.x === t.x && pr.y === t.y)
    : null;

  if (enemy) {
    const intentTxt = enemy.intent ? ` · ⚠ TELEGRAPH: ${enemy.intent.label} (${enemy.intent.dmg} DMG)` : '';
    inspector.textContent = `${enemy.name} — ${enemy.hp}/${enemy.maxHp} HP, ${enemy.atk} ATK${intentTxt}`;
  } else if (item) {
    inspector.textContent = `Item: ${item.name} (Step here to collect)`;
  } else if (prop) {
    inspector.textContent = `${prop.name} — Strike or knock enemies into it for a 3x3 blast!`;
  } else {
    inspector.textContent = `[${t.x},${t.y}] ${TILE_NAMES[floor.tiles[ci]] || 'Floor'}`;
  }

  renderer.previewPath = bfsShortestPath(floor, hero.x, hero.y, t.x, t.y, {
    allowLocked: hero.keys > 0,
    allowLava: false,
  });
});

canvas.addEventListener('mouseleave', () => {
  renderer.hoverTile = null;
  renderer.previewPath = null;
});

canvas.addEventListener('click', (e) => {
  if (state.status !== 'playing' || state.pendingPerkChoices.length > 0) return;
  const t = renderer.screenToTile(e.clientX, e.clientY);
  if (!t || !inBounds(state.floor.width, state.floor.height, t.x, t.y)) return;

  const { hero, floor } = state;
  if (t.x === hero.x && t.y === hero.y) {
    dispatchAction({ type: 'interact' });
    return;
  }

  const dx = t.x - hero.x;
  const dy = t.y - hero.y;
  if (dashMode && (Math.abs(dx) <= 2 && Math.abs(dy) <= 2)) {
    dispatchAction({ type: 'dash', dx: Math.sign(dx), dy: Math.sign(dy) });
    return;
  }

  if (Math.abs(dx) + Math.abs(dy) === 1) {
    dispatchAction({ type: 'move', dx, dy });
    return;
  }

  const path = bfsShortestPath(floor, hero.x, hero.y, t.x, t.y, {
    allowLocked: hero.keys > 0,
    allowLava: false,
  });
  if (path && path.length > 0) {
    dispatchAction({ type: 'move', dx: path[0].x - hero.x, dy: path[0].y - hero.y });
  }
});

// UI Button Bindings
document.getElementById('btn-new-run').addEventListener('click', () => {
  const randomSeed = `RUN-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  startNewRun({ seed: randomSeed });
});

document.getElementById('btn-daily-run').addEventListener('click', () => {
  startNewRun({ seed: getDailySeed(), mode: 'daily' });
});

document.getElementById('class-select').addEventListener('change', (e) => {
  startNewRun({ heroClass: e.target.value, seed: document.getElementById('seed-input').value.trim() });
});

document.getElementById('btn-autobot').addEventListener('click', () => {
  autoBotActive = !autoBotActive;
  syncHud();
});

document.getElementById('btn-sfx').addEventListener('click', (e) => {
  const on = audio.toggleSfx();
  e.target.textContent = on ? '🔊 SFX' : '🔇 SFX';
});

document.getElementById('btn-music').addEventListener('click', (e) => {
  const on = audio.toggleMusic();
  e.target.textContent = on ? '🎵 Synth: ON' : '🎵 Synth: OFF';
});

document.getElementById('btn-dash').addEventListener('click', () => {
  dashMode = !dashMode;
  syncHud();
});

document.getElementById('btn-skill').addEventListener('click', () => {
  dispatchAction({ type: 'skill', slot: 'class' });
});

document.getElementById('btn-wave').addEventListener('click', () => {
  dispatchAction({ type: 'skill', slot: 'shockwave' });
});

document.getElementById('btn-wait').addEventListener('click', () => {
  dispatchAction({ type: 'interact' });
});

document.getElementById('btn-play-again').addEventListener('click', () => {
  const randomSeed = `RUN-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  startNewRun({ seed: randomSeed });
});

document.getElementById('btn-endless').addEventListener('click', () => {
  startNewRun({ seed: `ENDLESS-${getDailySeed()}`, mode: 'endless' });
});

// Deterministic test & AI-judge inspection hooks
window.render_game_to_text = () => JSON.stringify(serializeGameSummary(state));
window.advanceTime = (ms = 100) => {
  const dt = Math.max(0.001, ms / 1000);
  renderer.stepEffects(dt);
  renderer.render(state);
};

// Initialize HUD and 60fps Render Loop
document.getElementById('seed-input').value = initialSeed;
document.getElementById('class-select').value = HERO_CLASSES[initialClass] ? initialClass : 'vanguard';
syncHud();

let lastTs = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;

  if (autoBotActive && state.status === 'playing') {
    botAccumulator += dt;
    if (botAccumulator >= 0.16) {
      botAccumulator = 0;
      const botAct = chooseBotAction(state);
      if (botAct) dispatchAction(botAct);
    }
  }

  renderer.stepEffects(dt);
  renderer.render(state);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
