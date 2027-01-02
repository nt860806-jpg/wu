# 隔離測試環境

這些步驟只供獨立的 QA Supabase 專案使用。不要將正式 URL/key 填入 Preview。

## Supabase 後台與 schema

1. 在 Supabase 建立一個全新專案，命名為 QA/測試用途；不要從正式 project 建 branch，也不要勾選複製資料。分開建立可避免帶入正式 auth users、Storage objects、webhook 設定與排程。
2. 本機 CLI 目前沒有安裝。使用 Supabase CLI 在可信任的本機環境匯出 schema only；此匯出是正式 DB 的唯讀操作，不含 table rows、custom roles、auth users 或 Storage objects。不要把 DB URL、密碼或 dump 傳到聊天。
3. 匯出前先查看 Supabase Database Webhooks、Cron/pg_cron、Database Secrets/Vault、Auth providers/SMTP、Storage buckets 的設定。這些應在 QA 專案獨立設定，不要複製 production webhook endpoints、排程或 secrets。schema dump 產生後在本機檢查 SQL function/trigger 定義中的 URL、webhook、`cron.schedule`、`net.http`、secret、Authorization header；拿掉或改成 QA 專用設定，再匯入 QA。
4. repo 現在提供 `202609220001_products_base.sql`，建立空的 `products` 結構、RLS 與公開產品安全讀取 RPC；沒有任何正式商品資料。新的專案可從這個基礎開始跑 migration。若採 schema-only dump 建立 QA，先用 `supabase migration list --remote=<QA專案>` 對照 migration history；僅對 schema 已經存在但 history 缺記錄的版本使用 `supabase migration repair <版本> --status applied --remote=<QA專案>`，然後 `supabase db push --remote=<QA專案>`。不要把不在 QA schema 的 migration 標為 applied。
5. QA Storage 套用 `202609240001_product_image_storage.sql` 後會建立 `product-images` bucket。它是 public read；測試只放 QA 圖片或空圖，不要複製正式 object。QA 的 Auth → Providers 只開啟 email/password，建兩個新帳號：一個測試會員；另一個 QA 管理登入，只建立在 QA Auth。應用程式管理員清單與 RLS 管理員政策目前使用相同的既有管理員 email allowlist，因此 QA 管理登入要用 allowlist 中一個 email；該 Auth user 只存在 QA project，不會複製 production user row。確認 email 後才登入 Preview。
6. 套用 `seed_bonus_acceptance.sql` 建立 QA campaign 與兩個產品特典組：金額模式（¥10,000 門檻）與件數模式（每 2 件 1 張），各成員卡庫存 10。之後以測試會員從 Preview 商品頁下單，於後台選 QA campaign 執行分配與取消驗收；不要手動塞訂單 JSON。

Supabase 官方說明：`supabase db dump` 預設只匯出 schema，不含資料列；建立空白專案時仍要確認目標 privilege。參考 [Supabase CLI db dump](https://supabase.com/docs/reference/cli/supabase-db-dump)。

## Vercel 環境變數

在 Vercel Project → Settings → Environment Variables 分開設定：

| 變數 | Production | Preview |
| --- | --- | --- |
| `VITE_DEPLOY_ENV` | `production` | `preview` |
| `VITE_SUPABASE_URL` | 正式專案 Project URL | QA 專案 Project URL |
| `VITE_SUPABASE_ANON_KEY` | 正式專案 anon/publishable key | QA 專案 anon/publishable key |
| `SUPABASE_URL` | 正式專案 Project URL | QA 專案 Project URL |
| `SUPABASE_ANON_KEY` | 正式專案 anon/publishable key | QA 專案 anon/publishable key |

後兩個是 `/api/r2-presign` serverless function 驗證登入 token 用的 anon key，不是 `service_role`。不要建立或填入 service-role/secret key。`VITE_*` 值會進到瀏覽器 bundle；只能放 URL 與 anon/publishable key。

設定 Preview 值時只勾 Preview，Production 值只勾 Production。儲存後重新部署 Preview；若缺值或 Preview URL 指向正式 project，網站會顯示設定錯誤並停止載入 App，不會 fallback 到正式資料庫。

## 10 筆已出貨特典唯讀查詢

在 Supabase → SQL Editor 執行 `readonly_shipped_bonus_audit.sql`。查詢只含 `WITH` 與 `SELECT`，沒有建立、更新、刪除或暫存資料的語句。它讀取 `orders.data` 與 `products.data` 中已存的特典選擇／配卡、特典紀錄、品項出貨進度，以及特典組庫存；不回傳會員姓名、email、電話或地址。末段另查 public table 名稱，尋找可能獨立維護的 inventory/packing/shipping/audit log 表。執行後在結果表使用 Export/Download CSV，分別匯出主查詢和最後的表名清單。

程式目前沒有獨立的庫存異動歷史表定義；若末段查到其他表，需先確認欄位後再擴充查詢。`actual_cards` 留空代表系統這些已知 JSON 欄位沒有保存實寄卡款，不能用試算值代填。
