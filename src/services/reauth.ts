let handler: (() => Promise<void>) | null = null;
export function registerReauthentication(next: (() => Promise<void>) | null) { handler = next; }
export async function requestReauthentication() {
  if (!handler) throw Error('Confirme sua identidade na página Segurança da conta.');
  await handler();
}
