// Reads the running game's memory straight out of the emulator.
//
// The emulator has no call for this, but the game's RAM is a block inside the
// emulator's own memory. mGBA keeps the addresses of that block next to each
// other (bios, wram, iwram, rom), so finding the ROM leads to the RAM.
// Read only: nothing here writes to the game.

const EWRAM = 0x02000000;
const EWRAM_SIZE = 0x40000;

// ─── Radical Red 4.1: the same addresses as mgba/radical-red-sync.lua ─────────

const PARTY_COUNT = 0x02024029;
const PARTY = 0x02024284;
const PARTY_SIZE = 100;
const TRAINER_POINTER = 0x0300500C; // the trainer ID is 10 bytes into this block
const FLAGS = 0x0203B174;           // flags 0x900 and up; they decide how abilities work
const FLAGS_SIZE = 0xEA;
const PROGRESS_POINTER = 0x03005008; // the flags below 0x900, badges among them, are 0xEE0 bytes into this block
const PROGRESS = 0xEE0;
const PROGRESS_SIZE = 0x120;
const STARTER = 0x1000 + 2 * 0x31;   // variable 0x4031, in the same block
const IN_BATTLE = 0x03003529;         // bit 1
const BATTLE_TYPE = 0x02022B4C;       // bit 0: double battle, bit 3: against a trainer
const OPPONENT = 0x020386AE;          // the trainer's number
const ON_FIELD = 0x02023BCE;          // party positions of the four battlers
const BATTLERS = 0x02023BE4;          // the four Pokémon on the field, with live HP, boosts and so on
const BATTLERS_SIZE = 4 * 88;
const WEATHER = 0x02023F1C;
const SIDES = 0x02023DDE;             // two bytes per side: Reflect, Light Screen
const ENGINE_POINTER = 0x0203E038;    // the engine's own battle data
const TRICK_ROOM = 3, TAILWIND = 0x13; // turns left in that data; Tailwind has one per side
const TERRAIN = 0x0203E028;
const BATTLE_EFFECT = 0x0203B5A6;     // game variable 0x5119; 12 is a permanent Trick Room
const ENEMY_PARTY = 0x0202402C;
const BOX_MON_SIZE = 58;
const BOX_SLOTS = 30;
const BOX_BYTES = BOX_MON_SIZE * BOX_SLOTS;
const BOXES = [
  ...Array.from({ length: 19 }, (_, i) => 0x02029318 + i * BOX_BYTES),
  ...Array.from({ length: 3 }, (_, i) => 0x0203CB44 + i * BOX_BYTES),
  ...Array.from({ length: 2 }, (_, i) => 0x02027434 + i * BOX_BYTES),
  0x02024638,
];

// ─── Emerald Imperium 1.3.1 (pokeemerald-expansion 1.10.0) ────────────────────

const EI = {
  partyCount: 0x020375F5, party: 0x020375F8, enemyParty: 0x02037850,
  storage: 0x03006220,       // points to the PC: a word, then 14 boxes of 30 records
  saveBlock1: 0x03006218, flags: 0x19C4 + (0x260 >> 3), flagsSize: 24,   // from flag 0x260: the modes chosen for the run
  difficulty: 0x1AF0 + 2 * 0xDC,   // variable 0x40DC
  progress: 0x19C4,          // flags 0 to 0x8FF, badges among them
  starter: 0x1AF0 + 2 * 0x23,      // variable 0x4023
  saveBlock2: 0x0300621C, trainer: 10,
  boxMonSize: 80, boxMons: 14 * 30,
  inBattle: 0x03004651,      // bit 1
  battleType: 0x020002C0,
  opponent: 0x020008DA,
  onField: 0x02000348, battlers: 0x02000360, battlersSize: 4 * 96,
  weather: 0x02000754, field: 0x02000874, sides: 0x0200058C,
};
// Battle facilities number their trainers separately (Battle Frontier, Trainer Hill,
// secret bases and e-Reader), so those numbers say nothing about the ordinary list
const EI_FACILITY = 0x0C3F0900, UNLISTED = 0xFFFF;

// ─── Which game is running ────────────────────────────────────────────────────

// The address of each game's species table, as its ROM header gives it
const GAMES = [
  { id: 'radical-red', header: 0x144, table: 0x094042CC, inBattle: IN_BATTLE },
  { id: 'emerald-imperium', header: 0x1BC, table: 0x08D5D9D8, inBattle: EI.inBattle },
];

const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

export class GameMemory {
  /** @param heap returns the emulator's current memory as a Uint8Array */
  constructor(heap) {
    this.heap = heap;
    this.at = null;
  }

  /** Find the game again, e.g. after loading another one. */
  reset() { this.at = null; }

  #find() {
    const heap = this.heap();
    const words = new Uint32Array(heap.buffer, 0, heap.byteLength >> 2);
    for (let i = 1; i + 2 < words.length; i++) {
      const wram = words[i];
      // wram and iwram are one allocation, and the ROM pointer follows them
      if (!wram || wram & 3 || words[i + 1] !== wram + EWRAM_SIZE) continue;
      const rom = words[i + 2];
      if (!rom || rom & 3 || rom + 0x200 > heap.byteLength || wram + EWRAM_SIZE > heap.byteLength) continue;
      if (heap[rom + 0xB2] !== 0x96) continue; // every GBA cartridge has this byte
      return { wram, rom, pointers: i };
    }
    return null;
  }

  #located() {
    const words = () => new Uint32Array(this.heap().buffer);
    if (this.at) {
      const w = words();
      if (w[this.at.pointers] === this.at.wram && w[this.at.pointers + 2] === this.at.rom) return this.at;
    }
    this.at = this.#find();
    return this.at;
  }

  #inBattle(at, game) { return (this.heap()[at.wram + EWRAM_SIZE + (game.inBattle & 0x7FFF)] & 2) !== 0; }

  /** The addresses above only mean something in the exact versions they come from. */
  #game(at) {
    const heap = new DataView(this.heap().buffer);
    return GAMES.find(game => heap.getUint32(at.rom + game.header, true) === game.table);
  }

  /** Whether a battle is on. Cheap enough to ask often. */
  get inBattle() {
    const at = this.#located();
    const game = at && this.#game(at);
    return !!game && this.#inBattle(at, game);
  }

  /** Same shape as the Lua script's /box answer; decoded by lib/mgba/decode.ts. */
  snapshot() {
    const at = this.#located();
    if (!at) return { ok: false, error: 'no-game' };
    const heap = this.heap();
    const game = this.#game(at);
    if (!game) return { ok: false, error: 'wrong-game' };
    const read = (address, size) => heap.slice(at.wram + address - EWRAM, at.wram + address - EWRAM + size);
    const inBattle = this.#inBattle(at, game);
    if (game.id === 'emerald-imperium') {
      // The two RAM blocks follow each other, so the second starts at EWRAM_SIZE
      const word = address => new DataView(heap.buffer).getUint32(at.wram + EWRAM_SIZE + (address & 0x7FFF), true);
      return imperiumSnapshot(read, word, inBattle);
    }

    const count = read(PARTY_COUNT, 1)[0];
    const party = [];
    if (count <= 6) for (let i = 0; i < count; i++) party.push(hex(read(PARTY + i * PARTY_SIZE, PARTY_SIZE)));
    const boxes = [];
    // Before a save is loaded the party is empty and box memory means nothing
    if (party.length) {
      for (const address of BOXES) {
        const box = read(address, BOX_BYTES);
        for (let s = 0; s < BOX_SLOTS; s++) {
          const mon = box.subarray(s * BOX_MON_SIZE, (s + 1) * BOX_MON_SIZE);
          if (mon[28] | mon[29]) boxes.push(hex(mon));
        }
      }
    }
    // The current battle, if any. Trainer 0 is a wild Pokémon.
    let battle;
    if (inBattle) {
      const enemies = [];
      for (let i = 0; i < 6; i++) {
        const mon = read(ENEMY_PARTY + i * PARTY_SIZE, PARTY_SIZE);
        if (mon[32] | mon[33]) enemies.push(hex(mon));
      }
      const [low, high] = read(OPPONENT, 2);
      const type = read(BATTLE_TYPE, 1)[0];
      const engine = new DataView(read(ENGINE_POINTER, 4).buffer).getUint32(0, true);
      const hasEngine = engine >= EWRAM && engine + TAILWIND + 2 <= EWRAM + EWRAM_SIZE;
      battle = {
        trainer: type & 8 ? low | high << 8 : 0, double: (type & 1) === 1, active: read(ON_FIELD + 2, 1)[0], party: enemies,
        slots: hex(read(ON_FIELD, 8)), mons: hex(read(BATTLERS, BATTLERS_SIZE)), weather: hex(read(WEATHER, 2)), sides: hex(read(SIDES, 4)),
        terrain: read(TERRAIN, 1)[0], tailwind: hasEngine ? hex(read(engine + TAILWIND, 2)) : '0000',
        trickRoom: (hasEngine && read(engine + TRICK_ROOM, 1)[0] > 0) || read(BATTLE_EFFECT, 1)[0] === 12,
      };
    }
    // The two RAM blocks follow each other, so the second starts at EWRAM_SIZE
    const word = address => new DataView(heap.buffer).getUint32(at.wram + EWRAM_SIZE + (address & 0x7FFF), true);
    const inRam = (address, size) => address >= EWRAM && address + size <= EWRAM + EWRAM_SIZE;
    const trainer = word(TRAINER_POINTER) + 10, progress = word(PROGRESS_POINTER) + PROGRESS, starter = word(PROGRESS_POINTER) + STARTER;
    return { ok: true, party, boxes, ...(battle ? { battle } : {}), ...(inRam(trainer, 4) ? { trainer: hex(read(trainer, 4)), flags: hex(read(FLAGS, FLAGS_SIZE)) } : {}),
      ...(inRam(progress, PROGRESS_SIZE) ? { progress: hex(read(progress, PROGRESS_SIZE)), starter: read(starter, 1)[0] } : {}) };
  }
}

/** `read` gives bytes of the first RAM block, `word` a number from the second. */
function imperiumSnapshot(read, word, inBattle) {
  const number = (address, size) => read(address, size).reduceRight((sum, byte) => sum * 256 + byte, 0);
  const count = number(EI.partyCount, 1);
  const party = [];
  if (count <= 6) for (let i = 0; i < count; i++) party.push(hex(read(EI.party + i * PARTY_SIZE, PARTY_SIZE)));

  const inRam = (at, size) => at >= EWRAM && at + size <= EWRAM + EWRAM_SIZE;
  const boxes = [], storage = word(EI.storage) + 4, size = EI.boxMons * EI.boxMonSize;
  // Before a save is loaded the party is empty and box memory means nothing
  if (party.length && inRam(storage, size)) {
    const all = read(storage, size);
    for (let at = 0; at < size; at += EI.boxMonSize) if (all[at + 0x13] & 2) boxes.push(hex(all.subarray(at, at + EI.boxMonSize)));
  }

  let battle;
  if (inBattle) {
    const enemies = [];
    for (let i = 0; i < 6; i++) {
      const mon = read(EI.enemyParty + i * PARTY_SIZE, PARTY_SIZE);
      if (mon[0x13] & 2) enemies.push(hex(mon));
    }
    const type = number(EI.battleType, 4);
    battle = {
      trainer: !(type & 8) ? 0 : type & EI_FACILITY ? UNLISTED : number(EI.opponent, 2),
      double: (type & 1) === 1, active: number(EI.onField + 2, 1), party: enemies,
      slots: hex(read(EI.onField, 8)), mons: hex(read(EI.battlers, EI.battlersSize)),
      weather: hex(read(EI.weather, 2)), field: hex(read(EI.field, 4)), sides: hex(read(EI.sides, 8)),
    };
  }
  const trainer = word(EI.saveBlock2) + EI.trainer, flags = word(EI.saveBlock1) + EI.flags, progress = word(EI.saveBlock1) + EI.progress;
  return {
    ok: true, game: 'emerald-imperium', party, boxes, ...(battle ? { battle } : {}),
    ...(inRam(trainer, 4) && inRam(flags, EI.flagsSize) ? { trainer: hex(read(trainer, 4)), flags: hex(read(flags, EI.flagsSize)), difficulty: number(word(EI.saveBlock1) + EI.difficulty, 2) } : {}),
    ...(inRam(progress, PROGRESS_SIZE) ? { progress: hex(read(progress, PROGRESS_SIZE)), starter: number(word(EI.saveBlock1) + EI.starter, 1) } : {}),
  };
}
