# Claude 작업 메모 (my-archives)

- 정적 사이트(빌드 없음). GitHub Pages: main 브랜치 / (root). 주소 https://gi1yutae-ui.github.io/my-archives/
- 사용자는 한국어, 사이트 초보. 화면 문구·안내는 한국어로 짧게.
- 기록 저장: Supabase `records` 표(user_id, app, id, data jsonb). RLS로 본인만. 스키마 `supabase/schema.sql`.
  앱들은 Claude 아티팩트 db API 모양(doc().set/delete, collection().onSnapshot)을 그대로 쓰고, `lib/site.js`가 그 모양을 Supabase로 흉내 냄.
  각 앱 connect()는 `window.claude`(아티팩트) 없으면 `window.Site`를 씀. 그래서 앱 파일은 아티팩트에 다시 올려도 동작함.
- 기록 스키마를 바꿀 땐 예전 기록 호환 유지(norm()에서 보정). data 칸은 앱의 레코드 JSON 그대로.
- 개인 기록(백업 JSON)은 이 공개 저장소에 절대 커밋하지 않음(.gitignore). 비밀 키도 커밋 금지. config.js의 URL·publishable/anon 키는 공개용이라 괜찮음.
- 원본 아티팩트 소스는 Claude 프로젝트 파일 /mnt/project-files/{hub,game-log,movie-log,music-log}/ 에 따로 있음. 사이트 수정은 이 저장소에서.
- 허브(index.html) 앱 링크는 상대 경로(music-log/ 등). 앱 head 순서: SITE_APP → lib/config.js → lib/supabase.js → lib/site.js → autofill.
