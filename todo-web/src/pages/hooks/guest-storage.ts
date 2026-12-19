import type { Task } from '../types';

const STORAGE_KEY = 'guest_todos';

type StoredTask = Omit<Task, 'startDate' | 'endDate'> & {
  startDate: string;
  endDate: string;
};

export function hasGuestTasks(): boolean {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return false;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

export function loadGuestTasks(): Task[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: StoredTask[] = JSON.parse(raw);
    return parsed.map(t => ({
      ...t,
      startDate: new Date(t.startDate),
      endDate: new Date(t.endDate),
    }));
  } catch {
    return [];
  }
}

export function saveGuestTasks(tasks: Task[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
}

export function clearGuestTasks(): void {
  localStorage.removeItem(STORAGE_KEY);
}

// 저장소를 다시 읽어 주어진 id만 지운다. 그 사이 다른 탭이 추가한 태스크는 남는다.
export function removeGuestTasks(ids: ReadonlySet<string>): void {
  const remaining = loadGuestTasks().filter(t => !ids.has(t.id));
  if (remaining.length === 0) clearGuestTasks();
  else saveGuestTasks(remaining);
}

const MIGRATION_LOCK_KEY = 'guest_migration_lock';

export function setMigrationLock(): void {
  localStorage.setItem(MIGRATION_LOCK_KEY, 'true');
}

export function clearMigrationLock(): void {
  localStorage.removeItem(MIGRATION_LOCK_KEY);
}

export function isMigrationLocked(): boolean {
  return localStorage.getItem(MIGRATION_LOCK_KEY) === 'true';
}
