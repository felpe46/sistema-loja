import { useState, type FormEvent } from 'react';
import { ErrorMessage, Field, Modal } from '../../shared/ui';
interface Value {
  qty: number;
  notes: string;
  reason?: string;
}
export function ItemForm({
  name,
  qty = 1,
  notes = '',
  paid = false,
  onSave,
  onClose,
}: {
  name: string;
  qty?: number;
  notes?: string;
  paid?: boolean;
  onSave: (value: Value) => Promise<void> | void;
  onClose: () => void;
}) {
  const [quantity, setQuantity] = useState(String(qty)),
    [observation, setObservation] = useState(notes),
    [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [fieldError, setFieldError] = useState(''),
    [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = Number(quantity);
    if (!Number.isInteger(value) || value < 1 || value > 999) {
      setFieldError('Informe de 1 a 999 unidades.');
      return;
    }
    if (paid && value < qty && !reason.trim()) {
      setError('Informe o motivo da redução.');
      return;
    }
    setBusy(true);
    setError('');
    setFieldError('');
    try {
      await onSave({ qty: value, notes: observation, reason });
      onClose();
    } catch (problem) {
      setError((problem as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title={name}
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <form onSubmit={submit} noValidate>
        <div className="dialog-body">
          <Field label="Quantidade" name="item-qty" error={fieldError}>
            <input
              id="item-qty"
              type="number"
              min={1}
              max={999}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </Field>
          <Field label="Observação" name="item-notes">
            <textarea
              id="item-notes"
              maxLength={500}
              rows={3}
              placeholder="Ex.: sem cebola, molho separado"
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
            />
          </Field>
          {paid ? (
            <Field label="Motivo, se reduzir a quantidade" name="item-reason">
              <input
                id="item-reason"
                value={reason}
                maxLength={250}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          ) : null}
          <ErrorMessage message={error} />
        </div>
        <footer className="dialog-foot">
          <button type="button" className="btn secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button className="btn primary" disabled={busy}>
            {busy ? 'Salvando…' : 'Salvar item'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
