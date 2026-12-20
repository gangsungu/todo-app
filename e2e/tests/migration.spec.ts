import type { BrowserContext, Page, Route } from '@playwright/test';
import { test, expect, addTask, addSubtask, taskName } from '../support/task-list';
import { deleteAllMemberTodos, fetchMemberTodos, loginAsMember, MEMBER_EMAIL } from '../support/member';
import { changeMigrationLockOwner, readGuestTodos } from '../support/guest-storage';

const BANNER = '이전에 작성한 작업을 현재 계정으로 가져올까요?';
const FAILED = '가져오기에 실패했습니다: 서버 오류';

function failWithServerError(route: Route) {
  return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: '서버 오류' }) });
}

/**
 * 게스트 할일을 만들고 로그인해 배너에서 가져오기를 누른다.
 * bulk 요청이 실패하도록 route를 먼저 걸어 두면, 앱이 이 계정의 가져오기 잠금을 남긴다.
 */
async function startImportAsMember(page: Page, context: BrowserContext, baseURL: string, title: string) {
  await page.goto('/');
  await addTask(page, title);
  await loginAsMember(context, baseURL);
  await page.reload();
  await page.getByRole('button', { name: '가져오기', exact: true }).click();
}

/**
 * 같은 브라우저에 탭을 하나 더 열어 게스트 화면이 뜰 때까지 기다린다. 로그인 전에 연다.
 * 이 탭은 새로고침할 때까지 게스트 화면과 그때 읽은 목록을 들고 있다.
 */
async function openGuestTab(context: BrowserContext, visibleTask: string): Promise<Page> {
  const tab = await context.newPage();
  await tab.goto('/');
  await expect(taskName(tab, visibleTask)).toBeVisible();
  return tab;
}

/** 할일을 완료로 바꿔 목록을 다시 읽게 하고(useTodos의 load), 다시 읽은 응답을 기다린다. */
async function completeAndWaitForReload(page: Page, name: string) {
  await taskName(page, name).click();
  const reloaded = page.waitForResponse(
    (res) => res.request().method() === 'GET' && new URL(res.url()).pathname === '/api/todos',
  );
  await page.getByRole('combobox').selectOption('completed');
  await reloaded;
}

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

  test('가져오기에 실패한 뒤 같은 계정으로 다시 열면 배너 없이 이어서 가져온다', async ({ page, context, baseURL, request }) => {
    await page.route('**/api/todos/bulk', failWithServerError, { times: 1 });
    await startImportAsMember(page, context, baseURL!, '이어서 가져올 할일');
    await expect(page.getByText(FAILED)).toBeVisible();

    await page.reload();

    await expect(taskName(page, '이어서 가져올 할일')).toBeVisible();
    await expect(page.getByText(BANNER)).toBeHidden();
    expect((await fetchMemberTodos(request)).map((t) => t.title)).toEqual(['이어서 가져올 할일']);
    expect(await readGuestTodos(page)).toEqual([]);
  });

  test('다른 계정이 시작한 가져오기는 이어 가지 않고 배너로 확인한다', async ({ page, context, baseURL, request }) => {
    await page.route('**/api/todos/bulk', failWithServerError, { times: 1 });
    await startImportAsMember(page, context, baseURL!, '다른 사람의 할일');
    await expect(page.getByText(FAILED)).toBeVisible();
    await changeMigrationLockOwner(page, MEMBER_EMAIL, 'someone-else@example.com');

    await page.reload();

    await expect(page.getByText(BANNER)).toBeVisible();
    expect(await fetchMemberTodos(request)).toEqual([]);
    expect((await readGuestTodos(page)).map((t) => t.name)).toEqual(['다른 사람의 할일']);
  });

  test('가져오기에 실패하고 로그아웃한 뒤 게스트로 추가한 할일이 있으면, 다시 로그인해도 묻지 않고 보내지 않는다', async ({ page, context, baseURL, request }) => {
    // 공용 브라우저에서 로그아웃한 뒤 다른 사람이 게스트로 할일을 만든 경우다.
    let bulkCalls = 0;
    await page.route('**/api/todos/bulk', (route) => {
      bulkCalls += 1;
      return failWithServerError(route);
    });
    await startImportAsMember(page, context, baseURL!, '실패한 할일');
    await expect(page.getByText(FAILED)).toBeVisible();

    await context.clearCookies();
    await page.reload();
    await addTask(page, '다른 사람이 만든 할일');
    await loginAsMember(context, baseURL!);
    await page.reload();

    await expect(page.getByText(BANNER)).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(bulkCalls).toBe(1);
    await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeVisible();
    expect(await fetchMemberTodos(request)).toEqual([]);
    expect((await readGuestTodos(page)).map((t) => t.name).sort()).toEqual(['다른 사람이 만든 할일', '실패한 할일'].sort());
  });

  test('가져오기에 실패하면 오류를 보이고, 다시 시도하면 가져온다', async ({ page, context, baseURL, request }) => {
    await page.route('**/api/todos/bulk', failWithServerError, { times: 1 });
    await startImportAsMember(page, context, baseURL!, '다시 시도할 할일');

    await expect(page.getByText(FAILED)).toBeVisible();
    expect(await readGuestTodos(page)).toHaveLength(1);

    await page.getByRole('button', { name: '다시 시도', exact: true }).click();

    await expect(page.getByText(FAILED)).toBeHidden();
    await expect(taskName(page, '다시 시도할 할일')).toBeVisible();
    expect((await fetchMemberTodos(request)).map((t) => t.title)).toEqual(['다시 시도할 할일']);
    expect(await readGuestTodos(page)).toEqual([]);
  });

  test('자동으로 이어 가다 실패한 뒤 다시 시도하면, 보내는 동안 배너를 유지하고 건너뛸 수 없다', async ({ page, context, baseURL, request }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    let bulkCalls = 0;
    await page.route('**/api/todos/bulk', async (route) => {
      bulkCalls += 1;
      // 배너에서 시작한 요청과, 다시 열었을 때 자동으로 이어 간 요청은 실패시킨다.
      if (bulkCalls <= 2) return failWithServerError(route);
      // 다시 시도한 요청은 진행 중 화면을 확인할 때까지 붙잡아 둔다.
      await held;
      await route.continue();
    });
    await startImportAsMember(page, context, baseURL!, '자동으로 이어 갈 할일');
    await expect(page.getByText(FAILED)).toBeVisible();

    await page.reload();

    await expect(page.getByText(FAILED)).toBeVisible();
    await expect.poll(() => bulkCalls).toBe(2);
    await page.getByRole('button', { name: '다시 시도', exact: true }).click();
    await expect(page.getByRole('button', { name: '가져오는 중...', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '건너뛰기', exact: true })).toBeDisabled();

    release();
    await expect(taskName(page, '자동으로 이어 갈 할일')).toBeVisible();
    await expect(page.getByRole('button', { name: '가져오는 중...', exact: true })).toBeHidden();
    expect((await fetchMemberTodos(request)).map((t) => t.title)).toEqual(['자동으로 이어 갈 할일']);
  });

  test('실패 배너에서 건너뛰면 목록을 다시 읽거나 새로고침해도 가져오기를 다시 시작하지 않는다', async ({ page, context, baseURL }) => {
    let bulkCalls = 0;
    await page.route('**/api/todos/bulk', (route) => {
      bulkCalls += 1;
      return failWithServerError(route);
    });
    await startImportAsMember(page, context, baseURL!, '건너뛸 할일');
    await expect(page.getByText(FAILED)).toBeVisible();
    await page.reload();
    await expect(page.getByText(FAILED)).toBeVisible();
    await expect.poll(() => bulkCalls).toBe(2);
    await page.getByRole('button', { name: '건너뛰기', exact: true }).click();

    await addTask(page, '완료할 할일');
    await completeAndWaitForReload(page, '완료할 할일');
    await expect(taskName(page, '완료할 할일')).toBeVisible();
    // 다시 읽은 뒤 가져오기가 시작됐다면 bulk 요청이 이 사이에 나간다.
    await page.waitForLoadState('networkidle');

    expect(bulkCalls).toBe(2);
    await expect(page.getByText(FAILED)).toBeHidden();
    await expect(page.getByText(BANNER)).toBeHidden();
    // 건너뛰기는 묻기만 멈춘다. 게스트 원본은 남아 있어야 한다.
    expect((await readGuestTodos(page)).map((t) => t.name)).toEqual(['건너뛸 할일']);

    // 새로고침하면 자동으로 이어 가지 않고, 가져올지 다시 묻는다.
    await page.reload();
    await expect(page.getByText(BANNER)).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(bulkCalls).toBe(2);
    await expect(page.getByRole('button', { name: '가져오기', exact: true })).toBeVisible();
    expect((await readGuestTodos(page)).map((t) => t.name)).toEqual(['건너뛸 할일']);
  });

  test('가져오는 동안 게스트로 남은 탭이 추가한 할일은 끝난 뒤 다시 묻는다', async ({ page, context, baseURL, request }) => {
    let markSent!: () => void;
    const sent = new Promise<void>((resolve) => { markSent = resolve; });
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/api/todos/bulk', async (route) => {
      markSent();
      await held;
      await route.continue();
    }, { times: 1 });

    await page.goto('/');
    await addTask(page, '먼저 가져올 할일');
    const guestTab = await openGuestTab(context, '먼저 가져올 할일');
    await loginAsMember(context, baseURL!);
    await page.reload();
    await page.getByRole('button', { name: '가져오기', exact: true }).click();

    // 보내는 요청을 붙잡아 둔 동안 게스트 탭에서 할일을 추가한다.
    await sent;
    await addTask(guestTab, '나중에 가져올 할일');
    release();

    await expect(taskName(page, '먼저 가져올 할일')).toBeVisible();
    await expect(page.getByText(BANNER)).toBeVisible();
    expect((await readGuestTodos(page)).map((t) => t.name)).toEqual(['나중에 가져올 할일']);

    await page.getByRole('button', { name: '가져오기', exact: true }).click();

    await expect(taskName(page, '나중에 가져올 할일')).toBeVisible();
    await expect(page.getByText(BANNER)).toBeHidden();
    expect((await fetchMemberTodos(request)).map((t) => t.title).sort()).toEqual(['나중에 가져올 할일', '먼저 가져올 할일'].sort());
    expect(await readGuestTodos(page)).toEqual([]);
  });

  test('모두 가져온 뒤 게스트로 남은 탭이 추가한 할일은 목록을 다시 읽을 때 묻는다', async ({ page, context, baseURL, request }) => {
    await page.goto('/');
    await addTask(page, '먼저 가져온 할일');
    const guestTab = await openGuestTab(context, '먼저 가져온 할일');
    await loginAsMember(context, baseURL!);
    await page.reload();
    await page.getByRole('button', { name: '가져오기', exact: true }).click();
    await expect(taskName(page, '먼저 가져온 할일')).toBeVisible();
    await expect(page.getByText(BANNER)).toBeHidden();
    expect(await readGuestTodos(page)).toEqual([]);

    // 게스트 탭은 메모리의 목록 전체를 저장하므로, 이미 가져간 할일도 저장소에 되살아난다(초안 28).
    await addTask(guestTab, '나중에 추가한 할일');
    expect((await readGuestTodos(page)).map((t) => t.name).sort()).toEqual(['나중에 추가한 할일', '먼저 가져온 할일'].sort());
    await completeAndWaitForReload(page, '먼저 가져온 할일');

    await expect(page.getByText(BANNER)).toBeVisible();
    await page.getByRole('button', { name: '가져오기', exact: true }).click();
    await expect(taskName(page, '나중에 추가한 할일')).toBeVisible();
    await expect(page.getByText(BANNER)).toBeHidden();
    // 되살아난 할일은 서버가 clientTempId로 걸러 다시 저장하지 않는다.
    const todos = await fetchMemberTodos(request);
    expect(todos.map((t) => t.title).sort()).toEqual(['나중에 추가한 할일', '먼저 가져온 할일'].sort());
    // 게스트 사본은 미완료지만, 서버에서 완료한 상태를 덮어쓰지 않는다.
    expect(todos.find((t) => t.title === '먼저 가져온 할일')?.status).toBe('COMPLETED');
    expect(await readGuestTodos(page)).toEqual([]);
  });
});
