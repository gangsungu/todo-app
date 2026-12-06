import { defineConfig, devices } from '@playwright/test';

// 백엔드의 CORS 허용 오리진(기본값 http://localhost:5173)과 같은 포트를 쓴다.
// Vite 프록시는 브라우저의 Origin 헤더를 그대로 넘기므로, 다른 포트면 쓰기 요청이 403으로 막힌다.
const PORT = 5173;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: './tests',
  // 로그인 시나리오는 E2E 유저 한 명의 데이터를 함께 쓰므로 순서대로 실행한다.
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: BASE_URL,
    // 서비스 대상(한국) 기준으로 날짜를 검증한다. Vitest 설정과 같다.
    timezoneId: 'Asia/Seoul',
    locale: 'ko-KR',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  // 백엔드(todo-api)와 MySQL은 직접 띄운다. README 참고.
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    cwd: '../todo-web',
    // 화면도 검증 헬퍼(support/member.ts)와 같은 Vite 프록시(/api → localhost:8080)를 쓰게 고정한다.
    env: { VITE_API_BASE_URL: '' },
    url: BASE_URL,
    // 다른 설정으로 떠 있는 서버를 쓰지 않도록, 매번 현재 코드로 새로 띄운다.
    // 개발 서버가 이 포트에 떠 있으면 Playwright가 포트 사용 중으로 바로 실패한다.
    reuseExistingServer: false,
  },
});
