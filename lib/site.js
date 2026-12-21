/* My Playlist 사이트 공통 스크립트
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
  const configured = !!(CFG.supabaseUrl && CFG.supabaseKey && window.supabase?.createClient);

  /* ---------- 뒤로가기 = 열린 창 닫기 (2026-12-22 사용자 요청) ----------
     자세히 보기·편집 창(dialog), 음악 CD 고른 화면, 영화 포스터 펼친 화면을 열면 기록(history)에 한 칸 넣어서
     브라우저 뒤로가기가 허브로 나가지 않고 그 창만 닫게 함. 앱은 window.SiteBack?.open(이름, 닫는함수) / .done(이름)을 부름. */
  (function () {
    const stack = []; let skip = 0;
    const SB = window.SiteBack = {
      open(key, close) { if (stack.some(e => e.key === key)) return; stack.push({ key, close }); try { history.pushState({ sb: stack.length }, ''); } catch (e) {} },
      done(key) {   // 화면에서 직접 닫았을 때: 넣어 둔 칸을 조용히 되돌림
        const i = stack.findIndex(e => e.key === key); if (i < 0) return;
        const n = stack.length - i; stack.splice(i); skip++; history.go(-n);
      }
    };
    addEventListener('popstate', () => {
      if (skip > 0) { skip--; return; }
      const e = stack.pop(); if (e) { try { e.close(); } catch (x) { console.error(x); } }
    });
    // 모든 dialog: 열리면 open, 닫히면 done
    const seen = new WeakSet(), key = d => 'dlg:' + (d.id || '');
    const closeDlg = d => () => {
      const f = d.querySelector('form#ef');
      if (f && d.open) { f.requestSubmit(); setTimeout(() => { if (d.open) SB.open(key(d), closeDlg(d)); }, 400); }   // 편집 중이면 바깥 클릭처럼 저장
      else d.close();
    };
    const watch = d => { if (seen.has(d)) return; seen.add(d); if (d.open) SB.open(key(d), closeDlg(d)); d.addEventListener('close', () => SB.done(key(d))); };
    const scan = () => document.querySelectorAll('dialog').forEach(watch);
    new MutationObserver(ms => { for (const m of ms) { if (m.type === 'attributes' && m.target.tagName === 'DIALOG') { watch(m.target); if (m.target.open) SB.open(key(m.target), closeDlg(m.target)); } else if (m.addedNodes.length) scan(); } })
      .observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    document.addEventListener('DOMContentLoaded', scan);
  })();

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
      if (name === 'user') return { id: async () => (u ? u.id : 'guest'), email: u?.email || '' };
      if (name === 'db') {
        if (!['game', 'movie', 'music'].includes(APP)) return null;
        return (dbs[APP] ||= makeDb(APP));
      }
      return null;
    },
    get readOnly() { return !user; },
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
