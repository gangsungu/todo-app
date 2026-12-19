import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { bulkCreateTodos, type TodoApiResponse } from '@/features/todos/todo.api';
import { useMigration } from './use-migration';
import { hasGuestTasks, isMigrationLocked, loadGuestTasks, saveGuestTasks } from './guest-storage';
import { makeTask } from '@/test/factories';

vi.mock('@/features/todos/todo.api', () => ({ bulkCreateTodos: vi.fn() }));

const bulkCreateMock = vi.mocked(bulkCreateTodos);

function renderMigration() {
  const onComplete = vi.fn();
  const hook = renderHook(() => useMigration(onComplete));
  return { ...hook, onComplete };
}

function sentItems() {
  return bulkCreateMock.mock.calls.flatMap(([items]) => items);
}

describe('useMigration', () => {
  it('게스트 태스크가 없으면 아무것도 하지 않는다', async () => {
    const { result, onComplete } = renderMigration();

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
    expect(isMigrationLocked()).toBe(true);

    await act(async () => {
      resolve([]);
      await pending;
    });
    expect(result.current.isMigrating).toBe(false);
  });

  it('실패하면 게스트 데이터와 잠금을 유지해 다음 로그인 때 재시도할 수 있게 한다', async () => {
    bulkCreateMock.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('network'));
    const guestTasks = Array.from({ length: 60 }, (_, i) => makeTask({ id: `t${i}` }));
    saveGuestTasks(guestTasks);
    const { result, onComplete } = renderMigration();

    await act(async () => {
      await expect(result.current.migrate()).rejects.toThrow('network');
    });

    // 첫 청크는 이미 서버에 저장됐지만, 재시도 시 서버가 clientTempId로 중복을 걸러낸다.
    expect(bulkCreateMock).toHaveBeenCalledTimes(2);
    expect(loadGuestTasks()).toHaveLength(60);
    expect(isMigrationLocked()).toBe(true);
    expect(onComplete).not.toHaveBeenCalled();
    expect(result.current.isMigrating).toBe(false);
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

    await act(async () => {
      await expect(result.current.migrate()).rejects.toMatchObject({ status: 401 });
    });

    expect(location.href).toBe('/login');
    expect(loadGuestTasks().map(t => t.id)).toEqual(['a']);
    expect(onComplete).not.toHaveBeenCalled();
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
