-- Keep the saved Artist module aligned with the requested single-character TWICE names.
-- Bonus-group member arrays are independent snapshots and are intentionally unchanged.
update public.artist_member_modules
set members = array['娜', '定', '桃', '紗', '效', '南', '多', '彩', '瑜'],
    updated_at = now()
where id = 'twice';
