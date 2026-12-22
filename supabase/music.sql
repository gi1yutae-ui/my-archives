-- 라이브러리 배경음악 보관함 (Supabase → SQL Editor에 통째로 붙여 넣고 Run). 2026-12-23
-- 먼저 schema.sql을 실행한 적이 있어야 해요. 여러 번 실행해도 안전합니다.
-- 비공개 보관함이라 사이트 주인으로 로그인했을 때만 올리고, 듣고, 지울 수 있어요. 방문자는 볼 수도 받을 수도 없어요.

insert into storage.buckets (id, name, public, file_size_limit)
values ('bgm', 'bgm', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "bgm 주인만" on storage.objects;
create policy "bgm 주인만" on storage.objects
  for all to authenticated
  using      (bucket_id = 'bgm' and (select auth.uid()) in (select user_id from public.site_owner))
  with check (bucket_id = 'bgm' and (select auth.uid()) in (select user_id from public.site_owner));

-- 설정 화면이 준비가 끝났는지 물어보는 함수
create or replace function public.bgm_ready() returns boolean
language sql stable security invoker set search_path = '' as $$ select true $$;
revoke all on function public.bgm_ready() from public, anon;
grant execute on function public.bgm_ready() to authenticated;
notify pgrst, 'reload schema';
