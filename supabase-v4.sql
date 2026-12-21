-- ============================================================
--  موقعي — تحديث 4
--  1) الهوية بقت رقم الموبايل (profiles.phone) بدل الإيميل
--  2) دالة إنشاء الحساب بتقرا الهاتف من الميتاداتا
--  3) دوال الفريق/الأدمن بترجع الرقم
--  4) شيل علم صاحب التطبيق من الحساب الوهمي
--  شغّله مرة واحدة في SQL Editor.
-- ============================================================

-- ---------- 1) عمود الهاتف ----------
alter table public.profiles add column if not exists phone text;
create unique index if not exists profiles_phone_key on public.profiles (phone) where phone is not null;

-- ---------- 2) إنشاء الحساب: رقم + اسم + مكتب ----------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_office uuid; v_role text; v_phone text; v_email text;
begin
  v_phone := nullif(trim(coalesce(new.raw_user_meta_data->>'phone', '')), '');
  v_email := case when coalesce(new.email, '') like '%@phone.mawqii.local' then null else new.email end;

  insert into public.profiles (id, email, full_name, phone)
  values (new.id, v_email,
          coalesce(nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''), split_part(coalesce(new.email, ''), '@', 1)),
          v_phone)
  on conflict (id) do update
    set phone = coalesce(excluded.phone, public.profiles.phone),
        email = coalesce(public.profiles.email, excluded.email),
        full_name = case when coalesce(public.profiles.full_name, '') = '' then excluded.full_name else public.profiles.full_name end;

  -- لو في دعوة على الإيميل ده، يدخل مكتب صاحب الدعوة بالدور المكتوب
  select office_id, role into v_office, v_role
  from public.office_invites where lower(email) = lower(coalesce(new.email, '')) limit 1;

  if v_office is not null then
    insert into public.office_members (office_id, user_id, role) values (v_office, new.id, v_role)
    on conflict (office_id, user_id) do update set role = excluded.role;
    delete from public.office_invites where lower(email) = lower(coalesce(new.email, ''));
  else
    -- أول واحد: بيعمل مكتب جديد وهو مالكه
    insert into public.offices (name, owner_id)
    values (nullif(trim(coalesce(new.raw_user_meta_data->>'office', '')), ''), new.id)
    returning id into v_office;
    insert into public.office_members (office_id, user_id, role) values (v_office, new.id, 'owner');
  end if;
  return new;
end;
$$;

-- ---------- 3) شاشة الفريق بترجع الرقم ----------
drop function if exists public.office_overview();
create function public.office_overview()
returns table (user_id uuid, email text, phone text, full_name text, role text, joined_at timestamptz, records_count int, projects_count int)
language plpgsql security definer set search_path = public as $$
declare v_office uuid;
begin
  v_office := public.my_office();
  if not public.is_office_owner(v_office) then raise exception 'مش مسموح'; end if;
  return query
    select u.id, p.email, p.phone, coalesce(p.full_name, ''), m.role, m.created_at,
      (select count(*)::int from (
        select 1 from public.expenses e join public.projects pr on pr.id = e.project_id where e.created_by = u.id and pr.office_id = v_office
        union all select 1 from public.payment_certs c join public.projects pr on pr.id = c.project_id where c.created_by = u.id and pr.office_id = v_office
        union all select 1 from public.boq_items b join public.projects pr on pr.id = b.project_id where b.created_by = u.id and pr.office_id = v_office
        union all select 1 from public.snags s join public.projects pr on pr.id = s.project_id where s.created_by = u.id and pr.office_id = v_office
        union all select 1 from public.site_photos ph join public.projects pr on pr.id = ph.project_id where ph.created_by = u.id and pr.office_id = v_office
      ) t),
      (select count(*)::int from public.projects pr where pr.office_id = v_office)
    from public.office_members m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.id = u.id
    where m.office_id = v_office
    order by (m.role = 'owner') desc, m.created_at;
end;
$$;
revoke all on function public.office_overview() from anon, public;
grant execute on function public.office_overview() to authenticated;

-- ---------- 4) لوحة صاحب التطبيق بترجع الرقم ----------
drop function if exists public.admin_users();
create function public.admin_users()
returns table (user_id uuid, email text, phone text, full_name text, office text, role text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'مش مسموح'; end if;
  return query
    select u.id, p.email, p.phone, coalesce(p.full_name, ''),
           (select o.name from public.office_members m join public.offices o on o.id = m.office_id where m.user_id = u.id limit 1),
           (select m.role from public.office_members m where m.user_id = u.id limit 1),
           u.created_at
    from auth.users u
    left join public.profiles p on p.id = u.id
    order by u.created_at desc;
end;
$$;
revoke all on function public.admin_users() from anon, public;
grant execute on function public.admin_users() to authenticated;

drop function if exists public.admin_offices();
create function public.admin_offices()
returns table (office_id uuid, name text, owner_contact text, members int, projects int, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'مش مسموح'; end if;
  return query
    select o.id, o.name,
           coalesce((select p.phone from public.profiles p where p.id = o.owner_id),
                    (select p.email from public.profiles p where p.id = o.owner_id),
                    (select u.email::text from auth.users u where u.id = o.owner_id)),
           (select count(*)::int from public.office_members m where m.office_id = o.id),
           (select count(*)::int from public.projects pr where pr.office_id = o.id),
           o.created_at
    from public.offices o
    order by o.created_at desc;
end;
$$;
revoke all on function public.admin_offices() from anon, public;
grant execute on function public.admin_offices() to authenticated;

-- ---------- 5) شيل علم صاحب التطبيق ----------
update public.profiles set is_super_admin = false where is_super_admin;

-- تم.
