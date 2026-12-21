import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useSession } from './useSession';
import { authService } from '../../services/shop';
import { ErrorMessage, Field, Modal } from '../../shared/ui';
export function LoginPage() {
  const { state, authenticate } = useSession();
  const [name, setName] = useState(''),
    [login, setLogin] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false), [challenge, setChallenge] = useState(''), [code, setCode] = useState(''),
    [recovering, setRecovering] = useState(false), [email, setEmail] = useState(''), [emailConfirmation, setEmailConfirmation] = useState(false);
  const [recoveryConfirmation, setRecoveryConfirmation] = useState<{ email: string; message: string } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  if (state.session?.user) return <Navigate to={state.session.user.must_change_password || state.session.user.needs_mfa_setup ? '/seguranca' : '/pedidos'} replace />;
  const setup = state.session?.setup ?? false;
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (setup && !name.trim()) next.name = 'Informe seu nome.';
    if (challenge) {
      setBusy(true); setError('');
      try { authenticate((await authService.completeMfa(challenge, code)).user); }
      catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
      return;
    }
    if (recovering) {
      if (!login.trim()) next.login = 'Informe seu usuário.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Informe um email válido.';
      setFields(next); setError(''); setRecoveryConfirmation(null);
      if (Object.keys(next).length) return;
      setBusy(true);
      try {
        const result = await authService.recover({ login, email });
        if (result.sent !== true) throw Error('Não foi possível confirmar o envio do email. Tente novamente.');
        setRecoveryConfirmation(result);
      } catch (problem) {
        setError(problem instanceof Error ? problem.message : 'Não foi possível enviar o link. Tente novamente.');
      } finally { setBusy(false); }
      return;
    }
    if (!login.trim()) next.login = 'Informe seu usuário.';
    if (setup && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Informe um email válido.';
    if (!password || (setup && Array.from(password).length < 8))
      next.password = setup ? 'Use pelo menos 8 caracteres.' : 'Informe sua senha.';
    setFields(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError('');
    try {
      const result = setup
        ? await authService.setup(name, login, password, email)
        : await authService.login(login, password);
      if ('requires_mfa' in result && result.requires_mfa && result.challenge) { setChallenge(result.challenge); setEmailConfirmation(result.mfa_method === 'email'); setPassword(''); }
      else if (result.user) authenticate(result.user);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Falha ao entrar.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <aside className="auth-photo">
        <div className="photo-brand">
          <span className="brand">
            <img src="/marca.svg" width="40" height="40" alt="" />
            Comanda
          </span>
        </div>
        <div className="photo-title">
          <span className="gold-rule" />
          <h2>
            Frente de
            <br />
            <em>loja.</em>
          </h2>
        </div>
      </aside>
      <section className="auth-panel">
        <div className="auth-top">
          <span className="local-pill">Rede local</span>
        </div>
        <div className="auth-form">
          <p className="eyebrow">{setup ? 'Primeiro acesso' : 'Área da equipe'}</p>
          <h1>{challenge ? 'Confirme seu acesso' : recovering ? 'Recuperar conta' : setup ? 'Configure o balcão' : 'Entrar no balcão'}</h1>
          <p className="lead">
            {challenge ? (emailConfirmation ? 'Enviamos um código de seis dígitos para seu email. Ele vale por cinco minutos.' : 'Informe o código. Nas próximas 16 horas, você poderá entrar neste navegador só com sua senha.') : recovering ? 'Recupere o acesso administrativo pelo email cadastrado.' : setup
              ? 'Crie sua conta administrativa.'
              : 'Use sua conta da loja para acessar os pedidos e o caixa.'}
          </p>
          {setup && !state.session?.local ? (
            <p className="notice">
              Abra pelo localhost no computador da loja para criar o administrador.
            </p>
          ) : (
            <form onSubmit={save} noValidate>
              {challenge ? (
                <Field label={emailConfirmation ? "Código recebido por email" : "Código do autenticador ou de recuperação"} name="mfa-code">
                  <input id="mfa-code" autoComplete="one-time-code" inputMode={emailConfirmation ? "numeric" : undefined} maxLength={emailConfirmation ? 6 : 40} value={code}
                    onChange={(event) => setCode(event.target.value)} required />
                </Field>
              ) : recovering ? (
                <>
                  <p className="hint">A recuperação por email está disponível para o administrador. Funcionários devem pedir ao administrador para redefinir o acesso em Equipe.</p>
                  <Field label="Usuário" name="recovery-login" error={fields.login}>
                    <input id="recovery-login" value={login} maxLength={40} autoComplete="username" onChange={(event) => setLogin(event.target.value)} required />
                  </Field>
                  <Field label="Email" name="recovery-email" error={fields.email}>
                    <input id="recovery-email" type="email" value={email} maxLength={254} autoComplete="email" onChange={(event) => setEmail(event.target.value)} required />
                  </Field>
                </>
              ) : (<>
              {setup ? (
                <Field label="Seu nome" name="name" error={fields.name}>
                  <input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    maxLength={80}
                    aria-describedby={fields.name ? 'name-error' : undefined}
                  />
                </Field>
              ) : null}
              <Field label="Usuário" name="login" error={fields.login}>
                <input
                  id="login"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  maxLength={40}
                  aria-describedby={fields.login ? 'login-error' : undefined}
                />
              </Field>
              {setup ? <Field label="Email" name="setup-email" error={fields.email}>
                <input id="setup-email" type="email" value={email} maxLength={254} autoComplete="email" onChange={(event) => setEmail(event.target.value)} required />
              </Field> : null}
              <Field label="Senha" name="password" error={fields.password}>
                <input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={setup ? 'new-password' : 'current-password'}
                  maxLength={128}
                  aria-describedby={fields.password ? 'password-error' : undefined}
                />
              </Field>
              </>)}
              <ErrorMessage message={error} />
              <button className="btn primary" disabled={busy}>
                {busy ? 'Aguarde…' : challenge ? 'Confirmar acesso' : recovering ? 'Enviar link de recuperação' : setup ? 'Criar conta administrativa' : 'Entrar'}
              </button>
              {!setup ? <button type="button" className="text-btn" disabled={busy} onClick={() => {
                setError(''); setRecoveryConfirmation(null); setFields({}); setCode(''); setPassword(''); setChallenge(''); setRecovering(!recovering && !challenge);
              }}>{challenge ? 'Voltar ao login' : recovering ? 'Voltar ao login' : 'Recuperar conta'}</button> : null}
            </form>
          )}
        </div>
        {recoveryConfirmation ? <Modal title="Link de recuperação enviado" onClose={() => setRecoveryConfirmation(null)}>
          <div className="dialog-body">
            <p>Email enviado para <strong>{recoveryConfirmation.email}</strong>.</p>
            <p>{recoveryConfirmation.message}</p>
          </div>
          <footer className="dialog-foot"><button type="button" className="btn primary" onClick={() => setRecoveryConfirmation(null)}>Entendi</button></footer>
        </Modal> : null}
        <footer className="auth-foot">Horário de Maceió</footer>
      </section>
    </div>
  );
}
