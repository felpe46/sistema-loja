import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { useSession } from '../auth/useSession';
import { securityService, type Enrollment } from '../../services/security';
import { useResource } from '../../shared/useResource';
import { Empty, ErrorMessage, Field, Modal, PageHeader, ResourceStatus } from '../../shared/ui';
import { time } from '../../domain/format';

function RecoveryCodes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const [saved, setSaved] = useState(false);
  function download() {
    const url = URL.createObjectURL(new Blob(['Comanda — códigos de recuperação\nGuarde fora do computador da loja. Cada código funciona uma vez.\n\n' + codes.join('\n')], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'comanda-codigos-recuperacao.txt'; link.click(); URL.revokeObjectURL(url);
  }
  return <Modal title="Guarde seus códigos de recuperação" onClose={() => { if (saved) onClose(); }}>
    <div className="dialog-body">
      <p>Os códigos são exibidos somente agora. Cada um pode recuperar o acesso uma única vez. Guarde uma cópia fora do computador da loja.</p>
      <div className="recovery-codes">{codes.map((code) => <code key={code}>{code}</code>)}</div>
      <button type="button" className="btn secondary" onClick={download}>Baixar códigos</button>
      <label className="security-check"><input type="checkbox" checked={saved} onChange={(event) => setSaved(event.target.checked)} />Guardei os códigos em local seguro</label>
    </div>
    <footer className="dialog-foot"><button className="btn primary" disabled={!saved} onClick={onClose}>Continuar</button></footer>
  </Modal>;
}
function Devices() {
  const resource = useResource(securityService.sessions, 30000), { reload } = useSession();
  const [error, setError] = useState(''), [busy, setBusy] = useState(false), [selected, setSelected] = useState<string | null>(null);
  async function revoke() {
    if (!selected) return; setBusy(true); setError('');
    try {
      if (selected === 'others') await securityService.revokeOthers();
      else {
        const result = await securityService.revokeSession(selected);
        if (result.current) { await reload(); return; }
      }
      setSelected(null); await resource.refresh(true);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  return <section className="box security-section">
    <div className="box-top"><h2>Dispositivos conectados</h2><button className="btn secondary" onClick={() => setSelected('others')}>Encerrar meus outros acessos</button></div>
    <ResourceStatus {...resource} retry={resource.refresh} />
    {resource.data?.map((session) => <div className="row team-row" key={session.id}>
      <div className="grow"><strong>{session.name}{session.current ? ' · Este acesso' : ''}</strong>
        <small>{session.user_agent || 'Navegador'} · {session.ip}</small>
        <small>Última atividade: {time(session.last_activity)} · Expira: {time(session.expires)}</small></div>
      <button className="btn secondary danger" onClick={() => setSelected(session.id)}>Encerrar acesso</button>
    </div>)}
    {resource.data && !resource.data.length ? <Empty title="Nenhuma sessão disponível" /> : null}
    {selected ? <Modal title="Encerrar acesso" onClose={() => { if (!busy) setSelected(null); }}>
      <div className="dialog-body"><p>O dispositivo precisará entrar novamente para continuar usando a loja.</p><ErrorMessage message={error} /></div>
      <footer className="dialog-foot"><button className="btn secondary" disabled={busy} onClick={() => setSelected(null)}>Cancelar</button>
        <button className="btn primary" disabled={busy} onClick={() => void revoke()}>{busy ? 'Encerrando…' : 'Confirmar encerramento'}</button></footer>
    </Modal> : null}
  </section>;
}
export function SecurityPage() {
  const { state, reload } = useSession(), user = state.session?.user;
  const resource = useResource(securityService.account);
  const [currentPassword, setCurrentPassword] = useState(''), [newPassword, setNewPassword] = useState(''),
    [confirm, setConfirm] = useState(''), [code, setCode] = useState(''), [enrollment, setEnrollment] = useState<Enrollment | null>(null),
    [codes, setCodes] = useState<string[] | null>(null), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false);
  const restricted = user?.must_change_password || user?.needs_mfa_setup;
  async function change(event: FormEvent) {
    event.preventDefault(); setError(''); setNotice('');
    if (Array.from(newPassword).length < 8 || newPassword !== confirm) { setError('Use pelo menos 8 caracteres e confirme a mesma senha.'); return; }
    setBusy(true);
    try {
      await securityService.changePassword({ currentPassword, newPassword });
      setCurrentPassword(''); setNewPassword(''); setConfirm('');
      setNotice('Senha pessoal atualizada. Os outros acessos foram encerrados.'); await reload(); await resource.refresh(true);
    } catch (problem) { setError((problem as Error).message); }
    finally { setBusy(false); }
  }
  async function start() {
    setError(''); setBusy(true);
    try { setEnrollment(await securityService.startMfa()); }
    catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
  }
  async function enable(event: FormEvent) {
    event.preventDefault(); if (!enrollment) return; setError(''); setBusy(true);
    try {
      const result = await securityService.confirmMfa({ enrollment: enrollment.enrollment, code });
      setEnrollment(null); setCode(''); setCodes(result.recovery_codes); await reload(); await resource.refresh(true);
    } catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
  }
  async function regenerate() {
    setError(''); setBusy(true);
    try { setCodes((await securityService.recoveryCodes()).recovery_codes); await resource.refresh(true); }
    catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
  }
  return <>
    <PageHeader title="Segurança da conta" eyebrow="Meu acesso">
      {!restricted ? <Link className="btn secondary" to="/pedidos">Voltar aos pedidos</Link> : null}
    </PageHeader>
    {user?.must_change_password ? <p className="notice">Para continuar, substitua a senha temporária ou antiga por uma senha pessoal de pelo menos 8 caracteres.</p> : null}
    {user?.needs_mfa_setup && !user.must_change_password ? <p className="notice">Ative o autenticador da conta administrativa para liberar o atendimento e a administração.</p> : null}
    <ResourceStatus {...resource} retry={resource.refresh} />
    <ErrorMessage message={error} />{notice ? <p role="status">{notice}</p> : null}
    <div className="security-grid">
      <section className="box padded security-section"><h2>{user?.must_change_password ? 'Definir senha pessoal' : 'Alterar minha senha'}</h2>
        <form onSubmit={change} noValidate>
          <Field label="Senha atual" name="current-password"><input id="current-password" type="password" autoComplete="current-password" maxLength={128} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required /></Field>
          <Field label="Nova senha pessoal" name="new-password"><input id="new-password" type="password" autoComplete="new-password" maxLength={128} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required /></Field>
          <Field label="Confirmar nova senha" name="confirm-password"><input id="confirm-password" type="password" autoComplete="new-password" maxLength={128} value={confirm} onChange={(event) => setConfirm(event.target.value)} required /></Field>
          <p className="hint">Use de 8 a 128 caracteres. Uma frase com palavras aleatórias pode ser mais fácil de lembrar.</p>
          <button className="btn primary" disabled={busy}>{busy ? 'Aguarde…' : 'Salvar senha pessoal'}</button>
        </form>
      </section>
      {user?.role === 'admin' && !user.must_change_password ? <section className="box padded security-section"><h2>Autenticação em duas etapas</h2>
        {user.mfa_enabled ? <><p>{user.mfa_method === 'email' ? 'Confirmação por email ativa para ' + user.email + '.' : 'Autenticador ativo.'} Códigos de recuperação disponíveis: {resource.data?.recovery_remaining ?? '…'}.</p>
          <button className="btn secondary" disabled={busy} onClick={() => void regenerate()}>Gerar novos códigos de recuperação</button>
          <p><Link className="text-btn" to="/seguranca/historico">Ver histórico de segurança</Link></p></> : enrollment ? <form onSubmit={enable}>
          <p>Adicione esta conta ao aplicativo autenticador do seu celular.</p>
          <div className="security-qr"><QRCodeSVG value={enrollment.uri} size={192} marginSize={4} title="Configuração do autenticador Comanda" /></div>
          <p className="hint">Se não puder ler o código, informe esta chave no aplicativo:</p><code className="security-secret">{enrollment.secret}</code>
          <Field name="enrollment-code" label="Código de seis dígitos"><input id="enrollment-code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} required /></Field>
          <button className="btn primary" disabled={busy}>{busy ? 'Aguarde…' : 'Ativar autenticador'}</button>
        </form> : <><p>O código muda a cada 30 segundos e funciona pelo aplicativo autenticador, inclusive sem internet.</p>
          <button className="btn primary" disabled={busy} onClick={() => void start()}>Configurar autenticador</button></>}
      </section> : null}
    </div>
    {!restricted ? <><p className="hint">Bloqueio após {resource.data?.idle_minutes ?? '…'} minutos sem interação. Prazo máximo de {resource.data?.lifetime_hours ?? '…'} horas por acesso.</p><Devices /></> : null}
    {codes ? <RecoveryCodes codes={codes} onClose={() => setCodes(null)} /> : null}
  </>;
}
