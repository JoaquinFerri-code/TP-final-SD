/**
 * Lista desplegable con etiqueta y error accesibles; mismo formato que `TextField`.
 */
import { useId } from 'react';

type Option = { value: string; label: string };

type Props = Omit<
  React.SelectHTMLAttributes<HTMLSelectElement>,
  'onChange' | 'value'
> & {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  /** Primera opción, vacía y no elegible (por ejemplo, "Elegí una opción"). */
  placeholder?: string;
  error?: string;
  hint?: string;
};

export function SelectField({
  label,
  value,
  options,
  onChange,
  placeholder,
  error,
  hint,
  id,
  ...select
}: Props) {
  const autoId = useId();
  const selectId = id ?? autoId;
  const hintId = hint ? `${selectId}-hint` : undefined;
  const errorId = error ? `${selectId}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;

  return (
    <div className="field">
      <label htmlFor={selectId}>{label}</label>
      <select
        {...select}
        id={selectId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      >
        {placeholder !== undefined && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="field-error">
          {error}
        </p>
      )}
    </div>
  );
}
