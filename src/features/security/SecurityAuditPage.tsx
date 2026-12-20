import { useState } from 'react';
import { securityService, type SecurityEvent } from '../../services/security';
import { useResource } from '../../shared/useResource';
import { BackLink, Empty, ErrorMessage, PageHeader, ResourceStatus } from '../../shared/ui';
const labels: Record<string, string> = {
  account_created: 'Conta criada', account_reactivated: 'Conta reativada', account_deactivated: 'Conta desativada',
  login_failed: 'Tentativa de login rejeitada', login_succeeded: 'Login realizado', login_mfa_succeeded: 'Login com autenticador',
  login_after_password_reset: 'Primeiro login após redefinir a senha',
  login_remembered_browser: 'Login em navegador já confirmado',
  mfa_failed: 'Código de autenticação rejeitado', mfa_enrollment_failed: 'Configuração do autenticador rejeitada',
  password_changed: 'Senha pessoal alterada', password_change_failed: 'Troca de senha rejeitada',
  identity_confirmed: 'Identidade confirmada', identity_failed: 'Confirmação rejeitada', mfa_enabled: 'Autenticador ativado',
  recovery_codes_regenerated: 'Códigos de recuperação substituídos', admin_recovered: 'Conta administrativa recuperada',
  password_reset_requested: 'Link de redefinição solicitado', password_reset_completed: 'Senha redefinida por email',
  recovery_email_updated: 'Email de recuperação atualizado',
  recovery_failed: 'Recuperação rejeitada', temporary_password_reset: 'Senha temporária redefinida', session_revoked: 'Acesso encerrado',
  other_sessions_revoked: 'Outros acessos encerrados', logout: 'Saída do sistema', sensitive_refund: 'Estorno registrado',
  sensitive_deleteOrder: 'Pedido excluído', sensitive_closeDay: 'Movimento encerrado',
};
const date = (at: number) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Maceio' }).format(at);
export function SecurityAuditPage() {
  const resource = useResource(securityService.audit), [extra, setExtra] = useState<SecurityEvent[]>([]),
    [error, setError] = useState(''), [busy, setBusy] = useState(false), [finished, setFinished] = useState(false);
  const events = [...(resource.data ?? []), ...extra];
  async function more() {
    if (!events.length) return; setBusy(true); setError('');
    try {
      const result = await securityService.auditBefore(events[events.length - 1].id);
      setExtra((previous) => [...previous, ...result]); setFinished(result.length < 50);
    } catch (problem) { setError((problem as Error).message); } finally { setBusy(false); }
  }
  return <>
    <PageHeader title="Histórico de segurança"><BackLink to="/seguranca" /></PageHeader>
    <section className="box">
      <ResourceStatus {...resource} retry={resource.refresh} />
      {events.map((event) => <div className="row security-event" key={event.id}>
        <div className="grow"><strong>{labels[event.event] || 'Evento de segurança'}</strong>
          <small>{date(event.at)} · {event.actor_name || 'Não autenticado'}{event.target_name ? ' → ' + event.target_name : ''}</small>
          <small>{event.ip} · {event.device}</small></div>
        <span className="tag">{event.success ? 'Concluído' : 'Rejeitado'}</span>
      </div>)}
      {resource.data && !events.length ? <Empty title="Nenhum evento registrado" /> : null}
      <ErrorMessage message={error} />
      {!finished && (resource.data?.length ?? 0) >= 50 ? <div className="padded"><button className="btn secondary" disabled={busy} onClick={() => void more()}>{busy ? 'Carregando…' : 'Carregar eventos anteriores'}</button></div> : null}
    </section>
    <p className="hint">Os últimos 90 dias são mantidos. Senhas, códigos e identificadores secretos de sessão não são registrados.</p>
  </>;
}
