# 처음 설정하기 (한 번만)

천천히 한 단계씩 하면 됩니다. 막히면 그 단계 화면을 Claude에게 말해 주세요.
**비밀번호와 `service_role`/`secret` 키는 어디에도(채팅 포함) 보내지 마세요.** 프로젝트 주소와 `publishable`(또는 `anon`) 키는 공개용이라 괜찮습니다.

## 1. Supabase 프로젝트 만들기
1. https://supabase.com 에 로그인 → **New project**
2. Name: `my-archives` (아무거나), Database Password: 자동 생성(Generate) 후 따로 적어 두기, Region: **Northeast Asia (Seoul)**
3. **Create new project** → 1~2분 기다리기

## 2. 내 계정 만들기
1. 왼쪽 **Authentication → Users → Add user → Create new user**
2. 내 이메일과 사이트에서 쓸 비밀번호 입력, **Auto Confirm User** 체크 → 만들기

## 3. 기록 표 만들기
1. 왼쪽 메뉴 **SQL Editor** → 새 쿼리
2. 이 저장소의 [`supabase/schema.sql`](supabase/schema.sql) 내용을 통째로 복사해 붙여 넣기 → **Run**
3. 아래 결과에 '사이트 주인' 칸으로 내 이메일이 한 줄 나오면 끝
   (계정을 만들기 전에 실행했다면, 계정을 만든 뒤 한 번 더 Run)

## 4. 다른 사람 가입 막기
1. **Authentication → Sign In / Providers**(또는 Settings)
2. **Allow new users to sign up** 끄기 → Save
   (기록은 누구나 볼 수 있지만, 고치기는 2단계에서 만든 주인 계정만 돼요.)

## 5. 주소와 공개 키를 Claude에게 알려 주기
1. 화면 위쪽 **Connect** 버튼(또는 **Project Settings → API Keys / Data API**)
2. **Project URL**(`https://xxxx.supabase.co`)과 **Publishable key**(`sb_publishable_...`, 없으면 `anon` `public` 키) 두 개를 채팅에 붙여 넣기
3. Claude가 `lib/config.js`에 넣어 줍니다. (직접 하려면 그 파일의 빈 따옴표 두 곳에 넣으면 돼요)

## 6. 사이트 켜기 (GitHub Pages)
1. Claude가 연 Pull Request 페이지에서 **Merge pull request → Confirm merge**
2. 저장소 **Settings → Pages**
3. Source: **Deploy from a branch**, Branch: **main**, 폴더 **/ (root)** → **Save**
4. 1~2분 뒤 https://gi1yutae-ui.github.io/my-archives/ 열기 (위쪽에 주소가 뜸)

## 7. 예전 기록 옮기기
1. 허브 오른쪽 아래 흐린 **⚙** → 계정·백업 화면에서 로그인
2. **파일 고르기** → `game-backup.json`, `movie-backup.json`, `music-backup.json` 세 개 한꺼번에 선택
   (Claude 프로젝트 Library의 `site/migrate/` 폴더에서 내려받기. 개인 기록이라 이 공개 저장소엔 넣지 않았어요)
3. "34/34개 옮김" 같은 줄이 나오면 끝

## 앞으로 고치고 싶을 때
Claude 프로젝트에서 "게임 앱 ○○ 바꿔 줘"라고 말하면 → Claude가 이 저장소를 고치고 Pull Request를 엽니다 →
**Merge** 누르면(또는 Claude에게 합쳐 달라고 하면) 1~2분 뒤 사이트에 반영됩니다. 기록(데이터)은 Supabase에 따로 있어서 코드가 바뀌어도 그대로예요.

## 보기 전용과 편집
- 로그인하지 않은 사람(친구 등)은 기록을 보기만 할 수 있어요. 추가·편집·삭제 버튼이 안 보이고 티어도 못 옮겨요.
- 내가 고치려면 ⚙ 화면에서 로그인. 한 번 로그인하면 그 브라우저에선 계속 편집 모드예요. 로그아웃도 ⚙ 화면에서.

## 휴대폰
같은 주소를 열고 로그인하면 끝. 홈 화면에 추가하면 앱처럼 쓸 수 있어요(Safari 공유 → 홈 화면에 추가 / Chrome 메뉴 → 홈 화면에 추가).
