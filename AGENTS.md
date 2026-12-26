# JYP SELECT 系統層級與商品歸類準則

## 1. 資料層級架構（絕對不可混淆）
在後台新增商品、匯入資料、產出商品頁面或計算庫存時，均必須嚴格遵守以下兩層結構：

- **第一層（根目錄/團體）：`Artist`**
  - 例如：`TWICE`、`Stray Kids`、`ITZY`、`NMIXX`、`DAY6`、`Xdinary Heroes`
- **第二層（分類主題/批號）：`Campaign`**
  - 例如：`10th_Anniversary`、`WorldTour_MD`、`FanMeeting_3rd`、`Season_Greetings`、`Comeback_Album_POB`

## 2. 互動與歸類規則
1. 當用戶指示：『我要在 [某團體] 的 [某主題] 底下新增商品』時，必須自動將資料對應到該 `Artist` 與 `Campaign`。
2. **同名商品隔離規則**：
   若商品名稱在不同主題中重複（例如不同主題皆有『隨機小卡』或『應援手燈』），必須以第二層的 `Campaign` 做為區分依據，**絕對不能把 A 主題的庫存或價格算到 B 主題**。
3. 訂單與物流出貨批次（`batchCode`）亦與 `Artist` + `Campaign` 連動管理。

## 開工規則

- 開工前先 pull GitHub main 最新版，核對 Vercel 正式站部署版本和 Supabase 後台現況，三邊對齊後回報目前版本日期，再開始改。
- 不要用舊預覽版或舊 commit 當基準；正式站比 GitHub 新時，先把正式站原始碼取回推上 GitHub，再動手。
- 推送 GitHub `main` 會自動部署 Vercel 正式站；不得把尚未確認的新功能直接推上 `main`。
- 新功能一律從最新 `main` 開功能分支，在分支上 commit、push，並部署 Vercel Preview 供使用者確認。使用者確認 Preview 後才可合併 `main`；合併前先完成該功能所需的正式 Supabase migration。
- 本專案後續所有修改固定在 `fix/admin-order-label-and-completed-actions` 分支，不另開分支，也不直接推送 `main`。Preview 一律更新到固定網址 `twice-admin-preview-tzu1.vercel.app`，對使用者只提供此固定網址；新部署完成後需將固定網址指向最新 Preview。
- migration 要同步記錄是否已套用到 Supabase 正式專案，未套用的要明說。未經使用者確認，不得套用 migration 或合併到 `main`。
- **目前版本狀態（2026/12/24）**：使用者已確認多特典組 Preview。功能在 `feature/multi-bonus-card-groups`，固定 Preview 網址為 `twice-admin-preview-tzu1.vercel.app`。Supabase 正式專案 `twice-shared-data` 已套用 `202612210001_member_edit_bonus_card_groups.sql` 與 `202612240001_backfill_legacy_bonus_card_groups.sql`；回填檢查為 28 筆舊設定、0 筆缺少舊制特典組，530 筆訂單資料摘要前後一致。詳見 `supabase/MIGRATION_STATUS.md`。
