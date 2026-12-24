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
  member_phone_digits text := '';
  member_phone_key text := '';
begin
  if auth.uid() is null or member_email = '' then
    raise exception '請先登入會員';
  end if;

  select regexp_replace(coalesce(users.raw_user_meta_data ->> 'phone', ''), '[^0-9]', '', 'g')
  into member_phone_digits
  from auth.users as users
  where users.id = auth.uid();

  member_phone_key := case
    when left(member_phone_digits, 3) = '886' then '0' || substr(member_phone_digits, 4)
    else member_phone_digits
  end;

  update public.contact_inquiries as inquiry
  set member_read_at = now()
  where (
      lower(inquiry.owner_email) = member_email
      or (
        member_phone_key <> ''
        and case
          when left(regexp_replace(coalesce(inquiry.phone, ''), '[^0-9]', '', 'g'), 3) = '886'
            then '0' || substr(regexp_replace(coalesce(inquiry.phone, ''), '[^0-9]', '', 'g'), 4)
          else regexp_replace(coalesce(inquiry.phone, ''), '[^0-9]', '', 'g')
        end = member_phone_key
      )
    )
    and inquiry.admin_reply is not null
    and inquiry.member_read_at is null;

  return query
  select inquiry.id, inquiry.category, inquiry.order_id, inquiry.message, inquiry.status,
         inquiry.created_at, inquiry.admin_reply, inquiry.replied_at
  from public.contact_inquiries as inquiry
  where lower(inquiry.owner_email) = member_email
     or (
       member_phone_key <> ''
       and case
         when left(regexp_replace(coalesce(inquiry.phone, ''), '[^0-9]', '', 'g'), 3) = '886'
           then '0' || substr(regexp_replace(coalesce(inquiry.phone, ''), '[^0-9]', '', 'g'), 4)
         else regexp_replace(coalesce(inquiry.phone, ''), '[^0-9]', '', 'g')
       end = member_phone_key
     )
  order by inquiry.created_at desc, inquiry.id desc;
end;
$$;

revoke all on function public.list_my_contact_inquiries() from public, anon;
grant execute on function public.list_my_contact_inquiries() to authenticated;
