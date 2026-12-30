// What both games' records have in common.

export const NATURES = [
  'Hardy','Lonely','Brave','Adamant','Naughty',
  'Bold','Docile','Relaxed','Impish','Lax',
  'Timid','Hasty','Serious','Jolly','Naive',
  'Modest','Mild','Quiet','Bashful','Rash',
  'Calm','Gentle','Sassy','Careful','Quirky',
];

export function toBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

export const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
export const u32 = (b: Uint8Array, o: number) => (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0;

/** Total experience needed for a level, by the ROM's growth-rate ID. */
function expForLevel(growth: number, n: number): number {
  if (n <= 1) return 0;
  const cube = n * n * n;
  switch (growth) {
    case 1: // Erratic
      if (n <= 50) return Math.floor(cube * (100 - n) / 50);
      if (n <= 68) return Math.floor(cube * (150 - n) / 100);
      if (n <= 98) return Math.floor(cube * Math.floor((1911 - 10 * n) / 3) / 500);
      return Math.floor(cube * (160 - n) / 100);
    case 2: // Fluctuating
      if (n <= 15) return Math.floor(cube * (Math.floor((n + 1) / 3) + 24) / 50);
      if (n <= 36) return Math.floor(cube * (n + 14) / 50);
      return Math.floor(cube * (Math.floor(n / 2) + 32) / 50);
    case 3: return Math.floor(6 * cube / 5) - 15 * n * n + 100 * n - 140; // Medium slow
    case 4: return Math.floor(4 * cube / 5);                              // Fast
    case 5: return Math.floor(5 * cube / 4);                              // Slow
    default: return cube;                                                 // Medium fast
  }
}

export function levelFromExp(growth: number, exp: number): number {
  let level = 1;
  while (level < 100 && exp >= expForLevel(growth, level + 1)) level++;
  return level;
}
