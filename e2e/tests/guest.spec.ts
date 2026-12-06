import { test, expect, addTask, addSubtask, taskName } from '../support/task-list';
import { readGuestTodos } from '../support/guest-storage';

test.describe('게스트', () => {
  test('추가한 할일은 새로고침해도 남아 있다', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
    await expect(page.getByText('No tasks yet')).toBeVisible();

    await addTask(page, '장보기');
    await page.reload();

    await expect(taskName(page, '장보기')).toBeVisible();
  });

  test('하위 할일을 추가하고 접었다 펼친 뒤, 부모를 삭제하면 화면에서 함께 사라진다', async ({ page }) => {
    await page.goto('/');
    await addTask(page, '이사 준비');
    await addSubtask(page, '이사 준비', '짐 싸기');

    // 하위 할일을 추가하면 부모가 펼쳐진다
    const toggle = page.getByRole('button', { name: 'Subtasks of 이사 준비', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    await toggle.click();
    await expect(taskName(page, '짐 싸기')).toBeHidden();
    await toggle.click();
    await expect(taskName(page, '짐 싸기')).toBeVisible();

    await page.getByRole('button', { name: 'Delete 이사 준비', exact: true }).click();
    await expect(taskName(page, '이사 준비')).toBeHidden();
    await expect(taskName(page, '짐 싸기')).toBeHidden();
  });

  test('부모를 삭제하면 자식도 저장소에서 지워진다', async ({ page }) => {
    await page.goto('/');
    await addTask(page, '이사 준비');
    await addSubtask(page, '이사 준비', '짐 싸기');

    const before = await readGuestTodos(page);
    const parent = before.find((t) => t.name === '이사 준비')!;
    const child = before.find((t) => t.name === '짐 싸기')!;
    expect(child.parentId).toBe(parent.id);

    await page.getByRole('button', { name: 'Delete 이사 준비', exact: true }).click();
    await expect(taskName(page, '이사 준비')).toBeHidden();

    const after = await readGuestTodos(page);

    // 알려진 버그: 게스트 모드의 삭제는 부모만 지워 자식이 localStorage에 고아로 남는다.
    // 화면에는 안 보이지만 빈 목록 안내도 뜨지 않고, 로그인 후 가져오기를 하면 자식이 루트 할일로 서버에 생긴다.
    // 먼저 지금의 버그 상태(같은 자식 하나가 지워진 부모 ID를 그대로 가리킴)인지 일반 단언으로 확인한다.
    // 다른 이상이면 여기서 일반 실패로 보고되고, 버그를 고치면 여기서 실패해 알려 준다.
    expect(after, '알려진 버그 상태와 다르다. 고쳐졌다면 이 단언과 test.fail을 지운다').toEqual([
      expect.objectContaining({ id: child.id, parentId: parent.id }),
    ]);
    test.fail(true, '알려진 버그: 게스트 삭제 시 자식이 저장소에 고아로 남음');
    expect(after).toEqual([]);
  });
});
