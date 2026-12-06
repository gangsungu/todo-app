import { test, expect, addTask, addSubtask, taskName } from '../support/task-list';
import { deleteAllMemberTodos, fetchMemberTodos, loginAsMember } from '../support/member';
import { readGuestTodos } from '../support/guest-storage';

const BANNER = '이전에 작성한 작업을 현재 계정으로 가져올까요?';

test.describe('게스트 데이터 가져오기', () => {
  test.beforeEach(async ({ request }) => {
    await deleteAllMemberTodos(request);
  });

  test('게스트로 작성한 할일을 로그인 후 계층 그대로 가져온다', async ({ page, context, baseURL, request }) => {
    await page.goto('/');
    await addTask(page, '여행 계획');
    await addSubtask(page, '여행 계획', '숙소 예약');

    // 가져오기 후 지워졌는지 확인할 저장소 키에, 먼저 방금 만든 할일이 들어 있는지 확인한다.
    const stored = await readGuestTodos(page);
    expect(stored.map((t) => t.name).sort()).toEqual(['숙소 예약', '여행 계획'].sort());

    await loginAsMember(context, baseURL!);
    await page.reload();

    await expect(page.getByText(BANNER)).toBeVisible();
    await page.getByRole('button', { name: '가져오기', exact: true }).click();
    await expect(page.getByText(BANNER)).toBeHidden();

    const todos = await fetchMemberTodos(request);
    const parent = todos.find((t) => t.title === '여행 계획');
    const child = todos.find((t) => t.title === '숙소 예약');
    expect(todos).toHaveLength(2);
    expect(parent?.parentId).toBeNull();
    expect(child?.parentId).toBe(parent?.id);
    expect(await readGuestTodos(page)).toEqual([]);

    await page.getByRole('button', { name: 'Subtasks of 여행 계획', exact: true }).click();
    await expect(taskName(page, '숙소 예약')).toBeVisible();
  });
});
