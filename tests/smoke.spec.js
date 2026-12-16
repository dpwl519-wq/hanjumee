// 동네한줌 기본 동작 테스트 (데모 모드).
// Supabase 요청을 막아 DB 없이 데모 데이터로 돈다. 로그인 이후 흐름은 테스트 DB가 생기면 추가한다.
const { test, expect } = require("@playwright/test");

/** 앱을 데모 모드로 띄우고, 페이지 스크립트 에러를 모아 둔다 */
async function openApp(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/supabase\.co/, (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ code: "42P01", message: "relation does not exist" }) }));
  await page.goto("/index.html");
  await page.waitForFunction(() => window.__app && window.__app.dbMode, null, { timeout: 15_000 });
  return errors;
}

async function goFeed(page) {
  await page.locator("#goFeed").click();
  await expect(page.locator("#feed .card").first()).toBeVisible();
}

const visibleCardIds = (page) =>
  page.locator("#feed .card:visible").evaluateAll((els) => els.map((e) => e.dataset.id));

test("데모 모드로 뜨고 스크립트 에러가 없다", async ({ page }) => {
  const errors = await openApp(page);
  expect(await page.evaluate(() => window.__app.dbMode)).toBe("demo");
  await expect(page.locator("#landing")).toBeVisible();
  expect(errors).toEqual([]);
});

test("둘러보기를 누르면 피드에 나눔 글이 보인다", async ({ page }) => {
  await openApp(page);
  await goFeed(page);
  const ids = await visibleCardIds(page);
  expect(ids.length).toBeGreaterThan(0);
});

test("1+1 칩을 누르면 1+1 글만 남는다", async ({ page }) => {
  await openApp(page);
  await goFeed(page);
  await page.locator('#chips [data-cat="bb"]').click();
  await expect(page.locator('#chips [data-cat="bb"]')).toHaveAttribute("aria-pressed", "true");
  const ids = await visibleCardIds(page);
  const cats = await page.evaluate((ids) => ids.map((id) => window.__app.items.find((i) => i.id === id)?.cat), ids);
  expect(cats.every((c) => c === "bb")).toBe(true);
});

test("품목으로 찾기는 제목에 맞는 글만 보여준다", async ({ page }) => {
  await openApp(page);
  await goFeed(page);
  await page.locator("#feedQ").fill("양파");
  await expect.poll(async () => (await visibleCardIds(page)).length).toBeGreaterThan(0);
  const titles = await page.locator("#feed .card:visible").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  expect(titles.every((t) => t.includes("양파"))).toBe(true);
});

test("글을 누르면 상세 화면이 열린다", async ({ page }) => {
  await openApp(page);
  await goFeed(page);
  const first = page.locator("#feed .card").first();
  const label = (await first.getAttribute("aria-label")).replace(" 상세 보기", "");
  await first.click();
  await expect(page.locator("#detailSheet")).toHaveClass(/open/);
  await expect(page.locator("#detailSheet")).toContainText(label);
});

test("로그인 없이 올리기를 누르면 로그인 화면이 열린다", async ({ page }) => {
  await openApp(page);
  await goFeed(page);
  await page.locator("#writeBtn").click();
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
});

test("이메일 형식이 틀리면 로그인 전에 알려준다", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => { window.__app.openAuth("signin"); });
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
  await page.locator("#auEmail").fill("not-an-email");
  await page.locator("#auPass").fill("123456");
  await page.locator("#authGo").click();
  await expect(page.locator("#authErr")).toHaveText("이메일 형식을 확인해 주세요");
});

test("휴대폰 폭에서 화면이 옆으로 넘치지 않는다", async ({ page }) => {
  await openApp(page);
  await goFeed(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
