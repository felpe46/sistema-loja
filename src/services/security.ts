import { request, mutate } from './http';
import type { User } from '../domain/models';
export interface SecurityAccount {
  user: User; recovery_remaining: number; session_id: string;
  expires: number; idle_expires: number; idle_minutes: number; lifetime_hours: number;
}
export interface DeviceSession {
  id: string; user_id: number; name: string; created: number; last_activity: number;
  expires: number; idle_expires: number; ip: string; user_agent: string; current: boolean;
}
export interface SecurityEvent {
  id: number; at: number; actor_name: string | null; target_name: string | null;
  event: string; success: number; ip: string; device: string;
}
export interface Enrollment { enrollment: string; secret: string; uri: string; expires: number; }
export const securityService = {
  account: (signal?: AbortSignal) => request<SecurityAccount>('/security/account', { signal }),
  sessions: (signal?: AbortSignal) => request<DeviceSession[]>('/security/sessions', { signal }),
  auditBefore: (before: number) => request<SecurityEvent[]>('/security/audit?before=' + before),
  audit: (signal?: AbortSignal) => request<SecurityEvent[]>('/security/audit', { signal }),
  changePassword: (data: unknown) => request<{ user: User }>('/security/password', { method: 'POST', body: JSON.stringify(data) }),
  requestEmailCode: (password: string) => request<{ challenge: string }>('/security/email/code', { method: 'POST', body: JSON.stringify({ password }) }),
  reauthenticate: (data: unknown) => request<{ user: User }>('/security/reauth', { method: 'POST', body: JSON.stringify(data) }),
  startMfa: () => request<Enrollment>('/security/mfa/enrollment', { method: 'POST', body: '{}' }),
  confirmMfa: (data: unknown) => request<{ user: User; recovery_codes: string[] }>('/security/mfa/confirm', { method: 'POST', body: JSON.stringify(data) }),
  recoveryCodes: () => request<{ recovery_codes: string[] }>('/security/recovery-codes', { method: 'POST', body: '{}' }),
  revokeSession: (id: string) => request<{ current: boolean }>('/security/sessions/' + id + '/revoke', { method: 'POST', body: '{}' }),
  revokeOthers: () => request('/security/sessions/revoke-others', { method: 'POST', body: '{}' }),
  updateStaffEmail: (id: number, email: string) => request('/staff/' + id + '/email', { method: 'POST', body: JSON.stringify({ email }) }),
  resetStaff: (id: number, password: string) => mutate('POST', '/staff/' + id + '/password', { password }),
};
export function temporaryPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_!@#$%+=';
  return Array.from(crypto.getRandomValues(new Uint8Array(24)), (value) => alphabet[value % alphabet.length]).join('');
}
