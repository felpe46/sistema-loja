import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
export function PageHeader({
  title,
  eyebrow = 'Administração',
  children,
}: {
  title: string;
  eyebrow?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
      </div>
      {children}
    </header>
  );
}
export function ErrorMessage({ message }: { message: string }) {
  return message ? (
    <p className="error" role="alert">
      {message}
    </p>
  ) : null;
}
export function ResourceStatus({
  loading,
  error,
  retry,
}: {
  loading: boolean;
  error: string;
  retry: () => unknown;
}) {
  if (loading)
    return (
      <p role="status" className="padded muted">
        Carregando…
      </p>
    );
  return error ? (
    <div className="padded">
      <ErrorMessage message={error} />
      <button className="btn secondary" onClick={() => void retry()}>
        Tentar novamente
      </button>
    </div>
  ) : null;
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Field({
  label,
  name,
  error,
  children,
}: {
  label: string;
  name: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      {children}
      {error ? (
        <small id={name + '-error'} className="field-error" role="alert">
          {error}
        </small>
      ) : null}
    </div>
  );
}
export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const dialog = ref.current,
      previous = document.activeElement as HTMLElement | null;
    dialog?.showModal();
    return () => {
      dialog?.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="dialog-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
          ×
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function BackLink({ to, label = 'Voltar' }: { to: string; label?: string }) {
  return (
    <Link className="btn secondary" to={to}>
      {label}
    </Link>
  );
}
