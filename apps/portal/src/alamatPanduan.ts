/** Alamat panduan untuk sebuah halaman: /siswa -> /panduan/siswa, / -> /panduan/dashboard. */
export const alamatPanduan = (to: string) => `/panduan/${to === '/' ? 'dashboard' : to.slice(1)}`;
