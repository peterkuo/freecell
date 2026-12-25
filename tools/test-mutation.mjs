// Gate 4: Isolated Targeted Mutation Testing (12 P0/P1 Mutants — 100% MUST BE KILLED)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const CORE_SRC = readFileSync(new URL('../freecell-core.js', import.meta.url), 'utf8');

function loadMutant(target, replacement) {
  assert.ok(CORE_SRC.includes(target), `Mutation target not found: ${target}`);
  const mutated = CORE_SRC.replace(target, replacement);
  const mod = { exports: {} };
  runInNewContext(mutated, { module: mod, exports: mod.exports, BigInt, Uint8Array, Set, Map, Math, Number, String, Array, Object, Error, RegExp, console });
  return mod.exports;
}

function testOracle(Core) {
  // 1. MS #1 & #11982 LCG check (multiple positions to avoid single-seed bit collision)
  const d1 = Core.dealMicrosoft(1);
  if (Core.cardCode(d1.cascades[0][0]) !== 'DJ' || Core.cardCode(d1.cascades[1][0]) !== 'D2' ||
      Core.cardCode(d1.cascades[7][5]) !== 'C10') throw Error('bad-lcg');
  const d11 = Core.dealMicrosoft(11982);
  if (Core.cardCode(d11.cascades[0][0]) !== 'HA') throw Error('bad-lcg-11982');

  // 2. Supermove target-empty exclusion
  const smSt = {
    seed: 1, rules: { freeCells: 4, variant: 'freecell', safeAuto: true },
    freeCells: [-1, -1, -1, -1], foundations: [0, 0, 0, 0],
    cascades: [[0], [1], [2], [3], [4], [5], [], []], moves: 0, atomicMoves: 0
  };
  if (Core.supermoveLimit(smSt, true) !== 10) throw Error('bad-supermove-empty');

  // 3. Eight Off non-King empty & capacity check
  const eoSt = {
    ...smSt,
    rules: { freeCells: 4, variant: 'eightoff', safeAuto: true },
    freeCells: [-1, 10, 11, 12],
    cascades: [[Core.parseCard('QS')], [Core.parseCard('KS')], [2], [3], [4], [5], [6], []]
  };
  if (Core.isMoveLegal(eoSt, { from: { type: 'c', index: 0 }, to: { type: 'c', index: 7 }, count: 1 })) throw Error('eightoff-non-king');
  if (Core.supermoveLimit(eoSt, false) !== 2) throw Error('eightoff-cap');

  // 4. Safe auto-foundation must NOT prematurely auto-send red 3 when black 2s missing
  const saSt = { ...smSt, foundations: [0, 2, 0, 0] };
  if (Core.isSafeAutoFoundation(saSt, Core.parseCard('3D'))) throw Error('unsafe-auto');

  // 5. Color alternation check in standard FreeCell
  if (Core.canStackOnCard(Core.parseCard('5C'), Core.parseCard('4S'), 'freecell')) throw Error('same-color-stack');

  // 6. Baker's Game requires exact same suit
  if (Core.canStackOnCard(Core.parseCard('5C'), Core.parseCard('4S'), 'bakers')) throw Error('bakers-diff-suit');

  // 7. AutoComplete check fails on unsorted column
  const notAuto = { ...smSt, cascades: [[1, 10], [], [], [], [], [], [], []] };
  if (Core.canAutoComplete(notAuto)) throw Error('bad-autocomplete');

  // 8. Known unsolvable #11982 detection
  if (!Core.isKnownUnsolvable(11982, { freeCells: 4, variant: 'freecell', safeAuto: true })) throw Error('miss-11982');

  // 9. Card conservation check catches duplicates even when total count is 52
  const dupDeck = Core.createGame({ seed: 1 });
  dupDeck.cascades[0][0] = dupDeck.cascades[1][0];
  if (Core.cardSetCheck(dupDeck).ok) throw Error('miss-dup');

  // 10. Record header validation rejects invalid headers
  if (Core.parseRecord('SOLITAIRE-RECORD v1\nDeal: 1').ok) throw Error('bad-header');

  // 11. Daily seed skips #11982
  for (let d = 1; d <= 31; d++) {
    const key = `202612${String(d).padStart(2, '0')}`;
    if (Core.dailySeedFromKey(key) === 11982) throw Error('daily-hit-11982');
  }

  // 12. applyMove increments moves cleanly
  const g1 = Core.createGame({ seed: 1 });
  const r = Core.applyMove(g1, { from: { type: 'c', index: 0 }, to: { type: 't', index: 0 }, count: 1 });
  if (!r || r.state.moves !== 1) throw Error('move-count');
}

// Baseline must pass!
testOracle(loadMutant('const MAX_MS_DEAL = 32000;', 'const MAX_MS_DEAL = 32000;'));

const MUTANTS = [
  ['M01-lcg-multiplier', '214013n', '214015n'],
  ['M02-supermove-empty-col', 'targetIsEmptyCol ? Math.max(0, rawEmptyCols - 1) : rawEmptyCols', 'rawEmptyCols'],
  ['M03-eightoff-allow-non-king', "if (variant === 'eightoff' && faceOf(lead) !== 12) return false;", "if (false) return false;"],
  ['M04-eightoff-supermove-cap', "if (state.rules.variant === 'eightoff') {\n      return 1 + emptyFree;\n    }", "if (false) { return 1 + emptyFree; }"],
  ['M05-safe-auto-unsafe', 'return state.foundations[opp1] >= f && state.foundations[opp2] >= f;', 'return true;'],
  ['M06-alt-color-broken', "if (variant === 'freecell') return colorOf(targetTop) !== colorOf(movingLead);", "if (variant === 'freecell') return true;"],
  ['M07-bakers-same-suit', 'return suitOf(targetTop) === suitOf(movingLead);', 'return true;'],
  ['M08-autocomplete-check', 'if (faceOf(col[i]) < faceOf(col[i + 1])) return false;', 'if (false) return false;'],
  ['M09-miss-11982', 'KNOWN_UNSOLVABLE_MS.has(n)', 'false'],
  ['M10-dup-card-blind', "if (id < 0 || id > 51 || seen[id]) return { ok: false, reason: 'dup-or-bad-col-' + c, total };", "if (id < 0 || id > 51) return { ok: false, reason: 'bad', total };"],
  ['M11-bad-record-header', "if (!lines.length || lines[0] !== 'FREECELL-RECORD v1')", 'if (!lines.length)'],
  ['M12-apply-move-no-inc', 'next.moves += 1;', 'next.moves += 0;']
];

let killed = 0;
for (const [name, tgt, rep] of MUTANTS) {
  const m = loadMutant(tgt, rep);
  let died = false;
  try { testOracle(m); } catch { died = true; }
  assert.equal(died, true, `SURVIVOR mutant: ${name}`);
  killed++;
}

console.log(`PASS mutation: ${killed}/${MUTANTS.length} (100%) KILLED`);
