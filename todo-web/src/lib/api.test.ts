import { describe, expect, it, vi } from 'vitest';
import { apiFetch, ApiError } from './api';

function stubFetch(response: Response) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

describe('apiFetch', () => {
  it('쿠키 인증을 위해 credentials: include와 JSON Content-Type으로 요청한다', async () => {
    const fetchMock = stubFetch(jsonResponse([]));

    await apiFetch('/api/todos', { method: 'GET' });

    expect(fetchMock).toHaveBeenCalledWith('/api/todos', {
      method: 'GET',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });
  });

  it('호출자가 넘긴 헤더를 기본 헤더와 병합한다', async () => {
    const fetchMock = stubFetch(jsonResponse({}));

    await apiFetch('/api/todos', { headers: { 'X-Trace-Id': 'abc' } });

    expect(fetchMock.mock.calls[0][1].headers).toEqual({
      'Content-Type': 'application/json',
      'X-Trace-Id': 'abc',
    });
  });

  it('성공 응답의 JSON 본문을 반환한다', async () => {
    stubFetch(jsonResponse({ status: 'OK' }));

    await expect(apiFetch('/api/health')).resolves.toEqual({ status: 'OK' });
  });

  it('204 응답이면 본문을 파싱하지 않고 undefined를 반환한다', async () => {
    stubFetch(new Response(null, { status: 204 }));

    await expect(apiFetch('/api/todos/1', { method: 'DELETE' })).resolves.toBeUndefined();
  });

  it('401 응답이면 /login으로 이동하고 ApiError를 던진다', async () => {
    const location = { href: '/' };
    vi.stubGlobal('location', location);
    stubFetch(jsonResponse({ message: '인증이 필요합니다.' }, 401));

    const error = await apiFetch('/api/todos').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, message: '인증이 필요합니다.' });
    expect(location.href).toBe('/login');
  });

  describe('에러 응답', () => {
    it('본문의 message 필드를 에러 메시지로 사용한다', async () => {
      stubFetch(jsonResponse({ code: 'INVALID_INPUT', message: '제목은 필수입니다.', details: null }, 400));

      const error = await apiFetch('/api/todos').catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({ status: 400, message: '제목은 필수입니다.' });
    });

    it('JSON 본문에 message가 없으면 상태 코드만 메시지로 사용한다', async () => {
      stubFetch(jsonResponse({ error: 'Not Found' }, 404));

      await expect(apiFetch('/api/todos/999')).rejects.toMatchObject({ status: 404, message: 'API 404' });
    });

    it('JSON이 아닌 본문은 상태 코드와 함께 원문을 메시지에 포함한다', async () => {
      stubFetch(new Response('Internal Server Error', { status: 500 }));

      await expect(apiFetch('/api/todos')).rejects.toMatchObject({
        status: 500,
        message: 'API 500: Internal Server Error',
      });
    });

    it('본문이 비어 있으면 상태 코드만 메시지로 사용한다', async () => {
      stubFetch(new Response('', { status: 502 }));

      await expect(apiFetch('/api/todos')).rejects.toMatchObject({ status: 502, message: 'API 502' });
    });
  });
});

describe('ApiError', () => {
  it('instanceof로 Error와 ApiError를 모두 판별할 수 있다', () => {
    const error = new ApiError(403, 'forbidden');

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(403);
  });
});
