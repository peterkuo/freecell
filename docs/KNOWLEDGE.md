# 新接龍 (`freecell`)｜專案知識庫

> 最後更新：2026-12-25（`v001` 首版完成，6 道品質驗收全過）
> 搭配跨家族共享知識庫 `C:\projects\webApp\webapp-kit\docs\KNOWLEDGE-POKER.md` 使用；本檔僅記錄本專案專屬決策、例外與技術真相。

## ⚠️ 待裁決衝突／待確認是否過時

（目前無）

## 🎯 第一層：願景、憲法與真人原話（神聖不可動區）

> 僅在使用者明確拍板後才可增修或廢止；壓縮時不得自動刪除或改寫。

### 專案例外核准紀錄（由撲克總控窗口核准）
- **單人純策略紙牌例外**：新接龍本質為全明牌單人純策略紙牌，免除「多人 AI 補位、同機防偷窺、線上 P2P 與 Mental Poker 加密」；改以 **「Microsoft FreeCell 經典編號局（`#1`–`#32000`）＋每日挑戰連結與 QR 分享競速（同副牌比步數與時間）」** 落實社交互動與分享核心。

### 家族憲法沿用重點
- 統一用語：`↶ 悔棋 │ ↷ 前進`（禁用「重做」）。
- 無條件無限悔棋與前進，退回一步連帶退回該步觸發的安全自動收牌（atomic step）。
- 人類天花板求解器＋「◎ 評估」（Lv.1–Lv.6 單調校準）。
- 變體規則選項化＋全鏈路同步（連結、QR、牌譜 `FREECELL-RECORD v1`）。
- 桌機 `1280×800` 單頁雙欄＋手機 `390×844` 滿版 8 列配底部 3 輕分頁。
- 純休閒免費、零廣告、零賭博、零外部 CDN。

## 💡 第二層：給人看的技術真相與決策依據

1. **Eight Off 流派的 Supermove 容量真實限制**：在標準新接龍與 Baker's Game 中，任意牌都能暫放空欄當緩衝，因此公式為 `(1 + emptyFreeCells) × 2^(emptyColsExclTarget)`；但在 **Eight Off（僅 K 可入空欄）** 中，非 K 牌不能暫放空欄中轉，若仍套用 `2^emptyCols` 會導致「邏輯允許搬移但物理上無法拆解為單步合法移動」的作弊現象。本專案採嚴格物理正確公式：Eight Off 多張搬移上限僅算暫存格 `1 + emptyFreeCells`。
2. **為何 L6 求解器純 JS 就能解 MS `#1–#100` 的 `99/100` 且 P50 僅 `5ms`**：
   - **對稱去重（Symmetry Reduction）**：canonical state key 排序暫存格並字典序排序 8 個牌堆，狀態空間縮小數千～數十萬倍。
   - **Safe Auto-Foundation 支配化簡**：搜尋展開內自動收上絕對安全的牌（紅黑交替遊戲中 `f<=1` 或兩個異色皆已收達 `f`；同花遊戲則全部安全）。
   - **一鍵降序短路**：一旦所有欄底→頂皆非遞增（`canAutoComplete`），保證必可收完並立即結束搜尋。
   - **3 策略 Weighted A\* / Best-First 切換**：依節點預算循序換權重（`w=4 → 10 → 28`），多數局在第一輪幾毫秒內秒解。
3. **經典 `#11982` 辨識與變體互動**：`#11982` 僅在標準 `4` 格 FreeCell 下標記為經典無解局；切換為 `5` 格休閒或 Baker's Game 時解除該提示並由求解器動態重新評估。每日挑戰雜湊產生後自動跳過 `#11982`。
4. **暫緩 GitHub 建倉**：因同帳號連續建倉處於 GitHub secondary rate limit 冷卻期，本版先完成本機 Git 初始提交與 6 道驗收，於 `docs/HANDOFF.md` 留下一鍵補發布指令。

## ⭐ 第三層：核心決策與踩坑解法

- **共用模組直接沿用 `solitaire` / `big-two`**：`poker-cards.js`（標準牌 ID `suit=floor(id/13), face=id%13`）與 `qr.js`（直接呼叫 `QrEncode(url, 'M').toSvg(...)`）。
- **手機 `390×844` 八列清晰排布**：`.cascades-grid { grid-template-columns: repeat(8, minmax(0, 1fr)); gap: 2px; }` 配 4px 外邊距，每列實測 **`45px` 寬**，`0px` 水平溢出；JS 依欄高與牌數動態計算垂直重疊間距，防止長列底部截斷。
- **Static Check / Offline 避坑命中清單**：
  - 避開 `src =` 變數名（改用 `fromCol`）——初版曾在 `freecell-core.js` 與 `freecell-ai.js` 命中 `offline.html` 安全正則。
  - `directory-names.json` 中 `en` / `fr` / `tr` 若與專案代號同名會被攔下，採用 `"FreeCell Solitaire"` / `"FreeCell Oyunu"`。
  - `locales.js` 中 15 語系覆寫 `checkUpdate` 時必須同步覆寫 `updates` 並包含完整的當地 `checkUpdate` 按鈕名稱。
  - Mutation 測試防巧合：`seed=1` 單張牌可能與微改乘數碰撞（`214013n` vs `214015n`），改測多位置＋`#11982` 首張即可 100% 擊殺；重複牌測試必須維持總數 52 張。
  - E2E 腳本 `finally` 內呼叫 `process.exit(process.exitCode || 0)` 若少了 `catch` 印錯並設 `process.exitCode = 1`，會吞掉 `try` 拋出的例外。

## 📥 第四層：近期討論收件區

- `2026-12-25`：完成 `freecell v001` 首版開發、10 題守恆可解題庫、18 語系、離線單檔、`AUDIT_REPORT.md` 與全部 6 道品質驗收，完成本機 Git 初始提交（待冷卻期後補建 GitHub repo）。
