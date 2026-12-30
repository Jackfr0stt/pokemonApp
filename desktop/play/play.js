import { GameMemory } from './game-memory.js';

const $ = id => document.getElementById(id);
const canvas = $('canvas');
const HOLD_SPEED = 3;
const SAVE_CHECK_MS = 2000;

// The emulator keeps its memory to itself, so note it when it is created
let emulatorMemory;
const RealMemory = WebAssembly.Memory;
WebAssembly.Memory = function (options) { return emulatorMemory = new RealMemory(options); };
WebAssembly.Memory.prototype = RealMemory.prototype;

// Controllers are handled below, with one known layout
const getGamepads = navigator.getGamepads.bind(navigator);
navigator.getGamepads = () => [];

let emulator, saveFile, lastSave, running = false, paused = false, speed = 1;
const memory = new GameMemory(() => new Uint8Array(emulatorMemory.buffer));

// Read by the pages beside the game (lib/mgba/embedded.ts)
window.embeddedGame = {
  get id() { return current?.id; },
  snapshot: () => running ? memory.snapshot() : { ok: false, error: 'no-game' },
};

let toastTimer;
function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 5000);
}
const friendly = error => String(error?.message ?? error).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

// ─── Loading and saving ──────────────────────────────────────────────────────

const NEEDS_GAME = ['pause', 'speed', 'save-state', 'load-state', 'import', 'main-menu', 'open-other'];
const setControls = on => { for (const id of NEEDS_GAME) $(id).disabled = !on; };

function loadIntoEmulator(name, rom, save) {
  if (running) emulator.quitGame();
  running = false;
  memory.reset();
  const { savePath } = emulator.filePaths();
  // Kept out of /data, which the browser would store a second copy of
  if (!emulator.FS.analyzePath('/rom').exists) emulator.FS.mkdir('/rom');
  if (rom) {
    for (const old of emulator.FS.readdir('/rom')) if (!old.startsWith('.')) emulator.FS.unlink(`/rom/${old}`);
    emulator.FS.writeFile(`/rom/${name}.gba`, rom);
  }
  saveFile = `${savePath}/${name}.sav`;
  if (save) emulator.FS.writeFile(saveFile, save);
  else if (emulator.FS.analyzePath(saveFile).exists) emulator.FS.unlink(saveFile);
  lastSave = save;
  if (!emulator.loadGame(`/rom/${name}.gba`, saveFile)) throw new Error('The emulator could not start that game.');

  running = true;
  emulator.setVolume($('volume').value / 100);
  applySpeed();
  play();
}

function play() {
  $('start').hidden = true;
  setControls(true);
  setPaused(false);
  canvas.focus();
}

let current = null;   // { id, name, savePath } of the game in the emulator
let opening = false;
async function open(id, ask = false) {
  if (opening) return;
  opening = true;
  try {
    await window.flushSave();
    const picked = await window.desktop.openGame(id, ask);
    if (!picked) return;
    const otherGame = current?.id !== id;
    current = { id, name: picked.name, savePath: picked.savePath };
    if (otherGame) reloadPanels();   // they show the game they were opened for
    loadIntoEmulator(picked.name, picked.rom, picked.save);
    if (picked.importedFrom) toast('Your save was copied. This app plays on the copy.');
  } catch (error) {
    if (running) toast(friendly(error)); else await showPicker(friendly(error));
  } finally { opening = false; }
}

// ─── Choosing a game ─────────────────────────────────────────────────────────

const halves = [...document.querySelectorAll('.half')];
const picking = () => !$('start').hidden && !halves[0].disabled;

function highlight(half) {
  $('pick').classList.toggle('choosing', !!half);
  for (const other of halves) other.classList.toggle('on', other === half);
}

async function showPicker(text = 'Choose a game') {
  current = null;
  setControls(false);
  const ready = await window.desktop.readyGames();
  for (const half of halves) {
    const { game } = half.dataset;
    half.querySelector('.note').textContent = ready.includes(game) ? '' : 'Choose your ROM';
    half.disabled = false;
  }
  $('message').textContent = text;
  $('start').hidden = false;
}

/** Closes the game and goes back to the logo, if the player is sure. */
function askToLeave() {
  const wasPaused = paused;
  setPaused(true);
  $('leave').returnValue = 'stay';
  $('leave').onclose = async () => {
    if ($('leave').returnValue === 'leave') {
      try {
        await window.flushSave();   // the last save made in the game itself
        emulator.quitGame();
        running = false;
        memory.reset();
        showPanel(null);
        return await showPicker();
      } catch (error) { toast(`Could not write your save: ${friendly(error)}`); }
    }
    setPaused(wasPaused);
    canvas.focus();
  };
  $('leave').showModal();
}

for (const half of halves) {
  half.onclick = () => open(half.dataset.game);
  half.onpointerover = half.onfocus = () => highlight(half);
  half.onpointerout = half.onblur = () => highlight(null);
}

/** Keyboard and controller: left and right choose, A or Enter starts. */
function pickWith(button) {
  const half = { Left: halves[0], Right: halves[1] }[button];
  if (half) { half.focus(); highlight(half); }
  else if (button === 'A' || button === 'Start') halves.find(h => h.classList.contains('on'))?.click();
}
addEventListener('keydown', event => {
  const button = { ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Start', Space: 'Start' }[event.code];
  if (!button || !picking() || event.repeat) return;
  if (event.target.closest?.('#bar, #menu')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  pickWith(button);
}, true);

const same = (a, b) => a && b && a.length === b.length && a.every((byte, i) => byte === b[i]);

/** Writes the game's save to disk if it changed. Also called when closing. */
window.flushSave = async () => {
  if (!running) return;
  const save = emulator.getSave();
  if (!save?.length || same(save, lastSave)) return;
  const copy = save.slice();
  if (await window.desktop.writeSave(current.savePath, copy)) lastSave = copy;
};
setInterval(() => window.flushSave().catch(error => toast(`Could not write your save: ${friendly(error)}`)), SAVE_CHECK_MS);

// ─── Controls ────────────────────────────────────────────────────────────────

const KEYS = {
  X: 'A', Z: 'B', A: 'L', S: 'R', Return: 'Start', Backspace: 'Select',
  Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right',
};

function setPaused(value) {
  paused = value;
  if (paused) emulator.pauseGame(); else emulator.resumeGame();
  const label = paused ? 'Resume' : 'Pause';
  $('pause').title = label;
  $('pause').setAttribute('aria-label', label);
  $('pause').querySelector('use').setAttribute('href', paused ? '#i-play' : '#i-pause');
}

const holding = new Set();   // what is holding fast-forward: 'key', 'pad'
function applySpeed() {
  if (running) emulator.setFastForwardMultiplier(holding.size ? Math.max(HOLD_SPEED, speed) : speed);
}
function hold(source, on) {
  if (holding.has(source) === on) return;
  if (on) holding.add(source); else holding.delete(source);
  applySpeed();
}

addEventListener('keydown', event => {
  if (event.code === 'Space' && event.target === canvas) { event.preventDefault(); hold('key', true); }
});
addEventListener('keyup', event => { if (event.code === 'Space') hold('key', false); });
addEventListener('blur', () => hold('key', false));

$('open-other').onclick = () => { $('menu').hidePopover(); open(current.id, true); };
$('main-menu').onclick = askToLeave;
// The emulator takes every key it sees, so the question keeps its own
for (const type of ['keydown', 'keypress', 'keyup']) $('leave').addEventListener(type, event => event.stopPropagation());
$('pause').onclick = () => { setPaused(!paused); canvas.focus(); };
$('speed').onchange = event => { speed = Number(event.target.value); applySpeed(); canvas.focus(); };
$('volume').oninput = event => emulator?.setVolume(event.target.value / 100);
$('volume').onchange = () => canvas.focus();
$('saves').onclick = () => { $('menu').hidePopover(); window.desktop.showSaves(); };
$('fullscreen').onclick = () => { window.desktop.fullscreen(); canvas.focus(); };
$('save-state').onclick = async () => {
  const ok = emulator.saveState(1);
  if (ok) await emulator.FSSync();
  toast(ok ? 'State saved.' : 'Could not save the state.');
  canvas.focus();
};
$('load-state').onclick = () => {
  if (!emulator.loadState(1)) toast('There is no saved state for this game yet.');
  canvas.focus();
};
$('import').onclick = async () => {
  $('menu').hidePopover();
  try {
    await window.flushSave();
    const save = await window.desktop.importSave();
    if (!save) return;
    loadIntoEmulator(current.name, null, save);
    toast('Now playing on a copy of that save. The previous one was backed up.');
  } catch (error) { toast(friendly(error)); }
};
canvas.onpointerdown = () => canvas.focus();

// Standard controller layout: A/B, bumpers, right trigger for speed
const PAD = { 0: 'A', 1: 'B', 4: 'L', 5: 'R', 8: 'Select', 9: 'Start', 12: 'Up', 13: 'Down', 14: 'Left', 15: 'Right' };
const RIGHT_TRIGGER = 7, STICK = 0.4;
let padDown = new Set();
function readPads() {
  const down = new Set();
  let fast = false;
  for (const pad of getGamepads()) {
    if (!pad) continue;
    for (const [button, name] of Object.entries(PAD)) if (pad.buttons[button]?.pressed) down.add(name);
    const [x = 0, y = 0] = pad.axes;
    if (x < -STICK) down.add('Left'); else if (x > STICK) down.add('Right');
    if (y < -STICK) down.add('Up'); else if (y > STICK) down.add('Down');
    fast ||= (pad.buttons[RIGHT_TRIGGER]?.value ?? 0) > 0.5;
  }
  if (picking()) {
    for (const name of down) if (!padDown.has(name)) pickWith(name);
    padDown = down;
  } else if (running) {
    for (const name of down) if (!padDown.has(name)) emulator.buttonPress(name);
    for (const name of padDown) if (!down.has(name)) emulator.buttonUnpress(name);
    padDown = down;
    hold('pad', fast);
  }
  requestAnimationFrame(readPads);
}

// ─── Layout ──────────────────────────────────────────────────────────────────

function fitScreen() {
  const { clientWidth, clientHeight } = $('screen');
  const width = Math.min(clientWidth, clientHeight * 1.5);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${width / 1.5}px`;
}
new ResizeObserver(fitScreen).observe($('screen'));

// ─── Panel beside the game ───────────────────────────────────────────────────
// Exploring leaves the whole window to the game. A fight opens the battle panel
// and closes it again, unless the player chose something else meanwhile.

const PANELS = {
  battle: { page: '/live', title: 'Battle', width: 32 },       // width in percent
  calc:   { page: '/calc', title: 'Calculator', width: 54 },
};
const MIN_WIDTH = 24, MAX_WIDTH = 70;
const BATTLE_CHECK_MS = 300;
const divider = $('divider'), side = $('side');
let shown = null, openedByFight = false;

function setWidth(percent) {
  side.style.width = `${percent}%`;
  // The page keeps its final width while the panel slides, so it does not rearrange
  if (percent) PANELS[shown].frame.style.width = `${innerWidth * percent / 100}px`;
}
const widthOf = view => Number(localStorage.getItem(`width-${view}`)) || PANELS[view].width;

function showPanel(view) {
  shown = view;
  openedByFight = false;
  for (const [name, panel] of Object.entries(PANELS)) {
    if (name === view && !panel.frame) {
      panel.frame = document.createElement('iframe');
      panel.frame.src = panel.page;
      panel.frame.title = panel.title;
      panel.frame.onload = () => {
        const page = panel.frame.contentWindow;
        page.document.documentElement.style.colorScheme = 'dark';   // for the scroll bars
        // The battle panel has nothing to type in, so the keys stay with the game
        if (name === 'battle') page.addEventListener('pointerup', () => setTimeout(() => canvas.focus()));
      };
      side.append(panel.frame);
    }
    panel.frame?.classList.toggle('shown', name === view);
    $(`toggle-${name}`).setAttribute('aria-pressed', String(name === view));
  }
  side.inert = !view;
  document.body.classList.toggle('panel-open', !!view);
  setWidth(view ? widthOf(view) : 0);
}
/** Starts the pages again, for the game that was just chosen. */
function reloadPanels() {
  for (const panel of Object.values(PANELS)) { panel.frame?.remove(); panel.frame = null; }
  if (shown) showPanel(shown);
}
addEventListener('resize', () => { if (shown) setWidth(widthOf(shown)); });

for (const view of Object.keys(PANELS)) {
  $(`toggle-${view}`).onclick = () => { showPanel(shown === view ? null : view); canvas.focus(); };
}
$('auto').checked = localStorage.getItem('auto') !== 'off';
$('auto').onchange = event => localStorage.setItem('auto', event.target.checked ? 'on' : 'off');

let fighting = false;
setInterval(() => {
  const now = running && memory.inBattle;
  if (now === fighting) return;
  fighting = now;
  if (now && !shown && $('auto').checked) { showPanel('battle'); openedByFight = true; }
  else if (!now && openedByFight) showPanel(null);
}, BATTLE_CHECK_MS);

divider.onpointerdown = event => {
  divider.setPointerCapture(event.pointerId);
  divider.classList.add('dragging');
  document.body.classList.add('dragging-divider');
};
divider.onpointermove = event => {
  if (!divider.hasPointerCapture(event.pointerId)) return;
  const percent = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, (1 - event.clientX / innerWidth) * 100));
  localStorage.setItem(`width-${shown}`, percent.toFixed(1));
  setWidth(percent);
};
divider.onlostpointercapture = () => {
  divider.classList.remove('dragging');
  document.body.classList.remove('dragging-divider');
};

// ─── Start ───────────────────────────────────────────────────────────────────

try {
  const { default: createEmulator } = await import('/mgba/mgba.wrapper.js');
  emulator = await createEmulator({ canvas });
  WebAssembly.Memory = RealMemory;
  await emulator.FSInit();
  emulator.setCoreSettings({
    // Saves are handled here; an automatic state would undo a newly imported save
    autoSaveStateEnable: false, restoreAutoSaveStateOnLoad: false, rewindEnable: false,
    allowOpposingDirections: false,
  });
  for (const [key, button] of Object.entries(KEYS)) emulator.bindKey(key, button);
  readPads();
  await showPicker();
} catch (error) {
  $('message').textContent = `The emulator could not start: ${friendly(error)}`;
}
