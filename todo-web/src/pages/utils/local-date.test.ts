import { describe, expect, it } from 'vitest';
import { formatLocalDate, parseLocalDate } from './local-date';

// 테스트 환경의 타임존은 Asia/Seoul로 고정되어 있다(vitest.config.ts).
describe('local-date', () => {
  it('로컬 자정을 UTC로 바꾸지 않고 그 날짜 문자열로 만든다', () => {
    expect(formatLocalDate(new Date('2026-12-10T00:00:00'))).toBe('2026-12-10');
  });

  it('로컬 시각이 UTC로 전날이어도 로컬 날짜 문자열로 만든다', () => {
    // KST 08:59는 UTC로 전날 23:59다.
    expect(formatLocalDate(new Date('2026-12-10T08:59:00'))).toBe('2026-12-10');
  });

  it('날짜 문자열을 로컬 자정으로 읽는다', () => {
    expect(parseLocalDate('2026-12-10')).toEqual(new Date('2026-12-10T00:00:00'));
  });

  it('읽은 날짜를 다시 문자열로 만들면 같은 값이다', () => {
    expect(formatLocalDate(parseLocalDate('2026-01-01'))).toBe('2026-01-01');
    expect(formatLocalDate(parseLocalDate('2026-12-31'))).toBe('2026-12-31');
  });

  it('빈 문자열은 유효하지 않은 Date가 된다', () => {
    // 날짜 입력 칸을 비우면 value가 ''이다.
    expect(Number.isNaN(parseLocalDate('').getTime())).toBe(true);
  });
});
