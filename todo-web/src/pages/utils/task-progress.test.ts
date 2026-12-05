import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import { calculateWeightedProgress } from './task-progress';
import { makeTask } from '@/test/factories';

function childrenOf(tasks: Task[]) {
  return (parentId: string) => tasks.filter(t => t.parentId === parentId);
}

function calc(taskId: string, tasks: Task[]) {
  return calculateWeightedProgress(taskId, tasks, childrenOf(tasks));
}

describe('calculateWeightedProgress', () => {
  it('자식이 없으면 자신의 progress를 그대로 반환한다', () => {
    const tasks = [makeTask({ id: '1', progress: 42 })];

    expect(calc('1', tasks)).toEqual({ progress: 42, totalWeight: 100 });
  });

  it('존재하지 않는 태스크면 0을 반환한다', () => {
    expect(calc('missing', [])).toEqual({ progress: 0, totalWeight: 100 });
  });

  it('자식들의 progress를 가중치 비율로 합산한다', () => {
    const tasks = [
      makeTask({ id: 'p', progress: 0 }),
      makeTask({ id: 'a', parentId: 'p', weight: 60, progress: 100 }),
      makeTask({ id: 'b', parentId: 'p', weight: 40, progress: 50 }),
    ];

    // 100 * 0.6 + 50 * 0.4 = 80
    expect(calc('p', tasks)).toEqual({ progress: 80, totalWeight: 100 });
  });

  it('부모 자신의 progress 값은 무시한다', () => {
    const tasks = [
      makeTask({ id: 'p', progress: 99 }),
      makeTask({ id: 'a', parentId: 'p', weight: 100, progress: 10 }),
    ];

    expect(calc('p', tasks).progress).toBe(10);
  });

  it('결과를 정수로 반올림한다', () => {
    const tasks = [
      makeTask({ id: 'p' }),
      makeTask({ id: 'a', parentId: 'p', weight: 33, progress: 50 }),
      makeTask({ id: 'b', parentId: 'p', weight: 33, progress: 0 }),
      makeTask({ id: 'c', parentId: 'p', weight: 34, progress: 0 }),
    ];

    // 50 * 0.33 = 16.5 → 17
    expect(calc('p', tasks).progress).toBe(17);
  });

  it('가중치가 없는 자식은 0으로 취급되어 진행률에 기여하지 않는다', () => {
    const tasks = [
      makeTask({ id: 'p' }),
      makeTask({ id: 'a', parentId: 'p', weight: undefined, progress: 100 }),
      makeTask({ id: 'b', parentId: 'p', weight: 50, progress: 100 }),
    ];

    expect(calc('p', tasks)).toEqual({ progress: 50, totalWeight: 50 });
  });

  it('가중치 합이 100이 아니어도 정규화하지 않는다 (모두 완료여도 합계만큼만 채워진다)', () => {
    const tasks = [
      makeTask({ id: 'p' }),
      makeTask({ id: 'a', parentId: 'p', weight: 50, progress: 100 }),
      makeTask({ id: 'b', parentId: 'p', weight: 30, progress: 100 }),
    ];

    expect(calc('p', tasks)).toEqual({ progress: 80, totalWeight: 80 });
  });

  it('현재 동작: 직계 자식에 저장된 progress만 사용하며 손자의 진행률은 재귀적으로 반영하지 않는다', () => {
    // 부모 태스크의 progress는 UI에서 직접 수정할 수 없고 백엔드도 재계산하지 않으므로,
    // 3단계 이상 트리에서 루트 진행률은 손자 진행률과 무관하게 0으로 남는다.
    const tasks = [
      makeTask({ id: 'root' }),
      makeTask({ id: 'mid', parentId: 'root', weight: 100, progress: 0 }),
      makeTask({ id: 'leaf', parentId: 'mid', weight: 100, progress: 100 }),
    ];

    expect(calc('mid', tasks).progress).toBe(100);
    expect(calc('root', tasks).progress).toBe(0);
  });
});
