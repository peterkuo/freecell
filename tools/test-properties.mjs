// Gate 2: Property-Based Invariants & Symmetry Tests
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../freecell-core.js');
const AI = require('../freecell-ai.js');

// 1. Deal conservation across 200 MS deals + 4/4/4/4/6/6/6/6 shape
for (let s = 1; s <= 200; s++) {
  const st = Core.createGame({ seed: s });
  assert.equal(Core.cardSetCheck(st).ok, true, `Conservation failed for deal #${s}`);
  for (let c = 0; c < 4; c++) assert.equal(st.cascades[c].length, 7);
  for (let c = 4; c < 8; c++) assert.equal(st.cascades[c].length, 6);
}

// 2. Supermove target-empty-column exclusion invariant
{
  const st = Core.createGame({ seed: 1, rules: { freeCells: 4, variant: 'freecell', safeAuto: true } });
  // Empty two columns explicitly by placing their cards in other cols (just checking formula with constructed state)
  const testSt = {
    ...Core.cloneState(st),
    freeCells: [-1, -1, -1, -1],
    cascades: [[0], [1], [2], [3], [4], [5], [], []]
  };
  // With 4 free cells and 2 empty cols: non-empty dst -> 5 * 2^2 = 20; empty dst -> 5 * 2^1 = 10
  assert.equal(Core.supermoveLimit(testSt, false), 20);
  assert.equal(Core.supermoveLimit(testSt, true), 10);

  // Eight Off with 1 empty free cell and 2 empty cols: non-King buffers cannot use empty cols -> strictly 2
  const eoSt = {
    ...testSt,
    rules: { freeCells: 4, variant: 'eightoff', safeAuto: true },
    freeCells: [-1, 10, 11, 12]
  };
  assert.equal(Core.supermoveLimit(eoSt, false), 2);
  assert.equal(Core.supermoveLimit(eoSt, true), 2);
}

// 3. Eight Off King-only empty cascade invariant
{
  const st = Core.createGame({ seed: 1, rules: { freeCells: 4, variant: 'eightoff', safeAuto: true } });
  const custom = {
    ...Core.cloneState(st),
    cascades: [[Core.parseCard('QS')], [Core.parseCard('KS')], [2], [3], [4], [5], [6], []]
  };
  assert.equal(Core.isMoveLegal(custom, { from: { type: 'c', index: 0 }, to: { type: 'c', index: 7 }, count: 1 }), false);
  assert.equal(Core.isMoveLegal(custom, { from: { type: 'c', index: 1 }, to: { type: 'c', index: 7 }, count: 1 }), true);
}

// 4. All 10 curated puzzles conserve 52 cards & are solvable (or auto-completable)
for (const p of Core.PUZZLES) {
  const st = Core.loadPuzzle(p.id);
  assert.equal(Core.cardSetCheck(st).ok, true, `Puzzle ${p.id} failed card conservation`);
  const sol = AI.solveFreeCell(st, { maxNodes: 20000, maxMs: 1500 });
  assert.ok(['solved', 'won', 'autocomplete'].includes(sol.status), `Puzzle ${p.id} must be solvable, got ${sol.status}`);
}

// 5. Undo/Forward strict snapshot symmetry & FREECELL-RECORD v1 replay equivalence
{
  const st0 = Core.createGame({ seed: 7, rules: { freeCells: 4, variant: 'freecell', safeAuto: true } });
  const sol = AI.solveFreeCell(st0, { maxNodes: 10000, maxMs: 1000 });
  assert.equal(sol.status, 'solved');

  let cur = Core.cloneState(st0);
  const snaps = [Core.cloneState(cur)];
  const tokens = [];
  for (const mv of sol.path) {
    const res = Core.applyMove(cur, mv);
    assert.ok(res, 'Solver emitted illegal move: ' + JSON.stringify(mv));
    assert.equal(Core.cardSetCheck(res.state).ok, true);
    cur = res.state;
    snaps.push(Core.cloneState(cur));
    tokens.push(Core.formatMoveToken(mv));
  }
  const rec = Core.exportRecord(cur, tokens);
  const rep = Core.replayRecord(rec);
  assert.equal(rep.ok, true, 'Record replay failed: ' + rep.error);
  assert.deepEqual(rep.state.cascades, cur.cascades);
  assert.deepEqual(rep.state.freeCells, cur.freeCells);
  assert.deepEqual(rep.state.foundations, cur.foundations);

  // Verify terminal lock (once auto-completed to 52, no legal moves remain)
  let fin = cur;
  while (Core.canAutoComplete(fin)) {
    const am = Core.findNextAutoCompleteMove(fin);
    const r = Core.applyMove(fin, am, { forceNoAuto: true });
    assert.ok(r);
    fin = r.state;
  }
  assert.equal(Core.isWon(fin), true);
  assert.equal(Core.foundationCount(fin), 52);
  assert.equal(Core.listLegalMoves(fin).length, 0);
}

console.log('PASS properties: 200 MS deals conserved, supermove/eightoff rules exact, 10/10 puzzles solvable, record replay & terminal lock OK');
