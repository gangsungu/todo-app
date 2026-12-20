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
  // 게스트 할일이 모두 사라지면 이어서 가져올 것도 없다. 잠금을 남기면 나중에 만든 할일까지 묻지 않고 보낸다.
  if (tasks.length === 0) clearMigrationLock();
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

// 끝나지 않은 가져오기 표시. 가져오기를 시작한 계정과 그때 보내려던 할일의 id를 기록해,
// 같은 계정으로 로그인했고 그 뒤 추가된 할일이 없을 때만 묻지 않고 이어서 가져온다.
const MIGRATION_LOCK_KEY = 'guest_migration_lock';

type MigrationLock = { email?: unknown; ids?: unknown };

function readMigrationLock(): MigrationLock | null {
  try {
    const lock = JSON.parse(localStorage.getItem(MIGRATION_LOCK_KEY) ?? 'null');
    return typeof lock === 'object' ? lock : null;
  } catch {
    return null;
  }
}

export function setMigrationLock(email: string, ids: readonly string[]): void {
  localStorage.setItem(MIGRATION_LOCK_KEY, JSON.stringify({ email, ids }));
}

export function clearMigrationLock(): void {
  localStorage.removeItem(MIGRATION_LOCK_KEY);
}

export function isMigrationLocked(): boolean {
  return localStorage.getItem(MIGRATION_LOCK_KEY) !== null;
}

// 예전 형식('true')처럼 계정을 알 수 없는 잠금은 어느 계정의 것으로도 보지 않는다.
export function isMigrationLockedBy(email: string): boolean {
  return readMigrationLock()?.email === email;
}

// 묻지 않고 이어 가도 되는지. 같은 계정이 시작했고, 지금 게스트 할일이 모두 그때 보내려던 것이어야 한다.
// 그 뒤 추가된 할일은 로그아웃한 뒤 다른 사람이 만들었을 수 있으므로(공용 브라우저) 배너로 확인한다.
// 보내려던 할일을 기록하지 않은 잠금도 이어 가지 않는다.
// 판단한 목록을 그대로 보내도록, 이미 읽은 게스트 할일을 넘길 수 있다.
export function canResumeMigration(email: string, tasks: readonly Task[] = loadGuestTasks()): boolean {
  const lock = readMigrationLock();
  if (lock?.email !== email || !Array.isArray(lock.ids)) return false;
  const approved = new Set(lock.ids);
  return tasks.every(t => approved.has(t.id));
}
