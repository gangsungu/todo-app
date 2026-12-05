import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useTaskTree } from './use-task-tree';
import { makeTask } from '@/test/factories';
import type { Task } from '../types';

const tasks = [
  makeTask({ id: 'r1' }),
  makeTask({ id: 'r1-a', parentId: 'r1' }),
  makeTask({ id: 'r2' }),
  makeTask({ id: 'r1-a-x', parentId: 'r1-a' }),
  makeTask({ id: 'r1-b', parentId: 'r1' }),
];

describe('useTaskTree', () => {
  it('parentId가 없는 태스크만 루트로 분류한다', () => {
    const { result } = renderHook(() => useTaskTree(tasks));

    expect(result.current.rootTasks.map(t => t.id)).toEqual(['r1', 'r2']);
  });

  it('getChildren은 직계 자식만 원래 순서대로 반환한다', () => {
    const { result } = renderHook(() => useTaskTree(tasks));

    expect(result.current.getChildren('r1').map(t => t.id)).toEqual(['r1-a', 'r1-b']);
    expect(result.current.getChildren('r2')).toEqual([]);
  });

  it('flattenedTasks는 깊이 우선(전위) 순서로 펼치고 레벨을 기록한다', () => {
    const { result } = renderHook(() => useTaskTree(tasks));

    expect(result.current.flattenedTasks.map(({ task, level }) => [task.id, level])).toEqual([
      ['r1', 0],
      ['r1-a', 1],
      ['r1-a-x', 2],
      ['r1-b', 1],
      ['r2', 0],
    ]);
  });

  it('현재 동작: 부모가 목록에 없는 태스크(고아)는 트리에 나타나지 않는다', () => {
    const { result } = renderHook(() =>
      useTaskTree([makeTask({ id: 'r' }), makeTask({ id: 'orphan', parentId: 'deleted' })]),
    );

    expect(result.current.rootTasks.map(t => t.id)).toEqual(['r']);
    expect(result.current.flattenedTasks.map(({ task }) => task.id)).toEqual(['r']);
  });

  it('같은 tasks 참조로 다시 렌더링하면 이전 계산 결과를 재사용한다', () => {
    const { result, rerender } = renderHook(({ list }: { list: Task[] }) => useTaskTree(list), {
      initialProps: { list: tasks },
    });
    const first = result.current;

    rerender({ list: tasks });
    expect(result.current).toBe(first);

    rerender({ list: [...tasks] });
    expect(result.current).not.toBe(first);
  });
});
