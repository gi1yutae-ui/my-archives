/* My Playlist 사이트 공통 스크립트
   - Supabase 로그인 잠금: 로그인 전엔 화면을 가리고 로그인 창만 보여 줌
   - 앱들이 Claude 아티팩트에서 쓰던 db(doc().set/delete, collection().onSnapshot)와
     같은 모양의 저장소를 Supabase 'records' 표 위에 만들어 window.Site.use('db')로 줌
   앱(game/movie/music)은 head에서 window.SITE_APP을 정한 뒤 이 파일을 불러옴. */
(function () {
  'use strict';
  const APP = window.SITE_APP || 'hub';
  const CFG = window.SITE_CONFIG || {};
  const CACHE_KEYS = ['gamelog.v1', 'movielog.v1', 'musiclog.v1'];
  const TABLE = 'records';
  const root = document.documentElement;
  const configured = !!(CFG.supabaseUrl && CFG.supabaseKey && window.supabase?.createClient);

  if (!configured) {
    // 설정 전: 예전처럼 이 브라우저(localStorage)에만 저장. window.Site 없음 → 앱이 클라우드 연결을 건너뜀
    console.info('[site] Supabase 설정 전 — 이 브라우저에만 저장합니다 (lib/config.js)');
    return;
  }

  const sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  /* ---------- 잠금 화면 ---------- */
  root.classList.add('site-lock');
  const css = document.createElement('style');
  css.textContent = `
html.site-lock body>*:not(#siteGate){visibility:hidden!important}
#siteGate{position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;background:#0b0b0c;color:#f4f4f5;
  font-family:Pretendard,'Apple SD Gothic Neo','Malgun Gothic',system-ui,sans-serif}
#siteGate form{width:min(340px,86vw);display:grid;gap:12px}
#siteGate h1{margin:0 0 10px;font:900 30px/1 system-ui,sans-serif;letter-spacing:.02em;font-style:italic}
#siteGate input{font:inherit;font-size:16px;padding:12px 14px;border:1px solid #333;border-radius:6px;background:#141416;color:inherit}
#siteGate input:focus{outline:2px solid #e10c04;outline-offset:1px}
#siteGate button{font:inherit;font-weight:800;font-size:16px;padding:12px;border:0;border-radius:6px;background:#f4f4f5;color:#0b0b0c;cursor:pointer}
#siteGate button:disabled{opacity:.5;cursor:wait}
#siteGate .err{min-height:1.3em;margin:0;color:#ff6b6b;font-size:14px}
#siteGate[hidden]{display:none}`;
  root.appendChild(css);

  let gate = null;
  function showGate() {
    if (gate) { gate.hidden = false; return; }
    const mk = () => {
      gate = document.createElement('div');
      gate.id = 'siteGate';
      gate.innerHTML = `<form autocomplete="on">
  <h1>My Playlist</h1>
  <input name="email" type="email" placeholder="이메일" autocomplete="username" required>
  <input name="password" type="password" placeholder="비밀번호" autocomplete="current-password" required>
  <button type="submit">로그인</button>
  <p class="err" aria-live="polite"></p>
</form>`;
      document.body.appendChild(gate);
      const f = gate.querySelector('form'), err = gate.querySelector('.err'), btn = gate.querySelector('button');
      try { f.email.value = localStorage.getItem('site.email') || ''; } catch (e) {}
      (f.email.value ? f.password : f.email).focus();
      f.addEventListener('submit', async ev => {
        ev.preventDefault(); err.textContent = ''; btn.disabled = true;
        const email = f.email.value.trim();
        const { error } = await sb.auth.signInWithPassword({ email, password: f.password.value });
        btn.disabled = false;
        if (error) {
          err.textContent = /invalid/i.test(error.message) ? '이메일이나 비밀번호가 맞지 않아요.' : '로그인하지 못했어요: ' + error.message;
          return;
        }
        try { localStorage.setItem('site.email', email); } catch (e) {}
        f.password.value = '';
      });
    };
    document.body ? mk() : document.addEventListener('DOMContentLoaded', mk, { once: true });
  }

  let user = null, readyResolve;
  const ready = new Promise(r => (readyResolve = r));
  function unlock(u) {
    const first = !user;
    user = u;
    root.classList.remove('site-lock');
    if (gate) gate.hidden = true;
    if (first) readyResolve(u);
  }

  sb.auth.onAuthStateChange((ev, session) => {
    if (session?.user) unlock(session.user);
    else if (ev === 'SIGNED_OUT') { user = null; root.classList.add('site-lock'); showGate(); }
  });
  sb.auth.getSession().then(({ data }) => {
    if (data.session?.user) unlock(data.session.user); else showGate();
  });

  /* ---------- db 흉내 (Supabase records 표) ---------- */
  const dbs = {};
  function makeDb(app) {
    let pending = 0, seq = 0, dirty = false, lastFetch = 0, busy = false;
    const listeners = [];
    const idOf = p => String(p).split('/').filter(Boolean).pop();

    async function write(run) {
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
          set: v => write(() => sb.from(TABLE).upsert({ user_id: user.id, app, id, data: v, updated_at: new Date().toISOString() })),
          delete: () => write(() => sb.from(TABLE).delete().eq('app', app).eq('id', id))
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
      if (name === 'user') return { id: async () => u.id, email: u.email };
      if (name === 'db') {
        if (!['game', 'movie', 'music'].includes(APP)) return null;
        return (dbs[APP] ||= makeDb(APP));
      }
      return null;
    },
    async signOut() {
      for (const k of CACHE_KEYS) { try { localStorage.removeItem(k); } catch (e) {} }
      await sb.auth.signOut();
    }
  };
})();
