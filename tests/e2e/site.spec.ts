import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, heroValue } from "./helpers";

const AS_OF = "2026-10-10";
const PAGES = ["/", "/salary", "/payroll", "/insurance", "/freelancer", "/yearend", "/salary/table", "/salary/table/4000", "/basis", "/feedback"];

test.describe("공통·접근성", () => {
  for (const path of PAGES) {
    test(`E20 ${path}: 가로 스크롤 없음·콘솔 오류 없음·lang·h1 하나`, async ({ page }) => {
      const errors: string[] = [];
      page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(path);
      await expectNoHorizontalScroll(page);
      expect(errors).toEqual([]);
      await expect(page.locator("html")).toHaveAttribute("lang", "ko");
      await expect(page.locator("h1")).toHaveCount(1);
    });
  }

  for (const scheme of ["light", "dark"] as const) {
    for (const path of ["/", "/salary", "/payroll", "/insurance", "/freelancer", "/yearend", "/basis"]) {
      test(`E21 axe(${scheme}) ${path}: 심각·중대 위반 없음`, async ({ browser }, info) => {
        const ctx = await browser.newContext({ colorScheme: scheme, viewport: info.project.use.viewport ?? { width: 1280, height: 900 } });
        const page = await ctx.newPage();
        await page.goto(`${path}${path.startsWith("/salary") || path === "/payroll" || path === "/insurance" || path === "/freelancer" || path === "/yearend" ? `?asOf=${AS_OF}` : ""}`);
        const res = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        const bad = res.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`)).toEqual([]);
        await ctx.close();
      });
    }
  }
});

// E20 은 문서 전체의 가로 스크롤만 본다. 아래는 "칸 안에서 잘리거나 삐져나오는" 문제와 깨진 문구를 잡는다.
test.describe("레이아웃 깨짐 방지", () => {
  for (const path of ["/salary", "/payroll", "/insurance", "/freelancer", "/yearend", "/basis"]) {
    test(`E90 ${path}: 접힌 부분을 모두 펼쳐도 입력칸·표가 자기 칸 밖으로 나가지 않는다`, async ({ page }) => {
      await page.goto(`${path}${path === "/basis" ? "" : `?asOf=${AS_OF}`}`);
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        const vw = document.documentElement.clientWidth;
        for (const el of Array.from(document.querySelectorAll<HTMLElement>(".field input, .field select, .input-wrap, .segmented, .stepper, .tbl-stack"))) {
          const r = el.getBoundingClientRect();
          if (!r.width) continue;
          const box = el.closest<HTMLElement>(".field, .tbl-wrap, form") ?? document.body;
          const b = box.getBoundingClientRect();
          if (r.right > b.right + 1 || r.left < b.left - 1 || r.right > vw + 1) out.push(`${el.tagName}.${el.className} ${Math.round(r.left)}-${Math.round(r.right)} (칸 ${Math.round(b.left)}-${Math.round(b.right)}, 화면 ${vw})`);
        }
        return out;
      });
      expect(bad).toEqual([]);
    });
  }

  test("E90c 나란히 놓인 입력칸(.two)은 라벨이 줄바꿈돼도 입력 상자의 윗선이 같다", async ({ page }) => {
    for (const path of ["/salary", "/payroll", "/freelancer", "/yearend", "/yearend?tab=couple"]) {
      await page.goto(`${path}${path.includes("?") ? "&" : "?"}asOf=${AS_OF}`);
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      const bad = await page.evaluate(() => {
        const out: string[] = [];
        for (const row of Array.from(document.querySelectorAll<HTMLElement>(".two"))) {
          if (!row.getBoundingClientRect().width) continue;
          const tops = Array.from(row.children)
            .map((c) => c.querySelector<HTMLElement>("input, select, .stepper, .input-wrap"))
            .filter((e): e is HTMLElement => !!e && e.getBoundingClientRect().width > 0)
            .map((e) => Math.round(e.getBoundingClientRect().top));
          const same = tops.every((t) => Math.abs(t - tops[0]!) <= 1);
          const stacked = new Set(Array.from(row.children).map((c) => Math.round(c.getBoundingClientRect().left))).size === 1;
          if (!same && !stacked) out.push(`${row.textContent?.trim().slice(0, 30)} → ${tops.join(",")}`);
        }
        return out;
      });
      expect(bad, path).toEqual([]);
    }
  });

  test("E90b 연말정산 부부 탭: 부양가족 행·표를 모두 펼쳐도 칸 밖으로 나가지 않는다", async ({ page }) => {
    await page.goto(`/yearend?asOf=${AS_OF}&tab=couple&a_gross=60000000&b_gross=30000000&sc=10000000&d0_rel=child&d0_year=2016&d0_edu=3000000&d1_rel=parent&d1_year=1950&d1_med=2000000`);
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      const vw = document.documentElement.clientWidth;
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(".dep-row select, .dep-row input, .dep-row .input-wrap, .dep-row .btn, .move-list li, .tips"))) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        const box = el.closest<HTMLElement>(".dep-row, .move-list, .tips") ?? document.body;
        const b = box.getBoundingClientRect();
        if (r.right > b.right + 1 || r.left < b.left - 1 || r.right > vw + 1) out.push(`${el.tagName}.${el.className} ${Math.round(r.left)}-${Math.round(r.right)} (칸 ${Math.round(b.left)}-${Math.round(b.right)})`);
      }
      return out;
    });
    expect(bad).toEqual([]);
  });

  test("E90d 연말정산 부부 탭(둘 다 프리랜서 입력 펼침): 칸 밖으로 나가는 것이 없고 코드 조각이 보이지 않는다", async ({ page }) => {
    await page.goto(`/yearend?asOf=${AS_OF}&tab=couple&a_kind=freelancer&b_kind=freelancer&d0_rel=child&d0_year=2016`);
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      const vw = document.documentElement.clientWidth;
      for (const el of Array.from(document.querySelectorAll<HTMLElement>(".field input, .field select, .input-wrap, .segmented, .stepper, .tip-list li"))) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        const box = el.closest<HTMLElement>(".field, .tip-list, form") ?? document.body;
        const b = box.getBoundingClientRect();
        if (r.right > b.right + 1 || r.left < b.left - 1 || r.right > vw + 1) out.push(`${el.tagName}.${el.className} ${Math.round(r.left)}-${Math.round(r.right)} (칸 ${Math.round(b.left)}-${Math.round(b.right)})`);
      }
      return out;
    });
    expect(bad).toEqual([]);
    expect(await page.locator("body").innerText()).not.toMatch(/\$\{|\bundefined\b|\bNaN\b|\[object /);
  });

  test("E91 계산 기준: 글이 많은 표는 좁은 화면에서 가로로 잘리지 않고, 배지는 한 줄이다", async ({ page }) => {
    await page.goto("/basis");
    const info = await page.evaluate(() => {
      const wide = window.innerWidth < 640;
      const clipped = Array.from(document.querySelectorAll<HTMLElement>(".tbl-stack"))
        .filter((t) => wide && t.closest<HTMLElement>(".tbl-wrap")!.scrollWidth > t.closest<HTMLElement>(".tbl-wrap")!.clientWidth + 1)
        .map((t) => t.closest("section")?.id ?? t.className);
      const badges = Array.from(document.querySelectorAll<HTMLElement>(".tbl .badge")).filter((b) => b.getBoundingClientRect().height > 30).map((b) => b.textContent);
      return { clipped, badges, tables: document.querySelectorAll(".tbl-stack").length };
    });
    expect(info.tables).toBeGreaterThanOrEqual(3);
    expect(info.clipped).toEqual([]);
    expect(info.badges).toEqual([]);
  });

  test("E92 '곧 바뀌는 것' 안내 바는 아래 결과 영역과 오른쪽 끝이 맞는다", async ({ page }) => {
    await page.goto(`/salary?asOf=${AS_OF}`);
    // 다음 연도 세트가 없는 시기(예: 2027년 초)에는 서버가 바를 그리지 않는다 → 같은 마크업(pages.ts upcomingBox)을 넣어 정렬 CSS 를 계속 검사한다
    if (BEFORE_2027) await expect(page.locator(".upcoming")).toHaveCount(1);
    else if ((await page.locator(".upcoming").count()) === 0) {
      await page.locator(".page-head").evaluate((el) => {
        el.insertAdjacentHTML("beforeend", '<details class="upcoming"><summary><b>2028-01-01부터 바뀌어요</b><span class="muted">확정 1건</span></summary><div class="u-body"><span>항목</span></div></details>');
      });
    }
    const [u, r] = await Promise.all([page.locator(".upcoming").boundingBox(), page.locator("#result").boundingBox()]);
    expect(u && r).toBeTruthy();
    expect(Math.abs(u!.x + u!.width - (r!.x + r!.width))).toBeLessThanOrEqual(2);
  });

  for (const path of PAGES) {
    test(`E93 ${path}: 화면에 코드 조각(\${…}·undefined·NaN)이 보이지 않는다`, async ({ page }) => {
      await page.goto(path);
      await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
      const text = await page.locator("body").innerText();
      expect(text).not.toMatch(/\$\{|\bundefined\b|\bNaN\b|\[object /);
    });
  }

  test("E94 급여: 공제 방식에 3.3% 가 없고, 시급제 안내 문구에 월 소정시간이 숫자로 보인다", async ({ page }) => {
    await page.goto(`/payroll?asOf=${AS_OF}&kind=hourly`);
    await expect(page.getByRole("radio", { name: /3\.3%/ })).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "4대보험+세금" })).toBeVisible();
    await expect(page.getByText(/주 40시간 = 월 209시간/)).toBeVisible();
    await page.goto(`/payroll?asOf=${AS_OF}&deduction=tax33&basePay=3000000`);
    await expect(page.getByRole("radio", { name: "4대보험+세금" })).toBeChecked();
  });
});

test.describe("공유·내려받기·신고", () => {
  test("E30 링크 만들기 → /r/{id} 에서 같은 결과", async ({ page }) => {
    await page.goto(`/salary?asOf=${AS_OF}&annual=40000000`);
    const before = await heroValue(page);
    await page.getByRole("button", { name: "링크 만들기" }).click();
    const link = page.locator("[data-share-out] a");
    await expect(link).toBeVisible();
    const href = (await link.getAttribute("href"))!;
    expect(href).toMatch(/\/r\/[0-9A-Za-z]{8}$/);
    await page.goto(new URL(href).pathname);
    await expect(page.locator("h1")).toContainText("공유된 연봉 계산기 결과");
    expect(await heroValue(page)).toBe(before);
    await page.getByRole("link", { name: "이 입력으로 다시 계산하기" }).click();
    await expect(page).toHaveURL(/\/salary\?/);
  });

  test("E31 엑셀·PDF 내려받기 링크가 현재 입력을 따른다", async ({ page, request }) => {
    await page.goto(`/salary?asOf=${AS_OF}`);
    await page.locator("#f-annual").fill("45,000,000");
    await expect.poll(() => page.locator('[data-export="xlsx"]').getAttribute("href")).toContain("annual=45000000");
    const x = await request.get((await page.locator('[data-export="xlsx"]').getAttribute("href"))!);
    expect(x.status()).toBe(200);
    expect(x.headers()["content-type"]).toContain("spreadsheetml");
    const p = await request.get((await page.locator('[data-export="pdf"]').getAttribute("href"))!);
    expect(p.status()).toBe(200);
    expect(p.headers()["content-type"]).toBe("application/pdf");
    expect((await p.body()).subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("E32 오류 신고 제출 → 접수 안내", async ({ page }) => {
    await page.goto("/feedback?c=insurance");
    await expect(page.locator("#f-calculator")).toHaveValue("insurance");
    await page.locator("#f-message").fill("건강보험이 20원 달라요 (e2e)");
    await page.getByRole("button", { name: "보내기" }).click();
    await expect(page.getByRole("status")).toContainText("접수되었어요");
  });
});

test.describe("SEO·기준 페이지", () => {
  test("E40 연봉표 상세: 제목·FAQ JSON-LD·이전/다음 링크", async ({ page }) => {
    await page.goto("/salary/table/4000");
    await expect(page).toHaveTitle(/연봉 4,000만원 실수령액 \d{4}/);
    await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(2);
    await expect(page.getByRole("link", { name: /3,900만원/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /4,100만원/ })).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/salary\/table\/4000$/);
  });

  test("E41 계산 기준: 미확정 항목 11개와 간이세액표 구간 수가 공개된다", async ({ page }) => {
    await page.goto("/basis");
    for (const id of ["U1", "U2", "U3", "U5", "U6", "U8", "U11", "U12", "U13"]) await expect(page.getByRole("cell", { name: id, exact: true })).toBeVisible();
    await expect(page.getByRole("cell", { name: "U7", exact: true })).toHaveCount(0); // 상·하한은 고시 원문으로 확정
    await expect(page.locator("body")).toContainText("646개 구간");
    await expect(page.locator("body")).toContainText("1,400만원 이하".replace("만원 이하", "") === "" ? "" : "6%");
  });

  test("E42 sitemap·robots", async ({ request }) => {
    const s = await (await request.get("/sitemap.xml")).text();
    expect(s).toContain("/salary/table/4000");
    expect((s.match(/<url>/g) ?? []).length).toBeGreaterThan(60);
    expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /api/");
  });

  test("E43 보안 헤더", async ({ request }) => {
    const r = await request.get("/salary");
    const h = r.headers();
    expect(h["content-security-policy"]).toContain("script-src 'self'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["x-frame-options"]).toBe("DENY");
  });
});

test.describe("JS 없이", () => {
  test.use({ javaScriptEnabled: false });
  test("E50 서버 렌더링 결과 + 폼 제출(GET)", async ({ page }) => {
    await page.goto(`/salary?asOf=${AS_OF}&annual=40000000`);
    await expect(page.locator("#result [data-hero]")).toHaveText("2,935,813");
    await page.locator("#f-annual").fill("50,000,000");
    await page.getByRole("button", { name: "계산하기" }).click();
    await expect(page).toHaveURL(/annual=50%2C000%2C000|annual=50,000,000/);
    expect(await heroValue(page)).toBeGreaterThan(3_500_000);
  });
});

test.describe("모바일", () => {
  test("E60 하단 고정 요약바: 결과가 화면 밖일 때만", async ({ page, isMobile }) => {
    test.skip(!isMobile, "모바일 전용");
    await page.goto(`/salary?asOf=${AS_OF}`);
    await expect(page.locator("[data-sticky]")).toBeVisible();
    await expect(page.locator("[data-sb-value]")).toHaveText("2,935,813원");
    await page.locator("#result").scrollIntoViewIfNeeded();
    await expect(page.locator("[data-sticky]")).toBeHidden();
  });
});

test.describe("폰트 (Pretendard 다이나믹 서브셋)", () => {
  test("E70 Pretendard 만 로드하고, 필요한 서브셋 조각만 내려받는다", async ({ page }) => {
    const fonts: string[] = [];
    page.on("response", (r) => {
      if (/\.(woff2?|ttf|otf)(\?|$)/.test(r.url())) fonts.push(new URL(r.url()).pathname);
    });
    await page.goto("/salary?asOf=2026-10-10");
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toMatch(/^"?Pretendard Variable/);
    expect(await page.evaluate(() => document.fonts.check('16px "Pretendard Variable"', "연봉 실수령액 2,935,813원"))).toBe(true);
    expect(fonts.length, "한글 화면에서 서브셋 파일을 한 개 이상 받는다").toBeGreaterThan(0);
    // 실측: 페이지당 11~14개(273~346KB). 전체 92개(3.1MB)를 받지 않는 것이 핵심이라 여유를 두고 25개 미만으로 본다.
    expect(fonts.length, "다이나믹 서브셋이라 전체(92개)를 받지 않는다").toBeLessThan(25);
    for (const f of fonts) expect(f).toMatch(/^\/fonts\/woff2-dynamic-subset\/PretendardVariable\.subset\.\d+\.woff2$/);
    const css = await (await page.request.get("/fonts/pretendard.css")).text();
    expect(css).toContain("font-display: swap");
    const head = await page.request.get(fonts[0]!);
    expect(head.headers()["cache-control"]).toContain("immutable");
  });
});


const BEFORE_2027 = new Date() < new Date("2027-01-01T00:00:00+09:00");

test.describe("새 디자인: 테마·슬라이더·빠른 계산·탭바·법령 감시", () => {
  test("E80 테마 토글: 다크로 바꾸면 저장되고 새로고침해도 유지된다", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /화면 테마 바꾸기/ }).click();
    const t1 = await page.evaluate(() => document.documentElement.getAttribute("data-theme"));
    expect(["light", "dark"]).toContain(t1);
    await page.reload();
    expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe(t1);
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe(t1 === "dark" ? "rgb(0, 0, 0)" : "rgb(242, 242, 247)");
  });

  test("E81 슬라이더 ↔ 숫자 입력이 서로 연동되고 결과가 바뀐다", async ({ page }) => {
    await page.goto(`/salary?asOf=${AS_OF}`);
    const before = await heroValue(page);
    await page.locator('input.range[data-range-for="annual"]').fill("80000000");
    await expect(page.locator("#f-annual")).toHaveValue("80,000,000");
    await expect.poll(() => heroValue(page)).toBeGreaterThan(before);
    await page.locator("#f-annual").fill("30000000");
    await expect(page.locator('input.range[data-range-for="annual"]')).toHaveValue("30000000");
  });

  test("E82 홈 빠른 계산기: 연봉을 바꾸면 월 실수령액과 이동 링크가 바뀐다", async ({ page }) => {
    await page.goto("/");
    const net0 = await page.locator("[data-q-net]").textContent();
    await page.locator("#q-annual").fill("60000000");
    await expect.poll(async () => page.locator("[data-q-net]").textContent()).not.toBe(net0);
    await expect(page.locator("[data-q-link]")).toHaveAttribute("href", "/salary?annual=60000000");
    await expect(page.locator("[data-q-hangul]")).toHaveText("6천만 원");
    await page.locator("#q-annual").fill("500");
    await expect(page.locator("[data-q-sub]")).toContainText("사이로 입력");
  });

  test("E83 탭바: 모바일에서만 보이고, 데스크톱은 상단 메뉴", async ({ page, isMobile }) => {
    await page.goto("/salary?asOf=" + AS_OF);
    if (isMobile) {
      await expect(page.locator(".tabbar")).toBeVisible();
      await expect(page.locator(".nav")).toBeHidden();
      await expect(page.locator(".tabbar a[aria-current=page]")).toContainText("연봉");
    } else {
      await expect(page.locator(".tabbar")).toBeHidden();
      await expect(page.locator(".nav a[aria-current=page]")).toHaveText("연봉");
    }
  });

  test("E83b 태블릿 폭(760~820px)에서도 헤더 테마 버튼이 찌그러지지 않고 오른쪽 끝에 붙는다", async ({ page }) => {
    for (const w of [760, 768, 799, 800, 820]) {
      await page.setViewportSize({ width: w, height: 700 });
      await page.goto("/");
      const r = await page.evaluate(() => {
        const b = document.querySelector(".site-header .icon-btn")!.getBoundingClientRect();
        const bar = document.querySelector(".site-header .bar")!;
        return { width: Math.round(b.width), right: Math.round(b.right), over: bar.scrollWidth - bar.clientWidth, vw: innerWidth };
      });
      expect(r.width, `${w}px 버튼 폭`).toBe(40);
      expect(r.over, `${w}px 헤더 넘침`).toBe(0);
      expect(r.vw - r.right, `${w}px 오른쪽 여백`).toBeLessThan(w * 0.05 + 8); // 오른쪽 거터에 붙음(로고 옆에 떠 있지 않음)
    }
  });

  test("E83c 세그먼트는 글자 줄 수와 상관없이 모두 같은 높이이고 글자가 넘치지 않으며, 안내 박스 글자는 테두리에 붙지 않는다", async ({ page }) => {
    for (const w of [360, 390]) {
      await page.setViewportSize({ width: w, height: 800 });
      for (const path of ["/salary", "/payroll", "/payroll?mode=hourly", "/freelancer", "/yearend?tab=couple"]) {
        await page.goto(`${path}${path.includes("?") ? "&" : "?"}asOf=${AS_OF}`);
        const r = await page.evaluate(() => {
          const segs = [...document.querySelectorAll<HTMLElement>(".segmented")].filter((e) => e.offsetParent);
          const spans = segs.flatMap((e) => [...e.querySelectorAll<HTMLElement>(".seg-opt span")]);
          const sum = document.querySelector<HTMLElement>(".upcoming summary");
          const box = document.querySelector<HTMLElement>(".upcoming");
          const textTop = sum && box ? sum.getBoundingClientRect().top - box.getBoundingClientRect().top : 99;
          return {
            heights: [...new Set(segs.map((e) => Math.round(e.getBoundingClientRect().height)))],
            clipped: spans.filter((e) => e.scrollHeight > e.clientHeight + 1).length,
            summaryPadTop: sum ? parseFloat(getComputedStyle(sum).paddingTop) : 99,
            textTop,
          };
        });
        expect(r.heights, `${w}px ${path} 세그먼트 높이`).toHaveLength(1);
        expect(r.clipped, `${w}px ${path} 글자 넘침`).toBe(0);
        expect(r.summaryPadTop, `${w}px ${path} 안내 박스 위 여백`).toBeGreaterThanOrEqual(12);
      }
    }
  });

  test("E84 Liquid 디자인: 유리는 내비게이션에만, 내용은 둥근 카드·단색 면이고 그림자·도넛·그라데이션이 없다", async ({ page }) => {
    await page.goto(`/salary?asOf=${AS_OF}`);
    await expect(page.locator(".donut")).toHaveCount(0);
    const info = await page.evaluate(() => {
      const css = (sel: string) => getComputedStyle(document.querySelector(sel)!);
      return {
        bodyImg: css("body").backgroundImage,
        panelImg: css(".r-panel").backgroundImage,
        cardShadow: css(".result").boxShadow,
        cardRadius: css(".result").borderTopLeftRadius,
        panelRadius: css(".r-panel").borderTopLeftRadius,
        resultBlur: css(".result").backdropFilter,
        headerBlur: css(".site-header").backdropFilter,
      };
    });
    expect(info.bodyImg).toBe("none");
    expect(info.panelImg).toBe("none");
    expect(info.cardShadow).toBe("none");
    expect(info.cardRadius).toBe("28px"); // --r-l
    expect(info.panelRadius).toBe("20px"); // --r-m
    expect(info.resultBlur).toBe("none"); // 내용은 유리가 아니다
    expect(info.headerBlur).toContain("blur"); // 내비게이션만 유리
  });

  test("E84d 동심 모서리: 안쪽 반지름 = 바깥 반지름 − 둘 사이 여백 (결과 카드→패널, 세그먼트 트랙→칸)", async ({ page }) => {
    await page.goto(`/salary?asOf=${AS_OF}`);
    const r = await page.evaluate(() => {
      const rad = (e: Element) => parseFloat(getComputedStyle(e).borderTopLeftRadius);
      const inset = (outer: Element, inner: Element, bw: number) => inner.getBoundingClientRect().left - outer.getBoundingClientRect().left - bw;
      const card = document.querySelector(".result")!;
      const panel = document.querySelector(".r-panel")!;
      const track = document.querySelector(".segmented")!;
      const cell = track.querySelector(".seg-opt span")!;
      return {
        card: rad(card), panel: rad(panel), cardInset: inset(card, panel, 1),
        track: rad(track), cell: rad(cell), trackInset: inset(track, cell, 0),
      };
    });
    expect(r.panel).toBeCloseTo(r.card - r.cardInset, 0);
    expect(r.cell).toBeCloseTo(r.track - r.trackInset, 0);
  });

  test("E84e 결과 카드 안의 막대·표·안내가 카드 밖으로 나가지 않는다", async ({ page }) => {
    for (const path of ["/salary", "/payroll", "/insurance", "/freelancer", "/yearend"]) {
      await page.goto(`${path}?asOf=${AS_OF}`);
      const out = await page.evaluate(() => {
        const card = document.querySelector(".result-inner")!.getBoundingClientRect();
        return [...document.querySelectorAll(".result-inner > *")]
          .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > card.right - 7 || r.left < card.left + 7); })
          .map((e) => e.getAttribute("class") ?? e.tagName);
      });
      expect(out, path).toEqual([]);
    }
  });

  test("E84b 인쇄: 다크 테마에서도 흰 종이·검은 글자로 인쇄된다", async ({ page }) => {
    await page.goto(`/salary?asOf=${AS_OF}`);
    await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"));
    await page.emulateMedia({ media: "print" });
    const info = await page.evaluate(() => {
      const css = (sel: string) => getComputedStyle(document.querySelector(sel)!);
      return { bodyBg: css("body").backgroundColor, cardBg: css(".result").backgroundColor, hero: css("[data-hero]").color };
    });
    expect(info.bodyBg).toBe("rgb(255, 255, 255)");
    expect(info.cardBg).toBe("rgb(255, 255, 255)");
    const rgb = (info.hero.match(/\d+/g) ?? ["255"]).map(Number);
    expect(Math.max(...rgb)).toBeLessThan(60); // 밝은 다크 모드 글자색이 아니라 어두운 잉크
  });

  test("E85 '곧 바뀌는 것' 안내: 접이식, 확정/확정 전 구분 (2027 이전)", async ({ page }) => {
    test.skip(!BEFORE_2027, "2027년부터는 현재 세트가 2027 이라 안내가 없다");
    await page.goto(`/freelancer?asOf=${AS_OF}`);
    const box = page.locator("details.upcoming");
    await expect(box).toBeVisible();
    await expect(box.locator("summary")).toContainText("2027-01-01부터 바뀌어요");
    await box.locator("summary").click();
    await expect(box).toContainText("확정 전");
    await expect(box).toContainText("원천징수 세율");
    await expect(box.locator(".tag-ok").first()).toBeVisible();
  });

  test("E86 계산 기준: 다음 해 변경표와 법령 변경 감시 현황", async ({ page }) => {
    await page.goto("/basis");
    await expect(page.locator("#watch")).toHaveText("법령 변경 감시");
    await expect(page.locator("#watch + p")).toContainText("마지막 확인");
    await expect(page.locator("#watch + p")).toContainText("매일");
    if (BEFORE_2027) {
      await expect(page.locator("#next")).toContainText("2027년 변경");
      await expect(page.locator("main")).toContainText("국민연금 보험료율 10.0%");
      await expect(page.locator("main")).toContainText("확정 전");
    }
  });

  test("E87 기준일이 2027 이면 잠정 안내와 국민연금 10% 가 반영된다 (시행일 자동 전환)", async ({ page }) => {
    await page.goto("/insurance?asOf=2027-03-01&monthly=3000000");
    await expect(page.locator("#result")).toContainText("2027년 요율은 일부만 확정돼 있어요");
    await expect(page.locator("#result tbody tr").first()).toContainText("150,000원"); // 국민연금 근로자 5.0%
    await page.goto("/insurance?asOf=2026-12-31&monthly=3000000");
    await expect(page.locator("#result tbody tr").first()).toContainText("142,500원");
  });
});
