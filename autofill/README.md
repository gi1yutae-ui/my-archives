# 사이트용 자동 채우기 (autofill.js)

Claude 아티팩트 안에서는 게임·영화·음악 앱이 Claude 웹 검색과 Spotify 커넥터로 자동 채우기를 합니다.
독립 사이트(GitHub Pages 등)에는 그게 없어서, 이 파일이 대신합니다. (2026-12-21)

## 사이트에 넣는 법
각 앱 `index.html`의 `<head>` 바로 안에 한 줄:

```html
<script src="../autofill/autofill.js"></script>
```

세 앱에는 이미 연결 코드가 들어 있습니다(`LK` 변수). Claude 안에서는 `LK`가 늘 비어 있어 예전 그대로 동작하고,
Claude 밖에서 `window.AutoFill`이 있으면 그걸 씁니다. 편집 창 '정보 채우기' 옆에 ⚙(키 설정)가 생깁니다.

## 어디서 무엇을 가져오나

| 단계 | 게임 | 영화 | 음악 |
|---|---|---|---|
| 키 없이 | 위키데이터: 한국어 제목·출시일·기기·메타 점수 일부, 스팀 세로 커버 | 위키데이터: 제목·감독·개봉일·러닝타임·장르 | iTunes: 후보·발매일·수록곡·재생 시간·장르·커버, MusicBrainz: 한글·일본어 원제 보정 |
| 무료 키 | RAWG: 메타 점수·출시일 | TMDB: 전부 + 포스터, OMDb: IMDb 평점·메타스코어 | Spotify(앱 주인 Premium 필요): 원어 제목·수록곡·재생 링크 |
| Claude API 키(유료, 선택) | 유저 점수 등 빈 칸 | 빈 칸 | 아티스트 표기 규칙, 한국어 번역, 원어 제목 |

키는 그 브라우저의 localStorage(`autofill.keys`)에만 저장됩니다. 사이트 코드나 GitHub에는 올라가지 않습니다.
기기마다 한 번씩 ⚙에서 넣어야 합니다.

## 알아 둘 것
- song.link(Odesli) 무료 API는 2026년에 닫혀서(401 PUBLIC_API_ACCESS_DEPRECATED) 쓰지 않습니다. Spotify 링크는 Spotify 키가 있을 때만 채워집니다.
- 한국 iTunes 스토어엔 음악이 없어 미국(일본어로 치면 일본) 스토어를 씁니다. 그래서 키 없이 쓰면 한국 음반 제목이 영어로 나올 수 있습니다(MusicBrainz 보정이 실패하면).
- 위키데이터·MusicBrainz는 너무 자주 부르면 잠시 막습니다(429/503). 한 번 기다렸다 다시 시도합니다.
- TMDB를 쓰면 화면 어딘가에 "This product uses the TMDB API but is not endorsed or certified by TMDB." 표기가 필요합니다(설정 창에 넣어 둠).

## 시험
`test.html`을 같은 폴더에서 열면(사이트에 올리거나 로컬 서버) 게임·영화·음악 후보와 채울 값을 바로 볼 수 있습니다.
