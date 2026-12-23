#!/bin/bash
# Menampilkan alamat preview. Bila ada bagian yang belum siap atau mati, dibereskan dulu, jadi aman dijalankan kapan saja.
source "$(dirname "$0")/env.sh"
# web dibangun paling akhir, jadi keberadaannya menandakan persiapan selesai
[ -f apps/web/dist/index.html ] || { echo 'Menyiapkan preview, tunggu beberapa menit...'; bash .devcontainer/siapkan.sh || exit 1; }
bash .devcontainer/jalankan.sh || exit 1
tee PREVIEW.md <<T

==================== PREVIEW SIAP ====================
Klik alamatnya sambil menahan Ctrl (Mac: Cmd).

  Portal (staf dan guru) : $PORTAL_URL
  Web (publik dan siswa) : $WEB_URL

Password semua akun: $PREVIEW_PASSWORD

  SA         sa@contoh.ecc.id
  Admin      admin@contoh.ecc.id
  Staff      staff@contoh.ecc.id
  Principal  principal@contoh.ecc.id
  Guru       guru1@dummy.ecc.id   (sampai guru12)
  Siswa      siswa01@dummy.ecc.id (sampai siswa12)

Semua data hanya contoh dan terpisah dari database asli.
======================================================
T
