-- Test-only product seed. Run only on a dedicated Supabase test project after
-- restoring the app's schema (schema only; no production rows) and applying repo migrations.
-- Orders are intentionally created through the test website, not seeded here.
begin;

do $$
begin
  if to_regclass('public.products') is null then
    raise exception 'Missing public.products base table. Restore the schema-only baseline before seeding.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'products' and column_name = 'data'
  ) then
    raise exception 'public.products.data is missing. Restore the schema-only baseline before seeding.';
  end if;
end;
$$;

insert into public.products (id, data, unpublish_at, archived, deduct_shipping_to_second_payment)
values
  (
    'qa-bonus-spend-item',
    '{
      "id":"qa-bonus-spend-item","title":"QA 跨單金額測試商品","artist":"TWICE","campaign":"QA Bonus Acceptance","category":"年曆與會員禮","price":100,"jpyPrice":10000,"status":"active","currentUnits":0,"targetUnits":1,"imageUrl":"","pobDetail":"測試用","description":"隔離測試資料","releaseDateText":"QA","features":[],"isOfficialLicense":true,
      "bonusCardGroups":[{"id":"qa-spend-group","artist":"TWICE","campaign":"QA Bonus Acceptance","name":"QA 金額特典組","triggerMode":"spend","threshold":10000,"thresholdCurrency":"JPY","eligibleProductIds":["qa-bonus-spend-item"],"members":["A","B","C"],"setSize":3,"inventory":{"A":10,"B":10,"C":10},"fulfillmentMode":"preference","preferenceRequired":true,"allowAllMembers":true,"allowSealed":true,"displayOrder":1}]
    }'::jsonb,
    null,
    false,
    false
  ),
  (
    'qa-bonus-quantity-item',
    '{
      "id":"qa-bonus-quantity-item","title":"QA 跨單件數測試商品","artist":"TWICE","campaign":"QA Bonus Acceptance","category":"年曆與會員禮","price":100,"jpyPrice":100,"status":"active","currentUnits":0,"targetUnits":1,"imageUrl":"","pobDetail":"測試用","description":"隔離測試資料","releaseDateText":"QA","features":[],"isOfficialLicense":true,
      "bonusCardGroups":[{"id":"qa-quantity-group","artist":"TWICE","campaign":"QA Bonus Acceptance","name":"QA 件數特典組","triggerMode":"quantity","quantityStep":2,"quantityAward":1,"eligibleProductIds":["qa-bonus-quantity-item"],"members":["A","B","C"],"setSize":3,"inventory":{"A":10,"B":10,"C":10},"fulfillmentMode":"preference","preferenceRequired":true,"allowAllMembers":true,"allowSealed":true,"displayOrder":2}]
    }'::jsonb,
    null,
    false,
    false
  )
on conflict (id) do update set data = excluded.data, unpublish_at = excluded.unpublish_at, archived = false,
  deduct_shipping_to_second_payment = false;

commit;
