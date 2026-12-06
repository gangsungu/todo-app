import type { Page } from '@playwright/test';

// todo-web의 guest-storage.ts가 쓰는 localStorage 항목 중 E2E가 확인하는 필드
export type StoredGuestTodo = { id: string; name: string; parentId?: string };

/**
 * 게스트 할일 저장소(localStorage의 guest_todos)를 읽는다. 키가 없으면 빈 목록이다.
 * 앱의 loadGuestTasks()와 달리 파싱 오류를 숨기지 않아, 저장 데이터가 깨졌으면 테스트가 실패한다.
 */
export async function readGuestTodos(page: Page): Promise<StoredGuestTodo[]> {
  return page.evaluate(() => JSON.parse(localStorage.getItem('guest_todos') ?? '[]'));
}
