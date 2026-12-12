import type { Session, User } from '../../domain/models';
export type State = { loading: boolean; session: Session | null; error: string };
export type Action =
  | { type: 'loaded'; session: Session }
  | { type: 'authenticated'; user: User }
  | { type: 'expired' }
  | { type: 'failed'; error: string };
