import { MAP_WIDTH, MAP_HEIGHT, MAX_VICTORY_FLOOR, TILE, getBiomeForFloor, DIRS_4 } from './constants.js';
import { idx, inBounds, bfsReachable } from './fov.js';
import { ENEMY_ARCHETYPES, WEAPONS, ARMORS, RELICS, CONSUMABLES } from './content.js';

function createEmptyTiles(width, height, fill = TILE.WALL) {
  const arr = new Uint8Array(width * height);
  arr.fill(fill);
  return arr;
}

function carveRect(tiles, width, height, x, y, w, h, tile = TILE.FLOOR) {
  const x2 = Math.min(width - 2, x + w - 1);
  const y2 = Math.min(height - 2, y + h - 1);
  for (let cy = Math.max(1, y); cy <= y2; cy++) {
    for (let cx = Math.max(1, x); cx <= x2; cx++) {
      tiles[idx(width, cx, cy)] = tile;
    }
  }
}

function carveCorridor(tiles, width, height, x0, y0, x1, y1, rng, floorTile = TILE.FLOOR) {
  let cx = x0;
  let cy = y0;
  const horizFirst = rng ? rng.chance(0.5) : true;

  function stepX() {
    while (cx !== x1) {
      if (inBounds(width, height, cx, cy) && cx > 0 && cy > 0 && cx < width - 1 && cy < height - 1) {
        if (tiles[idx(width, cx, cy)] !== TILE.LOCKED_DOOR) {
          tiles[idx(width, cx, cy)] = floorTile;
        }
      }
      cx += cx < x1 ? 1 : -1;
    }
  }

  function stepY() {
    while (cy !== y1) {
      if (inBounds(width, height, cx, cy) && cx > 0 && cy > 0 && cx < width - 1 && cy < height - 1) {
        if (tiles[idx(width, cx, cy)] !== TILE.LOCKED_DOOR) {
          tiles[idx(width, cx, cy)] = floorTile;
        }
      }
      cy += cy < y1 ? 1 : -1;
    }
  }

  if (horizFirst) {
    stepX();
    stepY();
  } else {
    stepY();
    stepX();
  }
  if (inBounds(width, height, x1, y1) && tiles[idx(width, x1, y1)] !== TILE.LOCKED_DOOR) {
    tiles[idx(width, x1, y1)] = floorTile;
  }
}

function roomCenter(r) {
  return {
    x: Math.floor(r.x + r.w / 2),
    y: Math.floor(r.y + r.h / 2),
  };
}

function roomsOverlap(a, b, pad = 1) {
  return !(
    a.x + a.w + pad <= b.x ||
    b.x + b.w + pad <= a.x ||
    a.y + a.h + pad <= b.y ||
    b.y + b.h + pad <= a.y
  );
}

function generateBspRooms(tiles, width, height, rng, targetRooms = 9) {
  const rooms = [];
  for (let attempt = 0; attempt < 90 && rooms.length < targetRooms; attempt++) {
    const w = rng.int(5, 9);
    const h = rng.int(5, 8);
    const x = rng.int(2, width - w - 3);
    const y = rng.int(2, height - h - 3);
    const cand = { x, y, w, h, tag: 'normal' };
    if (rooms.some((r) => roomsOverlap(r, cand, 2))) continue;
    carveRect(tiles, width, height, x, y, w, h, TILE.FLOOR);
    rooms.push(cand);
  }

  rooms.sort((a, b) => a.x + a.y * 0.4 - (b.x + b.y * 0.4));
  for (let i = 1; i < rooms.length; i++) {
    const prev = roomCenter(rooms[i - 1]);
    const cur = roomCenter(rooms[i]);
    carveCorridor(tiles, width, height, prev.x, prev.y, cur.x, cur.y, rng);
  }
  // Extra loop corridors for tactical flanking
  if (rooms.length >= 4) {
    for (let k = 0; k < 2; k++) {
      const a = roomCenter(rng.pick(rooms));
      const b = roomCenter(rng.pick(rooms));
      carveCorridor(tiles, width, height, a.x, a.y, b.x, b.y, rng);
    }
  }
  return rooms;
}

function generateCellularCave(tiles, width, height, rng) {
  // Seed cave interior
  for (let y = 2; y < height - 2; y++) {
    for (let x = 2; x < width - 2; x++) {
      tiles[idx(width, x, y)] = rng.chance(0.46) ? TILE.FLOOR : TILE.WALL;
    }
  }
  // 4 smoothing iterations
  for (let step = 0; step < 4; step++) {
    const next = tiles.slice();
    for (let y = 2; y < height - 2; y++) {
      for (let x = 2; x < width - 2; x++) {
        let walls = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            if (tiles[idx(width, x + dx, y + dy)] === TILE.WALL) walls++;
          }
        }
        next[idx(width, x, y)] = walls >= 5 ? TILE.WALL : TILE.FLOOR;
      }
    }
    tiles.set(next);
  }
  // Stamp structured anchor chambers so start, shrines, and stairs have crisp spaces
  const rooms = [];
  const anchors = [
    { x: 3, y: 4, w: 6, h: 6 },
    { x: 18, y: 3, w: 7, h: 6 },
    { x: 17, y: 18, w: 8, h: 6 },
    { x: width - 11, y: height - 10, w: 7, h: 6 },
    { x: 5, y: height - 9, w: 6, h: 5 },
    { x: width - 12, y: 4, w: 7, h: 5 },
  ];
  for (const r of anchors) {
    carveRect(tiles, width, height, r.x, r.y, r.w, r.h, TILE.FLOOR);
    rooms.push({ ...r, tag: 'cave_chamber' });
  }
  for (let i = 1; i < rooms.length; i++) {
    const a = roomCenter(rooms[i - 1]);
    const b = roomCenter(rooms[i]);
    carveCorridor(tiles, width, height, a.x, a.y, b.x, b.y, rng);
  }
  // Glowing spore water pools
  for (let p = 0; p < 10; p++) {
    const px = rng.int(8, width - 9);
    const py = rng.int(5, height - 6);
    if (tiles[idx(width, px, py)] === TILE.FLOOR) {
      tiles[idx(width, px, py)] = TILE.WATER;
    }
  }
  return rooms;
}

function generateBossFloor(tiles, width, height, rng, isFinal) {
  const startRoom = { x: 3, y: Math.floor(height / 2) - 3, w: 6, h: 6, tag: 'start' };
  const anteRoom = { x: 12, y: Math.floor(height / 2) - 4, w: 7, h: 8, tag: 'ante' };
  const northWing = { x: 12, y: 3, w: 7, h: 6, tag: 'wing_north' };
  const southWing = { x: 12, y: height - 9, w: 7, h: 6, tag: 'wing_south' };
  const arena = { x: 22, y: 5, w: 15, h: height - 10, tag: 'boss_arena' };
  const sanctum = { x: width - 6, y: Math.floor(height / 2) - 2, w: 4, h: 5, tag: 'exit' };

  const rooms = [startRoom, northWing, southWing, anteRoom, arena, sanctum];
  for (const r of rooms) {
    carveRect(tiles, width, height, r.x, r.y, r.w, r.h, TILE.FLOOR);
  }

  carveCorridor(tiles, width, height, 8, Math.floor(height / 2), 13, Math.floor(height / 2), rng);
  carveCorridor(tiles, width, height, 15, 8, 15, Math.floor(height / 2), rng);
  carveCorridor(tiles, width, height, 15, height - 9, 15, Math.floor(height / 2), rng);
  carveCorridor(tiles, width, height, 18, Math.floor(height / 2), 23, Math.floor(height / 2), rng);
  carveCorridor(tiles, width, height, 36, Math.floor(height / 2), width - 5, Math.floor(height / 2), rng);

  // Tactical pillars and molten hazards inside arena (leaving clean central lanes)
  const midY = Math.floor(height / 2);
  const pillarCoords = [
    [25, midY - 4],
    [25, midY + 4],
    [33, midY - 4],
    [33, midY + 4],
  ];
  for (const [px, py] of pillarCoords) {
    if (inBounds(width, height, px, py)) tiles[idx(width, px, py)] = TILE.PILLAR;
  }

  const lavaStrips = isFinal
    ? [
        [28, 7],
        [29, 7],
        [28, height - 8],
        [29, height - 8],
      ]
    : [
        [27, 7],
        [28, 7],
        [31, 7],
        [27, height - 8],
        [28, height - 8],
        [31, height - 8],
      ];
  for (const [lx, ly] of lavaStrips) {
    if (inBounds(width, height, lx, ly)) tiles[idx(width, lx, ly)] = TILE.LAVA;
  }

  return rooms;
}

/**
 * Carves an isolated Vault chamber connected by a single LOCKED_DOOR choke point
 * so key -> locked door -> vault treasure is 100% deterministic and never soft-locks.
 */
function attachLockedVault(tiles, width, height, rooms, rng) {
  // Try candidate positions along map interior where a 5x5 vault fits cleanly in solid rock
  for (let attempt = 0; attempt < 120; attempt++) {
    const host = rooms[rng.int(0, Math.max(0, rooms.length - 2))];
    const dir = DIRS_4[rng.int(0, 3)];
    const vw = 5;
    const vh = 5;
    let doorX, doorY, vx, vy;

    if (dir.dx === 1) {
      doorX = host.x + host.w;
      doorY = rng.int(host.y + 1, host.y + host.h - 2);
      vx = doorX + 1;
      vy = doorY - 2;
    } else if (dir.dx === -1) {
      doorX = host.x - 1;
      doorY = rng.int(host.y + 1, host.y + host.h - 2);
      vx = doorX - vw;
      vy = doorY - 2;
    } else if (dir.dy === 1) {
      doorX = rng.int(host.x + 1, host.x + host.w - 2);
      doorY = host.y + host.h;
      vx = doorX - 2;
      vy = doorY + 1;
    } else {
      doorX = rng.int(host.x + 1, host.x + host.w - 2);
      doorY = host.y - 1;
      vx = doorX - 2;
      vy = doorY - vh;
    }

    if (vx < 2 || vy < 2 || vx + vw >= width - 2 || vy + vh >= height - 2) continue;

    // Ensure host tile adjacent to door is walkable floor
    const hostTouchX = doorX - dir.dx;
    const hostTouchY = doorY - dir.dy;
    if (tiles[idx(width, hostTouchX, hostTouchY)] !== TILE.FLOOR) continue;

    // Ensure the entire vault footprint (+1 border except door) is currently solid WALL
    let clearRock = true;
    for (let cy = vy - 1; cy <= vy + vh; cy++) {
      for (let cx = vx - 1; cx <= vx + vw; cx++) {
        if (cx === doorX && cy === doorY) continue;
        if (tiles[idx(width, cx, cy)] !== TILE.WALL) {
          clearRock = false;
          break;
        }
      }
      if (!clearRock) break;
    }
    if (!clearRock) continue;

    carveRect(tiles, width, height, vx, vy, vw, vh, TILE.FLOOR);
    tiles[idx(width, doorX, doorY)] = TILE.LOCKED_DOOR;

    const vaultRoom = { x: vx, y: vy, w: vw, h: vh, tag: 'locked_vault' };
    return {
      vaultRoom,
      lockedDoorPos: { x: doorX, y: doorY },
      vaultCenter: roomCenter(vaultRoom),
    };
  }

  // Fallback: carve small corner alcove behind a single locked door
  const vx = 3;
  const vy = 3;
  for (let cy = 2; cy <= 8; cy++) {
    for (let cx = 2; cx <= 8; cx++) {
      tiles[idx(width, cx, cy)] = TILE.WALL;
    }
  }
  carveRect(tiles, width, height, vx, vy, 4, 4, TILE.FLOOR);
  const doorPos = { x: 7, y: 5 };
  tiles[idx(width, doorPos.x, doorPos.y)] = TILE.LOCKED_DOOR;
  const target = roomCenter(rooms[0]);
  carveCorridor(tiles, width, height, 8, 5, target.x, target.y, rng);
  return {
    vaultRoom: { x: vx, y: vy, w: 4, h: 4, tag: 'locked_vault' },
    lockedDoorPos: doorPos,
    vaultCenter: { x: 5, y: 5 },
  };
}

/**
 * Verifies Floor Connectivity Invariants via BFS:
 * 1) Key is reachable from startPos WITHOUT unlocking LOCKED_DOOR or crossing LAVA.
 * 2) Exit (Stairs or Ascension Portal) is reachable from startPos WITHOUT unlocking LOCKED_DOOR or crossing LAVA.
 * 3) Vault interior is reachable from startPos ONCE LOCKED_DOOR is unlocked, without crossing LAVA.
 */
export function verifyFloorConnectivity(grid, startPos, keyPos, exitPos, vaultPos) {
  const preLock = bfsReachable(grid, startPos.x, startPos.y, {
    allowLocked: false,
    allowLava: false,
    allowSpikes: true,
  });
  const postLock = bfsReachable(grid, startPos.x, startPos.y, {
    allowLocked: true,
    allowLava: false,
    allowSpikes: true,
  });

  const keyIndex = keyPos ? idx(grid.width, keyPos.x, keyPos.y) : -1;
  const exitIndex = exitPos ? idx(grid.width, exitPos.x, exitPos.y) : -1;
  const vaultIndex = vaultPos ? idx(grid.width, vaultPos.x, vaultPos.y) : -1;

  const keyReachablePreLock = keyPos ? preLock.visited[keyIndex] === 1 : true;
  const exitReachablePreLock = exitPos ? preLock.visited[exitIndex] === 1 : true;
  const exitReachablePostLock = exitPos ? postLock.visited[exitIndex] === 1 : true;
  const vaultReachablePostLock = vaultPos ? postLock.visited[vaultIndex] === 1 : true;

  return {
    valid: keyReachablePreLock && exitReachablePostLock && vaultReachablePostLock,
    keyReachablePreLock,
    exitReachablePreLock,
    exitReachablePostLock,
    vaultReachablePostLock,
    reachableTilesPreLock: preLock.count,
    reachableTilesPostLock: postLock.count,
    preLockDist: keyPos ? preLock.dist[keyIndex] : 0,
    exitDist: exitPos ? postLock.dist[exitIndex] : 0,
  };
}

function pickLootWeapon(floorNum, rng, minTier = 1) {
  const list = Object.values(WEAPONS).filter(
    (w) => w.tier >= minTier && w.tier <= Math.min(4, Math.ceil(floorNum / 1.3) + 1)
  );
  return (rng.pick(list) ?? WEAPONS.sunsteel_broadsword).id;
}

function pickLootArmor(floorNum, rng, minTier = 1) {
  const list = Object.values(ARMORS).filter(
    (a) => a.tier >= minTier && a.tier <= Math.min(4, Math.ceil(floorNum / 1.3) + 1)
  );
  return (rng.pick(list) ?? ARMORS.runed_plate).id;
}

export function generateFloor({
  floorNum = 1,
  rng,
  width = MAP_WIDTH,
  height = MAP_HEIGHT,
  ownedRelics = [],
}) {
  const biome = getBiomeForFloor(floorNum);
  const tiles = createEmptyTiles(width, height, TILE.WALL);

  let rooms;
  if (biome.generator === 'cave') {
    rooms = generateCellularCave(tiles, width, height, rng);
  } else if (biome.generator === 'forge_boss') {
    rooms = generateBossFloor(tiles, width, height, rng, false);
  } else if (biome.generator === 'final_boss') {
    rooms = generateBossFloor(tiles, width, height, rng, true);
  } else if (biome.generator === 'sanctum') {
    rooms = generateBspRooms(tiles, width, height, rng, 10);
    // Add decorative pillars inside larger rooms
    for (const r of rooms) {
      if (r.w >= 7 && r.h >= 7) {
        tiles[idx(width, r.x + 1, r.y + 1)] = TILE.PILLAR;
        tiles[idx(width, r.x + r.w - 2, r.y + r.h - 2)] = TILE.PILLAR;
      }
    }
  } else {
    rooms = generateBspRooms(tiles, width, height, rng, 9);
  }

  const startRoom = rooms[0];
  const exitRoom = rooms[rooms.length - 1];
  const startPos = roomCenter(startRoom);
  const exitPos = roomCenter(exitRoom);
  tiles[idx(width, startPos.x, startPos.y)] = TILE.FLOOR;

  // Attach Locked Relic Vault
  const { vaultRoom, lockedDoorPos, vaultCenter } = attachLockedVault(tiles, width, height, rooms, rng);

  // Place Exit (Stairs on Floors 1..4, Exit Portal on Floor 5, Stairs again in Endless 6+)
  const exitTileType = floorNum === MAX_VICTORY_FLOOR ? TILE.EXIT_PORTAL : TILE.STAIRS;
  tiles[idx(width, exitPos.x, exitPos.y)] = exitTileType;

  // Guarantee startPos -> exitPos connectivity before placing key
  let preCheck = bfsReachable({ width, height, tiles }, startPos.x, startPos.y, {
    allowLocked: false,
    allowLava: false,
  });
  if (!preCheck.visited[idx(width, exitPos.x, exitPos.y)]) {
    carveCorridor(tiles, width, height, startPos.x, startPos.y, exitPos.x, exitPos.y, rng, TILE.FLOOR);
    tiles[idx(width, exitPos.x, exitPos.y)] = exitTileType;
    preCheck = bfsReachable({ width, height, tiles }, startPos.x, startPos.y, {
      allowLocked: false,
      allowLava: false,
    });
  }

  // Pick a guaranteed pre-lock reachable floor tile for the Golden Vault Key (prefer mid-distance room)
  const keyCandidates = [];
  for (let rIdx = 1; rIdx < rooms.length - 1; rIdx++) {
    const c = roomCenter(rooms[rIdx]);
    const ci = idx(width, c.x, c.y);
    if (preCheck.visited[ci] && tiles[ci] === TILE.FLOOR && (c.x !== exitPos.x || c.y !== exitPos.y)) {
      keyCandidates.push({ x: c.x, y: c.y, dist: preCheck.dist[ci] });
    }
  }
  if (keyCandidates.length === 0) {
    for (let y = 2; y < height - 2; y++) {
      for (let x = 2; x < width - 2; x++) {
        const ci = idx(width, x, y);
        if (
          preCheck.visited[ci] &&
          preCheck.dist[ci] >= 4 &&
          tiles[ci] === TILE.FLOOR &&
          (x !== exitPos.x || y !== exitPos.y)
        ) {
          keyCandidates.push({ x, y, dist: preCheck.dist[ci] });
        }
      }
    }
  }
  keyCandidates.sort((a, b) => b.dist - a.dist);
  const keyPos = keyCandidates[0]
    ? { x: keyCandidates[0].x, y: keyCandidates[0].y }
    : { x: startPos.x + 1, y: startPos.y };

  // Ensure Locked Door outer neighbor is reachable from startPos
  let doorAdjacentReachable = false;
  for (const d of DIRS_4) {
    const nx = lockedDoorPos.x + d.dx;
    const ny = lockedDoorPos.y + d.dy;
    if (inBounds(width, height, nx, ny) && preCheck.visited[idx(width, nx, ny)]) {
      doorAdjacentReachable = true;
      break;
    }
  }
  if (!doorAdjacentReachable) {
    carveCorridor(
      tiles,
      width,
      height,
      startPos.x,
      startPos.y,
      lockedDoorPos.x,
      lockedDoorPos.y,
      rng,
      TILE.FLOOR
    );
    tiles[idx(width, lockedDoorPos.x, lockedDoorPos.y)] = TILE.LOCKED_DOOR;
    tiles[idx(width, exitPos.x, exitPos.y)] = exitTileType;
  }

  const grid = { width, height, tiles };
  let connectivity = verifyFloorConnectivity(grid, startPos, keyPos, exitPos, vaultCenter);
  if (!connectivity.valid) {
    carveCorridor(tiles, width, height, startPos.x, startPos.y, keyPos.x, keyPos.y, rng, TILE.FLOOR);
    carveCorridor(tiles, width, height, startPos.x, startPos.y, exitPos.x, exitPos.y, rng, TILE.FLOOR);
    tiles[idx(width, lockedDoorPos.x, lockedDoorPos.y)] = TILE.LOCKED_DOOR;
    tiles[idx(width, exitPos.x, exitPos.y)] = exitTileType;
    connectivity = verifyFloorConnectivity(grid, startPos, keyPos, exitPos, vaultCenter);
  }

  // Place Ancient Shrine in one of the reachable chambers
  const occupied = new Set([
    idx(width, startPos.x, startPos.y),
    idx(width, exitPos.x, exitPos.y),
    idx(width, keyPos.x, keyPos.y),
    idx(width, lockedDoorPos.x, lockedDoorPos.y),
    idx(width, vaultCenter.x, vaultCenter.y),
  ]);

  if (rooms.length >= 3) {
    const shrineRoom = rooms[Math.min(rooms.length - 2, Math.max(1, Math.floor(rooms.length / 2)))];
    const sc = roomCenter(shrineRoom);
    const si = idx(width, sc.x, sc.y);
    if (!occupied.has(si) && tiles[si] === TILE.FLOOR) {
      tiles[si] = TILE.SHRINE;
      occupied.add(si);
    }
  }

  // Place Spike Traps (tactical knockback opportunity, never on start/key/exit)
  const postReach = bfsReachable(grid, startPos.x, startPos.y, { allowLocked: true, allowLava: false });
  let trapsPlaced = 0;
  const maxTraps = 4 + floorNum;
  for (let attempt = 0; attempt < 120 && trapsPlaced < maxTraps; attempt++) {
    const tx = rng.int(3, width - 4);
    const ty = rng.int(3, height - 4);
    const ti = idx(width, tx, ty);
    if (occupied.has(ti) || tiles[ti] !== TILE.FLOOR || !postReach.visited[ti]) continue;
    // Keep away from spawn
    if (Math.hypot(tx - startPos.x, ty - startPos.y) < 5) continue;
    tiles[ti] = TILE.TRAP_SPIKE;
    occupied.add(ti);
    trapsPlaced++;
  }

  // Wall Braziers / Torches for dynamic lighting
  const torches = [];
  for (const r of [...rooms, vaultRoom]) {
    const corners = [
      { x: r.x, y: r.y },
      { x: r.x + r.w - 1, y: r.y + r.h - 1 },
    ];
    for (const c of corners) {
      if (inBounds(width, height, c.x, c.y) && rng.chance(0.75)) {
        torches.push({ x: c.x, y: c.y, radius: 4.8 });
      }
    }
  }

  // Ground Items (Key + Vault Relic +Vault Chest + Floor Potions/Gold)
  const groundItems = [];
  groundItems.push({
    id: `key_${floorNum}`,
    kind: 'key',
    name: 'Golden Vault Key',
    sprite: 'item_key',
    color: '#facc15',
    x: keyPos.x,
    y: keyPos.y,
  });

  // Relic inside Locked Vault
  const availableRelics = Object.values(RELICS).filter((r) => !ownedRelics.includes(r.id));
  const vaultRelic = rng.pick(availableRelics.length > 0 ? availableRelics : Object.values(RELICS));
  groundItems.push({
    id: `relic_${floorNum}_${vaultRelic.id}`,
    kind: 'relic',
    relicId: vaultRelic.id,
    name: vaultRelic.name,
    sprite: 'item_relic',
    color: vaultRelic.color,
    x: vaultCenter.x,
    y: vaultCenter.y,
  });

  // High-tier Weapon or Armor beside Vault center
  const vaultGearPos = { x: vaultCenter.x - 1, y: vaultCenter.y };
  if (tiles[idx(width, vaultGearPos.x, vaultGearPos.y)] === TILE.FLOOR) {
    const dropWeapon = rng.chance(0.55);
    if (dropWeapon) {
      const wId = pickLootWeapon(floorNum + 1, rng, Math.min(3, Math.max(2, floorNum)));
      groundItems.push({
        id: `gear_w_${floorNum}`,
        kind: 'weapon',
        weaponId: wId,
        name: WEAPONS[wId].name,
        sprite: 'item_weapon',
        color: '#fb923c',
        x: vaultGearPos.x,
        y: vaultGearPos.y,
      });
    } else {
      const aId = pickLootArmor(floorNum + 1, rng, Math.min(3, Math.max(2, floorNum)));
      groundItems.push({
        id: `gear_a_${floorNum}`,
        kind: 'armor',
        armorId: aId,
        name: ARMORS[aId].name,
        sprite: 'item_armor',
        color: '#60a5fa',
        x: vaultGearPos.x,
        y: vaultGearPos.y,
      });
    }
    occupied.add(idx(width, vaultGearPos.x, vaultGearPos.y));
  }

  // Scatter Consumables, Gold Piles, and 1 Floor Gear Chest across reachable rooms
  const consumableKeys = Object.keys(CONSUMABLES);
  const itemCount = 5 + Math.min(3, floorNum);
  for (let n = 0; n < itemCount; n++) {
    for (let tries = 0; tries < 50; tries++) {
      const ix = rng.int(2, width - 3);
      const iy = rng.int(2, height - 3);
      const ii = idx(width, ix, iy);
      if (occupied.has(ii) || tiles[ii] !== TILE.FLOOR || !preCheck.visited[ii]) continue;
      if (Math.hypot(ix - startPos.x, iy - startPos.y) < 3) continue;
      occupied.add(ii);

      if (n === 0) {
        const wId = pickLootWeapon(floorNum, rng, 1);
        groundItems.push({
          id: `floor_w_${floorNum}_${n}`,
          kind: 'weapon',
          weaponId: wId,
          name: WEAPONS[wId].name,
          sprite: 'item_weapon',
          color: '#38bdf8',
          x: ix,
          y: iy,
        });
      } else if (n <= 3) {
        const cId = n === 1 ? 'crimson_potion' : rng.pick(consumableKeys);
        const def = CONSUMABLES[cId];
        groundItems.push({
          id: `cons_${floorNum}_${n}`,
          kind: 'consumable',
          consumableId: cId,
          name: def.name,
          sprite: def.sprite,
          color: def.color,
          x: ix,
          y: iy,
        });
      } else {
        const amount = rng.int(12, 24) + floorNum * 6;
        groundItems.push({
          id: `gold_${floorNum}_${n}`,
          kind: 'gold',
          amount,
          name: `${amount} Gold`,
          sprite: 'item_gold',
          color: '#facc15',
          x: ix,
          y: iy,
        });
      }
      break;
    }
  }

  // Interactive Explosive Barrels (Props)
  const props = [];
  const barrelTarget = 4 + Math.floor(floorNum / 2);
  for (let b = 0; b < barrelTarget; b++) {
    for (let tries = 0; tries < 40; tries++) {
      const bx = rng.int(4, width - 5);
      const by = rng.int(4, height - 5);
      const bi = idx(width, bx, by);
      if (occupied.has(bi) || tiles[bi] !== TILE.FLOOR || !preCheck.visited[bi]) continue;
      if (Math.hypot(bx - startPos.x, by - startPos.y) < 4) continue;
      // Never block narrow 1-tile corridor chokepoints
      const nFloor =
        (tiles[idx(width, bx + 1, by)] === TILE.FLOOR ? 1 : 0) +
        (tiles[idx(width, bx - 1, by)] === TILE.FLOOR ? 1 : 0) +
        (tiles[idx(width, bx, by + 1)] === TILE.FLOOR ? 1 : 0) +
        (tiles[idx(width, bx, by - 1)] === TILE.FLOOR ? 1 : 0);
      if (nFloor < 3) continue;
      occupied.add(bi);
      props.push({
        id: `barrel_${floorNum}_${b}`,
        kind: 'barrel',
        name: 'Volatile Alchemist Cask',
        x: bx,
        y: by,
        hp: 1,
      });
      break;
    }
  }

  // Spawn Enemies + Floor Bosses
  const enemies = [];
  const eligible = Object.values(ENEMY_ARCHETYPES).filter(
    (e) => !e.isBoss && floorNum >= e.minFloor && floorNum <= Math.max(e.maxFloor, 99)
  );
  const scaleMult = 1 + Math.max(0, floorNum - 1) * 0.14;

  function makeEnemy(arch, ex, ey, suffix) {
    const maxHp = Math.round(arch.hp * (arch.isBoss ? 1 : scaleMult));
    return {
      id: `e_${floorNum}_${arch.id}_${suffix}`,
      archetypeId: arch.id,
      name: arch.name,
      title: arch.title || null,
      sprite: arch.sprite,
      color: arch.color,
      isBoss: Boolean(arch.isBoss),
      isFinalBoss: Boolean(arch.isFinalBoss),
      ai: arch.ai,
      range: arch.range || 1,
      x: ex,
      y: ey,
      hp: maxHp,
      maxHp,
      atk: Math.round(arch.atk * (arch.isBoss ? 1 : 1 + (floorNum - 1) * 0.1)),
      def: arch.def,
      xp: arch.xp,
      shield: arch.isBoss ? 14 : 0,
      stunned: 0,
      frozen: 0,
      poison: 0,
      enraged: false,
      phase: 1,
      cooldown: 0,
      intent: null, // { type, label, dmg, tiles: [{x,y}] }
    };
  }

  // Boss spawn on Floor 3 (Iron Warden) and Floor 5 (Malakor)
  if (floorNum === 3 || floorNum === MAX_VICTORY_FLOOR) {
    const bossArch = floorNum === 3 ? ENEMY_ARCHETYPES.iron_warden : ENEMY_ARCHETYPES.malakor_lich;
    const arenaRoom = rooms.find((r) => r.tag === 'boss_arena') || exitRoom;
    const bc = roomCenter(arenaRoom);
    let bx = bc.x;
    let by = bc.y;
    if (occupied.has(idx(width, bx, by)) || tiles[idx(width, bx, by)] !== TILE.FLOOR) {
      bx = Math.max(2, exitPos.x - 3);
      by = exitPos.y;
    }
    occupied.add(idx(width, bx, by));
    enemies.push(makeEnemy(bossArch, bx, by, 'boss'));
  }

  const regularCount = floorNum === 3 || floorNum === MAX_VICTORY_FLOOR ? 5 : 6 + floorNum * 2;
  for (let m = 0; m < regularCount; m++) {
    for (let tries = 0; tries < 60; tries++) {
      const ex = rng.int(3, width - 4);
      const ey = rng.int(3, height - 4);
      const ei = idx(width, ex, ey);
      if (occupied.has(ei) || tiles[ei] !== TILE.FLOOR || !preCheck.visited[ei]) continue;
      if (Math.hypot(ex - startPos.x, ey - startPos.y) < 6.5) continue;
      occupied.add(ei);
      const arch = rng.pick(eligible) ?? ENEMY_ARCHETYPES.crypt_rat;
      enemies.push(makeEnemy(arch, ex, ey, m));
      break;
    }
  }

  return {
    floorNum,
    width,
    height,
    biome,
    tiles,
    rooms: [...rooms, vaultRoom],
    startPos,
    exitPos,
    exitTileType,
    keyPos,
    lockedDoorPos,
    vaultCenter,
    torches,
    groundItems,
    props,
    enemies,
    connectivity,
    explored: new Uint8Array(width * height),
    visible: new Uint8Array(width * height),
  };
}
