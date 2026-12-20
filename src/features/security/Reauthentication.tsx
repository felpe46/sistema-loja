import { useEffect, useRef, useState, type FormEvent } from 'react';
import { registerReauthentication } from '../../services/reauth';
import { securityService } from '../../services/security';
import { ErrorMessage, Field, Modal } from '../../shared/ui';
import { useSession } from '../auth/useSession';
export function Reauthentication() {
  const { state, reload } = useSession();
  const pending = useRef<{ promise: Promise<void>; resolve: () => void; reject: (error: Error) => void } | null>(null);
  const [open, setOpen] = useState(false), [password, setPassword] = useState(''), [code, setCode] = useState(''),
    [error, setError] = useState(''), [busy, setBusy] = useState(false), [challenge, setChallenge] = useState('');
  const emailConfirmation = state.session?.user?.mfa_method === 'email';
  useEffect(() => {
    const expired = () => {
      pending.current?.reject(Error('A sessão expirou. Entre novamente.'));
      pending.current = null;
      setOpen(false); setPassword(''); setCode('');
    };
    window.addEventListener('session-expired', expired);
    registerReauthentication(() => {
      if (!pending.current) {
        let resolve!: () => void, reject!: (error: Error) => void;
        const promise = new Promise<void>((yes, no) => { resolve = yes; reject = no; });
        pending.current = { promise, resolve, reject };
        setPassword(''); setCode(''); setChallenge(''); setError(''); setOpen(true);
      }
      return pending.current.promise;
    });
    return () => {
      window.removeEventListener('session-expired', expired);
      registerReauthentication(null);
      pending.current?.reject(Error('Confirmação cancelada.'));
      pending.current = null;
    };
  }, []);
  function cancel() {
    if (busy) return;
    pending.current?.reject(Error('Operação cancelada.'));
    pending.current = null; setPassword(''); setCode(''); setOpen(false);
  }
  async function sendCode() {
    setBusy(true); setError('');
    try { setChallenge((await securityService.requestEmailCode(password)).challenge); setCode(''); }
    catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await securityService.reauthenticate({ password, code, challenge });
      await reload();
      pending.current?.resolve(); pending.current = null;
      setPassword(''); setCode(''); setOpen(false);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  return open ? (
    <Modal title="Confirme sua identidade" onClose={cancel}>
      <form onSubmit={save}>
        <div className="dialog-body">
          <p className="hint">Esta operação exige uma confirmação recente. A confirmação vale por cinco minutos.</p>
          <Field name="reauth-password" label="Sua senha">
            <input id="reauth-password" type="password" autoComplete="current-password" maxLength={128}
              value={password} onChange={(event) => setPassword(event.target.value)} required />
          </Field>
          {state.session?.user?.mfa_enabled ? (
            <Field name="reauth-code" label={emailConfirmation ? "Código recebido por email" : "Código do autenticador ou de recuperação"}>
              <input id="reauth-code" autoComplete="one-time-code" maxLength={emailConfirmation ? 6 : 40}
                value={code} onChange={(event) => setCode(event.target.value)} required />
            </Field>
          ) : null}
          {emailConfirmation ? <><button type="button" className="btn secondary" disabled={busy || !password} onClick={() => void sendCode()}>{challenge ? 'Reenviar código por email' : 'Enviar código por email'}</button>
            {challenge ? <p role="status">Código enviado para {state.session?.user?.email}. Válido por cinco minutos.</p> : null}</> : null}
          <ErrorMessage message={error} />
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn secondary" disabled={busy} onClick={cancel}>Cancelar</button>
          <button className="btn primary" disabled={busy || (emailConfirmation && !challenge)}>{busy ? 'Confirmando…' : 'Confirmar identidade'}</button>
        </footer>
      </form>
    </Modal>
  ) : null;
}
