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
- migration 要同步記錄是否已套用到 Supabase 正式專案，未套用的要明說。未經使用者確認，不得套用 migration 或合併到 `main`。
- **目前版本狀態（2026/12/24；使用者確認）**：程式基準是 GitHub `main` commit `97005cac`，Vercel 正式站與其一致。Supabase 正式專案尚未套用本功能 migration。多特典組在 `feature/multi-bonus-card-groups` 實作，固定 Preview 網址為 `twice-admin-preview-tzu1.vercel.app`。migration 需待 Preview 確認後套用，並先執行 `supabase/verification/202612240001_bonus_group_backfill_check.sql` 回報補資料結果。
