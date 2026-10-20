export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const form = options.body instanceof FormData;
  const res = await fetch('/api' + path, {
    ...options,
    credentials: 'same-origin',
    headers: {
      ...(!form && options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  if (!res.ok) {
    let error = 'Не удалось выполнить запрос';
    try {
      error = (await res.json()).error || error;
    } catch {}
    if (res.status === 401 && !path.startsWith('/auth/') && path !== '/me')
      window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(res.status, error);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}
export const json = (method: string, data?: unknown): RequestInit => ({
  method,
  ...(data === undefined ? {} : { body: JSON.stringify(data) }),
});
