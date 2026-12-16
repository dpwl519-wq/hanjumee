# 동네한줌 — 앱 규칙

**이 앱의 브레인 slug: `hanjumee`** (회사 브레인 `agent-company-brain`의 `apps/hanjumee`)

동네한줌은 우리 동네 이웃끼리 야채 소분, 1+1 나눔, 물물교환을 하는 앱이다. 여러 앱을 만드는 에이전트 회사의 첫 앱이다.
이 파일에는 **이 앱에만 해당하는 것**만 둔다. 회사 공통 규칙과 에이전트는 회사 브레인에 있다.

## 1. 회사 브레인과 에이전트

- 회사의 기억(스펙, 결정, 티켓, 교훈)은 gbrain 회사 브레인에 있다. 이 앱의 페이지는 `<종류>/hanjumee/`에 있고 frontmatter는 `app: hanjumee`다.
- 일을 시작하기 전에 브레인에서 회사 규칙 `handbook/rules`, 분류표 `handbook/filing-guide`, 앱 카드 `apps/hanjumee`를 읽는다. 그다음 관련 티켓(`work/hanjumee/`), 스펙(`product/hanjumee/`), 결정(`decisions/hanjumee/`), 교훈(`lessons/`)을 검색한다.
- 이 세션의 Claude는 **팀장**이다. 앱 코드를 직접 고치지 않고 일을 쪼개 공통 에이전트(pm, architect, app-dev, backend-dev, qa, reviewer, ci-fixer)에게 맡긴다. 순서와 티켓 상태는 회사 규칙을 따른다.
- 에이전트 정의는 회사 브레인 `agents/roles/`에 있고, 브레인의 `scripts/setup-gbrain.sh`가 `~/.claude/agents/`로 설치한다. 에이전트가 보이지 않으면 대표에게 설치를 요청한다.
- gbrain에 연결되지 않은 세션이면 브레인 작업을 건너뛰지 말고 대표에게 알린다.

## 2. 이 앱에서 멈추고 대표에게 물어볼 때 (`needs-human`)

회사 규칙의 승인 대상에 더해, 이 앱에서는 아래를 바꿀 때 멈춘다.

- `setup.html`의 SQL (테이블, RLS 정책, RPC). DB에는 대표가 Supabase에서 직접 실행한다.
- 차단·노쇼·매너온도 계산
- `SB_URL`, `SB_KEY`, `sw.js`의 캐시 전략, `.github/workflows/`, `manifest.json`

### 이 앱의 리뷰 점검 항목
- 데이터 함수(6번 구획)에 live와 demo 경로가 모두 있는가.
- 캐시되는 파일이 바뀌었는데 `sw.js`의 `CACHE` 이름을 안 올리지 않았는가.
- 사용자가 쓴 값이 `esc()`를 거치는가.

## 3. 프로젝트 지식

### 구조 (빌드 없음)

| 파일 | 내용 |
|---|---|
| `index.html` | 앱 전체. CSS, 마크업, 스크립트가 한 파일에 있다. 스크립트는 `/* ---- N. 이름 ---- */` 구획으로 나뉜다 |
| `supabase.js` | Supabase JS 클라이언트 번들. **직접 고치지 않는다** |
| `sw.js` | 서비스 워커. 정적 파일 캐시, 페이지는 네트워크 우선 |
| `setup.html` | DB 준비 페이지. 테이블·RLS·RPC SQL이 **HTML 이스케이프된 채로** 들어 있다 |
| `seed.html` | 샘플 글과 테스트 로그인 계정 SQL |
| `manifest.json`, `*.png`, `stickers/` | PWA 설정과 이미지 |

`index.html` 스크립트 구획: 0 연결 정보 · 1 상수 · 2 런타임 상태 · 3 유틸 · 4 Supabase 준비 · 5 데모 저장소 · 6 데이터 계층 · 7 화면 · 8 범위·카테고리 · 9 페이지 열기/닫기 · 10 로그인 · 11 상세 · 12 약속 상태 · 13 제안 보내기 · 14 받은 제안 · 15 약속·일정 변경 · 16 후기 · 17 채팅 · 18 글 올리기 · 19 내 나눔 · 20 랜딩 · 21 동네 인증 · 22 초기화

### 두 가지 모드

- `live`: Supabase에 `hanjum_posts` 테이블이 있으면 실제 DB를 쓴다.
- `demo`: Supabase에 닿지 못하거나 테이블이 없으면 데모 데이터와 localStorage로 돈다.
- 데이터 계층(6번 구획)의 함수는 **두 모드를 모두** 구현한다. `if(dbMode === "live"){ ... }` 다음에 데모 경로를 둔다.

### 코드 규칙

- 기존 스타일을 따른다: `var`, `function` 선언, 한국어 주석, 2칸 들여쓰기. 빌드 도구나 프레임워크를 넣지 않는다.
- 사용자가 쓴 값은 HTML에 넣기 전에 반드시 `esc()`를 거친다.
- 화면 문구는 "~요" 체의 짧은 존댓말. 예: "로그인하면 바로 할 수 있어요"
- 캐시되는 파일(`sw.js`의 `FILES`)을 바꾸면 `sw.js`의 `CACHE` 이름을 올린다 (`hanjum-v1` → `hanjum-v2`).
- `SB_KEY`는 공개용 publishable 키라서 커밋되어 있어도 된다. secret 키나 service_role 키는 절대 커밋하지 않는다.
- `setup.html`에 SQL을 넣을 때는 `<`, `>`, `&`, `'`를 HTML 이스케이프한다.

### 명령어

```bash
npm install            # 처음 한 번 (테스트 도구만 설치된다)
npm run check          # 빠른 정적 검사: 문법, 파일 참조, 비밀 키, 캐시 이름
npm test               # 정적 검사 + E2E 테스트 (데모 모드)
npm run serve          # http://localhost:4173 에서 앱 띄우기
```

- 브라우저가 미리 깔린 환경에서는 `PW_CHROMIUM=<chrome 경로>`로 실행 파일을 지정할 수 있다.
- 서비스 워커는 https에서만 켜진다. 로컬에서 확인하려면 주소 끝에 `?sw=1`을 붙인다.

### 테스트

- E2E 테스트는 `tests/*.spec.js`. Supabase 요청을 404로 막아 **데모 모드**에서 돈다.
- 앱은 `window.__app`으로 테스트용 상태와 함수를 연다 (`dbMode`, `items`, `me`, `openAuth`, `openDetail` 등).
- 새 기능은 수락 기준마다 테스트를 하나 이상 둔다. 테스트 이름은 한국어로, 사용자가 겪는 동작으로 쓴다.
- 로그인 이후 흐름(글 올리기, 제안, 약속, 후기)은 아직 테스트할 수 없다. 테스트용 Supabase 프로젝트가 생기면 추가한다.
- 테스트를 지우거나 `skip`하거나 기대값을 느슨하게 바꿔서 통과시키지 않는다.
