/* 게임 라이브러리 배경음악. 노래 파일은 공개 저장소에 없음. 주인이 ⚙ 화면에서 고른 파일을 이 브라우저(IndexedDB)에 두고,
   원하면 주인만 읽는 비공개 보관함(supabase/music.sql의 'bgm')에도 올려 다른 컴퓨터에서 '켜기'로 받아 씀(backup/).
   소리는 Web Audio로 냄: 반복 지점을 샘플 단위로 이어 끊김 없이 돌고, 크기는 늘 서서히 바뀜. */
window.Bgm = (() => {
  const FRESH = 20;      // 이만큼(초) 꺼져 있었으면 다음엔 처음부터
  const OFF = 'gamelog.bgmOff', isOn = () => localStorage.getItem(OFF) !== '1';      // 이 컴퓨터에서 켜기·끄기
  const KEY = 'gamelog.bgmVol', DEF = .4, TOP = .15;      // 크기 0~1(기본 .4) × TOP = 실제 소리. 기본이 6%쯤이라 아주 작음
  // 아는 곡의 반복 지점(초): Reach Out To The Truth -Revival- Instrumental. 같은 후렴이 정확히 36마디(101.647초) 뒤에 다시 나옴
  const LOOPS = [{ dur: 202.84, a: 55.4, len: 101.64707, mix: .6 }];
  const db = () => new Promise((ok, no) => { const r = indexedDB.open('bgm', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const idb = async (mode, fn) => { const d = await db(); try { return await new Promise((ok, no) => { const t = d.transaction('f', mode), q = fn(t.objectStore('f')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); } };
  const getFile = () => idb('readonly', s => s.get('song')).catch(() => null);
  const vol = () => { const v = parseFloat(localStorage.getItem(KEY)); return v >= 0 && v <= 1 ? v : DEF; };

  let ac, gain, src, buf, loop, busy, lv = 0, timer, off = 0;
  /* 반복 이음매: 끝나는 곳 직전 mix초를 시작점 직전 소리로 서서히 바꿔 두면, 되돌아갈 때 파형이 그대로 이어짐 */
  function seam(b) {
    const L = LOOPS.find(l => Math.abs(l.dur - b.duration) < .6), r = b.sampleRate;
    if (!L) return { a: 0, b: b.duration };
    const A = Math.round(L.a * r), E = A + Math.round(L.len * r), N = Math.round(L.mix * r);
    for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); for (let i = 0; i < N; i++) { const t = i / N, k = t * t * (3 - 2 * t); d[E - N + i] = d[E - N + i] * (1 - k) + d[A - N + i] * k; } }
    return { a: A / r, b: E / r };
  }
  function load() {
    return busy || (busy = (async () => {
      const f = isOn() && await getFile(); if (!f) return false;
      const b = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await f.blob.arrayBuffer());
      loop = seam(b); buf = b; return true;
    })().catch(() => false));
  }
  function open() {
    if (ac || !buf) return !!ac;
    ac = new AudioContext(); gain = ac.createGain(); gain.gain.value = 0; gain.connect(ac.destination);
    play(); return true;
  }
  function play() {
    src?.stop(); src = ac.createBufferSource(); src.buffer = buf; src.loop = true; src.loopStart = loop.a; src.loopEnd = loop.b; src.connect(gain); src.start();
  }
  /* level(0~1)까지 sec초 동안. 귀에 고르게 들리게 제곱 곡선으로 */
  function to(level, sec) {
    if (level === lv && ac) { if (level && ac.state === 'suspended') ac.resume().catch(() => {}); return; }
    if (!level && !ac) { lv = 0; return; }
    if (!open()) return;
    if (level && !lv && off && performance.now() - off > FRESH * 1000) play();
    off = level ? 0 : performance.now(); lv = level; clearTimeout(timer);
    const g = gain.gain, now = ac.currentTime, a = Math.sqrt(Math.max(0, g.value)), b = Math.sqrt(level * vol() * TOP);
    g.cancelScheduledValues(now); g.setValueAtTime(a * a, now);
    for (let i = 1; i <= 24; i++) { const v = a + (b - a) * i / 24; g.linearRampToValueAtTime(v * v, now + sec * i / 24); }
    if (level) ac.resume().catch(() => {});
    else timer = setTimeout(() => { if (!lv) ac.suspend().catch(() => {}); }, sec * 1000 + 80);   // 멈춘 자리에서 다음에 이어짐
  }
  // 브라우저가 첫 클릭 전 소리를 막으면, 누르는 순간 이어서 켬
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { if (ac && lv && ac.state === 'suspended') ac.resume().catch(() => {}); }, true);

  return {
    load, to, vol, getFile, isOn, setOn(v) { v ? localStorage.removeItem(OFF) : localStorage.setItem(OFF, '1'); }, get level() { return lv; }, get ready() { return !!buf; }, get dbg() { return { ac, src, gain, buf, loop }; },
    setVol(v) { localStorage.setItem(KEY, v); },
    async setFile(file) { const b = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(await file.arrayBuffer()); await idb('readwrite', s => s.put({ name: file.name, blob: file }, 'song')); navigator.storage?.persist?.().catch(() => {}); return { sec: b.duration, known: LOOPS.some(l => Math.abs(l.dur - b.duration) < .6) }; },
    clear: () => idb('readwrite', s => s.delete('song')),
  };
})();
