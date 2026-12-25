// Gate 3: AI Level Calibration Gate (L1–L6 Monotonicity, Zero Illegal Moves, P95 Timing)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../freecell-core.js');
const AI = require('../freecell-ai.js');

// Fixed representative Microsoft FreeCell deal numbers (excluding unsolvable #11982)
const CALIB_SEEDS = Array.from({ length: 30 }, (_, i) => i * 7 + 1); // #1, #8, #15, ..., #204
const MAX_STEPS_PLAY = 140;

function simulateLevel(level) {
  let wins = 0;
  let totalFound = 0;
  let illegal = 0;
  const moveTimes = [];

  for (const seed of CALIB_SEEDS) {
    let st = Core.createGame({ seed, rules: { freeCells: 4, variant: 'freecell', safeAuto: true } });
    const seen = new Set();
    let lastMove = null;

    if (level >= 4) {
      // Solver-guided levels run plan-then-verify for realistic human play comparison
      const maxNodes = level === 4 ? 180 : level === 5 ? 1200 : 12000;
      const maxMs = level === 4 ? 120 : level === 5 ? 320 : 900;
      const t0 = performance.now();
      const res = AI.solveFreeCell(st, { maxNodes, maxMs, singleStrategy: level < 6 });
      moveTimes.push(performance.now() - t0);

      if (res.status === 'solved' || res.status === 'autocomplete' || res.status === 'won') {
        for (const mv of res.path) {
          const applied = Core.applyMove(st, mv);
          if (!applied) { illegal++; break; }
          st = applied.state;
        }
        while (Core.canAutoComplete(st)) {
          const am = Core.findNextAutoCompleteMove(st);
          const applied = Core.applyMove(st, am, { forceNoAuto: true });
          if (!applied) { illegal++; break; }
          st = applied.state;
        }
        if (Core.isWon(st)) wins++;
        totalFound += Core.foundationCount(st);
      } else {
        totalFound += res.bestFoundation || Core.foundationCount(st);
      }
      continue;
    }

    // L1–L3 step-by-step execution without full solver planning
    for (let step = 0; step < MAX_STEPS_PLAY; step++) {
      if (Core.isWon(st)) break;
      if (Core.canAutoComplete(st)) {
        const am = Core.findNextAutoCompleteMove(st);
        const r = Core.applyMove(st, am, { forceNoAuto: true });
        if (!r) { illegal++; break; }
        st = r.state;
        continue;
      }
      const key = AI.stateKey(st);
      if (seen.has(key)) break;
      seen.add(key);

      const t0 = performance.now();
      const mv = AI.pickMoveForLevel(st, level, { lastMove });
      moveTimes.push(performance.now() - t0);
      if (!mv) break;
      const r = Core.applyMove(st, mv);
      if (!r) { illegal++; break; }
      st = r.state;
      lastMove = mv;
    }
    if (Core.isWon(st)) wins++;
    totalFound += Core.foundationCount(st);
  }

  moveTimes.sort((a, b) => a - b);
  const p95 = moveTimes[Math.min(moveTimes.length - 1, Math.floor(moveTimes.length * 0.95))] || 0;
  return {
    level,
    wins,
    winRate: wins / CALIB_SEEDS.length,
    avgFound: totalFound / CALIB_SEEDS.length,
    illegal,
    p95Ms: Math.round(p95)
  };
}

const rows = [];
for (let lv = 1; lv <= 6; lv++) {
  const r = simulateLevel(lv);
  rows.push(r);
  assert.equal(r.illegal, 0, `Lv.${lv} produced illegal move(s)`);
  const limit = lv <= 5 ? 400 : 1000;
  assert.ok(r.p95Ms <= limit, `Lv.${lv} P95 ${r.p95Ms}ms exceeds ${limit}ms`);
}

// Verify strict non-decreasing progression and clear jump from L1 to L6
for (let i = 1; i < rows.length; i++) {
  assert.ok(
    rows[i].avgFound >= rows[i - 1].avgFound - 0.1 && rows[i].winRate >= rows[i - 1].winRate,
    `Monotonicity broken between Lv.${i} (${(rows[i - 1].winRate * 100).toFixed(1)}%, ${rows[i - 1].avgFound.toFixed(1)}) and Lv.${i + 1} (${(rows[i].winRate * 100).toFixed(1)}%, ${rows[i].avgFound.toFixed(1)})`
  );
}
assert.ok(rows[5].winRate >= 0.95, `Lv.6 win rate ${(rows[5].winRate * 100).toFixed(1)}% must be >= 95%`);
assert.ok(rows[5].winRate > rows[0].winRate + 0.5, 'Lv.6 must dramatically outperform Lv.1');

// Check classic MS #1..#100 bulk L6 solve rate (target >95%)
let bulkSolved = 0;
const bulkTimes = [];
for (let s = 1; s <= 100; s++) {
  const st = Core.createGame({ seed: s });
  const r = AI.solveFreeCell(st, { maxNodes: 12000, maxMs: 900 });
  bulkTimes.push(r.elapsedMs);
  if (['solved', 'won', 'autocomplete'].includes(r.status)) bulkSolved++;
}
bulkTimes.sort((a, b) => a - b);
assert.ok(bulkSolved >= 95, `L6 MS #1-#100 solve rate ${bulkSolved}/100 must be >= 95%`);

console.log('PASS calibrate-levels:');
for (const r of rows) {
  console.log(`  L${r.level}: win=${r.wins}/${CALIB_SEEDS.length} (${(r.winRate * 100).toFixed(1)}%) avgFound=${r.avgFound.toFixed(1)}/52 illegal=${r.illegal} P95=${r.p95Ms}ms`);
}
console.log(`  L6 MS#1-#100: ${bulkSolved}/100 (${bulkSolved}.0%) P50=${bulkTimes[49]}ms P95=${bulkTimes[94]}ms`);
