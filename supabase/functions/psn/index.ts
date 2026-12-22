// 플스 트로피 연동 (Supabase Edge Function 'psn', 2026-12-22)
// - 비공식 방법: 플레이스테이션 앱이 쓰는 주소를 그대로 부름(psn-api 참고). 소니가 바꾸면 멈출 수 있음.
// - 로그인 값(npsso)은 처음 한 번 토큰으로 바꾸는 데만 쓰고 저장하지 않음. 토큰은 Supabase Vault에 암호화해 보관.
// - 사이트 주인만 쓸 수 있음(아래 owner()). 그래서 함수 설정의 'Verify JWT'는 꺼도 안전함.
import postgres from "npm:postgres@3.4.5";

const AUTH = Deno.env.get("PSN_AUTH_BASE") ?? "https://ca.account.sony.com/api/authz/v3/oauth";
const API = Deno.env.get("PSN_API_BASE") ?? "https://m.np.playstation.com/api";
// 플레이스테이션 앱의 공개 식별자(내 계정 정보 아님)
const CLIENT_ID = "09515159-7237-4370-9b40-3806e67c0891";
const BASIC = "Basic MDk1MTUxNTktNzIzNy00MzcwLTliNDAtMzgwNmU2N2MwODkxOnVjUGprYTV0bnRCMktxc1A=";
const REDIRECT = "com.scee.psxandroid.scecompcall://redirect";
const SCOPE = "psn:mobile.v2.core psn:clientapp";
const SECRET = "psn_tokens";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 1, idle_timeout: 20 });

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { ...CORS, "Content-Type": "application/json" } });

class Fail extends Error { constructor(public code: string) { super(code); } }
type Tokens = { access: string; accessExp: number; refresh: string; refreshExp: number };
const hit = (url: string, init: RequestInit = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(15000) }).catch(() => { throw new Fail("PSN_DOWN"); });

async function owner(req: Request) {
  const token = req.headers.get("authorization") ?? "", apikey = req.headers.get("apikey") ?? "";
  if (!token || !apikey) return false;
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/auth/v1/user`, { headers: { Authorization: token, apikey } });
  if (!r.ok) return false;
  const id = (await r.json())?.id;
  if (!id) return false;
  return (await sql`select 1 from public.site_owner where user_id = ${id}`).length > 0;
}

/* ---------- 토큰 보관 (Vault) ---------- */
async function load(): Promise<Tokens | null> {
  const r = await sql`select decrypted_secret s from vault.decrypted_secrets where name = ${SECRET}`;
  try { return r.length ? JSON.parse(r[0].s) : null; } catch { return null; }
}
async function save(t: Tokens) {
  const v = JSON.stringify(t), r = await sql`select id from vault.secrets where name = ${SECRET}`;
  if (r.length) await sql`select vault.update_secret(${r[0].id}::uuid, ${v})`;
  else await sql`select vault.create_secret(${v}, ${SECRET}, 'My Archives 플스 연동')`;
}

/* ---------- 로그인 ---------- */
async function tokenCall(body: Record<string, string>, bad: string): Promise<Tokens> {
  const r = await hit(`${AUTH}/token`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Authorization: BASIC }, body: new URLSearchParams({ ...body, token_format: "jwt" }) });
  const d = await r.json().catch(() => null);
  if (r.status >= 500) throw new Fail("PSN_DOWN");
  if (!d) throw new Fail("BLOCKED");
  if (!d.access_token) throw new Fail(bad);
  const now = Date.now();
  return { access: d.access_token, accessExp: now + (d.expires_in ?? 3600) * 1000, refresh: d.refresh_token ?? body.refresh_token ?? "", refreshExp: d.refresh_token_expires_in ? now + d.refresh_token_expires_in * 1000 : 0 };
}
async function connect(raw: string) {
  const npsso = /[A-Za-z0-9]{64}/.exec(raw)?.[0];
  if (!npsso) throw new Fail("BAD_NPSSO");
  const q = new URLSearchParams({ access_type: "offline", client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: "code", scope: SCOPE });
  const r = await hit(`${AUTH}/authorize?${q}`, { headers: { Cookie: `npsso=${npsso}` }, redirect: "manual" });
  await r.body?.cancel();
  const code = /[?&]code=([^&]+)/.exec(r.headers.get("location") ?? "")?.[1];
  if (!code) throw new Fail(r.status === 403 ? "BLOCKED" : r.status >= 500 ? "PSN_DOWN" : "NPSSO_REJECTED");
  const t = await tokenCall({ code: decodeURIComponent(code), redirect_uri: REDIRECT, grant_type: "authorization_code" }, "NPSSO_REJECTED");
  await call(t.access, "/trophy/v1/users/me/trophyTitles?limit=1");   // 정말 되는지 확인한 뒤 저장
  await sql`create extension if not exists supabase_vault with schema vault`.catch(() => {});   // 보통은 이미 켜져 있음
  await save(t);
}
async function access(): Promise<string> {
  const t = await load();
  if (!t) throw new Fail("NOT_LINKED");
  if (t.accessExp > Date.now() + 60000) return t.access;
  const n = await tokenCall({ refresh_token: t.refresh, grant_type: "refresh_token", scope: SCOPE }, "EXPIRED");
  if (!n.refreshExp) n.refreshExp = t.refreshExp;
  await save(n);
  return n.access;
}

/* ---------- 읽기 ---------- */
// deno-lint-ignore no-explicit-any
async function call(token: string, path: string, lang = "ko-KR"): Promise<any> {
  const r = await hit(API + path, { headers: { Authorization: `Bearer ${token}`, "Accept-Language": lang } });
  const d = await r.json().catch(() => null);
  if (r.status === 401) throw new Fail("EXPIRED");
  if (r.status === 429) throw new Fail("BUSY");
  if (!r.ok || !d || d.error) throw new Fail(!d && r.status === 403 ? "BLOCKED" : "PSN_DOWN");
  return d;
}
// deno-lint-ignore no-explicit-any
async function pages(token: string, path: string, key: string, limit: number, lang?: string): Promise<any[]> {
  const out = [];
  for (let off = 0, i = 0; i < 10; i++) {
    const d = await call(token, `${path}${path.includes("?") ? "&" : "?"}limit=${limit}&offset=${off}`, lang);
    out.push(...(d[key] ?? []));
    if (!d.nextOffset || d.nextOffset <= off) break;
    off = d.nextOffset;
  }
  return out;
}
const minutes = (s: string) => { const m = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(s ?? ""); return m ? (+(m[1] ?? 0)) * 1440 + (+(m[2] ?? 0)) * 60 + (+(m[3] ?? 0)) : 0; };
const sum = (c: Record<string, number> = {}) => (c.bronze ?? 0) + (c.silver ?? 0) + (c.gold ?? 0) + (c.platinum ?? 0);

// 플레이 기록과 트로피의 이름이 다르면(예: 한쪽만 'Remastered') 게임 번호로 짝을 찾음. 한 번에 5개까지
async function setsOf(tk: string, ids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>(), jobs: string[][] = [];
  for (let i = 0; i < Math.min(ids.length, 150); i += 5) jobs.push(ids.slice(i, i + 5));
  const one = async (g: string[]) => {
    const d = await call(tk, `/trophy/v1/users/me/titles/trophyTitles?npTitleIds=${g.map(encodeURIComponent).join(",")}`);
    // deno-lint-ignore no-explicit-any
    for (const t of d.titles ?? []) out.set(t.npTitleId, (t.trophyTitles ?? []).map((x: any) => x.npCommunicationId).filter(Boolean));
  };
  const work = async () => {
    for (let g; (g = jobs.shift());) {
      // 하나라도 없는 번호가 끼면 묶음 전체가 실패하므로 하나씩 다시
      try { await one(g); } catch { if (g.length > 1) for (const id of g) await one([id]).catch(() => {}); }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return out;
}
const key = (s: string) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const GL = "/gamelist/v2/users/me/titles?categories=";

async function games() {
  const tk = await access();
  const T = "/trophy/v1/users/me/trophyTitles";
  // 제목은 한국어·영어 둘 다 받아 기록과 짝지음. 플레이 시간은 못 받아도 트로피는 보여 줌
  const [ko, en, played] = await Promise.all([
    pages(tk, T, "trophyTitles", 800, "ko-KR"), pages(tk, T, "trophyTitles", 800, "en-US"),
    // PC로 한 게임(pspc)도 받음. 안 되면 PS4·PS5만
    pages(tk, GL + "ps4_game,ps5_native_game,pspc_game,unknown", "titles", 200).catch(() => pages(tk, GL + "ps4_game,ps5_native_game", "titles", 200)).catch(() => []),
  ]);
  const known = new Set([...ko, ...en].map((t) => key(t.trophyTitleName)));
  const sets = await setsOf(tk, played.filter((p) => p.titleId && ![p.name, p.localizedName, p.concept?.name].some((n) => known.has(key(n)))).map((p) => p.titleId));
  const enName = new Map(en.map((t) => [t.npCommunicationId, t.trophyTitleName]));
  return {
    linked: true, v: 3,   // v2(2026-12-22): 처음·마지막 플레이 날짜와 그림. v3: PC 게임, 게임 번호로 짝짓기(ids), 트로피 그림(icon)
    titles: ko.map((t) => ({ id: t.npCommunicationId, svc: t.npServiceName, names: [...new Set([t.trophyTitleName, enName.get(t.npCommunicationId)].filter(Boolean))], plat: t.trophyTitlePlatform, done: sum(t.earnedTrophies), total: sum(t.definedTrophies), at: t.lastUpdatedDateTime, icon: t.trophyTitleIconUrl ?? "" })),
    played: played.map((p) => ({ names: [...new Set([p.name, p.localizedName, p.concept?.name].filter(Boolean))], min: minutes(p.playDuration), first: p.firstPlayedDateTime ?? "", last: p.lastPlayedDateTime ?? "", img: p.localizedImageUrl || p.imageUrl || "", ids: sets.get(p.titleId) ?? [] })),
  };
}
async function trophies(id: string, svc: string) {
  if (!/^NPWR\d{5}_\d{2}$/.test(id) || !/^trophy2?$/.test(svc)) throw new Fail("BAD_ID");
  const tk = await access(), tail = `npCommunicationIds/${id}/trophyGroups/all/trophies?npServiceName=${svc}`;
  const [mine, info] = await Promise.all([pages(tk, `/trophy/v1/users/me/${tail}`, "trophies", 400), pages(tk, `/trophy/v1/${tail}`, "trophies", 400)]);
  const by = new Map(info.map((t) => [t.trophyId, t]));
  const got = mine.filter((t) => t.earned), n = { p: 0, g: 0, s: 0, b: 0 } as Record<string, number>;
  got.forEach((t) => { n[t.trophyType[0]]++; });
  return {
    done: got.length, total: mine.length, kinds: n,
    last: got.sort((a, b) => String(b.earnedDateTime).localeCompare(String(a.earnedDateTime))).slice(0, 8).map((t) => {
      const i = by.get(t.trophyId) ?? {};
      return { n: i.trophyName ?? "숨겨진 트로피", d: i.trophyDetail ?? "", i: i.trophyIconUrl ?? "", t: Math.floor(Date.parse(t.earnedDateTime) / 1000) || 0, k: t.trophyType[0] };
    }),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    if (!(await owner(req))) return json({ error: "NOT_OWNER" });
    const b = await req.json().catch(() => ({}));
    if (b.action === "status") { const t = await load(); return json(t ? { linked: true, until: t.refreshExp || null } : { linked: false }); }
    if (b.action === "connect") { await connect(String(b.npsso ?? "")); return json({ linked: true }); }
    if (b.action === "disconnect") { await sql`delete from vault.secrets where name = ${SECRET}`; return json({ linked: false }); }
    if (b.action === "games") return json(await games());
    if (b.action === "trophies") return json(await trophies(String(b.id ?? ""), String(b.svc ?? "")));
    return json({ error: "BAD_ACTION" });
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.code });
    console.error("psn", e instanceof Error ? e.name : "error");   // 토큰이 기록에 남지 않게 이름만
    return json({ error: "SERVER" });
  }
});
