/**
 * Deterministic Seeded PRNG (xmur3 + Mulberry32).
 * Zero Math.random() calls inside gameplay or generation.
 */

export function hashSeed(input) {
  const str = String(input ?? 'SHATTERED-DEPTHS');
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

export function getDailySeed(date = new Date()) {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `DAILY-${y}-${m}-${d}`;
}

export function createRng(seedInput = 'SHATTERED-2026', explicitState = null) {
  const seedStr = String(seedInput);
  let state = explicitState !== null ? (explicitState >>> 0) : hashSeed(seedStr);
  if (state === 0) state = 0x9e3779b9;

  function nextUint32() {
    let t = (state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }

  function next() {
    return nextUint32() / 4294967296;
  }

  function int(min, max) {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    if (hi <= lo) return lo;
    return lo + Math.floor(next() * (hi - lo + 1));
  }

  function float(min = 0, max = 1) {
    return min + next() * (max - min);
  }

  function chance(prob) {
    if (prob <= 0) return false;
    if (prob >= 1) return true;
    return next() < prob;
  }

  function pick(list) {
    if (!list || list.length === 0) return undefined;
    return list[Math.floor(next() * list.length)];
  }

  function weightedPick(entries) {
    if (!entries || entries.length === 0) return undefined;
    let total = 0;
    for (const e of entries) total += Math.max(0, e.weight ?? 1);
    if (total <= 0) return entries[0].item ?? entries[0];
    let r = next() * total;
    for (const e of entries) {
      r -= Math.max(0, e.weight ?? 1);
      if (r <= 0) return e.item !== undefined ? e.item : e;
    }
    const last = entries[entries.length - 1];
    return last.item !== undefined ? last.item : last;
  }

  function shuffle(array) {
    const copy = array.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  return {
    seedStr,
    nextUint32,
    next,
    int,
    float,
    chance,
    pick,
    weightedPick,
    shuffle,
    getState: () => state >>> 0,
    setState: (s) => {
      state = (s >>> 0) || 1;
    },
    fork: (salt) => createRng(`${seedStr}:${salt}:${nextUint32()}`),
  };
}
