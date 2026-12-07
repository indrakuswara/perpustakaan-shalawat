// Unit test active-section picker untuk scroll-spy TOC (src/lib/toc-active.ts).
// Dijalankan: node scripts/test-toc-active.ts
import { pickActiveId } from "../src/lib/toc-active.ts";

let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name}`);
  }
}

const eq = (a: unknown, b: unknown) => a === b;

console.log("== pickActiveId ==");

ok(
  "empty visible list -> null",
  eq(pickActiveId([], ["bait-1", "bait-2"]), null),
);

ok(
  "one visible item with top 120 -> its id",
  eq(pickActiveId([{ id: "bait-1", top: 120 }], ["bait-1", "bait-2"]), "bait-1"),
);

ok(
  "two visible, tops 40 and 180 -> the one with top 40",
  eq(
    pickActiveId(
      [
        { id: "bait-1", top: 40 },
        { id: "bait-2", top: 180 },
      ],
      ["bait-1", "bait-2"],
    ),
    "bait-1",
  ),
);

ok(
  "two visible, tops -30 and -200 -> the one with top -30",
  eq(
    pickActiveId(
      [
        { id: "bait-1", top: -30 },
        { id: "bait-2", top: -200 },
      ],
      ["bait-1", "bait-2"],
    ),
    "bait-1",
  ),
);

ok(
  "visible id not in itemIds -> ignored (null if it was the only one)",
  eq(pickActiveId([{ id: "bait-99", top: 10 }], ["bait-1", "bait-2"]), null),
);

ok(
  "tie on top -> earliest in itemIds wins",
  eq(
    pickActiveId(
      [
        { id: "bait-2", top: 50 },
        { id: "bait-1", top: 50 },
      ],
      ["bait-1", "bait-2"],
    ),
    "bait-1",
  ),
);

ok(
  "tie on top, both negative -> earliest in itemIds wins",
  eq(
    pickActiveId(
      [
        { id: "bait-2", top: -30 },
        { id: "bait-1", top: -30 },
      ],
      ["bait-1", "bait-2"],
    ),
    "bait-1",
  ),
);

console.log(`\n${passed} lulus, ${failed} gagal`);
process.exit(failed ? 1 : 0);
