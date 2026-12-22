# Claude 작업 메모 (my-archives)

- 정적 사이트(빌드 없음). GitHub Pages: main 브랜치 / (root). 주소 https://gi1yutae-ui.github.io/my-archives/
- 사용자는 한국어, 사이트 초보. 화면 문구·안내는 한국어로 짧게.
- 기록 저장: Supabase `records` 표(user_id, app, id, data jsonb). RLS: 누구나 주인(site_owner) 기록 읽기, 주인 로그인 때만 쓰기. 스키마 `supabase/schema.sql`.
- 보기 전용(사용자 결정 2026-12-21): 로그인 안 한 방문자는 `window.SITE_RO=true`, `html.ro` → 편집·추가·삭제 버튼 CSS로 숨김, 앱의 put/del/openEdit/setTier/티어 끌기 시작은 SITE_RO면 바로 return. 새 편집 기능을 만들면 같은 가드를 넣을 것. 로그인은 backup/ 화면에서만(허브 ⚙).
  앱들은 Claude 아티팩트 db API 모양(doc().set/delete, collection().onSnapshot)을 그대로 쓰고, `lib/site.js`가 그 모양을 Supabase로 흉내 냄.
  각 앱 connect()는 `window.claude`(아티팩트) 없으면 `window.Site`를 씀. 그래서 앱 파일은 아티팩트에 다시 올려도 동작함.
- 기록 스키마를 바꿀 땐 예전 기록 호환 유지(norm()에서 보정). data 칸은 앱의 레코드 JSON 그대로.
- 개인 기록(백업 JSON)은 이 공개 저장소에 절대 커밋하지 않음(.gitignore). 비밀 키도 커밋 금지. config.js의 URL·publishable/anon 키는 공개용이라 괜찮음.
- 원본 아티팩트 소스는 Claude 프로젝트 파일 /mnt/project-files/{hub,game-log,movie-log,music-log}/ 에 따로 있음. 사이트 수정은 이 저장소에서.
- 허브(index.html) 앱 링크는 상대 경로(music-log/ 등). 앱 head 순서: SITE_APP → lib/config.js → lib/supabase.js → lib/site.js → autofill.
- 사진(2026-12-22): 기록 thumb은 Supabase Storage 'covers'(공개) 주소. lib/site.js doc().set이 data:image면 `covers/<app>/<id>/<해시>.jpg`로 올리고 주소로 바꿔 저장(실패하면 사진 글자 그대로). 앱은 hasImg()로 data:·https 둘 다 표시, 캔버스로 읽는 img엔 crossorigin. 예전 기록은 backup/ '사진 옮기기'.
- 이름은 My Archives(2026-12-22, 사용자). PWA: manifest.webmanifest·sw.js(맨 위)·icons/. 각 페이지 head에 manifest·아이콘 태그. sw 등록과 설치 앱용 ⌂ 버튼은 lib/site.js. sw 캐시를 바꾸면 sw.js의 V를 올릴 것. 허브 영상은 preload=none, 마우스 기기에서만 load 뒤 미리 받음.
- 링크 미리보기(2026-12-22): 허브·세 앱 head에 og·twitter 태그, 그림 og/{hub,game,movie,music}.jpg(1200x630, 허브 영상 첫 장면으로 만듦). 주소는 절대 경로.
- 허브 올해 숫자(2026-12-22): 각 칸 큰 이름 위 .ct '2026 · N개/편/장'(마우스 올릴 때만, 폰은 늘) = records에서 data->>year가 올해인 수(head count). 음악 예전 기록은 year 'OLD'.
- 자동 백업(2026-12-22): pg_cron 'records-daily-snap'이 매일 한국 3시 public.snap_records() → records_snap(day,app,id) 30일 보관(주인만 읽기). backup/ '자동 백업'에서 날짜 골라 {kind:'snapshot',apps:{...}} 파일 받기 → 가져오기로 복원.
- 음악 자동완성(2026-12-22 사용자): AutoFill.music.suggest(q, want) want=album(앨범·EP 먼저)|single(싱글·곡 먼저). 음악 앱 lkWant()가 편집 중 type 또는 ui.mode로 정함.
- 일본 음반 원어(2026-12-22 사용자): 미국 스토어 결과면 같은 iTunes 번호로 JP 스토어 lookup → 일본 음반(장르 J-·Anime 등이나 일본어 아티스트)이면 앨범·곡 제목을 일본어로. 아티스트 표기는 그대로(로마자 규칙).
- 한국 음반 한글(2026-12-22 사용자): 한국 스토어는 검색은 안 되지만 번호 lookup은 됨 → krNames()로 후보·정보의 가수·제목·수록곡을 한글로(가수 이름이 한글로 오는 것만). 점수 계산은 artistOrig(영어 이름)도 봄.
- 원어 판단 보강(2026-12-22 사용자): 장르가 그냥 Rock인 일본 음반(Vaundy replica)도 JP 스토어 제목의 일본어 비율(25%↑)로 일본 음반으로 봄. 후보 목록도 JP lookup으로 원어 제목(nameOrig는 점수용). 한국 스토어 장르가 J-·일본·애니면 한국 음반 아님(요네즈 켄시 방지).
- 한국어 보강(2026-12-22 사용자, george 바라봐줘요): 가수 이름이 영어여도 KR 스토어 제목이 한글이면 한국 음반(가수는 한글일 때만 바꿈). 싱글 앨범 이름만 영어면 한 곡 제목으로. Spotify 경로는 Accept-Language: ko로 한 번 더 받아 spKo()로 한글 이름(키가 없어 실제 확인 못 함). 미리듣기는 한글 제목·가수면 US 검색 결과를 KR 이름으로 바꿔 맞춤.
- 외국어 제목 번역(2026-12-22 사용자): Claude 키가 없으면 translateKo()가 구글 번역 공개 주소(translate.googleapis.com gtx, 키 없음·비공식)로 needTr 제목·수록곡을 한국어로 → titleEn·tracksKo('곡 | 번역'). 결과는 localStorage 'autofill.tr'에 기억. 기계 번역이라 어색할 수 있음.
- 음악 장르 기준(2026-12-22 사용자): lib/genres.js MusicGenre.split(gs) → {genres: 애플 뮤직 한국 장르 목록(MZStoreServices genres id=34 cc=kr/us/jp)의 큰 갈래 최대 2개(K-Pop만 따로), styles: 세부 장르 최대 3개(애플 한국 표기로 맞춤, 큰 갈래의 다른 이름은 뺌)}. 음악 앱 norm()이 genres+styles를 다시 나눔, 원래 값은 genresOrig에 한 번 보관. 편집 칸은 하나(둘을 같이 적음), 화면은 큰 갈래 칩 + 흐린 세부 칩. 필터·결산은 큰 갈래만. '/'는 아는 이름이 아닐 때만 나눔(힙합/랩).
- 장르 보강(2026-12-22 사용자: 킹누가 얼터너티브만, J-Pop 빠짐): 자동 채우기가 위키데이터 앨범(P175로 가수 확인)·가수 P136 장르를 애플 장르 앞에 붙임(wdMusicGenres, 컨테이너에선 위키데이터 429라 실제 확인 못 함). 일본어 제목·가수·수록곡이면 MusicGenre.split(gs,{ja:true})가 J-Pop을 큰 갈래 맨 앞에(엔카·애니·가요쿄쿠·클래식·OST 제외). 나무위키·메타크리틱은 공개 API가 없어 못 씀.
- 장르 출처 순서(2026-12-22 사용자: 메트로 부민 OST만, 죠지 K-Pop만): 애플 앨범 장르 → 애플 가수 장르(itSearch musicArtist, 이름 정확히 같을 때) → 위키데이터 앨범 장르 → 위키데이터 가수 장르(애플·앨범 장르와 큰 갈래가 겹칠 때만, 동명이인 방지). 위키데이터 이름은 MusicGenre.known()인 것만. J-Pop은 목록 어디 있든 큰 갈래에 넣고, K-Pop·J-Pop 음반의 발라드 등엔 팝을 따로 안 붙임. 한국 발라드 같은 멜론식 분류는 공개 데이터가 없어 직접 적어야 함.
- 음악 첫 순서(2026-12-22 사용자): 처음엔 CD·LP를 무작위로(sortSt.k='rnd', rndOf: 보는 동안 고정·새 기록은 무작위 자리), 정렬 버튼을 누르면 그 순서. 들어올 때마다 musiclog.sort를 지우므로 늘 무작위로 시작.
- 미리듣기 이어 듣기(2026-12-22 사용자): 마우스를 올려 나던 소리(hv.au)를 그 음반을 눌렀을 때 playerStart가 넘겨받아 mpUi(box,pv,g,au0)로 그대로 이어 재생(같은 url일 때만). 펼치는 동안엔 hv 감시가 keep()으로 끊지 않음.
- 미리보기 수록곡·다음 곡(2026-12-22 사용자): 마우스 요약(.pvc.ht)은 커버를 조금 줄이고 아래 빈 곳에 수록곡 .tl(여러 단, column-fill:auto, 자주 듣는 곡 보라, 나오는 곡 ▶ li.now). 미리듣기가 끝나면 pvNext()로 다음 수록곡(못 찾으면 최대 3곡 건너뜀, 마지막 곡 다음은 첫 곡으로 돌아감) — 마우스 요약(hvPlay)·펼친 화면(mpUi) 둘 다. 자주 듣는 곡 없는 앨범은 첫 곡부터. 넘어간 곡도 누르면 그대로 이어짐(hv.pv).
- 곡 넘김(2026-12-22 사용자: 점점 작아지고 커지게, 겹치지 말고 사이에 아주 짧은 정적): xfadeWatch()가 끝나기 20초 전 다음 곡을 찾고, 5초 전부터 앞 곡 4.5초 줄여 멈춤('out2'), 0.45초 쉰 뒤 다음 곡(pv.x) 3초 키움('in2'). 시간은 XF 상수. 마우스 요약·펼친 화면 둘 다. 다음 곡이 없으면 'ended' 처리 그대로(au._x면 ended 무시).
- 음악 후보 순서(2026-12-22 사용자: closer the chainsmoker인데 맞는 곡이 밑에): suggest의 sc()가 친 낱말(toks)을 제목·가수 낱말과 하나씩 맞춤(앞부분·끝 글자 빠짐 허용), 제목+가수 둘 다 맞으면 +4, 제목을 다 치면 +4, 노래방·커버·연주·힐링 피아노(JUNK)는 -7, 리믹스 -3. iTunes 경로는 다른 나라 스토어 앨범도 같이 찾음(東京事変 深夜枠은 JP에만, 이름은 'Shinyawaku - …'로 옴) — 일본어로 쳤는데 이름이 안 맞는 앨범(ref.alias)은 애플이 원제로 찾은 것으로 보고 +7.
- 직접 적은 것도 번역(2026-12-22 사용자): 편집 저장 뒤 trFill(id, was)가 외국어 제목·수록곡의 빈 번역만 채움(AutoFill.music.translate). 직접 적은 번역은 안 건드리고, 일부러 지운 번역은 ext.trOff에 적어 계속 비움. 제목을 고쳤는데 옛 제목의 기계 번역(isAutoTr)이 남았으면 새로 번역. J-Pop이거나 가나가 있으면 일본어(sl=ja)로 번역. 편집 창 '한국어로 번역' 버튼(trNowForm)은 저장 전에 바로 칸을 채우고 실패 까닭을 보여 줌(저장해도 안 붙은 원인은 아래 '옛 스크립트').
- 옛 스크립트 섞임(2026-12-22, 번역 버튼 안 뜸): GitHub Pages의 max-age=600 때문에 새로고침해도 탭이 기억한 옛 autofill.js를 최대 10분 씀 → sw.js freshScript()가 스크립트 응답을 no-cache로 바꿔 줌. 각 페이지의 스크립트 주소 ?v=40은 옛 sw에서 넘어올 때용. lib/·autofill/과 페이지를 같이 바꾸는 PR이면 모든 html의 ?v=도 올리면 안전.
- 새로고침 때 탭 유지(2026-12-22 사용자): 음악 앱의 앨범·싱글 탭(musiclog.mode)은 sessionStorage에 두고, 직접 새로고침(navigation type 'reload')이면 그대로, 허브에서 들어오거나 스스로 새로 시작(freshReload)하면 앨범부터. 정렬·장르·연도는 예전처럼 초기화.
- 멈추지 않던 미리듣기(2026-12-22 사용자): 원인 = ① 소리가 늦게 시작되면 끄는 중인 소리를 play().then이 다시 키움 ② 같은 음반에 빨리 다시 올리면 두 개가 겹쳐 하나가 주인 없이 남음 ③ 휠이 도는 중 마우스가 나가면 옛 자리(stk.lp)로 다시 들림. 소리는 꼭 auNew()로 만들고 auOut/auKill로 끌 것(_dead 표시). 0.5초 지킴이가 hv.au·mpAu가 아닌 소리를 끔. 창 밖·다른 창으로 가면 hovOff(). 펼친 재생기는 탭을 바꿔도 계속 나옴.
- 눌러 이어 들은 곡이 뚝 끊기던 것(2026-12-22 사용자): 한 소리를 마우스 요약·펼친 재생기 둘이 xfadeWatch로 지켜봐 서로 방해함 → au._w 하나만 두고 이어받을 때 바꿔 끼움. 'ended'로 넘어가도 다음 곡은 늘 0에서 키움(x:1).
- 스팀 연동(2026-12-22 사용자): supabase/steam.sql(따로 한 번 실행) = http 확장 + Vault에 키 + 주인만 쓰는 RPC steam_connect/status/games/achievements/disconnect. 연결 화면은 backup/ '스팀 연결'(SQL 복사 버튼 포함), 키는 채팅·저장소·브라우저에 안 남김. 게임 앱 steamSync()가 주인일 때 30분에 한 번(새 스팀 기록은 바로) 플랫폼 Steam 기록만 이름으로 짝지어(steamFind, 한 글자 차이 허용·숫자 다르면 안 됨, 못 찾으면 상세 창에서 직접 고름) ext.steam{appid,name,min,done,total,last,at}에 저장, 시간은 스팀이 더 길 때만 바꿈. 상세 창 #stBox에 표시(방문자도 봄). 닌텐도는 도전과제가 없고 플스는 비공식(NPSSO)이라 아직 안 함. 기록 34개 중 플스가 20개쯤이라 다음 차례는 플스.
- 플스 연동(2026-12-22 사용자): 비공식(플레이스테이션 앱 주소, psn-api 참고). Supabase Edge Function `psn`(supabase/functions/psn/index.ts, 대시보드에 붙여 넣어 배포, Verify JWT 끔 — 주인 확인은 함수 안 owner()). DB의 http 확장은 로그인 때 앱 주소로 넘어가는 답을 못 읽어 함수로 함. npsso는 저장 안 하고 토큰만 Vault('psn_tokens'), 기간이 끝나면 ⚙에서 다시 연결. 게임 앱은 스팀·플스를 LINKS 하나로 같이 다룸(linkSync/linkFind/linkHtml), 결과는 ext.steam·ext.psn {id,name,min,done,total,kinds,last,rev,at}. rev가 같으면 트로피를 다시 안 받음. 함수 코드를 고치면 사용자가 다시 붙여 넣어 배포해야 함. 실제 계정·소니의 서버 접속 차단 여부는 컨테이너에서 확인 못 함.
- 플스 기록 맞추기(2026-12-22 사용자: 플스 기록을 계정에 맞춰 리뉴얼): ⚙ '기록 맞추기' → game-log/?align=psn → openAlign()이 바뀔 내용(시간·시작일)과 계정에만 있는 게임을 보여 주고 고른 것만 적용(psnPlan). 점수·티어·리뷰·엔딩은 안 건드림. 시작일은 해가 다르면 꺼 둠. 새 게임은 연도=처음 플레이한 해(2025 이전은 '이전' 탭), 티어 P, 트로피 모두 달성이면 엔딩 O·아니면 '-', 같은 이름일 때만 자동 채우기 정보. 다른 플랫폼 기록이 있으면 플스 플레이만 덧붙임. 끝난 창에서 되돌리기. 시작일·그림은 psn 함수 v2(first/last/img)가 있어야 함 — 옛 함수면 안내하고 시간만.
