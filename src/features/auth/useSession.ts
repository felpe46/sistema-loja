import { useContext } from 'react';
import { SessionContext } from './session-context';
export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw Error('Sessão indisponível.');
  return context;
}
