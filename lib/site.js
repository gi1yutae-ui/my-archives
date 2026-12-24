/* My Archives 사이트 공통 스크립트
   - 누구나 볼 수 있고(보기 전용), 주인이 로그인했을 때만 편집·추가·삭제·티어 끌기 가능
     로그인·로그아웃은 백업·계정 화면(backup/)에서
   - 앱들이 Claude 아티팩트에서 쓰던 db(doc().set/delete, collection().onSnapshot)와
     같은 모양의 저장소를 Supabase 'records' 표 위에 만들어 window.Site.use('db')로 줌
   앱(game/movie/music)은 head에서 window.SITE_APP을 정한 뒤 이 파일을 불러옴. */
(function () {
  'use strict';
  const APP = window.SITE_APP || 'hub';
  const CFG = window.SITE_CONFIG || {};
  const TABLE = 'records';
  const root = document.documentElement;
  // 움직임 줄이기: 윈도에서 애니메이션을 꺼 둔 컴퓨터(피시방 등)에서도 모션이 나오게, ⚙에서 켠 사람만
  try { root.classList.toggle('calm', localStorage.getItem('site.calm') === '1'); } catch (e) {}
  const configured = !!(CFG.supabaseUrl && CFG.supabaseKey && window.supabase?.createClient);

  /* ---------- 뒤로가기 = 열린 창 닫기 (2026-12-22 사용자 요청) ----------
     자세히 보기·편집 창(dialog), 음악 CD 고른 화면, 영화 포스터 펼친 화면을 열면 기록(history)에 한 칸 넣어서
     브라우저 뒤로가기가 허브로 나가지 않고 그 창만 닫게 함. 앱은 window.SiteBack?.open(이름, 닫는함수) / .done(이름)을 부름. */
  (function () {
    const stack = []; let skip = 0;
    // 닫으며 되돌리는 중(skip)에 바로 다른 창을 열면 되돌리기가 끝난 뒤에 칸을 넣음(안 그러면 한 칸 더 뒤로 가 사이트 밖으로 나감)
    const push = () => { if (skip) return; stack.forEach((e, i) => { if (!e.on) { e.on = 1; try { history.pushState({ sb: i + 1 }, ''); } catch (x) {} } }); };
    const SB = window.SiteBack = {
      open(key, close) { if (stack.some(e => e.key === key)) return; stack.push({ key, close }); push(); },
      done(key) {   // 화면에서 직접 닫았을 때: 넣어 둔 칸을 조용히 되돌림
        const i = stack.findIndex(e => e.key === key); if (i < 0) return;
        const n = stack.splice(i).filter(e => e.on).length; if (n) { skip++; history.go(-n); }
      }
    };
    addEventListener('popstate', () => {
      if (skip > 0) { skip--; push(); return; }
      const e = stack.pop(); if (e) { try { e.close(); } catch (x) { console.error(x); } }
    });
    // 모든 dialog: 열리면 open, 닫히면 done
    const seen = new WeakSet(), key = d => 'dlg:' + (d.id || '');
    const closeDlg = d => () => {
      const f = d.querySelector('form#ef');
      if (f && d.open) { f.requestSubmit(); setTimeout(() => { if (d.open) SB.open(key(d), closeDlg(d)); }, 400); }   // 편집 중이면 바깥 클릭처럼 저장
      else d.close();
    };
    const watch = d => { if (seen.has(d)) return; seen.add(d); if (d.open) SB.open(key(d), closeDlg(d)); d.addEventListener('close', () => { if (!d.open) SB.done(key(d)); }); };
    const scan = () => document.querySelectorAll('dialog').forEach(watch);
    new MutationObserver(ms => { for (const m of ms) { if (m.type === 'attributes' && m.target.tagName === 'DIALOG') { watch(m.target); if (m.target.open) SB.open(key(m.target), closeDlg(m.target)); } else if (m.addedNodes.length) scan(); } })
      .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    document.addEventListener('DOMContentLoaded', scan);
  })();

  /* ---------- 폰에 앱처럼 설치(PWA, 2026-12-22) ----------
     sw.js(사이트 맨 위 폴더)를 등록해 다시 열 때 빠르게. 홈 화면에서 연 앱 화면엔 브라우저 뒤로 버튼이 없으니
     게임·영화·음악 화면 왼쪽 아래에 허브로 가는 작은 버튼을 둠(설치한 앱으로 열었을 때만). */
  const BASE = new URL('..', document.currentScript?.src || location.href);   // lib/의 한 칸 위 = 사이트 맨 위
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    addEventListener('load', () => navigator.serviceWorker.register(new URL('sw.js', BASE).href, { scope: BASE.href }).catch(() => {}));
  }
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone && ['game', 'movie', 'music'].includes(APP)) {
    const put = () => {
      const a = document.createElement('a');
      a.href = BASE.href; a.className = 'site-home'; a.setAttribute('aria-label', 'My Archives 처음으로'); a.textContent = '⌂';
      const st = document.createElement('style');
      st.textContent = '.site-home{position:fixed;z-index:9000;left:calc(12px + env(safe-area-inset-left));bottom:calc(12px + env(safe-area-inset-bottom));width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:rgba(11,11,12,.72);color:#fff;font:700 20px/1 system-ui,sans-serif;text-decoration:none;box-shadow:0 2px 10px rgba(0,0,0,.35);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}body:has(dialog[open]) .site-home{display:none}';
      document.head.appendChild(st); document.body.appendChild(a);
    };
    if (document.body) put(); else addEventListener('DOMContentLoaded', put);
  }

  if (!configured) {
    // 설정 전: 예전처럼 이 브라우저(localStorage)에만 저장. window.Site 없음 → 앱이 클라우드 연결을 건너뜀
    console.info('[site] Supabase 설정 전 — 이 브라우저에만 저장합니다 (lib/config.js)');
    return;
  }

  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  /* ---------- 보기 전용(방문자) / 편집(주인 로그인) ---------- */
  // 로그인 확인 전까지는 보기 전용으로 시작 → 편집 버튼은 CSS로 숨기고, 앱의 put/del/openEdit/티어 끌기는 SITE_RO면 멈춤
  window.SITE_RO = true;
  root.classList.add('ro');
  const css = document.createElement('style');
  css.textContent = `html.ro :is(#add,#add2,#addTop,#mEdit,#mDel,#eDel,#hinEdit,#pEdit,.empty .bar,.emp .bar){display:none!important}
html.ro .tc{cursor:pointer}`;
  root.appendChild(css);

  let user = null, readyResolve, settled = false;
  const ready = new Promise(r => (readyResolve = r));
  function settle(u) {
    user = u || null;
    window.SITE_RO = !user;
    root.classList.toggle('ro', !user);
    if (!settled) { settled = true; readyResolve(user); }
  }
  sb.auth.getSession().then(({ data }) => settle(data.session?.user), () => settle(null));
  sb.auth.onAuthStateChange((ev, session) => {
    if (!settled) return;
    const was = !!user, now = !!session?.user;
    if (now) user = session.user;
    if (was !== now) {
      // 로그인·로그아웃하면 화면을 새로 열어 편집 가능 여부를 다시 정함
      if (APP === 'backup') settle(session?.user); else location.reload();
    }
  });

  /* ---------- db 흉내 (Supabase records 표) ---------- */
  /* ---------- 사진 보관함 (2026-12-22) ----------
     기록의 thumb(커버·포스터)를 data:image 글자 그대로 표에 넣으면 기록이 무거워져 첫 화면이 느림.
     저장할 때 사진은 Supabase Storage 'covers' 보관함(공개 읽기)에 올리고 기록엔 주소만 남김.
     보관함이 아직 없거나 올리기에 실패하면 예전처럼 사진 글자를 그대로 저장(동작은 같음). */
  const BUCKET = 'covers';
  let coversOff = false;
  async function hashOf(bytes) {
    try { const h = await crypto.subtle.digest('SHA-256', bytes); return [...new Uint8Array(h)].slice(0, 10).map(b => b.toString(16).padStart(2, '0')).join(''); }
    catch (e) { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  }
  function dataUrlBytes(u) {
    const m = /^data:(image\/[a-z+.-]+);base64,(.*)$/i.exec(u); if (!m) return null;
    const bin = atob(m[2]), a = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    return { type: m[1].toLowerCase(), bytes: a };
  }
  // 기록 하나의 사진을 보관함으로. 바뀐 기록(복사본)을 돌려줌. 사진이 없거나 이미 주소면 그대로.
  async function coverize(app, id, v) {
    if (!user || coversOff || !v || typeof v.thumb !== 'string' || !v.thumb.startsWith('data:image')) return v;
    const f = dataUrlBytes(v.thumb); if (!f) return v;
    const ext = { 'image/png': 'png', 'image/webp': 'webp' }[f.type] || 'jpg';
    const dir = `${app}/${String(id).replace(/[^\w.-]/g, '_')}`;
    const path = `${dir}/${await hashOf(f.bytes)}.${ext}`;
    const st = sb.storage.from(BUCKET);
    const { error } = await st.upload(path, new Blob([f.bytes], { type: f.type }), { contentType: f.type, cacheControl: '31536000', upsert: false });
    if (error && !/exist|duplicate/i.test(error.message || '') && error.statusCode !== '409') {
      if (/bucket.*not.*found|not found/i.test(error.message || '')) coversOff = true;   // 보관함을 아직 안 만들었으면 이번엔 그만 시도
      console.warn('[site] 사진 올리기 실패, 사진 글자 그대로 저장', error);
      return v;
    }
    const url = st.getPublicUrl(path).data.publicUrl;
    // 같은 기록의 예전 사진은 정리(실패해도 괜찮음)
    st.list(dir).then(({ data }) => {
      const old = (data || []).map(o => `${dir}/${o.name}`).filter(p => p !== path);
      if (old.length) st.remove(old);
    }).catch(() => {});
    return { ...v, thumb: url };
  }
  function dropCovers(app, id) {
    const dir = `${app}/${String(id).replace(/[^\w.-]/g, '_')}`, st = sb.storage.from(BUCKET);
    st.list(dir).then(({ data }) => { if (data?.length) st.remove(data.map(o => `${dir}/${o.name}`)); }).catch(() => {});
  }

  const dbs = {};
  function makeDb(app) {
    let pending = 0, seq = 0, dirty = false, lastFetch = 0, busy = false;
    const listeners = [];
    const idOf = p => String(p).split('/').filter(Boolean).pop();

    async function write(run) {
      if (!user) return;   // 방문자는 저장 안 함
      pending++; seq++;
      try { const { error } = await run(); if (error) throw error; }
      finally { pending--; if (!pending && dirty) refresh(); }
    }
    async function fetchAll() {
      const rows = [], step = 500;
      for (let from = 0; ; from += step) {
        const { data, error } = await sb.from(TABLE).select('id,data').eq('app', app)
          .order('id').range(from, from + step - 1);
        if (error) throw error;
        rows.push(...data);
        if (data.length < step) return rows;
      }
    }
    async function refresh() {
      if (!listeners.length) return;
      if (pending || busy) { dirty = true; return; }
      busy = true; dirty = false; const s0 = seq;
      try {
        const rows = await fetchAll();
        lastFetch = Date.now();
        // 읽는 사이에 저장이 있었으면 이 결과는 버리고 저장이 끝난 뒤 다시 읽음(방금 고친 값이 되돌아가지 않게)
        if (pending || seq !== s0) { dirty = true; return; }
        const snap = { docs: rows.map(r => ({ id: r.id, data: () => r.data })), metadata: { fromCache: false } };
        for (const l of listeners) { try { l.cb(snap); } catch (e) { console.error(e); } }
      } catch (e) {
        console.warn('[site] 불러오기 실패', e);
        for (const l of listeners) l.err?.(e);
      } finally {
        busy = false;
        if (dirty && !pending) setTimeout(refresh, 50);
      }
    }
    // 다른 기기에서 고친 내용: 이 탭으로 돌아올 때 다시 읽음
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && Date.now() - lastFetch > 5000) refresh();
    });

    return {
      doc(path) {
        const id = idOf(path);
        return {
          set: v => write(async () => {
            const d = await coverize(app, id, v);
            return sb.from(TABLE).upsert({ user_id: user.id, app, id, data: d, updated_at: new Date().toISOString() });
          }),
          delete: () => write(async () => {
            const r = await sb.from(TABLE).delete().eq('app', app).eq('id', id);
            if (!r.error) dropCovers(app, id);
            return r;
          })
        };
      },
      collection() {
        return {
          onSnapshot(cb, err) {
            const l = { cb, err }; listeners.push(l); refresh();
            return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
          }
        };
      }
    };
  }

  window.Site = {
    app: APP,
    client: sb,
    ready,
    get user() { return user; },
    async use(name) {
      const u = await ready;
      if (name === 'user') return { id: async () => (u ? u.id : 'guest'), email: u?.email || '' };
      if (name === 'db') {
        if (!['game', 'movie', 'music'].includes(APP)) return null;
        return (dbs[APP] ||= makeDb(APP));
      }
      return null;
    },
    get readOnly() { return !user; },
    coverize: (app, id, v) => coverize(app, id, v),   // backup/ 화면의 '사진 옮기기'에서 씀
    async signIn(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (!error) settle(data.user);
      return error;
    },
    async signOut() {
      await sb.auth.signOut();
      settle(null);
    }
  };
})();
