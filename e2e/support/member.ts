import { createHmac } from 'node:crypto';
import type { APIRequestContext, BrowserContext } from '@playwright/test';

// seed.sql로 넣는 E2E 전용 유저
export const MEMBER_EMAIL = 'e2e-tester@example.com';

// todo-api 응답(TodoResponse) 중 E2E가 확인하는 필드
export type MemberTodo = {
  id: number;
  title: string;
  status: 'TODO' | 'IN_PROGRESS' | 'COMPLETED';
  parentId: number | null;
  startDate: string | null;
  endDate: string | null;
};

/**
 * todo-api와 같은 시크릿 · 같은 클레임(subject = 이메일)으로 HS256 토큰을 만든다.
 * 백엔드(JwtProvider)는 키 길이에 맞는 알고리즘으로 발급하므로 HS512일 수도 있지만,
 * 검증은 토큰 헤더의 알고리즘으로 하므로 32바이트 이상 시크릿이면 이 토큰도 통과한다.
 * Google 로그인을 거치지 않고 로그인 상태를 만들기 위해 쓴다.
 */
function signToken(ttlSeconds: number, email = MEMBER_EMAIL): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET 환경 변수가 필요합니다. todo-api와 같은 값을 넣으세요.');
  }
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: email, iat: now, exp: now + ttlSeconds })}`;
  const signature = createHmac('sha256', secret).update(unsigned).digest('base64url');
  return `${unsigned}.${signature}`;
}

// 실패 시 남는 trace에 토큰이 기록되므로 유효기간을 테스트 실행에 필요한 만큼만 둔다.
const TOKEN_TTL_SECONDS = 600;

/** OAuth2SuccessHandler가 발급하는 것과 같은 속성(HttpOnly, SameSite=Lax, path=/)으로 두 쿠키를 넣는다. */
export async function loginAsMember(context: BrowserContext, baseURL: string): Promise<void> {
  const attributes = { url: baseURL, httpOnly: true, sameSite: 'Lax' as const };
  await context.addCookies([
    { name: 'access_token', value: signToken(TOKEN_TTL_SECONDS), ...attributes },
    // refresh_token은 백엔드가 값을 검증하지 않는다. 로그아웃이 두 쿠키를 모두 지우는지 확인하려고 넣는다.
    { name: 'refresh_token', value: signToken(TOKEN_TTL_SECONDS), ...attributes },
  ]);
}

function authHeaders() {
  return { Cookie: `access_token=${signToken(TOKEN_TTL_SECONDS)}` };
}

/** 화면이 아니라 서버에 실제로 저장된 할일을 확인할 때 쓴다. */
export async function fetchMemberTodos(request: APIRequestContext): Promise<MemberTodo[]> {
  const res = await request.get('/api/todos', { headers: authHeaders() });
  if (!res.ok()) {
    throw new Error(
      `GET /api/todos 실패(${res.status()}). todo-api가 떠 있는지, e2e/seed.sql을 실행했는지 확인하세요.`,
    );
  }
  return res.json();
}

/** E2E 유저의 할일을 모두 지운다. 루트만 지우면 자식은 FK cascade로 함께 지워진다. */
export async function deleteAllMemberTodos(request: APIRequestContext): Promise<void> {
  const roots = (await fetchMemberTodos(request)).filter((t) => t.parentId === null);
  for (const todo of roots) {
    const res = await request.delete(`/api/todos/${todo.id}`, { headers: authHeaders() });
    if (!res.ok()) throw new Error(`DELETE /api/todos/${todo.id} 실패(${res.status()})`);
  }
  // 응답 형식이 바뀌어 루트를 찾지 못해도 조용히 넘어가지 않도록 결과를 확인한다.
  const left = await fetchMemberTodos(request);
  if (left.length > 0) throw new Error(`정리 후에도 할일 ${left.length}개가 남음`);
}
