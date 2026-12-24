create table if not exists public.contact_inquiries (
  id bigint generated always as identity primary key,
  category text not null,
  name text not null,
  phone text not null,
  order_id text,
  message text not null,
  status text not null default 'new' check (status in ('new', 'resolved')),
  created_at timestamptz not null default now()
);

alter table public.contact_inquiries enable row level security;
revoke all on table public.contact_inquiries from public, anon, authenticated;

create or replace function public.submit_contact_inquiry(
  p_category text,
  p_name text,
  p_phone text,
  p_order_id text,
  p_message text
)
returns bigint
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
  inquiry_id bigint;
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
  returning id into inquiry_id;

  return inquiry_id;
end;
$$;

create or replace function public.list_contact_inquiries()
returns table (
  id bigint,
  category text,
  name text,
  phone text,
  order_id text,
  message text,
  status text,
  created_at timestamptz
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
         inquiry.message, inquiry.status, inquiry.created_at
  from public.contact_inquiries as inquiry
  order by inquiry.created_at desc, inquiry.id desc;
end;
$$;

create or replace function public.update_contact_inquiry_status(p_inquiry_id bigint, p_status text)
returns void
language plpgsql
security definer
set search_path = public, auth, pg_temp
as $$
begin
  if lower(coalesce(auth.jwt() ->> 'email', '')) not in ('asd0578236@gmail.com', 'nt860806@gmail.com') then
    raise exception '僅限團長更新諮詢處理狀態';
  end if;
  if p_status not in ('new', 'resolved') then
    raise exception '諮詢處理狀態無效';
  end if;

  update public.contact_inquiries
  set status = p_status
  where id = p_inquiry_id;
  if not found then
    raise exception '找不到諮詢紀錄';
  end if;
end;
$$;

revoke all on function public.submit_contact_inquiry(text, text, text, text, text) from public;
revoke all on function public.list_contact_inquiries() from public, anon;
revoke all on function public.update_contact_inquiry_status(bigint, text) from public, anon;
grant execute on function public.submit_contact_inquiry(text, text, text, text, text) to anon, authenticated;
grant execute on function public.list_contact_inquiries() to authenticated;
grant execute on function public.update_contact_inquiry_status(bigint, text) to authenticated;
