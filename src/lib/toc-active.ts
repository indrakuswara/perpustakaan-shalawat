// Pure helper untuk scroll-spy TOC: dari target yang sedang terlihat di
// observer band, pilih id section aktif.
// - visible: target yang sedang beririsan dengan band, masing-masing dengan
//   boundingClientRect.top (px, relatif ke viewport).
// - itemIds: urutan id TOC yang dikenal.
// Aturan: id dengan top >= 0 terkecil; kalau semua top < 0, id dengan top
// terbesar (baru saja lewat viewport top); visible kosong atau tidak ada id
// yang dikenal -> null. Seri top dimenangkan id paling awal di itemIds.
export function pickActiveId(
  visible: Array<{ id: string; top: number }>,
  itemIds: string[],
): string | null {
  const order = new Map(itemIds.map((id, i) => [id, i]));
  const known = visible.filter((v) => order.has(v.id));
  if (known.length === 0) return null;

  const above = known.filter((v) => v.top >= 0);
  const pool = above.length > 0 ? above : known;
  const better =
    above.length > 0
      ? (a: { id: string; top: number }, b: { id: string; top: number }) =>
          a.top < b.top ||
          (a.top === b.top && order.get(a.id)! < order.get(b.id)!)
      : (a: { id: string; top: number }, b: { id: string; top: number }) =>
          a.top > b.top ||
          (a.top === b.top && order.get(a.id)! < order.get(b.id)!);

  let best = pool[0];
  for (const v of pool.slice(1)) {
    if (better(v, best)) best = v;
  }
  return best.id;
}
