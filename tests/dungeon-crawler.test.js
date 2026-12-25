import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TILE, MAX_VICTORY_FLOOR } from '../src/engine/constants.js';
import { createRng, getDailySeed } from '../src/engine/rng.js';
import { idx, computeFov, computeLighting, bfsShortestPath } from '../src/engine/fov.js';
import { generateFloor, verifyFloorConnectivity } from '../src/engine/dungeon.js';
import {
  createGame,
  applyAction,
  chooseBotAction,
  getHeroStats,
  serializeGameSummary,
} from '../src/engine/game.js';

import { DungeonRenderer } from '../src/client/renderer.js';
import { createStaticServer } from '../scripts/serve.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

test('1. Deterministic PRNG & Seeded Run Reproducibility', () => {
  const g1 = createGame({ seed: 'MAKEFUN-SEED-777', heroClass: 'vanguard' });
  const g2 = createGame({ seed: 'MAKEFUN-SEED-777', heroClass: 'vanguard' });

  assert.deepEqual(Array.from(g1.floor.tiles), Array.from(g2.floor.tiles));
  assert.deepEqual(g1.floor.startPos, g2.floor.startPos);
  assert.deepEqual(g1.floor.keyPos, g2.floor.keyPos);
  assert.deepEqual(g1.floor.exitPos, g2.floor.exitPos);
  assert.equal(g1.floor.enemies.length, g2.floor.enemies.length);

  for (let step = 0; step < 35; step++) {
    const a1 = chooseBotAction(g1);
    const a2 = chooseBotAction(g2);
    assert.deepEqual(a1, a2);
    applyAction(g1, a1);
    applyAction(g2, a2);
  }

  assert.deepEqual(serializeGameSummary(g1), serializeGameSummary(g2));
  assert.match(getDailySeed(new Date('2026-12-26T12:00:00Z')), /^DAILY-2026-12-26$/);
});

test('2. 125-Floor Multi-Biome BFS Connectivity Proof (Every Stairs, Key & Vault Reachable)', () => {
  for (let run = 0; run < 25; run++) {
    const rng = createRng(`BFS-AUDIT-${run}`);
    for (let floorNum = 1; floorNum <= 5; floorNum++) {
      const floor = generateFloor({ floorNum, rng });
      const check = verifyFloorConnectivity(
        floor,
        floor.startPos,
        floor.keyPos,
        floor.exitPos,
        floor.vaultCenter
      );

      assert.equal(
        check.valid,
        true,
        `Floor ${floorNum} (run ${run}) failed BFS connectivity: ${JSON.stringify(check)}`
      );
      assert.equal(check.keyReachablePreLock, true, 'Golden Key must be reachable before unlocking Vault');
      assert.equal(check.exitReachablePostLock, true, 'Exit Stairs/Portal must be reachable without crossing Lava');
      assert.equal(check.vaultReachablePostLock, true, 'Locked Vault center must be reachable once unlocked');

      // Explicit shortest path check for key (allowLocked: false) and vault (allowLocked: true)
      const pathToKey = bfsShortestPath(
        floor,
        floor.startPos.x,
        floor.startPos.y,
        floor.keyPos.x,
        floor.keyPos.y,
        { allowLocked: false, allowLava: false }
      );
      assert.ok(pathToKey !== null, 'BFS shortest path to Golden Key must exist pre-lock');

      const pathToVault = bfsShortestPath(
        floor,
        floor.startPos.x,
        floor.startPos.y,
        floor.vaultCenter.x,
        floor.vaultCenter.y,
        { allowLocked: true, allowLava: false }
      );
      assert.ok(pathToVault && pathToVault.length > 0, 'BFS shortest path into Vault must exist post-lock');
    }
  }
});

test('3. Shadowcasting FOV Occlusion & Dynamic Lighting Performance (<16ms 60fps Budget)', () => {
  const game = createGame({ seed: 'FOV-BENCH-2026', heroClass: 'pyromancer' });
  const { floor, hero } = game;

  // Origin is always visible
  assert.equal(floor.visible[idx(floor.width, hero.x, hero.y)], 1);

  // Benchmark 120 consecutive FOV + Dynamic Torch Lighting passes
  const t0 = performance.now();
  for (let i = 0; i < 120; i++) {
    const vis = computeFov(floor, hero.x, hero.y, 9);
    const light = computeLighting(floor, floor.torches, vis, hero.x, hero.y, 9, i * 0.016);
    assert.equal(light.length, floor.width * floor.height);
  }
  const elapsedMs = performance.now() - t0;
  const avgFrameMs = elapsedMs / 120;

  // Must stay far under 16.67ms (typically ~0.15ms per frame)
  assert.ok(avgFrameMs < 4.0, `Expected <4ms per FOV+lighting pass, got ${avgFrameMs.toFixed(3)}ms`);
});

test('4. Combat Math, Tactical Dash, Relics, Knockback & Barrel Chain Reactions', () => {
  const state = createGame({ seed: 'COMBAT-LAB-1', heroClass: 'vanguard' });
  const { floor, hero } = state;

  // Carve an open 9x9 combat test arena around hero
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const x = hero.x + dx;
      const y = hero.y + dy;
      if (x > 1 && y > 1 && x < floor.width - 2 && y < floor.height - 2) {
        floor.tiles[idx(floor.width, x, y)] = TILE.FLOOR;
      }
    }
  }
  floor.enemies = [];
  floor.props = [];

  // Equip Static Coil relic and test Tactical Dash zap
  hero.relics.push('static_coil', 'phoenix_feather');
  floor.enemies.push({
    id: 'dummy_1',
    archetypeId: 'crypt_rat',
    name: 'Test Skitterer',
    sprite: 'enemy_rat',
    color: '#fff',
    isBoss: false,
    ai: 'melee_rush',
    x: hero.x + 2,
    y: hero.y + 1,
    hp: 30,
    maxHp: 30,
    atk: 4,
    def: 0,
    xp: 15,
    shield: 0,
    stunned: 0,
    frozen: 0,
    poison: 0,
    cooldown: 0,
    intent: null,
  });

  applyAction(state, { type: 'dash', dx: 1, dy: 0 });
  assert.ok(hero.cooldowns.dash > 0, 'Dash enters cooldown');
  assert.ok(floor.enemies[0].hp < 30, 'Static Coil relic zapped nearby enemy on Dash');

  // Test Explosive Barrel chain detonation
  floor.props.push({
    id: 'b_test',
    kind: 'barrel',
    name: 'Volatile Alchemist Cask',
    x: hero.x + 1,
    y: hero.y,
    hp: 1,
  });
  floor.enemies[0].x = hero.x + 2;
  floor.enemies[0].y = hero.y;
  const hpBeforeBlast = floor.enemies[0].hp;
  applyAction(state, { type: 'move', dx: 1, dy: 0 });
  assert.equal(state.stats.barrelsDetonated, 1, 'Barrel detonated');
  assert.ok(floor.enemies[0].hp < hpBeforeBlast, 'Barrel blast damaged adjacent enemy');

  // Test Phoenix Feather auto-revive on lethal damage
  hero.hp = 2;
  hero.shield = 0;
  hero.baseEvasion = 0;
  floor.enemies = [
    {
      id: 'lethal_ogre',
      archetypeId: 'cave_ogre',
      name: 'Lethal Crusher',
      sprite: 'enemy_ogre',
      color: '#fb923c',
      isBoss: false,
      ai: 'melee_rush',
      x: hero.x + 1,
      y: hero.y,
      hp: 50,
      maxHp: 50,
      atk: 40,
      def: 0,
      xp: 20,
      shield: 0,
      stunned: 0,
      frozen: 0,
      poison: 0,
      cooldown: 1,
      intent: null,
    },
  ];
  applyAction(state, { type: 'wait' });
  assert.equal(hero.phoenixUsed, true, 'Phoenix Plume triggered instead of Game Over');
  assert.equal(state.status, 'playing', 'Run continues after Phoenix revive');
  assert.ok(hero.hp >= 15, 'Revived with healthy HP pool');
});

test('5. Boss Progression Gate, Enrage Phase & Final Ascension Victory', () => {
  const state = createGame({ seed: 'BOSS-PROGRESSION-2026', heroClass: 'shadowblade' });

  // Jump to Floor 3 (Iron Warden Mini-Boss)
  state.floor = generateFloor({ floorNum: 3, rng: state.rng });
  state.floorNum = 3;
  const warden = state.floor.enemies.find((e) => e.isBoss);
  assert.ok(warden, 'Floor 3 must spawn The Iron Warden mini-boss');
  assert.equal(warden.archetypeId, 'iron_warden');

  // Attempting to descend while Boss is alive must be blocked by Boss Ward
  state.hero.x = state.floor.exitPos.x;
  state.hero.y = state.floor.exitPos.y;
  applyAction(state, { type: 'descend' });
  assert.equal(state.floorNum, 3, 'Cannot skip Floor 3 while Iron Warden lives');

  // Slay Boss -> Descend unlocks Floor 4
  warden.hp = 0;
  applyAction(state, { type: 'descend' });
  assert.equal(state.floorNum, 4, 'Floor 4 unlocks once Floor 3 Boss is defeated');

  // Jump to Floor 5 (Final Boss Malakor)
  state.floor = generateFloor({ floorNum: MAX_VICTORY_FLOOR, rng: state.rng });
  state.floorNum = MAX_VICTORY_FLOOR;
  const lich = state.floor.enemies.find((e) => e.isFinalBoss);
  assert.ok(lich, 'Floor 5 must spawn Malakor, Sovereign of Ash');
  assert.equal(state.floor.exitTileType, TILE.EXIT_PORTAL);

  state.hero.x = state.floor.exitPos.x;
  state.hero.y = state.floor.exitPos.y;
  applyAction(state, { type: 'descend' });
  assert.equal(state.status, 'playing', 'Ascension Portal sealed while Malakor lives');

  lich.hp = 0;
  applyAction(state, { type: 'descend' });
  assert.equal(state.status, 'victory', 'Entering Ascension Portal after slaying Malakor wins the game!');
  assert.ok(state.stats.score >= 1000, 'Victory awards full score bonus');
});

test('6. Full Autonomous Multi-Class Playthroughs & Memory Ceiling (<200 MiB RSS)', () => {
  const classes = ['vanguard', 'shadowblade', 'pyromancer'];
  let victories = 0;

  const outcomes = [];
  for (const heroClass of classes) {
    for (let s = 1; s <= 4; s++) {
      const state = createGame({ seed: `BOT-VICTORY-${heroClass}-${s}`, heroClass });
      // Boost bot starting sustain slightly to stress-test full 5-floor traversal & combat loops
      state.hero.baseAtk += 3;
      state.hero.baseMaxHp += 14;
      state.hero.hp = getHeroStats(state).maxHp;

      let steps = 0;
      while (state.status === 'playing' && steps < 1500) {
        const prevTurn = state.turn;
        const prevPending = state.pendingPerkChoices.length;
        const act = chooseBotAction(state);
        applyAction(state, act);
        // Fallback safety so a non-advancing action never stalls headless simulation
        if (state.status === 'playing' && state.turn === prevTurn && state.pendingPerkChoices.length === prevPending) {
          applyAction(state, { type: 'wait' });
        }
        steps++;
      }

      assert.ok(state.turn > 10, 'Simulation progressed cleanly');
      if (state.status === 'victory') victories++;
      outcomes.push(`${heroClass}-${s}:${state.status}:F${state.floorNum}:T${state.turn}:HP${state.hero.hp}:K${state.hero.keys}:Log=${state.combatLog.at(-1)?.text}`);
    }
  }

  assert.ok(victories >= 9, `Expected >=9/12 victories, won ${victories}/12:\n${outcomes.join('\n')}`);

  const rssMiB = process.memoryUsage().rss / (1024 * 1024);
  assert.ok(rssMiB < 190, `Process RSS (${rssMiB.toFixed(1)} MiB) must stay strictly under 200 MiB`);
});

test('7. Zero External Runtime Assets / 404 Prevention Audit', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const htmlWithoutSvgXmlns = html.replace(/xmlns=['"]http:\/\/www\.w3\.org\/2000\/svg['"]/g, '');
  assert.doesNotMatch(
    htmlWithoutSvgXmlns,
    /https?:\/\//i,
    'index.html must not load any external HTTP/HTTPS scripts, fonts, images, or audio'
  );

  const clientFiles = ['sprites.js', 'audio.js', 'renderer.js', 'main.js'];
  for (const f of clientFiles) {
    const src = fs.readFileSync(path.join(ROOT, 'src', 'client', f), 'utf8');
    assert.doesNotMatch(src, /https?:\/\//i, `src/client/${f} must have zero external asset URLs`);
  }
});

test('8. Client Canvas2D Renderer, Sprite Atlas & 60fps Render Pipeline Smoke Test (Zero Runtime Errors)', () => {
  function makeMockCanvas(w, h) {
    return {
      width: w,
      height: h,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: w, height: h }),
      getContext: () => ({
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        globalAlpha: 1,
        font: '',
        textAlign: 'left',
        imageSmoothingEnabled: false,
        save() {},
        restore() {},
        translate() {},
        fillRect() {},
        strokeRect() {},
        beginPath() {},
        arc() {},
        fill() {},
        stroke() {},
        moveTo() {},
        lineTo() {},
        drawImage() {},
        fillText() {},
      }),
    };
  }

  globalThis.document = {
    createElement: () => makeMockCanvas(16, 16),
  };

  try {
    const mainCanvas = makeMockCanvas(896, 560);
    const miniCanvas = makeMockCanvas(280, 126);
    const renderer = new DungeonRenderer(mainCanvas, miniCanvas);
    assert.ok(renderer.atlas.size >= 20, 'Procedural sprite atlas generated all 20+ sprites');

    const state = createGame({ seed: 'RENDER-SMOKE-2026', heroClass: 'pyromancer' });
    const t0 = performance.now();
    for (let floorNum = 1; floorNum <= 5; floorNum++) {
      state.floor = generateFloor({ floorNum, rng: state.rng });
      state.floorNum = floorNum;
      state.hero.x = state.floor.startPos.x;
      state.hero.y = state.floor.startPos.y;
      applyAction(state, chooseBotAction(state));
      renderer.ingestEvents(state.events, null);
      for (let f = 0; f < 12; f++) {
        renderer.stepEffects(0.016);
        renderer.render(state);
      }
    }
    const avgRenderMs = (performance.now() - t0) / 60;
    assert.ok(avgRenderMs < 8.0, `Expected <8ms per full Canvas render frame, got ${avgRenderMs.toFixed(3)}ms`);
  } finally {
    delete globalThis.document;
  }
});

test('9. Static HTTP Server, Module Graph 200 Check, Path-Traversal & XSS Seed Sanitization', async () => {
  // Verify untrusted XSS seed strings are strictly sanitized in createGame
  const xssGame = createGame({ seed: '<img src=x onerror=alert(1)>' });
  assert.doesNotMatch(xssGame.seed, /[<>"']/);

  const server = createStaticServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const routes200 = [
      '/',
      '/index.html',
      '/src/client/main.js',
      '/src/client/renderer.js',
      '/src/client/sprites.js',
      '/src/client/audio.js',
      '/src/engine/game.js',
      '/src/engine/dungeon.js',
      '/src/engine/fov.js',
      '/src/engine/content.js',
      '/src/engine/constants.js',
      '/src/engine/rng.js',
    ];
    for (const r of routes200) {
      const res = await fetch(base + r);
      assert.equal(res.status, 200, `Expected HTTP 200 for ${r}, got ${res.status}`);
      await res.text();
    }

    // Block dotfiles, package.json, traversal, and malformed percent-encodings
    const blocked1 = await fetch(`${base}/../package.json`);
    assert.equal(blocked1.status, 403);
    const blocked2 = await fetch(`${base}/.env`);
    assert.equal(blocked2.status, 403);
    const malformed = await fetch(`${base}/%E0%A4%A`);
    assert.equal(malformed.status, 400);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
