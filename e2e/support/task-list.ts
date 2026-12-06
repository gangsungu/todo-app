import { test as base, expect, type Page } from '@playwright/test';

// 기본 화면은 Timeline(간트)이다. 시나리오는 Tasks(목록) 화면에서 시작한다.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.addInitScript(() => localStorage.setItem('viewMode', 'list'));
    await use(page);
  },
});

export { expect };

export function taskName(page: Page, name: string) {
  return page.getByText(name, { exact: true });
}

/** 헤더의 + 버튼으로 루트 할일을 추가한다. 기간은 기본값(오늘부터 7일)을 쓴다. */
export async function addTask(page: Page, name: string, dates?: { start: string; end: string }) {
  await page.getByRole('button', { name: 'Add task', exact: true }).click();
  const input = page.getByPlaceholder('Task name');
  await input.fill(name);
  if (dates) {
    const [start, end] = await page.locator('input[type="date"]').all();
    await start.fill(dates.start);
    await end.fill(dates.end);
  }
  await input.press('Enter');
  await expect(taskName(page, name)).toBeVisible();
}

/** 행의 + 버튼으로 하위 할일을 추가한다. 가중치는 화면이 제안한 값을 쓴다. */
export async function addSubtask(page: Page, parent: string, name: string) {
  await page.getByRole('button', { name: `Add subtask to ${parent}`, exact: true }).click();
  const input = page.getByPlaceholder('Task name');
  await input.fill(name);
  await input.press('Enter');
  await expect(taskName(page, name)).toBeVisible();
}
