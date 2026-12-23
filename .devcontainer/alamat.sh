#!/bin/bash
source "$(dirname "$0")/env.sh"
cat <<T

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
