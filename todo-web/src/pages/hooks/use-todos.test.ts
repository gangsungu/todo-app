import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  createTodo,
  deleteTodo,
  fetchTodos,
  updateTodo,
  updateWeights,
  type TodoApiResponse,
} from '@/features/todos/todo.api';
import { checkAuth } from '@/features/auth/auth.api';
import { ApiError } from '@/lib/api';
import { useTodos } from './use-todos';
import { isMigrationLocked, loadGuestTasks, saveGuestTasks, setMigrationLock } from './guest-storage';
import { makeTask, makeTodoResponse } from '@/test/factories';
import type { Task } from '../types';

vi.mock('@/features/todos/todo.api', () => ({
  fetchTodos: vi.fn(),
  createTodo: vi.fn(),
  updateTodo: vi.fn(),
  updateWeights: vi.fn(),
  deleteTodo: vi.fn(),
}));
vi.mock('@/features/auth/auth.api', () => ({ checkAuth: vi.fn() }));

const NOW = new Date('2026-12-05T10:00:00');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

async function renderAuthenticated(todos: TodoApiResponse[]) {
  vi.mocked(checkAuth).mockResolvedValue({ authenticated: true, email: 'user@example.com' });
  vi.mocked(fetchTodos).mockResolvedValue(todos);
  const hook = renderHook(() => useTodos());
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

async function renderGuest(stored: Task[] = []) {
  saveGuestTasks(stored);
  vi.mocked(checkAuth).mockResolvedValue({ authenticated: false });
  const hook = renderHook(() => useTodos());
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

function newTask(overrides: Partial<Omit<Task, 'id'>> = {}): Omit<Task, 'id'> {
  return {
    name: '새 작업',
    startDate: new Date('2026-12-01T00:00:00'),
    endDate: new Date('2026-12-08T00:00:00'),
    progress: 0,
    status: 'todo',
    color: '#4F46E5',
    ...overrides,
  };
}

describe('useTodos', () => {
  describe('초기 로딩', () => {
    it('로그인 사용자는 서버 할일을 화면용 Task로 변환해 불러온다', async () => {
      const { result } = await renderAuthenticated([
        makeTodoResponse({ id: 1, title: '기획', status: 'IN_PROGRESS', progress: 40, color: '#ff0000' }),
        makeTodoResponse({ id: 2, title: '요구사항', status: 'COMPLETED', parentId: 1, weight: 60 }),
        makeTodoResponse({ id: 3, title: '설계', status: 'TODO', parentId: 1, weight: 40 }),
      ]);

      expect(result.current.isGuest).toBe(false);
      expect(result.current.error).toBeNull();
      expect(result.current.tasks).toEqual([
        {
          id: '1',
          name: '기획',
          startDate: new Date('2026-12-01T00:00:00'),
          endDate: new Date('2026-12-08T00:00:00'),
          progress: 40,
          status: 'in-progress',
          color: '#ff0000',
          parentId: undefined,
          weight: undefined,
        },
        expect.objectContaining({ id: '2', status: 'completed', parentId: '1', weight: 60 }),
        expect.objectContaining({ id: '3', status: 'todo', parentId: '1', weight: 40 }),
      ]);
    });

    it('날짜·색상이 비어 있으면 오늘부터 7일간, 기본 색상으로 채운다', async () => {
      const { result } = await renderAuthenticated([
        makeTodoResponse({ id: 1, startDate: null, endDate: null, color: null }),
      ]);

      const [task] = result.current.tasks;
      expect(task.startDate).toEqual(NOW);
      expect(task.endDate).toEqual(new Date('2026-12-12T10:00:00'));
      expect(task.color).toBe('#4F46E5');
    });

    it('비로그인 사용자는 게스트 모드로 전환하고 localStorage의 태스크를 불러온다', async () => {
      const stored = [makeTask({ id: 'g1', name: '게스트 작업' })];

      const { result } = await renderGuest(stored);

      expect(result.current.isGuest).toBe(true);
      expect(result.current.userEmail).toBeNull();
      expect(result.current.tasks).toEqual(stored);
      expect(fetchTodos).not.toHaveBeenCalled();
    });

    it('로그인 사용자의 이메일을 내보내고, 다시 불러올 때 로그인이 풀려 있으면 지운다', async () => {
      // 다른 탭에서 로그아웃한 뒤 이 탭이 목록을 다시 읽는 경우다. 이전 계정으로 가져오기를 하면 안 된다.
      const { result } = await renderAuthenticated([]);
      expect(result.current.userEmail).toBe('user@example.com');

      vi.mocked(checkAuth).mockResolvedValue({ authenticated: false });
      act(() => result.current.refetch());
      await waitFor(() => expect(result.current.isGuest).toBe(true));

      expect(result.current.userEmail).toBeNull();
    });

    it('게스트로 읽은 뒤 다시 불러올 때 로그인돼 있으면 게스트 모드를 끄고, 이후 편집은 서버로 보낸다', async () => {
      // 다른 탭에서 로그아웃했다가 다시 로그인하는 사이 목록을 다시 읽은 경우다. 서버 할일을 게스트 저장소에 쓰면 안 된다.
      const { result } = await renderGuest();
      vi.mocked(checkAuth).mockResolvedValue({ authenticated: true, email: 'user@example.com' });
      vi.mocked(fetchTodos).mockResolvedValue([makeTodoResponse({ id: 1, title: '서버 할일' })]);
      act(() => result.current.refetch());
      await waitFor(() => expect(result.current.isGuest).toBe(false));
      expect(result.current.userEmail).toBe('user@example.com');

      vi.mocked(createTodo).mockResolvedValue(makeTodoResponse({ id: 2, title: '새 할일' }));
      await act(() => result.current.handleAddTask(newTask({ name: '새 할일' })));

      expect(createTodo).toHaveBeenCalledOnce();
      expect(loadGuestTasks()).toEqual([]);
    });

    it('불러오기에 실패하면 error에 메시지를 담는다', async () => {
      vi.mocked(checkAuth).mockRejectedValue(new Error('서버에 연결할 수 없습니다.'));

      const { result } = renderHook(() => useTodos());

      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.error).toBe('서버에 연결할 수 없습니다.');
    });
  });

  describe('게스트 모드', () => {
    it('추가한 태스크에 id를 발급하고 API 없이 localStorage에 저장한다', async () => {
      const { result } = await renderGuest();

      await act(() => result.current.handleAddTask(newTask({ name: '장보기' })));

      expect(result.current.tasks).toHaveLength(1);
      expect(result.current.tasks[0]).toMatchObject({ id: expect.any(String), name: '장보기' });
      expect(loadGuestTasks()).toEqual(result.current.tasks);
      expect(createTodo).not.toHaveBeenCalled();
    });

    it('수정·가중치 변경·삭제를 API 없이 localStorage에 반영한다', async () => {
      const { result } = await renderGuest([
        makeTask({ id: 'a', name: '원래 이름', weight: 50 }),
        makeTask({ id: 'b' }),
      ]);

      await act(() => result.current.handleUpdateTask('a', { name: '바뀐 이름' }));
      await act(() => result.current.handleUpdateWeights([{ id: 'a', weight: 70 }]));
      await act(() => result.current.handleDeleteTask('b'));

      const expected = [expect.objectContaining({ id: 'a', name: '바뀐 이름', weight: 70 })];
      expect(result.current.tasks).toEqual(expected);
      expect(loadGuestTasks()).toEqual(expected);
      expect(updateTodo).not.toHaveBeenCalled();
      expect(updateWeights).not.toHaveBeenCalled();
      expect(deleteTodo).not.toHaveBeenCalled();
    });

    it('마지막 할일을 삭제하면 끝나지 않은 가져오기 잠금도 푼다', async () => {
      // 실패한 가져오기의 잠금이 남으면, 나중에 만든 게스트 할일까지 다음 로그인 때 묻지 않고 보낸다.
      const { result } = await renderGuest([makeTask({ id: 'a' })]);
      setMigrationLock('user@example.com', ['a']);

      await act(() => result.current.handleDeleteTask('a'));

      expect(isMigrationLocked()).toBe(false);
    });
  });

  describe('로그인 모드', () => {
    it('추가 시 백엔드 요청 형식으로 변환해 보내고 응답을 목록에 더한다', async () => {
      const { result } = await renderAuthenticated([makeTodoResponse({ id: 1 })]);
      vi.mocked(createTodo).mockResolvedValue(
        makeTodoResponse({ id: 2, title: '하위 작업', parentId: 1, weight: 30, status: 'IN_PROGRESS' }),
      );

      await act(() =>
        result.current.handleAddTask(
          newTask({ name: '하위 작업', parentId: '1', weight: 30, status: 'in-progress', progress: 10, color: '#000000' }),
        ),
      );

      expect(createTodo).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '하위 작업',
          parentId: 1,
          status: 'IN_PROGRESS',
          progress: 10,
          color: '#000000',
          weight: 30,
        }),
      );
      expect(result.current.tasks.map(t => t.id)).toEqual(['1', '2']);
      expect(result.current.tasks[1]).toMatchObject({ name: '하위 작업', parentId: '1', status: 'in-progress' });
    });

    it('루트 태스크는 parentId와 weight를 null로 보낸다', async () => {
      const { result } = await renderAuthenticated([]);
      vi.mocked(createTodo).mockResolvedValue(makeTodoResponse({ id: 1 }));

      await act(() => result.current.handleAddTask(newTask()));

      expect(createTodo).toHaveBeenCalledWith(expect.objectContaining({ parentId: null, weight: null }));
    });

    it('추가에 실패하면 actionError를 설정하고 목록은 그대로 둔다', async () => {
      const { result } = await renderAuthenticated([makeTodoResponse({ id: 1 })]);
      vi.mocked(createTodo).mockRejectedValue(new ApiError(400, '제목은 필수입니다.'));

      await act(() => result.current.handleAddTask(newTask()));

      expect(result.current.actionError).toBe('제목은 필수입니다.');
      expect(result.current.tasks.map(t => t.id)).toEqual(['1']);

      act(() => result.current.clearActionError());
      expect(result.current.actionError).toBeNull();
    });

    it('수정 시 화면을 먼저 갱신하고, 기존 값과 합친 전체 필드를 PATCH로 보낸다', async () => {
      const { result } = await renderAuthenticated([
        makeTodoResponse({ id: 1, title: '원래 이름', status: 'IN_PROGRESS', progress: 20, color: '#111111' }),
      ]);
      let resolve!: (value: TodoApiResponse) => void;
      vi.mocked(updateTodo).mockReturnValue(new Promise(r => { resolve = r; }));

      let pending!: Promise<void>;
      act(() => { pending = result.current.handleUpdateTask('1', { name: '바뀐 이름' }); });

      expect(result.current.tasks[0].name).toBe('바뀐 이름');
      expect(updateTodo).toHaveBeenCalledWith(1, {
        title: '바뀐 이름',
        status: 'IN_PROGRESS',
        progress: 20,
        startDate: '2026-12-01',
        endDate: '2026-12-08',
        color: '#111111',
      });

      await act(async () => {
        resolve(makeTodoResponse({ id: 1 }));
        await pending;
      });
      expect(fetchTodos).toHaveBeenCalledTimes(1);
    });

    it.each(['completed', 'todo'] as const)(
      '상태를 %s로 바꾸면 서버의 자식 연쇄 변경을 반영하기 위해 목록을 다시 불러온다',
      async (status) => {
        const { result } = await renderAuthenticated([makeTodoResponse({ id: 1, status: 'IN_PROGRESS' })]);
        vi.mocked(updateTodo).mockResolvedValue(makeTodoResponse({ id: 1 }));

        await act(() => result.current.handleUpdateTask('1', { status }));

        await waitFor(() => expect(fetchTodos).toHaveBeenCalledTimes(2));
      },
    );

    it('수정에 실패하면 actionError를 설정하고 서버 상태로 되돌린다', async () => {
      const { result } = await renderAuthenticated([makeTodoResponse({ id: 1, title: '원래 이름' })]);
      vi.mocked(updateTodo).mockRejectedValue(new ApiError(400, '종료일은 시작일 이후여야 합니다.'));

      await act(() => result.current.handleUpdateTask('1', { name: '바뀐 이름' }));

      expect(result.current.actionError).toBe('종료일은 시작일 이후여야 합니다.');
      await waitFor(() => expect(result.current.tasks[0].name).toBe('원래 이름'));
    });

    it('가중치 변경 시 숫자 id로 일괄 전송하고 서버 응답으로 덮어쓴다', async () => {
      const { result } = await renderAuthenticated([
        makeTodoResponse({ id: 1 }),
        makeTodoResponse({ id: 2, parentId: 1, weight: 50 }),
        makeTodoResponse({ id: 3, parentId: 1, weight: 50 }),
      ]);
      vi.mocked(updateWeights).mockResolvedValue([
        makeTodoResponse({ id: 2, parentId: 1, weight: 70, progress: 5 }),
        makeTodoResponse({ id: 3, parentId: 1, weight: 30 }),
      ]);

      await act(() =>
        result.current.handleUpdateWeights([
          { id: '2', weight: 70 },
          { id: '3', weight: 30 },
        ]),
      );

      expect(updateWeights).toHaveBeenCalledWith([
        { id: 2, weight: 70 },
        { id: 3, weight: 30 },
      ]);
      expect(result.current.tasks.map(t => [t.id, t.weight])).toEqual([
        ['1', undefined],
        ['2', 70],
        ['3', 30],
      ]);
      expect(result.current.tasks[1].progress).toBe(5);
    });

    it('가중치 변경에 실패하면 actionError를 설정하고 서버 상태로 되돌린다', async () => {
      const { result } = await renderAuthenticated([
        makeTodoResponse({ id: 1 }),
        makeTodoResponse({ id: 2, parentId: 1, weight: 50 }),
      ]);
      vi.mocked(updateWeights).mockRejectedValue(new ApiError(400, '가중치 합은 100이어야 합니다.'));

      await act(() => result.current.handleUpdateWeights([{ id: '2', weight: 70 }]));

      expect(result.current.actionError).toBe('가중치 합은 100이어야 합니다.');
      await waitFor(() => expect(result.current.tasks[1].weight).toBe(50));
    });

    it('삭제 시 목록에서 먼저 제거하고 숫자 id로 DELETE를 보낸다', async () => {
      const { result } = await renderAuthenticated([makeTodoResponse({ id: 1 }), makeTodoResponse({ id: 2 })]);
      vi.mocked(deleteTodo).mockResolvedValue(undefined);

      await act(() => result.current.handleDeleteTask('1'));

      expect(deleteTodo).toHaveBeenCalledWith(1);
      expect(result.current.tasks.map(t => t.id)).toEqual(['2']);
    });

    // KST 자정(로컬)은 UTC로 전날 15:00이므로, UTC로 자르면 하루 앞당겨진다.
    it('추가 시 UI에서 고른 로컬 날짜를 그대로 전송한다', async () => {
      const { result } = await renderAuthenticated([]);
      vi.mocked(createTodo).mockResolvedValue(makeTodoResponse({ id: 1 }));

      await act(() =>
        result.current.handleAddTask(
          newTask({ startDate: new Date('2026-12-05T00:00:00'), endDate: new Date('2026-12-12T00:00:00') }),
        ),
      );

      expect(createTodo).toHaveBeenCalledWith(
        expect.objectContaining({ startDate: '2026-12-05', endDate: '2026-12-12' }),
      );
    });

    it('날짜 수정 시 UI에서 고른 로컬 날짜를 그대로 전송한다', async () => {
      const { result } = await renderAuthenticated([makeTodoResponse({ id: 1 })]);
      vi.mocked(updateTodo).mockResolvedValue(makeTodoResponse({ id: 1 }));

      await act(() => result.current.handleUpdateTask('1', { endDate: new Date('2026-12-20T00:00:00') }));

      expect(updateTodo).toHaveBeenCalledWith(1, expect.objectContaining({ endDate: '2026-12-20' }));
    });
  });
});
