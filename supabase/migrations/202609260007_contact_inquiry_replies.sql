alter table public.contact_inquiries
  add column if not exists access_token uuid not null default gen_random_uuid(),
  add column if not exists admin_reply text,
  add column if not exists replied_at timestamptz;

create unique index if not exists contact_inquiries_access_token_idx
  on public.contact_inquiries(access_token);

drop function if exists public.submit_contact_inquiry(text, text, text, text, text);
create function public.submit_contact_inquiry(
  p_category text,
  p_name text,
  p_phone text,
  p_order_id text,
  p_message text
)
returns table(inquiry_id bigint, access_token uuid)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  clean_category text := btrim(coalesce(p_category, ''));
  clean_name text := btrim(coalesce(p_name, ''));
  clean_phone text := btrim(coalesce(p_phone, ''));
  clean_order_id text := nullif(btrim(coalesce(p_order_id, '')), '');
  clean_message text := btrim(coalesce(p_message, ''));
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

  insert into public.contact_inquiries(category, name, phone, order_id, message)
  values (clean_category, clean_name, clean_phone, clean_order_id, clean_message)
  returning id, contact_inquiries.access_token into new_id, new_access_token;

  return query select new_id, new_access_token;
end;
$$;

drop function if exists public.list_contact_inquiries();
create function public.list_contact_inquiries()
returns table (
  id bigint,
  category text,
  name text,
  phone text,
  order_id text,
  message text,
  status text,
  created_at timestamptz,
  admin_reply text,
  replied_at timestamptz,
  access_token uuid
)
language plpgsql
stable
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長查看諮詢紀錄';
  end if;

  return query
  select inquiry.id, inquiry.category, inquiry.name, inquiry.phone, inquiry.order_id,
         inquiry.message, inquiry.status, inquiry.created_at, inquiry.admin_reply, inquiry.replied_at,
         inquiry.access_token
  from public.contact_inquiries as inquiry
  order by inquiry.created_at desc, inquiry.id desc;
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
  set admin_reply = clean_reply, replied_at = now(), status = 'resolved'
  where id = p_inquiry_id;
  if not found then
    raise exception '找不到諮詢紀錄';
  end if;
end;
$$;

create or replace function public.get_contact_inquiry_reply(p_access_token uuid)
returns table (
  id bigint,
  category text,
  message text,
  admin_reply text,
  status text,
  created_at timestamptz,
  replied_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select inquiry.id, inquiry.category, inquiry.message, inquiry.admin_reply,
         inquiry.status, inquiry.created_at, inquiry.replied_at
  from public.contact_inquiries as inquiry
  where inquiry.access_token = p_access_token;
$$;

revoke all on function public.submit_contact_inquiry(text, text, text, text, text) from public;
revoke all on function public.list_contact_inquiries() from public, anon;
revoke all on function public.update_contact_inquiry_reply(bigint, text) from public, anon;
revoke all on function public.get_contact_inquiry_reply(uuid) from public;
grant execute on function public.submit_contact_inquiry(text, text, text, text, text) to anon, authenticated;
grant execute on function public.list_contact_inquiries() to authenticated;
grant execute on function public.update_contact_inquiry_reply(bigint, text) to authenticated;
grant execute on function public.get_contact_inquiry_reply(uuid) to anon, authenticated;
