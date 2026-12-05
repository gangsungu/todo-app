import { describe, expect, it } from 'vitest';

describe('테스트 환경', () => {
  it('타임존이 Asia/Seoul로 고정되어 있다', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Asia/Seoul');
    expect(new Date('2026-12-05T00:00:00').getTimezoneOffset()).toBe(-540);
  });
});
