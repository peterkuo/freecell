# FreeCell (`freecell`) — 專案規則與例外

本專案為撲克牌類家族第 7 款作品「新接龍 (`freecell`)」，遵守以下階層規範：
1. `C:\projects\AGENTS.md`
2. `C:\projects\webApp\AGENTS.md`
3. `C:\projects\webApp\webapp-kit\AGENTS.md`（含 design / publishing / languages / legal）
4. `C:\projects\webApp\webapp-kit\docs\POKER-GAME-SPEC.md` 與 `KNOWLEDGE-POKER.md`

## 核准之單人紙牌專案例外
- 新接龍本質為全明牌單人純策略紙牌（零暗牌、零多人競爭），已由撲克總控窗口核准**免除**「多人 AI 補位、同機防偷窺遮罩、線上 WebRTC P2P 與 Mental Poker SRA 加密」。
- 社交互動與分享核心改以 **Microsoft FreeCell 經典編號局（`#1`–`#32000`）＋每日挑戰連結與 QR 分享競速（同副牌比步數與時間）＋ 10 題經典殘局分享**落實。

## 本機開發與驗收指令
```powershell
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

## 發布限制（暫緩建倉冷卻期）
- 本機已完成 Git 初始化與 `main` 初始提交；因 GitHub secondary rate limit 冷卻期，**暫勿自動執行 `gh repo create`**，待冷卻後依 `docs/HANDOFF.md` 一鍵補發布並同步 `webApps`。
