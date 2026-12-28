/* My Archives 자동 채우기 — 독립 사이트용 (2026-12-21)
 *
 * Claude 아티팩트 안에서는 앱들이 claude.use('sample')·Spotify 커넥터로 자동 채우기를 하지만,
 * 독립 사이트(GitHub Pages 등)에는 그게 없음. 이 파일이 그 자리를 대신한다.
 *
 *  0단계 (키 없이 바로): 위키데이터(게임·영화 한국어 제목·출시일·감독·장르·메타 점수 일부, 스팀 커버),
 *                         iTunes 검색 + MusicBrainz(음반·곡·수록곡·재생 시간·커버, 한글·일본어 원제)
 *  1단계 (무료 키):       TMDB(영화 전부 + 포스터), RAWG(게임 메타 점수·출시일), OMDb(IMDb 평점·메타스코어),
 *                         Spotify Client ID·Secret(앱 주인 Premium 필요: 원어 제목·수록곡·Spotify 재생 링크)
 *  2단계 (선택, 유료):    Claude API 키 → 빈 칸만 웹 검색으로 마저 채움(게임 유저 점수, 곡 제목 번역 등)
 *
 * 키는 이 브라우저 localStorage('autofill.keys')에만 저장. 사이트 코드·GitHub에는 올라가지 않음.
 * 앱 쪽에서는 window.AutoFill.game / .movie / .music 의 suggest(q)·details(cand) 만 부르면 됨.
 * 돌려주는 모양은 앱들의 기존 infoSearch() 답(JSON)과 같게 맞춤 → 앱의 채우기 코드를 그대로 씀.
 */
(function () {
  'use strict';
  const LS = 'autofill.keys';
  const IN_CLAUDE = !!(window.claude && window.claude.use);

  /* ---------------- 설정(키) ---------------- */
  function keys() { try { return JSON.parse(localStorage.getItem(LS) || '{}') || {}; } catch (e) { return {}; } }
  function setKeys(k) {
    const cur = keys(), next = { ...cur, ...k };
    Object.keys(next).forEach(x => { if (next[x] == null || String(next[x]).trim() === '') delete next[x]; else next[x] = String(next[x]).trim(); });
    localStorage.setItem(LS, JSON.stringify(next));
    memo.clear();
    return next;
  }
  function status() {
    const k = keys();
    return { wikidata: true, itunes: true, musicbrainz: true, spotify: !!(k.spotifyId && k.spotifySecret), tmdb: !!k.tmdb, rawg: !!k.rawg, omdb: !!k.omdb, claude: !!k.claude, claudeModel: k.claudeModel || DEFAULT_MODEL };
  }

  /* ---------------- 공통 도우미 ---------------- */
  const hasKo = s => /[가-힣]/.test(String(s || ''));
  const isLatin = s => /^[\x00-\x7F\u00C0-\u024F\u2018-\u201F\u2013\u2014]*$/.test(String(s || ''));
  const nk = s => String(s || '').toLowerCase().normalize('NFKC').replace(/[\s'"’‘`.,!?:;()（）\[\]{}「」『』・·~\-–—_/&+*#]+/g, '');
  const memo = new Map();
  async function cached(key, fn, ttl = 10 * 60 * 1000) {
    const hit = memo.get(key);
    if (hit && Date.now() - hit.t < ttl) return hit.p;
    const p = fn();
    memo.set(key, { t: Date.now(), p });
    p.catch(() => memo.delete(key));
    return p;
  }
  function err(code, msg) { const e = new Error(msg || code); e.code = code; return e; }
  async function getJSON(url, { headers, timeout = 12000 } = {}) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout);
    try {
      let r = await fetch(String(url), { headers, signal: ctl.signal });
      if (r.status === 429) {   // 너무 잦으면 서버가 말한 만큼(최대 5초) 쉬고 한 번 더
        const w = Math.min(5, +(r.headers.get('retry-after') || 2) || 2) * 1000;
        await new Promise(res => setTimeout(res, w));
        r = await fetch(String(url), { headers, signal: ctl.signal });
      }
      if (r.status === 401 || r.status === 403) throw err('bad_key', `${new URL(String(url)).host} 키가 맞지 않아요 (${r.status})`);
      if (r.status === 429) throw err('rate_limited', '잠시 뒤에 다시 해 주세요');
      if (!r.ok) throw err('http_' + r.status, `${new URL(String(url)).host} ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }
  // iTunes 검색은 CORS 헤더가 늘 붙지는 않아서, fetch가 막히면 JSONP로 다시 시도
  let jpN = 0;
  function jsonp(url, timeout = 12000) {
    return new Promise((res, rej) => {
      const cb = '__afjp' + (++jpN) + '_' + Date.now(), s = document.createElement('script');
      const done = () => { delete window[cb]; s.remove(); clearTimeout(t); };
      const t = setTimeout(() => { done(); rej(err('timeout')); }, timeout);
      window[cb] = d => { done(); res(d); };
      s.onerror = () => { done(); rej(err('network')); };
      const u = new URL(String(url)); u.searchParams.set('callback', cb); s.src = u.toString();
      document.head.appendChild(s);
    });
  }
  async function itunes(url) { try { return await getJSON(url); } catch (e) { if (e.code === 'rate_limited') throw e; return await jsonp(url); } }
  const ymd = s => { const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(String(s || '')); return m ? [m[1], m[2], m[3]].filter(Boolean).join('-') : ''; };
  const yearOf = s => (/^\d{4}/.exec(String(s || '')) || [''])[0];
  const msToClock = ms => { const s = Math.round(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`; };
  const fillMissing = (a, b) => { for (const [k, v] of Object.entries(b || {})) { const cur = a[k]; const empty = cur == null || cur === '' || (Array.isArray(cur) && !cur.length); if (empty && v != null && v !== '' && !(Array.isArray(v) && !v.length) && v !== 'null') a[k] = v; } return a; };
  // 답 글자에서 JSON 하나 꺼내기 (```json 울타리·앞뒤 설명 무시)
  function parseLoose(txt) {
    const s = String(txt || '').replace(/```(?:json)?/gi, '');
    const i = s.search(/[\[{]/); if (i < 0) return null;
    const open = s[i], close = open === '[' ? ']' : '}', j = s.lastIndexOf(close);
    if (j <= i) return null;
    try { return JSON.parse(s.slice(i, j + 1)); } catch (e) { return null; }
  }
  const numIn = v => { const m = /\d+(?:\.\d+)?/.exec(String(v ?? '')); return m ? +m[0] : NaN; };

  /* ---------------- 위키데이터 (키 없음) ---------------- */
  const WD = 'https://www.wikidata.org/w/api.php';
  async function wd(params) {
    const u = new URL(WD);
    Object.entries({ format: 'json', origin: '*', ...params }).forEach(([k, v]) => u.searchParams.set(k, v));
    return getJSON(u);
  }
  async function wdSearch(q, lang) {
    return cached('wds:' + lang + ':' + q, async () => {
      const r = await wd({ action: 'wbsearchentities', search: q, language: lang, uselang: lang, type: 'item', limit: '15' });
      return r.search || [];
    });
  }
  async function wdGet(ids, props = 'labels|descriptions|claims|sitelinks') {
    const out = {}, list = [...new Set(ids.filter(Boolean))];
    for (let i = 0; i < list.length; i += 50) {
      const chunk = list.slice(i, i + 50);
      const r = await cached('wdg:' + props + ':' + chunk.join('|'), () => wd({ action: 'wbgetentities', ids: chunk.join('|'), props, languages: 'ko|en|mul|ja' }));
      Object.assign(out, r.entities || {});
    }
    return out;
  }
  const claims = (e, p) => ((e && e.claims && e.claims[p]) || []).filter(c => c.rank !== 'deprecated');
  const dv = c => c && c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value;
  const qids = (e, p) => claims(e, p).map(c => dv(c) && dv(c).id).filter(Boolean);
  const label = (e, langs = ['ko', 'en'], strict) => { for (const l of langs) { const v = e && e.labels && e.labels[l] && e.labels[l].value; if (v) return v; } if (strict) return ''; const any = Object.values((e && e.labels) || {})[0]; return any ? any.value : ''; };
  const labelEn = e => label(e, ['en', 'mul'], true);
  // 음악 장르: 가수(밴드)와 앨범의 '장르(P136)'. 가수는 음반사(P264)·디스코그래피(P358)·악기(P1303) 같은 음악 정보가 있는 항목만 인정
  const MUSIC_ACT = e => ['P264', 'P358', 'P1303', 'P412', 'P2850', 'P1902', 'P434'].some(p => claims(e, p).length);
  async function wdMusicGenres(artist, title, kind) {
    artist = String(artist || '').split(/,|&| x | feat\.?/i)[0].trim(); if (!artist) return [];
    const lang = hasKo(artist) ? 'ko' : hasJa(artist) ? 'ja' : 'en';
    const hits = (await wdSearch(artist, lang)).slice(0, 6).map(h => h.id);
    const ents = await wdGet(hits, 'labels|claims');
    const a = hits.map(id => ents[id]).find(e => e && MUSIC_ACT(e) && claims(e, 'P136').length);
    let gids = [];
    // 앨범 장르가 있으면 그걸 먼저(같은 가수의 앨범인지 P175로 확인)
    if (a && title && kind === 'album') try {
      const al = (await wdSearch(title, hasKo(title) ? 'ko' : hasJa(title) ? 'ja' : 'en')).slice(0, 8).map(h => h.id);
      const ae = await wdGet(al, 'labels|claims');
      const m = al.map(id => ae[id]).find(e => e && qids(e, 'P175').includes(a.id) && claims(e, 'P136').length);
      if (m) gids = qids(m, 'P136');
    } catch (e) { }
    const aids = a ? qids(a, 'P136').filter(id => !gids.includes(id)).slice(0, 6) : [];
    gids = gids.slice(0, 6); if (!gids.length && !aids.length) return { album: [], artist: [] };
    const names = await wdLabels([...gids, ...aids], ['ko', 'en', 'mul']);
    return { album: gids.map(id => names[id]).filter(Boolean), artist: aids.map(id => names[id]).filter(Boolean) };
  }
  const desc = (e, l) => (e && e.descriptions && e.descriptions[l] && e.descriptions[l].value) || '';
  function wdTime(v) {
    const m = v && /^([+-]?\d+)-(\d\d)-(\d\d)/.exec(v.time || ''); if (!m) return '';
    const y = String(+m[1]); if (+y < 1800) return '';
    return v.precision >= 11 ? `${y}-${m[2]}-${m[3]}` : v.precision === 10 ? `${y}-${m[2]}` : y;
  }
  // 출시일: 한국(Q884) 표시가 있으면 그것, 없으면 가장 이른 날짜
  function wdDate(e, preferKR) {
    const all0 = claims(e, 'P577'), pref = all0.filter(c => c.rank === 'preferred');
    const cs = pref.length ? pref : all0;   // 앞서 해보기(얼리 액세스) 날짜보다 '대표'로 표시된 정식 출시일을 먼저
    const pick = list => list.map(c => wdTime(dv(c))).filter(Boolean).sort((a, b) => a.length !== b.length ? b.length - a.length : a.localeCompare(b))[0] || '';
    if (preferKR) {
      const kr = cs.filter(c => ((c.qualifiers && c.qualifiers.P291) || []).some(q => q.datavalue && q.datavalue.value && q.datavalue.value.id === 'Q884'));
      const d = pick(kr); if (d) return d;
    }
    const all = cs.map(c => wdTime(dv(c))).filter(Boolean);
    if (!all.length) return '';
    const minYear = all.map(yearOf).sort()[0];
    return pick(cs.filter(c => yearOf(wdTime(dv(c))) === minYear));
  }
  // 리뷰 점수(P444) 중 메타크리틱(Q150248)
  function wdMetacritic(e) {
    let meta = null, user = null;
    for (const c of claims(e, 'P444')) {
      const by = ((c.qualifiers && c.qualifiers.P447) || []).map(q => q.datavalue && q.datavalue.value && q.datavalue.value.id);
      if (!by.includes('Q150248')) continue;
      const s = String(dv(c) || ''), m = /(\d+(?:\.\d+)?)\s*\/\s*(\d+)/.exec(s); if (!m) continue;
      if (+m[2] === 100 && meta == null) meta = Math.round(+m[1]);
      if (+m[2] === 10 && user == null) user = +m[1];
    }
    return { meta, user };
  }
  const sitelinkCount = e => Object.keys((e && e.sitelinks) || {}).length;
  const GAME_Q = new Set(['Q7889', 'Q4393107', 'Q64170203', 'Q65963104', 'Q209163', 'Q1066707', 'Q21125433', 'Q16070115', 'Q848991']);
  const FILM_Q = new Set(['Q11424', 'Q24869', 'Q202866', 'Q506240', 'Q24862', 'Q17517379', 'Q229390', 'Q93204', 'Q20650540', 'Q18011172', 'Q1257444']);
  const TV_Q = new Set(['Q5398426', 'Q1259759', 'Q63952888', 'Q581714', 'Q526877', 'Q117467246', 'Q15416', 'Q21188110', 'Q1366112']);
  const isKind = (e, kind) => {
    const p31 = qids(e, 'P31');
    if (kind === 'tv') return p31.some(q => TV_Q.has(q)) || (/television|tv series|web series|miniseries|anime series|드라마|텔레비전|애니메이션/.test((desc(e, 'en') + ' ' + desc(e, 'ko')).toLowerCase()) && !/season|시즌|episode|character|등장인물|actor|배우|film|영화|channel|network|방송국/.test((desc(e, 'en') + ' ' + desc(e, 'ko')).toLowerCase()));
    if (p31.some(q => (kind === 'game' ? GAME_Q : FILM_Q).has(q))) return true;
    const d = (desc(e, 'en') + ' ' + desc(e, 'ko')).toLowerCase();
    if (/series|시리즈|franchise|character|등장인물|soundtrack|사운드트랙|novel|소설|television series|드라마 시리즈/.test(d)) return false;
    return kind === 'game' ? /video game|비디오 게임|컴퓨터 게임|게임/.test(d) : /\bfilm\b|movie|영화/.test(d);
  };
  async function wdCandidates(q, kind) {
    const lang = hasKo(q) ? 'ko' : 'en';
    let hits = await wdSearch(q, lang);
    if (hits.length < 5 && lang === 'en') hits = hits.concat(await wdSearch(q, 'ko'));
    const ents = await wdGet(hits.map(h => h.id));
    const key = nk(q);
    const list = hits.map((h, i) => ({ h, e: ents[h.id], i })).filter(x => x.e && isKind(x.e, kind));
    const seen = new Set();
    return list.filter(x => !seen.has(x.h.id) && seen.add(x.h.id))
      .map(x => { const ko = nk(label(x.e, ['ko'], true)), en = nk(label(x.e, ['en', 'mul'], true)); const pre = ko.startsWith(key) || en.startsWith(key) ? 1 : 0; return { ...x, score: pre * 1000 + sitelinkCount(x.e) * 10 - x.i }; })
      .sort((a, b) => b.score - a.score).map(x => x.e);
  }
  async function wdLabels(ids, langs) { const ents = await wdGet(ids, 'labels'); const m = {}; for (const id of ids) m[id] = label(ents[id], langs); return m; }

  /* ---------------- 커버 이미지 → File (앱의 shrink()에 그대로 넘김) ---------------- */
  async function coverFile(urls) {
    for (const url of [].concat(urls || []).filter(Boolean)) {
      try {
        const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 15000);
        const r = await fetch(url, { mode: 'cors', signal: ctl.signal }); clearTimeout(t);
        if (!r.ok) continue;
        const b = await r.blob(); if (!/^image\//.test(b.type) || b.size < 2000) continue;
        return new File([b], 'cover.' + (b.type.split('/')[1] || 'jpg'), { type: b.type });
      } catch (e) { /* 다음 주소 */ }
    }
    return null;
  }

  /* ---------------- Claude API (선택) ---------------- */
  const DEFAULT_MODEL = 'claude-opus-5-5';
  const FALLBACK_OK = /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5-[12])$/;
  let sdkP = null;
  async function claudeJSON(prompt, { webSearch = false } = {}) {
    const k = keys(); if (!k.claude) return null;
    if (!sdkP) sdkP = import('https://esm.sh/@anthropic-ai/sdk@1.23.0').then(m => m.default || m.Anthropic);
    const Anthropic = await sdkP;
    const client = new Anthropic({ apiKey: k.claude, dangerouslyAllowBrowser: true });
    const model = k.claudeModel || DEFAULT_MODEL;
    const base = {
      model, max_tokens: 16000,
      output_config: { effort: 'low' },
      ...(FALLBACK_OK.test(model) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
      ...(webSearch ? { tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 5 }] } : {})
    };
    let messages = [{ role: 'user', content: prompt }];
    for (let i = 0; i < 4; i++) {
      let r;
      try { r = await client.beta.messages.create({ ...base, messages }); }
      catch (e) {
        if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw err('bad_key', 'Claude API 키가 맞지 않아요');
        if (e instanceof Anthropic.RateLimitError) throw err('rate_limited');
        throw e;
      }
      if (r.stop_reason === 'pause_turn') { messages = [...messages, { role: 'assistant', content: r.content }]; continue; }
      if (r.stop_reason === 'refusal') return null;
      return parseLoose(r.content.filter(b => b.type === 'text').map(b => b.text).join('\n'));
    }
    return null;
  }
  async function claudeSafe(prompt, opt) { try { return await claudeJSON(prompt, opt); } catch (e) { console.warn('[AutoFill] Claude 보강 실패', e); return null; } }

  /* ======================================================================
   * 게임
   * ====================================================================== */
  const RAWG = 'https://api.rawg.io/api';
  async function rawgFind(title, year) {
    const k = keys().rawg; if (!k || !title) return null;
    const u = new URL(RAWG + '/games'); u.searchParams.set('key', k); u.searchParams.set('search', title); u.searchParams.set('page_size', '10'); u.searchParams.set('search_precise', 'true');
    const r = await cached('rawg:' + title, () => getJSON(u));
    const want = nk(title), rs = r.results || [];
    const score = g => (nk(g.name) === want ? 100 : nk(g.name).startsWith(want) ? 40 : 0) + (year && yearOf(g.released) === String(year) ? 30 : 0) + Math.min(20, (g.added || 0) / 1000);
    const best = rs.slice().sort((a, b) => score(b) - score(a))[0];
    if (!best || score(best) < 40) return null;
    const d = await cached('rawgd:' + best.id, () => getJSON(`${RAWG}/games/${best.id}?key=${encodeURIComponent(k)}`));
    return d;
  }
  // 위키데이터 플랫폼 번호 → 이름 (자주 나오는 것만, 나머지는 이름을 받아 와서 판단)
  const PLAT_Q = { Q19610114: 'Switch', Q5014725: 'PlayStation 4', Q63184502: 'PlayStation 5', Q13361286: 'Xbox One', Q98973368: 'Xbox Series X', Q1406: 'Windows', Q14116: 'macOS', Q388: 'Linux', Q16338: 'PC', Q132020: 'Xbox', Q8079: 'Wii' };
  const PLAT_RE = [['Switch', /switch/i], ['PlayStation', /playstation|ps[345]\b/i], ['Steam', /windows|pc\b|steam|macos|linux/i], ['Xbox', /xbox/i]];
  const platOf = names => [...new Set(names.flatMap(n => PLAT_RE.filter(([, re]) => re.test(n)).map(([l]) => l)))];
  const steamCovers = id => id ? [
    `https://shared.steamstatic.com/store_item_assets/steam/apps/${id}/library_600x900_2x.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900_2x.jpg`,
    `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900.jpg`] : [];

  const game = {
    // 자동완성 후보: [{title, titleEn, year, maker, ref}]  (앱의 기존 후보 모양)
    async suggest(q) {
      q = String(q || '').trim(); if (!q) return [];
      const ents = (await wdCandidates(q, 'game')).slice(0, 6);
      if (!ents.length && keys().rawg && !hasKo(q)) {
        const u = new URL(RAWG + '/games'); u.searchParams.set('key', keys().rawg); u.searchParams.set('search', q); u.searchParams.set('page_size', '6');
        const r = await cached('rawgs:' + q, () => getJSON(u));
        return (r.results || []).map(g => ({ title: g.name, titleEn: g.name, year: yearOf(g.released), maker: '', ref: { rawg: g.id } }));
      }
      const devs = await wdLabels(ents.flatMap(e => qids(e, 'P178').slice(0, 1)));
      return ents.map(e => ({ title: label(e, ['ko', 'en']), titleEn: label(e, ['en', 'mul'], true), year: yearOf(wdDate(e)), maker: devs[qids(e, 'P178')[0]] || '', ref: { wd: e.id } }));
    },
    // 상세: {titleKo, titleEn, releaseDate, platforms[], metascore, userscore, covers[], ids{}}
    async details(c) {
      c = c || {}; const ref = c.ref || {};
      const title = String(c.title || '').trim(), titleEn0 = String(c.titleEn || '').trim();
      const out = { titleKo: '', titleEn: '', releaseDate: '', platforms: [], metascore: null, userscore: null, covers: [], ids: {}, sources: [] };
      // 1) 위키데이터
      let e = null;
      try {
        if (ref.wd) e = (await wdGet([ref.wd]))[ref.wd];
        else if (title || titleEn0) {
          const cs = await wdCandidates(title || titleEn0, 'game');
          e = cs.find(x => c.year && yearOf(wdDate(x)) === String(c.year)) || cs.find(x => nk(label(x, ['ko'], true)) === nk(title) || nk(label(x, ['en', 'mul'], true)) === nk(title || titleEn0)) || cs[0] || null;
        }
      } catch (er) { console.warn('[AutoFill] 위키데이터', er); }
      if (e) {
        out.sources.push('wikidata'); out.ids.wikidata = e.id;
        const ko = label(e, ['ko'], true); out.titleKo = hasKo(ko) ? ko : ''; out.titleEn = label(e, ['en', 'mul'], true);
        out.releaseDate = wdDate(e);
        const mc = wdMetacritic(e); out.metascore = mc.meta; out.userscore = mc.user;
        const pq = qids(e, 'P400'), known = pq.filter(q => PLAT_Q[q]), unknown = pq.filter(q => !PLAT_Q[q]);
        const pl = unknown.length ? await wdLabels(unknown, ['en', 'mul']).catch(() => ({})) : {};
        out.platforms = platOf([...known.map(q => PLAT_Q[q]), ...Object.values(pl)]);
        const steam = (claims(e, 'P1733').map(dv)[0]) || '';
        if (steam) { out.ids.steam = String(steam); out.covers.push(...steamCovers(steam)); out.platforms = [...new Set([...out.platforms, 'Steam'])]; }
      }
      // 2) RAWG (키 있으면): 메타 점수·출시일·기기 보강
      try {
        const g = await rawgFind(out.titleEn || titleEn0 || title, c.year || yearOf(out.releaseDate));
        if (g) {
          out.sources.push('rawg'); out.ids.rawg = g.id;
          if (g.metacritic != null) out.metascore = g.metacritic;
          fillMissing(out, { titleEn: g.name, releaseDate: ymd(g.released) });
          out.platforms = [...new Set([...out.platforms, ...platOf((g.platforms || []).map(p => p.platform && p.platform.name || ''))])];
          const st = (g.stores || []).find(s => s.store && s.store.slug === 'steam');
          if (st && !out.ids.steam) { const m = /app\/(\d+)/.exec(st.url || ''); if (m) { out.ids.steam = m[1]; out.covers.push(...steamCovers(m[1])); } }
        }
      } catch (er) { if (er.code === 'bad_key') throw er; console.warn('[AutoFill] RAWG', er); }
      // 3) Claude (키 있으면): 아직 빈 칸만
      const need = !out.titleKo || !/^\d{4}-\d{2}-\d{2}$/.test(out.releaseDate) || out.metascore == null || out.userscore == null;
      if (need && keys().claude) {
        const d = await claudeSafe(`게임 기록 앱에 채울 정보를 웹에서 찾아 주세요.
게임: "${title || out.titleKo}"${out.titleEn || titleEn0 ? ` (${out.titleEn || titleEn0})` : ''}${c.year || yearOf(out.releaseDate) ? `, ${c.year || yearOf(out.releaseDate)}년 출시` : ''}
정확히 이 게임의 정보만 찾아, 아래 JSON 하나로만 답하세요. 설명 문장 없이 JSON만.
{"titleKo":"한국 정식 제목(한국어 제목이 없으면 원제)","titleEn":"영문 원제","releaseDate":"첫 정식 출시일 YYYY-MM-DD (모르면 null)","platforms":["출시 플랫폼: Switch, PlayStation, Steam, Xbox 중 해당하는 것"],"metascore":메타크리틱 메타스코어 0~100 정수 또는 null,"userscore":메타크리틱 유저 점수 0~10 숫자 또는 null}
메타스코어와 유저 점수는 metacritic.com에서 꼭 찾아 채우고(여러 기기판이 있으면 가장 대표적인 판), 확실하지 않은 값은 null로 두세요.`, { webSearch: true });
        if (d && typeof d === 'object') {
          out.sources.push('claude');
          if (!/^\d{4}-\d{2}-\d{2}$/.test(out.releaseDate) && /^\d{4}-\d{2}-\d{2}$/.test(String(d.releaseDate || ''))) out.releaseDate = d.releaseDate;
          if (!out.titleKo && hasKo(d.titleKo)) out.titleKo = d.titleKo;
          if (out.metascore == null && numIn(d.metascore) >= 0) out.metascore = Math.round(numIn(d.metascore));
          if (out.userscore == null && numIn(d.userscore) >= 0) out.userscore = numIn(d.userscore);
          fillMissing(out, { titleEn: d.titleEn, platforms: Array.isArray(d.platforms) ? d.platforms : [] });
        }
      }
      if (!out.sources.length) throw err('not_found', '정보를 찾지 못했어요');
      out.cover = out.covers[0] || '';
      return out;
    },
    // 게임 소개(2026-12-24): 만든 곳·장르·시리즈·기기·사람 + 위키백과 첫머리. 이름이 같은 게임일 때만, 못 찾으면 null
    async about({ titleKo, titleEn, releaseDate }) {
      const names = [titleKo, titleEn].filter(Boolean), want = names.map(nk), y = yearOf(releaseDate), seen = {};
      const name = e => ['ko', 'en', 'mul', 'ja'].map(l => nk(label(e, [l], true))).filter(Boolean);
      const dates = e => claims(e, 'P577').map(c => String((dv(c) || {}).time || '').slice(1, 11));
      const rank = e => (name(e).some(n => want.includes(n)) ? 2 : name(e).some(n => want.some(w => Math.min(n.length, w.length) > 3 && (n.includes(w) || w.includes(n)))) && releaseDate && dates(e).includes(releaseDate) ? 1 : 0)
        && (name(e).some(n => want.includes(n)) ? 2 : 1) + (y && dates(e).some(d => d.slice(0, 4) === y) ? 4 : 0);
      let e = null;
      for (const q of [titleEn, titleKo].filter(Boolean)) {
        for (const x of await wdCandidates(q, 'game')) seen[x.id] = x;
        e = Object.values(seen).sort((a, b) => rank(b) - rank(a))[0];
        if (e && rank(e) >= 5) break;   // 이름과 나온 해가 다 맞음
      }
      if (!e || !rank(e) || (y && dates(e).length && rank(e) < 5)) return null;   // 해가 다르면 같은 이름의 다른 판
      const P = { dev: ['P178', 2], pub: ['P123', 2], genres: ['P136', 3], series: ['P179', 1], directors: ['P57', 2], composers: ['P86', 3], plats: ['P400', 8] };
      const ids = Object.fromEntries(Object.entries(P).map(([k, [p, n]]) => [k, qids(e, p).slice(0, n)]));
      const lb = await wdLabels([...new Set(Object.values(ids).flat())], ['ko', 'en', 'mul']);
      const out = Object.fromEntries(Object.entries(ids).map(([k, v]) => [k, [...new Set(v.map(q => lb[q]).filter(Boolean))]]));
      out.genres = [...new Set(out.genres.filter(hasKo).map(t => t.replace(/\s*(비디오)?\s*게임$/, '').trim()).filter(Boolean))];
      out.plats = [...new Set(out.plats.map(t => t.replace('마이크로소프트 윈도우', 'Windows').replace('플레이스테이션', 'PlayStation').replace(/^닌텐도 스위치/, 'Switch').replace('엑스박스', 'Xbox').replace(/(PlayStation|Xbox) ?(?=\S)/, '$1 ').replace('Xbox 원', 'Xbox One').replace(/^Xbox (시리즈|Series) X.*/, 'Xbox Series X|S')))];
      out.wd = e.id; out.intro = ''; out.src = '';
      const site = e.sitelinks || {}, lead = async lang => {
        const t = (site[lang + 'wiki'] || {}).title; if (!t) return '';
        const u = new URL(`https://${lang}.wikipedia.org/w/api.php`);
        Object.entries({ action: 'query', prop: 'extracts', exintro: '1', explaintext: '1', redirects: '1', titles: t, format: 'json', formatversion: '2', origin: '*' }).forEach(([k, v]) => u.searchParams.set(k, v));
        const r = await getJSON(u), x = String((((r.query || {}).pages || [])[0] || {}).extract || '').replace(/\s*\((영어|일본어|한국어)\s*:[^()]*\)/g, '').replace(/\s*\([^()]*[\u3040-\u30ff\u4e00-\u9fff][^()]*\)/g, '').replace(/\(\s*[,;]?\s*\)/g, '').replace(/[ \t]+/g, ' ').trim();
        let s = ''; for (const p of x.split(/(?<=[다요.!?]\.|[^\d\s.][.!?])\s+/)) { if (s && s.length + p.length > (lang === 'ko' ? 520 : 1000)) break; s += (s ? ' ' : '') + p; }
        out.src = `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`; return s;
      };
      try {
        const ko = await lead('ko'), kos = out.src; out.intro = ko;
        if (ko.length < 90) {   // 한국어 문서가 없거나 너무 짧으면 영어 문서를 번역
          const en = await lead('en'), ps = en.split(/(?<=[^\d\s.][.!?])\s+/).filter(Boolean), tr = en ? await translateKo(ps, 'en') : [];
          if (tr.length && tr.every(t => hasKo(t))) { out.intro = tr.join(' '); out.tr = 1; } else out.src = kos;
        }
      } catch (er) { console.warn('[AutoFill] 위키백과', er); out.part = 1; if (!out.intro) out.src = ''; }
      return out;
    },
    coverFile
  };

  /* ======================================================================
   * 영화
   * ====================================================================== */
  const TMDB = 'https://api.themoviedb.org/3';
  function tmdbURL(path, params = {}) {
    const k = keys().tmdb, u = new URL(TMDB + path);
    Object.entries(params).forEach(([a, b]) => u.searchParams.set(a, b));
    if (k && !/^eyJ/.test(k)) u.searchParams.set('api_key', k);   // v3 키
    return u;
  }
  const tmdbHeaders = () => { const k = keys().tmdb; return k && /^eyJ/.test(k) ? { Authorization: 'Bearer ' + k, accept: 'application/json' } : { accept: 'application/json' }; };   // v4 읽기 토큰
  const tmdb = (path, params) => { const u = tmdbURL(path, params); return cached('tmdb:' + u.pathname + u.search.replace(/api_key=[^&]+/, ''), () => getJSON(u, { headers: tmdbHeaders() })); };
  async function omdb(imdbId) {
    const k = keys().omdb; if (!k || !/^tt\d+$/.test(imdbId || '')) return null;
    const d = await cached('omdb:' + imdbId, () => getJSON(`https://www.omdbapi.com/?apikey=${encodeURIComponent(k)}&i=${imdbId}`));
    if (d.Response === 'False') { if (/invalid api key/i.test(d.Error || '')) throw err('bad_key', 'OMDb 키가 맞지 않아요'); return null; }
    return { metascore: /^\d+$/.test(d.Metascore || '') ? +d.Metascore : null, imdb: /^\d/.test(d.imdbRating || '') ? +d.imdbRating : null };
  }
  // 감독 이름: TMDB는 원어/영어 이름을 줘서, 한국어 번역 이름이 있으면 그걸로
  async function tmdbKoName(p) {
    if (!p) return '';
    if (hasKo(p.name)) return p.name;
    try { const tr = await tmdb(`/person/${p.id}/translations`); const ko = (tr.translations || []).find(t => t.iso_639_1 === 'ko' && t.data && t.data.name); return ko ? ko.data.name : p.name; } catch (e) { return p.name; }
  }
  const cleanGenre = s => String(s || '').replace(/\s*영화$/, '').replace(/ film$/i, '').trim();

  const movie = {
    // [{title, titleEn, year, director, ref}]
    async suggest(q) {
      q = String(q || '').trim(); if (!q) return [];
      if (keys().tmdb) {
        const r = await tmdb('/search/movie', { query: q, language: 'ko-KR', include_adult: 'false' });
        const rs = (r.results || []).slice().sort((a, b) => (nk(b.title).startsWith(nk(q)) - nk(a.title).startsWith(nk(q))) || (b.popularity || 0) - (a.popularity || 0)).slice(0, 6);
        const dirs = await Promise.all(rs.map(m => tmdb(`/movie/${m.id}/credits`, { language: 'ko-KR' }).then(c => tmdbKoName((c.crew || []).find(p => p.job === 'Director'))).catch(() => '')));
        return rs.map((m, i) => ({ title: m.title, titleEn: m.original_language === 'ko' ? '' : m.original_title, year: yearOf(m.release_date), director: dirs[i], ref: { tmdb: m.id } }));
      }
      const ents = (await wdCandidates(q, 'film')).slice(0, 6);
      const dl = await wdLabels(ents.flatMap(e => qids(e, 'P57').slice(0, 1)));
      return ents.map(e => ({ title: label(e, ['ko', 'en']), titleEn: label(e, ['en', 'mul'], true), year: yearOf(wdDate(e)), director: dl[qids(e, 'P57')[0]] || '', ref: { wd: e.id } }));
    },
    // {titleKo, titleEn, director, releaseDate, runtime, genres[], metascore, imdb, imdbId, covers[], ids{}}
    async details(c) {
      c = c || {}; const ref = c.ref || {};
      const title = String(c.title || '').trim();
      const out = { titleKo: '', titleEn: '', director: '', releaseDate: '', runtime: null, genres: [], metascore: null, imdb: null, imdbId: '', covers: [], ids: {}, sources: [] };
      // 1) TMDB
      if (keys().tmdb) {
        try {
          let id = ref.tmdb;
          if (!id && title) {
            const r = await tmdb('/search/movie', { query: title, language: 'ko-KR', include_adult: 'false', ...(c.year ? { year: c.year } : {}) });
            const rs = r.results || [];
            const m = rs.find(x => nk(x.title) === nk(title) || nk(x.original_title) === nk(title)) || rs[0];
            id = m && m.id;
          }
          if (id) {
            const d = await tmdb(`/movie/${id}`, { language: 'ko-KR', append_to_response: 'credits,release_dates,external_ids,translations' });
            out.sources.push('tmdb'); out.ids.tmdb = d.id;
            out.titleKo = d.title || '';
            out.titleEn = d.original_language === 'ko'
              ? (((d.translations && d.translations.translations) || []).find(t => t.iso_639_1 === 'en' && t.data && t.data.title) || { data: {} }).data.title || ''
              : d.original_title || '';
            const dir = ((d.credits && d.credits.crew) || []).find(p => p.job === 'Director');
            if (dir) out.director = await tmdbKoName(dir);
            const kr = ((d.release_dates && d.release_dates.results) || []).find(x => x.iso_3166_1 === 'KR');
            const krd = kr && kr.release_dates.slice().sort((a, b) => ((a.type === 3 ? 0 : a.type === 2 ? 1 : 2) - (b.type === 3 ? 0 : b.type === 2 ? 1 : 2)) || a.release_date.localeCompare(b.release_date))[0];
            out.releaseDate = ymd(krd ? krd.release_date : d.release_date);
            out.runtime = d.runtime || null;
            out.genres = (d.genres || []).map(g => g.name).slice(0, 3);
            out.imdbId = (d.external_ids && d.external_ids.imdb_id) || d.imdb_id || '';
            if (d.poster_path) out.covers.push('https://image.tmdb.org/t/p/w780' + d.poster_path);
          }
        } catch (er) { if (er.code === 'bad_key') throw er; console.warn('[AutoFill] TMDB', er); }
      }
      // 2) 위키데이터 (TMDB 키 없거나 빈 칸이 남았을 때)
      if (!out.sources.length || !out.imdbId || out.metascore == null) {
        try {
          let e = null;
          if (ref.wd) e = (await wdGet([ref.wd]))[ref.wd];
          else if (out.imdbId) {
            const r = await wd({ action: 'query', list: 'search', srsearch: `haswbstatement:P345=${out.imdbId}`, srlimit: '1' });
            const id = r.query && r.query.search && r.query.search[0] && r.query.search[0].title;
            if (id) e = (await wdGet([id]))[id];
          } else if (title) {
            const cs = await wdCandidates(title, 'film');
            e = cs.find(x => c.year && yearOf(wdDate(x, true)) === String(c.year)) || cs.find(x => nk(label(x, ['ko'], true)) === nk(title) || nk(label(x, ['en', 'mul'], true)) === nk(title)) || cs[0] || null;
          }
          if (e) {
            out.sources.push('wikidata'); out.ids.wikidata = e.id;
            const lb = await wdLabels([...qids(e, 'P57').slice(0, 2), ...qids(e, 'P136').slice(0, 4)]).catch(() => ({}));
            const dur = claims(e, 'P2047').map(dv).find(Boolean);
            let rt = null; if (dur) { const a = Math.abs(+dur.amount); rt = /Q25235$/.test(dur.unit || '') ? Math.round(a * 60) : Math.round(a); }
            const ko = label(e, ['ko'], true);
            fillMissing(out, {
              titleKo: hasKo(ko) ? ko : '', titleEn: label(e, ['en', 'mul'], true),
              director: qids(e, 'P57').slice(0, 2).map(q => lb[q]).filter(Boolean).join(', '),
              releaseDate: wdDate(e, true), runtime: rt,
              genres: [...new Set(qids(e, 'P136').map(q => cleanGenre(lb[q])).filter(Boolean))].slice(0, 3),
              imdbId: String(claims(e, 'P345').map(dv)[0] || '')
            });
            const mc = wdMetacritic(e); if (out.metascore == null) out.metascore = mc.meta;
          }
        } catch (er) { console.warn('[AutoFill] 위키데이터', er); }
      }
      // 3) OMDb (키 있으면): IMDb 평점·메타스코어
      try { const o = await omdb(out.imdbId); if (o) { out.sources.push('omdb'); if (o.imdb != null) out.imdb = o.imdb; if (o.metascore != null) out.metascore = o.metascore; } }
      catch (er) { if (er.code === 'bad_key') throw er; console.warn('[AutoFill] OMDb', er); }
      // 4) Claude (키 있으면): 빈 칸만
      if ((out.metascore == null || out.imdb == null || !out.director || !out.releaseDate) && keys().claude) {
        const d = await claudeSafe(`영화 기록 앱에 채울 정보를 웹에서 찾아 주세요.
영화: "${out.titleKo || title}"${out.titleEn ? ` (${out.titleEn})` : ''}${c.year || yearOf(out.releaseDate) ? `, ${c.year || yearOf(out.releaseDate)}년` : ''}${out.director ? `, 감독 ${out.director}` : ''}
정확히 이 영화의 정보만 찾아, 아래 JSON 하나로만 답하세요. 설명 문장 없이 JSON만.
{"director":"감독 이름 (한국 감독은 한글, 외국 감독은 한국에서 흔히 쓰는 한글 표기)","releaseDate":"한국 개봉일 YYYY-MM-DD (한국 미개봉이면 첫 개봉일, 모르면 null)","metascore":메타크리틱 메타스코어 0~100 정수 또는 null,"imdb":IMDb 평점 0~10 숫자 또는 null,"imdbId":"tt로 시작하는 IMDb ID 또는 null"}
메타스코어와 IMDb 평점은 metacritic.com·imdb.com에서 꼭 찾아 채우고, 확실하지 않은 값은 null로 두세요.`, { webSearch: true });
        if (d && typeof d === 'object') {
          out.sources.push('claude');
          if (out.metascore == null && numIn(d.metascore) >= 0) out.metascore = Math.round(numIn(d.metascore));
          if (out.imdb == null && numIn(d.imdb) >= 0) out.imdb = numIn(d.imdb);
          fillMissing(out, { director: d.director, releaseDate: /^\d{4}/.test(String(d.releaseDate || '')) ? d.releaseDate : '', imdbId: /^tt\d+$/.test(String(d.imdbId || '')) ? d.imdbId : '' });
        }
      }
      if (!out.sources.length) throw err('not_found', '정보를 찾지 못했어요');
      out.cover = out.covers[0] || '';
      return out;
    },
    coverFile
  };

  /* ---------------- 시리즈(드라마·애니, 2026-12-28 사용자): TMDB 키가 있으면 TMDB, 없으면 위키데이터 ---------------- */
  const wdNum = (e, p) => { const v = claims(e, p).map(dv).find(Boolean); return v ? Math.abs(+v.amount) || null : null; };
  const wdFirst = e => claims(e, 'P580').map(c => wdTime(dv(c))).filter(Boolean).sort()[0] || wdDate(e);
  const series = {
    // [{title, titleEn, year, director, ref}]
    async suggest(q) {
      q = String(q || '').trim(); if (!q) return [];
      if (keys().tmdb) {
        const r = await tmdb('/search/tv', { query: q, language: 'ko-KR', include_adult: 'false' });
        const rs = (r.results || []).slice().sort((a, b) => (nk(b.name).startsWith(nk(q)) - nk(a.name).startsWith(nk(q))) || (b.popularity || 0) - (a.popularity || 0)).slice(0, 6);
        return rs.map(m => ({ title: m.name, titleEn: m.original_language === 'ko' ? '' : m.original_name, year: yearOf(m.first_air_date), director: '', ref: { tmdb: m.id } }));
      }
      return (await wdCandidates(q, 'tv')).slice(0, 6).map(e => ({ title: label(e, ['ko', 'en']), titleEn: label(e, ['en', 'mul'], true), year: yearOf(wdFirst(e)), director: '', ref: { wd: e.id } }));
    },
    // {titleKo, titleEn, director(감독·제작), releaseDate(첫 방영), runtime(한 회 분), episodes, seasons[{n,count,date,poster}], genres[], metascore, imdb, imdbId, covers[], ids{}}
    async details(c) {
      c = c || {}; const ref = c.ref || {}, title = String(c.title || '').trim();
      const out = { titleKo: '', titleEn: '', director: '', releaseDate: '', runtime: null, episodes: null, seasons: [], genres: [], metascore: null, imdb: null, imdbId: '', covers: [], ids: {}, sources: [] };
      if (keys().tmdb) {
        try {
          let id = ref.tmdb;
          if (!id && title) {
            const rs = (await tmdb('/search/tv', { query: title, language: 'ko-KR', include_adult: 'false', ...(c.year ? { first_air_date_year: c.year } : {}) })).results || [];
            const m = rs.find(x => nk(x.name) === nk(title) || nk(x.original_name) === nk(title)) || rs[0]; id = m && m.id;
          }
          if (id) {
            const d = await tmdb(`/tv/${id}`, { language: 'ko-KR', append_to_response: 'external_ids,translations,credits' });
            const img = p => p ? 'https://image.tmdb.org/t/p/w780' + p : '';
            out.sources.push('tmdb'); out.ids.tmdb = d.id; out.titleKo = d.name || '';
            out.titleEn = d.original_language === 'ko' ? (((d.translations && d.translations.translations) || []).find(t => t.iso_639_1 === 'en' && t.data && t.data.name) || { data: {} }).data.name || '' : d.original_name || '';
            const by = (d.created_by || []).slice(0, 2), dir = ((d.credits && d.credits.crew) || []).filter(p => p.job === 'Director' || p.job === 'Series Director').slice(0, 1);
            out.director = (await Promise.all((by.length ? by : dir).map(tmdbKoName))).filter(Boolean).join(', ');
            out.releaseDate = ymd(d.first_air_date); out.episodes = d.number_of_episodes || null;
            out.runtime = (d.episode_run_time || [])[0] || (d.last_episode_to_air && d.last_episode_to_air.runtime) || null;
            out.seasons = (d.seasons || []).filter(x => x.season_number > 0 && x.episode_count).map(x => ({ n: x.season_number, count: x.episode_count, date: ymd(x.air_date), poster: img(x.poster_path) }));
            out.genres = (d.genres || []).map(g => g.name).slice(0, 3); out.imdbId = (d.external_ids && d.external_ids.imdb_id) || '';
            if (d.poster_path) out.covers.push(img(d.poster_path));
          }
        } catch (er) { if (er.code === 'bad_key') throw er; console.warn('[AutoFill] TMDB', er); }
      }
      if (!out.sources.length) {
        try {
          let e = null;
          if (ref.wd) e = (await wdGet([ref.wd]))[ref.wd];
          else if (title) { const cs = await wdCandidates(title, 'tv'); e = cs.find(x => c.year && yearOf(wdFirst(x)) === String(c.year)) || cs.find(x => nk(label(x, ['ko'], true)) === nk(title) || nk(label(x, ['en', 'mul'], true)) === nk(title)) || cs[0] || null; }
          if (e) {
            out.sources.push('wikidata'); out.ids.wikidata = e.id;
            const who = (qids(e, 'P170').length ? qids(e, 'P170') : qids(e, 'P57')).slice(0, 2), gs = qids(e, 'P136').slice(0, 4);
            const lb = await wdLabels([...who, ...gs]).catch(() => ({})), ko = label(e, ['ko'], true), dur = claims(e, 'P2047').map(dv).find(Boolean);
            const n = wdNum(e, 'P2437');
            fillMissing(out, {
              titleKo: hasKo(ko) ? ko : '', titleEn: label(e, ['en', 'mul'], true), director: who.map(q => lb[q]).filter(Boolean).join(', '), releaseDate: wdFirst(e),
              runtime: dur ? Math.round(Math.abs(+dur.amount) * (/Q25235$/.test(dur.unit || '') ? 60 : 1)) : null, episodes: wdNum(e, 'P1113'),
              genres: [...new Set(gs.map(q => String(lb[q] || '').replace(/\s*(텔레비전 (시리즈|드라마)|TV 드라마)$/, '').replace(/ (television series|anime and manga)$/i, '').trim()).filter(Boolean))].slice(0, 3), imdbId: String(claims(e, 'P345').map(dv)[0] || '')
            });
            if (n > 1 && n < 60) out.seasons = Array.from({ length: n }, (_, i) => ({ n: i + 1, count: null, date: '', poster: '' }));   // 시즌마다의 회차는 위키데이터에 없음
            out.metascore = wdMetacritic(e).meta;
          }
        } catch (er) { console.warn('[AutoFill] 위키데이터', er); }
      }
      try { const o = await omdb(out.imdbId); if (o) { out.sources.push('omdb'); if (o.imdb != null) out.imdb = o.imdb; if (o.metascore != null) out.metascore = o.metascore; } }
      catch (er) { if (er.code === 'bad_key') throw er; console.warn('[AutoFill] OMDb', er); }
      if (!out.sources.length) throw err('not_found', '정보를 찾지 못했어요');
      out.cover = out.covers[0] || '';
      return out;
    },
    coverFile
  };

  /* ======================================================================
   * 음악: Spotify 키가 있으면 Spotify(원어 제목·수록곡·커버·재생 링크),
   *       없으면 iTunes 검색 + MusicBrainz(한글·일본어 원제 보정). song.link 무료 API는 2026년에 닫힘.
   * ====================================================================== */
  const IT = 'https://itunes.apple.com';
  const art = (u, px = 1200) => String(u || '').replace(/\/\d+x\d+(bb|cc)?(-\d+)?\.(jpg|png|webp)$/i, `/${px}x${px}bb.jpg`);
  const stripKind = n => { const m = /^(.*?)\s+-\s+(Single|EP)$/i.exec(String(n || '')); return m ? { name: m[1], type: m[2].toLowerCase() === 'ep' ? 'ep' : 'single' } : { name: String(n || ''), type: '' }; };
  const hasJa = s => /[\u3040-\u30ff]/.test(String(s || '')) || (/[\u4e00-\u9fff]/.test(String(s || '')) && !hasKo(s));
  // 한국 iTunes 스토어엔 음악이 없어서 미국 스토어(일본어로 치면 일본 스토어)를 씀
  // 검색 낱말 나누기(점수용): 소문자, 기호로 나눔, the·feat 같은 말은 뺌
  const toks = s => String(s || '').toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}$]+/u).filter(t => t && !/^(the|feat|ft|featuring|with|and|x)$/.test(t));
  const noFeat = s => String(s || '').replace(/\s*[([](feat|ft|with)\.?\s[^)\]]*[)\]]/ig, '');
  const JUNK = /karaoke|originally performed|instrumental|tribute|made famous|in the style of|\bcover\b|8-?bit|lullaby|music box|piano (ver|version|cover)|healing|relaxing|sleeping piano|α波|orgel|노래방|オルゴール|カラオケ/i;
  const itCountry = q => hasJa(q) && !hasKo(q) ? 'JP' : 'US';
  async function itSearch(term, entity, limit = 10, country) {
    const c = country || itCountry(term), u = new URL(IT + '/search');
    u.searchParams.set('term', term); u.searchParams.set('country', c); u.searchParams.set('media', 'music'); u.searchParams.set('entity', entity); u.searchParams.set('limit', String(limit));
    if (c === 'JP') u.searchParams.set('lang', 'ja_jp');
    const r = await cached('its:' + c + ':' + entity + ':' + term, () => itunes(u));
    return (r.results || []).map(x => ({ ...x, _c: c }));
  }
  async function itLookup(id, country, entity) {
    const u = new URL(IT + '/lookup'); u.searchParams.set('id', id); u.searchParams.set('country', country || 'US'); if (entity) { u.searchParams.set('entity', entity); u.searchParams.set('limit', '200'); }
    const r = await cached('itl:' + id + ':' + country + ':' + (entity || ''), () => itunes(u));
    return r.results || [];
  }
  const typeOf = (n, count) => n || (count && count <= 3 ? 'single' : count && count <= 7 ? 'ep' : 'album');
  const albumCand = (a, q) => { const s = stripKind(a.collectionName); return { name: s.name, artist: a.artistName || '', kind: 'album', type: typeOf(s.type, a.trackCount), year: yearOf(a.releaseDate), cover: art(a.artworkUrl100), ref: { itunes: a.collectionId, c: a._c, url: a.collectionViewUrl, q } }; };
  const songCand = (t, q) => ({ name: t.trackName || '', artist: t.artistName || '', kind: 'track', type: 'track', year: yearOf(t.releaseDate), ms: t.trackTimeMillis || null, cover: art(t.artworkUrl100), album: stripKind(t.collectionName).name, genre: t.primaryGenreName || '', ref: { itunes: t.trackId, c: t._c, url: t.trackViewUrl, q } });

  /* --- Spotify Web API (선택: Client ID·Secret, 앱 주인 Premium 필요) --- */
  let spTok = null;
  async function spToken() {
    const k = keys(); if (!k.spotifyId || !k.spotifySecret) return null;
    if (spTok && spTok.id === k.spotifyId && spTok.exp > Date.now() + 30000) return spTok.t;
    const r = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + btoa(k.spotifyId + ':' + k.spotifySecret) }, body: 'grant_type=client_credentials' });
    if (r.status === 400 || r.status === 401) throw err('bad_key', 'Spotify Client ID·Secret이 맞지 않아요');
    if (!r.ok) throw err('http_' + r.status, 'Spotify 토큰 ' + r.status);
    const d = await r.json(); spTok = { id: k.spotifyId, t: d.access_token, exp: Date.now() + (d.expires_in || 3600) * 1000 }; return spTok.t;
  }
  async function sp(path, lang) {
    const t = await spToken(); if (!t) return null;
    const h = { Authorization: 'Bearer ' + t }; if (lang) h['Accept-Language'] = lang;   // ko면 한국 가수·곡은 한글 이름으로 옴
    return cached('sp:' + (lang || '') + path, () => getJSON('https://api.spotify.com/v1' + path, { headers: h }));
  }
  // Spotify 한국어 이름(2026-12-22 사용자): 같은 요청을 한국어로 한 번 더 받아, 한국 음반이면 가수·제목을 한글로. 일본어 제목인 음반은 그대로.
  const spKo = (en, ko) => {
    if (!en || !ko || hasJa(en.name)) return null;
    const ka = (ko.artists || []).map(x => x.name).join(', ');
    if (!hasKo(ka) && !hasKo(ko.name)) return null;
    return { name: hasKo(ko.name) ? ko.name : '', artist: hasKo(ka) ? ka : '' };
  };
  const spBig = imgs => ((imgs || []).slice().sort((a, b) => (b.width || 0) - (a.width || 0))[0] || {}).url || '';
  const spAlbumCand = a => ({ name: a.name, artist: (a.artists || []).map(x => x.name).join(', '), kind: 'album', type: a.album_type === 'single' ? (a.total_tracks >= 4 ? 'ep' : 'single') : 'album', year: yearOf(a.release_date), cover: spBig(a.images), uri: a.uri, url: (a.external_urls || {}).spotify || '', ref: { spotify: a.id } });
  const spTrackCand = t => ({ name: t.name, artist: (t.artists || []).map(x => x.name).join(', '), kind: 'track', type: 'track', year: yearOf(t.album && t.album.release_date), ms: t.duration_ms || null, cover: spBig(t.album && t.album.images), album: t.album && t.album.name, uri: t.uri, url: (t.external_urls || {}).spotify || '', ref: { spotify: t.id } });

  /* --- MusicBrainz (키 없음): iTunes가 로마자로만 주는 한국·일본 음반의 원어 제목·수록곡 --- */
  const MB = 'https://musicbrainz.org/ws/2';
  let mbLast = 0;
  async function mb(path) {   // 초당 1번 제한을 지킴
    return cached('mb:' + path, async () => {
      for (let i = 0; ; i++) {   // 검색 서버가 바쁘면 503을 줘서 두 번까지 다시
        const w = mbLast + 1100 - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w)); mbLast = Date.now();
        try { return await getJSON(MB + path + (path.includes('?') ? '&' : '?') + 'fmt=json'); }
        catch (e) { if (i >= 2 || !/^http_50[23]$/.test(e.code || '')) throw e; await new Promise(r => setTimeout(r, 1500)); }
      }
    }, 60 * 60 * 1000);
  }
  const luq = s => '"' + String(s || '').replace(/["\\]/g, ' ').trim() + '"';
  async function mbOriginal(cand, typed) {
    const words = String(typed || '').replace(new RegExp(cand.artist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), '').trim() || typed;
    if (cand.kind === 'album') {
      const r = await mb(`/release?limit=8&query=${encodeURIComponent(`release:${luq(words)} AND artist:${luq(cand.artist)}`)}`);
      const rs = (r.releases || []).filter(x => (x.score || 0) >= 70);
      const best = rs.find(x => cand.year && yearOf(x.date) === cand.year) || rs[0]; if (!best) return null;
      const d = await mb(`/release/${best.id}?inc=recordings`);
      const tracks = (d.media || []).flatMap(m => (m.tracks || []).map(t => ({ title: t.title, ms: t.length || 0 })));
      return { name: d.title, tracks, ids: { musicbrainz: d.id } };
    }
    const r = await mb(`/recording?limit=8&query=${encodeURIComponent(`recording:${luq(words)} AND artist:${luq(cand.artist)}`)}`);
    const best = (r.recordings || []).find(x => (x.score || 0) >= 70); if (!best) return null;
    return { name: best.title, tracks: [], ids: { musicbrainz: best.id } };
  }
  // 한국 음반: 미국 스토어는 가수·곡 이름을 영어(로마자)로 줌 → 같은 번호로 한국 스토어를 조회하면 한글 이름이 옴(2026-12-22 사용자)
  // 한국 스토어는 검색은 안 되지만 번호 조회(lookup)는 됨. 가수 이름이 한글로 오는 것만 한국 음반으로 보고 바꿈.
  async function krNames(ids) {
    ids = [...new Set(ids.filter(Boolean).map(String))].slice(0, 150); if (!ids.length) return {};
    const u = new URL(IT + '/lookup'); u.searchParams.set('id', ids.join(',')); u.searchParams.set('country', 'KR');
    const r = await cached('itkr:' + ids.join(','), () => itunes(u));
    const m = {}; for (const x of (r.results || [])) { if (x.collectionId && !x.trackId) m[x.collectionId] = x; if (x.trackId) m[x.trackId] = x; }
    return m;
  }
  // 일본 가수도 한국 스토어에선 한글 이름(요네즈 켄시)으로 오므로, 장르가 일본 음악이면 한국 음반으로 안 봄
  // 가수 이름이 영어여도(george) 한국 스토어 제목이 한글(바라봐줘요)이면 한국 음반
  const isKoRec = k => !!k && (hasKo(k.artistName) || hasKo(k.trackName || k.collectionName)) && !/J-|일본|애니|Anime|엔카|Enka|Japan/i.test(k.primaryGenreName || '');
  async function koLocalize(cs) {
    const its = cs.filter(c => c.ref && c.ref.itunes && c.ref.c !== 'JP'); if (!its.length) return;
    let m; try { m = await krNames(its.map(c => c.ref.itunes)); } catch (e) { return; }
    for (const c of its) {
      const k = m[c.ref.itunes]; if (!isKoRec(k)) continue;
      if (hasKo(k.artistName)) { c.artistOrig = c.artist; c.artist = k.artistName; } c.ref.kr = true;
      const nm = c.kind === 'album' ? stripKind(k.collectionName || '').name : k.trackName;
      if (hasKo(nm)) { c.nameOrig = c.name; c.name = nm; }
      if (c.kind === 'track' && hasKo(k.collectionName)) c.album = stripKind(k.collectionName).name;
    }
    // 일본 음반: 후보 목록에서도 일본 스토어의 원어 제목으로(saikai → 再会)
    const rest = its.filter(c => !c.ref.kr); if (!rest.length) return;
    try {
      const ids = [...new Set(rest.map(c => String(c.ref.itunes)))].slice(0, 150);
      const u = new URL(IT + '/lookup'); u.searchParams.set('id', ids.join(',')); u.searchParams.set('country', 'JP'); u.searchParams.set('lang', 'ja_jp');
      const r = await cached('itjp:' + ids.join(','), () => itunes(u));
      const jm = {}; for (const x of (r.results || [])) { if (x.collectionId && !x.trackId) jm[x.collectionId] = x; if (x.trackId) jm[x.trackId] = x; }
      for (const c of rest) {
        const j = jm[c.ref.itunes]; if (!j) continue;
        const nm = c.kind === 'album' ? stripKind(j.collectionName || '').name : j.trackName;
        if (hasJa(nm) && !hasJa(c.name)) { c.nameOrig = c.name; c.name = nm; }
        if (j.artistName && !hasJa(j.artistName) && j.artistName.toLowerCase() === String(c.artist).toLowerCase()) c.artist = j.artistName;   // VAUNDY → Vaundy
      }
    } catch (e) { /* 못 받으면 미국 스토어 이름 그대로 */ }
  }
  // 짧은 제목 여러 개를 한 번에 번역(줄바꿈으로 묶음). 결과는 localStorage에 기억.
  // sl='ja'면 일본어로 보고 번역(한자만 있는 제목 教育을 중국어로 읽지 않게). 기억 칸도 따로('ja:' 붙임).
  async function translateKo(list, sl = 'auto') {
    const mk = t => sl === 'auto' ? t : sl + ':' + t;
    const memo = (() => { try { return JSON.parse(localStorage.getItem('autofill.tr') || '{}'); } catch (e) { return {}; } })();
    const need = [...new Set(list.filter(t => !hasKo(memo[mk(t)])))];
    const ask = async (chunk, sl) => {
      const u = new URL('https://translate.googleapis.com/translate_a/single');
      for (const [k, v] of Object.entries({ client: 'gtx', sl, tl: 'ko', dt: 't', q: chunk.join('\n') })) u.searchParams.set(k, v);
      const r = await fetch(u); if (!r.ok) throw new Error('translate ' + r.status);
      const d = await r.json(); const lines = ((d && d[0]) || []).map(x => x && x[0] || '').join('').trim().split('\n');
      if (lines.length === chunk.length) chunk.forEach((t, j) => { if (hasKo(lines[j])) memo[mk(t)] = lines[j].trim(); });
    };
    for (let i = 0; i < need.length;) {
      const chunk = []; let len = 0; while (i < need.length && (len + need[i].length < 1200 || !chunk.length)) { chunk.push(need[i]); len += need[i].length + 1; i++; }
      await ask(chunk, sl);
      // 묶음에서 빠졌거나 한글로 안 온 것은 하나씩, 그래도 안 되면 언어를 바꿔서 한 번 더(최대 12개)
      for (const t of chunk.filter(t => !hasKo(memo[mk(t)])).slice(0, 12)) for (const l of [sl, sl === 'ja' ? 'auto' : 'ja']) { if (hasKo(memo[mk(t)])) break; try { await ask([t], l); } catch (e) { break; } }
    }
    try { const ks = Object.keys(memo); if (ks.length > 3000) for (const k of ks.slice(0, ks.length - 3000)) delete memo[k]; localStorage.setItem('autofill.tr', JSON.stringify(memo)); } catch (e) { }
    return list.map(t => memo[mk(t)] || '');
  }
  const needTr = t => !!String(t || '').trim() && !hasKo(t) && !isLatin(t);   // 한국어·영어가 아닌 제목만 번역

  // 이 번역이 우리가 붙인 기계 번역인지(직접 적은 번역은 건드리지 않으려고 확인)
  const isAutoTr = (src, ko) => { try { const m = JSON.parse(localStorage.getItem('autofill.tr') || '{}'); return !!ko && (m[src] === ko || m['ja:' + src] === ko); } catch (e) { return false; } };

  const music = {
    translate: translateKo, isAutoTr,
    // [{name, artist, kind:'album'|'track', type, year, ms, cover, uri?, url?, ref}]  (앱의 Spotify 후보 모양과 같은 이름)
    async suggest(q, want) {
      q = String(q || '').trim(); if (!q) return [];
      const key = nk(q);
      // want: 'album'(앨범 위주) | 'single'(싱글·곡 위주) | 'track'. 음악 앱이 지금 보고 있는 탭에 맞춰 줌(2026-12-22 사용자)
      const pref = c => want === 'album' ? (c.kind === 'album' ? (c.type === 'album' ? 6 : c.type === 'ep' ? 4 : 1) : 0)
        : want === 'single' ? (c.kind === 'track' ? 5 : c.type === 'single' ? 6 : c.type === 'ep' ? 2 : 0)
        : want && c.kind === want ? 3 : 0;
      const thisYear = new Date().getFullYear();
      const arts = c => [c.artist, c.artistOrig].filter(Boolean);
      const nms = c => [c.name, c.nameOrig].filter(Boolean);   // 원어로 바꾼 제목은 로마자 제목으로도 맞춰 봄
      // 점수(2026-12-22 사용자: 'closer the chainsmoker'를 쳐도 딱 맞는 곡이 밑에 감): 친 낱말을 제목·가수 낱말과 하나씩 맞춰 봄.
      // 앞부분만 쳐도(clos), 끝 글자가 빠져도(chainsmoker↔chainsmokers) 맞음. 제목과 가수가 둘 다 맞으면 크게 올리고,
      // 노래방·커버·연주 버전 같은 건 친 말에 없으면 내림. 애플이 다른 이름(일본어 원제 等)으로 찾아 준 앨범은 제목이 맞은 걸로 봄.
      const qt = toks(q);
      const hit = (t, ws) => ws.some(w => w === t || w.startsWith(t) || (t.length >= 4 && w.length >= 4 && t.startsWith(w)) || (!isLatin(t) && t.length >= 2 && w.includes(t)));
      const sc = c => {
        const nt = nms(c).flatMap(n => toks(noFeat(n))), ntAll = nms(c).flatMap(toks), at = arts(c).flatMap(toks);
        let nh = 0, ah = 0; for (const t of qt) { if (hit(t, ntAll)) nh++; else if (hit(t, at)) ah++; }
        let v = qt.length ? (10 * nh + 6 * ah) / qt.length - 4 * (qt.length - nh - ah) / qt.length : 0;
        if (nh && ah) v += 4;   // 제목도 가수도 맞음
        if (nh && nms(c).some(n => { const w = toks(noFeat(n)); return w.length && w.every(x => qt.some(t => t === x || (t.length >= 4 && x.startsWith(t)))); })) v += 4;   // 제목을 다 침(Closer ≠ Closer (En Español))
        if (!nh && !ah && c.ref && c.ref.alias && hasJa(q)) v += 7;   // 일본어로 쳤는데 로마자 이름으로 온 앨범
        const all = [...nms(c), ...arts(c), c.album || ''].join(' ');
        if (JUNK.test(all) && !JUNK.test(q)) v -= 7; else if (/remix|sped up|slowed|nightcore/i.test(all) && !/remix|sped|slowed|nightcore/i.test(q)) v -= 3;
        return v + (+c.year >= thisYear - 1 ? 1 : 0) + pref(c);
      };
      let A = [], S = [];
      if (keys().spotifyId) {
        try {
          const r = await sp(`/search?type=album,track&market=KR&limit=6&q=${encodeURIComponent(q)}`);
          A = ((r.albums && r.albums.items) || []).filter(Boolean).map(spAlbumCand); S = ((r.tracks && r.tracks.items) || []).filter(Boolean).map(spTrackCand);
          try {
            const rk = await sp(`/search?type=album,track&market=KR&limit=6&q=${encodeURIComponent(q)}`, 'ko');
            const km = {}; for (const x of [...((rk.albums && rk.albums.items) || []), ...((rk.tracks && rk.tracks.items) || [])]) if (x) km[x.id] = x;
            const raw = {}; for (const x of [...((r.albums && r.albums.items) || []), ...((r.tracks && r.tracks.items) || [])]) if (x) raw[x.id] = x;
            for (const c of [...A, ...S]) { const k = spKo(raw[c.ref.spotify], km[c.ref.spotify]); if (!k) continue;
              if (k.name) { c.nameOrig = c.name; c.name = k.name; } if (k.artist) { c.artistOrig = c.artist; c.artist = k.artist; }
              if (c.kind === 'track') { const kk = km[c.ref.spotify]; if (kk.album && hasKo(kk.album.name)) c.album = kk.album.name; } }
          } catch (e) { /* 한국어 이름을 못 받으면 그대로 */ }
          // 앨범 위주면 맨 위 가수의 정규 앨범 목록도 합침(검색 6개 안에 1집이 빠지는 경우, 2026-12-22)
          const aid = want !== 'single' && (((r.albums && r.albums.items) || []).filter(Boolean)[0] || {}).artists?.[0]?.id;
          if (aid) try {
            const d = await sp(`/artists/${aid}/albums?include_groups=album&market=KR&limit=50`);
            const have = new Set(A.map(a => nk(a.name)));
            A = A.concat(((d && d.items) || []).map(spAlbumCand).filter(m => !have.has(nk(m.name)) && (have.add(nk(m.name)), true)));
          } catch (e) { /* 목록을 못 받아도 검색 결과는 그대로 */ }
        } catch (e) { if (e.code === 'bad_key') throw e; console.warn('[AutoFill] Spotify', e); }
      }
      if (!A.length && !S.length) {
        // 다른 나라 스토어 앨범도 같이 찾음(2026-12-22 사용자: 東京事変 深夜枠이 안 나옴 — 일본 스토어에만 있음)
        const c1 = itCountry(q), c2 = c1 === 'JP' ? 'US' : 'JP';
        const [al1, so, al2] = await Promise.all([itSearch(q, 'album', 10).catch(() => []), itSearch(q, 'song', 10).catch(() => []), itSearch(q, 'album', 8, c2).catch(() => [])]);
        const al = al1.slice(); { const h = new Set(al.map(a => String(a.collectionId))); for (const a of al2) if (!h.has(String(a.collectionId))) { h.add(String(a.collectionId)); al.push(a); } }
        A = al.map(a => albumCand(a, q)); S = so.map(t => songCand(t, q));
        // 애플은 원제 같은 다른 이름으로도 찾아 줌(深夜枠 → 'Shinyawaku - The Midnight Broadcasting'). 그런 앨범은 점수에서 제목이 맞은 걸로
        for (const c of A) c.ref.alias = true;
        // 새 앨범은 iTunes 앨범 검색에 늦게 잡힘(예: Steve Lacy 'Oh yeah?' 2026-07). 곡 검색 결과의 앨범도 후보로 합침(2026-12-22)
        { const have = new Set(al.map(a => String(a.collectionId)));
          for (const t of so) if (t.collectionId && !have.has(String(t.collectionId)) && t.collectionType !== 'Compilation') {
            have.add(String(t.collectionId));
            A.push(albumCand({ collectionId: t.collectionId, collectionName: t.collectionName, artistName: t.collectionArtistName || t.artistName, artistId: t.artistId, releaseDate: t.releaseDate, trackCount: t.trackCount, artworkUrl100: t.artworkUrl100, collectionViewUrl: t.collectionViewUrl, _c: t._c }, q));
          } }
        // iTunes 검색엔 빠지는 앨범이 있음(예: A$AP Rocky 'LONG.LIVE.A$AP'). 앨범 위주일 땐 맨 위 가수의 앨범 목록도 합침(2026-12-22)
        if (want !== 'single') {
          const cnt = {}; for (const a of al.slice(0, 8)) if (a.artistId) cnt[a.artistId] = (cnt[a.artistId] || 0) + 1;
          const aid = Object.keys(cnt).sort((x, y) => cnt[y] - cnt[x])[0];
          if (aid) try {
            const c0 = (al.find(a => String(a.artistId) === aid) || {})._c || 'US';
            const more = (await itLookup(aid, c0, 'album')).filter(x => x.wrapperType === 'collection').map(x => albumCand({ ...x, _c: c0 }, q));
            const have = new Set(A.map(a => nk(a.name)));
            A = A.concat(more.filter(m => m.type !== 'single' && !have.has(nk(m.name)) && (have.add(nk(m.name)), true)));
          } catch (e) { /* 목록을 못 받아도 검색 결과는 그대로 */ }
        }
      }
      if (A.length || S.length) await koLocalize([...A, ...S]);
      const seen = new Set(), out = [];
      const pool = want === 'album' ? [...A, ...S.slice(0, 2)] : want === 'single' ? [...S.slice(0, 5), ...A.filter(a => a.type !== 'album'), ...A.filter(a => a.type === 'album').slice(0, 2)] : [...A.slice(0, 4), ...S.slice(0, 4), ...A.slice(4), ...S.slice(4)];
      for (const c of pool.map((c, i) => [c, i]).sort((a, b) => sc(b[0]) - sc(a[0]) || a[1] - b[1]).map(x => x[0])) {
        const k = c.kind + ':' + nk(c.artist) + ':' + nk(c.name); if (seen.has(k)) continue; seen.add(k); out.push(c); if (out.length >= 6) break;
      }
      return out;
    },
    // {name, artist, titleEn, releaseDate, type, genres[], tracks[], tracksKo[], duration, totalMinutes, ms, covers[], spotifyUri, spotifyUrl, ids{}}
    async details(c) {
      c = c || {};
      let cand = c.ref && (c.ref.itunes || c.ref.spotify) ? c : null;
      if (!cand) {
        const q = [c.artist, c.name || c.title].filter(Boolean).join(' ');
        if (!q) throw err('not_found');
        const rs = await music.suggest(q, c.kind === 'track' ? 'track' : c.kind === 'album' ? 'album' : '');
        const want = nk(c.name || c.title);
        cand = rs.find(x => (!c.kind || x.kind === c.kind) && nk(x.name) === want) || rs.find(x => nk(x.name) === want) || rs[0];
        if (!cand) throw err('not_found', '정보를 찾지 못했어요');
      }
      const out = { name: cand.name, artist: cand.artist, titleEn: '', releaseDate: '', type: cand.type, genres: [], tracks: [], tracksKo: [], duration: '', totalMinutes: null, ms: null, covers: cand.cover ? [cand.cover] : [], spotifyUri: cand.uri || '', spotifyUrl: cand.url || '', ids: {}, sources: [] };
      if (cand.ref.spotify) {
        out.sources.push('spotify'); out.ids.spotify = cand.ref.spotify;
        if (cand.kind === 'album') {
          const a = await sp(`/albums/${cand.ref.spotify}?market=KR`);
          out.name = a.name; out.artist = (a.artists || []).map(x => x.name).join(', '); out.releaseDate = ymd(a.release_date);
          const its = (a.tracks && a.tracks.items) || [];
          out.tracks = its.map(t => t.name); out.ms = its.reduce((s, t) => s + (t.duration_ms || 0), 0) || null;
          if (spBig(a.images)) out.covers = [spBig(a.images)];
          try { const ak = await sp(`/albums/${cand.ref.spotify}?market=KR`, 'ko'); const k = spKo(a, ak);
            if (k) { if (k.name) out.name = k.name; if (k.artist) out.artist = k.artist; const kt = (ak.tracks && ak.tracks.items) || [];
              if (kt.length === its.length) out.tracks = kt.map((t, i) => hasKo(t.name) ? t.name : out.tracks[i]); out.sources.push('spotify-ko'); } } catch (e) { }
        } else {
          const t = await sp(`/tracks/${cand.ref.spotify}?market=KR`);
          out.name = t.name; out.artist = (t.artists || []).map(x => x.name).join(', '); out.releaseDate = ymd(t.album && t.album.release_date); out.ms = t.duration_ms || null;
          try { const k = spKo(t, await sp(`/tracks/${cand.ref.spotify}?market=KR`, 'ko')); if (k) { if (k.name) out.name = k.name; if (k.artist) out.artist = k.artist; out.sources.push('spotify-ko'); } } catch (e) { }
          if (spBig(t.album && t.album.images)) out.covers = [spBig(t.album.images)];
        }
        // 장르는 Spotify가 안 줘서 iTunes에서 한 번 더
        try { const g = (await itSearch(`${out.artist} ${out.name}`, cand.kind === 'album' ? 'album' : 'song', 3))[0]; if (g && g.primaryGenreName) out.genres = [g.primaryGenreName]; } catch (e) { }
      } else {
        out.sources.push('itunes'); out.ids.itunes = cand.ref.itunes;
        if (cand.kind === 'album') {
          const rs = await itLookup(cand.ref.itunes, cand.ref.c, 'song');
          const a = rs.find(x => x.wrapperType === 'collection') || {};
          const ts = rs.filter(x => x.wrapperType === 'track' && x.kind === 'song').sort((x, y) => (x.discNumber - y.discNumber) || (x.trackNumber - y.trackNumber));
          out.releaseDate = ymd(a.releaseDate); out.genres = a.primaryGenreName ? [a.primaryGenreName] : [];
          out.tracks = ts.map(t => t.trackName); out.ms = ts.reduce((s, t) => s + (t.trackTimeMillis || 0), 0) || null;
          if (ts.length === 1 && out.type === 'album') out.type = 'single';
        } else {
          const t = (await itLookup(cand.ref.itunes, cand.ref.c))[0] || {};
          out.releaseDate = ymd(t.releaseDate); out.genres = t.primaryGenreName ? [t.primaryGenreName] : []; out.ms = t.trackTimeMillis || cand.ms || null;
        }
        // 한국 음반이면 한국 스토어의 한글 가수·제목·수록곡으로
        let korean = false;
        if (cand.ref.c !== 'JP') {
          try {
            const ids = [cand.ref.itunes];
            const usT = cand.kind === 'album' ? (await itLookup(cand.ref.itunes, cand.ref.c, 'song')).filter(x => x.wrapperType === 'track' && x.kind === 'song').sort((x, y) => (x.discNumber - y.discNumber) || (x.trackNumber - y.trackNumber)) : [];
            const m = await krNames(ids.concat(usT.map(t => t.trackId)));
            const k = m[cand.ref.itunes];
            if (isKoRec(k)) {
              korean = true; if (hasKo(k.artistName)) out.artist = k.artistName; out.sources.push('itunes-kr');
              const nm = cand.kind === 'album' ? stripKind(k.collectionName || '').name : k.trackName;
              if (hasKo(nm)) out.name = nm;
              if (cand.kind === 'album' && usT.length === out.tracks.length) out.tracks = usT.map((t, i) => (m[t.trackId] && m[t.trackId].trackName) || out.tracks[i]);
              if (cand.type === 'single' && out.tracks.length === 1 && hasKo(out.tracks[0]) && !hasKo(out.name)) out.name = out.tracks[0];   // 싱글 앨범 이름만 영어인 경우(look at me → 바라봐줘요)
            }
          } catch (e) { console.warn('[AutoFill] iTunes KR', e); }
        }
        // 일본 음반인데 미국 스토어가 로마자·영어 제목을 주면, 같은 번호로 일본 스토어에서 원어(일본어) 제목·수록곡을 받아 바꿈(2026-12-22 사용자)
        if (!korean && cand.ref.c !== 'JP') {
          try {
            const jp = await itLookup(cand.ref.itunes, 'JP', cand.kind === 'album' ? 'song' : '');
            const ja = jp.find(x => x.wrapperType === 'collection') || jp[0] || {};
            const jts = jp.filter(x => x.wrapperType === 'track' && x.kind === 'song').sort((x, y) => (x.discNumber - y.discNumber) || (x.trackNumber - y.trackNumber));
            const jName = cand.kind === 'album' ? stripKind(ja.collectionName || '').name : (ja.trackName || '');
            const jaCount = [jName, ...jts.map(t => t.trackName)].filter(hasJa).length;
            // 장르가 그냥 'Rock'인 일본 음반(Vaundy replica 등)도 있어서, 일본 스토어 제목의 일본어 비율로도 판단
            const japanese = /J-|Anime|Japan|Kayokyoku|Enka|Vocaloid|アニメ|歌謡/i.test((ja.primaryGenreName || '') + ' ' + out.genres.join(' ')) || hasJa(ja.artistName) || jaCount >= Math.max(1, Math.ceil((jts.length + 1) * 0.25));
            if (japanese && jaCount) {
              if (ja.artistName && !hasJa(ja.artistName) && ja.artistName.toLowerCase() === String(out.artist || '').toLowerCase()) out.artist = ja.artistName;   // VAUNDY → Vaundy (일본 스토어 표기)
              if (hasJa(jName)) out.name = jName;
              if (cand.kind === 'album' && jts.length === out.tracks.length) out.tracks = jts.map((t, i) => hasJa(t.trackName) ? t.trackName : out.tracks[i]);
              out.sources.push('itunes-jp');
            }
          } catch (e) { console.warn('[AutoFill] iTunes JP', e); }
        }
        // 한글·일본어로 쳤는데 iTunes가 로마자 제목을 주면 MusicBrainz에서 원어 제목·수록곡을 찾아 바꿈
        const typed = cand.ref.q || '';
        if ((hasKo(typed) || hasJa(typed)) && isLatin(out.name)) {
          try {
            const o = await mbOriginal(cand, typed);
            if (o && !isLatin(o.name)) {
              out.name = o.name; out.sources.push('musicbrainz'); Object.assign(out.ids, o.ids);
              if (o.tracks.length && (!out.tracks.length || o.tracks.length === out.tracks.length)) out.tracks = o.tracks.map(t => t.title);
            }
          } catch (e) { console.warn('[AutoFill] MusicBrainz', e); }
        }
      }
      if (out.ms) { out.duration = msToClock(out.ms); out.totalMinutes = Math.round(out.ms / 600) / 100; }
      // 장르(2026-12-22 사용자: 애플 장르는 너무 단순·이상할 때가 있음): 위키데이터(위키백과 쪽 공개 데이터)의 앨범·가수 장르를 앞에 붙임. 못 찾으면 애플 장르 그대로
      // 장르 순서(2026-12-22 사용자): 애플 앨범 장르 → 애플 가수 장르(메트로 부민 OST 앨범도 힙합/랩, 죠지는 R&B/소울) → 위키데이터(세부 장르용)
      try {
        const an = String(cand.artistOrig || cand.artist || out.artist || '').split(/,|&| x | feat\.?/i)[0].trim();
        if (an) {
          const as = (await itSearch(an, 'musicArtist', 5)).filter(x => x.primaryGenreName);
          const a = as.find(x => nk(x.artistName) === nk(an)) || null;
          if (a && !out.genres.includes(a.primaryGenreName)) out.genres = [...out.genres, a.primaryGenreName];
        }
      } catch (e) { console.warn('[AutoFill] 가수 장르', e); }
      // 위키데이터: 음악 장르로 아는 이름만. 가수 장르는 이름이 같은 다른 사람일 수 있어서, 애플 장르와 큰 갈래가 하나라도 겹칠 때만 씀
      try {
        const MG = window.MusicGenre, w = await wdMusicGenres(out.artist, out.name, cand.kind);
        const ok = xs => MG ? xs.filter(MG.known) : xs;
        let ag = ok(w.artist); const have = [...out.genres, ...w.album].map(g => MG ? MG.canon(g) : g);
        if (MG && !ag.some(g => have.includes(MG.canon(g)))) ag = [];
        const wg = [...ok(w.album), ...ag];
        if (wg.length) { out.genres = [...out.genres, ...wg]; out.sources.push('wikidata-genre'); }
      } catch (e) { console.warn('[AutoFill] 위키데이터 장르', e); }
      // 일본 음반이면 J-Pop을 맨 앞에(제목이 로마자로 남은 경우도: 일본 스토어로 바꿨거나 일본 가수로 판단된 것)
      if ((out.sources.includes('itunes-jp') || cand.ref.c === 'JP' || hasJa(out.name) || out.tracks.some(hasJa) || hasJa(out.artist)) && !out.genres.some(g => /^j-?pop$/i.test(g))) out.genres = ['J-Pop', ...out.genres];
      // Claude (키 있으면): 아티스트 표기 규칙·한국어 번역·한국어 장르
      if (keys().claude) {
        const d = await claudeSafe(`음악 기록 앱에 넣을 표기를 정리해 주세요. 아래 JSON 하나로만 답하세요. 설명 문장 없이 JSON만.
${cand.kind === 'track' ? '곡' : '앨범'}: "${out.name}"
아티스트(음원 사이트 표기): "${out.artist}"
장르(음원 사이트): ${JSON.stringify(out.genres)}
수록곡: ${JSON.stringify(out.tracks)}
{"title":"원어 제목 (음원 사이트가 한국어·일본어 제목을 영어나 로마자로 바꿔 적었으면 원래 표기로, 예: A Flower Bookmark → 꽃갈피, Bam Yang Gang → 밤양갱. 이미 원어면 그대로)","tracksOrig":["수록곡을 같은 순서로 원어 표기로 (위와 같은 규칙, 이미 원어면 그대로)"],"artist":"아티스트 이름 (한국 가수는 한글, 그 밖의 가수는 공식 영어(로마자) 표기. 단 원래 이름이 영어와 다른 글자가 섞인 이름이면 원래 이름 그대로. 예: 椎名林檎 → Sheena Ringo, 宇多田ヒカル → Utada Hikaru, Official髭男dism → Official髭男dism, Kendrick Lamar → Kendrick Lamar, IU → 아이유)","titleEn":"제목의 한국어 번역 (한국 정식 제목이 있으면 그것, 없으면 뜻을 자연스럽게 옮김. 제목이 이미 한국어나 영어면 null)","genres":["한국어 장르 최대 3개"],"tracksKo":["수록곡과 같은 순서로 각 곡 제목의 한국어 번역. 그 곡 제목이 한국어나 영어면 빈 문자열"]}`, { webSearch: false });
        if (d && typeof d === 'object') {
          out.sources.push('claude');
          if (typeof d.title === 'string' && d.title.trim() && isLatin(out.name) && !isLatin(d.title)) out.name = d.title.trim();
          if (Array.isArray(d.tracksOrig) && d.tracksOrig.length === out.tracks.length) out.tracks = out.tracks.map((t, i) => isLatin(t) && typeof d.tracksOrig[i] === 'string' && d.tracksOrig[i].trim() ? d.tracksOrig[i].trim() : t);
          if (typeof d.artist === 'string' && d.artist.trim()) out.artist = d.artist.trim();
          if (typeof d.titleEn === 'string' && hasKo(d.titleEn) && needTr(out.name)) out.titleEn = d.titleEn.trim();
          if (Array.isArray(d.genres) && d.genres.length) out.genres = d.genres.map(String).slice(0, 3);
          if (Array.isArray(d.tracksKo)) out.tracksKo = out.tracks.map((t, i) => needTr(t) ? String(d.tracksKo[i] || '') : '');
        }
      }
      // 키 없이도: 일본어 등 외국어 제목은 구글 번역(무료 공개 주소)으로 한국어 번역을 붙임(2026-12-22 사용자)
      if (!out.titleEn && needTr(out.name) || out.tracks.some(needTr) && !out.tracksKo.some(Boolean)) {
        try {
          const src = [out.name, ...out.tracks], idx = src.map((t, i) => needTr(t) ? i : -1).filter(i => i >= 0);
          const ko = await translateKo(idx.map(i => src[i]), [out.artist, ...src].some(t => /[\u3040-\u30ff]/.test(t || '')) ? 'ja' : 'auto');
          idx.forEach((i, j) => { const k = ko[j]; if (!k || !hasKo(k)) return; if (i === 0) { if (!out.titleEn) out.titleEn = k; } else { out.tracksKo[i - 1] = k; } });
          out.tracksKo = out.tracks.map((t, i) => out.tracksKo[i] || '');
          if (idx.length) out.sources.push('translate');
        } catch (e) { console.warn('[AutoFill] 번역', e); }
      }
      out.cover = out.covers[0] || '';
      return out;
    },
    // 자주 듣는 곡 재생용: '아티스트 곡' → Spotify 곡 URI (Spotify 키가 있을 때만)
    async trackSpotify(artist, track) {
      if (!keys().spotifyId) return null;
      const r = await sp(`/search?type=track&market=KR&limit=10&q=${encodeURIComponent(`${artist || ''} ${track}`.trim())}`);
      const rs = ((r && r.tracks && r.tracks.items) || []).filter(Boolean);
      const want = nk(track), wa = nk(artist), byA = t => !wa || (t.artists || []).some(a => { const n = nk(a.name); return n && (n.includes(wa) || wa.includes(n)); });
      const extra = /remix|live|instrumental|karaoke|sped up|slowed/i, okX = t => !(extra.test(t.name) && !extra.test(track));   // 남의 리믹스 등이 걸리지 않게
      const hit = rs.find(t => nk(t.name) === want && byA(t)) || rs.find(t => nk(t.name) === want && okX(t)) || rs.find(t => byA(t) && okX(t) && (nk(t.name).includes(want) || want.includes(nk(t.name))));
      return hit ? { uri: hit.uri, url: (hit.external_urls || {}).spotify || `https://open.spotify.com/track/${hit.id}`, kind: 'track' } : null;
    },
    // 미리듣기(2026-12-22): iTunes 30초 미리듣기 주소. 키 없이 됨.
    // 앨범이면 그 앨범의 수록곡 안에서만 찾아서 리믹스·다른 가수 곡이 잘못 걸리지 않게 함.
    // {artist, album, track, itunesId} → {url, name, artist, album, cover, store} 또는 null
    async preview({ artist = '', album = '', track = '', itunesId = '' } = {}) {
      if (!track) return null;
      const base = s => nk(String(s || '').replace(/\s*[\(\[（【].*?[\)\]）】]\s*/g, ' ').replace(/\s+-\s+(single|ep)$/i, ''));
      const wantT = nk(track), wantB = base(track), wantA = nk(artist), extra = /remix|live|instrumental|karaoke|acoustic|ver\.?|version|edit|mix/i;
      const sameT = n => nk(n) === wantT || (wantB && base(n) === wantB && !(extra.test(n) && !extra.test(track)));
      const sameA = n => { const a = nk(n); return !!wantA && !!a && (a.includes(wantA) || wantA.includes(a)); };
      const pick = (songs, needArtist) => {
        const ok = songs.filter(t => t.wrapperType === 'track' && t.kind === 'song' && t.previewUrl && sameT(t.trackName) && (!needArtist || sameA(t.artistName)));
        return ok.find(t => nk(t.trackName) === wantT) || ok[0] || null;
      };
      const out = t => t && { url: t.previewUrl, name: t.trackName || '', artist: t.artistName || '', album: stripKind(t.collectionName).name, cover: art(t.artworkUrl100, 300), store: t._c || '' };
      const stores = q => { const c = itCountry(q); return c === 'JP' ? ['JP', 'US'] : ['US', 'JP']; };
      const get = (path, params, c) => { const u = new URL(IT + path); for (const [k, v] of Object.entries({ ...params, country: c })) u.searchParams.set(k, String(v)); if (c === 'JP') u.searchParams.set('lang', 'ja_jp');   // 일본 스토어는 원어 제목으로
        const once = () => cached('itp:' + u.search, () => itunes(u));
        return once().catch(e => e && e.code === 'rate_limited' ? new Promise(r => setTimeout(r, 2000)).then(() => itunes(u)) : Promise.reject(e))   // 너무 자주 부르면 한 번 쉬었다 다시
          .then(r => (r.results || []).map(x => ({ ...x, _c: c })), () => []); };
      const wantAl = base(album), sameAl = n => { const b = base(n); return !!b && !!wantAl && (b === wantAl || b.includes(wantAl) || wantAl.includes(b)); };
      // 1) 앨범 수록곡에서
      if (album) {
        const tryAlbum = async (id, c) => pick(await get('/lookup', { id, entity: 'song', limit: 200 }, c), false);
        if (itunesId) { for (const c of stores(album + track)) { const h = await tryAlbum(itunesId, c); if (h) return out(h); } }
        for (const c of stores(album + track)) {
          const rs = await get('/search', { term: `${artist} ${album}`.trim(), media: 'music', entity: 'album', limit: 10 }, c);
          for (const a of rs.filter(a => sameAl(a.collectionName)).slice(0, 3)) { const h = await tryAlbum(a.collectionId, c); if (h) return out(h); }
        }
      }
      // 2) 곡 검색: 가수 이름이 맞거나(로마자·원어 차이 대비) 앨범 이름이 맞는 것만
      for (const c of stores(album + track)) {
        const rs = await get('/search', { term: `${artist} ${track}`.trim(), media: 'music', entity: 'song', limit: 50 }, c);
        const h = pick(rs.filter(t => sameA(t.artistName) || (album && sameAl(t.collectionName))), false); if (h) return out(h);
      }
      // 2-1) 한글로 적은 곡(바라봐줘요·조지): 미국 스토어는 영어 이름으로 주므로 한국 스토어 이름으로 바꿔서 맞춰 봄
      if (hasKo(track) || hasKo(artist) || hasKo(album)) {
        for (const term of [`${artist} ${track}`.trim(), track]) {
          const rs = (await get('/search', { term, media: 'music', entity: 'song', limit: 25 }, 'US')).filter(t => t.kind === 'song' && t.previewUrl);
          let m = {}; try { m = await krNames(rs.map(t => t.trackId).concat(rs.map(t => t.collectionId))); } catch (e) { }
          const ko = rs.map(t => ({ ...t, trackName: (m[t.trackId] || {}).trackName || t.trackName, artistName: (m[t.trackId] || {}).artistName || t.artistName, collectionName: (m[t.collectionId] || {}).collectionName || t.collectionName, _en: t }));
          const h = pick(ko.filter(t => sameA(t.artistName) || sameA(t._en.artistName) || (album && sameAl(t.collectionName))), false); if (h) return out(h);
          // 가수 표기가 조금 달라도(조지·죠지) '가수 제목'으로 찾은 결과의 같은 제목 곡이 한 가수 것뿐이면 인정
          if (term !== track) { const same = ko.filter(t => sameT(t.trackName)); if (same.length && new Set(same.map(t => t.artistId)).size === 1) return out(pick(same, false)); }
        }
      }
      // 3) 한국어 곡 제목: 미국 스토어엔 영어 제목으로 올라 있는 경우가 많아서, 곡 제목으로 검색해 같은 앨범에 든 곡이면 인정
      if (album && hasKo(track)) {
        const rs = await get('/search', { term: track, media: 'music', entity: 'song', limit: 25 }, 'US');
        const h = rs.find(t => t.kind === 'song' && t.previewUrl && sameAl(t.collectionName) && !/karaoke|노래방|MR\b|inst/i.test(t.trackName + ' ' + t.artistName));
        if (h) return out(h);
      }
      return null;
    },
    coverFile
  };

  /* ---------------- 설정 창 ---------------- */
  function openSettings() {
    const k = keys();
    let d = document.getElementById('afSettings');
    if (d) d.remove();
    d = document.createElement('dialog'); d.id = 'afSettings';
    d.style.cssText = 'max-width:520px;width:calc(100% - 32px);border:0;border-radius:14px;padding:22px 22px 18px;background:#111;color:#eee;font:14px/1.5 system-ui,-apple-system,"Pretendard",sans-serif';
    const row = (id, name, ph, help) => `<label style="display:block;margin:12px 0 0"><b style="display:block;font-size:13px">${name}</b><input id="af_${id}" type="password" autocomplete="off" spellcheck="false" placeholder="${ph}" value="${(k[id] || '').replace(/"/g, '&quot;')}" style="width:100%;box-sizing:border-box;margin-top:4px;padding:9px 10px;border-radius:8px;border:1px solid #333;background:#1b1b1b;color:#fff;font:13px ui-monospace,monospace"><span style="display:block;color:#999;font-size:12px;margin-top:3px">${help}</span></label>`;
    d.innerHTML = `<form method="dialog">
      <h2 style="margin:0 0 4px;font-size:18px">자동 채우기 설정</h2>
      <p style="margin:0;color:#aaa;font-size:12.5px">키는 이 브라우저에만 저장돼요. 비워 두면 키 없이 되는 기본(위키데이터·iTunes)만 써요.</p>
      ${row('tmdb', '영화·시리즈 · TMDB', 'API 키 또는 읽기 토큰(eyJ…)', '<a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener" style="color:#8bf">themoviedb.org</a> 무료 가입 → 설정 → API. 포스터·한국 개봉일·감독까지 채워져요.')}
      ${row('omdb', '영화 점수 · OMDb', 'API 키', '<a href="https://www.omdbapi.com/apikey.aspx" target="_blank" rel="noopener" style="color:#8bf">omdbapi.com</a> 무료 키(하루 1,000번). IMDb 평점·메타스코어.')}
      ${row('spotifyId', '음악 · Spotify Client ID', 'Client ID', '<a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener" style="color:#8bf">Spotify 개발자 대시보드</a>에서 앱 만들기(앱 주인은 Premium이어야 해요). 원어 제목·수록곡·자주 듣는 곡 재생 링크.')}
      ${row('spotifySecret', '음악 · Spotify Client Secret', 'Client Secret', '같은 앱 화면의 Client Secret.')}
      ${row('rawg', '게임 · RAWG', 'API 키', '<a href="https://rawg.io/apidocs" target="_blank" rel="noopener" style="color:#8bf">rawg.io</a> 무료 키(한 달 2만 번). 메타 점수·출시일 보강.')}
      ${row('claude', '빈 칸 마저 채우기 · Claude API (선택, 유료)', 'sk-ant-…', '<a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener" style="color:#8bf">Claude Console</a> 키. 게임 유저 점수, 곡 제목 번역처럼 위에서 못 찾은 것만 물어봐요.')}
      <label style="display:block;margin:12px 0 0"><b style="display:block;font-size:13px">Claude 모델</b>
        <select id="af_claudeModel" style="margin-top:4px;padding:8px;border-radius:8px;border:1px solid #333;background:#1b1b1b;color:#fff">
          ${['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'].map(m => `<option ${m === (k.claudeModel || DEFAULT_MODEL) ? 'selected' : ''}>${m}</option>`).join('')}
        </select></label>
      <p style="margin:14px 0 0;color:#777;font-size:11.5px">This product uses the TMDB API but is not endorsed or certified by TMDB. 게임 정보 일부: <a href="https://rawg.io" target="_blank" rel="noopener" style="color:#999">RAWG</a>. 음악: iTunes Search API, Spotify, <a href="https://musicbrainz.org" target="_blank" rel="noopener" style="color:#999">MusicBrainz</a>. 그 밖: Wikidata(CC0).</p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
        <button value="cancel" style="padding:8px 14px;border-radius:8px;border:1px solid #444;background:none;color:#ddd">닫기</button>
        <button id="af_save" value="save" style="padding:8px 16px;border-radius:8px;border:0;background:#fff;color:#000;font-weight:700">저장</button>
      </div></form>`;
    document.body.appendChild(d);
    d.querySelector('#af_save').onclick = () => { setKeys({ tmdb: d.querySelector('#af_tmdb').value, omdb: d.querySelector('#af_omdb').value, rawg: d.querySelector('#af_rawg').value, spotifyId: d.querySelector('#af_spotifyId').value, spotifySecret: d.querySelector('#af_spotifySecret').value, claude: d.querySelector('#af_claude').value, claudeModel: d.querySelector('#af_claudeModel').value }); };
    d.addEventListener('close', () => setTimeout(() => d.remove(), 0));
    d.showModal();
    return d;
  }

  window.AutoFill = { version: '2026-12-21', inClaude: IN_CLAUDE, active: !IN_CLAUDE, keys, setKeys, status, openSettings, game, movie, series, music, coverFile, _claudeJSON: claudeJSON };
})();
