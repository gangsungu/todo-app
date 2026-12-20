import { useState, useCallback } from 'react';
import type { Task } from '../types';
import { bulkCreateTodos } from '@/features/todos/todo.api';
import { ApiError } from '@/lib/api';
import { canResumeMigration, loadGuestTasks, removeGuestTasks, setMigrationLock, clearMigrationLock } from './guest-storage';
import { formatLocalDate } from '../utils/local-date';

const CHUNK_SIZE = 50;

function chunkArray<T>(arr: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    result.push(arr.slice(i, i + size));
  }
  return result;
}

function toBackendStatus(status: Task['status']) {
  switch (status) {
    case 'in-progress': return 'IN_PROGRESS' as const;
    case 'completed':   return 'COMPLETED' as const;
    default:            return 'TODO' as const;
  }
}

function isValidTask(task: Task): boolean {
  return (
    typeof task.name === 'string' &&
    task.name.trim().length > 0 &&
    task.name.length <= 200 &&
    task.startDate instanceof Date && !Number.isNaN(task.startDate.getTime()) &&
    task.endDate instanceof Date && !Number.isNaN(task.endDate.getTime()) &&
    task.startDate <= task.endDate &&
    typeof task.progress === 'number' && task.progress >= 0 && task.progress <= 100 &&
    (task.weight == null || (task.weight >= 0 && task.weight <= 100))
  );
}

// 부모가 자식보다 먼저 오도록 정렬
function topologicalSort(tasks: Task[]): Task[] {
  const taskMap = new Map(tasks.map(t => [t.id, t]));
  const result: Task[] = [];
  const visited = new Set<string>();

  function visit(task: Task) {
    if (visited.has(task.id)) return;
    if (task.parentId && taskMap.has(task.parentId)) {
      visit(taskMap.get(task.parentId)!);
    }
    visited.add(task.id);
    result.push(task);
  }

  for (const task of tasks) visit(task);
  return result;
}

// confirmed: 사용자가 배너에서 누른 가져오기 · 다시 시도. 지금 게스트 태스크를 모두 보낸다.
// resume: 페이지를 열 때 실패한 가져오기를 묻지 않고 이어 간다. 잠금에 기록한 태스크만 남아 있을 때만 보낸다.
export type MigrationMode = 'confirmed' | 'resume';

// 게스트 태스크를 보내고, 보낸 태스크를 저장소에서 지운다. 실패하면 저장소와 잠금을 그대로 남겨 다시 시도할 수 있게 한다.
async function sendGuestTasks(email: string, mode: MigrationMode): Promise<void> {
  // 목록은 한 번만 읽고, 확인한 그 목록을 그대로 보낸다.
  const guestTasks = loadGuestTasks();

  // 자동 재개는 Web Lock을 얻은 지금 다시 확인한다. 기다리는 동안 다른 탭이 끝냈거나 새 태스크가 생겼으면 보내지 않는다.
  // 그대로 완료로 처리해, 남은 게스트 태스크는 배너로 묻게 한다.
  if (mode === 'resume' && !canResumeMigration(email, guestTasks)) return;

  if (guestTasks.length === 0) {
    // 이어 갈 것이 없으므로 앞선 실패가 남긴 잠금도 푼다. 남겨 두면 나중에 만든 게스트 할일까지 묻지 않고 보낸다.
    clearMigrationLock();
    return;
  }

  // 잠금에 기록하는 태스크와 성공한 뒤 지우는 태스크는 같아야 한다.
  const guestTaskIds = guestTasks.map(t => t.id);
  setMigrationLock(email, guestTaskIds);

  // 원본 배열 순서 기준으로 형제 간 sortOrder 계산
  const siblingCountMap = new Map<string | null, number>();
  const sortOrderMap = new Map<string, number>();
  for (const task of guestTasks) {
    const parentKey = task.parentId ?? null;
    const idx = siblingCountMap.get(parentKey) ?? 0;
    sortOrderMap.set(task.id, idx);
    siblingCountMap.set(parentKey, idx + 1);
  }

  const items = topologicalSort(guestTasks).filter(isValidTask).map(task => ({
    clientTempId: task.id,
    parentClientTempId: task.parentId ?? null,
    title: task.name,
    sortOrder: sortOrderMap.get(task.id) ?? 0,
    status: toBackendStatus(task.status),
    progress: task.progress,
    startDate: formatLocalDate(task.startDate),
    endDate: formatLocalDate(task.endDate),
    color: task.color,
    weight: task.weight ?? null,
  }));

  // 순서대로 보낸다. 서버는 앞선 청크에서 만든 부모를 parentClientTempId로 찾고, 실패하면 거기서 멈춰야 한다.
  for (const chunk of chunkArray(items, CHUNK_SIZE)) {
    await bulkCreateTodos(chunk);
  }

  // 시작할 때 읽은 태스크만 지운다. 검증에서 걸러 보내지 않은 태스크도 지금처럼 함께 지운다.
  removeGuestTasks(new Set(guestTaskIds));
  clearMigrationLock();
}

// 여러 탭이 같은 태스크를 동시에 보내지 않도록 한 번에 한 탭씩 실행한다.
// Web Locks를 쓸 수 없는 환경(HTTP 같은 비보안 컨텍스트)에서는 그냥 실행한다.
async function runExclusive(task: () => Promise<void>): Promise<void> {
  if (!navigator.locks) return task();
  await navigator.locks.request('guest-migration', task);
}

export function useMigration(onComplete: () => void, email: string | null) {
  const [isMigrating, setIsMigrating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const migrate = useCallback(async (mode: MigrationMode = 'confirmed') => {
    if (!email) return;

    setIsMigrating(true);
    setError(null);
    try {
      // 기다리는 동안 다른 탭이 먼저 끝냈다면 보낼 것이 없어도 완료로 처리해, 배너를 닫고 목록을 다시 읽게 한다.
      await runExclusive(() => sendGuestTasks(email, mode));
      onComplete();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '서버에 연결하지 못했습니다.');
    } finally {
      setIsMigrating(false);
    }
  }, [onComplete, email]);

  const clearError = useCallback(() => setError(null), []);

  return { migrate, isMigrating, error, clearError };
}
