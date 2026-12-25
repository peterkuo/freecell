# FreeCell

**Pure strategy single-player FreeCell** — bit-exact Microsoft FreeCell deals (`#1`–`#32000`), smart click & multi-card Supermove drag, daily challenge QR races, symmetry-reduced heuristic solver (`Lv.1`–`Lv.6`), rule variants, 10 curated puzzles, 18 languages, and standalone offline HTML.

> Once published, live URL: `https://peterkuo.github.io/freecell/`
> Public catalog: `https://peterkuo.github.io/webApps/`

## Features

- **100% Microsoft FreeCell LCG deals (`#1`–`#32000`+)** — bit-for-bit compatible with classic Windows FreeCell (including famous unsolvable `#11982` with clear notice).
- **Exact Supermove capacity & smooth controls** — live capacity HUD `(1 + empty free cells) × 2^(empty columns excluding target)`, single-tap smart move, double-tap to foundation/cell, pointer drag-and-drop for full alternating runs (`touch-action: none`), **Safe Auto-Foundation** (toggleable), and one-click **Auto Complete** once all columns are non-increasing.
- **Unlimited `↶ Undo` / `↷ Forward`** — undoing rolls back both your move and any triggered safe auto-foundation moves as one atomic step. Click any entry in the Move Record to jump directly to that step.
- **Human-ceiling heuristic solver & `◎ Eval` (`Lv.1`–`Lv.6`)** — symmetry-reduced Weighted A\* / Best-First search running 100% client-side with zero server calls. Shows winnability confidence, minimum remaining moves estimate, deadlock detection, top-3 recommendations, and one-step auto-play (`▶ Play 1 Step`).
- **Rule variants synced end-to-end** — choose 2 / 3 / 4 (standard) / 5 free cells, **Standard FreeCell** (alternating colors), **Baker's Game** (same suit), or **Eight Off** (same suit, King-only empty columns, strict free-cell-bounded Supermove capacity), and toggle Safe Auto-Foundation. All variant codes sync into share links, QR codes, and `FREECELL-RECORD v1`.
- **10 curated puzzles & `FREECELL-RECORD v1`** — export/download `.txt` records, or paste saved records to restore and replay step by step.
- **18 languages & muji eye-friendly themes** — Pine Green (default), Warm Linen, Deep Navy, Low-Glare Dark felt themes plus 4-color colorblind-friendly suit option.
- **Dual-pane desktop / 3-tab full-viewport mobile (`0px` horizontal overflow)** — 8 columns neatly fit on `390×844` phones with adaptive vertical overlap and crisp oversized SVG corner indices.
- **Zero external dependencies & offline HTML** — press `Ctrl+S` / `⌘S` (or tap **Download offline HTML** in `?`) to save a single portable HTML file.

## Add to Home Screen & Offline Updates

- **iPhone / iPad (Safari):** Open the site URL, tap **Share** → **Add to Home Screen**, keep **Open as Web App** enabled.
- **Android (Chrome):** Open the site URL, open the browser menu → **Install app** or **Add to Home screen**.
- Normal browser tabs and catalog launches check for updates automatically when online; standalone home-screen copies update only when you tap **Check for updates and install** inside `?`. Downloaded `offline.html` copies stay fixed forever.

## Privacy & Analytics

Pure leisure, free, no login, no ads, no gambling. All game state, preferences, and statistics are saved locally in your browser. On the live GitHub Pages origin only, a single anonymous page-view hit (fixed path `/freecell/`, zero URL fragments/parameters/game data) is sent to GoatCounter (`https://taione.goatcounter.com/count`). Local, preview, installed offline, and downloaded HTML copies never send analytics.

## Development & Verification

```sh
node tools/prepare-preview.mjs
node tools/test-differential.mjs
node tools/test-properties.mjs
node tools/calibrate-levels.mjs
node tools/test-mutation.mjs
node tools/test-record-share.mjs
node --test tools/verify.mjs
node tools/test-e2e-edge.mjs
node tools/preview.mjs 4173
```

## License

I write under the pen name **TaiOne**, which sounds like Taiwan. Released under the [MIT License](LICENSE) © 2026 TaiOne.
