import { errors, type Page } from '@playwright/test';
import { test, expect, addTask, addSubtask, taskName } from '../support/task-list';
import { deleteAllMemberTodos, fetchMemberTodos, loginAsMember } from '../support/member';

/** 행의 삭제 버튼을 누르고 서버의 DELETE 응답까지 기다린다. */
async function deleteTask(page: Page, name: string) {
  const deleted = page.waitForResponse(
    (res) => res.request().method() === 'DELETE' && res.url().includes('/api/todos/'),
  );
  await page.getByRole('button', { name: `Delete ${name}`, exact: true }).click();
  expect((await deleted).ok()).toBe(true);
}

test.describe('로그인 사용자', () => {
  test.beforeEach(async ({ context, baseURL, request }) => {
    await deleteAllMemberTodos(request);
    await loginAsMember(context, baseURL!);
  });

  test('생성한 할일은 서버에 저장되어 새로고침 후에도 보인다', async ({ page, request }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Logout', exact: true })).toBeVisible();

    await addTask(page, '보고서 작성');
    await page.reload();

    await expect(taskName(page, '보고서 작성')).toBeVisible();
    expect((await fetchMemberTodos(request)).map((t) => t.title)).toEqual(['보고서 작성']);
  });

  test('부모를 완료하면 자식도 완료된다', async ({ page, request }) => {
    await page.goto('/');
    await addTask(page, '릴리스');
    await addSubtask(page, '릴리스', 'QA');
    await addSubtask(page, '릴리스', '배포');

    await taskName(page, '릴리스').click();
    const patched = page.waitForResponse(
      (res) => res.request().method() === 'PATCH' && res.url().includes('/api/todos/'),
    );
    await page.getByRole('combobox').selectOption('completed');
    expect((await patched).ok()).toBe(true);

    const todos = await fetchMemberTodos(request);
    expect(todos).toHaveLength(3);
    expect(todos.every((t) => t.status === 'COMPLETED')).toBe(true);

    await page.reload();
    await page.getByRole('button', { name: 'Subtasks of 릴리스', exact: true }).click();
    await taskName(page, 'QA').click();
    await expect(page.getByRole('combobox')).toHaveValue('completed');
  });

  test('부모를 삭제하면 자식도 서버에서 지워진다', async ({ page, request }) => {
    await page.goto('/');
    await addTask(page, '임시 프로젝트');
    await addSubtask(page, '임시 프로젝트', '임시 작업');

    await deleteTask(page, '임시 프로젝트');

    await expect(taskName(page, '임시 프로젝트')).toBeHidden();
    await expect(taskName(page, '임시 작업')).toBeHidden();
    expect(await fetchMemberTodos(request)).toEqual([]);

    await page.reload();
    await expect(page.getByText('No tasks yet')).toBeVisible();
  });

  test('부모를 삭제하면 새로고침하지 않아도 빈 목록 안내가 보인다', async ({ page }) => {
    await page.goto('/');
    await addTask(page, '임시 프로젝트');
    await addSubtask(page, '임시 프로젝트', '임시 작업');

    await deleteTask(page, '임시 프로젝트');
    await expect(taskName(page, '임시 프로젝트')).toBeHidden();

    // 알려진 버그: 삭제 시 화면 상태에서 부모만 지워 자식이 고아로 남는다(게스트 모드와 같은 원인).
    // 서버는 FK cascade로 자식까지 지우므로 새로고침하면 사라지지만, 그 전까지는 빈 목록 안내가 뜨지 않는다.
    // 먼저 목록이 정상으로 떠 있는지 확인한다. 오류 화면이나 로딩 중이면 여기서 일반 실패로 보고된다.
    await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add task', exact: true })).toBeVisible();
    await expect(page.getByPlaceholder('Task name')).toBeHidden();

    // 그다음 안내가 늦게 뜨는 경우(예: 서버 재조회로 고친 경우)까지 기다리고, 바로 이어서 행 개수를 센다.
    // 시간 초과만 "안내 없음"으로 보고, 다른 오류는 그대로 일반 실패로 던진다.
    // 보이는 안내가 하나라도 있으면 "안내 있음"이다. 숨겨진 같은 문구는 건너뛴다.
    // 안내가 두 번 그려지는 경우 등도 "안내 있음"이 되어 아래 버그 상태 확인에서 일반 실패로 드러난다.
    const emptyShown = await page
      .getByText('No tasks yet')
      .filter({ visible: true })
      .first()
      .waitFor({ state: 'visible', timeout: 5000 })
      .then(
        () => true,
        (e) => {
          if (e instanceof errors.TimeoutError) return false;
          throw e;
        },
      );
    // 기다리는 동안 목록이 사라졌을 수도 있으니, 행을 세기 직전에 목록이 그대로인지 다시 확인한다.
    await expect(page.getByRole('heading', { name: 'Tasks' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add task', exact: true })).toBeVisible();
    const visibleRows = await page.getByRole('button', { name: /^Delete / }).count();

    // TaskList는 할일이 0개이고 추가 폼이 닫혀 있을 때만 안내를 그리고, 행은 루트 할일만 그린다.
    // 그래서 추가 폼이 닫힌 상태에서 행 0개 · 안내 없음이면 남은 할일이 모두 부모를 잃은 고아라는 뜻이다.
    // 먼저 지금의 버그 상태인지 일반 단언으로 확인한다.
    // 다른 이상이면 여기서 일반 실패로 보고되고, 버그를 고치면 여기서 실패해 알려 준다.
    expect(
      { visibleRows, emptyShown },
      '알려진 버그 상태와 다르다. 고쳐졌다면 이 단언과 test.fail을 지운다',
    ).toEqual({ visibleRows: 0, emptyShown: false });
    test.fail(true, '알려진 버그: 삭제 시 자식이 화면 상태에 고아로 남음');
    expect(emptyShown, '삭제 직후 빈 목록 안내가 보여야 한다').toBe(true);
  });

  test('로그아웃하면 게스트 화면으로 바뀌고 인증 쿠키가 모두 지워진다', async ({ page, context }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Logout', exact: true }).click();

    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    const names = (await context.cookies()).map((c) => c.name);
    expect(names).not.toContain('access_token');
    expect(names).not.toContain('refresh_token');
  });

  test('고른 기간이 하루 밀리지 않고 저장된다', async ({ page, request }) => {
    await page.goto('/');
    await addTask(page, '날짜 확인', { start: '2026-12-10', end: '2026-12-12' });

    const todos = await fetchMemberTodos(request);
    expect(todos).toHaveLength(1);
    const saved = { start: todos[0].startDate, end: todos[0].endDate };

    // 알려진 버그: toISOString()의 UTC 변환 때문에 KST에서 날짜가 하루 앞당겨 저장된다.
    // todo-web 단위 테스트(use-todos.test.ts)에도 it.fails로 기록되어 있다.
    // 먼저 지금의 버그 상태(정확히 하루씩 앞당겨짐)인지 일반 단언으로 확인한다.
    // null 등 다른 값이면 여기서 일반 실패로 보고되고, 버그를 고치면 여기서 실패해 알려 준다.
    expect(saved, '알려진 버그 상태와 다르다. 고쳐졌다면 이 단언과 test.fail을 지운다').toEqual({
      start: '2026-12-09',
      end: '2026-12-11',
    });
    test.fail(true, '알려진 버그: KST에서 날짜가 하루 앞당겨 저장됨');
    expect(saved).toEqual({ start: '2026-12-10', end: '2026-12-12' });
  });
});
