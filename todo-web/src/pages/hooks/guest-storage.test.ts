import { describe, expect, it } from 'vitest';
import {
  clearGuestTasks,
  clearMigrationLock,
  hasGuestTasks,
  isMigrationLocked,
  loadGuestTasks,
  removeGuestTasks,
  saveGuestTasks,
  setMigrationLock,
} from './guest-storage';
import { makeTask } from '@/test/factories';

describe('guest-storage', () => {
  describe('태스크 저장/불러오기', () => {
    it('저장한 태스크를 불러오면 날짜가 Date 객체로 복원된다', () => {
      const task = makeTask({
        id: 'a',
        parentId: 'p',
        weight: 30,
        startDate: new Date('2026-12-05T00:00:00'),
        endDate: new Date('2026-12-12T00:00:00'),
      });

      saveGuestTasks([task]);
      const [loaded] = loadGuestTasks();

      expect(loaded).toEqual(task);
      expect(loaded.startDate).toBeInstanceOf(Date);
      expect(loaded.endDate).toBeInstanceOf(Date);
    });

    it('저장된 데이터가 없으면 빈 배열을 반환한다', () => {
      expect(loadGuestTasks()).toEqual([]);
      expect(hasGuestTasks()).toBe(false);
    });

    it('손상된 JSON이면 예외 없이 빈 배열을 반환한다', () => {
      localStorage.setItem('guest_todos', '{not json');

      expect(loadGuestTasks()).toEqual([]);
      expect(hasGuestTasks()).toBe(false);
    });

    it('배열이 아닌 값이 저장돼 있으면 태스크가 없는 것으로 본다', () => {
      localStorage.setItem('guest_todos', '{"id":"a"}');

      expect(hasGuestTasks()).toBe(false);
      expect(loadGuestTasks()).toEqual([]);
    });

    it('빈 배열이면 hasGuestTasks는 false다', () => {
      saveGuestTasks([]);

      expect(hasGuestTasks()).toBe(false);
    });

    it('clearGuestTasks는 저장된 태스크를 모두 지운다', () => {
      saveGuestTasks([makeTask({ id: 'a' })]);
      expect(hasGuestTasks()).toBe(true);

      clearGuestTasks();

      expect(hasGuestTasks()).toBe(false);
    });

    it('removeGuestTasks는 주어진 id의 태스크만 지운다', () => {
      saveGuestTasks([makeTask({ id: 'a' }), makeTask({ id: 'b' }), makeTask({ id: 'c' })]);

      removeGuestTasks(new Set(['a', 'c']));

      expect(loadGuestTasks().map(t => t.id)).toEqual(['b']);
    });

    it('removeGuestTasks로 모두 지우면 태스크가 없는 것으로 본다', () => {
      saveGuestTasks([makeTask({ id: 'a' })]);

      removeGuestTasks(new Set(['a']));

      expect(hasGuestTasks()).toBe(false);
    });
  });

  describe('마이그레이션 잠금', () => {
    it('잠금을 설정하고 해제할 수 있다', () => {
      expect(isMigrationLocked()).toBe(false);

      setMigrationLock();
      expect(isMigrationLocked()).toBe(true);

      clearMigrationLock();
      expect(isMigrationLocked()).toBe(false);
    });

    it('태스크 삭제와 잠금은 서로 독립적이다', () => {
      saveGuestTasks([makeTask({ id: 'a' })]);
      setMigrationLock();

      clearGuestTasks();

      expect(isMigrationLocked()).toBe(true);
    });
  });
});
