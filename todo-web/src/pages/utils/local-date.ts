import { format, parseISO } from 'date-fns';

// 날짜는 시간대 없는 'yyyy-MM-dd' 문자열과 로컬 자정 Date 사이에서만 변환한다.
// 서버의 LocalDate와 <input type="date">의 값이 모두 이 형식이다.
// toISOString()이나 new Date('yyyy-MM-dd')는 UTC 기준이라 KST에서 하루가 어긋난다.

export function formatLocalDate(date: Date): string {
  return format(date, 'yyyy-MM-dd');
}

export function parseLocalDate(value: string): Date {
  return parseISO(value);
}
