export const MAP_WIDTH = 44;
export const MAP_HEIGHT = 30;
export const MAX_VICTORY_FLOOR = 5;

export const TILE = Object.freeze({
  VOID: 0,
  WALL: 1,
  FLOOR: 2,
  DOOR: 3,
  LOCKED_DOOR: 4,
  STAIRS: 5,
  LAVA: 6,
  WATER: 7,
  TRAP_SPIKE: 8,
  SHRINE: 9,
  PILLAR: 10,
  TORCH_WALL: 11,
  EXIT_PORTAL: 12,
});

export const TILE_NAMES = Object.freeze({
  [TILE.VOID]: 'Void',
  [TILE.WALL]: 'Stone Wall',
  [TILE.FLOOR]: 'Stone Floor',
  [TILE.DOOR]: 'Archway Door',
  [TILE.LOCKED_DOOR]: 'Locked Vault Gate',
  [TILE.STAIRS]: 'Stairs Down',
  [TILE.LAVA]: 'Molten Chasm',
  [TILE.WATER]: 'Glowing Pool',
  [TILE.TRAP_SPIKE]: 'Runic Spike Trap',
  [TILE.SHRINE]: 'Ancient Shrine',
  [TILE.PILLAR]: 'Carved Pillar',
  [TILE.TORCH_WALL]: 'Wall Brazier',
  [TILE.EXIT_PORTAL]: 'Ascension Portal',
});

export const DIRS_4 = Object.freeze([
  { dx: 0, dy: -1, name: 'N' },
  { dx: 1, dy: 0, name: 'E' },
  { dx: 0, dy: 1, name: 'S' },
  { dx: -1, dy: 0, name: 'W' },
]);

export const DIRS_8 = Object.freeze([
  { dx: 0, dy: -1, name: 'N' },
  { dx: 1, dy: 0, name: 'E' },
  { dx: 0, dy: 1, name: 'S' },
  { dx: -1, dy: 0, name: 'W' },
  { dx: 1, dy: -1, name: 'NE' },
  { dx: 1, dy: 1, name: 'SE' },
  { dx: -1, dy: 1, name: 'SW' },
  { dx: -1, dy: -1, name: 'NW' },
]);

export const BIOMES = Object.freeze([
  {
    id: 'catacombs',
    name: 'Sunken Catacombs',
    subtitle: 'Damp ossuaries patrolled by restless dead',
    generator: 'bsp',
    palette: {
      wallTop: '#2c3347',
      wallFace: '#1c2030',
      floorA: '#171a26',
      floorB: '#1c2030',
      accent: '#6ee7ff',
      torchColor: [255, 178, 84],
      fogColor: '#090b12',
    },
  },
  {
    id: 'fungal_caverns',
    name: 'Bioluminescent Grotto',
    subtitle: 'Spore-choked caverns humming with toxic life',
    generator: 'cave',
    palette: {
      wallTop: '#233b3a',
      wallFace: '#152626',
      floorA: '#132022',
      floorB: '#172729',
      accent: '#4ade80',
      torchColor: [96, 245, 188],
      fogColor: '#070f11',
    },
  },
  {
    id: 'obsidian_forge',
    name: 'The Obsidian Forge',
    subtitle: 'Molten foundry guarded by the Iron Warden',
    generator: 'forge_boss',
    palette: {
      wallTop: '#42282c',
      wallFace: '#291619',
      floorA: '#1f1418',
      floorB: '#26181d',
      accent: '#fb923c',
      torchColor: [255, 122, 56],
      fogColor: '#10080a',
    },
  },
  {
    id: 'arcane_sanctum',
    name: 'Astral Reliquary',
    subtitle: 'Crystalline halls of warped geometry and void stalkers',
    generator: 'sanctum',
    palette: {
      wallTop: '#362c54',
      wallFace: '#211938',
      floorA: '#18142b',
      floorB: '#1f1a36',
      accent: '#c084fc',
      torchColor: [188, 132, 255],
      fogColor: '#0a0714',
    },
  },
  {
    id: 'abyssal_throne',
    name: 'Throne of Sovereign Ash',
    subtitle: 'Sanctum of Malakor, Sovereign of the Shattered Depths',
    generator: 'final_boss',
    palette: {
      wallTop: '#472235',
      wallFace: '#2b1220',
      floorA: '#1c1019',
      floorB: '#241421',
      accent: '#f43f5e',
      torchColor: [255, 92, 142],
      fogColor: '#0c050a',
    },
  },
]);

export function getBiomeForFloor(floorNum) {
  const idx = Math.max(0, (floorNum - 1) % BIOMES.length);
  return BIOMES[idx];
}
