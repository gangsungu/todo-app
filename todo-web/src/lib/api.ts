const BASE_URL = (import.meta.env.VITE_API_BASE_URL as string) ?? '';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });

  if (!res.ok) {
    // 페이지 이동은 바로 일어나지 않아 호출부가 계속 실행되므로, 성공으로 오인하지 않게 예외도 던진다.
    if (res.status === 401) window.location.href = '/login';
    const text = await res.text().catch(() => '');
    let message = `API ${res.status}`;
    try {
      const body = JSON.parse(text);
      if (typeof body?.message === 'string') message = body.message;
    } catch {
      if (text) message = `API ${res.status}: ${text}`;
    }
    throw new ApiError(res.status, message);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
