import { useState, type FormEvent } from 'react';
import type { User } from '../../domain/models';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { ErrorMessage, Field, Modal, PageHeader, ResourceStatus } from '../../shared/ui';
export function TeamPage() {
  const resource = useResource(shopService.staff),
    [adding, setAdding] = useState(false),
    [removing, setRemoving] = useState<User | null>(null),
    [notice, setNotice] = useState('');
  const [name, setName] = useState(''),
    [login, setLogin] = useState(''),
    [password, setPassword] = useState(''),
    [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  async function save(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Informe o nome.';
    if (!/^[a-z0-9._-]{2,40}$/.test(login))
      next.login = 'Use 2 a 40 letras minúsculas sem acento, números, pontos, hífens ou sublinhados.';
    if (password.length < 8) next.password = 'Use pelo menos 8 caracteres.';
    setFields(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError('');
    try {
      await shopService.addStaff({ name, login, password });
      setAdding(false);
      setName('');
      setLogin('');
      setPassword('');
      await resource.refresh(true);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function remove(event: FormEvent) {
    event.preventDefault();
    if (!removing || busy) return;
    setBusy(true);
    setError('');
    try {
      await shopService.removeStaff(removing.id);
      setNotice(removing.name + ' não faz mais parte da equipe.');
      setRemoving(null);
      await resource.refresh(true);
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader title="Equipe">
        <button
          className="btn primary"
          onClick={() => {
            setError('');
            setNotice('');
            setAdding(true);
          }}
        >
          Cadastrar funcionário
        </button>
      </PageHeader>
      {notice ? <p role="status">{notice}</p> : null}
      <section className="box">
        <ResourceStatus {...resource} retry={resource.refresh} />
        {resource.data?.map((user) => (
          <div className="row team-row" key={user.id}>
            <span className="avatar">{user.name.slice(0, 2).toUpperCase()}</span>
            <div className="grow">
              <strong>{user.name}</strong>
              <small>{user.login}</small>
            </div>
            <span className="tag">{user.role === 'admin' ? 'Administrador' : 'Funcionário'}</span>
            {user.role === 'staff' ? (
              <button
                type="button"
                className="btn secondary danger"
                aria-label={'Remover ' + user.name}
                onClick={() => {
                  setError('');
                  setNotice('');
                  setRemoving(user);
                }}
              >
                Remover
              </button>
            ) : null}
          </div>
        ))}
      </section>
      {removing ? (
        <Modal
          title="Remover funcionário"
          onClose={() => {
            if (!busy) setRemoving(null);
          }}
        >
          <form onSubmit={remove}>
            <div className="dialog-body">
              <p>Remover {removing.name} da equipe?</p>
              <p>
                O acesso será bloqueado e as sessões abertas serão encerradas. Os pedidos e
                pagamentos já registrados continuarão identificando este funcionário.
              </p>
              <ErrorMessage message={error} />
            </div>
            <footer className="dialog-foot">
              <button
                type="button"
                className="btn secondary"
                disabled={busy}
                onClick={() => setRemoving(null)}
              >
                Cancelar
              </button>
              <button className="btn primary danger" disabled={busy}>
                {busy ? 'Removendo…' : 'Confirmar remoção'}
              </button>
            </footer>
          </form>
        </Modal>
      ) : null}
      {adding ? (
        <Modal
          title="Cadastrar funcionário"
          onClose={() => {
            if (!busy) setAdding(false);
          }}
        >
          <form onSubmit={save} noValidate>
            <div className="dialog-body">
              <Field label="Nome" name="staff-name" error={fields.name}>
                <input
                  id="staff-name"
                  value={name}
                  maxLength={80}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field label="Usuário" name="staff-login" error={fields.login}>
                <input
                  id="staff-login"
                  value={login}
                  maxLength={40}
                  autoComplete="off"
                  autoCapitalize="none"
                  onChange={(e) => setLogin(e.target.value)}
                />
              </Field>
              <Field label="Senha" name="staff-password" error={fields.password}>
                <input
                  id="staff-password"
                  type="password"
                  value={password}
                  maxLength={128}
                  autoComplete="new-password"
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>
              <ErrorMessage message={error} />
            </div>
            <footer className="dialog-foot">
              <button className="btn primary" disabled={busy}>
                {busy ? 'Salvando…' : 'Cadastrar funcionário'}
              </button>
            </footer>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
