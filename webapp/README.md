# 탐라(Tamna): Web App

제주 여행·생활 올인원 모바일 웹앱. Next.js 15 (App Router, TypeScript, Tailwind).
4개 탭으로 구성된 모바일 우선 반응형 앱입니다. 탐라(Tamna)는 기획서(docs/기획서.md)에서
정한 앱 이름이고, 2026년 12월 이전 코드에는 가제 제주올로 적혀 있었습니다.

졸업 프로젝트(2025) 뒤 2026년 5월에 개인적으로 덧붙인 확장 코드이며, 4인 팀 졸업 프로젝트의 산출물이 아닙니다.

| 탭 | 경로 | 기능 |
|----|------|------|
| 제주어 | `/` | 제주어↔표준어 번역 + 감정분석 (ML 서비스 프록시) |
| 맛집 | `/food` | Kakao 지도 + 맛집 마커/상세/길찾기 |
| 명소·체험 | `/spots` | 명소 큐레이션 + AI 여행경로(Claude) |
| 커뮤니티 | `/community` `/mypage` | 게시판/댓글/좋아요 + 로그인/마이페이지 |

외부 키와 모델이 없어도 빌드되고 네 탭이 모두 열립니다. 그때 각 기능이 하는 일은 아래
[환경변수](#환경변수-envexample-참고) 표에 적었습니다. Kakao, Google, Claude의 실제 키를 넣은 동작은 확인한 기록이
없습니다.

`data/`의 맛집 6곳과 명소 8곳은 화면을 확인하려고 지어낸 예시입니다. 실제 가게나 명소가 아니며, 이름은 모두
"예시"로 시작하고 주소와 좌표도 지어냈습니다. 명소 탭은 Kakao 키가 있어도 이 예시만 보여 줍니다. 처음(2026년 5월)
만든 시드 파일은 `.gitignore`에 걸려 커밋되지 않았고 원본도 찾지 못해서, 2026년 12월에 새로 만들었습니다.

## 빠른 시작

```bash
cd webapp

# 1) 의존성 설치 (postinstall 에서 prisma generate 자동 실행)
npm install

# 2) 환경변수 파일 생성. 키는 비워 두어도 됩니다.
#    .env.local 이 아니라 .env 여야 3)의 Prisma 명령이 DATABASE_URL 을 읽습니다.
cp .env.example .env

# 3) DB 생성 (커뮤니티/유저: SQLite)
npx prisma migrate deploy

# 4) 개발 서버
npm run dev
#  → http://localhost:3000
```

### ML 서비스(탭1 번역/감정) 별도 기동

탭1의 번역/감정 기능은 리포 루트의 FastAPI ML 서비스(`../app`)가 별도 프로세스로
떠 있고 학습한 모델 파일이 있어야 동작합니다. 모델 파일은 저장소에 없으며, 없으면 쓸 수 없다는 안내를 표시합니다.

```bash
# 리포 루트에서 (webapp 의 상위)
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

웹앱은 `ML_SERVICE_URL`(기본 `http://127.0.0.1:8000`)로 `/api/translate`, `/api/emotion` 을 프록시합니다.

## 빌드

```bash
npm run build   # prisma generate + next build (타입체크 포함)
npm start       # 프로덕션 서버
npm test        # 빌드한 앱을 외부 키 없이 띄워 확인 (먼저 build)
```

`npm test`는 임시 SQLite로 서버를 띄워 화면 열림, 예시 데이터 폴백, 일정 나누기, Claude 응답 처리(가짜 서버),
여행경로의 접근 코드와 호출 제한, 잘못된 입력에 대한 400·404·413, ML 서비스가 없을 때의 503, 비로그인 401,
글·댓글·좋아요·북마크 저장, DB를 읽거나 쓰지 못할 때의 503을 확인합니다. Claude가 답하지 않을 때 90초 뒤에 끊는 것은
기다리는 시간을 줄여서 확인합니다. 카카오 로그인·로그아웃과 장소 검색은 가짜 카카오
서버로 확인하고, 실제 Google·Kakao 서버와는 확인하지 않았습니다. 화면 컴포넌트의 자동 테스트는 없습니다.
GitHub Actions도 같은 빌드와 테스트를 돌립니다.

## 환경변수 (`.env.example` 참고)

| 키 | 용도 | 없을 때 |
|----|------|---------|
| `ML_SERVICE_URL` | 탭1 번역/감정 FastAPI 베이스 URL | 기본 `http://127.0.0.1:8000`, 미응답 시 연결 안내 |
| `NEXT_PUBLIC_KAKAO_MAP_JS_KEY` | Kakao 지도 JS SDK (브라우저) | 지도 placeholder, 목록은 동작 |
| `KAKAO_REST_API_KEY` | Kakao Local 장소 검색 (서버) | `data/restaurants.seed.json`의 지어낸 예시 목록. 키가 있어도 검색에 실패하면 같은 목록을 안내와 함께 보여 줌 |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | NextAuth Google 로그인 | Google 버튼을 숨김 |
| `KAKAO_CLIENT_ID` / `KAKAO_CLIENT_SECRET` | NextAuth Kakao 로그인 | Kakao 버튼을 숨김 |
| `NEXTAUTH_SECRET` / `NEXTAUTH_URL` | NextAuth 세션 | 로그인 불가(안내 표시), 글 목록과 상세만 열람 |
| `ANTHROPIC_API_KEY` | AI 여행경로(Claude) | 가까운 곳끼리 이어 일수로 나눈 예시 일정 |
| `ROUTE_ACCESS_CODE` | 여행경로 API의 접근 코드 | 누구나 호출할 수 있음. [배포할 때](#배포할-때) 참고 |
| `ROUTE_RATE_LIMIT` | 여행경로 요청을 IP마다 10분에 몇 번까지 받을지 | 10번 |
| `DATABASE_URL` | Prisma (dev: SQLite, `file:./dev.db`) | 기본값 없음. 글 목록 자리에 오류 안내가 나오고 Prisma 명령이 실패 |

## 배포할 때

`/api/route`는 로그인 없이 부를 수 있고 요청마다 유료 Claude API를 씁니다. `ANTHROPIC_API_KEY`를 넣고 그대로
공개하면 주소를 아는 사람이 내 비용으로 쓸 수 있으니, 공개하기 전에 접근 코드를 꼭 정하세요.

- 접근 코드: `ROUTE_ACCESS_CODE`를 정하면 코드가 맞는 요청만 받습니다. 명소 탭은 코드가 필요할 때 입력란을 보여 주고,
  맞는 코드를 그 브라우저의 localStorage에 저장합니다. API를 직접 부를 때는 `x-access-code` 헤더에 URL 인코딩한 값을
  넣습니다.
- 호출 제한: IP마다 10분에 10번까지 받고, 틀린 코드도 횟수에 넣습니다. 넘으면 429와 `Retry-After`를 돌려줍니다.
- 입력 제한: 장소는 id만 받아 `data/attractions.seed.json`에서 찾습니다. 장소는 10곳, 취향은 200자, 본문은 64KB까지이고
  이동수단은 화면에 있는 세 가지만 받습니다. Claude 호출이 실패해도 다시 부르지 않습니다.

이 보호로 막지 못하는 것도 있습니다.

- 코드는 모두가 함께 쓰는 하나뿐이라 새어 나가면 값을 바꿔야 합니다.
- 횟수는 서버 메모리에만 셉니다. 서버를 다시 시작하면 0부터 세고, 인스턴스가 여러 개면 따로 셉니다.
- IP는 `X-Forwarded-For`의 마지막 값입니다. 앞에 프록시가 없으면 호출하는 쪽이 이 값을 꾸며 제한을 피할 수 있습니다.
- 비용 상한은 아닙니다. Claude Console에서 사용 한도를 따로 정하세요.

번역·감정 API와 ML 서비스에는 로그인이나 호출 제한이 없습니다. 유료 API는 부르지 않지만 모델을 올려 공개하면 서버
자원을 누구나 쓸 수 있습니다.

## 의존성 보안 메모

`package.json`의 `overrides`는 Next.js, next-auth, Prisma가 옛 버전으로 고정한 `postcss`, `@auth/core`, `effect`를 패치된
버전으로 바꿉니다. 2026-12-30 기준 `npm audit`에는 높음 3건(`deepmerge-ts`와 이를 쓰는 `@prisma/config`, `prisma`)이
남습니다. 고친 버전이 `deepmerge-ts` 8이라 주 버전이 달라 올리지 않았습니다. Prisma 명령이 설정 파일을 읽을 때만 쓰는
패키지로, 빌드한 서버 코드에는 들어 있지 않습니다.

## 디렉토리

```
webapp/
  app/
    page.tsx                # 탭1 제주어
    food/page.tsx           # 탭2 맛집
    spots/page.tsx          # 탭3 명소·체험 + AI 경로
    community/              # 탭4 커뮤니티 (목록/상세/작성)
    mypage/page.tsx         # 마이페이지
    api/
      translate, emotion    # ML 프록시
      places, attractions   # 맛집(Kakao 또는 예시), 명소(예시)
      route                 # AI 여행경로 (Claude)
      posts/...             # 커뮤니티 CRUD
      bookmarks             # 글 북마크 토글
      me/...                # 내 글, 내 댓글, 북마크한 글
      auth/[...nextauth]    # NextAuth
  components/               # BottomNav, KakaoMap, BottomSheet, AuthButtons ...
  lib/                      # prisma, auth, types, guard(접근 코드·호출 제한), request(본문 검사)
  data/                     # 맛집·명소 예시 JSON (지어낸 데이터)
  prisma/schema.prisma      # User/Account/Session/Post/Comment/Like/Bookmark
  tests/                    # 빌드한 앱을 띄워 확인하는 테스트
```

## 데이터 모델 (Prisma)

`User`, `Account`, `Session`, `VerificationToken` (NextAuth 표준) +
`Post`, `Comment`, `Like`, `Bookmark` (커뮤니티). 맛집은 Kakao Local 또는 예시 JSON, 명소는 예시 JSON.
북마크는 커뮤니티 글에만 됩니다. 맛집·명소 북마크, 글 수정·삭제는 만들지 않았습니다.

## 참고

- 설계 문서: `../docs/기획서.md`, `../docs/개발설계서.md` (졸업 뒤 개인 확장 기획)
- 비밀키는 절대 커밋하지 마세요. `.env*` 는 `.gitignore` 처리되어 있습니다.
