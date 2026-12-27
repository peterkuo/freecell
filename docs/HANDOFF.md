# 專案交接｜新接龍 (`freecell`)

## 目標與使用情境
- 撲克牌類家族第 7 款作品「新接龍 (`freecell`)」：100% 相容微軟經典 FreeCell 編號局 (`#1`–`#32000`)、精準 Supermove 拖曳與智慧單擊、安全自動收牌、無限悔棋與前進、對稱去重啟發式求解器（Lv.1–Lv.6＋「◎ 評估」）、變體規則選項化（2–5 格、標準 / Baker's Game / Eight Off、安全自動收牌開關）、10 題經典殘局、`FREECELL-RECORD v1` 牌譜匯出入、每日挑戰與 QR 分享競速。
- 全裝置支援，優先確保桌機 `1280×800` 單頁雙欄與手機 `390×844` 滿版 8 列配底部 3 輕分頁（0px 水平溢出）。

## 使用者已確認的偏好、專案例外及原因
- **單人紙牌專案例外（撲克總控窗口核准）**：免除多人 AI 補位、同機防偷窺遮罩、線上 P2P 與 Mental Poker SRA 加密；改以經典編號局 `#1–#32000`＋每日挑戰連結與 QR 競速落實社交互動。
- **GitHub 建倉冷卻策略**：因帳號短時間連續建倉觸發 GitHub secondary rate limit 冷卻期，**本次僅完成本機 Git 初始提交，暫勿執行 `gh repo create`**，待冷卻後由總控窗口統一補建倉推送並同步 `webApps`。
- 筆名 `by TaiOne`（R042 純文字不可點擊），問號底部外連 `https://peterkuo.github.io/webApps/`，MIT 授權（2026 TaiOne）。

## 檔案分工、資料保存、版本與快取機制
- 核心與介面：`freecell-core.js`（純邏輯、MS LCG、Supermove、Safe Auto、10 題庫、`FREECELL-RECORD v1`）、`freecell-ai.js`（Symmetry-Reduced Weighted A* / Best-First、L1–L6、◎ 評估）、`poker-cards.js`（共用純 SVG 牌面）、`qr.js`（共用純 JS QR 編碼）、`app.js`（UI/Pointer 拖曳/狀態儲存）、`locales.js`（18 語系）、`style.css`（四款護眼桌布＋響應式 8 列）、`index.html`。
- 工具與快取：`sw.js`（瀏覽器自動查版與安裝版手動更新快取隔離）、`site.js`（GoatCounter 僅正式站 `/freecell/` 匿名單次計數）、`download.js`（`Ctrl+S`/`⌘S`）、`versions.js`（歷史版本按需載入）、`offline.html`（`node tools/offline.mjs` 建置）、`version.js`（`v001`）。
- 本機儲存鍵（含 `schemaVersion: 1` 與 `try/catch` 安全包裝）：`freecell:v1:prefs`、`freecell:v1:stats`（依 `variant-freeCells` 分離統計）、`freecell:v1:game`。

## 單檔離線版產生與驗收、授權和素材來源
- `node tools/prepare-preview.mjs` 自動重建 `offline.html`；已通過 `tools/verify.mjs` 16/16 與 headless Edge `file://` 開啟測試（52 張 SVG 牌面完整渲染、保留 R042 `moreAppsLink` 單一白名單外連）。
- 100% 原創／沿用家族共用 MIT 模組，PNG 圖示（180/192/512）由 `tools/gen-icons.mjs` 程式繪製，零外部圖片/字型/CDN。

## 本次更新的通用偏好與範本同步狀態
- 查核日期：2026-12-25。已完整閱讀 `C:\projects\AGENTS.md`、`webApp/AGENTS.md`、`webapp-kit/{AGENTS,START,design,publishing,languages,legal}.md`、`POKER-GAME-SPEC.md` 與 `KNOWLEDGE-POKER.md`。
- 新專案尚無 `.webapp-kit` 基準，屬獨立首版實作，已對齊 R030/R034/R037/R042/R053 與撲克憲法全部適用條款。

## 共用 webApps.html 與 GitHub 公開 webApps 目錄各自的登記及驗收狀態
- **尚未登記**：因冷卻期尚未執行 `gh repo create`，`webApps` 公開目錄與 Local `webApps.html` 將於冷卻後補發布時一併同步登記。

## 本機預覽、測試、建置及發布指令
```powershell
cd C:\projects\webApp\freecell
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

## 一鍵補發布指令（待 GitHub 建倉冷卻後執行）
```powershell
cd C:\projects\webApp\freecell
# 1. 建立公開 repo（確認無同名後執行）
gh repo create peterkuo/freecell --public --source=. --remote=origin --description "Classic FreeCell card game with Microsoft deals (#1–#32000), Supermove drag, daily QR races, Lv.1–6 solver, variants, 18 languages, and offline HTML."
# 2. 推送 main 並開啟 GitHub Pages (main branch, root /)
git push -u origin main
gh api --method POST repos/peterkuo/freecell/pages -f "source[branch]=main" -f "source[path]=/"
# 3. 設定網站 Homepage URL
gh repo edit peterkuo/freecell --homepage "https://peterkuo.github.io/freecell/"
# 4. 確認 Pages 上線後登記 Local 清單並同步公開目錄 webApps
cd C:\projects\webApp\webapp-kit
node tools/catalog.mjs --add freecell "FreeCell"
node tools/publish-app.mjs freecell --sync
node tools/catalog.mjs --refresh
```

## GitHub 儲存庫、分支、Pages 來源、正式網址
- 預期儲存庫：`https://github.com/peterkuo/freecell`（**尚未建立**，冷卻後執行上方指令）
- 預期分支與 Pages 來源：`main` 根目錄 (`/`)
- 預期正式網址：`https://peterkuo.github.io/freecell/`
- 本機 Git：已完成 `git init -b main` 並即將建立 `v001` 初始提交。

## 統計、搜尋驗證及索引狀態
- GoatCounter 端點 `https://taione.goatcounter.com/count`（路徑 `/freecell/`，僅正式站單次匿名請求，已於 `verify.mjs` 模擬驗收；待正式上線後再核對實送）。
- Google Search Console：尚未設定（發布後另行評估）。

## 已測項目與結果、實機待測項目
- 詳見 [AUDIT_REPORT.md](../AUDIT_REPORT.md)：
  - Gate 1 差分測試：**PASS**（MS `#1`/`#11982` bit-exact、739 狀態 / 14,780 步）
  - Gate 2 屬性不變量：**PASS**（200 局守恆、Supermove/Eight Off 精確、10/10 題可解、牌譜重放與終局鎖定）
  - Gate 3 L1–L6 校準：**PASS**（單調遞增 `0%→6.7%→16.7%→30.0%→83.3%→96.7%`，0 非法步，L6 MS `#1–#100` **`99/100 (99.0%)`** P50=`5ms` P95=`79ms`）
  - Gate 4 定向突變測試：**PASS**（`12/12 = 100% KILLED`）
  - Gate 5 分享/變體/每日/QR：**PASS**（24 組規則往返、336 每日避開 `#11982`、10 題 QR SVG）
  - Gate 6 Kit Verify (`16/16`) + Headless Edge CDP 雙視窗 E2E：**PASS**（`1280×800` `0px`、`390×844` `0px` / 8 列 `45px` / 3 分頁、`#11982` 橫條、MS `#1` 評估 65 步、`pz10` 自動收完 52/52、QR `184×184`、離線 `file://` OK、0 error）
- **待實機驗收**：iOS Safari / Android Chrome 真機觸控拖曳整疊手感、加入主畫面獨立安裝與更新隔離、發布後線上 Pages 與 GoatCounter 入帳。

## 七點式靜態審查與千局無頭壓測（2026-12-26）
- 新增 [tools/state-test.mjs](../tools/state-test.mjs)（`import { Invariants, runStressTest } from '../../webapp-kit/tools/shared-invariants.mjs'`），涵蓋 24 種規則組合、微軟編號局、每日挑戰、`#11982`、10 題經典殘局、10% 重複 `reqId` 冪等、10% 舊 `seq` 亂序丟棄、5% `controllerEpoch` 切換、純 JSON 與 `FREECELL-RECORD v1` 序列化往返、52 張牌守恆與每 100 局記憶體穩定。
- **最小局部 Diff 修復（5 項）**：
  1. `app.js` `runAutoComplete()`：`safeAuto: true` 時改以視覺動畫逐張飛牌、完成後僅寫入觸發全場安全自動收牌的單一原子 token（修掉匯出牌譜／重整重放報 `illegal-move-at-2`），並補齊 `autoTimer` 競態防護與 `Undo` 取消動畫還原。
  2. `freecell-core.js`：`isMoveLegal()` 補 `Number.isInteger()` 防 `NaN`/`Infinity`/小數索引拋 `TypeError`；`parseRecord()` 驗證 `Daily:` 須符合 8 碼日期格式（不再靜默回落 `#1`）。
  3. `app.js`：`storageRead()` 排除 JSON 陣列、`statsMap.buckets` 排除陣列（避免 `JSON.stringify` 靜默遺失統計）、`boot()` 保護 `Array.isArray(saved.tokens)` 與有限數 `elapsedSec`。
  4. `app.js`：`pointerdown` 補 `!dragState` 單指標鎖、集中式 `cleanup()`（綁定 `pagehide`/`pageshow`）與 `cancelDrag()` 防殘留鬼牌與計時器、雙擊執行後重置 `lastClickStamp` 防三擊誤發、提示高亮補空欄/空格安全判斷。
  5. `freecell-ai.js` `stateKey()`：4 疊收牌計數改以固定單字元編碼，消除 `[1,11,2,3]` 與 `[11,1,2,3]` 前綴碰撞。
- **驗收結果**：
  - `node tools/state-test.mjs`：**PASS: [freecell] 1000 games, 0 errors**
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node --test tools/verify.mjs`：**16/16 PASS**
  - `stability-lint.mjs`：**0 error(s), 0 warn(s)**
  - `test-differential.mjs` / `test-properties.mjs` / `test-mutation.mjs` (12/12) / `test-record-share.mjs` / `test-e2e-edge.mjs`：**全過**（`e2e`：`desktop/mobile=0px`、`auto-complete=52/52`、`offline-file=OK`、`errors=0`；初跑一次因 3600ms 等待邊界未完，複跑確認 52/52 0 錯誤）
- **專案例外備註**：新接龍屬核准之全明牌單人紙牌，略過 P2P 多人與 `sanitizeStateForPlayer`；`docs/REVIEW.md` 維持未追蹤不提交。
- `[KNOWN_BUGS_CANDIDATE]` [自動收牌與牌譜重放不一致] 啟用 `safeAuto` 時若一鍵 Auto Complete 逐張以 `forceNoAuto: true` 寫入移動 token，匯出牌譜或重整頁面以預設 `safeAuto` 重放會在第一步自動吸走後牌並於後續 token 報 `illegal-move` -> 應在動畫結束後僅提交單一原子觸發 token（中途取消或 Undo 還原 `baseState`），並以無頭壓測覆蓋 `safeAuto: true` 收官牌譜往返。

## v002 REVIEW.md Top 3 與關鍵 Bug 修繕（2026-12-26）
- **新版號**：`v002`（`version.js` 已升級並重建 `offline.html`）
- **修繕項目**：
  1. **Top 1（解除頂欄誤導＋防誤觸 R099）**：將 `#levelSelect` 從 `.topbar` 移入 `#paneSide .panel-eval`（標示為「軍師深度」）；牌局進行中點擊「↺ 新一局」（`#tableNewBtn`）需於 3.5 秒內再次點擊確認，並顯示按鈕變色與 Top-Layer Toast 提醒，避免誤毀進度。
  2. **Top 2（消滅重複控制項＋手機單手 44px 熱區 R100）**：牌桌下方 `.table-bottom-bar` 統一為全場唯一 `↶ 悔棋` / `↷ 前進` / `提示` / `☰ 模式` / `↺ 新一局` 操作列（手機 `min-height: 44px`，0px 水平溢出），移除右欄重複 `Undo`/`New`；`#autoCompleteBtn` 獨立置於上方並移除 `✨` emoji；`Move Record` 標題列精簡為僅保留 `存 / 讀牌譜`（手機 `.mini-btn` 拉至 `44px`），`今日挑戰` / `重玩同局` / `題庫` 同步整合進 `☰ 模式` 快捷區；點擊 `#tableHintBtn` 後亦會即時顯示 `#mobileEvalBar`。
  3. **Top 3（清理 `#modeDialog`＋過關戰績分享）**：移除 `#modeDialog` 重複外觀區（統一收歸 `？` 對話框），明確區分「套用規則開新隨機局」、「指定編號局（含 `#11982` 一鍵直開）」與「套用所選規則開今日挑戰」；過關後分享連結附帶 `&target=moves.sec` 與步數／時間挑戰文案，對手開啟深連結可於牌桌頂部看到挑戰目標橫條；殘局分享連結不再附帶無效 `&r=`；點擊 `Cap` 顯示整疊上限白話公式說明。
  4. **細節 Bug 修復**：修正 `app.js` 拖放命中目標失敗後重複觸發座標備援 `explainIllegalMove()`；修正 `freecell-core.js` `findBestSmartMove()` 在 `safeAuto: false` 時優先移往合法牌堆而非強制送往集牌區；移除 `style.css` 未使用的 `.is-selected` 死碼；同步補齊 `locales.js` 18 語系鍵值。
- **驗收結果**：
  - `node --test tools/verify.mjs`：**16/16 PASS**
  - `test-differential.mjs` / `test-properties.mjs` / `test-mutation.mjs` (12/12) / `test-record-share.mjs` / `state-test.mjs` (1000 games, 0 errors)：**全過**
  - `stability-lint.mjs freecell`：**0 error(s), 0 warn(s)**
  - `test-e2e-edge.mjs`：**PASS**（`desktop(1280x800)=0px`、`mobile(390x844)=0px`、`8cols=45px`、`auto-complete=52/52`、`offline-file=OK`、`errors=0`）
  - `stability-smoke.mjs freecell`：**5/5 gates PASS**

## 版面規範對齊修正（POKER-GAME-SPEC.md，2026-12-27）
- **對齊項目（單人紙牌略過多人座位方位標示）**：
  1. **桌機 `>= 960px` 左側 100% 全滿屏大牌桌**（`style.css`、`app.js`）：比照 `tripeaks-solitaire` 以 CSS Grid＋`.workspace { display: contents }` 將 `.topbar` 收進右側欄（`308px–344px`）最上方（零重複 DOM id、不影響手機頂列），左側牌桌從頂到底滿屏（`1280×800` 實測 `top=10/10`、`h=782px`）；放寬 `.pile-slot` 桌機 `max-height: clamp(118px, 20dvh, 168px)` 避免擠壓並調整桌機堆疊間距上限至 `40px`，牌寬自適應達 `104px`。
  2. **疊牌與空槽零遮擋＋Hit-Test**（`style.css`、`app.js`、`tools/test-e2e-edge.mjs`）：`.pile-slot` 與 `.cascade-col` 外層容器及空槽改設 `pointer-events: none`（空槽同步 `z-index: 0`），僅牌按鈕設 `pointer-events: auto`；拖放判定改以 `getBoundingClientRect()` 進行，確保空槽不遮擋點擊且拖放至暫存格／收牌堆／空欄皆精準命中。
  3. **消滅偽按鈕與結算彈窗 `×` 關閉鍵**（`index.html`、`style.css`、`app.js`）：`#evalStatusTag` 由 `<span>` 改為真正可切換評估開關的 `<button>`（同步 `aria-pressed`、文字與清除殘留分析，手機觸控高 `>= 44px`）；`#roundResult` 補右上角低調 `#resultDismissBtn`（`×`，支援 `Escape` 關閉並維持 `resultDismissed` 狀態供檢視牌面），並提高覆蓋層 `z-index: 30`。
- **驗收結果**：
  - `node tools/offline.mjs`：已重建 `offline.html`
  - `node --test tools/verify.mjs`：**16/16 PASS**
  - `stability-lint.mjs freecell`：**0 error(s), 0 warn(s)**
  - `node tools/test-e2e-edge.mjs`：**PASS**（`desktop(1280x800)=0px (top=10/10, h=782, cardW=104px, hitTest=OK, dragDrop=OK)`、`evalToggleBtn=OK`、`dismissX=OK`、`mobile(390x844)=0px (8cols=45px, 3tabs)`、`auto-complete=52/52`、`offline-file=OK`、`errors=0`）

## 已知限制與下一步
- 本機無已發布舊版，因此 `history/index.json` 為 `[]`（符合 R009 首發規則）。
- `locales.js` 中 15 個非中英文語系目前核心按鈕與更新說明皆已本地化，部分長段落操作說明沿用英文清晰備援（未來 `v002` 可逐語系深化潤飾）。
- **下一步**：待 GitHub 建倉冷卻結束，由總控窗口依上方「一鍵補發布指令」建倉推送、開啟 Pages、驗證正式站並同步 `webApps` 與 Local 清單。

## Wave 2 撲克規範收官對齊（`v004`｜2026-12-27）
- **註記**：純單人接龍，依指示不加 P2P 連線大廳或多人側欄。
- **對齊項目**：`R163` 綠絨桌校準護眼配色（6 色票＋自訂 `<input type="color">`＋深色 token 化＋`localStorage` 持久化）、`R095`（移除 `t()` 原始 key fallback）、`R100`（語系移入 `#helpDialog`）、`R105`/`R154`/`R168`（`#helpDialog` 置首），重建 `offline.html`。
- **驗證結果**：`verify.mjs` 16/16、`test-differential`、`test-properties`、`test-record-share`、`test-e2e-edge`（含 R115 `setDownloadBehavior: deny`、R100/R163/R168 斷言）、`stability-lint` **0 error / 0 warn**、`stability-smoke` **8/8**（疊牌 `.ccard` 預期重疊 warn 57 筆）全數通過。
