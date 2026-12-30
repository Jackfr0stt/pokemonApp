import { toBytes } from './bytes';
import type { MgbaSnapshot } from './decode';

// The level cap the way each game works it out: from the badges and the story
// fights that also raise it.

const isSet = (bytes: Uint8Array, n: number) => ((bytes[n >> 3] >> (n & 7)) & 1) !== 0;

// Radical Red counts how many of these are done (ROM code at 0x090c1fde). 0x820 to
// 0x827 are the badges, 0x82c is the Champion.
const RR_STEPS = [
  0x820, 0x201, 0x821, 0x822, 0x823, 0x038, 0x955, 0x053, 0x824, 0x825, 0x998, 0x826, 0x981, 0x982, 0x827, 0x991,
];
const RR_CHAMPION = 0x82c, RR_HARDCORE = 0x1034, RR_RAISED = 0x1033;
// By that count (tables at 0x0935013c and 0x0935014e)
const RR_CAPS          = [15, 22, 27, 34, 44, 47, 56, 57, 59, 68, 73, 76, 79, 80, 81, 82, 85, 100];
const RR_CAPS_HARDCORE = [16, 23, 28, 36, 44, 47, 56, 57, 59, 68, 73, 76, 79, 80, 81, 82, 85, 100];

// Emerald Imperium takes the first of these not done yet (table at 0x0852e4c0)
const EI_CAPS: [flag: number, cap: number][] = [
  [0x867, 15], [0x0d3, 20], [0x868, 25], [0x384, 30], [0x02d, 32], [0x869, 34], [0x08b, 44], [0x86a, 47], [0x038, 56], [0x86b, 59],
  [0x06e, 64], [0x86c, 68], [0x043, 71], [0x070, 74], [0x86d, 76], [0x081, 80], [0x86e, 82], [0x07e, 84], [0x87f, 85],
];

const FIRST_MODE_FLAG = 0x900;   // where Radical Red's second block of flags starts

/** The save's level cap; undefined when the snapshot does not tell. */
export function levelCapOf(snap: MgbaSnapshot): number | undefined {
  if (!snap.progress) return undefined;
  const progress = toBytes(snap.progress);
  if (snap.game === 'emerald-imperium') return EI_CAPS.find(([flag]) => !isSet(progress, flag))?.[1] ?? 100;

  if (!snap.flags) return undefined;
  const later = toBytes(snap.flags);
  const done = (n: number) => n < FIRST_MODE_FLAG ? isSet(progress, n) : isSet(later, n - FIRST_MODE_FLAG);
  const step = done(RR_CHAMPION) ? RR_CAPS.length - 1 : RR_STEPS.filter(done).length;
  if (done(RR_HARDCORE)) return RR_CAPS_HARDCORE[step];
  return done(RR_RAISED) ? Math.min(RR_CAPS[step] + 3, 100) : RR_CAPS[step];
}
