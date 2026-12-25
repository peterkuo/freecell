// Gate 1: Independent Reference Model Differential Testing
// Does NOT import move/deal helpers from freecell-core.js for its reference logic.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const Core = createRequire(import.meta.url)('../freecell-core.js');

// Reference Microsoft FreeCell #1 layout (published Rosetta Code canonical output)
const REF_DEAL_1 = [
  ['JD', 'KD', '2S', '4C', '3S', '6D', '6S'],
  ['2D', 'KC', 'KS', '5C', 'TD', '8S', '9C'],
  ['9H', '9S', '9D', 'TS', '4S', '8D', '2H'],
  ['JC', '5S', 'QD', 'QH', 'TH', 'QS', '6H'],
  ['5D', 'AD', 'JS', '4H', '8H', '6C'],
  ['7H', 'QC', 'AS', 'AC', '2C', '3D'],
  ['7C', 'KH', 'AH', '4D', 'JH', '8C'],
  ['5H', '3H', '3C', '7S', '7D', 'TC']
];

// Independent reference helpers
const R_SUIT = ['C', 'D', 'H', 'S'];
const R_RANK = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const rSuit = id => Math.floor(id / 13);
const rFace = id => id % 13;
const rRed = id => rSuit(id) === 1 || rSuit(id) === 2;
const rCode = id => R_SUIT[rSuit(id)] + R_RANK[rFace(id)];
const normTen = s => s.replace('T', '10');

function refSupermoveCap(st, dstEmpty) {
  const ef = st.freeCells.filter(x => x === -1).length;
  if (st.rules.variant === 'eightoff') return 1 + ef;
  const ec = st.cascades.filter(c => c.length === 0).length - (dstEmpty ? 1 : 0);
  return (1 + ef) * (2 ** Math.max(0, ec));
}

function refCanStack(top, lead, variant) {
  if (rFace(top) !== rFace(lead) + 1) return false;
  if (variant === 'freecell') return rRed(top) !== rRed(lead);
  return rSuit(top) === rSuit(lead);
}

function refIsLegal(st, mv) {
  if (mv.from.type === mv.to.type && mv.from.index === mv.to.index) return false;
  const cnt = mv.count ?? 1;
  let cards;
  if (mv.from.type === 't') {
    if (cnt !== 1) return false;
    const c = st.freeCells[mv.from.index];
    if (c == null || c === -1) return false;
    cards = [c];
  } else if (mv.from.type === 'c') {
    const col = st.cascades[mv.from.index];
    if (!col || cnt < 1 || cnt > col.length) return false;
    cards = col.slice(col.length - cnt);
    for (let i = 0; i < cards.length - 1; i++) {
      if (!refCanStack(cards[i], cards[i + 1], st.rules.variant)) return false;
    }
  } else return false;

  const lead = cards[0];
  if (mv.to.type === 'h') return cnt === 1 && st.foundations[rSuit(lead)] === rFace(lead);
  if (mv.to.type === 't') return cnt === 1 && st.freeCells[mv.to.index] === -1;
  if (mv.to.type === 'c') {
    const dst = st.cascades[mv.to.index];
    if (!dst) return false;
    const dstEmpty = dst.length === 0;
    if (cnt > refSupermoveCap(st, dstEmpty)) return false;
    if (dstEmpty) return st.rules.variant === 'eightoff' ? rFace(lead) === 12 : true;
    return refCanStack(dst[dst.length - 1], lead, st.rules.variant);
  }
  return false;
}

function refSafeAuto(st, cardId) {
  const s = rSuit(cardId);
  const f = rFace(cardId);
  if (st.foundations[s] !== f) return false;
  if (st.rules.variant !== 'freecell') return true;
  if (f <= 1) return true;
  const opps = rRed(cardId) ? [0, 3] : [1, 2];
  return st.foundations[opps[0]] >= f && st.foundations[opps[1]] >= f;
}

function refRng(seed) {
  let x = seed >>> 0;
  return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}

// 1. Bit-exact Microsoft FreeCell #1 layout comparison
const d1 = Core.dealMicrosoft(1);
for (let c = 0; c < 8; c++) {
  assert.equal(d1.cascades[c].length, REF_DEAL_1[c].length, `col ${c} length`);
  for (let r = 0; r < REF_DEAL_1[c].length; r++) {
    const expectedRS = normTen(REF_DEAL_1[c][r]);
    const expSuit = expectedRS.slice(-1);
    const expRank = expectedRS.slice(0, -1);
    const got = rCode(d1.cascades[c][r]);
    assert.equal(got, expSuit + expRank, `MS #1 mismatch at col=${c} row=${r}`);
  }
}

// 2. Microsoft #11982 top row verification
const d11982 = Core.dealMicrosoft(11982);
const expectedTop11982 = ['HA', 'SA', 'H4', 'CA', 'D2', 'S6', 'S10', 'SJ'];
for (let c = 0; c < 8; c++) {
  assert.equal(rCode(d11982.cascades[c][0]), expectedTop11982[c], `MS #11982 top card mismatch col ${c}`);
}
assert.equal(Core.isKnownUnsolvable(11982, { freeCells: 4, variant: 'freecell', safeAuto: true }), true);
assert.equal(Core.isKnownUnsolvable(11982, { freeCells: 5, variant: 'freecell', safeAuto: true }), false);
assert.equal(Core.isKnownUnsolvable(11982, { freeCells: 4, variant: 'bakers', safeAuto: true }), false);

// 3. Differential move legality & safe-auto check across variants and 2/3/4/5 free cells
const rng = refRng(20261225);
let checkedMoves = 0;
let checkedStates = 0;
const variants = ['freecell', 'bakers', 'eightoff'];
const fcCounts = [2, 3, 4, 5];

for (let g = 0; g < 60; g++) {
  const variant = variants[g % variants.length];
  const freeCells = fcCounts[g % fcCounts.length];
  const safeAuto = (g % 2) === 0;
  let st = Core.createGame({ seed: g * 137 + 1, rules: { variant, freeCells, safeAuto } });

  for (let step = 0; step < 30; step++) {
    checkedStates++;
    // Compare supermove cap for empty and non-empty destinations
    assert.equal(Core.supermoveLimit(st, false), refSupermoveCap(st, false));
    assert.equal(Core.supermoveLimit(st, true), refSupermoveCap(st, true));

    // Sample random candidate moves including illegal supermoves & non-king empties
    for (let k = 0; k < 20; k++) {
      const ft = rng() < 0.2 ? 't' : 'c';
      const fi = Math.floor(rng() * (ft === 't' ? freeCells : 8));
      const tt = rng() < 0.15 ? 'h' : rng() < 0.3 ? 't' : 'c';
      const ti = tt === 'h' ? 0 : Math.floor(rng() * (tt === 't' ? freeCells : 8));
      const cnt = ft === 'c' && tt === 'c' ? 1 + Math.floor(rng() * 5) : 1;
      const mv = { from: { type: ft, index: fi }, to: tt === 'h' ? { type: 'h' } : { type: tt, index: ti }, count: cnt };
      assert.equal(Core.isMoveLegal(st, mv), refIsLegal(st, mv), `Differential mismatch g=${g} step=${step} mv=${JSON.stringify(mv)}`);
      checkedMoves++;
    }

    // Check safe auto-foundation agreement on all exposed cards
    for (const cid of st.freeCells) {
      if (cid !== -1) assert.equal(Core.isSafeAutoFoundation(st, cid), refSafeAuto(st, cid));
    }
    for (const col of st.cascades) {
      if (col.length) assert.equal(Core.isSafeAutoFoundation(st, col[col.length - 1]), refSafeAuto(st, col[col.length - 1]));
    }

    const legal = Core.listLegalMoves(st);
    if (!legal.length) break;
    const chosen = legal[Math.floor(rng() * legal.length)];
    const res = Core.applyMove(st, chosen);
    assert.ok(res && Core.cardSetCheck(res.state).ok);
    st = res.state;
  }
}

console.log(`PASS differential: MS#1/#11982 bit-exact, states=${checkedStates}, moves=${checkedMoves}, variants=3×4fc OK`);
