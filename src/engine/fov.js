import { TILE, DIRS_4, DIRS_8 } from './constants.js';

export function idx(width, x, y) {
  return y * width + x;
}

export function inBounds(width, height, x, y) {
  return x >= 0 && y >= 0 && x < width && y < height;
}

export function isOpaqueTile(tile) {
  return (
    tile === TILE.VOID ||
    tile === TILE.WALL ||
    tile === TILE.PILLAR ||
    tile === TILE.TORCH_WALL ||
    tile === TILE.LOCKED_DOOR
  );
}

export function isWalkableTile(tile, opts = {}) {
  const { allowLocked = false, allowLava = false, allowSpikes = true } = opts;
  switch (tile) {
    case TILE.FLOOR:
    case TILE.DOOR:
    case TILE.STAIRS:
    case TILE.WATER:
    case TILE.SHRINE:
    case TILE.EXIT_PORTAL:
      return true;
    case TILE.TRAP_SPIKE:
      return allowSpikes;
    case TILE.LAVA:
      return allowLava;
    case TILE.LOCKED_DOOR:
      return allowLocked;
    default:
      return false;
  }
}

const OCTANTS = [
  [1, 0, 0, 1],
  [0, 1, 1, 0],
  [0, -1, 1, 0],
  [-1, 0, 0, 1],
  [-1, 0, 0, -1],
  [0, -1, -1, 0],
  [0, 1, -1, 0],
  [1, 0, 0, -1],
];

/**
 * Recursive 8-octant shadowcasting Field of View.
 * Returns Uint8Array (1 = visible, 0 = hidden).
 */
export function computeFov(grid, originX, originY, radius = 8) {
  const { width, height, tiles } = grid;
  const visible = new Uint8Array(width * height);
  if (!inBounds(width, height, originX, originY)) return visible;

  visible[idx(width, originX, originY)] = 1;
  const rSq = radius * radius + 0.5;

  function castLight(row, startSlope, endSlope, xx, xy, yx, yy) {
    if (startSlope < endSlope) return;
    let nextStartSlope = startSlope;

    for (let i = row; i <= radius; i++) {
      let blocked = false;
      for (let dx = -i, dy = -i; dx <= 0; dx++) {
        const lSlope = (dx - 0.5) / (dy + 0.5);
        const rSlope = (dx + 0.5) / (dy - 0.5);
        if (startSlope < rSlope) continue;
        if (endSlope > lSlope) break;

        const mapX = originX + dx * xx + dy * xy;
        const mapY = originY + dx * yx + dy * yy;

        if (inBounds(width, height, mapX, mapY)) {
          const distSq = dx * dx + dy * dy;
          const cell = idx(width, mapX, mapY);
          if (distSq <= rSq) {
            visible[cell] = 1;
          }
          const opaque = isOpaqueTile(tiles[cell]);
          if (blocked) {
            if (opaque) {
              nextStartSlope = rSlope;
              continue;
            } else {
              blocked = false;
              startSlope = nextStartSlope;
            }
          } else if (opaque && i < radius) {
            blocked = true;
            castLight(i + 1, startSlope, lSlope, xx, xy, yx, yy);
            nextStartSlope = rSlope;
          }
        } else {
          if (blocked) {
            nextStartSlope = rSlope;
          } else {
            blocked = true;
            castLight(i + 1, startSlope, lSlope, xx, xy, yx, yy);
            nextStartSlope = rSlope;
          }
        }
      }
      if (blocked) break;
    }
  }

  for (let oct = 0; oct < 8; oct++) {
    const [xx, xy, yx, yy] = OCTANTS[oct];
    castLight(1, 1.0, 0.0, xx, xy, yx, yy);
  }

  return visible;
}

/**
 * Bresenham line-of-sight check between two coordinates.
 */
export function hasLineOfSight(grid, x0, y0, x1, y1) {
  const { width, height, tiles } = grid;
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;

  while (true) {
    if (cx === x1 && cy === y1) return true;
    if (!(cx === x0 && cy === y0)) {
      if (!inBounds(width, height, cx, cy)) return false;
      if (isOpaqueTile(tiles[idx(width, cx, cy)])) return false;
    }
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      cx += sx;
    }
    if (e2 < dx) {
      err += dx;
      cy += sy;
    }
  }
}

/**
 * Dynamic per-tile lighting intensity combining hero lantern + dungeon braziers + lava glow.
 */
export function computeLighting(grid, torches, visibleMask, heroX, heroY, heroRadius = 8, phase = 0) {
  const { width, height, tiles } = grid;
  const light = new Float32Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = idx(width, x, y);
      if (!visibleMask[i]) continue;
      const dx = x - heroX;
      const dy = y - heroY;
      const dist = Math.hypot(dx, dy);
      const base = Math.max(0.18, 1.08 - (dist / (heroRadius + 0.75)) * 0.88);
      light[i] = base;

      if (tiles[i] === TILE.LAVA) {
        light[i] = Math.max(light[i], 0.95 + 0.1 * Math.sin(phase * 3 + x + y));
      } else if (tiles[i] === TILE.EXIT_PORTAL || tiles[i] === TILE.SHRINE) {
        light[i] = Math.max(light[i], 1.05 + 0.12 * Math.cos(phase * 4));
      }
    }
  }

  if (torches && torches.length > 0) {
    for (let t = 0; t < torches.length; t++) {
      const torch = torches[t];
      const flicker = 0.08 * Math.sin(phase * 5.2 + t * 1.7);
      const r = (torch.radius ?? 4.5) + flicker;
      const minX = Math.max(0, Math.floor(torch.x - r));
      const maxX = Math.min(width - 1, Math.ceil(torch.x + r));
      const minY = Math.max(0, Math.floor(torch.y - r));
      const maxY = Math.min(height - 1, Math.ceil(torch.y + r));

      for (let y = minY; y <= maxY; y++) {
        for (let x = minX; x <= maxX; x++) {
          const cell = idx(width, x, y);
          if (!visibleMask[cell]) continue;
          const d = Math.hypot(x - torch.x, y - torch.y);
          if (d <= r) {
            const contrib = (1 - d / r) * 0.58;
            light[cell] = Math.min(1.35, light[cell] + contrib);
          }
        }
      }
    }
  }

  return light;
}

/**
 * Breadth-First Search reachability on 4-way movement (dungeon movement rules).
 */
export function bfsReachable(grid, startX, startY, opts = {}) {
  const { width, height, tiles } = grid;
  const total = width * height;
  const visited = new Uint8Array(total);
  const dist = new Int16Array(total);
  const parent = new Int32Array(total);
  dist.fill(-1);
  parent.fill(-1);

  if (!inBounds(width, height, startX, startY)) {
    return { visited, dist, parent, count: 0 };
  }

  const blocked = opts.blockedIndices || null;
  const dirs = opts.eightWay ? DIRS_8 : DIRS_4;
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const startIdx = idx(width, startX, startY);
  visited[startIdx] = 1;
  dist[startIdx] = 0;
  queue[tail++] = startIdx;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % width;
    const cy = (cur / width) | 0;
    const nextDist = dist[cur] + 1;

    for (let d = 0; d < dirs.length; d++) {
      const nx = cx + dirs[d].dx;
      const ny = cy + dirs[d].dy;
      if (!inBounds(width, height, nx, ny)) continue;
      const nIdx = idx(width, nx, ny);
      if (visited[nIdx]) continue;
      if (blocked && blocked.has(nIdx)) continue;
      if (!isWalkableTile(tiles[nIdx], opts)) continue;

      visited[nIdx] = 1;
      dist[nIdx] = nextDist;
      parent[nIdx] = cur;
      queue[tail++] = nIdx;
    }
  }

  return { visited, dist, parent, count: tail };
}

/**
 * Shortest path from (startX, startY) to (goalX, goalY).
 * Returns array of {x, y} excluding start and including goal, or null if unreachable.
 */
export function bfsShortestPath(grid, startX, startY, goalX, goalY, opts = {}) {
  const { width, height } = grid;
  if (!inBounds(width, height, startX, startY) || !inBounds(width, height, goalX, goalY)) {
    return null;
  }
  if (startX === goalX && startY === goalY) return [];

  const goalIdx = idx(width, goalX, goalY);
  const adjustedBlocked = opts.blockedIndices ? new Set(opts.blockedIndices) : null;
  if (adjustedBlocked) adjustedBlocked.delete(goalIdx);

  const { visited, parent } = bfsReachable(grid, startX, startY, {
    ...opts,
    blockedIndices: adjustedBlocked,
  });

  if (!visited[goalIdx]) return null;

  const steps = [];
  let cur = goalIdx;
  const startIdx = idx(width, startX, startY);
  while (cur !== -1 && cur !== startIdx) {
    steps.push({ x: cur % width, y: (cur / width) | 0 });
    cur = parent[cur];
  }
  steps.reverse();
  return steps;
}

/**
 * Multi-goal Dijkstra distance map for tactical AI movement and kiting.
 */
export function computeDijkstraMap(grid, goals, opts = {}) {
  const { width, height, tiles } = grid;
  const total = width * height;
  const dist = new Int16Array(total);
  dist.fill(30000);

  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  for (const g of goals) {
    if (!inBounds(width, height, g.x, g.y)) continue;
    const gi = idx(width, g.x, g.y);
    if (dist[gi] === 0) continue;
    dist[gi] = 0;
    queue[tail++] = gi;
  }

  const dirs = opts.eightWay ? DIRS_8 : DIRS_4;
  const avoidSpikesCost = opts.spikePenalty ?? 3;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % width;
    const cy = (cur / width) | 0;

    for (let d = 0; d < dirs.length; d++) {
      const nx = cx + dirs[d].dx;
      const ny = cy + dirs[d].dy;
      if (!inBounds(width, height, nx, ny)) continue;
      const ni = idx(width, nx, ny);
      const tile = tiles[ni];
      if (!isWalkableTile(tile, opts)) continue;

      const stepCost = tile === TILE.TRAP_SPIKE ? avoidSpikesCost : 1;
      const cand = dist[cur] + stepCost;
      if (cand < dist[ni]) {
        dist[ni] = cand;
        queue[tail % total] = ni;
        tail++;
      }
    }
  }

  return dist;
}
