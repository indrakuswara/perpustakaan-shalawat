"use client";

import { useEffect, useRef, useState } from "react";
import { pickActiveId } from "@/lib/toc-active";
import type { TocItem } from "@/lib/toc";
import TocDropdown, { TocListItems, type TocKind } from "./TocDropdown";

// Daftar isi mengambang dengan scroll-spy (spec 11.2, Task 2):
// satu IntersectionObserver dengan band rootMargin "-15% 0px -75% 0px"
// mengamati tiap target section/bait; id aktif dipilih pickActiveId
// (Task 1, murni, tanpa DOM). Top yang dibandingkan adalah top hidup
// (dibaca ulang dari DOM di tiap callback, bukan top waktu entri).
// Panel desktop dan dropdown mobile memakai state aktif yang sama.
export default function TableOfContents({
  items,
  kind,
}: {
  items: TocItem[];
  kind: TocKind;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const listRef = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    const itemIds = items.map((item) => item.id);
    const visible = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            visible.set(entry.target.id, entry.boundingClientRect.top);
          } else {
            visible.delete(entry.target.id);
          }
        }
        // Top simpanan bisa usang: observer threshold 0 hanya menembak
        // saat target masuk/keluar band, bukan selama target bergeser
        // di dalam band — di batas section, top simpanan section lama
        // (waktu masuk band) seri dengan top section baru dan section
        // lama yang menang. Sebelum memilih id aktif, baca ulang top
        // semua id yang masih terlihat dari DOM hidup; id yang
        // elemennya sudah tidak ada dibuang.
        for (const id of [...visible.keys()]) {
          const el = document.getElementById(id);
          if (el) {
            visible.set(id, el.getBoundingClientRect().top);
          } else {
            visible.delete(id);
          }
        }
        setActiveId(
          pickActiveId(
            [...visible.entries()].map(([id, top]) => ({ id, top })),
            itemIds,
          ),
        );
      },
      { rootMargin: "-15% 0px -75% 0px" },
    );
    for (const item of items) {
      const el = document.getElementById(item.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [items]);

  // Jaga tautan aktif tetap terlihat di dalam daftar (bukan halaman):
  // scrollIntoView block "nearest" hanya menggeser <ol> bila perlu.
  useEffect(() => {
    if (!activeId) return;
    const link = listRef.current?.querySelector('a[aria-current="true"]');
    link?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  const activeLabel =
    items.find((item) => item.id === activeId)?.label ?? null;

  return (
    <>
      <div className="hidden lg:block">
        <nav aria-label="Daftar isi">
          <p className="text-sm font-semibold tracking-wide text-label uppercase">
            Daftar isi
          </p>
          <ol
            ref={listRef}
            className="mt-3 max-h-[calc(100vh-120px)] space-y-2 overflow-y-auto pr-1"
          >
            <TocListItems items={items} kind={kind} activeId={activeId} />
          </ol>
        </nav>
      </div>
      <TocDropdown
        items={items}
        kind={kind}
        activeId={activeId}
        activeLabel={activeLabel}
      />
    </>
  );
}
