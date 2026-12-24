alter table public.contact_inquiries
  add column if not exists owner_email text,
  add column if not exists member_read_at timestamptz,
  add column if not exists admin_read_at timestamptz;

create or replace function public.submit_contact_inquiry(
  p_category text,
  p_name text,
  p_phone text,
  p_order_id text,
  p_message text
)
returns table(inquiry_id bigint, access_token uuid)
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  clean_category text := btrim(coalesce(p_category, ''));
  clean_name text := btrim(coalesce(p_name, ''));
  clean_phone text := btrim(coalesce(p_phone, ''));
  clean_order_id text := nullif(btrim(coalesce(p_order_id, '')), '');
  clean_message text := btrim(coalesce(p_message, ''));
  submitter_email text := lower(nullif(btrim(coalesce(auth.jwt() ->> 'email', '')), ''));
  new_id bigint;
  new_access_token uuid;
begin
  if clean_category = '' or clean_name = '' or clean_phone = '' or clean_message = '' then
    raise exception '請完整填寫諮詢分類、姓名、電話與留言';
  end if;
  if length(clean_category) > 100 or length(clean_name) > 120 or length(clean_phone) > 40
    or length(coalesce(clean_order_id, '')) > 80 or length(clean_message) > 4000 then
    raise exception '諮詢資料超過允許長度';
  end if;

  insert into public.contact_inquiries(category, name, phone, order_id, message, owner_email)
  values (clean_category, clean_name, clean_phone, clean_order_id, clean_message, submitter_email)
  returning id, contact_inquiries.access_token into new_id, new_access_token;

  return query select new_id, new_access_token;
end;
$$;

create or replace function public.update_contact_inquiry_reply(p_inquiry_id bigint, p_reply text)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  clean_reply text := btrim(coalesce(p_reply, ''));
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長回覆諮詢';
  end if;
  if clean_reply = '' then
    raise exception '請輸入回覆內容';
  end if;
  if length(clean_reply) > 4000 then
    raise exception '回覆內容超過允許長度';
  end if;

  update public.contact_inquiries
  set admin_reply = clean_reply, replied_at = now(), status = 'resolved', member_read_at = null
  where id = p_inquiry_id;
  if not found then
    raise exception '找不到諮詢紀錄';
  end if;
end;
$$;

create or replace function public.list_my_contact_inquiries()
returns table (
  id bigint,
  category text,
  order_id text,
  message text,
  status text,
  created_at timestamptz,
  admin_reply text,
  replied_at timestamptz
)
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
declare
  member_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or member_email = '' then
    raise exception '請先登入會員';
  end if;

  update public.contact_inquiries
  set member_read_at = now()
  where lower(owner_email) = member_email
    and admin_reply is not null
    and member_read_at is null;

  return query
  select inquiry.id, inquiry.category, inquiry.order_id, inquiry.message, inquiry.status,
         inquiry.created_at, inquiry.admin_reply, inquiry.replied_at
  from public.contact_inquiries as inquiry
  where lower(inquiry.owner_email) = member_email
  order by inquiry.created_at desc, inquiry.id desc;
end;
$$;

create or replace function public.mark_contact_inquiries_read_by_admin()
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長查看諮詢紀錄';
  end if;

  update public.contact_inquiries
  set admin_read_at = now()
  where admin_read_at is null;
end;
$$;

create or replace function public.get_contact_inquiry_notification_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
declare
  member_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  member_unread bigint := 0;
  admin_unread bigint := 0;
  admin_total bigint := 0;
begin
  if auth.uid() is null or member_email = '' then
    return jsonb_build_object('member_unread_count', 0, 'admin_unread_count', 0, 'admin_total_count', 0);
  end if;

  select count(*) into member_unread
  from public.contact_inquiries
  where lower(owner_email) = member_email
    and admin_reply is not null
    and member_read_at is null;

  if member_email in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    select count(*) into admin_total
    from public.contact_inquiries;

    select count(*) into admin_unread
    from public.contact_inquiries
    where admin_read_at is null;
  end if;

  return jsonb_build_object(
    'member_unread_count', member_unread,
    'admin_unread_count', admin_unread,
    'admin_total_count', admin_total
  );
end;
$$;

revoke all on function public.list_my_contact_inquiries() from public, anon;
revoke all on function public.mark_contact_inquiries_read_by_admin() from public, anon;
revoke all on function public.get_contact_inquiry_notification_counts() from public, anon;
grant execute on function public.list_my_contact_inquiries() to authenticated;
grant execute on function public.mark_contact_inquiries_read_by_admin() to authenticated;
grant execute on function public.get_contact_inquiry_notification_counts() to authenticated;
