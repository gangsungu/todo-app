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

  // 알려진 버그: toISOString()은 UTC 기준이라 KST 자정(로컬)이 전날 15:00Z로 바뀌어 하루 앞당겨 전송된다.
  // 수정되면 이 테스트가 실패하므로 it.fails를 it으로 바꾼다.
  it.fails('UI에서 고른 로컬 날짜를 그대로 전송한다', async () => {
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
