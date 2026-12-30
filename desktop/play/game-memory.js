// Reads the running game's memory straight out of the emulator.
//
// The emulator has no call for this, but the game's RAM is a block inside the
// emulator's own memory. mGBA keeps the addresses of that block next to each
// other (bios, wram, iwram, rom), so finding the ROM leads to the RAM.
// Read only: nothing here writes to the game.

const EWRAM = 0x02000000;
const EWRAM_SIZE = 0x40000;

// The same addresses as mgba/radical-red-sync.lua
const SPECIES_TABLE_POINTER = 0x144;
const RR41_SPECIES_TABLE = 0x094042CC;
const PARTY_COUNT = 0x02024029;
const PARTY = 0x02024284;
const PARTY_SIZE = 100;
const TRAINER_POINTER = 0x0300500C; // the trainer ID is 10 bytes into this block
const FLAGS = 0x0203B174;           // flags 0x900 and up; they decide how abilities work
const FLAGS_SIZE = 0xEA;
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

  #inBattle(at) { return (this.heap()[at.wram + EWRAM_SIZE + (IN_BATTLE & 0x7FFF)] & 2) !== 0; }

  /** The addresses above only mean something in this game. */
  #isRadicalRed(at) {
    return new DataView(this.heap().buffer).getUint32(at.rom + SPECIES_TABLE_POINTER, true) === RR41_SPECIES_TABLE;
  }

  /** Whether a battle is on. Cheap enough to ask often. */
  get inBattle() {
    const at = this.#located();
    return at !== null && this.#isRadicalRed(at) && this.#inBattle(at);
  }

  /** Same shape as the Lua script's /box answer; decoded by lib/mgba/decode.ts. */
  snapshot() {
    const at = this.#located();
    if (!at) return { ok: false, error: 'no-game' };
    const heap = this.heap();
    if (!this.#isRadicalRed(at)) return { ok: false, error: 'wrong-game' };
    const read = (address, size) => heap.slice(at.wram + address - EWRAM, at.wram + address - EWRAM + size);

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
    if (this.#inBattle(at)) {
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
    const block = new DataView(heap.buffer).getUint32(at.wram + EWRAM_SIZE + (TRAINER_POINTER & 0x7FFF), true);
    const inRam = block >= EWRAM && block + 14 <= EWRAM + EWRAM_SIZE;
    return { ok: true, party, boxes, ...(battle ? { battle } : {}), ...(inRam ? { trainer: hex(read(block + 10, 4)), flags: hex(read(FLAGS, FLAGS_SIZE)) } : {}) };
  }
}
