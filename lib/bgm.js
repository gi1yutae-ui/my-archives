/* 게임 화면 배경음악 세 자리: Bgm = 라이브러리, BgmT = 티어리스트, BgmR = RECAP(연말 결산). 노래 파일은 공개 저장소에 없음. 주인이 ⚙ 화면에서 고른 파일을 이 브라우저(IndexedDB)에 두고,
   주인만 읽는 비공개 보관함(supabase/music.sql의 'bgm')에도 올려 둠. 다른 컴퓨터는 로그인만 하면 pull()이 저절로 받음.
   소리는 Web Audio로 냄: 반복 지점을 샘플 단위로 이어 끊김 없이 돌고, 크기는 늘 서서히 바뀜. */
(() => {
/* 소리 장치는 셋이 하나를 같이 쓰고, 손을 올리기 전에 미리 켜 둠(소리 없이). 켜는 데 걸리는 시간이 첫 소리를 늦추지 않게 */
let AC; const all = [];
const actx = () => AC || (AC = new AudioContext()), wake = () => { if (AC && AC.state === 'suspended' && !document.hidden) AC.resume().catch(() => {}); };
// 브라우저가 첫 클릭 전 소리를 막으면, 누르는 순간 이어서 켬
for (const e of ['pointerdown', 'keydown']) addEventListener(e, wake, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); else setTimeout(() => { if (AC && document.hidden && !all.some(b => b.level)) AC.suspend().catch(() => {}); }, 600); });
const make = slot => {                       // slot: 'song'(라이브러리) | 'tier' | 'recap'. 브라우저 저장 이름과 보관함 폴더로 씀
  const SFX = slot === 'song' ? '' : '.' + slot;
  const FRESH = 20;      // 이만큼(초) 꺼져 있었으면 다음엔 처음부터
  const OFF = 'gamelog.bgmOff' + SFX, isOn = () => localStorage.getItem(OFF) !== '1';      // 이 컴퓨터에서 켜기·끄기
  const KEY = 'gamelog.bgmVol' + SFX, DEF = .4, TOP = .375;      // 막대 0~1의 제곱 × TOP = 실제 소리. 기본(.4)이 6%라 아주 작고, 끝까지 올리면 37.5%(피시방처럼 시끄러운 곳용)
  // 아는 곡의 반복 지점(초): Reach Out To The Truth -Revival- Instrumental. 같은 후렴이 정확히 36마디(101.647초) 뒤에 다시 나옴
  const LOOPS = [{ dur: 202.84, a: 55.4, len: 101.64707, mix: .6 },
    // Beneath the Mask (instrumental): 74bpm 72마디(233.517초) 뒤에 첫머리가 똑같이 돌아옴. 끝의 잦아드는 부분만 빼고 거의 전곡을 돎
    { dur: 281.86, a: 3.9, len: 233.5173, mix: .6 },
    // When the Moon's Reaching Out Stars -Reload- (Extended): 90bpm 72마디(192초). 아래 LONG에서 앞 210초만 남긴 것
    { dur: 210, a: 16, len: 192.001315, mix: .6 }];
  /* 2시간짜리(173MB) 파일은 그대로 풀면 메모리 5GB라 못 씀 → 같은 구간이 되풀이될 뿐이라 앞 210초만 잘라 둠(192kbps 고정이라 바이트로 자르면 됨) */
  const LONG = [{ size: 172847692, cut: 5040045 }], MAX = 40e6;
  const trim = f => { const L = LONG.find(l => l.size === f.size); if (L) return new File([f.slice(0, L.cut)], f.name, { type: f.type || 'audio/mpeg' }); if (f.size > MAX) throw Object.assign(new Error('too big'), { big: 1 }); return f; };
  const db = () => new Promise((ok, no) => { const r = indexedDB.open('bgm', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const idb = async (mode, fn) => { const d = await db(); try { return await new Promise((ok, no) => { const t = d.transaction('f', mode), q = fn(t.objectStore('f')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); } };
  const getFile = () => idb('readonly', s => s.get(slot)).catch(() => null);
  const vol = () => { const v = parseFloat(localStorage.getItem(KEY)); return v >= 0 && v <= 1 ? v : DEF; }, amp = () => vol() ** 2 * TOP;

  let ac, gain, src, buf, pre, loop, head = [0, 0], busy, lv = 0, timer, off = 0, t0 = 0, o0 = 0, stopped = 0;
  /* 반복 이음매: 끝나는 곳 직전 mix초를 시작점 직전 소리로 서서히 바꿔 두면, 되돌아갈 때 파형이 그대로 이어짐 */
  function seam(b) {
    const L = LOOPS.find(l => Math.abs(l.dur - b.duration) < .6), r = b.sampleRate;
    if (!L) return { a: 0, b: b.duration };
    const A = Math.round(L.a * r), E = A + Math.round(L.len * r), N = Math.round(L.mix * r);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < N; i++) { const t = i / N, k = t * t * (3 - 2 * t); d[E - N + i] = d[E - N + i] * (1 - k) + d[A - N + i] * k; } }
    return { a: A / r, b: E / r };
  }
  /* 첫머리의 조용한 부분(0.3~0.6초)은 건너뛰고 첫 소리부터 */
  function lead(b, min) {
    const d = b.getChannelData(0), M = Math.min(d.length, 2 * b.sampleRate);
    for (let i = 0; i < M; i++) if (Math.abs(d[i]) > min) return Math.max(0, i / b.sampleRate - .01);
    return 0;
  }
  function load() {
    return busy || (busy = (async () => {
      const f = isOn() && await getFile(); if (!f) return false;
      const b = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await f.blob.arrayBuffer());
      const h = [lead(b, .01), lead(b, .06)]; loop = seam(b); if (!pre) head = h; buf = b; ready();
      if (src && pre) swap();                                       // 앞부분으로 틀고 있었으면 같은 자리에서 이어받음
      pre = null; return true;
    })().catch(() => false));
  }
  /* 전곡을 푸는 데는 몇 초 걸리므로, 앞부분(약 20~30초)만 먼저 풀어 바로 틀 수 있게 함 */
  async function early() {
    try {
      const f = isOn() && await getFile(); if (!f || buf) return !!buf;
      const b = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await f.blob.slice(0, 9e5).arrayBuffer());
      if (!buf && b.duration > 5) { head = [lead(b, .01), lead(b, .06)]; pre = b; ready(); }
    } catch (e) {}
    return !!(buf || pre);
  }
  function ready() { if (ac) return; ac = actx(); gain = ac.createGain(); gain.gain.value = 0; gain.connect(ac.destination); wake(); }
  function start(o, at = 0) {
    const b = buf || pre, s = ac.createBufferSource(), g = ac.createGain(); s.buffer = b; if (buf) { s.loop = true; s.loopStart = loop.a; s.loopEnd = loop.b; }
    s.connect(g); g.connect(gain); s.g = g; s.start(at, o); t0 = at || ac.currentTime; o0 = o; src = s;
  }
  const pos = t => { let p = o0 + Math.max(0, t - t0); if (loop && p > loop.b) p = loop.a + (p - loop.a) % (loop.b - loop.a); return p; };
  function swap() { const s = src, t = ac.currentTime + .06; start(pos(t), t); src.g.gain.setValueAtTime(0, t); src.g.gain.linearRampToValueAtTime(1, t + .012); s.g.gain.setValueAtTime(1, t); s.g.gain.linearRampToValueAtTime(0, t + .012); s.stop(t + .05); }
  function halt() { if (!src) return; stopped = pos(ac.currentTime); src.stop(); src = null; }   // 멈춘 자리에서 다음에 이어짐
  /* level(0~1)까지 sec초 동안, 귀에 고르게 들리게 제곱 곡선으로. quick이면 바로 들리게 1/3 크기에서 시작해 점점 커짐(첫머리 조용한 부분도 더 건너뜀) */
  function to(level, sec, quick) {
    if (level === lv) { if (level) wake(); return; }
    if (!ac) { if (!level) lv = 0; return; }
    if (level && !src) { start(stopped && performance.now() - off < FRESH * 1000 && (buf || stopped < pre.duration - 3) ? stopped : head[quick ? 1 : 0]); }
    if (!level) off = performance.now();
    lv = level; clearTimeout(timer);
    const g = gain.gain, end = level * amp(), now = ac.currentTime; let a = Math.sqrt(Math.max(0, g.value)), t = now; const b = Math.sqrt(end);
    g.cancelScheduledValues(now); g.setValueAtTime(a * a, now);
    if (quick && level && a * a < end * .35) { t += .03; a = Math.sqrt(end * .35); g.linearRampToValueAtTime(a * a, t); }
    for (let i = 1; i <= 24; i++) { const v = a + (b - a) * i / 24; g.linearRampToValueAtTime(v * v, t + sec * i / 24); }
    if (level) wake(); else timer = setTimeout(() => { if (!lv) halt(); }, sec * 1000 + 80);
  }

  /* 비공개 보관함: 늘 한 곡, 파일 이름은 경로에 적어 둠. FROM = 이 브라우저의 노래가 보관함의 어느 것과 같은지(새로 고른 노래면 없음) */
  const FROM = 'gamelog.bgmFrom' + SFX;
  const enc = n => btoa(String.fromCharCode(...new TextEncoder().encode(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec = n => { try { return new TextDecoder().decode(Uint8Array.from(atob(n.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))); } catch (e) { return '노래'; } };
  async function cloud(sb) {
    const { data, error } = await sb.storage.from('bgm').list(slot, { limit: 10, sortBy: { column: 'created_at', order: 'desc' } });
    if (error) throw error;
    return data?.[0] ? { path: slot + '/' + data[0].name, name: dec(data[0].name) } : null;
  }
  async function push(sb) {
    const f = await getFile(), st = sb.storage.from('bgm'), path = slot + '/' + enc(f.name);
    const { error } = await st.upload(path, f.blob, { contentType: f.blob.type || 'audio/mpeg', upsert: true });
    if (error) throw error;
    localStorage.setItem(FROM, path);
    const { data } = await st.list(slot), old = (data || []).map(o => slot + '/' + o.name).filter(p => p !== path);
    if (old.length) await st.remove(old);
    return { path, name: f.name };
  }
  // 이 브라우저에 노래가 없거나, 받아 둔 뒤 보관함의 노래가 바뀌었으면 받음. 새로 받았으면 true
  async function pull(sb, c) {
    if (!isOn()) return false;
    const has = await getFile(), from = localStorage.getItem(FROM);
    if (has && !from) return false;                              // 이 컴퓨터에서 직접 고른 노래는 그대로
    c = c || await cloud(sb); if (!c || has && from === c.path) return false;
    const { data, error } = await sb.storage.from('bgm').download(c.path); if (error) throw error;
    await api.setFile(new File([data], c.name, { type: data.type })); localStorage.setItem(FROM, c.path);
    return true;
  }

  const api = {
    cloud, push, pull, load, early, to, vol, amp, getFile, isOn, setOn(v) { v ? localStorage.removeItem(OFF) : localStorage.setItem(OFF, '1'); }, get level() { return lv; }, get ready() { return !!(buf || pre); }, get dbg() { return { ac, src, gain, buf, pre, loop, head }; },
    setVol(v) { localStorage.setItem(KEY, v); },
    async setFile(file) { file = trim(file); const b = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await file.arrayBuffer()); await idb('readwrite', s => s.put({ name: file.name, blob: file }, slot)); localStorage.removeItem(FROM); if (!buf) busy = null; navigator.storage?.persist?.().catch(() => {}); return { sec: b.duration, known: LOOPS.some(l => Math.abs(l.dur - b.duration) < .6) }; },
    clear: () => { localStorage.removeItem(FROM); return idb('readwrite', s => s.delete(slot)); },
  };
  all.push(api); return api;
};
window.Bgm = make('song'); window.BgmT = make('tier'); window.BgmR = make('recap');
})();
