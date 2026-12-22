-- My Playlist 기록 표 (Supabase → SQL Editor에 통째로 붙여 넣고 Run)
-- 게임·영화·음악 기록 1개 = 줄 1개. 기록 내용은 앱이 쓰던 JSON 그대로 data 칸에 들어감.
-- 규칙: 누구나 볼 수 있고, 고치기는 사이트 주인(처음 만든 계정)만.
-- 여러 번 실행해도 안전합니다. 계정(Authentication → Users)을 먼저 만든 뒤에 실행하세요.

create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  app        text        not null check (app in ('game', 'movie', 'music')),
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, app, id)
);

-- 사이트 주인: Authentication → Users에서 가장 먼저 만든 계정 하나
create table if not exists public.site_owner (
  user_id uuid primary key references auth.users (id) on delete cascade
);
insert into public.site_owner (user_id)
  select id from auth.users order by created_at limit 1
  on conflict do nothing;

alter table public.records    enable row level security;
alter table public.site_owner enable row level security;

drop policy if exists "본인 기록만"   on public.records;
drop policy if exists "누구나 읽기"   on public.records;
drop policy if exists "주인만 추가"   on public.records;
drop policy if exists "주인만 수정"   on public.records;
drop policy if exists "주인만 삭제"   on public.records;
drop policy if exists "누구나 읽기"   on public.site_owner;

-- 읽기: 로그인 안 한 방문자도 주인의 기록을 볼 수 있음
create policy "누구나 읽기" on public.records
  for select to anon, authenticated
  using (user_id in (select user_id from public.site_owner));

-- 쓰기: 주인 계정으로 로그인했을 때만, 자기 기록만
create policy "주인만 추가" on public.records
  for insert to authenticated
  with check (user_id = (select auth.uid()) and user_id in (select user_id from public.site_owner));
create policy "주인만 수정" on public.records
  for update to authenticated
  using (user_id = (select auth.uid()) and user_id in (select user_id from public.site_owner))
  with check (user_id = (select auth.uid()));
create policy "주인만 삭제" on public.records
  for delete to authenticated
  using (user_id = (select auth.uid()) and user_id in (select user_id from public.site_owner));

create policy "누구나 읽기" on public.site_owner
  for select to anon, authenticated using (true);

revoke all on public.records, public.site_owner from anon, authenticated;
grant select on public.records, public.site_owner to anon;
grant select, insert, update, delete on public.records to authenticated;
grant select on public.site_owner to authenticated;

-- ---------- 사진 보관함 (2026-12-22) ----------
-- 커버·포스터 사진을 기록 안 대신 여기 'covers'에 둠. 누구나 볼 수 있고(공개 주소), 올리기·지우기는 주인만.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('covers', 'covers', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "covers 주인 보기"   on storage.objects;
drop policy if exists "covers 주인 올리기" on storage.objects;
drop policy if exists "covers 주인 수정"   on storage.objects;
drop policy if exists "covers 주인 삭제"   on storage.objects;
create policy "covers 주인 보기" on storage.objects
  for select to authenticated
  using (bucket_id = 'covers' and (select auth.uid()) in (select user_id from public.site_owner));
create policy "covers 주인 올리기" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'covers' and (select auth.uid()) in (select user_id from public.site_owner));
create policy "covers 주인 수정" on storage.objects
  for update to authenticated
  using (bucket_id = 'covers' and (select auth.uid()) in (select user_id from public.site_owner));
create policy "covers 주인 삭제" on storage.objects
  for delete to authenticated
  using (bucket_id = 'covers' and (select auth.uid()) in (select user_id from public.site_owner));

-- ---------- 자동 백업 (2026-12-22) ----------
-- 매일 새벽 3시(한국 시간)에 기록 전체를 records_snap에 날짜별로 복사, 30일치 보관.
-- 실수로 지우거나 덮어써도 계정·백업 화면에서 그날 사본을 받아 '백업 파일 가져오기'로 되살릴 수 있음.
create table if not exists public.records_snap (
  day        date        not null,
  user_id    uuid        not null,
  app        text        not null,
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz,
  primary key (day, app, id)
);
alter table public.records_snap enable row level security;
drop policy if exists "주인만 보기" on public.records_snap;
create policy "주인만 보기" on public.records_snap
  for select to authenticated
  using ((select auth.uid()) in (select user_id from public.site_owner));
revoke all on public.records_snap from anon, authenticated;
grant select on public.records_snap to authenticated;

create or replace function public.snap_records() returns void
language sql security definer set search_path = public as $$
  insert into public.records_snap (day, user_id, app, id, data, updated_at)
    select (now() at time zone 'Asia/Seoul')::date, user_id, app, id, data, updated_at from public.records
  on conflict (day, app, id) do update set data = excluded.data, updated_at = excluded.updated_at;
  delete from public.records_snap where day < (now() at time zone 'Asia/Seoul')::date - 30;
$$;
revoke all on function public.snap_records() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('records-daily-snap', '0 18 * * *', 'select public.snap_records()');   -- UTC 18시 = 한국 새벽 3시
select public.snap_records();   -- 오늘 것 하나 바로 만들어 둠

-- 확인용: 주인 계정이 한 줄 나오면 성공
select u.email as "사이트 주인" from public.site_owner o join auth.users u on u.id = o.user_id;
