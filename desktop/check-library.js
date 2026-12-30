#!/usr/bin/env node
// Checks library.js on made-up ROMs and saves in a temporary folder: node desktop/check-library.js
const assert = require('assert');
const { createHash } = require('crypto');
const fs   = require('fs');
const os   = require('os');
const path = require('path');
const { GAMES, Library, findFolders } = require('./library');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'redex-check-'));
let count = 0;
const at    = (...parts) => path.join(tmp, String(count), ...parts);
const put   = (file, data) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, data); return file; };
const text  = file => fs.readFileSync(file, 'utf8');
const oldName = rom => `${path.parse(rom).name}-${createHash('sha1').update(path.resolve(rom).toLowerCase()).digest('hex').slice(0, 8)}.sav`;
function rom(id, { version = '', known = true } = {}) {
  const b = Buffer.alloc(0x400);
  b.write(GAMES[id].code, 0xAC, 'latin1');
  b[0xB2] = 0x96;
  if (known) b.writeUInt32LE(GAMES[id].table, GAMES[id].pointer);
  b.write(version, 0x300);
  return b;
}
const RR = 'radical-red', EI = 'emerald-imperium';
const start = (portable = true) => { const f = findFolders(at('AppData'), portable ? at('App') : undefined); const l = new Library(f); l.prepare(); return Object.assign(l, f); };
function check(label, fn) { count++; fs.mkdirSync(at('App'), { recursive: true }); fs.mkdirSync(at('AppData')); fn(); console.log(`PASS  ${label}`); }

try {
  check('a new portable copy keeps everything beside the .exe', () => {
    const l = start();
    assert.equal(l.home, at('App', 'REDex'));
    assert.deepEqual(fs.readdirSync(l.home).sort(), ['Data', 'ROMs', 'saves']);
    assert.deepEqual(fs.readdirSync(at('AppData')), []);
    assert.equal(l.romFor(RR), null);
  });
  check('ROMs put in the folder are recognised, whatever their name', () => {
    const l = start();
    put(path.join(l.roms, 'a.gba'), rom(EI)); put(path.join(l.roms, 'b.GBA'), rom(RR));
    put(path.join(l.roms, 'firered.gba'), rom(RR, { known: false })); put(path.join(l.roms, 'notes.txt'), 'x');
    assert.equal(path.basename(l.romFor(EI)), 'a.gba');
    assert.equal(path.basename(l.romFor(RR)), 'b.GBA');
    put(path.join(l.roms, 'c.gba'), rom(RR));
    assert.equal(l.romFor(RR), null, 'two of them: the player chooses');
  });
  check('a chosen ROM and its save are copied, the originals stay', () => {
    const l = start(), file = put(at('Mine', 'rr.gba'), rom(RR)); put(at('Mine', 'rr.sav'), 'mine');
    const got = l.open(RR, file);
    assert.equal(got.importedSave, true); assert.equal(got.save.toString(), 'mine');
    fs.writeFileSync(got.savePath, 'played');
    assert.equal(text(at('Mine', 'rr.sav')), 'mine');
    fs.rmSync(at('Mine'), { recursive: true });
    const again = l.open(RR, l.romFor(RR));
    assert.equal(again.save.toString(), 'played'); assert.equal(again.importedSave, false);
  });
  check('the folder can be moved', () => {
    const l = start(); l.open(EI, put(at('Mine', 'ei.gba'), rom(EI)));
    fs.writeFileSync(l.savePath('ei.gba'), 'progress');
    fs.renameSync(at('App'), at('Usb'));
    const moved = new Library(findFolders(at('AppData'), at('Usb'))); moved.prepare();
    assert.equal(moved.open(EI, moved.romFor(EI)).save.toString(), 'progress');
  });
  const older = () => {
    const file = put(at('Mine', 'rr.gba'), rom(RR)), dir = at('AppData', 'REDex');
    put(at('Mine', 'rr.sav'), 'stale');
    put(path.join(dir, 'saves', oldName(file)), 'progress'); put(path.join(dir, 'saves', 'other-12345678.sav'), 'other');
    put(path.join(dir, 'config.json'), JSON.stringify({ roms: { [RR]: file, [EI]: at('gone.gba') } }));
    put(path.join(dir, 'Local Storage', 'leveldb', 'LOCK'), ''); put(path.join(dir, 'Local Storage', 'leveldb', 'x.ldb'), 'box');
    return { file, dir };
  };
  check('the installed version keeps its folder, and its save goes on', () => {
    const { dir } = older(), l = start(false);
    assert.equal(l.home, dir); assert.equal(l.data, dir);
    const got = l.open(RR, l.romFor(RR));
    assert.equal(got.save.toString(), 'progress');
    assert.equal(path.dirname(l.romFor(RR)), l.roms);
    assert.equal(l.romFor(EI), null);
  });
  check('a portable copy starts from the installed version\'s files, which stay', () => {
    const { file, dir } = older(), l = start();
    assert.equal(l.home, at('App', 'REDex'));
    const got = l.open(RR, l.romFor(RR));
    assert.equal(got.save.toString(), 'progress');
    assert.equal(text(path.join(l.saves, 'other-12345678.sav')), 'other');
    assert.equal(text(path.join(l.data, 'Local Storage', 'leveldb', 'x.ldb')), 'box');
    fs.writeFileSync(got.savePath, 'more');
    assert.equal(text(path.join(dir, 'saves', oldName(file))), 'progress');
    assert.equal(fs.existsSync(path.join(dir, 'ROMs')), false);
    fs.writeFileSync(path.join(dir, 'saves', oldName(file)), 'elsewhere');
    assert.equal(start().open(RR, l.romFor(RR)).save.toString(), 'more', 'copied only once');
  });
  check('a ROM moved since the older version still finds its save', () => {
    const { file } = older(); const to = at('New', 'rr.gba');
    fs.mkdirSync(at('New')); fs.renameSync(file, to);
    const l = start(false);
    assert.equal(l.romFor(RR), null);
    assert.equal(l.open(RR, to).save.toString(), 'progress');
  });
  check('a newer file with the same name keeps both ROMs and goes on with the save', () => {
    const l = start(); l.open(RR, put(at('Mine', 'rr.gba'), rom(RR)));
    fs.writeFileSync(l.savePath('rr.gba'), 'progress');
    const got = l.open(RR, put(at('Mine', 'rr.gba'), rom(RR, { version: '2' })));
    assert.equal(got.name, 'rr (2)'); assert.equal(got.save.toString(), 'progress');
    assert.deepEqual(fs.readdirSync(l.roms).sort(), ['rr (2).gba', 'rr.gba']);
    assert.equal(l.open(RR, at('Mine', 'rr.gba')).name, 'rr (2)', 'not copied again');
    const other = l.open(EI, put(at('Mine2', 'rr.gba'), rom(EI)));
    assert.equal(other.save, null, 'the other game does not get this save');
  });
  check('wrong files are refused and not copied', () => {
    const l = start();
    assert.throws(() => l.open(RR, put(at('Mine', 'ei.gba'), rom(EI))), /is for Emerald Imperium/);
    assert.throws(() => l.open(RR, put(at('Mine', 'x.gba'), Buffer.alloc(0x400))), /not a GBA game/);
    assert.deepEqual(fs.readdirSync(l.roms), []);
  });
  check('without write access beside the .exe, AppData is used', () => {
    put(at('App', 'REDex'), 'a file in the way');
    assert.equal(start().home, at('AppData', 'REDex'));
  });
  console.log('\nAll checks passed');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
