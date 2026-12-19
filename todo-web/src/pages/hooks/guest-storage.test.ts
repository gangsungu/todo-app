import { describe, expect, it } from 'vitest';
import {
  canResumeMigration,
  clearGuestTasks,
  clearMigrationLock,
  hasGuestTasks,
  isMigrationLocked,
  isMigrationLockedBy,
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

      setMigrationLock('a@example.com', ['a']);
      expect(isMigrationLocked()).toBe(true);

      clearMigrationLock();
      expect(isMigrationLocked()).toBe(false);
    });

    it('잠금을 건 계정만 그 잠금의 주인으로 본다', () => {
      setMigrationLock('a@example.com', ['a']);

      expect(isMigrationLockedBy('a@example.com')).toBe(true);
      expect(isMigrationLockedBy('b@example.com')).toBe(false);
    });

    it('잠금이 없으면 어느 계정의 것도 아니다', () => {
      expect(isMigrationLockedBy('a@example.com')).toBe(false);
    });

    it('계정을 알 수 없는 예전 형식의 잠금은 남아 있지만 어느 계정의 것으로도 보지 않는다', () => {
      localStorage.setItem('guest_migration_lock', 'true');

      expect(isMigrationLocked()).toBe(true);
      expect(isMigrationLockedBy('a@example.com')).toBe(false);
    });

    it('같은 계정이고 게스트 할일이 모두 그때 보내려던 것이면 이어 갈 수 있다', () => {
      // 일부는 이미 보내 저장소에서 지워졌을 수 있다.
      saveGuestTasks([makeTask({ id: 'a' })]);
      setMigrationLock('a@example.com', ['a', 'b']);

      expect(canResumeMigration('a@example.com')).toBe(true);
      expect(canResumeMigration('b@example.com')).toBe(false);
    });

    it('잠금 뒤 추가된 할일이 있으면 이어 가지 않는다', () => {
      saveGuestTasks([makeTask({ id: 'a' }), makeTask({ id: 'added' })]);
      setMigrationLock('a@example.com', ['a']);

      expect(canResumeMigration('a@example.com')).toBe(false);
    });

    it('보내려던 할일이 모두 지워지고 새 할일만 남아도 이어 가지 않는다', () => {
      // 공용 브라우저에서 로그아웃한 뒤 다른 사람이 원래 할일을 지우고 새로 만든 경우다.
      saveGuestTasks([makeTask({ id: 'added' })]);
      setMigrationLock('a@example.com', ['a']);

      expect(canResumeMigration('a@example.com')).toBe(false);
    });

    it('보내려던 할일을 기록하지 않은 잠금은 이어 가지 않는다', () => {
      saveGuestTasks([makeTask({ id: 'a' })]);

      localStorage.setItem('guest_migration_lock', JSON.stringify({ email: 'a@example.com' }));
      expect(canResumeMigration('a@example.com')).toBe(false);

      localStorage.setItem('guest_migration_lock', 'true');
      expect(canResumeMigration('a@example.com')).toBe(false);
    });

    it('빈 목록을 저장하면 이어서 가져올 것이 없으므로 잠금도 푼다', () => {
      saveGuestTasks([makeTask({ id: 'a' })]);
      setMigrationLock('a@example.com', ['a']);

      saveGuestTasks([]);

      expect(isMigrationLocked()).toBe(false);
    });

    it('할일이 남아 있으면 저장해도 잠금은 그대로다', () => {
      setMigrationLock('a@example.com', ['b']);

      saveGuestTasks([makeTask({ id: 'b' })]);

      expect(isMigrationLockedBy('a@example.com')).toBe(true);
    });

    it('태스크 삭제와 잠금은 서로 독립적이다', () => {
      saveGuestTasks([makeTask({ id: 'a' })]);
      setMigrationLock('a@example.com', ['a']);

      clearGuestTasks();

      expect(isMigrationLocked()).toBe(true);
    });
  });
});
