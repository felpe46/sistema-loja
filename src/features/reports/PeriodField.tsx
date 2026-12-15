import { useId, useState } from 'react';
import { dateLabel } from '../../domain/format';

function parsePeriod(text: string, mode: 'date' | 'month') {
  const match = text.match(mode === 'date' ? /^(\d{2})\/(\d{2})\/(\d{4})$/ : /^(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const [, first, second, third] = match;
  const year = Number(mode === 'date' ? third : second),
    month = Number(mode === 'date' ? second : first),
    day = mode === 'date' ? Number(first) : 1;
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`,
    date = new Date(`${iso}-${String(day).padStart(2, '0')}T12:00:00Z`);
  if (date.getUTCDate() !== day) return null;
  return mode === 'date' ? `${iso}-${String(day).padStart(2, '0')}` : iso;
}

export function PeriodField({ mode, value, max, onChange, label = 'Período de movimento', calendarLabel }: {
  mode: 'date' | 'month';
  value: string;
  max: string;
  onChange: (value: string) => void;
  label?: string;
  calendarLabel?: string;
}) {
  const id = useId(),
    [draft, setDraft] = useState({ source: value, text: dateLabel(value), error: '' });
  const text = draft.source === value ? draft.text : dateLabel(value),
    error = draft.source === value ? draft.error : '',
    format = mode === 'date' ? 'DD/MM/AAAA' : 'MM/AAAA';
  function validate(text: string) {
    const parsed = parsePeriod(text, mode);
    if (!parsed) return `Informe ${mode === 'date' ? 'uma data válida' : 'um mês válido'} no formato ${format}.`;
    return parsed > max ? `Não é permitido selecionar ${mode === 'date' ? 'datas futuras' : 'meses futuros'}.` : '';
  }
  return (
    <div className="period-field">
      <label htmlFor={id}>{label}</label>
      <div className="period-entry">
        <div className="period-input">
          <input
            id={id}
            type="text"
            value={text}
            placeholder={format}
            maxLength={mode === 'date' ? 10 : 7}
            autoComplete="off"
            disabled={!max}
            aria-invalid={!!error || undefined}
            aria-describedby={error ? id + '-error' : undefined}
            onChange={(event) => {
              const next = event.target.value,
                parsed = parsePeriod(next, mode);
              setDraft({ source: value, text: next, error: parsed ? validate(next) : '' });
              if (parsed && !validate(next)) onChange(parsed);
            }}
            onBlur={() => setDraft({ source: value, text, error: validate(text) })}
          />
          <span className="period-calendar">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.5" aria-hidden="true">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M3 11h18M8 3v4m8-4v4" />
            </svg>
            <input
              type={mode}
              value={error ? '' : value}
              max={max}
              disabled={!max}
              aria-label={calendarLabel ?? (mode === 'date' ? 'Selecionar dia no calendário' : 'Selecionar mês no calendário')}
              onChange={(event) => {
                if (event.target.value) {
                  const next = event.target.value,
                    nextText = dateLabel(next),
                    error = validate(nextText);
                  setDraft({ source: error ? value : next, text: nextText, error });
                  if (!error) onChange(next);
                }
              }}
            />
          </span>
        </div>
        {error ? <small id={id + '-error'} className="field-error" role="alert">
          {error}
        </small> : null}
      </div>
    </div>
  );
}
