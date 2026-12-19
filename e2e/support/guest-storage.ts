import type { Page } from '@playwright/test';

// todo-web의 guest-storage.ts가 쓰는 localStorage 키
const GUEST_TODOS_KEY = 'guest_todos';
const MIGRATION_LOCK_KEY = 'guest_migration_lock';

// todo-web의 guest-storage.ts가 쓰는 localStorage 항목 중 E2E가 확인하는 필드
export type StoredGuestTodo = { id: string; name: string; parentId?: string };

/**
 * 게스트 할일 저장소(localStorage의 guest_todos)를 읽는다. 키가 없으면 빈 목록이다.
 * 앱의 loadGuestTasks()와 달리 파싱 오류를 숨기지 않아, 저장 데이터가 깨졌으면 테스트가 실패한다.
 */
export async function readGuestTodos(page: Page): Promise<StoredGuestTodo[]> {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]'), GUEST_TODOS_KEY);
}

/**
 * 앱이 남긴 가져오기 잠금의 계정만 바꾼다. E2E 유저가 한 명뿐이라 다른 계정이 시작한 가져오기를 이렇게 만든다.
 * 잠금에 원래 계정이 없으면 저장 형식이 바뀐 것이므로 실패한다.
 */
export async function changeMigrationLockOwner(page: Page, from: string, to: string): Promise<void> {
  const raw = await page.evaluate((key) => localStorage.getItem(key), MIGRATION_LOCK_KEY);
  if (!raw?.includes(from)) {
    throw new Error(`가져오기 잠금에 ${from} 계정이 없다. 저장 형식이 바뀌었는지 확인한다: ${raw}`);
  }
  await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: MIGRATION_LOCK_KEY, value: raw.replace(from, to) });
}
