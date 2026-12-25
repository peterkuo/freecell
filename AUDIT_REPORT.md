# FreeCell (`freecell`) — 6-Gate Quality Audit Report

- **Version**: `v001`
- **Date**: `2026-12-25`
- **Scope**: Pure client-side single-player FreeCell (`C:\projects\webApp\freecell`)
- **Single-Player Exception**: Approved by Poker Domain Lead — exempt from multiplayer AI fill, Pass & Play privacy veil, WebRTC P2P, and Mental Poker SRA encryption. Social/race play is implemented via bit-exact Microsoft deal numbers (`#1`–`#32000`), daily challenges, 10 curated puzzles, and QR share links.

## Summary Matrix

| Gate | Suite | Result | Evidence |
| --- | --- | --- | --- |
| 1. Differential Testing | `node tools/test-differential.mjs` | **PASS** | MS `#1` / `#11982` bit-exact vs Rosetta Code reference; `states=739`, `moves=14780`, 3 variants (`freecell`, `bakers`, `eightoff`) × 4 free-cell counts (`2/3/4/5`) 100% matched |
| 2. Property-Based Invariants | `node tools/test-properties.mjs` | **PASS** | 200 MS deals 52-card conservation (7/7/7/7/6/6/6/6), Supermove target-empty exclusion, Eight Off King-only & non-King buffer cap, 10/10 puzzles conserved & solvable, `FREECELL-RECORD v1` replay equivalence, terminal lock |
| 3. Level Calibration | `node tools/calibrate-levels.mjs` | **PASS** | L1–L6 strictly monotonic win rate & avg foundations, `0` illegal moves, P95 well below limits; **L6 MS `#1–#100` solve rate: `99/100 (99.0%)`**, P50=`5ms`, P95=`79ms` |
| 4. Targeted Mutation Testing | `node tools/test-mutation.mjs` | **PASS** | `12/12 (100%) KILLED` across LCG multiplier, Supermove empty exclusion, Eight Off King-only & cap, Safe Auto-Foundation, color/suit rules, AutoComplete, `#11982`, duplicate card, record header, move counter |
| 5. Record / Variants / Share / QR | `node tools/test-record-share.mjs` | **PASS** | 24 rule combos (`4×3×2`) roundtrip, 336 daily keys deterministically skip `#11982`, 10 puzzle QRs render valid SVG, invalid inputs rejected safely |
| 6. Kit Verify + Real Edge CDP E2E | `node --test tools/verify.mjs` & `node tools/test-e2e-edge.mjs` | **PASS** | `16/16` static/kit tests pass; headless Microsoft Edge CDP `desktop(1280x800)=0px`, `mobile(390x844)=0px` (`8cols=45px`, `3tabs`), `#11982` banner, `eval-MS1=65m`, `auto-complete=52/52`, `qr-svg=184x184`, Undo/Forward/IO/DeepLink OK, standalone `file://` `offline.html` OK, `0` console/runtime errors |

## Gate 3 Calibration Breakdown (30 Fixed MS Deals: `#1, #8, ..., #204`)

| Level | Wins | Win Rate | Avg Foundations | Illegal Moves | P95 Time | Budget Limit |
| --- | --- | --- | --- | --- | --- | --- |
| Lv.1 | 0/30 | 0.0% | 2.4 / 52 | 0 | 0 ms | ≤ 400 ms |
| Lv.2 | 2/30 | 6.7% | 8.6 / 52 | 0 | 0 ms | ≤ 400 ms |
| Lv.3 | 5/30 | 16.7% | 13.2 / 52 | 0 | 3 ms | ≤ 400 ms |
| Lv.4 | 9/30 | 30.0% | 21.8 / 52 | 0 | 8 ms | ≤ 400 ms |
| Lv.5 | 25/30 | 83.3% | 44.4 / 52 | 0 | 44 ms | ≤ 400 ms |
| Lv.6 | 29/30 | 96.7% | 50.4 / 52 | 0 | 141 ms | ≤ 1000 ms |

Bulk check — **L6 on MS `#1–#100`**: **99/100 (99.0%)**, P50 = `5ms`, P95 = `79ms`.

## Known Pending Manual Checks
- Real iOS Safari / Android Chrome touch drag ergonomics & home-screen installation check (simulated at `390×844` via headless Edge CDP; physical hardware not yet tested).
- GitHub repository creation & Pages deployment deferred per secondary rate-limit cooldown strategy (see `docs/HANDOFF.md`).
