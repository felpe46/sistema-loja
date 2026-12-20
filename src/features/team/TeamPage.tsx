import { useState, type FormEvent, type ReactNode } from 'react';
import type { User } from '../../domain/models';
import { securityService, temporaryPassword } from '../../services/security';
import { shopService } from '../../services/shop';
import { useResource } from '../../shared/useResource';
import { Empty, ErrorMessage, Field, Modal, PageHeader, ResourceStatus } from '../../shared/ui';

function TeamMember({ user, inactive = false, children }: {
  user: User;
  inactive?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="row team-row">
      <span className="avatar">{user.name.slice(0, 2).toUpperCase()}</span>
      <div className="grow">
        <strong>{user.name}</strong>
        <small>{user.login}</small>
        <small>{user.email || 'Email de recuperação pendente'}</small>
      </div>
      <span className="tag">{inactive ? 'Inativo' : user.role === 'admin' ? 'Administrador' : 'Funcionário'}</span>
      {children}
    </div>
  );
}

export function TeamPage() {
  const active = useResource(shopService.staff),
    inactive = useResource(shopService.removedStaff);
  const [adding, setAdding] = useState(false),
    [removing, setRemoving] = useState<User | null>(null),
    [reactivating, setReactivating] = useState<User | null>(null),
    [resetting, setResetting] = useState<User | null>(null),
    [editingEmail, setEditingEmail] = useState<User | null>(null),
    [credentials, setCredentials] = useState<{ login: string; password: string } | null>(null),
    [notice, setNotice] = useState('');
  const [name, setName] = useState(''),
    [login, setLogin] = useState(''),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [newPassword, setNewPassword] = useState(''),
    [fields, setFields] = useState<Record<string, string>>({}),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const refreshTeam = () => Promise.all([active.refresh(true), inactive.refresh(true)]);
  function resetFeedback() {
    setError('');
    setNotice('');
    setFields({});
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Informe o nome.';
    if (!/^[a-z0-9._-]{2,40}$/.test(login))
      next.login = 'Use 2 a 40 letras minúsculas sem acento, números, pontos, hífens ou sublinhados.';
    else if (inactive.data?.some((user) => user.login === login))
      next.login = 'Este usuário está inativo. Use Reativar na lista de usuários inativos.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Informe um email válido para recuperação.';
    if (Array.from(password).length < 8) next.password = 'Use pelo menos 8 caracteres.';
    setFields(next);
    if (Object.keys(next).length) return;
    setBusy(true);
    setError('');
    try {
      await shopService.addStaff({ name, login, password, email: email.trim() });
      setNotice('Funcionário cadastrado com sucesso.');
      setCredentials({ login, password });
      setAdding(false);
      setEmail('');
      setName('');
      setLogin('');
      setPassword('');
      await refreshTeam();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveEmail(event: FormEvent) {
    event.preventDefault();
    if (!editingEmail || busy) return;
    setBusy(true); setError('');
    try {
      await securityService.updateStaffEmail(editingEmail.id, email);
      setEditingEmail(null); setEmail(''); setNotice('Email de recuperação atualizado.');
      await refreshTeam();
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  async function remove(event: FormEvent) {
    event.preventDefault();
    if (!removing || busy) return;
    setBusy(true);
    setError('');
    try {
      await shopService.removeStaff(removing.id);
      setNotice('Conta de ' + removing.name + ' movida para usuários inativos.');
      setRemoving(null);
      await refreshTeam();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function reactivate(event: FormEvent) {
    event.preventDefault();
    if (!reactivating || busy) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFields({ email: 'Informe um email válido para recuperação.' });
      return;
    }
    if (Array.from(newPassword).length < 8) {
      setFields({ newPassword: 'Use pelo menos 8 caracteres.' });
      return;
    }
    setBusy(true);
    setError('');
    setFields({});
    try {
      const result = await shopService.addStaff({
        name: reactivating.name, login: reactivating.login, password: newPassword, email: email.trim(), reactivate: true,
      });
      setNotice('Conta de ' + result.name + ' reativada com sucesso.');
      setCredentials({ login: reactivating.login, password: newPassword });
      setReactivating(null);
      setNewPassword('');
      await refreshTeam();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader title="Equipe" />
      {notice ? <p role="status">{notice}</p> : null}
      <div className="team-columns">
        <section className="box" aria-labelledby="team-active-title">
          <div className="box-top team-section-head">
            <div>
              <h2 id="team-active-title">Usuários ativos</h2>
              <p className="hint">Contas com acesso ao sistema.</p>
            </div>
            <button className="btn primary" onClick={() => {
              resetFeedback();
              setEmail('');
              setPassword(temporaryPassword());
              setAdding(true);
            }}>
              Cadastrar funcionário
            </button>
          </div>
          <ResourceStatus {...active} retry={active.refresh} />
          {active.data?.map((user) => (
            <TeamMember key={user.id} user={user}>
              {user.role === 'staff' ? <button type="button" className="btn secondary"
                aria-label={'Editar email de ' + user.name} onClick={() => {
                  resetFeedback(); setEmail(user.email || ''); setEditingEmail(user);
                }}>Email de recuperação</button> : null}
              {user.role === 'staff' ? <button type="button" className="btn secondary"
                aria-label={'Redefinir acesso de ' + user.name} onClick={() => {
                  resetFeedback(); setNewPassword(temporaryPassword()); setResetting(user);
                }}>Redefinir acesso</button> : null}
              {user.role === 'staff' ? (
                <button type="button" className="btn secondary danger"
                  aria-label={'Remover ' + user.name} onClick={() => {
                    resetFeedback();
                    setRemoving(user);
                  }}>
                  Remover
                </button>
              ) : null}
            </TeamMember>
          ))}
          {active.data && !active.data.length ? <Empty title="Nenhum usuário ativo" /> : null}
        </section>
        <section className="box" aria-labelledby="team-inactive-title">
          <div className="box-top team-section-head">
            <div>
              <h2 id="team-inactive-title">Usuários inativos</h2>
              <p className="hint">Contas removidas, com acesso bloqueado.</p>
            </div>
          </div>
          <ResourceStatus {...inactive} retry={inactive.refresh} />
          {inactive.data?.map((user) => (
            <TeamMember key={user.id} user={user} inactive>
              {user.role === 'staff' ? (
                <button type="button" className="btn secondary"
                  aria-label={'Reativar ' + user.name} onClick={() => {
                    resetFeedback();
                    setNewPassword(temporaryPassword());
                    setEmail(user.email || ''); setReactivating(user);
                  }}>
                  Reativar
                </button>
              ) : null}
            </TeamMember>
          ))}
          {inactive.data && !inactive.data.length ? (
            <Empty title="Nenhum usuário inativo">Os funcionários removidos aparecem aqui.</Empty>
          ) : null}
        </section>
      </div>
      {removing ? (
        <Modal title="Remover funcionário" onClose={() => {
          if (!busy) setRemoving(null);
        }}>
          <form onSubmit={remove}>
            <div className="dialog-body">
              <p>Remover {removing.name} da equipe?</p>
              <p>
                O acesso será bloqueado e as sessões abertas serão encerradas. O funcionário irá para
                usuários inativos e poderá ser reativado. Seus pedidos e pagamentos serão preservados.
              </p>
              <ErrorMessage message={error} />
            </div>
            <footer className="dialog-foot">
              <button type="button" className="btn secondary" disabled={busy}
                onClick={() => setRemoving(null)}>
                Cancelar
              </button>
              <button className="btn primary danger" disabled={busy}>
                {busy ? 'Removendo…' : 'Confirmar remoção'}
              </button>
            </footer>
          </form>
        </Modal>
      ) : null}
      {reactivating ? (
        <Modal title="Reativar funcionário" onClose={() => {
          if (!busy) {
            setReactivating(null);
            setNewPassword('');
          }
        }}>
          <form onSubmit={reactivate} noValidate>
            <div className="dialog-body">
              <p><strong>{reactivating.name}</strong> · Usuário: {reactivating.login}</p>
              <p className="hint">A conta voltará para usuários ativos. O nome e o histórico serão mantidos. A senha temporária vale por uma hora e deverá ser trocada no primeiro acesso.</p>
              <Field label="Email" name="reactivation-email" error={fields.email}>
                <input id="reactivation-email" type="email" value={email} maxLength={254} autoComplete="email" onChange={(event) => setEmail(event.target.value)} required />
              </Field>
              <Field label="Senha temporária" name="reactivation-password" error={fields.newPassword}>
                <input id="reactivation-password" type="text" value={newPassword} readOnly autoComplete="off" />
              </Field>
              <ErrorMessage message={error} />
            </div>
            <footer className="dialog-foot">
              <button type="button" className="btn secondary" disabled={busy} onClick={() => {
                setReactivating(null);
                setNewPassword('');
              }}>
                Cancelar
              </button>
              <button className="btn primary" disabled={busy}>
                {busy ? 'Reativando…' : 'Confirmar reativação'}
              </button>
            </footer>
          </form>
        </Modal>
      ) : null}
      {resetting ? <Modal title="Redefinir acesso do funcionário" onClose={() => { if (!busy) setResetting(null); }}>
        <form onSubmit={async (event) => {
          event.preventDefault(); if (busy) return; setBusy(true); setError('');
          try {
            await securityService.resetStaff(resetting.id, newPassword);
            setCredentials({ login: resetting.login, password: newPassword });
            setResetting(null); setNewPassword(''); setNotice('Senha temporária redefinida. Os acessos anteriores foram encerrados.');
          } catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
        }}>
          <div className="dialog-body"><p>{resetting.name} · {resetting.login}</p>
            <Field label="Senha temporária" name="reset-temporary"><input id="reset-temporary" value={newPassword} readOnly /></Field>
            <p className="hint">Os acessos serão encerrados. O funcionário terá uma hora para entrar e definir a senha pessoal.</p><ErrorMessage message={error} /></div>
          <footer className="dialog-foot"><button className="btn primary" disabled={busy}>{busy ? 'Aguarde…' : 'Confirmar redefinição'}</button></footer>
        </form>
      </Modal> : null}
      {editingEmail ? <Modal title="Email de recuperação" onClose={() => { if (!busy) setEditingEmail(null); }}>
        <form onSubmit={saveEmail}>
          <div className="dialog-body"><p>{editingEmail.name}</p>
            <Field label="Email" name="staff-recovery-email"><input id="staff-recovery-email" type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required /></Field>
            <ErrorMessage message={error} />
          </div>
          <footer className="dialog-foot"><button className="btn primary" disabled={busy}>{busy ? 'Salvando…' : 'Salvar email'}</button></footer>
        </form>
      </Modal> : null}
      {credentials ? <Modal title="Entregar acesso temporário" onClose={() => setCredentials(null)}>
        <div className="dialog-body"><p>Entregue estes dados somente ao funcionário. A senha não será exibida novamente nesta tela após fechar.</p>
          <p>Usuário: <strong>{credentials.login}</strong></p>
          <Field name="issued-temporary" label="Senha temporária"><input id="issued-temporary" value={credentials.password} readOnly /></Field>
          <p className="hint">Validade de uma hora. A troca por uma senha pessoal de pelo menos 8 caracteres será obrigatória no primeiro acesso.</p>
        </div><footer className="dialog-foot"><button className="btn primary" onClick={() => setCredentials(null)}>Concluir</button></footer>
      </Modal> : null}
      {adding ? (
        <Modal title="Cadastrar funcionário" onClose={() => {
          if (!busy) {
            setAdding(false);
            setPassword('');
          }
        }}>
          <form onSubmit={save} noValidate>
            <div className="dialog-body">
              <Field label="Nome" name="staff-name" error={fields.name}>
                <input id="staff-name" value={name} maxLength={80}
                  onChange={(event) => setName(event.target.value)} />
              </Field>
              <Field label="Usuário" name="staff-login" error={fields.login}>
                <input id="staff-login" value={login} maxLength={40} autoComplete="off"
                  autoCapitalize="none" onChange={(event) => setLogin(event.target.value)} />
              </Field>
              <Field label="Email" name="staff-email" error={fields.email}>
                <input id="staff-email" type="email" value={email} maxLength={254} autoComplete="email" onChange={(event) => setEmail(event.target.value)} required />
              </Field>
              <Field label="Senha temporária" name="staff-password" error={fields.password}>
                <input id="staff-password" type="text" value={password} readOnly autoComplete="off" />
              </Field>
              <p className="hint">A senha temporária vale por uma hora. O funcionário precisará definir sua senha pessoal no primeiro acesso.</p>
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
