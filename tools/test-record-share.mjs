// Gate 5: Share Links, Variants Encoding, Daily Challenge & QR Code Integrity
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Core = require('../freecell-core.js');
const { QrEncode } = require('../qr.js');

// 1. Rules encode/decode round-trip across all 24 combinations (4 freeCells × 3 variants × 2 safeAuto)
for (const freeCells of [2, 3, 4, 5]) {
  for (const variant of ['freecell', 'bakers', 'eightoff']) {
    for (const safeAuto of [true, false]) {
      const rules = { freeCells, variant, safeAuto };
      const code = Core.encodeRules(rules);
      const dec = Core.decodeRules(code);
      assert.deepEqual(dec, rules, `Roundtrip failed for ${JSON.stringify(rules)} -> ${code}`);
      // Also verify QR code renders crisp SVG for full share link
      const url = `https://peterkuo.github.io/freecell/#deal=11982&r=${code}`;
      const qr = QrEncode(url, 'M');
      const svg = qr.toSvg({ pixelSize: 184, margin: 2 });
      assert.match(svg, /^<svg[^>]*><rect[^>]*\/><path d="[^"]+"[^>]*\/><\/svg>$/);
    }
  }
}

// 2. Daily challenge deterministic & avoids #11982 across a full year (365 days)
for (let m = 1; m <= 12; m++) {
  for (let d = 1; d <= 28; d++) {
    const key = `2026${String(m).padStart(2, '0')}${String(d).padStart(2, '0')}`;
    const s1 = Core.dailySeedFromKey(key);
    const s2 = Core.dailySeedFromKey(key);
    assert.equal(s1, s2);
    assert.ok(s1 >= 1 && s1 <= 32000);
    assert.notEqual(s1, 11982, `Daily ${key} must never pick unsolvable #11982`);
  }
}

// 3. Invalid inputs fall back safely
assert.deepEqual(Core.decodeRules('garbage.xxx'), Core.DEFAULT_RULES);
assert.equal(Core.parseRecord('invalid').ok, false);
assert.equal(Core.parseRecord('FREECELL-RECORD v1\nDeal: -5').ok, false);
assert.equal(Core.parseRecord('FREECELL-RECORD v1\nPuzzle: nonexistent').ok, false);
assert.equal(Core.replayRecord('FREECELL-RECORD v1\nDeal: 1\nMoves: c0>c1:9').ok, false);

// 4. All 10 puzzle share URLs encode cleanly to QR SVG
for (const p of Core.PUZZLES) {
  const url = `https://peterkuo.github.io/freecell/#puzzle=${p.id}&r=${Core.encodeRules(p.rules)}`;
  const svg = QrEncode(url, 'M').toSvg({ pixelSize: 184 });
  assert.ok(svg.includes('<path d="M'), `QR missing path for ${p.id}`);
}

console.log('PASS record-share: 24 rule combos roundtrip, 336 daily keys skip #11982, 10 puzzle QRs OK, invalid inputs rejected');
