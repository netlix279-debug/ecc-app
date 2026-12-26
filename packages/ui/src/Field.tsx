import { cloneElement, useEffect, useId, useState, type FocusEvent, type FormEvent, type ReactElement } from 'react';
import InputTanggal from './InputTanggal';
import { validateField } from './validate';

type El = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
const isField = (t: EventTarget): t is El => t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement;

/**
 * Label + input + pesan kesalahan di bawah input. `name` harus sama dengan nama field di API.
 * Kesalahan muncul begitu pengguna pindah dari field (blur) dan diperbarui selama mengetik; tidak perlu menunggu submit.
 */
export default function Field({ label, name, error, hint, children }: {
  label: string; name: string; error?: string; hint?: string; children: ReactElement<Record<string, unknown>>;
}) {
  const id = useId();
  const [local, setLocal] = useState('');
  const [touched, setTouched] = useState(false);
  const [dismissed, setDismissed] = useState('');
  useEffect(() => setDismissed(''), [error]);
  const onBlur = (e: FocusEvent<HTMLDivElement>) => { if (isField(e.target) && e.target.type !== 'checkbox') { setTouched(true); setLocal(validateField(e.target)); } };
  const onInput = (e: FormEvent<HTMLDivElement>) => {
    if (!isField(e.target)) return;
    if (error) setDismissed(error);
    if (touched || e.target.type === 'checkbox' || e.target.tagName === 'SELECT') setLocal(validateField(e.target));
  };
  const shown = local || (error && error !== dismissed ? error : '');
  const isian = children.type === 'input' && children.props.type === 'date' ? <InputTanggal {...children.props} /> : children;
  const input = cloneElement(isian as ReactElement<Record<string, unknown>>, { id, name, 'aria-invalid': shown ? true : undefined, 'aria-describedby': shown ? `${id}-e` : undefined });
  return (
    <div className={'field' + (shown ? ' has-error' : '')} onBlur={onBlur} onInput={onInput}>
      <label htmlFor={id}>{label}</label>
      {input}
      {hint && !shown && <small className="hint">{hint}</small>}
      {shown && <small id={`${id}-e`} className="field-error" role="alert">{shown}</small>}
    </div>
  );
}
