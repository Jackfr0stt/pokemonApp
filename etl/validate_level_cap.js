#!/usr/bin/env node
/** Check the level cap worked out from a save's flags against the lists in the docs. Usage: node etl/validate_level_cap.js */
const fs = require('fs');
const assert = require('assert');
const ts = require('typescript');

require.extensions['.ts'] = (module, file) => module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: 'CommonJS', target: 'ES2022', esModuleInterop: true },
}).outputText, file);
const { levelCapOf } = require('../lib/mgba/levelCap.ts');

const hex = (size, first, flags) => {
  const bytes = Buffer.alloc(size);
  for (const n of flags) if (n >= first && n < first + size * 8) bytes[(n - first) >> 3] |= 1 << (n & 7);
  return bytes.toString('hex');
};
const rr = (...flags) => levelCapOf({ ok: true, progress: hex(0x120, 0, flags), flags: hex(0xea, 0x900, flags) });
const ei = (...flags) => levelCapOf({ ok: true, game: 'emerald-imperium', progress: hex(0x120, 0, flags) });
const listed = game => require(`../lib/data/${game}.json`).levelCaps.map(c => c.level);

// In the order they are done
const RR = [0x820, 0x201, 0x821, 0x822, 0x823, 0x038, 0x955, 0x053, 0x824, 0x825, 0x998, 0x826, 0x981, 0x982, 0x827, 0x991, 0x82c];
const EI = [0x867, 0x0d3, 0x868, 0x384, 0x02d, 0x869, 0x08b, 0x86a, 0x038, 0x86b, 0x06e, 0x86c, 0x043, 0x070, 0x86d, 0x081, 0x86e, 0x07e, 0x87f];

assert.equal(rr(), 15);
assert.deepEqual(RR.map((_, i) => rr(...RR.slice(0, i + 1))), listed('radical-red'));
assert.equal(rr(0x1034), 16);                    // Hardcore Mode has caps of its own
assert.equal(rr(0x1034, 0x820, 0x201, 0x821), 36);
assert.equal(rr(0x1033, 0x820), 25);             // the mode with 3 levels more
assert.equal(rr(0x1033, 0x82c), 100);
assert.deepEqual(EI.map((_, i) => ei(...EI.slice(0, i))), listed('emerald-imperium'));
assert.equal(ei(...EI), 100);
assert.equal(levelCapOf({ ok: true }), undefined);
console.log('Level caps match the docs in both games');
