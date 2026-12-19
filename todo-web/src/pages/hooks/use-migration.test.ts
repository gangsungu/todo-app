import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { bulkCreateTodos, type TodoApiResponse } from '@/features/todos/todo.api';
import { useMigration } from './use-migration';
import { canResumeMigration, hasGuestTasks, isMigrationLocked, isMigrationLockedBy, loadGuestTasks, saveGuestTasks, setMigrationLock } from './guest-storage';
import { makeTask } from '@/test/factories';

vi.mock('@/features/todos/todo.api', () => ({ bulkCreateTodos: vi.fn() }));

const bulkCreateMock = vi.mocked(bulkCreateTodos);

const EMAIL = 'a@example.com';

function renderMigration(email: string | null = EMAIL) {
  const onComplete = vi.fn();
  const hook = renderHook(() => useMigration(onComplete, email));
  return { ...hook, onComplete };
}

// 브라우저의 Web Locks처럼 같은 이름의 요청을 하나씩 차례로 실행한다(jsdom에는 없다).
function stubWebLocks() {
  let queue: Promise<void> = Promise.resolve();
  const request = vi.fn((_name: string, callback: () => Promise<void>) => {
    const run = queue.then(() => callback());
    queue = run.catch(() => {});
    return run;
  });
  Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
  return request;
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'locks');
});

function sentItems() {
  return bulkCreateMock.mock.calls.flatMap(([items]) => items);
}

describe('useMigration', () => {
  it('게스트 태스크가 없으면 보내지 않고 완료로 처리한다', async () => {
    // 다른 탭이 먼저 가져오기를 끝낸 경우다. 배너를 닫고 목록을 다시 읽어야 한다.
    const { result, onComplete } = renderMigration();

    await act(() => result.current.migrate());

    expect(bulkCreateMock).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledOnce();
    expect(isMigrationLocked()).toBe(false);
  });

  it('보낼 태스크가 없으면 앞선 실패가 남긴 잠금도 푼다', async () => {
    // 실패한 뒤 다른 게스트 탭에서 남은 할일을 모두 지우고 다시 시도한 경우다.
    setMigrationLock(EMAIL, ['a']);
    const { result, onComplete } = renderMigration();

    await act(() => result.current.migrate());

    expect(bulkCreateMock).not.toHaveBeenCalled();
    expect(isMigrationLocked()).toBe(false);
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it('로그인한 계정을 모르면 아무것도 하지 않는다', async () => {
    saveGuestTasks([makeTask({ id: 'a' })]);
    const { result, onComplete } = renderMigration(null);

    await act(() => result.current.migrate());

    expect(bulkCreateMock).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    expect(isMigrationLocked()).toBe(false);
  });

  it('게스트 태스크를 벌크 생성 요청 형식으로 변환한다', async () => {
    bulkCreateMock.mockResolvedValue([]);
    saveGuestTasks([
      makeTask({ id: 'p', name: '부모', status: 'in-progress', progress: 50, color: '#3b82f6' }),
      makeTask({ id: 'c', name: '자식', parentId: 'p', status: 'completed', progress: 100, weight: 30 }),
    ]);
    const { result } = renderMigration();

    await act(() => result.current.migrate());

    expect(sentItems()).toEqual([
      expect.objectContaining({
        clientTempId: 'p',
        parentClientTempId: null,
        title: '부모',
        sortOrder: 0,
        status: 'IN_PROGRESS',
        progress: 50,
        color: '#3b82f6',
        weight: null,
      }),
      expect.objectContaining({
        clientTempId: 'c',
        parentClientTempId: 'p',
        title: '자식',
        sortOrder: 0,
        status: 'COMPLETED',
        progress: 100,
        weight: 30,
      }),
    ]);
  });

  it('저장 순서와 관계없이 부모를 자식보다 먼저 전송한다', async () => {
    bulkCreateMock.mockResolvedValue([]);
    saveGuestTasks([
      makeTask({ id: 'grandchild', parentId: 'child' }),
      makeTask({ id: 'child', parentId: 'root' }),
      makeTask({ id: 'root' }),
    ]);
    const { result } = renderMigration();

    await act(() => result.current.migrate());

    expect(sentItems().map(i => i.clientTempId)).toEqual(['root', 'child', 'grandchild']);
  });

  it('sortOrder는 원래 배열에서 같은 부모를 가진 형제 사이의 순서로 매긴다', async () => {
    bulkCreateMock.mockResolvedValue([]);
    saveGuestTasks([
      makeTask({ id: 'a' }),
      makeTask({ id: 'a-1', parentId: 'a' }),
      makeTask({ id: 'b' }),
      makeTask({ id: 'a-2', parentId: 'a' }),
    ]);
    const { result } = renderMigration();

    await act(() => result.current.migrate());

    const sortOrders = Object.fromEntries(sentItems().map(i => [i.clientTempId, i.sortOrder]));
    expect(sortOrders).toEqual({ a: 0, b: 1, 'a-1': 0, 'a-2': 1 });
  });

  it('서버 검증을 통과하지 못할 태스크는 전송하지 않는다', async () => {
    bulkCreateMock.mockResolvedValue([]);
    saveGuestTasks([
      makeTask({ id: 'valid' }),
      makeTask({ id: 'blank-name', name: '   ' }),
      makeTask({ id: 'long-name', name: 'x'.repeat(201) }),
      makeTask({
        id: 'reversed-dates',
        startDate: new Date('2026-12-10T00:00:00'),
        endDate: new Date('2026-12-01T00:00:00'),
      }),
      makeTask({ id: 'progress-over', progress: 101 }),
      makeTask({ id: 'weight-over', weight: 101 }),
      makeTask({ id: 'weight-negative', weight: -1 }),
    ]);
    const { result } = renderMigration();

    await act(() => result.current.migrate());

    expect(sentItems().map(i => i.clientTempId)).toEqual(['valid']);
  });

  it('50개 단위로 나누어 순차 전송한다', async () => {
    bulkCreateMock.mockResolvedValue([]);
    saveGuestTasks(Array.from({ length: 120 }, (_, i) => makeTask({ id: `t${i}` })));
    const { result } = renderMigration();

    await act(() => result.current.migrate());

    expect(bulkCreateMock.mock.calls.map(([items]) => items.length)).toEqual([50, 50, 20]);
  });

  it('성공하면 게스트 데이터와 잠금을 지우고 onComplete를 호출한다', async () => {
    bulkCreateMock.mockResolvedValue([]);
    saveGuestTasks([makeTask({ id: 'a' })]);
    const { result, onComplete } = renderMigration();

    await act(() => result.current.migrate());

    expect(hasGuestTasks()).toBe(false);
    expect(isMigrationLocked()).toBe(false);
    expect(onComplete).toHaveBeenCalledOnce();
    expect(result.current.isMigrating).toBe(false);
  });

  it('전송 중에는 isMigrating이 true이고 잠금이 걸려 있다', async () => {
    let resolve!: (value: TodoApiResponse[]) => void;
    bulkCreateMock.mockReturnValue(new Promise(r => { resolve = r; }));
    saveGuestTasks([makeTask({ id: 'a' })]);
    const { result } = renderMigration();

    let pending!: Promise<void>;
    act(() => { pending = result.current.migrate(); });

    expect(result.current.isMigrating).toBe(true);
    expect(isMigrationLockedBy(EMAIL)).toBe(true);

    await act(async () => {
      resolve([]);
      await pending;
    });
    expect(result.current.isMigrating).toBe(false);
  });

  it('실패하면 오류를 알리고, 게스트 데이터와 이 계정의 잠금을 유지해 다시 시도할 수 있게 한다', async () => {
    bulkCreateMock.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('network'));
    const guestTasks = Array.from({ length: 60 }, (_, i) => makeTask({ id: `t${i}` }));
    saveGuestTasks(guestTasks);
    const { result, onComplete } = renderMigration();

    await act(() => result.current.migrate());

    // 첫 청크는 이미 서버에 저장됐지만, 재시도 시 서버가 clientTempId로 중복을 걸러낸다.
    expect(bulkCreateMock).toHaveBeenCalledTimes(2);
    expect(loadGuestTasks()).toHaveLength(60);
    expect(isMigrationLockedBy(EMAIL)).toBe(true);
    // 보내려던 60개가 모두 잠금에 기록돼, 이미 보낸 첫 청크까지 포함해 묻지 않고 이어 갈 수 있다.
    expect(canResumeMigration(EMAIL)).toBe(true);
    saveGuestTasks([...loadGuestTasks(), makeTask({ id: 'added' })]);
    expect(canResumeMigration(EMAIL)).toBe(false);
    expect(result.current.error).toBe('서버에 연결하지 못했습니다.');
    expect(onComplete).not.toHaveBeenCalled();
    expect(result.current.isMigrating).toBe(false);
  });

  it('실패한 뒤 다시 시도해 성공하면 오류를 지우고 완료한다', async () => {
    bulkCreateMock.mockRejectedValueOnce(new Error('network')).mockResolvedValue([]);
    saveGuestTasks([makeTask({ id: 'a' })]);
    const { result, onComplete } = renderMigration();

    await act(() => result.current.migrate());
    expect(result.current.error).not.toBeNull();

    await act(() => result.current.migrate());

    expect(sentItems().map(i => i.clientTempId)).toEqual(['a', 'a']);
    expect(result.current.error).toBeNull();
    expect(hasGuestTasks()).toBe(false);
    expect(isMigrationLocked()).toBe(false);
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it('다른 계정이 남은 데이터를 가져오다 실패하면 잠금은 그 계정의 것이 된다', async () => {
    // A의 가져오기가 실패한 뒤 B가 로그인해 배너에서 직접 가져오기를 누른 경우다.
    setMigrationLock('previous@example.com', ['a']);
    bulkCreateMock.mockRejectedValue(new Error('network'));
    saveGuestTasks([makeTask({ id: 'a' })]);
    const { result } = renderMigration();

    await act(() => result.current.migrate());

    expect(isMigrationLockedBy(EMAIL)).toBe(true);
    expect(isMigrationLockedBy('previous@example.com')).toBe(false);
  });

  it('전송 중 401이 나면 게스트 데이터를 지우지 않는다', async () => {
    // 실제 apiFetch를 거쳐, 401에서 로그인 페이지로 이동하는 동안 migrate()가 성공으로 끝나지 않는지 확인한다.
    const actual = await vi.importActual<typeof import('@/features/todos/todo.api')>('@/features/todos/todo.api');
    bulkCreateMock.mockImplementation(actual.bulkCreateTodos);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('', { status: 401 })));
    const location = { href: '/' };
    vi.stubGlobal('location', location);
    saveGuestTasks([makeTask({ id: 'a' })]);
    const { result, onComplete } = renderMigration();

    await act(() => result.current.migrate());

    expect(location.href).toBe('/login');
    expect(loadGuestTasks().map(t => t.id)).toEqual(['a']);
    expect(result.current.error).toBe('API 401');
    // 같은 계정으로 다시 로그인하면 이어서 가져온다.
    expect(isMigrationLockedBy(EMAIL)).toBe(true);
    expect(onComplete).not.toHaveBeenCalled();
  });

  it('여러 탭이 동시에 가져오면 한 탭씩 실행해 같은 할일을 두 번 보내지 않는다', async () => {
    const request = stubWebLocks();
    bulkCreateMock.mockResolvedValue([]);
    saveGuestTasks([makeTask({ id: 'a' })]);
    const tab1 = renderMigration();
    const tab2 = renderMigration();

    await act(() => Promise.all([tab1.result.current.migrate(), tab2.result.current.migrate()]));

    expect(request).toHaveBeenCalledTimes(2);
    // 이름이 다르면 실제 브라우저에서는 서로 기다리지 않는다.
    expect(request.mock.calls[0][0]).toBe(request.mock.calls[1][0]);
    expect(sentItems().map(i => i.clientTempId)).toEqual(['a']);
    // 나중에 실행된 탭은 보낼 것이 없지만 완료로 처리해 배너를 닫는다.
    expect(tab1.onComplete).toHaveBeenCalledOnce();
    expect(tab2.onComplete).toHaveBeenCalledOnce();
  });

  it('자동 재개를 기다리는 동안 다른 탭이 끝내고 새 태스크가 생기면, 묻지 않고 보내지 않는다', async () => {
    // 회원 탭 두 개가 함께 자동 재개하는 동안 게스트로 남은 탭이 태스크를 추가한 경우다.
    stubWebLocks();
    saveGuestTasks([makeTask({ id: 'a' })]);
    setMigrationLock(EMAIL, ['a']);
    bulkCreateMock.mockImplementation(async () => {
      saveGuestTasks([...loadGuestTasks(), makeTask({ id: 'added' })]);
      return [];
    });
    const tab1 = renderMigration();
    const tab2 = renderMigration();

    await act(() => Promise.all([tab1.result.current.migrate('resume'), tab2.result.current.migrate('resume')]));

    expect(sentItems().map(i => i.clientTempId)).toEqual(['a']);
    expect(loadGuestTasks().map(t => t.id)).toEqual(['added']);
    // 보내지 않은 탭도 완료로 처리해, 남은 태스크는 배너로 묻게 한다.
    expect(tab1.onComplete).toHaveBeenCalledOnce();
    expect(tab2.onComplete).toHaveBeenCalledOnce();
    expect(tab2.result.current.error).toBeNull();
  });

  it('자동 재개는 잠금에 기록하지 않은 태스크가 있으면 보내지 않고 잠금도 그대로 둔다', async () => {
    saveGuestTasks([makeTask({ id: 'a' }), makeTask({ id: 'added' })]);
    setMigrationLock(EMAIL, ['a']);
    const { result, onComplete } = renderMigration();

    await act(() => result.current.migrate('resume'));

    expect(bulkCreateMock).not.toHaveBeenCalled();
    expect(onComplete).toHaveBeenCalledOnce();
    // 잠금의 계정뿐 아니라 기록한 태스크도 그대로여야, 다음에도 추가된 태스크를 묻는다.
    expect(isMigrationLockedBy(EMAIL)).toBe(true);
    expect(canResumeMigration(EMAIL)).toBe(false);
    saveGuestTasks(loadGuestTasks().filter(t => t.id !== 'added'));
    expect(canResumeMigration(EMAIL)).toBe(true);
  });

  it('전송하는 동안 다른 탭이 추가한 태스크는 지우지 않는다', async () => {
    saveGuestTasks([makeTask({ id: 'a' })]);
    bulkCreateMock.mockImplementation(async () => {
      // 게스트로 남은 다른 탭이 저장소에 태스크를 추가한다.
      saveGuestTasks([...loadGuestTasks(), makeTask({ id: 'b' })]);
      return [];
    });
    const { result, onComplete } = renderMigration();

    await act(() => result.current.migrate());

    expect(sentItems().map(i => i.clientTempId)).toEqual(['a']);
    expect(loadGuestTasks().map(t => t.id)).toEqual(['b']);
    expect(isMigrationLocked()).toBe(false);
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it('전송하는 동안 보낸 부모 아래에 추가한 자식은 다음 가져오기에서 그 부모를 가리킨다', async () => {
    saveGuestTasks([makeTask({ id: 'p' })]);
    bulkCreateMock
      .mockImplementationOnce(async () => {
        // 게스트로 남은 다른 탭이 방금 보낸 부모 아래에 자식을 추가한다.
        saveGuestTasks([...loadGuestTasks(), makeTask({ id: 'c', parentId: 'p' })]);
        return [];
      })
      .mockResolvedValue([]);
    const { result } = renderMigration();

    await act(() => result.current.migrate());
    expect(loadGuestTasks().map(t => t.id)).toEqual(['c']);

    await act(() => result.current.migrate());

    // 부모는 이미 서버에 있으므로 서버가 parentClientTempId로 찾아 연결한다(TodoControllerIntegrationTest 참고).
    expect(bulkCreateMock.mock.calls[1][0]).toEqual([
      expect.objectContaining({ clientTempId: 'c', parentClientTempId: 'p' }),
    ]);
    expect(hasGuestTasks()).toBe(false);
  });

  // KST 자정(로컬)은 UTC로 전날 15:00이므로, UTC로 자르면 하루 앞당겨진다.
  it('UI에서 고른 로컬 날짜를 그대로 전송한다', async () => {
    bulkCreateMock.mockResolvedValue([]);
    saveGuestTasks([
      makeTask({
        id: 'a',
        startDate: new Date('2026-12-05T00:00:00'),
        endDate: new Date('2026-12-12T00:00:00'),
      }),
    ]);
    const { result } = renderMigration();

    await act(() => result.current.migrate());

    expect(sentItems()[0]).toMatchObject({ startDate: '2026-12-05', endDate: '2026-12-12' });
  });
});
