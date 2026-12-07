import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  runId,
  testTitle,
  slugify,
  loginAsAdmin,
  createDraftArticle,
  publishArticle,
  cleanupArticle,
  fillUnitLayers,
} from "./helpers";

// Warna gold-deep dari token `--gold-deep` di src/app/globals.css,
// dikembalikan dalam bentuk rgb seperti getComputedStyle(...).color.
// Token dibaca dari file (bukan hardcode) supaya tes ikut berubah bila
// tokennya diganti.
function goldDeepRgb(): string {
  const css = readFileSync(
    join(__dirname, "../src/app/globals.css"),
    "utf8",
  );
  const m = css.match(/--gold-deep:\s*#([0-9a-fA-F]{6})/);
  if (!m) throw new Error("--gold-deep token not found in globals.css");
  const n = parseInt(m[1], 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

// Tunggu scrollY stabil di nilai yang diharapkan: sampel dua kali
// berjarak 400 ms; bila TOC auto-scroll (salah) menggeser window di
// rentang itu, hasilnya false dan waitForFunction mengulang sampai
// timeout — jadi tidak bisa false-pass seperti waitForTimeout tetap.
async function waitForScrollStable(
  page: Page,
  expectedY: number,
): Promise<void> {
  await page.waitForFunction(
    (expected) =>
      new Promise<boolean>((resolve) => {
        const first = window.scrollY;
        setTimeout(() => {
          resolve(first === expected && window.scrollY === expected);
        }, 400);
      }),
    expectedY,
    { timeout: 10_000 },
  );
}

// Kotak tautan aktif vs kotak <ol> TOC desktop; dipakai untuk
// memastikan tautan aktif terlihat DI DALAM daftar (auto-scroll).
async function activeLinkBox(page: Page): Promise<{
  olTop: number;
  olBottom: number;
  linkTop: number;
  linkBottom: number;
} | null> {
  return page.evaluate(() => {
    const ol = document.querySelector('nav[aria-label="Daftar isi"] ol');
    const a = document.querySelector(
      'nav[aria-label="Daftar isi"] a[aria-current="true"]',
    );
    if (!ol || !a) return null;
    const o = ol.getBoundingClientRect();
    const r = a.getBoundingClientRect();
    return {
      olTop: o.top,
      olBottom: o.bottom,
      linkTop: r.top,
      linkBottom: r.bottom,
    };
  });
}

// Tambah unit teks ke satu section lalu isi placeholder teksnya.
// `buttonNth`: indeks tombol "+ Tambah unit" section itu.
// `firstNth`: indeks placeholder global unit pertama section itu.
// `count`: jumlah unit yang harus ada di section itu sesudahnya;
// unit pertama section sudah ada (dari createDraftArticle atau dari
// "+ Tambah bagian"), sisanya ditambah lewat tombol.
async function fillTextSection(
  page: Page,
  id: string,
  buttonNth: number,
  firstNth: number,
  count: number,
  tag: string,
): Promise<void> {
  const textPlaceholder = page.getByPlaceholder("Teks biasa / keterangan…");
  const addUnit = page
    .getByRole("button", { name: "+ Tambah unit" })
    .nth(buttonNth);
  for (let k = 0; k < count; k++) {
    if (k > 0) await addUnit.click();
    await textPlaceholder
      .nth(firstNth + k)
      .fill(`Unit dummy E2E ${id} ${tag}-${k + 1}.`);
  }
}

// Scroll-spy TOC (Task 2): TableOfContents memakai IntersectionObserver
// (band -15%..-75%) + pickActiveId; tautan aktif ditandai
// aria-current="true", tombol mobile menampilkan judul bagian aktif.
//
// Artikel sementara: 2 section x 16 unit teks = 32 unit total (> 30)
// sehingga buildTocItems mengembalikan kind "bagian" dengan 2 item
// (judul section). Unit teks saja sudah cukup: total unit menghitung
// SEMUA unit, dan kind "bagian" tidak butuh unit Arab.
//
// Di production blok ini SKIP: pola temp-article tidak dipakai di sana.
const isProductionTarget = (process.env.PLAYWRIGHT_BASE_URL ?? "").includes(
  "perpustakaan-shalawat.vercel.app",
);

test.describe.serial("toc scroll-spy", () => {
  const id = runId();
  const title = testTitle(id);
  let slug = slugify(title);
  let articleId: string | null = null;
  const section1Title = "Bagian dummy";
  const section2Title = "Bagian Kedua Scrollspy";
  const section1Anchor = "bagian-bagian-dummy";
  const section2Anchor = "bagian-bagian-kedua-scrollspy";
  const unitsPerSection = 16;

  // Pola cleanup + verifikasi yang sama dengan blok temp di
  // redesign.spec.ts: afterAll selalu jalan walau test gagal, dan
  // verifikasi TIDAK dibungkus try/catch supaya kebocoran gagal keras.
  test.afterAll(async ({ browser }) => {
    if (!articleId) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await cleanupArticle(page, articleId);
      await page.goto("/admin/articles");
      await expect(page).not.toHaveURL(/\/admin\/login/);
      await expect(page.getByText(title, { exact: true })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("desktop: scroll ke section 2 menandai TOC aktif tanpa lompat halaman", async ({
    page,
  }) => {
    test.skip(
      isProductionTarget,
      "temp-article pattern; no deterministic multi-section article in production",
    );
    test.skip(
      !process.env.E2E_ADMIN_EMAIL || !process.env.E2E_ADMIN_PASSWORD,
      "needs admin credentials",
    );
    await test.step("Buat artikel sementara 2 section x 16 unit teks", async () => {
      await loginAsAdmin(page);
      const created = await createDraftArticle(page, title);
      articleId = created.id;
      // Unit 1 section 1 sudah berisi teks dari createDraftArticle;
      // timpa dengan teks dummy bernomor supaya tiap unit satu baris.
      await fillTextSection(page, id, 0, 0, unitsPerSection, "S1");
      // Tombol "Tambah bagian" memakai plus full-width (U+FF0B),
      // jadi dicocokkan dengan regex, bukan string persis.
      await page
        .getByRole("button", { name: /Tambah bagian/ })
        .click();
      await page.getByLabel("Judul bagian 2").fill(section2Title);
      await fillTextSection(
        page,
        id,
        1,
        unitsPerSection,
        unitsPerSection,
        "S2",
      );
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().includes(`/admin/articles/${articleId}`),
        ),
        page.getByRole("button", { name: "Simpan perubahan" }).click(),
      ]);
      await expect(page.getByText("Perubahan tersimpan.")).toBeVisible();
    });
    await test.step("Publish dan temukan slug asli", async () => {
      await publishArticle(page, articleId!);
      await expect(
        page.getByText("Artikel berhasil dipublish."),
      ).toBeVisible();
      await page.goto("/shalawat");
      const card = page
        .locator('a[href^="/baca/"]')
        .filter({ has: page.locator("h3", { hasText: title }) })
        .first();
      await expect(card).toBeVisible();
      const href = await card.getAttribute("href");
      if (href) slug = href.replace("/baca/", "");
    });
    await test.step("Buka halaman baca artikel sementara", async () => {
      await page.goto(`/baca/${slug}`);
      await expect(page).toHaveURL(`/baca/${slug}`);
      // TOC kind "bagian": dua tautan judul section.
      await expect(
        page.locator(`nav[aria-label="Daftar isi"] a[href="#${section1Anchor}"]`),
      ).toBeVisible();
      await expect(
        page.locator(`nav[aria-label="Daftar isi"] a[href="#${section2Anchor}"]`),
      ).toBeVisible();
    });
    await test.step("Scroll ke section 2: hanya tautannya yang aktif", async () => {
      await page.evaluate((anchor) => {
        document.getElementById(anchor)?.scrollIntoView({ behavior: "instant" });
      }, section2Anchor);
      const scrollYAfterScroll = await page.evaluate(() => window.scrollY);
      const nav = page.locator('nav[aria-label="Daftar isi"]');
      const link2 = nav.getByRole("link", { name: section2Title });
      const link1 = nav.getByRole("link", { name: section1Title });
      await expect(link2).toHaveAttribute("aria-current", "true");
      await expect(link1).not.toHaveAttribute("aria-current", "true");
      // Warna tautan aktif HARUS gold-deep hasil komputasi, bukan cuma
      // tebal: regresi sebelumnya — `text-muted` menang atas
      // `text-gold-deep` di stylesheet — lolos dari assertion
      // aria-current saja. Dipoll, bukan dibaca sekali: tautan punya
      // kelas `transition`, jadi saat activeId berubah warnanya
      // beranimasi dari muted ke gold-deep selama ~150 ms dan
      // getComputedStyle di tengah transisi mengembalikan warna
      // antara (hasilnya nondeterministik antar run).
      await expect
        .poll(
          () => link2.evaluate((el) => getComputedStyle(el).color),
          { timeout: 5_000 },
        )
        .toBe(goldDeepRgb());
      // Auto-scroll TOC tidak boleh menggerakkan halaman: polling
      // stabilitas scrollY (bukan jeda tetap) supaya efek
      // scrollIntoView({ block: "nearest" }) yang telat di run lambat
      // tetap tertangkap, bukan false-pass.
      await waitForScrollStable(page, scrollYAfterScroll);
      const scrollYAfterSpy = await page.evaluate(() => window.scrollY);
      expect(scrollYAfterSpy).toBe(scrollYAfterScroll);
      // Tautan aktif terlihat di dalam wadah <ol> TOC (bukan di luar).
      const boxes = await activeLinkBox(page);
      expect(boxes).not.toBeNull();
      expect(boxes!.linkTop).toBeGreaterThanOrEqual(boxes!.olTop - 1);
      expect(boxes!.linkBottom).toBeLessThanOrEqual(boxes!.olBottom + 1);
    });
    await test.step("Tidak ada overflow horizontal di 1280px", async () => {
      const r = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
      }));
      expect(r.sw).toBe(r.iw);
    });
  });

  test("mobile 392px: tombol menampilkan judul section aktif", async ({
    page,
  }) => {
    test.skip(
      isProductionTarget,
      "temp-article pattern; no deterministic multi-section article in production",
    );
    test.skip(!articleId, "no test article was created");
    await page.setViewportSize({ width: 392, height: 800 });
    await test.step("Buka halaman baca lalu scroll ke section 2", async () => {
      await page.goto(`/baca/${slug}`);
      await expect(page).toHaveURL(`/baca/${slug}`);
      await page.evaluate((anchor) => {
        document.getElementById(anchor)?.scrollIntoView({ behavior: "instant" });
      }, section2Anchor);
    });
    await test.step("Tombol Daftar isi menampilkan judul section 2", async () => {
      const button = page.getByRole("button", {
        name: "Daftar isi artikel",
      });
      await expect(button).toContainText(section2Title);
    });
    await test.step("Dropdown terbuka menyorot item section 2", async () => {
      const button = page.getByRole("button", {
        name: "Daftar isi artikel",
      });
      await button.click();
      const item2 = page.locator(
        `#toc-dropdown-list a[href="#${section2Anchor}"]`,
      );
      await expect(item2).toHaveAttribute("aria-current", "true");
      const item1 = page.locator(
        `#toc-dropdown-list a[href="#${section1Anchor}"]`,
      );
      await expect(item1).not.toHaveAttribute("aria-current", "true");
      // Warna tautan aktif di dropdown juga gold-deep (jalur
      // linkClassName override dropdown ikut mengandung text-muted).
      // Dipoll seperti di desktop: kelas `transition` membuat warna
      // beranimasi saat activeId berubah.
      await expect
        .poll(
          () => item2.evaluate((el) => getComputedStyle(el).color),
          { timeout: 5_000 },
        )
        .toBe(goldDeepRgb());
    });
    await test.step("Tidak ada overflow horizontal di 392px", async () => {
      const r = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
      }));
      expect(r.sw).toBe(r.iw);
    });
  });

  // Transisi batas band (Issue 2b): kedua test di atas melompatkan
  // target ke atas viewport sehingga persis SATU entri yang terlihat
  // dan jalur multi-entri tidak pernah terlatih. Di sini section 2
  // diparkir di 22% vh — masih di dalam band observer (15%-25%) —
  // sementara section 1 MASIH memotong band itu (bawahnya = atas
  // section 2, 22% vh > 15% vh), jadi dua entri terlihat sekaligus
  // dan pemenangnya ditentukan perbandingan top.
  //
  // Kunci pembedanya: section 1 diparkir dulu di 18% vh, jadi top
  // simpanan usangnya (~18% vh) LEBIH KECIL dari top entri section 2
  // (~22% vh). Kode usang membandingkan top simpanan itu dengan top
  // segar section 2 dan memilih section 1 (top terkecil >= 0) — tes
  // ini GAGAL sebelum perbaikan Issue 1. Sesudah perbaikan, top
  // dibaca ulang dari DOM hidup (section 1 sudah jauh negatif) dan
  // section 2 yang menang.
  test("desktop: transisi batas band memilih section baru", async ({
    page,
  }) => {
    test.skip(
      isProductionTarget,
      "temp-article pattern; no deterministic multi-section article in production",
    );
    test.skip(!articleId, "no test article was created");
    await page.setViewportSize({ width: 1280, height: 800 });
    await test.step("Buka halaman baca artikel sementara", async () => {
      await page.goto(`/baca/${slug}`);
      await expect(page).toHaveURL(`/baca/${slug}`);
    });
    await test.step("Parkir section 1 di dalam band (18% vh)", async () => {
      await page.evaluate((anchor) => {
        const el = document.getElementById(anchor);
        if (!el) return;
        const top =
          el.getBoundingClientRect().top +
          window.scrollY -
          window.innerHeight * 0.18;
        window.scrollTo({ top, behavior: "instant" });
      }, section1Anchor);
      const nav = page.locator('nav[aria-label="Daftar isi"]');
      await expect(nav.getByRole("link", { name: section1Title })).toHaveAttribute(
        "aria-current",
        "true",
      );
    });
    await test.step("Parkir section 2 di dalam band (22% vh)", async () => {
      await page.evaluate((anchor) => {
        const el = document.getElementById(anchor);
        if (!el) return;
        const top =
          el.getBoundingClientRect().top +
          window.scrollY -
          window.innerHeight * 0.22;
        window.scrollTo({ top, behavior: "instant" });
      }, section2Anchor);
      const nav = page.locator('nav[aria-label="Daftar isi"]');
      const link2 = nav.getByRole("link", { name: section2Title });
      const link1 = nav.getByRole("link", { name: section1Title });
      await expect(link2).toHaveAttribute("aria-current", "true");
      await expect(link1).not.toHaveAttribute("aria-current", "true");
    });
  });
});

// Daftar panjang (Issue 2): desktop test di atas memakai TOC 2 item,
// jadi <ol> tidak pernah scroll dan assertion "tautan aktif terlihat
// di dalam <ol>" trivially true. Blok ini memakai artikel 24 section
// x 4 unit teks = 96 unit (> 30 -> kind "bagian", 24 item) pada
// viewport 1280x600: max-h <ol> = calc(100vh-120px) = 480px sedangkan
// 24 item ~660px, jadi scrollHeight > clientHeight dan jalur
// max-h + overflow-y-auto + scrollIntoView({ block: "nearest" })
// benar-benar terlatih — item 20 (~532px dari atas daftar) berada di
// bawah lipatan 480px sehingga <ol> harus di-scroll untuk
// menampilkannya. Artikel sementara sendiri + afterAll sendiri,
// pola yang sama dengan blok di atas.
test.describe.serial("toc scroll-spy long list", () => {
  const id = runId();
  const title = testTitle(id);
  let slug = slugify(title);
  let articleId: string | null = null;
  const sectionCount = 24;
  const unitsPerSection = 4;
  // Section akhir yang diuji: cukup jauh supaya <ol> harus di-scroll,
  // tapi bukan yang terakhir supaya halaman masih bisa menempatkannya
  // di band observer.
  const lateSection = 20;
  const lateTitle = `Bagian Panjang ${lateSection}`;
  const lateAnchor = `bagian-bagian-panjang-${lateSection}`;

  test.afterAll(async ({ browser }) => {
    if (!articleId) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await cleanupArticle(page, articleId);
      await page.goto("/admin/articles");
      await expect(page).not.toHaveURL(/\/admin\/login/);
      await expect(page.getByText(title, { exact: true })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("desktop: TOC panjang auto-scroll ke item aktif tanpa lompat halaman", async ({
    page,
  }) => {
    // Membangun 24 section lewat form admin butuh waktu: 96 fill +
    // 23 kali "Tambah bagian".
    test.setTimeout(180_000);
    test.skip(
      isProductionTarget,
      "temp-article pattern; no deterministic multi-section article in production",
    );
    test.skip(
      !process.env.E2E_ADMIN_EMAIL || !process.env.E2E_ADMIN_PASSWORD,
      "needs admin credentials",
    );
    // Viewport pendek (600px): max-h <ol> jadi 480px sehingga item 20
    // berada di bawah lipatan daftar dan auto-scroll punya kerja.
    await page.setViewportSize({ width: 1280, height: 600 });
    await test.step("Buat artikel sementara 24 section x 4 unit teks", async () => {
      await loginAsAdmin(page);
      const created = await createDraftArticle(page, title);
      articleId = created.id;
      // Section 1 sudah berjudul "Bagian dummy" dari createDraftArticle.
      await fillTextSection(page, id, 0, 0, unitsPerSection, "L1");
      for (let s = 2; s <= sectionCount; s++) {
        await page.getByRole("button", { name: /Tambah bagian/ }).click();
        await page
          .getByLabel(`Judul bagian ${s}`)
          .fill(`Bagian Panjang ${s}`);
        await fillTextSection(
          page,
          id,
          s - 1,
          (s - 1) * unitsPerSection,
          unitsPerSection,
          `L${s}`,
        );
      }
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().includes(`/admin/articles/${articleId}`),
        ),
        page.getByRole("button", { name: "Simpan perubahan" }).click(),
      ]);
      await expect(page.getByText("Perubahan tersimpan.")).toBeVisible();
    });
    await test.step("Publish dan temukan slug asli", async () => {
      await publishArticle(page, articleId!);
      await expect(
        page.getByText("Artikel berhasil dipublish."),
      ).toBeVisible();
      await page.goto("/shalawat");
      const card = page
        .locator('a[href^="/baca/"]')
        .filter({ has: page.locator("h3", { hasText: title }) })
        .first();
      await expect(card).toBeVisible();
      const href = await card.getAttribute("href");
      if (href) slug = href.replace("/baca/", "");
    });
    await test.step("Buka halaman baca: daftar TOC benar-benar overflow", async () => {
      await page.goto(`/baca/${slug}`);
      await expect(page).toHaveURL(`/baca/${slug}`);
      const nav = page.locator('nav[aria-label="Daftar isi"]');
      await expect(nav.getByRole("link", { name: lateTitle })).toBeVisible();
      const overflow = await page.evaluate(() => {
        const ol = document.querySelector(
          'nav[aria-label="Daftar isi"] ol',
        );
        if (!ol) return null;
        return { scrollHeight: ol.scrollHeight, clientHeight: ol.clientHeight };
      });
      expect(overflow).not.toBeNull();
      // Tanpa overflow di sini, assertion auto-scroll di bawah
      // trivially true — tes ini gagal keras bila daftar memendek.
      expect(overflow!.scrollHeight).toBeGreaterThan(overflow!.clientHeight);
    });
    await test.step("Scroll ke section 20: item aktif di-scroll ke dalam <ol>", async () => {
      // Posisikan section 20 di 10% tinggi viewport: section 19 sudah
      // sepenuhnya di atas band observer (15%-25%), sementara section
      // 20 masih memotong band itu. Yang menjamin section 20 yang
      // terpilih adalah aturan pickActiveId (top terkecil >= 0 di
      // antara entri yang memotong band): kalaupun section 21 ikut
      // memotong band, top section 20 tetap lebih kecil, jadi 20
      // yang menang.
      await page.evaluate((anchor) => {
        const el = document.getElementById(anchor);
        if (!el) return;
        const top =
          el.getBoundingClientRect().top +
          window.scrollY -
          window.innerHeight * 0.1;
        window.scrollTo({ top, behavior: "instant" });
      }, lateAnchor);
      const scrollYAfterScroll = await page.evaluate(() => window.scrollY);
      const nav = page.locator('nav[aria-label="Daftar isi"]');
      const lateLink = nav.getByRole("link", { name: lateTitle });
      await expect(lateLink).toHaveAttribute("aria-current", "true");
      // Auto-scroll TOC benar-benar menggeser daftarnya (bukan halaman).
      // Dipoll, bukan dibaca sekali: auto-scroll adalah useEffect pasif
      // pada activeId yang jalan asinkron sesudah render yang memasang
      // aria-current, jadi baca sekali bisa keburu sebelum efeknya
      // jalan dan scrollTop masih 0 di run lambat.
      await expect
        .poll(
          () =>
            page.evaluate(
              () =>
                document.querySelector('nav[aria-label="Daftar isi"] ol')
                  ?.scrollTop ?? null,
            ),
          { timeout: 5_000 },
        )
        .toBeGreaterThan(0);
      // Halaman tidak bergerak karena auto-scroll TOC.
      await waitForScrollStable(page, scrollYAfterScroll);
      const scrollYAfterSpy = await page.evaluate(() => window.scrollY);
      expect(scrollYAfterSpy).toBe(scrollYAfterScroll);
      // Tautan aktif terlihat di dalam wadah <ol> TOC (bukan di luar).
      const boxes = await activeLinkBox(page);
      expect(boxes).not.toBeNull();
      expect(boxes!.linkTop).toBeGreaterThanOrEqual(boxes!.olTop - 1);
      expect(boxes!.linkBottom).toBeLessThanOrEqual(boxes!.olBottom + 1);
    });
    await test.step("Tidak ada overflow horizontal di 1280x600", async () => {
      const r = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
      }));
      expect(r.sw).toBe(r.iw);
    });
  });
});

// Scroll-spy kind "bait" (Issue 2a): test-test di atas semuanya kind
// "bagian" (> 30 unit); kind "bait" (<= 30 unit, targetnya kartu
// <article> bernomor) tidak punya cakupan e2e sama sekali. Blok ini
// membuat satu artikel sementara 1 section x 10 unit Arab (10 unit
// total <= 30 -> kind "bait", 10 item), lalu men-scroll ke Bait 6 di
// tengah — cukup jauh dari ujung supaya scrollIntoView benar-benar
// menempatkannya di atas viewport — dan mengassert tautan Bait 6 yang
// aktif di desktop serta tombol mobile yang menampilkan "Bait 6".
// Pola pembuatan artikel mengikuti "reading page has 3 columns and
// bait TOC" di redesign.spec.ts (fillUnitLayers per unit); cleanup +
// verifikasi di afterAll mengikuti pola yang sama dengan blok di atas.
test.describe.serial("toc scroll-spy bait kind", () => {
  const id = runId();
  const title = testTitle(id);
  let slug = slugify(title);
  let articleId: string | null = null;
  const baitCount = 10;
  const targetBait = 6;
  const targetAnchor = `bait-${targetBait}`;
  const targetLabel = `Bait ${targetBait}`;
  const arabPhrases = [
    "صَلَّى اللهُ عَلَى مُحَمَّدٍ",
    "وَالْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ",
    "سُبْحَانَ اللهِ وَبِحَمْدِهِ",
    "لَا إِلَهَ إِلَّا اللهُ",
    "اللهُ أَكْبَرُ",
    "أَسْتَغْفِرُ اللهَ",
    "الْحَمْدُ لِلَّهِ",
    "سُبْحَانَ اللهِ",
    "مَا شَاءَ اللهُ",
    "بِسْمِ اللهِ الرَّحْمَنِ الرَّحِيمِ",
  ];

  test.afterAll(async ({ browser }) => {
    if (!articleId) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    try {
      await cleanupArticle(page, articleId);
      await page.goto("/admin/articles");
      await expect(page).not.toHaveURL(/\/admin\/login/);
      await expect(page.getByText(title, { exact: true })).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("desktop + mobile: scroll ke Bait 6 menandai TOC bait aktif", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    test.skip(
      isProductionTarget,
      "temp-article pattern; no deterministic bait article in production",
    );
    test.skip(
      !process.env.E2E_ADMIN_EMAIL || !process.env.E2E_ADMIN_PASSWORD,
      "needs admin credentials",
    );
    await test.step("Buat artikel sementara 10 unit Arab (kind bait)", async () => {
      await loginAsAdmin(page);
      const created = await createDraftArticle(page, title);
      articleId = created.id;
      // Unit 1 sudah berisi teks biasa dari createDraftArticle;
      // lengkapi keempat lapisnya supaya jadi unit Arab, lalu tambah
      // 9 unit Arab lagi lewat "+ Tambah unit".
      for (let n = 0; n < baitCount; n++) {
        if (n > 0) {
          await page
            .getByRole("button", { name: "+ Tambah unit" })
            .click();
        }
        await fillUnitLayers(page, n, {
          arab: arabPhrases[n],
          latin: `Latin dummy E2E ${id} bait ${n + 1}`,
          translation: `Terjemahan dummy E2E ${id} bait ${n + 1}`,
          english: `English dummy E2E ${id} bait ${n + 1}`,
        });
      }
      await Promise.all([
        page.waitForResponse(
          (r) =>
            r.request().method() === "POST" &&
            r.url().includes(`/admin/articles/${articleId}`),
        ),
        page.getByRole("button", { name: "Simpan perubahan" }).click(),
      ]);
      await expect(page.getByText("Perubahan tersimpan.")).toBeVisible();
    });
    await test.step("Publish dan temukan slug asli", async () => {
      await publishArticle(page, articleId!);
      await expect(
        page.getByText("Artikel berhasil dipublish."),
      ).toBeVisible();
      await page.goto("/shalawat");
      const card = page
        .locator('a[href^="/baca/"]')
        .filter({ has: page.locator("h3", { hasText: title }) })
        .first();
      await expect(card).toBeVisible();
      const href = await card.getAttribute("href");
      if (href) slug = href.replace("/baca/", "");
    });
    await test.step("Buka halaman baca: TOC kind bait berisi 10 tautan", async () => {
      await page.goto(`/baca/${slug}`);
      await expect(page).toHaveURL(`/baca/${slug}`);
      const nav = page.locator('nav[aria-label="Daftar isi"]');
      // `exact: true`: "Bait 1" tanpa itu juga cocok dengan "Bait 10".
      await expect(
        nav.getByRole("link", { name: "Bait 1", exact: true }),
      ).toBeVisible();
      await expect(
        nav.getByRole("link", { name: `Bait ${baitCount}`, exact: true }),
      ).toBeVisible();
      await expect(page.locator(`#${targetAnchor}`)).toBeVisible();
    });
    await test.step("Scroll ke Bait 6: hanya tautannya yang aktif", async () => {
      await page.evaluate((anchor) => {
        document.getElementById(anchor)?.scrollIntoView({ behavior: "instant" });
      }, targetAnchor);
      const nav = page.locator('nav[aria-label="Daftar isi"]');
      const link6 = nav.getByRole("link", { name: targetLabel, exact: true });
      await expect(link6).toHaveAttribute("aria-current", "true");
      await expect(
        nav.getByRole("link", { name: "Bait 5", exact: true }),
      ).not.toHaveAttribute("aria-current", "true");
      await expect(
        nav.getByRole("link", { name: "Bait 7", exact: true }),
      ).not.toHaveAttribute("aria-current", "true");
    });
    await test.step("Mobile 392px: tombol menampilkan Bait 6", async () => {
      await page.setViewportSize({ width: 392, height: 800 });
      await page.goto(`/baca/${slug}`);
      await expect(page).toHaveURL(`/baca/${slug}`);
      await page.evaluate((anchor) => {
        document.getElementById(anchor)?.scrollIntoView({ behavior: "instant" });
      }, targetAnchor);
      const button = page.getByRole("button", {
        name: "Daftar isi artikel",
      });
      await expect(button).toContainText(targetLabel);
    });
    await test.step("Tidak ada overflow horizontal di 392px", async () => {
      const r = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        iw: window.innerWidth,
      }));
      expect(r.sw).toBe(r.iw);
    });
  });
});
