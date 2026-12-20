-- ============================================================
--  موقعي — تحديث 3
--  1) علم صاحب التطبيق (is_super_admin) محمي على السيرفر
--  2) دوال لوحة صاحب التطبيق (قراءة بس)
--  3) تصليح دعوة الإيميل لما يكون متدعى من مكتب تاني
--  شغّله مرة واحدة في SQL Editor.
-- ============================================================

-- ---------- 1) عمود صاحب التطبيق ----------
alter table public.profiles add column if not exists is_super_admin boolean not null default false;

-- حماية الأعمدة الحساسة: محدش يقدر يغيّر العلم أو الإيميل من الواجهة
create or replace function public.protect_profile_flags()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_role text := current_setting('request.jwt.claim.role', true);
begin
  if v_role is not null and v_role <> 'service_role' then
    if new.is_super_admin is distinct from old.is_super_admin then
      raise exception 'غير مسموح بتعديل صلاحيات الحساب';
    end if;
    new.email := old.email;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_profile_flags on public.profiles;
create trigger protect_profile_flags before update on public.profiles
  for each row execute function public.protect_profile_flags();

-- ---------- 2) هل اللي داخل صاحب التطبيق؟ ----------
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select p.is_super_admin from public.profiles p where p.id = auth.uid()), false);
$$;

-- ---------- 3) دوال اللوحة ----------
create or replace function public.admin_offices()
returns table (office_id uuid, name text, owner_email text, members int, projects int, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'مش مسموح'; end if;
  return query
    select o.id, o.name,
           (select u.email::text from auth.users u where u.id = o.owner_id),
           (select count(*)::int from public.office_members m where m.office_id = o.id),
           (select count(*)::int from public.projects pr where pr.office_id = o.id),
           o.created_at
    from public.offices o
    order by o.created_at desc;
end;
$$;

create or replace function public.admin_users()
returns table (user_id uuid, email text, full_name text, office text, role text, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'مش مسموح'; end if;
  return query
    select u.id, u.email::text, coalesce(p.full_name, ''),
           (select o.name from public.office_members m join public.offices o on o.id = m.office_id where m.user_id = u.id limit 1),
           (select m.role from public.office_members m where m.user_id = u.id limit 1),
           u.created_at
    from auth.users u
    left join public.profiles p on p.id = u.id
    order by u.created_at desc;
end;
$$;

create or replace function public.admin_office_projects(p_office uuid)
returns table (id uuid, office_id uuid, name text, location text, budget numeric, currency text, created_at timestamptz, members int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'مش مسموح'; end if;
  return query
    select pr.id, pr.office_id, pr.name, pr.location, pr.budget, pr.currency, pr.created_at,
           (select count(*)::int from public.office_members m where m.office_id = pr.office_id)
    from public.projects pr
    where pr.office_id = p_office
    order by pr.created_at desc;
end;
$$;

create or replace function public.admin_project_data(p_project uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  if not public.is_super_admin() then raise exception 'مش مسموح'; end if;
  select jsonb_build_object(
    'project', to_jsonb(pr),
    'expenses', coalesce((select jsonb_agg(to_jsonb(e) order by e.spent_on desc) from public.expenses e where e.project_id = p_project), '[]'::jsonb),
    'certs', coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from public.payment_certs c where c.project_id = p_project), '[]'::jsonb),
    'boq', coalesce((select jsonb_agg(to_jsonb(b) order by b.created_at) from public.boq_items b where b.project_id = p_project), '[]'::jsonb),
    'snags', coalesce((select jsonb_agg(to_jsonb(s) order by s.created_at desc) from public.snags s where s.project_id = p_project), '[]'::jsonb),
    'photos', coalesce((select jsonb_agg(to_jsonb(ph) order by ph.taken_on desc) from public.site_photos ph where ph.project_id = p_project), '[]'::jsonb)
  ) into v
  from public.projects pr where pr.id = p_project;
  return v;
end;
$$;

-- ---------- 4) الصلاحيات على الدوال الجديدة ----------
revoke all on function public.is_super_admin() from anon, public;
revoke all on function public.admin_offices() from anon, public;
revoke all on function public.admin_users() from anon, public;
revoke all on function public.admin_office_projects(uuid) from anon, public;
revoke all on function public.admin_project_data(uuid) from anon, public;

grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.admin_offices() to authenticated;
grant execute on function public.admin_users() to authenticated;
grant execute on function public.admin_office_projects(uuid) to authenticated;
grant execute on function public.admin_project_data(uuid) to authenticated;

-- ---------- 5) تصليح الدعوة ----------
create or replace function public.office_invite(p_email text, p_role text)
returns text language plpgsql security definer set search_path = public as $$
declare v_office uuid; v_exists uuid; v_inv uuid;
begin
  v_office := public.my_office();
  if not public.is_office_owner(v_office) then raise exception 'مش مسموح'; end if;
  if p_role not in ('office','engineer','client','contractor') then raise exception 'الدور غير معروف'; end if;
  if p_email is null or position('@' in p_email) = 0 then raise exception 'اكتب إيميل صح'; end if;

  select m.office_id into v_exists
  from public.office_members m join public.profiles p on p.id = m.user_id
  where lower(p.email) = lower(trim(p_email)) limit 1;
  if v_exists = v_office then raise exception 'العضو ده موجود في المكتب بالفعل'; end if;
  if v_exists is not null then raise exception 'الإيميل ده تابع لمكتب تاني'; end if;

  select i.office_id into v_inv
  from public.office_invites i where lower(i.email) = lower(trim(p_email)) limit 1;
  if v_inv is not null and v_inv <> v_office then
    raise exception 'الإيميل ده متدعى من مكتب تاني';
  end if;

  insert into public.office_invites (office_id, email, role, invited_by)
  values (v_office, lower(trim(p_email)), p_role, auth.uid())
  on conflict (lower(email)) do update set role = excluded.role, invited_by = excluded.invited_by;
  return 'تمت الدعوة';
end;
$$;

revoke all on function public.office_invite(text, text) from anon;

-- تم.
