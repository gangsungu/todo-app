# E2E 시나리오 테스트 (Playwright)

브라우저에서 todo-web을 조작해 todo-api · MySQL까지 함께 검증합니다.
단위 테스트(`todo-web`, Vitest)가 컴포넌트 · 훅을 따로 본다면, E2E는 화면 → API → DB로 이어지는 흐름을 봅니다.

## 시나리오

| 파일 | 시나리오 |
|------|----------|
| `guest.spec.ts` | 게스트: 추가한 할일이 새로고침 후에도 남음 · 하위 할일 추가와 접기/펼치기 · 부모 삭제 |
| `member.spec.ts` | 로그인: 생성 후 서버 저장 · 부모 완료 시 자식도 완료 · 부모 삭제 시 자식도 삭제 · 로그아웃 시 인증 쿠키 삭제 |
| `migration.spec.ts` | 게스트로 작성한 할일을 로그인 후 계층 그대로 가져오기 |

알려진 버그는 예상된 실패로 기록했습니다. 각 테스트는 세 단계로 되어 있습니다.

1. 준비 단계를 일반 단언으로 확인합니다.
2. **지금의 버그 상태**(예: 날짜가 정확히 하루씩 앞당겨짐)인지 일반 단언으로 확인합니다.
3. `test.fail()`을 표시한 뒤 올바른 동작을 단언합니다. 지금은 여기서 실패하므로 예상된 실패가 됩니다.

준비 단계에서 실패하거나 버그와 다른 이상한 값이 나오면 2단계에서 일반 실패로 보고됩니다.
버그를 고치면 2단계가 "알려진 버그 상태와 다르다"며 실패해 알려 줍니다. 그때 2단계 단언과 `test.fail` 줄을 지웁니다.

- KST에서 날짜가 하루 앞당겨 저장됨 (`member.spec.ts`)
- 할일을 삭제하면 부모만 지워지고 자식이 고아로 남음
  - 게스트: localStorage에 남아, 로그인 후 가져오면 루트 할일로 서버에 생김 (`guest.spec.ts`)
  - 로그인: 서버는 cascade로 지우지만, 새로고침 전까지 화면 상태에 남아 빈 목록 안내가 뜨지 않음 (`member.spec.ts`)

## 로그인 처리

실제 로그인은 Google OAuth뿐이라 테스트에서 자동화하지 않습니다.
대신 todo-api와 같은 `JWT_SECRET`으로 토큰을 서명해, 실제 로그인과 같은 속성(HttpOnly, SameSite=Lax)의 `access_token` · `refresh_token` 쿠키로 넣습니다(`support/member.ts`).
백엔드의 `JwtFilter`는 이 쿠키만 확인하므로 운영 코드는 바꾸지 않습니다.
Google 로그인 흐름 자체는 검증 범위가 아닙니다.

## 사전 준비

### 1. MySQL 실행
```bash
docker compose -f docker/docker-compose.yml up -d
```

### 2. E2E 유저 시드 (e2e-tester@example.com)
```bash
docker exec -i mysql-mvp mysql -u gantodo -pgantodo1234 gantodo_db < e2e/seed.sql
```
백엔드를 한 번 실행해 Flyway 마이그레이션이 끝난 뒤에 넣어야 합니다(`users` 테이블 필요).

### 3. 백엔드 실행
```bash
cd todo-api
./gradlew bootRun
```

### 4. Playwright 설치
```bash
cd e2e
npm ci
npx playwright install chromium
```

## 실행

`JWT_SECRET`에는 todo-api와 같은 값을 넣습니다.

```bash
cd e2e
JWT_SECRET=<todo-api와 같은 값> npm test
```

- 프론트엔드 개발 서버(`localhost:5173`)는 매번 현재 코드로 새로 띄우고, 끝나면 정리합니다.
  **직접 띄운 개발 서버(`npm run dev`)가 있으면 먼저 끄세요.** 포트가 사용 중이면 Playwright가 바로 실패합니다.
  백엔드의 CORS 허용 오리진이 `http://localhost:5173`이라 다른 포트로는 바꿀 수 없습니다.
- 로그인 시나리오는 E2E 유저 한 명의 데이터를 함께 쓰므로 순서대로 실행합니다(`workers: 1`). 각 테스트는 시작 전에 이 유저의 할일을 모두 지웁니다.
- 타임존은 `Asia/Seoul`로 고정합니다.

| 명령 | 설명 |
|------|------|
| `npm test` | 전체 실행 |
| `npm run test:ui` | UI 모드(단계별 실행 · 디버깅) |
| `npm run report` | 마지막 실행의 HTML 리포트 열기 |

> 실패한 테스트의 trace(`test-results/`)와 리포트(`playwright-report/`)에는 E2E 계정의 인증 쿠키가 기록됩니다.
> 토큰 유효기간은 10분이지만, 이 파일들은 다른 사람과 공유하지 마세요. 두 폴더는 git에서 제외되어 있습니다.
