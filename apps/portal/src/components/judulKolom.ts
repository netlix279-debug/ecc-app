/**
 * Judul kolom setiap tabel tetap terlihat saat halaman atau panel digulir.
 * Tabel yang muat memakai `position: sticky` biasa (styles.css). Tabel yang lebih lebar dari tempatnya digeser ke samping di wadahnya sendiri (`data-geser`);
 * di dalam wadah seperti itu sticky tidak mengikuti halaman, jadi judulnya diturunkan di sini.
 */
export function pasangJudulKolom(root: HTMLElement) {
  let antre = 0;
  const turunkan = (t: HTMLTableElement) => {
    if (!t.tHead) return;
    const atas = (t.closest('.drawer')?.querySelector('.drawer-atas') ?? document.querySelector('.navbar'))?.getBoundingClientRect().bottom ?? 0;
    const k = t.getBoundingClientRect(), maks = k.height - t.tHead.offsetHeight - (t.tBodies[0]?.rows[t.tBodies[0].rows.length - 1]?.offsetHeight ?? 0);
    t.style.setProperty('--turun', `${Math.max(0, Math.min(atas - k.top, maks))}px`);
  };
  const ikuti = () => { cancelAnimationFrame(antre); antre = requestAnimationFrame(() => root.querySelectorAll<HTMLTableElement>('[data-geser] > table').forEach(turunkan)); };
  const ukur = () => {
    root.querySelectorAll('table').forEach((t) => {
      const w = t.parentElement!, g = getComputedStyle(w);
      const geser = getComputedStyle(t).display === 'table' && t.offsetWidth > w.clientWidth - parseFloat(g.paddingLeft) - parseFloat(g.paddingRight) + 1;
      if (w.hasAttribute('data-geser') !== geser) w.toggleAttribute('data-geser', geser);
      ro.observe(t);
    });
    ikuti();
  };
  const ro = new ResizeObserver(() => ukur());
  ro.observe(root);
  ukur();
  // capture: gulir di dalam panel samping tidak naik ke window
  window.addEventListener('scroll', ikuti, { capture: true, passive: true });
  return { ukur, lepas: () => { ro.disconnect(); cancelAnimationFrame(antre); window.removeEventListener('scroll', ikuti, { capture: true }); } };
}
