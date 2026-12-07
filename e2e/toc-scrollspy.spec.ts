import { test, expect, type Page } from "@playwright/test";
import {
  runId,
  testTitle,
  slugify,
  loginAsAdmin,
  createDraftArticle,
  publishArticle,
  cleanupArticle,
} from "./helpers";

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

  // Tambah unit teks ke satu section lalu isi placeholder teksnya.
  // `buttonNth`: indeks tombol "+ Tambah unit" section itu (0/1).
  // `firstNth`: indeks placeholder global unit pertama section itu.
  // `count`: jumlah unit yang harus ada di section itu sesudahnya;
  // unit pertama section sudah ada (dari createDraftArticle atau dari
  // "+ Tambah bagian"), sisanya ditambah lewat tombol.
  async function fillTextSection(
    page: Page,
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
      await fillTextSection(page, 0, 0, unitsPerSection, "S1");
      // Tombol "Tambah bagian" memakai plus full-width (U+FF0B),
      // jadi dicocokkan dengan regex, bukan string persis.
      await page
        .getByRole("button", { name: /Tambah bagian/ })
        .click();
      await page.getByLabel("Judul bagian 2").fill(section2Title);
      await fillTextSection(
        page,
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
      // Auto-scroll TOC tidak boleh menggerakkan halaman: beri jeda
      // supaya efek scrollIntoView({ block: "nearest" }) sempat jalan
      // bila ia (salah) menggeser window.
      await page.waitForTimeout(500);
      const scrollYAfterSpy = await page.evaluate(() => window.scrollY);
      expect(scrollYAfterSpy).toBe(scrollYAfterScroll);
      // Tautan aktif terlihat di dalam wadah <ol> TOC (bukan di luar).
      const boxes = await page.evaluate(() => {
        const ol = document.querySelector(
          'nav[aria-label="Daftar isi"] ol',
        );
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
