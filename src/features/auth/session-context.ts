import { createContext } from 'react';
import type { User } from '../../domain/models';
import type { State } from './session-types';
export const SessionContext = createContext<{
  state: State;
  reload: () => Promise<void>;
  authenticate: (user: User) => void;
  logout: () => Promise<void>;
} | null>(null);
