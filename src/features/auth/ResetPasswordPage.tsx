import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { authService } from '../../services/shop';
import { ErrorMessage, Field } from '../../shared/ui';

export function ResetPasswordPage() {
  const { hash } = useLocation();
  const token = new URLSearchParams(hash.slice(1)).get('token') || '';
  const [validatedToken, setValidatedToken] = useState(''), [invalidToken, setInvalidToken] = useState('');
  const [newPassword, setNewPassword] = useState(''), [confirm, setConfirm] = useState('');
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [complete, setComplete] = useState(false);
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    authService.validateReset(token, controller.signal)
      .then(() => { if (!controller.signal.aborted) setValidatedToken(token); })
      .catch(() => { if (!controller.signal.aborted) setInvalidToken(token); });
    return () => controller.abort();
  }, [token]);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError('');
    if (Array.from(newPassword).length < 8 || Array.from(newPassword).length > 128) {
      setError('Use uma senha de 8 a 128 caracteres.');
      return;
    }
    if (newPassword !== confirm) { setError('As senhas precisam ser iguais.'); return; }
    setBusy(true);
    try {
      await authService.resetPassword(token, newPassword, confirm);
      window.dispatchEvent(new Event('session-expired'));
      setNewPassword(''); setConfirm(''); setComplete(true);
      window.history.replaceState(window.history.state, '', '/redefinir-senha');
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  return <main className="auth-layout">
    <aside className="auth-photo">
      <div className="photo-brand"><span className="brand"><img src="/marca.svg" width="40" height="40" alt="" />Comanda</span></div>
      <div className="photo-title"><span className="gold-rule" /><h2>Frente de<br /><em>loja.</em></h2></div>
    </aside>
    <section className="auth-panel">
      <div className="auth-form">
        <h1>{complete ? 'Senha redefinida' : 'Redefinir senha'}</h1>
        {complete ? <><p role="status">Sua senha foi atualizada. Entre com a nova senha.</p><Link className="btn primary" to="/login">Ir para o login</Link></>
          : !token || invalidToken === token ? <><p role="alert">Link inválido ou expirado. Solicite uma nova recuperação de conta.</p><Link className="btn secondary" to="/login">Voltar ao login</Link></>
            : validatedToken !== token ? <p role="status">Verificando link…</p>
              : <form onSubmit={save} noValidate>
                <p className="hint">Use de 8 a 128 caracteres. O link vale por cinco minutos e pode ser usado uma vez.</p>
                <Field label="Nova senha" name="reset-new-password"><input id="reset-new-password" type="password" autoComplete="new-password" maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></Field>
                <Field label="Confirmar senha" name="reset-confirm-password"><input id="reset-confirm-password" type="password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(event) => setConfirm(event.target.value)} required /></Field>
                <ErrorMessage message={error} />
                <button className="btn primary" disabled={busy}>{busy ? 'Salvando…' : 'Confirmar redefinição'}</button>
              </form>}
      </div>
    </section>
  </main>;
}
