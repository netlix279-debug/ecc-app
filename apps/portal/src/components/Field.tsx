import { cloneElement, useId, type ReactElement } from 'react';

/** Label + input + pesan kesalahan tepat di bawah input. `name` harus sama dengan nama field di API. */
export default function Field({ label, name, error, hint, children }: {
  label: string; name: string; error?: string; hint?: string; children: ReactElement<Record<string, unknown>>;
}) {
  const id = useId();
  const input = cloneElement(children, { id, name, 'aria-invalid': error ? true : undefined, 'aria-describedby': error ? `${id}-e` : undefined });
  return (
    <div className={'field' + (error ? ' has-error' : '')}>
      <label htmlFor={id}>{label}</label>
      {input}
      {hint && !error && <small className="hint">{hint}</small>}
      {error && <small id={`${id}-e`} className="field-error" role="alert">{error}</small>}
    </div>
  );
}
