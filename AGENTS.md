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
- **目前版本例外狀態（2026/12/24）**：GitHub `main` 含尚未完成的多特典組功能；Vercel 正式站目前刻意 rollback 至 2026/12/21 版本。兩邊暫時不一致是預期狀態，不能因此自動部署、回滾或覆寫任一邊。多特典組須在功能分支完成並經使用者確認，再按上述 migration、合併流程處理。
