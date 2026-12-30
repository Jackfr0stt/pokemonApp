// Desktop app: the game on one side, the calculator on the other. Fully offline.
const { app, BrowserWindow, dialog, ipcMain, Menu, protocol, session, shell } = require('electron');
const { createHash } = require('crypto');
const fs   = require('fs');
const path = require('path');

const ORIGIN = 'app://local';
const APP_DIR = path.join(__dirname, 'web');   // the Expo web export
const DIRS = {
  play: path.join(__dirname, 'play'),
  mgba: path.join(__dirname, 'node_modules/@thenick775/mgba-wasm/dist'),
  'icon.png': path.join(__dirname, 'icon.png'),
};
// The code in the ROM's header is that of the game each one was made from
const GAMES = {
  'radical-red':      { name: 'Radical Red',      code: 'BPRE' },
  'emerald-imperium': { name: 'Emerald Imperium', code: 'BPEE' },
};
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.png': 'image/png', '.gif': 'image/gif', '.ttf': 'font/ttf', '.ico': 'image/x-icon',
};
const MAX_ROM_BYTES = 32 * 1024 * 1024;
const MAX_SAVE_BYTES = 256 * 1024;

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

/**
 * Where saves and settings are. The app was called Radical Red Companion before,
 * so a folder from then is renamed, with everything in it.
 */
function dataFolder() {
  const folder = path.join(app.getPath('appData'), 'REDex');
  const old    = path.join(app.getPath('appData'), 'Radical Red Companion');
  if (!fs.existsSync(old) || fs.existsSync(path.join(folder, 'config.json'))) return folder;
  try {
    if (fs.existsSync(folder)) fs.rmdirSync(folder);   // only works on an empty one
    fs.renameSync(old, folder);
    return folder;
  } catch {
    return old;   // in use, perhaps by an older copy of the app: try again next time
  }
}
if (!app.commandLine.hasSwitch('user-data-dir')) app.setPath('userData', dataFolder());

// ─── Files inside the app ────────────────────────────────────────────────────

function fileFor(url) {
  const parts = decodeURIComponent(new URL(url).pathname).split('/').filter(Boolean);
  const dir   = Object.hasOwn(DIRS, parts[0] ?? '') ? DIRS[parts.shift()] : APP_DIR;
  const file  = path.join(dir, ...parts);
  if (file !== dir && !file.startsWith(dir + path.sep)) return null;
  if (fs.existsSync(file) && fs.statSync(file).isFile()) return file;
  // App screens such as /calc are all the same page
  return dir === APP_DIR && path.extname(file) ? null : path.join(dir, 'index.html');
}

async function serve(request) {
  try {
    const file = fileFor(request.url);
    if (!file) return new Response('Not found', { status: 404 });
    return new Response(await fs.promises.readFile(file), {
      headers: {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        // The emulator uses threads, which are only allowed on isolated pages
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

// ─── ROMs and saves ──────────────────────────────────────────────────────────
// The player's own save is copied once and never written to. The app then keeps
// its own save per ROM file, plus a backup from the start of each session.

const savesDir   = () => path.join(app.getPath('userData'), 'saves');
const configPath = () => path.join(app.getPath('userData'), 'config.json');

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configPath(), 'utf8')); } catch { return {}; }
}

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file + '.tmp', data);
  fs.renameSync(file + '.tmp', file);
}

let game = null;              // { name, savePath }
const backedUp = new Set();   // saves already backed up in this session

const codeOf = rom => rom.toString('latin1', 0xAC, 0xB0);

/** The ROM file of each game, by game id. */
function knownRoms() {
  const { roms, lastRom } = readConfig();
  if (roms) return roms;
  // Older versions only remembered the last ROM, whichever game it was
  try {
    const code = codeOf(fs.readFileSync(lastRom));
    const id   = Object.keys(GAMES).find(key => GAMES[key].code === code);
    return id ? { [id]: lastRom } : {};
  } catch { return {}; }
}
const rememberRoms = roms => writeAtomic(configPath(), JSON.stringify({ ...readConfig(), roms }));

function savePathFor(romPath) {
  const id = createHash('sha1').update(path.resolve(romPath).toLowerCase()).digest('hex').slice(0, 8);
  return path.join(savesDir(), `${path.parse(romPath).name}-${id}.sav`);
}

function openRom(id, romPath) {
  const size = fs.statSync(romPath).size;
  if (size > MAX_ROM_BYTES) throw new Error('That file is too big to be a GBA game.');
  const rom = fs.readFileSync(romPath);
  if (rom[0xB2] !== 0x96) throw new Error('That file is not a GBA game.');
  const other = Object.keys(GAMES).find(key => key !== id && GAMES[key].code === codeOf(rom));
  if (other) throw new Error(`That ROM is for ${GAMES[other].name}, not ${GAMES[id].name}.`);

  const savePath = savePathFor(romPath);
  let importedFrom = null;
  if (!fs.existsSync(savePath)) {
    const { dir, name } = path.parse(romPath);
    const own = path.join(dir, `${name}.sav`);
    if (fs.existsSync(own) && fs.statSync(own).size <= MAX_SAVE_BYTES) {
      writeAtomic(savePath, fs.readFileSync(own));
      importedFrom = own;
    }
  }
  game = { name: path.parse(romPath).name, savePath };
  rememberRoms({ ...knownRoms(), [id]: romPath });
  return { id, name: game.name, savePath, rom, save: fs.existsSync(savePath) ? fs.readFileSync(savePath) : null, importedFrom };
}

function backUp() {
  if (backedUp.has(game.savePath) || !fs.existsSync(game.savePath)) return;
  fs.copyFileSync(game.savePath, game.savePath.replace(/\.sav$/, '.backup.sav'));
  backedUp.add(game.savePath);
}

function handle(channel, fn) {
  ipcMain.handle(channel, (event, ...args) => {
    if (!event.senderFrame?.url.startsWith(`${ORIGIN}/play/`)) throw new Error('Not allowed');
    return fn(BrowserWindow.fromWebContents(event.sender), ...args);
  });
}

async function askForRom(win, id) {
  const roms = knownRoms();
  const { filePaths } = await dialog.showOpenDialog(win, {
    title: `Open your ${GAMES[id].name} ROM`,
    defaultPath: roms[id] ?? Object.values(roms)[0],
    filters: [{ name: 'GBA games', extensions: ['gba'] }],
    properties: ['openFile'],
  });
  return filePaths[0] ? openRom(id, filePaths[0]) : null;
}

/** Which games already have a ROM. */
handle('ready-games', () => {
  const roms = knownRoms();
  return Object.keys(GAMES).filter(id => roms[id] && fs.existsSync(roms[id]));
});

/** Starts a game, asking for its ROM the first time or when `ask` is set. */
handle('open-game', async (win, id, ask) => {
  if (!Object.hasOwn(GAMES, id)) throw new Error('Unknown game.');
  const { [id]: known, ...others } = knownRoms();
  if (ask || !known || !fs.existsSync(known)) return askForRom(win, id);
  try {
    return openRom(id, known);
  } catch (error) {
    rememberRoms(others);   // ask for another file next time
    throw error;
  }
});

handle('import-save', async win => {
  if (!game) return null;
  const { filePaths } = await dialog.showOpenDialog(win, {
    title: 'Use another save',
    filters: [{ name: 'Saves', extensions: ['sav'] }],
    properties: ['openFile'],
  });
  if (!filePaths[0]) return null;
  if (fs.statSync(filePaths[0]).size > MAX_SAVE_BYTES) throw new Error('That file is not a GBA save.');
  const save = fs.readFileSync(filePaths[0]);
  backedUp.delete(game.savePath);
  backUp();
  writeAtomic(game.savePath, save);
  return save;
});

// The page names the save it means, so one game's save never lands in another's file
handle('write-save', (_win, savePath, data) => {
  if (!game || savePath !== game.savePath || !(data instanceof Uint8Array) || !data.length || data.length > MAX_SAVE_BYTES) return false;
  backUp();
  writeAtomic(game.savePath, data);
  return true;
});

// A save that was never written to: the game offers New Game. It has to be a file,
// because without one the save next to the ROM would be copied again.
const BLANK_SAVE = Buffer.alloc(128 * 1024, 0xFF);
const MAX_STATE_BYTES = 8 * 1024 * 1024;

/** Puts the save and saved state away under today's date and starts from a blank save. */
handle('new-run', (_win, savePath, state) => {
  if (!game || savePath !== game.savePath) throw new Error('That game is not open.');
  const when = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '.');
  const kept = savePath.replace(/\.sav$/, ` (run until ${when})`);
  if (fs.existsSync(savePath) && !fs.readFileSync(savePath).every(byte => byte === 0xFF)) {
    fs.copyFileSync(savePath, `${kept}.sav`, fs.constants.COPYFILE_EXCL);
  }
  if (state instanceof Uint8Array && state.length && state.length <= MAX_STATE_BYTES) writeAtomic(`${kept}.ss1`, state);
  writeAtomic(savePath, BLANK_SAVE);
  return BLANK_SAVE;
});

handle('show-saves', () => {
  fs.mkdirSync(savesDir(), { recursive: true });
  if (game && fs.existsSync(game.savePath)) shell.showItemInFolder(game.savePath);
  else shell.openPath(savesDir());
});

handle('fullscreen', win => win.setFullScreen(!win.isFullScreen()));

// ─── Window ──────────────────────────────────────────────────────────────────

function createWindow() {
  const win = new BrowserWindow({
    width: 1560, height: 900, minWidth: 900, minHeight: 560,
    backgroundColor: '#a3182b',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,              // keep playing behind other windows
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  // Here rather than in the page, so they also work while a panel has the keyboard
  win.webContents.on('before-input-event', (event, { type, key, isAutoRepeat }) => {
    if (type !== 'keyDown' || isAutoRepeat) return;
    if (key === 'F11') { event.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
    if (key === 'Escape' && win.isFullScreen()) win.setFullScreen(false);
  });

  // Poképaste links open in the normal browser; nothing else leaves the app
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://pokepast.es/')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => { if (!url.startsWith(ORIGIN)) event.preventDefault(); });

  // Give the page a moment to hand over the latest save before closing
  let closing = false;
  win.on('close', event => {
    if (closing) return;
    event.preventDefault();
    closing = true;
    const flush = win.webContents.executeJavaScript('window.flushSave?.()').catch(() => {});
    Promise.race([flush, new Promise(done => setTimeout(done, 2000))]).then(() => win.close());
  });

  win.loadURL(`${ORIGIN}/play/`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();   // two copies would write the same save
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(() => {
    protocol.handle('app', serve);
    session.defaultSession.webRequest.onBeforeRequest((details, done) =>
      done({ cancel: /^(https?|wss?|ftp):/i.test(details.url) }));
    Menu.setApplicationMenu(null);
    createWindow();
  });
  app.on('window-all-closed', () => app.quit());
}
