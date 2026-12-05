import type { Task } from '@/pages/types';
import type { TodoApiResponse } from '@/features/todos/todo.api';

export function makeTask(overrides: Partial<Task> & { id: string }): Task {
  return {
    name: `Task ${overrides.id}`,
    startDate: new Date('2026-12-01T00:00:00'),
    endDate: new Date('2026-12-08T00:00:00'),
    progress: 0,
    status: 'todo',
    color: '#4F46E5',
    ...overrides,
  };
}

export function makeTodoResponse(overrides: Partial<TodoApiResponse> & { id: number }): TodoApiResponse {
  return {
    title: `Todo ${overrides.id}`,
    completed: false,
    status: 'TODO',
    progress: 0,
    startDate: '2026-12-01',
    endDate: '2026-12-08',
    color: '#4F46E5',
    weight: null,
    parentId: null,
    sortOrder: 0,
    createdAt: '2026-12-01T00:00:00',
    updatedAt: '2026-12-01T00:00:00',
    ...overrides,
  };
}
