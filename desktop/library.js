// Where REDex keeps things. All of it is in one folder: ROMs, saves, and the
// settings and calculator data. Beside the portable .exe that folder is "REDex",
// so both can be moved together. The installed version uses %APPDATA%\REDex,
// because an update replaces everything next to the program itself.
const { createHash } = require('crypto');
const fs   = require('fs');
const path = require('path');

// The code in the ROM's header is that of the game each one was made from. The
// pointer to the species table is only right in the versions the calculator knows.
const GAMES = {
  'radical-red':      { name: 'Radical Red',      code: 'BPRE', pointer: 0x144, table: 0x094042CC },
  'emerald-imperium': { name: 'Emerald Imperium', code: 'BPEE', pointer: 0x1BC, table: 0x08D5D9D8 },
};
const MAX_ROM_BYTES = 32 * 1024 * 1024;
const MAX_SAVE_BYTES = 256 * 1024;

const codeOf = rom => rom.toString('latin1', 0xAC, 0xB0);
const inFolder = (dir, file) => path.dirname(path.resolve(file)).toLowerCase() === path.resolve(dir).toLowerCase();

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', data);
  fs.renameSync(file + '.tmp', file);
}

// ─── The folder ──────────────────────────────────────────────────────────────

/** The app was called Radical Red Companion before: a folder from then is renamed. */
function installedFolder(appData) {
  const folder = path.join(appData, 'REDex');
  const old    = path.join(appData, 'Radical Red Companion');
  if (!fs.existsSync(old) || fs.existsSync(path.join(folder, 'config.json'))) return folder;
  try {
    if (fs.existsSync(folder)) fs.rmdirSync(folder);   // only works on an empty one
    fs.renameSync(old, folder);
    return folder;
  } catch {
    return old;   // in use, perhaps by an older copy of the app: try again next time
  }
}

/** Copies what an earlier version kept in AppData: saves, settings, calculator and saved states. */
function copyInstalled(from, home) {
  const part = `${home}.new`;
  fs.rmSync(part, { recursive: true, force: true });   // left by a copy that was cut short
  try {
    fs.mkdirSync(path.join(part, 'Data'), { recursive: true });
    const copy = (name, to) => {
      const source = path.join(from, name);
      // LOCK files belong to whichever app has the data open
      if (fs.existsSync(source)) fs.cpSync(source, path.join(part, to), { recursive: true, filter: file => path.basename(file) !== 'LOCK' });
    };
    copy('saves', 'saves');
    copy('ROMs', 'ROMs');
    copy('Local Storage', 'Data/Local Storage');
    copy('IndexedDB', 'Data/IndexedDB');
    copy('config.json', 'Data/config.json');
    fs.renameSync(part, home);   // all of it or nothing
  } catch (error) {
    fs.rmSync(part, { recursive: true, force: true });
    throw error;
  }
}

/**
 * The folder with ROMs and saves (`home`) and the one for everything else (`data`).
 * @param portableDir folder of the portable .exe, if this is that version
 */
function findFolders(appData, portableDir) {
  if (portableDir) {
    const home = path.join(portableDir, 'REDex'), data = path.join(home, 'Data');
    try {
      if (!fs.existsSync(home)) {
        const installed = installedFolder(appData);
        if (fs.existsSync(path.join(installed, 'config.json'))) copyInstalled(installed, home);
      }
      fs.mkdirSync(data, { recursive: true });
      const probe = path.join(data, 'write-test');
      fs.writeFileSync(probe, '');
      fs.rmSync(probe);
      return { home, data };
    } catch { /* a read-only place, or the old data is in use: use AppData this time */ }
  }
  const home = installedFolder(appData);
  return { home, data: home };
}

// ─── ROMs and saves ──────────────────────────────────────────────────────────
// A ROM chosen anywhere is copied into ROMs, and a ROM put there by hand is found.
// The player's own files are only ever read. Each ROM has its own save in saves.

class Library {
  constructor({ home, data }) {
    this.roms   = path.join(home, 'ROMs');
    this.saves  = path.join(home, 'saves');
    this.config = path.join(data, 'config.json');
  }

  /** Makes the folders, and brings in the ROMs an earlier version only remembered the place of. */
  prepare() {
    for (const dir of [this.roms, this.saves]) fs.mkdirSync(dir, { recursive: true });
    for (const [id, file] of Object.entries(this.#remembered())) {
      if (!path.isAbsolute(file) || !fs.existsSync(file)) continue;
      try { this.#remember(id, this.#bringIn(id, file)); } catch { /* it is asked for when the game is opened */ }
    }
  }

  #readConfig() {
    try { return JSON.parse(fs.readFileSync(this.config, 'utf8')); } catch { return {}; }
  }

  /** What is remembered for each game: a file name in ROMs, or a full path from an earlier version. */
  #remembered() {
    const { roms, lastRom } = this.#readConfig();
    if (roms) return roms;
    // The first versions only remembered the last ROM, whichever game it was
    try {
      const code = codeOf(fs.readFileSync(lastRom));
      const id   = Object.keys(GAMES).find(key => GAMES[key].code === code);
      return id ? { [id]: lastRom } : {};
    } catch { return {}; }
  }

  #remember(id, file) {
    writeAtomic(this.config, JSON.stringify({ ...this.#readConfig(), roms: { ...this.#remembered(), [id]: file } }));
  }

  /** ROMs in the folder that are surely this game, by their contents. */
  #found(id) {
    const { code, pointer, table } = GAMES[id];
    return fs.readdirSync(this.roms).filter(name => {
      if (!/\.gba$/i.test(name)) return false;
      const head = Buffer.alloc(0x200);
      try {
        const file = fs.openSync(path.join(this.roms, name), 'r');
        try { fs.readSync(file, head, 0, head.length, 0); } finally { fs.closeSync(file); }
      } catch { return false; }
      return codeOf(head) === code && head.readUInt32LE(pointer) === table;
    });
  }

  /** The ROM to start for a game, or null when the player has to choose one. */
  romFor(id) {
    const known = this.#remembered()[id];
    if (known) {
      const file = path.resolve(this.roms, known);   // a full path stays as it is
      if (fs.existsSync(file)) return file;
    }
    if (!fs.existsSync(this.roms)) return null;
    const found = this.#found(id);
    return found.length === 1 ? path.join(this.roms, found[0]) : null;
  }

  #check(id, file) {
    if (fs.statSync(file).size > MAX_ROM_BYTES) throw new Error('That file is too big to be a GBA game.');
    const rom = fs.readFileSync(file);
    if (rom[0xB2] !== 0x96) throw new Error('That file is not a GBA game.');
    const other = Object.keys(GAMES).find(key => key !== id && GAMES[key].code === codeOf(rom));
    if (other) throw new Error(`That ROM is for ${GAMES[other].name}, not ${GAMES[id].name}.`);
    return rom;
  }

  /** Copies a ROM into the folder, with the save this app already had for it. Gives its name there. */
  #bringIn(id, file) {
    if (inFolder(this.roms, file)) return path.basename(file);
    const rom = this.#check(id, file);
    const { name, ext } = path.parse(file);
    let to = name + ext, before = null;
    for (let n = 2; fs.existsSync(path.join(this.roms, to)); n++) {
      const there = fs.readFileSync(path.join(this.roms, to));
      if (there.equals(rom)) break;
      // Another version of the same file, such as one patched again: its save goes on
      if (codeOf(there) === codeOf(rom)) before = this.savePath(to);
      to = `${name} (${n})${ext}`;
    }
    if (!fs.existsSync(path.join(this.roms, to))) writeAtomic(path.join(this.roms, to), rom);

    const save = this.savePath(to);
    if (!fs.existsSync(save)) {
      const known = this.#remembered()[id] ?? '';
      const moved = path.isAbsolute(known) && path.basename(known).toLowerCase() === path.basename(file).toLowerCase();
      const earlier = [this.#oldSavePath(file), moved && this.#oldSavePath(known), before].find(old => old && fs.existsSync(old));
      if (earlier) writeAtomic(save, fs.readFileSync(earlier));
      else this.#importOwn(file, save);
    }
    return to;
  }

  savePath(romName) { return path.join(this.saves, `${path.parse(romName).name}.sav`); }

  /** Earlier versions named a save after the whole path of its ROM. */
  #oldSavePath(romPath) {
    const id = createHash('sha1').update(path.resolve(romPath).toLowerCase()).digest('hex').slice(0, 8);
    return path.join(this.saves, `${path.parse(romPath).name}-${id}.sav`);
  }

  /** Copies the save next to a ROM, if there is one. */
  #importOwn(romPath, save) {
    const { dir, name } = path.parse(romPath);
    const own = path.join(dir, `${name}.sav`);
    if (!fs.existsSync(own) || fs.statSync(own).size > MAX_SAVE_BYTES) return false;
    writeAtomic(save, fs.readFileSync(own));
    return true;
  }

  /** Opens a ROM from anywhere, and remembers it for its game. */
  open(id, file) {
    this.#check(id, file);
    const had  = new Set(fs.readdirSync(this.saves).map(name => name.toLowerCase()));
    const name = this.#bringIn(id, file);
    const savePath = this.savePath(name);
    if (!fs.existsSync(savePath)) this.#importOwn(path.join(this.roms, name), savePath);
    this.#remember(id, name);
    const exists = fs.existsSync(savePath);
    return {
      id, name: path.parse(name).name, savePath,
      rom: fs.readFileSync(path.join(this.roms, name)), save: exists ? fs.readFileSync(savePath) : null,
      importedSave: exists && !had.has(path.basename(savePath).toLowerCase()),
    };
  }
}

module.exports = { GAMES, MAX_SAVE_BYTES, Library, findFolders, writeAtomic };
