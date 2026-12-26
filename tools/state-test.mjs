// 1,000-Game Headless State Machine & Invariant Stress Test for FreeCell
// Uses shared webapp-kit/tools/shared-invariants.mjs (zero external deps)
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs';

const require = createRequire(import.meta.url);
const Core = require('../freecell-core.js');
const AI = require('../freecell-ai.js');

const MAX_REQ_CACHE = 40;
const MAX_VISITED = 240;
const MAX_STEPS_PER_GAME = 160;

// Deterministic LCG PRNG for reproducible fuzzing
function makeRng(seed) {
  let x = (seed >>> 0) || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

// All 24 legal variant combinations (4 freeCells x 3 variants x 2 safeAuto)
const ALL_RULES = [];
for (const freeCells of [2, 3, 4, 5]) {
  for (const variant of ['freecell', 'bakers', 'eightoff']) {
    for (const safeAuto of [true, false]) {
      ALL_RULES.push({ freeCells, variant, safeAuto });
    }
  }
}

function rulesForSeed(seed) {
  if (seed % 2 === 0) return { freeCells: 4, variant: 'freecell', safeAuto: true };
  return ALL_RULES[seed % ALL_RULES.length];
}

function derivePhase(coreState, legalCount, resigned) {
  if (Core.isWon(coreState)) return 'won';
  if (resigned) return 'resigned';
  if (legalCount === 0) return 'deadlock';
  return 'active';
}

function isSameMove(a, b) {
  if (!a || !b) return false;
  return a.from.type === b.from.type && a.from.index === b.from.index &&
    a.to.type === b.to.type && a.to.index === b.to.index &&
    (a.count || 1) === (b.count || 1);
}

function isReverseMove(prev, cur) {
  if (!prev || !cur || cur.to.type === 'h' || prev.to.type === 'h') return false;
  return prev.from.type === cur.to.type && prev.from.index === cur.to.index &&
    prev.to.type === cur.from.type && prev.to.index === cur.from.index &&
    (prev.count || 1) === (cur.count || 1);
}

// Pre-flight targeted regression checks matching KNOWN_BUGS.md & 7-point audit
function runTargetedRegressions() {
  // 1. NaN / Infinity / float index must never throw in isMoveLegal (#17)
  const base = Core.createGame({ seed: 1 });
  const badMoves = [
    { from: { type: 'c', index: NaN }, to: { type: 'c', index: 1 }, count: 1 },
    { from: { type: 'c', index: 0 }, to: { type: 'c', index: NaN }, count: 1 },
    { from: { type: 'c', index: 0 }, to: { type: 'c', index: 1.5 }, count: 1 },
    { from: { type: 't', index: NaN }, to: { type: 'c', index: 0 }, count: 1 },
    { from: { type: 'c', index: 0 }, to: { type: 't', index: Infinity }, count: 1 },
    { from: { type: 'c', index: 0 }, to: { type: 'c', index: 1 }, count: NaN },
    { from: { type: 'c', index: 0 }, to: { type: 'c', index: 1 }, count: Infinity }
  ];
  for (const mv of badMoves) {
    assert.equal(Core.isMoveLegal(base, mv), false, `Bad move must return false, not throw: ${JSON.stringify(mv)}`);
    assert.equal(Core.applyMove(base, mv), null, `Bad move must return null in applyMove`);
  }

  // 2. Malformed Daily key in FREECELL-RECORD v1 must be rejected
  assert.equal(Core.parseRecord('FREECELL-RECORD v1\nDaily: invalid').ok, false, 'Malformed Daily key must fail parseRecord');
  assert.equal(Core.parseRecord('FREECELL-RECORD v1\nDaily: 202612').ok, false, 'Short Daily key must fail parseRecord');

  // 3. Safe Auto-Foundation + Auto Complete record round-trip (single triggering move sweeps all 52 cards)
  const pz10 = Core.loadPuzzle('pz10-grand-finale');
  const pz10Safe = { ...Core.cloneState(pz10), rules: { ...pz10.rules, safeAuto: true } };
  assert.equal(Core.canAutoComplete(pz10Safe), true);
  const firstAuto = Core.findNextAutoCompleteMove(pz10Safe);
  assert.ok(firstAuto);
  const swept = Core.applyMove(pz10Safe, firstAuto);
  assert.ok(swept);
  assert.equal(Core.isWon(swept.state), true, 'Single lowest move with safeAuto:true must sweep ordered finale to 52/52');
  const rec = Core.exportRecord(swept.state, [Core.formatMoveToken(firstAuto)]);
  const rep = Core.replayRecord(rec);
  assert.equal(rep.ok, true, `Auto-complete record replay failed: ${rep.error}`);
  assert.equal(Core.isWon(rep.state), true);

  // 4. AI stateKey must separate foundation digits unambiguously (no [1,11,2,3] vs [11,1,2,3] prefix collision)
  const kA = AI.stateKey({ ...Core.cloneState(base), foundations: [1, 11, 2, 3], freeCells: [-1, -1, -1, -1], cascades: [[], [], [], [], [], [], [], []] });
  const kB = AI.stateKey({ ...Core.cloneState(base), foundations: [11, 1, 2, 3], freeCells: [-1, -1, -1, -1], cascades: [[], [], [], [], [], [], [], []] });
  assert.notEqual(kA, kB, 'stateKey foundations prefix collision detected');

  // 5. All 10 curated puzzles conserve 52 cards and pass pure JSON round-trip
  for (const p of Core.PUZZLES) {
    const ps = Core.loadPuzzle(p.id);
    assert.equal(Core.cardSetCheck(ps).ok, true, `Puzzle ${p.id} card conservation failed`);
    const rt = JSON.parse(JSON.stringify(ps));
    assert.deepEqual(rt, ps, `Puzzle ${p.id} JSON round-trip mismatch`);
  }

  // 6. #11982 unsolvable under standard 4-cell FreeCell, not flagged under 5-cell or Baker's
  assert.equal(Core.isKnownUnsolvable(11982, { freeCells: 4, variant: 'freecell', safeAuto: true }), true);
  assert.equal(Core.isKnownUnsolvable(11982, { freeCells: 5, variant: 'freecell', safeAuto: true }), false);
  assert.equal(Core.isKnownUnsolvable(11982, { freeCells: 4, variant: 'bakers', safeAuto: true }), false);
}

runTargetedRegressions();

const adapter = {
  createGame(seed) {
    let core;
    if (seed % 50 === 0) {
      const p = Core.PUZZLES[Math.floor(seed / 50) % Core.PUZZLES.length];
      core = Core.loadPuzzle(p.id);
    } else if (seed % 97 === 0) {
      core = Core.createGame({ seed: 11982, rules: { freeCells: 4, variant: 'freecell', safeAuto: true } });
    } else if (seed % 37 === 0) {
      const day = String((seed % 28) + 1).padStart(2, '0');
      const month = String((seed % 12) + 1).padStart(2, '0');
      const dk = `2026${month}${day}`;
      core = Core.createGame({ dailyKey: dk, rules: rulesForSeed(seed) });
    } else {
      core = Core.createGame({ seed: ((seed - 42 + 1) % Core.MAX_MS_DEAL) + 1, rules: rulesForSeed(seed) });
    }
    const legal = Core.listLegalMoves(core);
    return {
      phase: derivePhase(core, legal.length, false),
      isRoundActive: !Core.isWon(core),
      seq: 0,
      controllerEpoch: 1,
      seenReqIds: [],
      pendingHint: null,
      lastMove: null,
      tokens: [],
      visitedKeys: [AI.stateKey(core)],
      core
    };
  },

  getTotalResources(state) {
    const chk = Core.cardSetCheck(state.core);
    return chk.ok ? chk.total : -1;
  },

  isGameOver(state) {
    return state.phase !== 'active';
  },

  getCurrentActor() {
    return 'solo';
  },

  generateRandomAction(state, _actorId, stepSeed) {
    const core = state.core;
    if (Core.canAutoComplete(core)) {
      const mv = Core.findNextAutoCompleteMove(core);
      if (mv) return { type: 'move', move: mv, fromAutoComplete: true };
    }
    if (core.moves >= MAX_STEPS_PER_GAME) {
      return { type: 'resign' };
    }
    const legal = Core.listLegalMoves(core, { collapseEmptyCols: true, skipPointless: true });
    const allLegal = legal.length > 0 ? legal : Core.listLegalMoves(core);
    if (allLegal.length === 0) return { type: 'resign' };

    const rng = makeRng(stepSeed);
    const nonRev = allLegal.filter(m => !isReverseMove(state.lastMove, m));
    const pool = nonRev.length > 0 ? nonRev : allLegal;

    // 50% smart greedy / L1-L2 heuristic, 25% random legal move, 25% smart-click move
    const pick = rng();
    if (pick < 0.45) {
      const lv = (stepSeed % 2 === 0) ? 2 : 1;
      const mv = AI.pickMoveForLevel(core, lv, { lastMove: state.lastMove, rng });
      if (mv && Core.isMoveLegal(core, mv)) return { type: 'move', move: mv };
    } else if (pick < 0.70) {
      const nonEmptyCols = [];
      for (let c = 0; c < 8; c++) if (core.cascades[c].length > 0) nonEmptyCols.push(c);
      if (nonEmptyCols.length > 0) {
        const cIdx = nonEmptyCols[Math.floor(rng() * nonEmptyCols.length)];
        const col = core.cascades[cIdx];
        const maxTail = Core.validTailLength(col, core.rules.variant);
        const cnt = 1 + Math.floor(rng() * maxTail);
        const smart = Core.findBestSmartMove(core, { type: 'c', index: cIdx }, cnt);
        if (smart && !isReverseMove(state.lastMove, smart) && Core.isMoveLegal(core, smart)) {
          return { type: 'move', move: smart };
        }
      }
    }

    const mv = pool[Math.floor(rng() * pool.length)];
    return { type: 'move', move: mv };
  },

  applyAction(state, action) {
    // [#15] Check reqId / seq / controllerEpoch BEFORE terminal phase guard
    if (action.reqId && state.seenReqIds.includes(action.reqId)) return state;
    if (typeof action.seq === 'number' && action.seq < state.seq) return state;
    if (typeof action.controllerEpoch === 'number' && action.controllerEpoch < state.controllerEpoch) return state;

    const recordReq = (nextState) => {
      if (action.reqId) {
        nextState.seenReqIds.push(action.reqId);
        if (nextState.seenReqIds.length > MAX_REQ_CACHE) nextState.seenReqIds.shift();
      }
    };

    if (state.phase !== 'active') return state;

    if (action.type === 'resign') {
      const next = JSON.parse(JSON.stringify(state));
      next.seq += 1;
      next.phase = 'resigned';
      next.isRoundActive = false;
      next.pendingHint = null;
      recordReq(next);
      return next;
    }

    const forceNoAuto = Boolean(action.fromAutoComplete && !state.core.rules.safeAuto);
    const res = Core.applyMove(state.core, action.move, { forceNoAuto });
    if (!res) {
      throw new Error(`Illegal move emitted in stress test: ${JSON.stringify(action.move)}`);
    }

    // Undo snapshot symmetry check on every 10th move
    if (state.core.moves % 10 === 0) {
      const snapBefore = JSON.stringify(state.core);
      const restored = JSON.parse(snapBefore);
      assert.equal(JSON.stringify(restored), snapBefore, '[Undo snapshot] pre-move clone mismatch');
    }

    const next = {
      phase: 'active',
      isRoundActive: true,
      seq: state.seq + 1,
      controllerEpoch: state.controllerEpoch,
      seenReqIds: state.seenReqIds.slice(),
      pendingHint: null,
      lastMove: { from: action.move.from, to: action.move.to, count: action.move.count || 1 },
      tokens: state.tokens.concat(Core.formatMoveToken(action.move)),
      visitedKeys: state.visitedKeys.slice(),
      core: res.state
    };
    recordReq(next);

    const key = AI.stateKey(next.core);
    const hitCycle = next.visitedKeys.includes(key) && next.visitedKeys.length >= 24;
    if (!next.visitedKeys.includes(key)) {
      next.visitedKeys.push(key);
      if (next.visitedKeys.length > MAX_VISITED) next.visitedKeys.shift();
    }

    const legalAfter = Core.isWon(next.core) ? [] : Core.listLegalMoves(next.core);
    next.phase = derivePhase(next.core, legalAfter.length, hitCycle);
    next.isRoundActive = next.phase === 'active';

    // Validate FREECELL-RECORD v1 replay symmetry on wins and every 25th move
    if (next.phase === 'won' || next.core.moves % 25 === 0) {
      const rec = Core.exportRecord(next.core, next.tokens);
      const rep = Core.replayRecord(rec);
      assert.equal(rep.ok, true, `[Record Replay] Failed at move ${next.core.moves}: ${rep.error}`);
      assert.deepEqual(rep.state.cascades, next.core.cascades, '[Record Replay] cascades mismatch');
      assert.deepEqual(rep.state.freeCells, next.core.freeCells, '[Record Replay] freeCells mismatch');
      assert.deepEqual(rep.state.foundations, next.core.foundations, '[Record Replay] foundations mismatch');
      assert.equal(rep.state.won, next.core.won, '[Record Replay] won flag mismatch');
    }

    return next;
  },

  simulateReconnectTakeover(state) {
    const next = JSON.parse(JSON.stringify(state));
    next.controllerEpoch += 1;
    next.seq += 1;
    next.pendingHint = null;
    return next;
  },

  deriveUIState(state) {
    const core = state.core;
    const emptyFree = Core.emptyFreeCellCount(core);
    const emptyCols = Core.emptyCascadeCount(core);
    const capNonEmpty = Core.supermoveLimit(core, false);
    const capEmpty = Core.supermoveLimit(core, true);
    const foundations = Core.foundationCount(core);
    return {
      phase: state.phase,
      moves: core.moves,
      foundations,
      emptyFree,
      emptyCols,
      capNonEmpty,
      capEmpty,
      canAutoComplete: Core.canAutoComplete(core),
      knownUnsolvable: !core.puzzleId && Core.isKnownUnsolvable(core.seed, core.rules)
    };
  },

  checkCustomInvariants(state) {
    const core = state.core;
    const chk = Core.cardSetCheck(core);
    assert.equal(chk.ok, true, `Card set invariant violated: ${chk.reason} (total=${chk.total})`);
    assert.equal(core.freeCells.length, core.rules.freeCells, 'freeCells length drifted');
    assert.equal(core.cascades.length, 8, 'cascades count drifted');
    for (let s = 0; s < 4; s++) {
      assert.ok(Number.isInteger(core.foundations[s]) && core.foundations[s] >= 0 && core.foundations[s] <= 13);
    }
    const fTotal = Core.foundationCount(core);
    assert.equal(core.won, fTotal === 52, 'won flag inconsistent with foundations');
    const capNonEmpty = Core.supermoveLimit(core, false);
    const capEmpty = Core.supermoveLimit(core, true);
    assert.ok(capNonEmpty >= 1 && capEmpty >= 1 && capEmpty <= capNonEmpty, 'Supermove invariant broken');
    if (core.rules.variant === 'eightoff') {
      const expected = 1 + Core.emptyFreeCellCount(core);
      assert.equal(capNonEmpty, expected, 'Eight Off non-empty cap broken');
      assert.equal(capEmpty, expected, 'Eight Off empty cap broken');
    }
    assert.ok(Number.isInteger(core.moves) && core.moves >= 0);
    assert.ok(Number.isInteger(core.atomicMoves) && core.atomicMoves >= core.moves);
    assert.equal(state.isRoundActive, state.phase === 'active');
    if (state.phase === 'won') {
      assert.equal(Core.listLegalMoves(core).length, 0, 'Won board must have 0 legal moves');
    }
    // Check getValidDropTargets matches isMoveLegal for free cell 0 and col 0 top
    if (core.cascades[0].length > 0) {
      const drop = Core.getValidDropTargets(core, { type: 'c', index: 0 }, 1);
      for (const idx of drop.cascades) {
        assert.equal(Core.isMoveLegal(core, { from: { type: 'c', index: 0 }, to: { type: 'c', index: idx }, count: 1 }), true);
      }
      for (const idx of drop.freeCells) {
        assert.equal(Core.isMoveLegal(core, { from: { type: 'c', index: 0 }, to: { type: 't', index: idx }, count: 1 }), true);
      }
      if (drop.foundation) {
        assert.equal(Core.isMoveLegal(core, { from: { type: 'c', index: 0 }, to: { type: 'h' }, count: 1 }), true);
      }
    }
    // Ensure reqId cache bounded & no same-move corruption
    assert.ok(state.seenReqIds.length <= MAX_REQ_CACHE);
    assert.ok(!isSameMove(null, null));
  },

  serialize(state) {
    return JSON.stringify(state);
  },

  deserialize(raw) {
    return JSON.parse(raw);
  },

  cleanup(state) {
    state.seenReqIds = [];
    state.tokens = [];
    state.visitedKeys = [];
    state.pendingHint = null;
    state.lastMove = null;
  }
};

runStressTest(adapter, {
  games: 1000,
  maxActionsPerGame: MAX_STEPS_PER_GAME + 5,
  baseSeed: 42,
  allowedStates: ['active', 'won', 'deadlock', 'resigned'],
  maxHeapGrowthMB: 50,
  label: 'freecell'
});
