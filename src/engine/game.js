import { MAP_WIDTH, MAP_HEIGHT, MAX_VICTORY_FLOOR, TILE, DIRS_4, DIRS_8 } from './constants.js';
import { createRng, getDailySeed } from './rng.js';
import {
  idx,
  inBounds,
  isWalkableTile,
  computeFov,
  hasLineOfSight,
  bfsReachable,
  bfsShortestPath,
  computeDijkstraMap,
} from './fov.js';
import {
  HERO_CLASSES,
  WEAPONS,
  ARMORS,
  RELICS,
  CONSUMABLES,
  ENEMY_ARCHETYPES,
  LEVEL_PERKS,
} from './content.js';
import { generateFloor } from './dungeon.js';

export function getHeroStats(state) {
  const h = state.hero;
  const cls = HERO_CLASSES[h.classId] || HERO_CLASSES.vanguard;
  const weapon = WEAPONS[h.weaponId] || WEAPONS.rusty_blade;
  const armor = ARMORS[h.armorId] || ARMORS.tattered_tunic;
  const relics = new Set(h.relics);
  const perks = new Set(h.perks);

  let maxHp = h.baseMaxHp + armor.hpBonus;
  let atk = h.baseAtk + weapon.atkBonus;
  let def = h.baseDef + armor.defBonus;
  let crit = h.baseCrit + weapon.critBonus;
  let critMult = 1.75;
  let evasion = h.baseEvasion + armor.evasionBonus;
  let fovRadius = cls.fovRadius;

  if (perks.has('perk_precision')) {
    crit += 0.12;
    critMult += 0.25;
  }
  if (perks.has('perk_swift_dash')) {
    evasion += 0.08;
  }
  if (relics.has('chronos_hourglass')) {
    evasion += 0.08;
  }
  if (relics.has('magnetite_ring')) {
    fovRadius += 2;
  }

  return {
    maxHp,
    atk,
    def,
    crit: Math.min(0.85, crit),
    critMult,
    evasion: Math.min(0.55, evasion),
    fovRadius,
    weapon,
    armor,
    cls,
  };
}

function pushLog(state, text, tone = 'info') {
  state.combatLog.push({ turn: state.turn, text, tone });
  if (state.combatLog.length > 60) {
    state.combatLog.shift();
  }
}

function pushEvent(state, ev) {
  state.events.push(ev);
}

function refreshVision(state) {
  const { floor, hero } = state;
  const stats = getHeroStats(state);
  const vis = computeFov(floor, hero.x, hero.y, stats.fovRadius);
  floor.visible = vis;
  for (let i = 0; i < vis.length; i++) {
    if (vis[i]) floor.explored[i] = 1;
  }
  // Magnetite ring reveals key, locked door, and stairs on minimap
  if (hero.relics.includes('magnetite_ring')) {
    if (floor.exitPos) floor.explored[idx(floor.width, floor.exitPos.x, floor.exitPos.y)] = 1;
    if (floor.keyPos) floor.explored[idx(floor.width, floor.keyPos.x, floor.keyPos.y)] = 1;
    if (floor.lockedDoorPos) {
      floor.explored[idx(floor.width, floor.lockedDoorPos.x, floor.lockedDoorPos.y)] = 1;
    }
  }
}

function isBossAliveOnFloor(floor) {
  return floor.enemies.some((e) => e.hp > 0 && e.isBoss);
}

function getEnemyAt(floor, x, y) {
  for (const e of floor.enemies) {
    if (e.hp > 0 && e.x === x && e.y === y) return e;
  }
  return null;
}

function getPropAt(floor, x, y) {
  for (const p of floor.props) {
    if (p.hp > 0 && p.x === x && p.y === y) return p;
  }
  return null;
}

export function createGame(options = {}) {
  const mode = options.mode || 'standard';
  const rawSeed = options.seed || (mode === 'daily' ? getDailySeed() : 'SHATTERED-2026');
  const seed = String(rawSeed).replace(/[^A-Za-z0-9_.:-]/g, '-').slice(0, 48) || 'SHATTERED-2026';
  const classId = HERO_CLASSES[options.heroClass] ? options.heroClass : 'vanguard';
  const cls = HERO_CLASSES[classId];
  const rng = createRng(seed);

  const hero = {
    classId,
    name: cls.name,
    sprite: cls.sprite,
    color: cls.color,
    x: 0,
    y: 0,
    facing: { dx: 1, dy: 0 },
    level: 1,
    xp: 0,
    nextXp: 40,
    baseMaxHp: cls.maxHp,
    hp: cls.maxHp,
    shield: 0,
    baseAtk: cls.atk,
    baseDef: cls.def,
    baseCrit: cls.crit,
    baseEvasion: cls.evasion,
    weaponId: cls.startWeapon,
    armorId: cls.startArmor,
    relics: [],
    perks: [],
    consumables: [...cls.startItems],
    gold: 0,
    keys: 0,
    phoenixUsed: false,
    poison: 0,
    cooldowns: {
      dash: 0,
      classSkill: 0,
      shockwave: 0,
    },
  };

  const state = {
    seed,
    mode,
    rng,
    status: 'playing', // 'playing' | 'victory' | 'gameover'
    deathReason: null,
    turn: 0,
    floorNum: 1,
    maxFloors: options.maxFloors ?? MAX_VICTORY_FLOOR,
    hero,
    floor: null,
    pendingPerkChoices: [],
    combatLog: [],
    events: [],
    stats: {
      kills: 0,
      bossKills: 0,
      damageDealt: 0,
      damageTaken: 0,
      dodgedTelegraphs: 0,
      barrelsDetonated: 0,
      vaultsOpened: 0,
      floorsCleared: 0,
      score: 0,
    },
  };

  enterFloor(state, 1);
  const startStats = getHeroStats(state);
  hero.hp = startStats.maxHp;
  pushLog(
    state,
    `Entered Floor 1: ${state.floor.biome.name} [Seed: ${seed}]. Find keys, shatter bosses, reach Floor ${state.maxFloors}!`,
    'banner'
  );
  return state;
}

export function enterFloor(state, floorNum) {
  state.floorNum = floorNum;
  const floor = generateFloor({
    floorNum,
    rng: state.rng,
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    ownedRelics: state.hero.relics,
  });
  state.floor = floor;
  state.hero.x = floor.startPos.x;
  state.hero.y = floor.startPos.y;
  if (state.hero.relics.includes('crown_of_thorns')) {
    state.hero.shield = Math.max(state.hero.shield, 12);
  }
  refreshVision(state);
  pushEvent(state, { type: 'floor_enter', floorNum, biome: floor.biome.name });
}

function checkHeroDeath(state, sourceName) {
  const h = state.hero;
  if (h.hp > 0) return false;

  if (h.relics.includes('phoenix_feather') && !h.phoenixUsed) {
    h.phoenixUsed = true;
    const stats = getHeroStats(state);
    h.hp = Math.max(15, Math.round(stats.maxHp * 0.5));
    h.shield += 12;
    h.poison = 0;
    pushLog(state, 'PHOENIX PLUME IGNITES! You rise from the ashes in a searing shockwave!', 'crit');
    pushEvent(state, { type: 'explosion', x: h.x, y: h.y, radius: 2, color: '#facc15' });
    pushEvent(state, { type: 'sfx', sound: 'levelup' });
    for (const e of state.floor.enemies) {
      if (e.hp > 0 && Math.hypot(e.x - h.x, e.y - h.y) <= 2.6) {
        inflictDamageToEnemy(state, e, 20, { kind: 'fire', noLifesteal: true });
      }
    }
    return false;
  }

  h.hp = 0;
  state.status = 'gameover';
  state.deathReason = `Slain by ${sourceName} on Floor ${state.floorNum}`;
  updateScore(state);
  pushLog(state, `YOU HAVE FALLEN — ${state.deathReason}. Final Score: ${state.stats.score}`, 'danger');
  pushEvent(state, { type: 'sfx', sound: 'gameover' });
  return true;
}

function damageHero(state, rawAmount, sourceName, opts = {}) {
  const h = state.hero;
  const stats = getHeroStats(state);

  if ((opts.kind === 'lava' || opts.kind === 'explosion') && h.relics.includes('ember_heart')) {
    const heal = 3;
    h.hp = Math.min(stats.maxHp, h.hp + heal);
    pushEvent(state, { type: 'floating_text', x: h.x, y: h.y, text: `+${heal}`, color: '#4ade80' });
    return 0;
  }

  if (!opts.unavoidable && state.rng.chance(stats.evasion)) {
    pushLog(state, `Evaded ${sourceName}'s attack!`, 'good');
    pushEvent(state, { type: 'floating_text', x: h.x, y: h.y, text: 'DODGE!', color: '#38bdf8' });
    return 0;
  }

  const mitigated = opts.ignoreDef
    ? Math.max(1, Math.round(rawAmount))
    : Math.max(1, Math.round(rawAmount - stats.def * 0.65));

  let remaining = mitigated;
  if (h.shield > 0) {
    const absorbed = Math.min(h.shield, remaining);
    h.shield -= absorbed;
    remaining -= absorbed;
  }

  if (remaining > 0) {
    h.hp -= remaining;
    state.stats.damageTaken += remaining;
    pushEvent(state, {
      type: 'floating_text',
      x: h.x,
      y: h.y,
      text: `-${remaining}`,
      color: '#ef4444',
    });
    pushEvent(state, { type: 'shake', intensity: Math.min(8, 2 + remaining * 0.35) });
    pushEvent(state, { type: 'sfx', sound: 'hurt' });
  } else {
    pushEvent(state, {
      type: 'floating_text',
      x: h.x,
      y: h.y,
      text: 'BLOCKED',
      color: '#60a5fa',
    });
  }

  // Thorns reflection on melee attacker
  if (opts.attacker && h.relics.includes('crown_of_thorns') && opts.attacker.hp > 0) {
    const reflect = Math.max(2, Math.round(mitigated * 0.45));
    inflictDamageToEnemy(state, opts.attacker, reflect, { kind: 'thorns', noLifesteal: true });
  }

  checkHeroDeath(state, sourceName);
  return remaining;
}

function heroHealOnBossKill(state) {
  const stats = getHeroStats(state);
  const restore = Math.round(stats.maxHp * 0.35);
  state.hero.hp = Math.min(stats.maxHp, state.hero.hp + restore);
  state.hero.shield += 10;
}

function awardXp(state, amount) {
  const h = state.hero;
  h.xp += amount;
  while (h.xp >= h.nextXp) {
    h.xp -= h.nextXp;
    h.level += 1;
    h.nextXp = Math.round(h.nextXp * 1.38 + 15);
    h.baseMaxHp += 6;
    h.baseAtk += 1;
    const stats = getHeroStats(state);
    h.hp = Math.min(stats.maxHp, h.hp + 12);

    const unpicked = LEVEL_PERKS.filter((p) => !h.perks.includes(p.id));
    const pool = unpicked.length >= 3 ? unpicked : LEVEL_PERKS;
    state.pendingPerkChoices = state.rng.shuffle(pool).slice(0, 3);

    pushLog(state, `LEVEL UP! Reached Level ${h.level} — Choose a Perk Upgrade!`, 'crit');
    pushEvent(state, { type: 'level_up', x: h.x, y: h.y, level: h.level });
    pushEvent(state, { type: 'sfx', sound: 'levelup' });
  }
}

function applyPerk(state, perkId) {
  const h = state.hero;
  if (!h.perks.includes(perkId)) h.perks.push(perkId);
  if (perkId === 'perk_vitality') {
    h.baseMaxHp += 16;
    const stats = getHeroStats(state);
    h.hp = Math.min(stats.maxHp, h.hp + 20);
  } else if (perkId === 'perk_ferocity') {
    h.baseAtk += 3;
    h.baseCrit += 0.05;
  } else if (perkId === 'perk_bulwark') {
    h.baseDef += 2;
    h.shield += 10;
  } else if (perkId === 'perk_bloodthirst') {
    h.baseAtk += 2;
  }
}

function detonateBarrel(state, barrel) {
  if (barrel.hp <= 0) return;
  barrel.hp = 0;
  state.stats.barrelsDetonated += 1;
  const dmg = 16 + state.floorNum * 4;

  pushLog(state, `BOOM! ${barrel.name} erupts in a 3x3 alchemical fireball!`, 'crit');
  pushEvent(state, { type: 'explosion', x: barrel.x, y: barrel.y, radius: 1.6, color: '#fb923c' });
  pushEvent(state, { type: 'shake', intensity: 7 });
  pushEvent(state, { type: 'sfx', sound: 'explosion' });

  for (const e of state.floor.enemies) {
    if (e.hp > 0 && Math.abs(e.x - barrel.x) <= 1 && Math.abs(e.y - barrel.y) <= 1) {
      inflictDamageToEnemy(state, e, dmg, { kind: 'explosion', noLifesteal: true });
    }
  }

  if (Math.abs(state.hero.x - barrel.x) <= 1 && Math.abs(state.hero.y - barrel.y) <= 1) {
    damageHero(state, Math.round(dmg * 0.45), barrel.name, { kind: 'explosion', ignoreDef: true });
  }

  // Chain reaction with neighboring barrels
  for (const other of state.floor.props) {
    if (other.hp > 0 && Math.abs(other.x - barrel.x) <= 1 && Math.abs(other.y - barrel.y) <= 1) {
      detonateBarrel(state, other);
    }
  }
}

function knockbackEnemy(state, enemy, dx, dy, distance = 1) {
  if (enemy.hp <= 0 || (dx === 0 && dy === 0)) return;
  const { floor, hero } = state;

  for (let step = 0; step < distance; step++) {
    const nx = enemy.x + Math.sign(dx);
    const ny = enemy.y + Math.sign(dy);
    if (!inBounds(floor.width, floor.height, nx, ny)) break;

    const prop = getPropAt(floor, nx, ny);
    if (prop) {
      enemy.x = nx;
      enemy.y = ny;
      detonateBarrel(state, prop);
      break;
    }

    const blockerEnemy = getEnemyAt(floor, nx, ny);
    if (blockerEnemy) {
      inflictDamageToEnemy(state, enemy, 6, { kind: 'slam', noLifesteal: true });
      inflictDamageToEnemy(state, blockerEnemy, 6, { kind: 'slam', noLifesteal: true });
      break;
    }

    const tile = floor.tiles[idx(floor.width, nx, ny)];
    if (!isWalkableTile(tile, { allowLocked: false, allowLava: true, allowSpikes: true })) {
      // Wall slam!
      const wallBonus = hero.relics.includes('spiked_pauldrons') ? 16 : 6;
      if (hero.relics.includes('spiked_pauldrons')) {
        enemy.stunned = Math.max(enemy.stunned, 1);
        enemy.intent = null;
      }
      pushLog(state, `${enemy.name} slams into stone for +${wallBonus} impact damage!`, 'good');
      inflictDamageToEnemy(state, enemy, wallBonus, { kind: 'slam', noLifesteal: true });
      break;
    }

    enemy.x = nx;
    enemy.y = ny;

    if (tile === TILE.TRAP_SPIKE) {
      const trapDmg = 12 + state.floorNum * 3;
      pushLog(state, `TACTICAL IMPALE! ${enemy.name} is hurled onto Runic Spikes (-${trapDmg})!`, 'crit');
      state.stats.score += 35;
      inflictDamageToEnemy(state, enemy, trapDmg, { kind: 'trap', noLifesteal: true });
    } else if (tile === TILE.LAVA && enemy.archetypeId !== 'magma_golem') {
      const lavaDmg = 18 + state.floorNum * 4;
      pushLog(state, `MOLTEN DUNK! ${enemy.name} sears in molten magma (-${lavaDmg})!`, 'crit');
      state.stats.score += 50;
      inflictDamageToEnemy(state, enemy, lavaDmg, { kind: 'lava', noLifesteal: true });
    }
    if (enemy.hp <= 0) break;
  }
}

function inflictDamageToEnemy(state, enemy, rawAmount, opts = {}) {
  if (enemy.hp <= 0) return 0;
  const h = state.hero;
  const stats = getHeroStats(state);

  let dmg = Math.max(1, Math.round(rawAmount - (opts.ignoreDef ? 0 : enemy.def * 0.5)));

  if (h.perks.includes('perk_executioner') && enemy.hp <= enemy.maxHp * 0.5) {
    dmg = Math.round(dmg * 1.35);
  }
  if (h.relics.includes('vampire_fang') && (enemy.poison > 0 || enemy.stunned > 0 || enemy.frozen > 0)) {
    dmg = Math.round(dmg * 1.25);
  }

  let remaining = dmg;
  if (enemy.shield > 0) {
    const s = Math.min(enemy.shield, remaining);
    enemy.shield -= s;
    remaining -= s;
  }

  enemy.hp -= remaining;
  state.stats.damageDealt += dmg;

  pushEvent(state, {
    type: 'floating_text',
    x: enemy.x,
    y: enemy.y,
    text: opts.isCrit ? `${dmg}!` : `-${dmg}`,
    color: opts.isCrit ? '#facc15' : opts.color || '#f8fafc',
    isCrit: Boolean(opts.isCrit),
  });
  pushEvent(state, { type: 'hit_particles', x: enemy.x, y: enemy.y, color: enemy.color });

  if (!opts.noLifesteal && stats.weapon.tags.includes('lifesteal') && remaining > 0) {
    const heal = Math.max(1, Math.round(remaining * 0.25));
    h.hp = Math.min(stats.maxHp, h.hp + heal);
  }

  // Boss Phase Enrage trigger at <= 50% HP
  if (enemy.isBoss && enemy.hp > 0 && !enemy.enraged && enemy.hp <= enemy.maxHp * 0.5) {
    enemy.enraged = true;
    enemy.phase = 2;
    enemy.shield += 18;
    enemy.atk += 3;
    pushLog(state, `${enemy.name} ENRAGES! Gains +18 Runic Shield & unleashes furious patterns!`, 'danger');
    pushEvent(state, { type: 'shake', intensity: 6 });
  }

  if (enemy.hp <= 0) {
    enemy.hp = 0;
    enemy.intent = null;
    state.stats.kills += 1;
    state.stats.score += enemy.isBoss ? 350 : 25 + state.floorNum * 5;

    let goldDrop = state.rng.int(4, 10) + state.floorNum * 2 + (enemy.isBoss ? 45 : 0);
    if (h.relics.includes('magnetite_ring')) goldDrop = Math.round(goldDrop * 1.3);
    h.gold += goldDrop;

    let killHeal = 0;
    if (h.relics.includes('vampire_fang')) killHeal += 3;
    if (h.perks.includes('perk_bloodthirst')) killHeal += 4;
    if (killHeal > 0) {
      h.hp = Math.min(stats.maxHp, h.hp + killHeal);
    }

    pushEvent(state, { type: 'death_burst', x: enemy.x, y: enemy.y, color: enemy.color, isBoss: enemy.isBoss });
    pushEvent(state, { type: 'sfx', sound: enemy.isBoss ? 'boss_kill' : 'kill' });

    if (enemy.isBoss) {
      state.stats.bossKills += 1;
      heroHealOnBossKill(state);
      pushLog(
        state,
        `BOSS VANQUISHED! ${enemy.name} shatters! The floor's exit ward is broken (+${goldDrop}g)!`,
        'crit'
      );
      // Drop guaranteed Titanblood Elixir at boss location
      state.floor.groundItems.push({
        id: `boss_drop_${state.floorNum}_${state.turn}`,
        kind: 'consumable',
        consumableId: 'elixir_titan',
        name: CONSUMABLES.elixir_titan.name,
        sprite: CONSUMABLES.elixir_titan.sprite,
        color: CONSUMABLES.elixir_titan.color,
        x: enemy.x,
        y: enemy.y,
      });
    } else {
      pushLog(state, `Slain ${enemy.name} (+${enemy.xp} XP, +${goldDrop}g).`, 'good');
      // 20% chance for defeated monsters to drop a Crimson Potion if tile has no item
      if (
        state.rng.chance(0.20) &&
        !state.floor.groundItems.some((it) => it.x === enemy.x && it.y === enemy.y)
      ) {
        state.floor.groundItems.push({
          id: `drop_pot_${state.floorNum}_${state.turn}_${enemy.id}`,
          kind: 'consumable',
          consumableId: 'crimson_potion',
          name: CONSUMABLES.crimson_potion.name,
          sprite: CONSUMABLES.crimson_potion.sprite,
          color: CONSUMABLES.crimson_potion.color,
          x: enemy.x,
          y: enemy.y,
        });
      }
    }

    // Ember Heart fiery death burst
    if (h.relics.includes('ember_heart')) {
      for (const other of state.floor.enemies) {
        if (other.hp > 0 && other !== enemy && Math.hypot(other.x - enemy.x, other.y - enemy.y) <= 1.6) {
          inflictDamageToEnemy(state, other, 5, { kind: 'fire', noLifesteal: true });
        }
      }
    }

    awardXp(state, enemy.xp);
  }

  return dmg;
}

function performHeroMeleeAttack(state, target, opts = {}) {
  const h = state.hero;
  const stats = getHeroStats(state);
  const dx = Math.sign(target.x - h.x);
  const dy = Math.sign(target.y - h.y);
  if (dx !== 0 || dy !== 0) h.facing = { dx, dy };

  let critChance = stats.crit + (opts.bonusCrit || 0);
  let critMult = stats.critMult;
  if (target.intent && h.relics.includes('assassin_monocle')) {
    critChance += 0.30;
    critMult += 0.35;
  }

  const isCrit = opts.forceCrit || state.rng.chance(Math.min(0.95, critChance));
  const mult = (opts.dmgMult || 1.0) * (isCrit ? critMult : 1.0);
  const raw = stats.atk * mult;

  pushEvent(state, { type: 'lunge', fromX: h.x, fromY: h.y, toX: target.x, toY: target.y });
  pushEvent(state, { type: 'sfx', sound: isCrit ? 'crit' : 'slash' });
  if (isCrit) pushEvent(state, { type: 'shake', intensity: 4.5 });

  const dealt = inflictDamageToEnemy(state, target, raw, { isCrit });
  if (target.hp > 0) {
    if (stats.weapon.tags.includes('venom') || opts.applyVenom) {
      target.poison = Math.max(target.poison, 3);
    }
    if (stats.weapon.tags.includes('frost')) {
      target.frozen = Math.max(target.frozen, 1);
      if (target.intent && !target.isBoss) {
        target.intent = null;
        pushLog(state, `Frostbrand chills ${target.name}, disrupting its telegraph!`, 'good');
      }
    }
    if (stats.weapon.tags.includes('knockback')) {
      knockbackEnemy(state, target, dx, dy, 1);
    }
  } else {
    // Keep log crisp on non-lethal hits too
  }
  if (target.hp > 0) {
    pushLog(
      state,
      `${isCrit ? 'CRITICAL! ' : ''}You strike ${target.name} for ${dealt} DMG (${target.hp}/${target.maxHp} HP).`,
      isCrit ? 'crit' : 'info'
    );
  }

  // Weapon Tag: Cleave adjacent enemies
  if (stats.weapon.tags.includes('cleave') && !opts.noSplash) {
    for (const other of state.floor.enemies) {
      if (
        other !== target &&
        other.hp > 0 &&
        Math.hypot(other.x - h.x, other.y - h.y) <= 1.5 &&
        Math.hypot(other.x - target.x, other.y - target.y) <= 1.5
      ) {
        inflictDamageToEnemy(state, other, stats.atk * 0.55, { color: '#38bdf8' });
      }
    }
  }

  // Weapon Tag: Chain Lightning arc
  if (stats.weapon.tags.includes('chain') && !opts.noSplash) {
    const arcTarget = state.floor.enemies.find(
      (o) => o !== target && o.hp > 0 && Math.hypot(o.x - target.x, o.y - target.y) <= 3.2
    );
    if (arcTarget) {
      pushEvent(state, {
        type: 'beam',
        fromX: target.x,
        fromY: target.y,
        toX: arcTarget.x,
        toY: arcTarget.y,
        color: '#38bdf8',
      });
      inflictDamageToEnemy(state, arcTarget, stats.atk * 0.55, { color: '#38bdf8', noLifesteal: true });
    }
  }
}

function collectTileLootAndFeatures(state) {
  const { floor, hero } = state;
  const stats = getHeroStats(state);
  const cell = idx(floor.width, hero.x, hero.y);
  const tile = floor.tiles[cell];

  if (tile === TILE.WATER && hero.poison > 0) {
    hero.poison = 0;
    pushLog(state, 'Glowing spring water purges all Venom from your veins!', 'good');
  } else if (tile === TILE.TRAP_SPIKE) {
    const dmg = 5 + state.floorNum;
    pushLog(state, 'Runic Spikes spring beneath your boots!', 'danger');
    damageHero(state, dmg, 'Runic Spike Trap');
  } else if (tile === TILE.LAVA) {
    const dmg = 10 + state.floorNum * 2;
    pushLog(state, 'You step through searing magma!', 'danger');
    damageHero(state, dmg, 'Molten Chasm', { kind: 'lava', ignoreDef: true });
  } else if (tile === TILE.SHRINE) {
    floor.tiles[cell] = TILE.FLOOR;
    hero.baseAtk += 2;
    hero.shield += 12;
    const updated = getHeroStats(state);
    hero.hp = Math.min(updated.maxHp, hero.hp + 18);
    state.stats.score += 60;
    pushLog(state, 'Ancient Shrine Blessing: +18 HP, +12 Shield & +2 Permanent ATK!', 'crit');
    pushEvent(state, { type: 'level_up', x: hero.x, y: hero.y });
    pushEvent(state, { type: 'sfx', sound: 'shrine' });
  }

  // Ground items
  for (let i = floor.groundItems.length - 1; i >= 0; i--) {
    const item = floor.groundItems[i];
    if (item.x !== hero.x || item.y !== hero.y) continue;

    if (item.kind === 'gold') {
      const bonus = hero.relics.includes('magnetite_ring') ? Math.round(item.amount * 1.3) : item.amount;
      hero.gold += bonus;
      state.stats.score += Math.round(bonus * 0.5);
      floor.groundItems.splice(i, 1);
      pushLog(state, `Picked up ${bonus} Gold.`, 'good');
      pushEvent(state, { type: 'sfx', sound: 'coin' });
    } else if (item.kind === 'key') {
      hero.keys += 1;
      state.stats.score += 40;
      floor.groundItems.splice(i, 1);
      pushLog(state, 'Acquired Golden Vault Key! Unlock the Vault Gate on this floor.', 'crit');
      pushEvent(state, { type: 'sfx', sound: 'key' });
    } else if (item.kind === 'relic') {
      if (!hero.relics.includes(item.relicId)) {
        hero.relics.push(item.relicId);
      }
      state.stats.score += 100;
      floor.groundItems.splice(i, 1);
      const rDef = RELICS[item.relicId];
      pushLog(state, `RELIC ACQUIRED: ${rDef.name} — ${rDef.desc}`, 'crit');
      pushEvent(state, { type: 'sfx', sound: 'shrine' });
    } else if (item.kind === 'consumable') {
      if (hero.consumables.length < 4) {
        hero.consumables.push(item.consumableId);
        floor.groundItems.splice(i, 1);
        pushLog(state, `Stored ${item.name} in Belt Slot [${hero.consumables.length}].`, 'good');
        pushEvent(state, { type: 'sfx', sound: 'pickup' });
      } else {
        pushLog(state, `Belt full (4/4)! Use a potion/scroll [1-4] to pick up ${item.name}.`, 'info');
      }
    } else if (item.kind === 'weapon') {
      const curW = WEAPONS[hero.weaponId];
      const nextW = WEAPONS[item.weaponId];
      if (nextW.tier > curW.tier || nextW.atkBonus > curW.atkBonus) {
        hero.weaponId = nextW.id;
        floor.groundItems.splice(i, 1);
        state.stats.score += 45;
        pushLog(state, `Equipped ${nextW.name} (${nextW.desc})!`, 'crit');
        pushEvent(state, { type: 'sfx', sound: 'pickup' });
      } else {
        // Salvage duplicate/weaker weapon into gold + whetstone sharpening
        hero.gold += 18;
        floor.groundItems.splice(i, 1);
        pushLog(state, `Salvaged ${nextW.name} for +18 Gold.`, 'info');
      }
    } else if (item.kind === 'armor') {
      const curA = ARMORS[hero.armorId];
      const nextA = ARMORS[item.armorId];
      if (nextA.tier > curA.tier || nextA.defBonus > curA.defBonus) {
        hero.armorId = nextA.id;
        const newStats = getHeroStats(state);
        hero.hp = Math.min(newStats.maxHp, hero.hp + (nextA.hpBonus - curA.hpBonus));
        floor.groundItems.splice(i, 1);
        state.stats.score += 45;
        pushLog(state, `Equipped ${nextA.name} (${nextA.desc})!`, 'crit');
        pushEvent(state, { type: 'sfx', sound: 'pickup' });
      } else {
        hero.gold += 18;
        floor.groundItems.splice(i, 1);
        pushLog(state, `Salvaged ${nextA.name} for +18 Gold.`, 'info');
      }
    }
  }
}

function buildLineTiles(floor, x0, y0, x1, y1, maxLen = 6) {
  const tiles = [];
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy));
  if (steps === 0) return tiles;
  const ux = dx / steps;
  const uy = dy / steps;
  for (let i = 1; i <= maxLen; i++) {
    const tx = Math.round(x0 + ux * i);
    const ty = Math.round(y0 + uy * i);
    if (!inBounds(floor.width, floor.height, tx, ty)) break;
    const t = floor.tiles[idx(floor.width, tx, ty)];
    if (!isWalkableTile(t, { allowLocked: false, allowLava: true, allowSpikes: true })) break;
    tiles.push({ x: tx, y: ty });
  }
  return tiles;
}

function buildDiagonalX(floor, cx, cy) {
  const coords = [
    [cx, cy],
    [cx - 1, cy - 1],
    [cx + 1, cy - 1],
    [cx - 1, cy + 1],
    [cx + 1, cy + 1],
  ];
  const out = [];
  for (const [x, y] of coords) {
    if (!inBounds(floor.width, floor.height, x, y)) continue;
    const t = floor.tiles[idx(floor.width, x, y)];
    if (isWalkableTile(t, { allowLocked: false, allowLava: true, allowSpikes: true })) {
      out.push({ x, y });
    }
  }
  return out;
}

function buildSquareAoE(floor, cx, cy, radius = 1, excludeCenter = false) {
  const out = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (excludeCenter && dx === 0 && dy === 0) continue;
      const x = cx + dx;
      const y = cy + dy;
      if (!inBounds(floor.width, floor.height, x, y)) continue;
      const t = floor.tiles[idx(floor.width, x, y)];
      if (isWalkableTile(t, { allowLocked: false, allowLava: true, allowSpikes: true })) {
        out.push({ x, y });
      }
    }
  }
  return out;
}

function executeEnemyTelegraph(state, enemy) {
  const intent = enemy.intent;
  enemy.intent = null;
  if (!intent || !intent.tiles || intent.tiles.length === 0) return;

  const { hero, floor } = state;
  pushEvent(state, { type: 'telegraph_fire', tiles: intent.tiles, color: enemy.color });
  pushEvent(state, { type: 'sfx', sound: 'explosion' });

  let hitHero = false;
  for (const t of intent.tiles) {
    if (t.x === hero.x && t.y === hero.y) {
      hitHero = true;
    }
    const prop = getPropAt(floor, t.x, t.y);
    if (prop) detonateBarrel(state, prop);

    // Friendly fire on non-boss monsters caught in slams!
    if (intent.friendlyFire) {
      const victim = getEnemyAt(floor, t.x, t.y);
      if (victim && victim !== enemy) {
        inflictDamageToEnemy(state, victim, Math.round(intent.dmg * 0.6), {
          kind: 'slam',
          noLifesteal: true,
        });
      }
    }
  }

  if (hitHero) {
    pushLog(state, `${enemy.name} unleashes ${intent.label}!`, 'danger');
    damageHero(state, intent.dmg, `${enemy.name}'s ${intent.label}`);
    if (intent.applyPoison && state.status === 'playing') {
      hero.poison = Math.max(hero.poison, 2);
    }
  } else {
    state.stats.dodgedTelegraphs += 1;
    state.stats.score += 10;
    pushLog(state, `Sidestepped ${enemy.name}'s ${intent.label}!`, 'good');
  }
}

function stepEnemies(state) {
  const { floor, hero } = state;
  if (state.status !== 'playing') return;

  const dijkstra = computeDijkstraMap(floor, [{ x: hero.x, y: hero.y }], {
    allowLocked: false,
    allowLava: false,
    allowSpikes: true,
  });

  for (const enemy of floor.enemies) {
    if (enemy.hp <= 0 || state.status !== 'playing') continue;

    // Poison DoT on enemy
    if (enemy.poison > 0) {
      enemy.poison -= 1;
      inflictDamageToEnemy(state, enemy, 3 + Math.floor(state.floorNum / 2), {
        color: '#4ade80',
        noLifesteal: true,
        ignoreDef: true,
      });
      if (enemy.hp <= 0) continue;
    }

    if (enemy.stunned > 0) {
      enemy.stunned -= 1;
      enemy.intent = null;
      pushEvent(state, { type: 'floating_text', x: enemy.x, y: enemy.y, text: 'STUNNED', color: '#facc15' });
      continue;
    }

    if (enemy.frozen > 0) {
      enemy.frozen -= 1;
      pushEvent(state, { type: 'floating_text', x: enemy.x, y: enemy.y, text: 'FROZEN', color: '#67e8f9' });
      continue;
    }

    if (enemy.cooldown > 0) enemy.cooldown -= 1;

    // 1. Resolve active telegraph if primed
    if (enemy.intent) {
      executeEnemyTelegraph(state, enemy);
      enemy.cooldown = 2;
      continue;
    }

    const dist = Math.hypot(enemy.x - hero.x, enemy.y - hero.y);
    const manhattan = Math.abs(enemy.x - hero.x) + Math.abs(enemy.y - hero.y);
    const seesHero = dist <= 9.5 && hasLineOfSight(floor, enemy.x, enemy.y, hero.x, hero.y);

    // Dormant if unseen & far away
    if (!seesHero && dist > 8) continue;

    // 2. Boss AI Patterns (Every telegraph is 100% counterable via 1-tile step or Dash!)
    if (enemy.ai === 'boss_warden') {
      if (dist <= 2.4 && enemy.cooldown === 0) {
        enemy.intent = {
          type: 'slam',
          label: 'Forge Anvil Slam',
          dmg: Math.round(enemy.atk * 1.45),
          tiles: buildSquareAoE(floor, enemy.x, enemy.y, 1, true),
          friendlyFire: true,
        };
        pushLog(state, `${enemy.name} raises its molten maul — Step back from its 3x3 slam!`, 'danger');
        continue;
      } else if (seesHero && dist <= 5.5 && enemy.cooldown === 0) {
        enemy.intent = {
          type: 'line',
          label: 'Magma Wave',
          dmg: Math.round(enemy.atk * 1.3),
          tiles: buildLineTiles(floor, enemy.x, enemy.y, hero.x, hero.y, 6),
          friendlyFire: true,
        };
        continue;
      }
    } else if (enemy.ai === 'boss_lich') {
      if (seesHero && enemy.cooldown === 0) {
        if (state.turn % 3 === 0) {
          // Sweeping Rift Beam along either row or column (step 1 tile perpendicular to dodge!)
          const horiz = Math.abs(enemy.x - hero.x) >= Math.abs(enemy.y - hero.y);
          const beamTiles = [];
          for (let s = -4; s <= 4; s++) {
            const tx = horiz ? hero.x + s : hero.x;
            const ty = horiz ? hero.y : hero.y + s;
            if (inBounds(floor.width, floor.height, tx, ty)) {
              const t = floor.tiles[idx(floor.width, tx, ty)];
              if (isWalkableTile(t, { allowLocked: false, allowLava: true })) {
                beamTiles.push({ x: tx, y: ty });
              }
            }
          }
          enemy.intent = {
            type: 'crossbeam',
            label: 'Abyssal Rift Beam',
            dmg: Math.round(enemy.atk * 1.4),
            tiles: beamTiles,
          };
          pushLog(state, `${enemy.name} channels an Abyssal Rift Beam — Sidestep off the line!`, 'danger');
          continue;
        } else {
          enemy.intent = {
            type: 'nova',
            label: 'Sovereign Soul Star',
            dmg: Math.round(enemy.atk * 1.35),
            tiles: buildDiagonalX(floor, hero.x, hero.y),
            applyPoison: true,
          };
          continue;
        }
      }
    } else if (enemy.ai === 'sniper' && seesHero && dist >= 2 && dist <= 5.5 && enemy.cooldown === 0) {
      enemy.intent = {
        type: 'snipe',
        label: 'Piercing Bone Arrow',
        dmg: Math.round(enemy.atk * 1.35),
        tiles: buildLineTiles(floor, enemy.x, enemy.y, hero.x, hero.y, 6),
      };
      continue;
    } else if (enemy.ai === 'hexer' && seesHero && dist <= 4.5 && enemy.cooldown === 0) {
      enemy.intent = {
        type: 'hex',
        label: 'Virulent Miasma',
        dmg: Math.round(enemy.atk * 1.25),
        tiles: buildDiagonalX(floor, hero.x, hero.y),
        applyPoison: true,
      };
      continue;
    } else if (enemy.ai === 'slam_brute' && dist <= 2.0 && enemy.cooldown === 0) {
      enemy.intent = {
        type: 'slam',
        label: 'Seismic Crush',
        dmg: Math.round(enemy.atk * 1.5),
        tiles: buildSquareAoE(floor, enemy.x, enemy.y, 1, true),
        friendlyFire: true,
      };
      continue;
    } else if (enemy.ai === 'stalker' && seesHero && dist > 2.2 && dist <= 5.5 && enemy.cooldown === 0) {
      // Blink adjacent to hero (does not attack immediately, giving fair counterplay!)
      for (const d of DIRS_4) {
        const bx = hero.x + d.dx;
        const by = hero.y + d.dy;
        if (!inBounds(floor.width, floor.height, bx, by)) continue;
        const t = floor.tiles[idx(floor.width, bx, by)];
        if (isWalkableTile(t) && !getEnemyAt(floor, bx, by) && !getPropAt(floor, bx, by)) {
          enemy.x = bx;
          enemy.y = by;
          enemy.cooldown = 2;
          pushLog(state, `${enemy.name} phases out of the void right beside you!`, 'danger');
          break;
        }
      }
      continue;
    }

    // 3. Adjacent melee strike
    if (manhattan === 1) {
      pushEvent(state, { type: 'lunge', fromX: enemy.x, fromY: enemy.y, toX: hero.x, toY: hero.y });
      damageHero(state, enemy.atk, enemy.name, { attacker: enemy });
      continue;
    }

    // 4. Kite back if sniper too close, else advance along Dijkstra gradient
    let bestPos = null;
    let bestScore = Infinity;
    for (const d of DIRS_4) {
      const nx = enemy.x + d.dx;
      const ny = enemy.y + d.dy;
      if (!inBounds(floor.width, floor.height, nx, ny)) continue;
      if (nx === hero.x && ny === hero.y) continue;
      if (getEnemyAt(floor, nx, ny) || getPropAt(floor, nx, ny)) continue;
      const tile = floor.tiles[idx(floor.width, nx, ny)];
      if (!isWalkableTile(tile, { allowLocked: false, allowLava: enemy.archetypeId === 'magma_golem' })) {
        continue;
      }
      const dVal = dijkstra[idx(floor.width, nx, ny)];
      const score = enemy.ai === 'sniper' && dist < 3 ? -dVal : dVal;
      if (score < bestScore) {
        bestScore = score;
        bestPos = { x: nx, y: ny };
      }
    }
    if (bestPos) {
      enemy.x = bestPos.x;
      enemy.y = bestPos.y;
    }
  }
}

function endHeroTurn(state) {
  const h = state.hero;
  state.turn += 1;

  for (const k of Object.keys(h.cooldowns)) {
    if (h.cooldowns[k] > 0) h.cooldowns[k] -= 1;
  }

  if (h.poison > 0) {
    h.poison -= 1;
    damageHero(state, 2 + Math.floor(state.floorNum / 2), 'Venom', {
      ignoreDef: true,
      unavoidable: true,
    });
  }

  if (state.status === 'playing') {
    stepEnemies(state);
  }
  refreshVision(state);
  updateScore(state);
}

export function updateScore(state) {
  const s = state.stats;
  const victoryBonus = state.status === 'victory' ? 1000 : 0;
  s.score =
    s.kills * 30 +
    s.bossKills * 350 +
    s.floorsCleared * 180 +
    s.vaultsOpened * 90 +
    s.dodgedTelegraphs * 15 +
    s.barrelsDetonated * 25 +
    state.hero.gold * 2 +
    state.hero.level * 50 +
    victoryBonus;
  return s.score;
}

export function getDangerTileSet(floor) {
  const map = new Map();
  for (const e of floor.enemies) {
    if (e.hp <= 0 || !e.intent || !e.intent.tiles) continue;
    for (const t of e.intent.tiles) {
      const k = `${t.x},${t.y}`;
      map.set(k, (map.get(k) || 0) + e.intent.dmg);
    }
  }
  return map;
}

export function applyAction(state, action) {
  state.events = [];
  if (!action || state.status !== 'playing') return state;

  // Handle pending level-up perk choice first (free action, 0 turns)
  if (state.pendingPerkChoices.length > 0) {
    if (action.type === 'choose_perk') {
      const pick = state.pendingPerkChoices[action.index] || state.pendingPerkChoices[0];
      state.pendingPerkChoices = [];
      applyPerk(state, pick.id);
      pushLog(state, `Selected Perk: ${pick.name} (${pick.desc})`, 'crit');
      refreshVision(state);
      return state;
    }
    // Auto-apply index 0 if another action arrives while perk modal is open
    const autoPick = state.pendingPerkChoices[0];
    state.pendingPerkChoices = [];
    applyPerk(state, autoPick.id);
  }

  const { hero, floor } = state;
  const stats = getHeroStats(state);
  const cdReduction = hero.relics.includes('chronos_hourglass') ? 1 : 0;

  if (action.type === 'move') {
    const dx = Math.sign(action.dx || 0);
    const dy = Math.sign(action.dy || 0);
    if (dx === 0 && dy === 0) return applyAction(state, { type: 'wait' });
    hero.facing = { dx, dy };

    const nx = hero.x + dx;
    const ny = hero.y + dy;
    if (!inBounds(floor.width, floor.height, nx, ny)) return state;

    const enemy = getEnemyAt(floor, nx, ny);
    if (enemy) {
      performHeroMeleeAttack(state, enemy);
      endHeroTurn(state);
      return state;
    }

    const prop = getPropAt(floor, nx, ny);
    if (prop) {
      // Kick barrel 1 tile away before detonating if clear!
      const kx = prop.x + dx;
      const ky = prop.y + dy;
      if (
        inBounds(floor.width, floor.height, kx, ky) &&
        isWalkableTile(floor.tiles[idx(floor.width, kx, ky)], { allowLava: true }) &&
        !getPropAt(floor, kx, ky)
      ) {
        prop.x = kx;
        prop.y = ky;
      }
      detonateBarrel(state, prop);
      endHeroTurn(state);
      return state;
    }

    const tile = floor.tiles[idx(floor.width, nx, ny)];
    if (tile === TILE.LOCKED_DOOR) {
      if (hero.keys > 0) {
        hero.keys -= 1;
        floor.tiles[idx(floor.width, nx, ny)] = TILE.DOOR;
        state.stats.vaultsOpened += 1;
        pushLog(state, 'Unlocked the Runic Vault Gate! Claim the Relic within!', 'crit');
        pushEvent(state, { type: 'sfx', sound: 'unlock' });
        refreshVision(state);
        endHeroTurn(state);
      } else {
        pushLog(state, 'Locked Vault Gate! Collect the Golden Vault Key on this floor first.', 'info');
      }
      return state;
    }

    if (!isWalkableTile(tile, { allowLocked: false, allowLava: true, allowSpikes: true })) {
      return state;
    }

    hero.x = nx;
    hero.y = ny;
    pushEvent(state, { type: 'sfx', sound: 'step' });
    collectTileLootAndFeatures(state);
    if (state.status === 'playing') {
      endHeroTurn(state);
    }
    return state;
  }

  if (action.type === 'dash') {
    if (hero.cooldowns.dash > 0) {
      pushLog(state, `Tactical Dash on cooldown (${hero.cooldowns.dash}t).`, 'info');
      return state;
    }
    const dx = Math.sign(action.dx ?? hero.facing.dx);
    const dy = Math.sign(action.dy ?? hero.facing.dy);
    if (dx === 0 && dy === 0) return state;
    hero.facing = { dx, dy };

    let dest = null;
    for (const dist of [2, 1]) {
      const tx = hero.x + dx * dist;
      const ty = hero.y + dy * dist;
      if (!inBounds(floor.width, floor.height, tx, ty)) continue;
      // Cannot dash through solid walls or locked doors on tile 1
      if (dist === 2) {
        const midTile = floor.tiles[idx(floor.width, hero.x + dx, hero.y + dy)];
        if (
          midTile === TILE.WALL ||
          midTile === TILE.VOID ||
          midTile === TILE.LOCKED_DOOR ||
          midTile === TILE.PILLAR
        ) {
          continue;
        }
      }
      const endTile = floor.tiles[idx(floor.width, tx, ty)];
      if (
        isWalkableTile(endTile, { allowLocked: false, allowLava: false }) &&
        !getEnemyAt(floor, tx, ty) &&
        !getPropAt(floor, tx, ty)
      ) {
        dest = { x: tx, y: ty };
        break;
      }
    }

    if (!dest) {
      pushLog(state, 'No clear landing space to Dash in that direction!', 'info');
      return state;
    }

    const fromX = hero.x;
    const fromY = hero.y;
    hero.x = dest.x;
    hero.y = dest.y;
    hero.cooldowns.dash = Math.max(2, 3 - cdReduction);
    if (hero.perks.includes('perk_swift_dash')) hero.shield += 6;

    pushEvent(state, { type: 'dash_trail', fromX, fromY, toX: dest.x, toY: dest.y, color: hero.color });
    pushEvent(state, { type: 'sfx', sound: 'dash' });
    pushLog(state, 'Tactical Dash!', 'good');

    if (hero.relics.includes('static_coil')) {
      const zapDmg = 9 + state.floorNum * 2;
      for (const e of floor.enemies) {
        if (e.hp > 0 && Math.hypot(e.x - hero.x, e.y - hero.y) <= 2.3) {
          pushEvent(state, { type: 'beam', fromX: hero.x, fromY: hero.y, toX: e.x, toY: e.y, color: '#38bdf8' });
          inflictDamageToEnemy(state, e, zapDmg, { color: '#38bdf8', noLifesteal: true });
        }
      }
    }

    collectTileLootAndFeatures(state);
    if (state.status === 'playing') endHeroTurn(state);
    return state;
  }

  if (action.type === 'skill') {
    const slot = action.slot || 'class';
    if (slot === 'shockwave') {
      if (hero.cooldowns.shockwave > 0) {
        pushLog(state, `Shockwave on cooldown (${hero.cooldowns.shockwave}t).`, 'info');
        return state;
      }
      hero.cooldowns.shockwave = Math.max(2, 5 - cdReduction);
      const pushDist = hero.perks.includes('perk_pyroclasm') ? 2 : 1;
      const bonus = hero.perks.includes('perk_pyroclasm') ? 8 : 0;
      const dmg = Math.round(stats.atk * 0.9 + bonus);

      pushEvent(state, { type: 'explosion', x: hero.x, y: hero.y, radius: 1.5, color: '#38bdf8' });
      pushEvent(state, { type: 'shake', intensity: 5 });
      pushEvent(state, { type: 'sfx', sound: 'skill' });
      pushLog(state, 'Unleashed Runic Shockwave!', 'crit');

      for (const d of DIRS_8) {
        const tx = hero.x + d.dx;
        const ty = hero.y + d.dy;
        const e = getEnemyAt(floor, tx, ty);
        if (e) {
          inflictDamageToEnemy(state, e, dmg, { color: '#38bdf8' });
          if (e.hp > 0) knockbackEnemy(state, e, d.dx, d.dy, pushDist);
        }
        const prop = getPropAt(floor, tx, ty);
        if (prop) detonateBarrel(state, prop);
      }
      endHeroTurn(state);
      return state;
    }

    // Class Signature Skill [R]
    if (hero.cooldowns.classSkill > 0) {
      pushLog(state, `${stats.cls.skillName} on cooldown (${hero.cooldowns.classSkill}t).`, 'info');
      return state;
    }

    if (hero.classId === 'vanguard') {
      hero.cooldowns.classSkill = Math.max(2, stats.cls.skillCooldown - cdReduction);
      hero.shield += 8;
      // Auto-face nearest adjacent enemy if none directly ahead
      let fx = hero.facing.dx;
      let fy = hero.facing.dy;
      if (!getEnemyAt(floor, hero.x + fx, hero.y + fy)) {
        const adj = floor.enemies.find((e) => e.hp > 0 && Math.hypot(e.x - hero.x, e.y - hero.y) <= 1.5);
        if (adj) {
          fx = Math.sign(adj.x - hero.x);
          fy = Math.sign(adj.y - hero.y);
          hero.facing = { dx: fx, dy: fy };
        }
      }
      pushLog(state, 'SHIELD SLAM! Crushing impact & +8 Shield!', 'crit');
      pushEvent(state, { type: 'shake', intensity: 5.5 });
      pushEvent(state, { type: 'sfx', sound: 'skill' });

      for (const e of floor.enemies) {
        if (e.hp > 0 && Math.hypot(e.x - hero.x, e.y - hero.y) <= 1.6) {
          const sx = Math.sign(e.x - hero.x);
          const sy = Math.sign(e.y - hero.y);
          inflictDamageToEnemy(state, e, stats.atk * 1.45, { isCrit: true });
          if (e.hp > 0) {
            e.stunned = Math.max(e.stunned, 1);
            e.intent = null;
            knockbackEnemy(state, e, sx || fx, sy || fy, 2);
          }
        }
      }
      endHeroTurn(state);
      return state;
    }

    if (hero.classId === 'shadowblade') {
      const candidates = floor.enemies
        .filter(
          (e) =>
            e.hp > 0 &&
            floor.visible[idx(floor.width, e.x, e.y)] &&
            Math.hypot(e.x - hero.x, e.y - hero.y) <= 5.5
        )
        .sort((a, b) => Math.hypot(a.x - hero.x, a.y - hero.y) - Math.hypot(b.x - hero.x, b.y - hero.y));
      if (candidates.length === 0) {
        pushLog(state, 'No visible enemy within 5 tiles for Phantom Flurry!', 'info');
        return state;
      }

      let chosenTarget = null;
      let land = null;
      for (const cand of candidates) {
        if (Math.abs(cand.x - hero.x) + Math.abs(cand.y - hero.y) === 1) {
          chosenTarget = cand;
          land = { x: hero.x, y: hero.y };
          break;
        }
        for (const d of DIRS_4) {
          const lx = cand.x + d.dx;
          const ly = cand.y + d.dy;
          if (!inBounds(floor.width, floor.height, lx, ly)) continue;
          if (
            isWalkableTile(floor.tiles[idx(floor.width, lx, ly)], { allowLava: false }) &&
            !getEnemyAt(floor, lx, ly) &&
            !getPropAt(floor, lx, ly)
          ) {
            chosenTarget = cand;
            land = { x: lx, y: ly };
            break;
          }
        }
        if (land) break;
      }

      if (!land || !chosenTarget) {
        pushLog(state, 'Target has no open flank to shadow-step into!', 'info');
        return state;
      }
      hero.cooldowns.classSkill = Math.max(2, stats.cls.skillCooldown - cdReduction);
      pushEvent(state, {
        type: 'dash_trail',
        fromX: hero.x,
        fromY: hero.y,
        toX: land.x,
        toY: land.y,
        color: '#4ade80',
      });
      hero.x = land.x;
      hero.y = land.y;
      performHeroMeleeAttack(state, chosenTarget, { forceCrit: true, dmgMult: 1.25, applyVenom: true });
      collectTileLootAndFeatures(state);
      if (state.status === 'playing') endHeroTurn(state);
      return state;
    }

    if (hero.classId === 'pyromancer') {
      const targets = floor.enemies
        .filter((e) => e.hp > 0 && floor.visible[idx(floor.width, e.x, e.y)] && Math.hypot(e.x - hero.x, e.y - hero.y) <= 6.5)
        .slice(0, 4);
      if (targets.length === 0) {
        pushLog(state, 'No visible foes within 6 tiles for Astral Tempest!', 'info');
        return state;
      }
      hero.cooldowns.classSkill = Math.max(2, stats.cls.skillCooldown - cdReduction);
      hero.shield += 8;
      pushLog(state, `ASTRAL TEMPEST! Chain lightning sears ${targets.length} foes (+8 Shield)!`, 'crit');
      pushEvent(state, { type: 'sfx', sound: 'skill' });
      let prev = { x: hero.x, y: hero.y };
      for (const t of targets) {
        pushEvent(state, { type: 'beam', fromX: prev.x, fromY: prev.y, toX: t.x, toY: t.y, color: '#c084fc' });
        inflictDamageToEnemy(state, t, stats.atk * 1.3, { color: '#c084fc' });
        prev = { x: t.x, y: t.y };
      }
      endHeroTurn(state);
      return state;
    }
  }

  if (action.type === 'use_item') {
    const slot = action.index ?? 0;
    const itemId = hero.consumables[slot];
    if (!itemId) return state;
    hero.consumables.splice(slot, 1);

    const hasFlask = hero.relics.includes('alchemist_flask');
    if (itemId === 'crimson_potion') {
      let heal = Math.round(stats.maxHp * 0.45 + 14);
      if (hasFlask) {
        heal = Math.round(heal * 1.5);
        hero.shield += 8;
      }
      hero.hp = Math.min(stats.maxHp, hero.hp + heal);
      hero.poison = 0;
      pushLog(state, `Drank Crimson Potion (+${heal} HP, Poison cured)!`, 'good');
      pushEvent(state, { type: 'floating_text', x: hero.x, y: hero.y, text: `+${heal} HP`, color: '#4ade80' });
      pushEvent(state, { type: 'sfx', sound: 'potion' });
    } else if (itemId === 'aether_draught') {
      hero.cooldowns.dash = 0;
      hero.cooldowns.classSkill = 0;
      hero.cooldowns.shockwave = 0;
      hero.shield += hasFlask ? 22 : 14;
      pushLog(state, 'Quaffed Aether Tonic! All cooldowns reset & Shield fortified!', 'crit');
      pushEvent(state, { type: 'sfx', sound: 'potion' });
    } else if (itemId === 'elixir_titan') {
      hero.baseMaxHp += 10;
      hero.baseAtk += 2;
      const updated = getHeroStats(state);
      hero.hp = Math.min(updated.maxHp, hero.hp + 20);
      pushLog(state, 'TITANBLOOD ELIXIR! +10 Permanent Max HP, +2 ATK & +20 HP!', 'crit');
      pushEvent(state, { type: 'level_up', x: hero.x, y: hero.y });
      pushEvent(state, { type: 'sfx', sound: 'levelup' });
    } else if (itemId === 'scroll_supernova') {
      const dmg = 18 + state.floorNum * 4;
      pushEvent(state, { type: 'explosion', x: hero.x, y: hero.y, radius: 3, color: '#fb923c' });
      pushEvent(state, { type: 'shake', intensity: 7 });
      pushEvent(state, { type: 'sfx', sound: 'explosion' });
      pushLog(state, 'SCROLL OF SUPERNOVA! Searing flames engulf nearby enemies!', 'crit');
      for (const e of floor.enemies) {
        if (e.hp > 0 && Math.hypot(e.x - hero.x, e.y - hero.y) <= 3.4) {
          const sx = Math.sign(e.x - hero.x);
          const sy = Math.sign(e.y - hero.y);
          inflictDamageToEnemy(state, e, dmg, { kind: 'fire', noLifesteal: true });
          if (e.hp > 0) knockbackEnemy(state, e, sx, sy, 1);
        }
      }
    } else if (itemId === 'scroll_frostbind') {
      pushEvent(state, { type: 'sfx', sound: 'skill' });
      let count = 0;
      for (const e of floor.enemies) {
        if (e.hp > 0 && floor.visible[idx(floor.width, e.x, e.y)]) {
          e.frozen = Math.max(e.frozen, 2);
          e.intent = null;
          count++;
        }
      }
      pushLog(state, `SCROLL OF FROSTBIND! Froze ${count} visible foes & shattered their telegraphs!`, 'crit');
    } else if (itemId === 'scroll_blink') {
      const danger = getDangerTileSet(floor);
      let best = null;
      let bestDist = -1;
      for (let y = 1; y < floor.height - 1; y++) {
        for (let x = 1; x < floor.width - 1; x++) {
          const ci = idx(floor.width, x, y);
          if (!floor.visible[ci]) continue;
          if (!isWalkableTile(floor.tiles[ci], { allowLava: false, allowSpikes: false })) continue;
          if (getEnemyAt(floor, x, y) || getPropAt(floor, x, y)) continue;
          if (danger.has(`${x},${y}`)) continue;
          let minEnemy = 99;
          for (const e of floor.enemies) {
            if (e.hp > 0) minEnemy = Math.min(minEnemy, Math.hypot(e.x - x, e.y - y));
          }
          if (minEnemy > bestDist) {
            bestDist = minEnemy;
            best = { x, y };
          }
        }
      }
      if (best) {
        pushEvent(state, { type: 'dash_trail', fromX: hero.x, fromY: hero.y, toX: best.x, toY: best.y, color: '#c084fc' });
        hero.x = best.x;
        hero.y = best.y;
      }
      hero.shield += 10;
      pushLog(state, 'SCROLL OF PHASE! Teleported to safety (+10 Shield)!', 'good');
      pushEvent(state, { type: 'sfx', sound: 'dash' });
    }

    endHeroTurn(state);
    return state;
  }

  if (action.type === 'descend' || action.type === 'interact' || action.type === 'wait') {
    const curTile = floor.tiles[idx(floor.width, hero.x, hero.y)];
    if (curTile === TILE.STAIRS || curTile === TILE.EXIT_PORTAL) {
      if (isBossAliveOnFloor(floor)) {
        const boss = floor.enemies.find((e) => e.hp > 0 && e.isBoss);
        pushLog(state, `A blood-red ward seals the exit until ${boss.name} is slain!`, 'danger');
        if (action.type === 'descend') return state;
      } else {
        state.stats.floorsCleared += 1;
        if (curTile === TILE.EXIT_PORTAL && state.mode !== 'endless') {
          state.status = 'victory';
          updateScore(state);
          pushLog(
            state,
            `ASCENSION COMPLETE! You conquered all ${state.maxFloors} floors of the Shattered Depths! Final Score: ${state.stats.score}`,
            'crit'
          );
          pushEvent(state, { type: 'sfx', sound: 'victory' });
          return state;
        }
        const nextFloor = state.floorNum + 1;
        const respiteHeal = Math.max(14, Math.round(stats.maxHp * 0.35));
        hero.hp = Math.min(stats.maxHp, hero.hp + respiteHeal);
        hero.poison = 0;
        enterFloor(state, nextFloor);
        pushLog(state, `Descended to Floor ${nextFloor}: ${state.floor.biome.name} (+${respiteHeal} HP respite).`, 'banner');
        pushEvent(state, { type: 'sfx', sound: 'stairs' });
        updateScore(state);
        return state;
      }
    }

    // Otherwise Brace (+3 Temp Shield)
    hero.shield = Math.max(hero.shield, 3);
    pushLog(state, 'Braced guard (+3 Temp Shield).', 'info');
    endHeroTurn(state);
    return state;
  }

  return state;
}

/**
 * Deterministic Tactical AI Bot for both Headless Verification & In-Game Auto-Demo.
 */
export function chooseBotAction(state) {
  if (state.status !== 'playing') return null;

  if (state.pendingPerkChoices.length > 0) {
    return { type: 'choose_perk', index: 0 };
  }

  const { hero, floor } = state;
  const stats = getHeroStats(state);
  const danger = getDangerTileSet(floor);

  // 1. Emergency Potion or Elixir
  const elixirIdx = hero.consumables.indexOf('elixir_titan');
  if (elixirIdx !== -1) return { type: 'use_item', index: elixirIdx };

  if (hero.hp <= stats.maxHp * 0.62) {
    const potIdx = hero.consumables.indexOf('crimson_potion');
    if (potIdx !== -1) return { type: 'use_item', index: potIdx };
  }

  const closeEnemies = floor.enemies.filter((e) => e.hp > 0 && Math.hypot(e.x - hero.x, e.y - hero.y) <= 3.2);
  if (closeEnemies.length > 0 && hero.shield === 0) {
    const aetherIdx = hero.consumables.indexOf('aether_draught');
    if (aetherIdx !== -1) return { type: 'use_item', index: aetherIdx };
  }

  // 2. Dodge incoming Telegraph if standing on a red danger tile!
  if (danger.has(`${hero.x},${hero.y}`)) {
    const frostIdx = hero.consumables.indexOf('scroll_frostbind');
    if (frostIdx !== -1) return { type: 'use_item', index: frostIdx };

    const nearestFoe = floor.enemies
      .filter((e) => e.hp > 0)
      .sort((a, b) => Math.hypot(a.x - hero.x, a.y - hero.y) - Math.hypot(b.x - hero.x, b.y - hero.y))[0];

    const safeMoves = [];
    for (const d of DIRS_4) {
      const nx = hero.x + d.dx;
      const ny = hero.y + d.dy;
      if (!inBounds(floor.width, floor.height, nx, ny)) continue;
      if (danger.has(`${nx},${ny}`)) continue;
      const t = floor.tiles[idx(floor.width, nx, ny)];
      if (isWalkableTile(t, { allowLava: false, allowSpikes: false }) && !getEnemyAt(floor, nx, ny) && !getPropAt(floor, nx, ny)) {
        const foeDist = nearestFoe ? Math.hypot(nearestFoe.x - nx, nearestFoe.y - ny) : 0;
        safeMoves.push({ dx: d.dx, dy: d.dy, foeDist });
      }
    }
    if (safeMoves.length > 0) {
      safeMoves.sort((a, b) => a.foeDist - b.foeDist);
      return { type: 'move', dx: safeMoves[0].dx, dy: safeMoves[0].dy };
    }
    if (hero.cooldowns.dash === 0) {
      for (const d of DIRS_4) {
        const tx = hero.x + d.dx * 2;
        const ty = hero.y + d.dy * 2;
        if (!inBounds(floor.width, floor.height, tx, ty) || danger.has(`${tx},${ty}`)) continue;
        const midT = floor.tiles[idx(floor.width, hero.x + d.dx, hero.y + d.dy)];
        if (midT === TILE.WALL || midT === TILE.LOCKED_DOOR || midT === TILE.PILLAR) continue;
        const endT = floor.tiles[idx(floor.width, tx, ty)];
        if (isWalkableTile(endT, { allowLava: false }) && !getEnemyAt(floor, tx, ty) && !getPropAt(floor, tx, ty)) {
          return { type: 'dash', dx: d.dx, dy: d.dy };
        }
      }
    }
  }

  // 3. Use AoE Scroll when 2+ enemies or Boss nearby
  if (closeEnemies.length >= 2 || closeEnemies.some((e) => e.isBoss)) {
    const novaIdx = hero.consumables.indexOf('scroll_supernova');
    if (novaIdx !== -1) return { type: 'use_item', index: novaIdx };
    const frostIdx = hero.consumables.indexOf('scroll_frostbind');
    if (frostIdx !== -1) return { type: 'use_item', index: frostIdx };
  }

  // 4. Class Signature Skill / Shockwave / Melee Adjacent
  const adjEnemies = floor.enemies.filter(
    (e) => e.hp > 0 && Math.abs(e.x - hero.x) + Math.abs(e.y - hero.y) === 1
  );

  if (hero.cooldowns.classSkill === 0) {
    if (hero.classId === 'vanguard' && adjEnemies.length > 0) {
      return { type: 'skill', slot: 'class' };
    }
    if (
      hero.classId === 'shadowblade' &&
      floor.enemies.some((e) => {
        if (e.hp <= 0 || !floor.visible[idx(floor.width, e.x, e.y)]) return false;
        if (Math.hypot(e.x - hero.x, e.y - hero.y) > 5.5) return false;
        if (Math.abs(e.x - hero.x) + Math.abs(e.y - hero.y) === 1) return true;
        return DIRS_4.some((d) => {
          const lx = e.x + d.dx;
          const ly = e.y + d.dy;
          return (
            inBounds(floor.width, floor.height, lx, ly) &&
            isWalkableTile(floor.tiles[idx(floor.width, lx, ly)], { allowLava: false }) &&
            !getEnemyAt(floor, lx, ly) &&
            !getPropAt(floor, lx, ly)
          );
        });
      })
    ) {
      return { type: 'skill', slot: 'class' };
    }
    if (
      hero.classId === 'pyromancer' &&
      floor.enemies.some((e) => e.hp > 0 && floor.visible[idx(floor.width, e.x, e.y)] && Math.hypot(e.x - hero.x, e.y - hero.y) <= 6)
    ) {
      return { type: 'skill', slot: 'class' };
    }
  }

  if (hero.cooldowns.shockwave === 0 && adjEnemies.length >= 2) {
    return { type: 'skill', slot: 'shockwave' };
  }

  if (adjEnemies.length > 0) {
    adjEnemies.sort((a, b) => a.hp - b.hp);
    const t = adjEnemies[0];
    return { type: 'move', dx: t.x - hero.x, dy: t.y - hero.y };
  }

  // 5. Descend if standing on Exit and Boss is dead
  const curTile = floor.tiles[idx(floor.width, hero.x, hero.y)];
  if ((curTile === TILE.STAIRS || curTile === TILE.EXIT_PORTAL) && !isBossAliveOnFloor(floor)) {
    return { type: 'descend' };
  }

  // 6. Goal selection via BFS: Key -> Vault Door -> Relic/Potions -> Shrine -> Boss -> Exit
  const blockedProps = new Set();
  for (const p of floor.props) {
    if (p.hp > 0) blockedProps.add(idx(floor.width, p.x, p.y));
  }

  const goals = [];
  const keyItem = floor.groundItems.find((i) => i.kind === 'key');
  if (keyItem) goals.push({ x: keyItem.x, y: keyItem.y, priority: 1 });

  if (
    hero.keys > 0 &&
    floor.lockedDoorPos &&
    floor.tiles[idx(floor.width, floor.lockedDoorPos.x, floor.lockedDoorPos.y)] === TILE.LOCKED_DOOR
  ) {
    goals.push({ x: floor.lockedDoorPos.x, y: floor.lockedDoorPos.y, priority: 2 });
  }

  for (const item of floor.groundItems) {
    if (item.kind === 'relic' || item.kind === 'weapon' || item.kind === 'armor') {
      goals.push({ x: item.x, y: item.y, priority: 3 });
    } else if (item.kind === 'consumable' && hero.consumables.length < 4) {
      goals.push({ x: item.x, y: item.y, priority: 4 });
    }
  }

  // Shrine search
  for (let y = 1; y < floor.height - 1; y++) {
    for (let x = 1; x < floor.width - 1; x++) {
      if (floor.tiles[idx(floor.width, x, y)] === TILE.SHRINE) {
        goals.push({ x, y, priority: 3 });
      }
    }
  }

  // Visible enemies or Boss
  for (const e of floor.enemies) {
    if (e.hp > 0 && (e.isBoss || floor.visible[idx(floor.width, e.x, e.y)])) {
      goals.push({ x: e.x, y: e.y, priority: e.isBoss ? 5 : 4 });
    }
  }

  if (floor.exitPos && !isBossAliveOnFloor(floor)) {
    goals.push({ x: floor.exitPos.x, y: floor.exitPos.y, priority: 6 });
  }

  // Sort goals by priority, then TRUE BFS path distance (prevents Euclidean U-wall ping-pong!)
  const allowLocked = hero.keys > 0;
  const reach = bfsReachable(floor, hero.x, hero.y, {
    allowLocked,
    allowLava: false,
    allowSpikes: true,
  });

  const reachableGoals = goals
    .map((g) => ({
      ...g,
      bfsDist: reach.dist[idx(floor.width, g.x, g.y)],
    }))
    .filter((g) => g.bfsDist > 0);

  reachableGoals.sort((a, b) => a.priority - b.priority || a.bfsDist - b.bfsDist);

  // Avoid stepping into red telegraph tiles or explosive barrels unless targeting
  const hazardBlocked = new Set(blockedProps);
  for (const key of danger.keys()) {
    const [dxStr, dyStr] = key.split(',');
    const tx = Number(dxStr);
    const ty = Number(dyStr);
    if (tx !== hero.x || ty !== hero.y) {
      hazardBlocked.add(idx(floor.width, tx, ty));
    }
  }

  for (const g of reachableGoals) {
    const path =
      bfsShortestPath(floor, hero.x, hero.y, g.x, g.y, {
        allowLocked,
        allowLava: false,
        allowSpikes: false,
        blockedIndices: hazardBlocked,
      }) ||
      bfsShortestPath(floor, hero.x, hero.y, g.x, g.y, {
        allowLocked,
        allowLava: false,
        allowSpikes: true,
      });
    if (path && path.length > 0) {
      const next = path[0];
      if (danger.has(`${next.x},${next.y}`) && !danger.has(`${hero.x},${hero.y}`)) {
        if (hero.cooldowns.dash === 0) {
          return { type: 'dash', dx: next.x - hero.x, dy: next.y - hero.y };
        }
        return { type: 'wait' };
      }
      return { type: 'move', dx: next.x - hero.x, dy: next.y - hero.y };
    }
  }

  return { type: 'wait' };
}

export function serializeGameSummary(state) {
  const stats = getHeroStats(state);
  const boss = state.floor.enemies.find((e) => e.hp > 0 && e.isBoss);
  return {
    seed: state.seed,
    status: state.status,
    turn: state.turn,
    floor: state.floorNum,
    biome: state.floor.biome.name,
    hero: {
      classId: state.hero.classId,
      name: state.hero.name,
      x: state.hero.x,
      y: state.hero.y,
      hp: state.hero.hp,
      maxHp: stats.maxHp,
      shield: state.hero.shield,
      atk: stats.atk,
      def: stats.def,
      level: state.hero.level,
      gold: state.hero.gold,
      keys: state.hero.keys,
      weapon: stats.weapon.name,
      armor: stats.armor.name,
      relics: state.hero.relics,
      consumables: state.hero.consumables,
      cooldowns: state.hero.cooldowns,
    },
    boss: boss ? { name: boss.name, hp: boss.hp, maxHp: boss.maxHp, intent: boss.intent?.label || null } : null,
    enemiesRemaining: state.floor.enemies.filter((e) => e.hp > 0).length,
    stats: state.stats,
  };
}
