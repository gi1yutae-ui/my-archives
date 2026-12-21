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

-- 확인용: 주인 계정이 한 줄 나오면 성공
select u.email as "사이트 주인" from public.site_owner o join auth.users u on u.id = o.user_id;
