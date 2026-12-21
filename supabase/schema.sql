-- My Playlist 기록 표 (Supabase → SQL Editor에 통째로 붙여 넣고 Run)
-- 게임·영화·음악 기록 1개 = 줄 1개. 기록 내용은 앱이 쓰던 JSON 그대로 data 칸에 들어감.
-- 여러 번 실행해도 안전합니다.

create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  app        text        not null check (app in ('game', 'movie', 'music')),
  id         text        not null,
  data       jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, app, id)
);

-- 행 단위 보안(RLS): 로그인한 사람은 자기 기록만 읽고 쓸 수 있음. 로그인 안 한 사람은 아무것도 못 봄.
alter table public.records enable row level security;

drop policy if exists "본인 기록만" on public.records;
create policy "본인 기록만" on public.records
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.records from anon;
grant select, insert, update, delete on public.records to authenticated;
