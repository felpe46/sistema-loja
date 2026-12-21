import { requestReauthentication } from './reauth';
let csrfToken = '';
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
  ) {
    super(message);
  }
}
export async function request<T>(path: string, options: RequestInit = {}, retry = true): Promise<T> {
  let response: Response;
  try {
    response = await fetch('/api' + path, {
      ...options,
      credentials: 'same-origin',
      headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}), ...options.headers },
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new ApiError('Sem conexão com o servidor. Confira a rede e tente novamente.', 0);
  }
  const body = await response.json();
  if (typeof body.csrf_token === 'string') csrfToken = body.csrf_token;
  if (!response.ok) {
    if (body.code === 'REAUTH_REQUIRED' && retry) {
      await requestReauthentication();
      return request<T>(path, options, false);
    }
    if (['PASSWORD_CHANGE_REQUIRED', 'MFA_SETUP_REQUIRED'].includes(body.code)) window.dispatchEvent(new Event('account-restricted'));
    if (response.status === 401 && !['/login', '/login/mfa', '/recovery'].includes(path)) window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(body.error || 'Não foi possível concluir a operação.', response.status, body.code);
  }
  return body as T;
}
const pendingKeys = new Map<string, string>();
export async function mutate<T>(method: string, path: string, data: unknown, operationKey?: string): Promise<T> {
  const signature = JSON.stringify([method, path, data]);
  let key = operationKey ?? pendingKeys.get(signature);
  if (!key) {
    key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('');
    pendingKeys.set(signature, key);
  }
  try {
    const result = await request<T>(path, {
      method,
      headers: { 'Idempotency-Key': key },
      body: JSON.stringify(data),
    });
    pendingKeys.delete(signature);
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.status > 0 && error.status < 500)
      pendingKeys.delete(signature);
    throw error;
  }
}
export function clearMutationKeys() {
  pendingKeys.clear();
  csrfToken = "";
}
