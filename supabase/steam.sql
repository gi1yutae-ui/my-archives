-- 스팀 연동 (Supabase → SQL Editor에 통째로 붙여 넣고 Run). 2026-12-22
-- 먼저 schema.sql을 실행한 적이 있어야 해요. 여러 번 실행해도 안전합니다.
-- 스팀 키는 여기 적지 않아요. 사이트 ⚙ 화면에서 넣으면 암호화된 보관함(Vault)에 저장되고,
-- 다시 꺼내 보여 주는 기능은 없어요. 아래 함수는 모두 사이트 주인만 쓸 수 있어요.

create extension if not exists http with schema extensions;
create extension if not exists supabase_vault with schema vault;

create table if not exists public.steam_account (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  steam_id  text not null,
  name      text not null default '',
  secret_id uuid not null,
  linked_at timestamptz not null default now()
);
alter table public.steam_account enable row level security;   -- 정책 없음 = 아무도 직접 못 읽음(아래 함수로만)
revoke all on public.steam_account from public, anon, authenticated;

-- 주인인지 확인
create or replace function public.steam_owner() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null or not exists (select 1 from public.site_owner o where o.user_id = u) then
    raise exception 'NOT_OWNER';
  end if;
  return u;
end $$;

-- 스팀에 물어보기. 주소에 키가 들어가므로 오류 글에 주소가 새지 않게 여기서 잡음
create or replace function public.steam_get(p_url text, out status int, out body jsonb)
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  begin
    select h.status, h.content into r from extensions.http_get(p_url) h;
  exception when others then
    status := 0; body := null; return;
  end;
  status := r.status;
  begin body := r.content::jsonb; exception when others then body := null; end;
end $$;

-- 연결: 키와 프로필 주소를 확인한 뒤 저장
create or replace function public.steam_connect(p_key text, p_profile text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  u uuid := public.steam_owner();
  k text := upper(btrim(coalesce(p_key, '')));
  p text := btrim(coalesce(p_profile, ''));
  sid text; vanity text; nm text; r record; sec uuid;
begin
  if k !~ '^[0-9A-F]{32}$' then return jsonb_build_object('error', 'BAD_KEY'); end if;
  sid := substring(p from '(7656119[0-9]{10})');
  if sid is null then
    vanity := coalesce(substring(p from '/id/([A-Za-z0-9_-]+)'), substring(p from '^([A-Za-z0-9_-]+)$'));
    if vanity is null then return jsonb_build_object('error', 'BAD_PROFILE'); end if;
    select * into r from public.steam_get('https://api.steampowered.com/ISteamUser/ResolveVanityURL/v1/?key=' || k || '&vanityurl=' || vanity);
    if r.status in (401, 403) then return jsonb_build_object('error', 'KEY_REJECTED'); end if;
    if r.status <> 200 then return jsonb_build_object('error', 'STEAM_DOWN'); end if;
    sid := r.body #>> '{response,steamid}';
    if sid is null then return jsonb_build_object('error', 'NO_PROFILE'); end if;
  end if;
  select * into r from public.steam_get('https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=' || k || '&steamids=' || sid);
  if r.status in (401, 403) then return jsonb_build_object('error', 'KEY_REJECTED'); end if;
  if r.status <> 200 then return jsonb_build_object('error', 'STEAM_DOWN'); end if;
  nm := r.body #>> '{response,players,0,personaname}';
  if nm is null then return jsonb_build_object('error', 'NO_PROFILE'); end if;

  select a.secret_id into sec from public.steam_account a where a.user_id = u;
  if sec is not null and exists (select 1 from vault.secrets s where s.id = sec) then
    perform vault.update_secret(sec, k);
  else
    delete from vault.secrets s where s.name = 'steam_api_key';
    sec := vault.create_secret(k, 'steam_api_key', 'My Archives 스팀 연동');
  end if;
  insert into public.steam_account (user_id, steam_id, name, secret_id) values (u, sid, nm, sec)
    on conflict (user_id) do update set steam_id = excluded.steam_id, name = excluded.name, secret_id = excluded.secret_id, linked_at = now();
  return jsonb_build_object('linked', true, 'name', nm);
end $$;

create or replace function public.steam_disconnect() returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid := public.steam_owner();
begin
  delete from vault.secrets s where s.id in (select a.secret_id from public.steam_account a where a.user_id = u);
  delete from public.steam_account a where a.user_id = u;
end $$;

create or replace function public.steam_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := public.steam_owner(); r record;
begin
  select a.name into r from public.steam_account a where a.user_id = u;
  if not found then return jsonb_build_object('linked', false); end if;
  return jsonb_build_object('linked', true, 'name', r.name);
end $$;

-- 내 게임 목록: [{id, name, min(플레이 분)}]
create or replace function public.steam_games() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public.steam_owner(); k text; sid text; r record;
begin
  select d.decrypted_secret, a.steam_id into k, sid from public.steam_account a join vault.decrypted_secrets d on d.id = a.secret_id where a.user_id = u;
  if k is null then return jsonb_build_object('linked', false); end if;
  select * into r from public.steam_get('https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=' || k || '&steamid=' || sid || '&include_appinfo=1&include_played_free_games=1');
  if r.status in (401, 403) then return jsonb_build_object('linked', true, 'error', 'KEY_REJECTED'); end if;
  if r.status <> 200 then return jsonb_build_object('linked', true, 'error', 'STEAM_DOWN'); end if;
  if r.body #> '{response,games}' is null then return jsonb_build_object('linked', true, 'error', 'PRIVATE'); end if;
  return jsonb_build_object('linked', true, 'games', (
    select coalesce(jsonb_agg(jsonb_build_object('id', g -> 'appid', 'name', g -> 'name', 'min', coalesce(g -> 'playtime_forever', '0'::jsonb))), '[]'::jsonb)
    from jsonb_array_elements(r.body #> '{response,games}') g));
end $$;

-- 게임 하나의 도전과제: {done, total, last:[최근에 깬 것 8개 {n 이름, d 설명, i 그림, t 깬 시각(초)}]}
create or replace function public.steam_achievements(p_appid int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := public.steam_owner(); k text; sid text; r record; s record; ach jsonb; info jsonb;
begin
  select d.decrypted_secret, a.steam_id into k, sid from public.steam_account a join vault.decrypted_secrets d on d.id = a.secret_id where a.user_id = u;
  if k is null then return jsonb_build_object('error', 'NOT_LINKED'); end if;
  select * into r from public.steam_get('https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?key=' || k || '&steamid=' || sid || '&appid=' || p_appid || '&l=koreana');
  if r.body #>> '{playerstats,error}' ilike '%not public%' then return jsonb_build_object('error', 'PRIVATE'); end if;
  if r.status = 400 then return jsonb_build_object('done', 0, 'total', 0, 'last', '[]'::jsonb); end if;   -- 도전과제가 없는 게임
  if r.status in (401, 403) then return jsonb_build_object('error', 'KEY_REJECTED'); end if;
  if r.status <> 200 then return jsonb_build_object('error', 'STEAM_DOWN'); end if;
  ach := coalesce(r.body #> '{playerstats,achievements}', '[]'::jsonb);
  -- 그림은 따로 받음(못 받아도 이름만으로 보여 줌)
  select * into s from public.steam_get('https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?key=' || k || '&appid=' || p_appid || '&l=koreana');
  info := coalesce(s.body #> '{game,availableGameStats,achievements}', '[]'::jsonb);
  return jsonb_build_object(
    'done',  (select count(*) from jsonb_array_elements(ach) a where a ->> 'achieved' = '1'),
    'total', jsonb_array_length(ach),
    'last', (select coalesce(jsonb_agg(x.j order by x.t desc), '[]'::jsonb) from (
      select (a ->> 'unlocktime')::bigint t, jsonb_build_object(
        'n', coalesce(nullif(a ->> 'name', ''), i ->> 'displayName', a ->> 'apiname'),
        'd', coalesce(nullif(a ->> 'description', ''), i ->> 'description', ''),
        'i', replace(coalesce(i ->> 'icon', ''), 'http://', 'https://'), 't', (a ->> 'unlocktime')::bigint) j
      from jsonb_array_elements(ach) a
      left join jsonb_array_elements(info) i on i ->> 'name' = a ->> 'apiname'
      where a ->> 'achieved' = '1' order by 1 desc limit 8) x));
end $$;

-- 안쪽 함수는 아무도 직접 못 부르고, 나머지는 로그인한 사람만(안에서 주인인지 또 확인)
revoke all on function public.steam_owner(), public.steam_get(text), public.steam_connect(text, text), public.steam_disconnect(),
  public.steam_status(), public.steam_games(), public.steam_achievements(int) from public, anon, authenticated;
grant execute on function public.steam_connect(text, text), public.steam_disconnect(), public.steam_status(), public.steam_games(), public.steam_achievements(int) to authenticated;

notify pgrst, 'reload schema';
select '스팀 연동 준비 끝! 사이트 ⚙ 화면에서 스팀을 연결하세요' as "결과";
