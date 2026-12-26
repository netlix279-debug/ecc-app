import { checkEmail, checkNama, checkPassword, checkPhone, checkTglLahir } from '@ecc/shared';
import { tgl } from './format';

type El = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const isPhone = (el: El) => el.dataset.kind === 'phone' || (el instanceof HTMLInputElement && el.type === 'tel') || /(^|_)hp(_|$)/.test(el.name);

/** Pesan Indonesia untuk satu input (kosong bila valid): aturan HTML (wajib, panjang, rentang) ditambah aturan nama, HP, dan email. */
export function validateField(el: El): string {
  const v = el.validity;
  if (v.valueMissing) return el instanceof HTMLSelectElement || el.type === 'radio' ? 'Wajib dipilih' : el.type === 'file' ? 'Wajib memilih file' : el.type === 'checkbox' ? 'Wajib dicentang' : 'Wajib diisi';
  const value = el.type === 'checkbox' || el.type === 'file' ? '' : el.value;
  if (value.trim() !== '') {
    if (el.dataset.kind === 'rupiah') {
      const n = Number(value.replace(/\D/g, '')), { min, max } = el.dataset, rp = (x: string) => `Rp ${Number(x).toLocaleString('id-ID')}`;
      return min && n < Number(min) ? `Minimal ${rp(min)}` : max && n > Number(max) ? `Maksimal ${rp(max)}` : '';
    }
    if (el.dataset.kind === 'sekolah' && el.dataset.diubah) {
      if (el.dataset.belum) return 'Pilih sekolahnya dari daftar, atau pilih “Sekolah lain”';
      if (value.replace(/[^a-z]/gi, '').length < 3) return 'Tulis nama lengkap sekolahnya';
    }
    if (el.dataset.kind === 'lahir') return checkTglLahir(value) ?? '';
    if (el.dataset.kind === 'password') return checkPassword(value, Number(el.dataset.min)) ?? '';
    if (!el.dataset.kind && el.dataset.min && value.trim().length < Number(el.dataset.min)) return `Minimal ${el.dataset.min} karakter`;
    if (el.dataset.kind === 'nama') { const m = checkNama(value, el.dataset.label ?? 'Nama'); if (m) return m; }
    else if (isPhone(el)) { const m = checkPhone(value); if (m) return m; }
    else if (el instanceof HTMLInputElement && el.type === 'email') { const m = checkEmail(value); if (m) return m; }
  }
  if (!el.willValidate || el.checkValidity()) return '';
  if (v.typeMismatch) return el.type === 'email' ? 'Format email tidak valid' : 'Format tidak valid';
  if (v.tooShort) return `Minimal ${(el as HTMLInputElement).minLength} karakter`;
  if (v.tooLong) return `Maksimal ${(el as HTMLInputElement).maxLength} karakter`;
  if (el instanceof HTMLInputElement && (el.type === 'date' || el.type === 'month') && (v.rangeUnderflow || v.rangeOverflow)) {
    const batas = v.rangeUnderflow ? el.min : el.max;
    return `Paling ${v.rangeUnderflow ? 'awal' : 'lambat'} ${el.type === 'month' ? tgl(`${batas}-01`).slice(2) : tgl(batas)}`;
  }
  if (v.rangeUnderflow) return `Minimal ${(el as HTMLInputElement).min}`;
  if (v.rangeOverflow) return `Maksimal ${(el as HTMLInputElement).max}`;
  if (v.badInput) return 'Isi dengan angka yang valid';
  if (v.patternMismatch) return 'Format tidak sesuai';
  return 'Isian tidak valid';
}

/** Memeriksa semua input ber-`name` di dalam sebuah elemen (form atau satu langkah form). */
export function collectErrors(root: HTMLElement | null): Record<string, string> {
  const out: Record<string, string> = {};
  root?.querySelectorAll<El>('input, select, textarea').forEach((el) => { if (el.name && el.willValidate) { const m = validateField(el); if (m) out[el.name] ??= m; } });
  return out;
}
