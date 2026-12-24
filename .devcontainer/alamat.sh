#!/bin/bash
# Menampilkan alamat preview. Bila ada bagian yang belum siap atau mati, dibereskan dulu, jadi aman dijalankan kapan saja.
source "$(dirname "$0")/env.sh"
# web dibangun paling akhir, jadi keberadaannya menandakan persiapan selesai
[ -f apps/web/dist/index.html ] || { echo 'Menyiapkan preview, tunggu beberapa menit...'; bash .devcontainer/siapkan.sh || exit 1; }
bash .devcontainer/jalankan.sh || exit 1
# Coba alamatnya dari luar seperti browser, supaya masalah penerusan port langsung ketahuan
if [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_TOKEN:-}" ]; then
  for u in "$PORTAL_URL" "$WEB_URL"; do
    for i in 1 2 3 4 5; do
      kode=$(curl -s -m 10 -o /dev/null -w '%{http_code}' -H "X-Github-Token: $GITHUB_TOKEN" "$u/"); [ "$kode" = 200 ] && break; sleep 2
    done
    echo "Cek dari luar: $u = $kode"
  done
fi
tee PREVIEW.md <<T

==================== PREVIEW SIAP ====================
Klik alamatnya sambil menahan Ctrl (Mac: Cmd).

  Portal (staf dan guru) : $PORTAL_URL
  Web (publik dan siswa) : $WEB_URL

Password semua akun: $PREVIEW_PASSWORD

Buka di Portal:
  SA                            sa@contoh.ecc.id
  Admin                         admin@contoh.ecc.id
  Principal                     principal@dummy.ecc.id
  Koordinator Program Inggris   koor.inggris@dummy.ecc.id
  Koordinator Bimbel dan Coding koor.bimbel@dummy.ecc.id
  Koordinator Level Inggris     level.inggris@dummy.ecc.id
  Koordinator Level Bimbel      level.bimbel@dummy.ecc.id
  Front Office                  front@dummy.ecc.id
  HR dan Keuangan               keuangan@dummy.ecc.id
  Staff                         staff@dummy.ecc.id
  Guru                          guru1@dummy.ecc.id (sampai guru12)

Buka di Web:
  Siswa                         siswa01@dummy.ecc.id (sampai siswa12)

Semua data hanya contoh dan terpisah dari database asli.
======================================================
T
