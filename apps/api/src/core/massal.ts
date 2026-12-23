import type { Request, RequestHandler, Router } from 'express';
import { z, ZodError } from 'zod';
import { AppError } from './errors';
import { h } from './http';

export const MAKS_MASSAL = 200;
export const idMassal = z.object({ ids: z.array(z.string().uuid()).min(1).max(MAKS_MASSAL) });

/** "Wajib diisi" baru berarti bila nama isiannya ikut disebut. */
const denganIsian = (pesan: string, isian?: string) => (isian && pesan.startsWith('Wajib diisi') ? `${isian[0]!.toUpperCase()}${isian.slice(1).replace(/_/g, ' ')}: ${pesan}` : pesan);

/** Alasan yang bisa dibaca pengguna untuk satu item yang gagal di tengah persetujuan massal. */
export function alasanGagal(e: unknown): string {
  if (e instanceof AppError) return denganIsian(e.message, e.field);
  if (e instanceof ZodError) return denganIsian(e.issues[0]?.message ?? 'Isian tidak valid.', e.issues[0]?.path.join(' '));
  if ((e as { code?: string })?.code === '23505') return 'Data sudah ada.';
  console.error(e);
  return 'Terjadi kesalahan pada server.';
}

/** `judul` dan `ket` tampil di popup dan daftar yang gagal. Tanggal ditulis ISO; portal yang memformatnya. */
export interface BarisMassal { id: string; judul: string; ket: string; boleh: boolean }

/**
 * "Setujui semua" untuk satu antrean: `GET {dasar}/bisa-disetujui` memberi daftar untuk popup, `POST {dasar}/setujui-banyak` menyetujui persis id yang ditampilkan.
 * `izin` menjaga kedua rute. `setujui` harus memeriksa aturan per item, mengunci barisnya, dan memakai transaksinya sendiri, sehingga satu yang gagal tidak membatalkan yang lain.
 * Pasang sebelum rute `/:id`.
 */
export function ruteSetujuiSemua(r: Router, dasar: string, { izin, daftar, setujui }: { izin: RequestHandler[]; daftar: (req: Request) => Promise<BarisMassal[]>; setujui: (req: Request, id: string) => Promise<unknown> }) {
  r.get(`${dasar}/bisa-disetujui`, ...izin, h(async (req, res) => {
    const semua = await daftar(req);
    const boleh = semua.filter((x) => x.boleh);
    res.json({ items: boleh.slice(0, MAKS_MASSAL).map(({ boleh: _, ...x }) => x), total: boleh.length, dilewati: semua.length - boleh.length });
  }));
  r.post(`${dasar}/setujui-banyak`, ...izin, h(async (req, res) => {
    const { ids } = idMassal.parse(req.body);
    let disetujui = 0;
    const gagal: { id: string; alasan: string }[] = [];
    for (const id of new Set(ids)) {
      try { await setujui(req, id); disetujui++; } catch (e) { gagal.push({ id, alasan: alasanGagal(e) }); }
    }
    res.json({ disetujui, gagal });
  }));
}
