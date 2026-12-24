create or replace function public.list_member_avatar_images()
returns table (user_id uuid, avatar_url text)
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限管理員搬移會員頭像';
  end if;

  return query
  select users.id, users.raw_user_meta_data ->> 'avatar_url'
  from auth.users as users
  where coalesce(users.raw_user_meta_data ->> 'avatar_url', '') like
    'https://tiyiunqlakedwusawmag.supabase.co/storage/v1/object/public/product-images/%';
end;
$$;

create or replace function public.update_member_avatar_image_url(p_user_id uuid, p_avatar_url text)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  updated_count integer;
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限管理員更新會員頭像';
  end if;
  if coalesce(p_avatar_url, '') not like 'https://pub-4b54d727356342b9a41a230d6e0ad769.r2.dev/%' then
    raise exception '會員頭像網址格式不正確';
  end if;

  update auth.users as users
  set raw_user_meta_data = jsonb_set(coalesce(users.raw_user_meta_data, '{}'::jsonb), '{avatar_url}', to_jsonb(p_avatar_url), true),
      updated_at = now()
  where users.id = p_user_id
    and coalesce(users.raw_user_meta_data ->> 'avatar_url', '') like
      'https://tiyiunqlakedwusawmag.supabase.co/storage/v1/object/public/product-images/%';
  get diagnostics updated_count = row_count;
  if updated_count <> 1 then
    raise exception '會員頭像已更新或會員不存在';
  end if;
end;
$$;

revoke all on function public.list_member_avatar_images() from public, anon;
revoke all on function public.update_member_avatar_image_url(uuid, text) from public, anon;
grant execute on function public.list_member_avatar_images() to authenticated;
grant execute on function public.update_member_avatar_image_url(uuid, text) to authenticated;
