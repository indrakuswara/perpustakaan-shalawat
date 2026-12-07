"use client";

import { useState } from "react";
import type { TocItem } from "@/lib/toc";

export type TocKind = "bait" | "bagian";

// Butir daftar isi bersama untuk panel desktop dan dropdown mobile:
// nomor memakai --gold-deep. Untuk daftar bait, labelnya sendiri sudah
// "Bait n" sehingga angkanya diwarnai di dalam label; untuk daftar
// bagian, nomor urut ditampilkan di depan judul (aria-hidden).
// `onNavigate` menutup dropdown mobile sesudah tautan diklik (panel
// desktop tidak memakainya); `liClassName`/`linkClassName` menimpa
// geometri desktop bila pemanggil butuh tampilan lain (dropdown).
// `activeId` menandai tautan aktif (scroll-spy): tautan itu mendapat
// aria-current="true" plus font-semibold text-gold-deep. Warna gold
// HANYA tercapai bila `text-muted` dari linkClassName dibuang dulu:
// urutan kelas di JSX tidak menentukan pemenang — di stylesheet
// Tailwind `.text-muted` muncul sesudah `.text-gold-deep` (urutan
// @theme di globals.css), sehingga bila keduanya hadir, muted yang
// menang dan tautan aktif hanya tebal tanpa warna gold.
export function TocListItems({
  items,
  kind,
  onNavigate,
  activeId,
  liClassName = "text-sm",
  linkClassName = "text-muted transition hover:text-ink",
}: {
  items: TocItem[];
  kind: TocKind;
  onNavigate?: () => void;
  activeId?: string | null;
  liClassName?: string;
  linkClassName?: string;
}) {
  // Kelas tautan aktif: linkClassName tanpa token `text-muted` dan
  // `hover:text-ink` persis (bukan awalan — `text-muted-*` hipotetis
  // tidak ikut terbuang), supaya `text-gold-deep` tidak kalah di
  // stylesheet (lihat komentar di atas) dan tautan aktif tetap gold
  // saat di-hover. Disusun sebagai array lalu di-join, jadi hasil
  // akhirnya tidak pernah berawalan/berakhiran spasi.
  const activeLinkClassName = [
    ...linkClassName
      .split(/\s+/)
      .filter((t) => t !== "" && t !== "text-muted" && t !== "hover:text-ink"),
    "font-semibold",
    "text-gold-deep",
  ].join(" ");
  return (
    <>
      {items.map((item, i) => (
        <li key={item.id} className={liClassName || undefined}>
          <a
            href={`#${item.id}`}
            onClick={onNavigate}
            aria-current={item.id === activeId ? "true" : undefined}
            className={
              item.id === activeId ? activeLinkClassName : linkClassName
            }
          >
            {kind === "bait" ? (
              <>
                Bait <span className="text-gold-deep">{i + 1}</span>
              </>
            ) : (
              <>
                <span aria-hidden className="mr-2 text-gold-deep">
                  {i + 1}.
                </span>
                {item.label}
              </>
            )}
          </a>
        </li>
      ))}
    </>
  );
}

// Dropdown Daftar Isi mobile (spec 8.8): daftar yang sama dengan panel
// desktop, sticky top-0 di halaman baca (headernya statis), hanya tampil
// di bawah lg. Disembunyikan bersama panel bila hanya ada 1 item atau
// kurang (juga dijaga pemanggil, ReaderView). `activeLabel` menampilkan
// judul bagian/bait aktif di tombol (scroll-spy); `activeId` menyorot
// item aktif di dalam daftar yang terbuka.
export default function TocDropdown({
  items,
  kind,
  activeId,
  activeLabel,
}: {
  items: TocItem[];
  kind: TocKind;
  activeId?: string | null;
  activeLabel?: string | null;
}) {
  const [open, setOpen] = useState(false);
  if (items.length <= 1) return null;

  return (
    <div className="sticky top-0 z-10 mb-8 lg:hidden">
      <div className="border-y border-line bg-card/95 backdrop-blur">
        <button
          type="button"
          aria-expanded={open}
          aria-controls="toc-dropdown-list"
          aria-label="Daftar isi artikel"
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-ink"
        >
          <span className="min-w-0 truncate">
            {activeLabel ? `Daftar isi: ${activeLabel}` : "Daftar isi"}
          </span>
          <span aria-hidden className="shrink-0 text-muted">
            {open ? "▴" : "▾"}
          </span>
        </button>
        {open && (
          <ol
            id="toc-dropdown-list"
            className="max-h-72 space-y-1 overflow-y-auto border-t border-line px-4 py-2"
          >
            <TocListItems
              items={items}
              kind={kind}
              activeId={activeId}
              onNavigate={() => setOpen(false)}
              liClassName=""
              linkClassName="block py-2 text-sm text-muted transition hover:text-ink"
            />
          </ol>
        )}
      </div>
    </div>
  );
}
