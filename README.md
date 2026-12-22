# My Archives

게임·영화·음악 기록을 한곳에 모은 개인 사이트입니다. GitHub Pages로 배포하고, 기록은 Supabase에 저장합니다.
누구나 기록을 볼 수 있고, 주인이 로그인했을 때만 고칠 수 있습니다.

- `index.html` — 허브(MUSIC · MOVIE · GAME 세 패널), `game/ movie/ music/`은 허브 영상·포스터
- `game-log/` · `movie-log/` · `music-log/` — 세 기록 앱
- `backup/` — 로그인·로그아웃, 백업 가져오기·내보내기
- `lib/config.js` — Supabase 주소·공개 키 / `lib/site.js` — 보기 전용/편집 모드 + 저장 연결 / `lib/supabase.js` — supabase-js 2.121.0 (UMD)
- `autofill/` — 편집 창 '정보 채우기'(위키데이터·iTunes·TMDB 등)
- `supabase/schema.sql` — 기록 표와 보안 규칙

처음 설정하는 법은 [SETUP.md](SETUP.md)에 있습니다.
