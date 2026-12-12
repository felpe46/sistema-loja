import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { useSession } from './useSession';
import { authService } from '../../services/shop';
import { ErrorMessage, Field } from '../../shared/ui';
export function LoginPage() {
  const { state, authenticate } = useSession();
  const [name, setName] = useState(''),
    [login, setLogin] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  if (state.session?.user) return <Navigate to="/pedidos" replace />;
  const setup = state.session?.setup ?? false;
  async function save(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (setup && !name.trim()) next.name = 'Informe seu nome.';
    if (!login.trim()) next.login = 'Informe seu usuário.';
    if (!password || (setup && password.length < 8))
      next.password = setup ? 'Use pelo menos 8 caracteres.' : 'Informe sua senha.';
    setFields(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError('');
    try {
      const result = setup
        ? await authService.setup(name, login, password)
        : await authService.login(login, password);
      authenticate(result.user);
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
          <h1>{setup ? 'Configure o balcão' : 'Entrar no balcão'}</h1>
          <p className="lead">
            {setup
              ? 'Crie sua conta administrativa.'
              : 'Use sua conta da loja para acessar os pedidos e o caixa.'}
          </p>
          {setup && !state.session?.local ? (
            <p className="notice">
              Abra pelo localhost no computador da loja para criar o administrador.
            </p>
          ) : (
            <form onSubmit={save} noValidate>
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
              <ErrorMessage message={error} />
              <button className="btn primary" disabled={busy}>
                {busy ? 'Entrando…' : setup ? 'Criar conta administrativa' : 'Entrar'}
              </button>
            </form>
          )}
        </div>
        <footer className="auth-foot">Horário de Maceió</footer>
      </section>
    </div>
  );
}
