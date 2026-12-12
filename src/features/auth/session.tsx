import { SessionContext } from './session-context';
import type { State, Action } from './session-types';
import { useEffect, useReducer, useCallback, type ReactNode } from 'react';
import type { User } from '../../domain/models';
import { authService } from '../../services/shop';
import { clearMutationKeys } from '../../services/http';
function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'loaded':
      return { loading: false, session: action.session, error: '' };
    case 'authenticated':
      return {
        ...state,
        loading: false,
        error: '',
        session: { user: action.user, setup: false, local: state.session?.local ?? false },
      };
    case 'expired':
      return {
        ...state,
        loading: false,
        session: state.session ? { ...state.session, user: null } : null,
        error: '',
      };
    case 'failed':
      return { ...state, loading: false, error: action.error };
  }
}
export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { loading: true, session: null, error: '' });
  const reload = useCallback(async () => {
    try {
      dispatch({ type: 'loaded', session: await authService.session() });
    } catch (error) {
      dispatch({ type: 'failed', error: error instanceof Error ? error.message : 'Falha na sessão.' });
    }
  }, []);
  useEffect(() => {
    void reload();
    const expire = () => {
      clearMutationKeys();
      dispatch({ type: 'expired' });
    };
    window.addEventListener('session-expired', expire);
    return () => window.removeEventListener('session-expired', expire);
  }, [reload]);
  const authenticate = (user: User) => dispatch({ type: 'authenticated', user });
  const logout = async () => {
    await authService.logout();
    clearMutationKeys();
    dispatch({ type: 'expired' });
  };
  return <SessionContext value={{ state, reload, authenticate, logout }}>{children}</SessionContext>;
}
