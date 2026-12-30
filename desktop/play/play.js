import { GameMemory } from './game-memory.js';

const $ = id => document.getElementById(id);
const canvas = $('canvas');
const HOLD_SPEED = 3;
const MAX_SPEED = '20';   // the Max entry of the speed list; much more than this and computers fall behind
const SAVE_CHECK_MS = 2000;

// The emulator keeps its memory to itself, so note it when it is created
let emulatorMemory;
const RealMemory = WebAssembly.Memory;
WebAssembly.Memory = function (options) { return emulatorMemory = new RealMemory(options); };
WebAssembly.Memory.prototype = RealMemory.prototype;

// Controllers are handled below, with one known layout
const getGamepads = navigator.getGamepads.bind(navigator);
navigator.getGamepads = () => [];

let emulator, saveFile, lastSave, running = false, paused = false;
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

const NEEDS_GAME = ['pause', 'speed', 'save-state', 'load-state', 'import', 'main-menu', 'new-run', 'open-other'];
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
  emulator.toggleInput(false);   // keys are handled here, so they can be changed
  pressed = new Set();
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
    if (picked.importedSave) toast('Your save was copied. This app plays on the copy.');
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

async function noteMissingRoms() {
  const ready = await window.desktop.readyGames();
  for (const half of halves) half.querySelector('.note').textContent = ready.includes(half.dataset.game) ? '' : 'Choose your ROM';
}
// One may have been put in the ROM folder meanwhile
window.addEventListener('focus', () => { if (picking() && !opening) noteMissingRoms(); });

async function showPicker(text = 'Choose a game') {
  current = null;
  setControls(false);
  await noteMissingRoms();
  for (const half of halves) half.disabled = false;
  $('message').textContent = text;
  $('start').hidden = false;
}

/** Pauses the game and asks. The game goes on if the answer is no. */
function areYouSure(title, text, yes) {
  const wasPaused = paused;
  letGo();
  setPaused(true);
  $('sure-title').textContent = title;
  $('sure-text').textContent = text;
  $('sure-yes').textContent = yes;
  $('sure').returnValue = 'no';
  $('sure').showModal();
  return new Promise(resolve => {
    $('sure').onclose = () => {
      const sure = $('sure').returnValue === 'yes';
      if (!sure) { setPaused(wasPaused); canvas.focus(); }
      resolve(sure);
    };
  });
}

/** Closes the game, after writing the last save made in it. False if that failed. */
async function closeGame() {
  try {
    await window.flushSave();
  } catch (error) {
    toast(`Could not write your save: ${friendly(error)}`);
    setPaused(false);
    return false;
  }
  emulator.quitGame();
  running = false;
  memory.reset();
  return true;
}

async function leave() {
  if (!await areYouSure('Go back to the main menu?', 'Anything since your last save will be lost.', 'Main menu')) return;
  if (!await closeGame()) return;
  showPanel(null);
  await showPicker();
}

async function newRun() {
  $('menu').hidePopover();
  const game = current.id, title = halves.find(half => half.dataset.game === game).querySelector('.name').textContent;
  if (!await areYouSure('Start a new run?', `${title} starts from the beginning, and the calculator forgets its box, marks and highest level. Your current save is kept in the save folder.`, 'New run')) return;
  if (!await closeGame()) return;
  try {
    const { name, savePath } = current;
    const statePath = `${emulator.filePaths().saveStatePath}/${name}.ss1`;
    const hasState = emulator.FS.analyzePath(statePath).exists;
    const save = await window.desktop.newRun(savePath, hasState ? emulator.FS.readFile(statePath) : null);
    if (hasState) { emulator.FS.unlink(statePath); await emulator.FSSync(); }
    await clearCalculator(game);
    loadIntoEmulator(name, null, save);
    toast('New run started.');
  } catch (error) {
    showPanel(null);
    await showPicker(`Could not start a new run: ${friendly(error)}`);
  }
}

/** The calculator's pages know what they store, so one of them clears it (lib/newRun.ts). */
async function clearCalculator(game) {
  dropPanels();   // an open page would write its box back
  const page = document.createElement('iframe');
  page.src = '/about';
  side.append(page);
  try {
    for (let tries = 0; !page.contentWindow.clearGameData; tries++) {
      if (tries > 100) throw new Error('The calculator did not answer.');
      await new Promise(done => setTimeout(done, 100));
    }
    await page.contentWindow.clearGameData(game);
  } finally {
    page.remove();
    if (shown) showPanel(shown);
  }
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
  if (!button || !picking() || asking() || event.repeat) return;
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

// What can be pressed: the ten buttons of the console, and two for speed.
// Keys are stored by their place on the keyboard, controller buttons by number.
const ACTIONS = {
  Up:     { label: 'Up',     key: 'ArrowUp',    pad: 12 },
  Down:   { label: 'Down',   key: 'ArrowDown',  pad: 13 },
  Left:   { label: 'Left',   key: 'ArrowLeft',  pad: 14 },
  Right:  { label: 'Right',  key: 'ArrowRight', pad: 15 },
  A:      { label: 'A',      key: 'KeyX',       pad: 0 },
  B:      { label: 'B',      key: 'KeyZ',       pad: 1 },
  L:      { label: 'L',      key: 'KeyA',       pad: 4 },
  R:      { label: 'R',      key: 'KeyS',       pad: 5 },
  Start:  { label: 'Start',  key: 'Enter',      pad: 9 },
  Select: { label: 'Select', key: 'Backspace',  pad: 8 },
  Hold:   { label: 'Speed up while held', key: 'Space', pad: 7 },
  Max:    { label: 'Max speed on / off',  key: 'KeyF',  pad: null },
};
const isConsoleButton = action => action !== 'Hold' && action !== 'Max';
const PAD_NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'Left stick', 'Right stick', 'D-pad up', 'D-pad down', 'D-pad left', 'D-pad right', 'Home'];
const KEY_NAMES = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

const defaults = device => Object.fromEntries(Object.entries(ACTIONS).map(([action, a]) => [action, a[device]]));
function storedBindings(device) {
  try { return { ...defaults(device), ...JSON.parse(localStorage.getItem(`controls-${device}`)) }; } catch { return defaults(device); }
}
const bindings = { key: storedBindings('key'), pad: storedBindings('pad') };

const layout = await navigator.keyboard?.getLayoutMap().catch(() => null);   // what is printed on each key
function nameOf(device, input) {
  if (input === null) return 'Not set';
  if (device === 'pad') return PAD_NAMES[input] ?? `Button ${input}`;
  return KEY_NAMES[input] ?? layout?.get(input)?.toUpperCase() ?? input.replace(/^Key|^Digit/, '').replace(/(?<=[a-z])(?=[A-Z0-9])/g, ' ');
}

// What is held down on each device, by action
const held = { key: new Set(), pad: new Set() };
let pressed = new Set();
function setHeld(device, actions) {
  held[device] = actions;
  const now = new Set([...held.key, ...held.pad]);
  if (running) {
    for (const action of now) if (!pressed.has(action)) {
      if (isConsoleButton(action)) emulator.buttonPress(action);
      else if (action === 'Max') toggleMax();
    }
    for (const action of pressed) if (!now.has(action) && isConsoleButton(action)) emulator.buttonUnpress(action);
  }
  pressed = now;
  applySpeed();
}
const letGo = () => { setHeld('key', new Set()); setHeld('pad', new Set()); };

function setPaused(value) {
  paused = value;
  if (paused) emulator.pauseGame(); else emulator.resumeGame();
  const label = paused ? 'Resume' : 'Pause';
  $('pause').title = label;
  $('pause').setAttribute('aria-label', label);
  $('pause').querySelector('use').setAttribute('href', paused ? '#i-play' : '#i-pause');
}

function applySpeed() {
  const speed = Number($('speed').value);
  if (running) emulator.setFastForwardMultiplier(pressed.has('Hold') ? Math.max(HOLD_SPEED, speed) : speed);
}
let speedBefore = '1';
function toggleMax() {
  const now = $('speed').value;
  $('speed').value = now === MAX_SPEED ? speedBefore : MAX_SPEED;
  if (now !== MAX_SPEED) speedBefore = now;
  applySpeed();
}

const asking = () => document.querySelector('dialog[open]') !== null;
addEventListener('keydown', event => {
  if (asking() || picking() || event.target.closest?.('#menu, select, input')) return;
  // A focused button still answers to Enter and Space
  if (event.target.closest?.('button') && (event.code === 'Enter' || event.code === 'Space')) return;
  const action = Object.keys(ACTIONS).find(name => bindings.key[name] === event.code);
  if (!action) return;
  event.preventDefault();
  if (!event.repeat) setHeld('key', new Set(held.key).add(action));
});
addEventListener('keyup', event => {
  const left = new Set([...held.key].filter(action => bindings.key[action] !== event.code));
  if (left.size < held.key.size) setHeld('key', left);
});
addEventListener('blur', () => setHeld('key', new Set()));

// ─── Changing the controls ───────────────────────────────────────────────────

const HINT = 'Click one, then press what you want to use. The left stick always moves too.';
let waiting = null;   // { device, action, button } while the next press is the new choice

for (const action of Object.keys(ACTIONS)) {
  const label = document.createElement('span');
  label.textContent = ACTIONS[action].label;
  $('bindings').append(label);
  for (const device of ['key', 'pad']) {
    const button = document.createElement('button');
    button.dataset.device = device;
    button.dataset.action = action;
    button.onclick = () => waitFor(waiting?.button === button ? null : { device, action, button });
    $('bindings').append(button);
  }
}

function showBindings() {
  for (const button of $('bindings').querySelectorAll('button')) {
    const { device, action } = button.dataset, now = waiting?.button === button;
    button.classList.toggle('waiting', now);
    button.textContent = now ? 'Press…' : nameOf(device, bindings[device][action]);
    button.setAttribute('aria-label', `${ACTIONS[action].label}, ${device === 'key' ? 'keyboard' : 'controller'}: ${button.textContent}`);
  }
  $('controls-hint').textContent = !waiting ? HINT
    : waiting.device === 'key' ? 'Press a key, or Escape to cancel.' : 'Press a button on the controller, or Escape to cancel.';
  $('speed').title = `Speed (${nameOf('key', bindings.key.Max)} for max, hold ${nameOf('key', bindings.key.Hold)} for ${HOLD_SPEED}×)`;
}
function waitFor(what) { waiting = what; showBindings(); }

/** An input already in use trades places with the one it replaces. */
function bind(input) {
  const { device, action } = waiting, map = bindings[device];
  const other = Object.keys(map).find(name => map[name] === input);
  if (other) map[other] = map[action];
  map[action] = input;
  localStorage.setItem(`controls-${device}`, JSON.stringify(map));
  waitFor(null);
}
addEventListener('keydown', event => {
  if (!waiting) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  if (event.repeat || event.code === 'F11') return;
  if (event.code === 'Escape') waitFor(null);
  else if (waiting.device === 'key' && event.code) bind(event.code);
}, true);

$('open-controls').onclick = () => {
  $('menu').hidePopover();
  const wasPaused = paused;
  letGo();
  if (running) setPaused(true);
  $('controls').onclose = () => {
    waitFor(null);
    if (running) { setPaused(wasPaused); canvas.focus(); }
  };
  waitFor(null);
  $('controls').showModal();
};
$('close-controls').onclick = () => $('controls').close();
$('reset-controls').onclick = () => {
  for (const device of ['key', 'pad']) {
    bindings[device] = defaults(device);
    localStorage.removeItem(`controls-${device}`);
  }
  waitFor(null);
};
showBindings();

$('open-other').onclick = () => { $('menu').hidePopover(); open(current.id, true); };
$('main-menu').onclick = leave;
$('new-run').onclick = newRun;
$('pause').onclick = () => { setPaused(!paused); canvas.focus(); };
$('speed').onchange = () => { speedBefore = '1'; applySpeed(); canvas.focus(); };
$('volume').oninput = event => emulator?.setVolume(event.target.value / 100);
$('volume').onchange = () => canvas.focus();
$('saves').onclick = () => { $('menu').hidePopover(); window.desktop.showSaves(); };
$('roms').onclick = () => { $('menu').hidePopover(); window.desktop.showRoms(); };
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

const STICK = 0.4;
let padButtons = new Set(), padBusy = false;
function readPads() {
  const buttons = new Set(), actions = new Set();
  for (const pad of getGamepads()) {
    if (!pad) continue;
    pad.buttons.forEach((button, i) => { if (button.value > 0.5) buttons.add(i); });
    const [x = 0, y = 0] = pad.axes;
    if (x < -STICK) actions.add('Left'); else if (x > STICK) actions.add('Right');
    if (y < -STICK) actions.add('Up'); else if (y > STICK) actions.add('Down');
  }
  const [fresh] = [...buttons].filter(button => !padButtons.has(button));
  padButtons = buttons;

  if (asking()) {
    if (waiting?.device === 'pad' && fresh !== undefined) bind(fresh);
    padBusy = true;    // what was pressed for the question is not meant for the game
  } else {
    if (padBusy && buttons.size === 0) padBusy = false;
    if (padBusy) actions.clear();
    else for (const [action, button] of Object.entries(bindings.pad)) if (buttons.has(button)) actions.add(action);
    if (picking()) for (const action of actions) if (!held.pad.has(action)) pickWith(action);
    if (actions.size !== held.pad.size || [...actions].some(action => !held.pad.has(action))) setHeld('pad', actions);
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
function dropPanels() {
  for (const panel of Object.values(PANELS)) { panel.frame?.remove(); panel.frame = null; }
}
/** Starts the pages again, for the game that was just chosen. */
function reloadPanels() {
  dropPanels();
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
  readPads();
  await showPicker();
} catch (error) {
  $('message').textContent = `The emulator could not start: ${friendly(error)}`;
}
