// 안내(토스트)가 사용자에게 실제로 보이는지 (데모 모드).
// 앱 0a2a5c0(늦게 뜬 동네 안내가 중요한 안내를 덮음), 10cac63(화면이 열리며 안내가 바로 숨음)의 회귀 테스트.
// 빨리 누르는 상황은 한 evaluate 안에서 이어 눌러 만든다. 테스트 속도에 따라 결과가 달라지지 않게 하려는 것이다.
const { test, expect } = require("@playwright/test");
const { expectToastShown, expectToastHidden } = require("./toast-check");

const LOGIN_FIRST = "로그인하면 바로 할 수 있어요";
const PROFILE_FAILED = "프로필을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요";
const APT_ONLY = "여의도 자이 글만 보여요";

async function openApp(page) {
  await page.route(/supabase\.co/, (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ code: "42P01", message: "relation does not exist" }) }));
  await page.goto("/index.html");
  await page.waitForFunction(() => window.__app && window.__app.dbMode, null, { timeout: 15_000 });
}

/** 여러 곳을 쉬지 않고 이어서 누른다 */
const clickFast = (page, selectors) => page.evaluate((list) => {
  list.forEach((s) => document.querySelector(s).click());
}, selectors);

/** 로그인은 됐지만 프로필을 못 불러온 사람. 다음 조회도 실패한다 */
async function signInProfileUnknown(page) {
  await page.evaluate(async () => {
    window.__app.failProfileLoad(2);
    await window.__app.signInForTest({ id: "qa-toast-1", app_metadata: { provider: "kakao" } });
    window.__app.failProfileLoad(2);
  });
}

// ---------- 늦게 뜨는 동네 안내 (0a2a5c0) ----------

test("둘러보기를 누르면 어느 동네 글인지 안내가 보인다", async ({ page }) => {
  await openApp(page);
  await page.locator("#goFeed").click();
  await expectToastShown(page, APT_ONLY);
});

test("범위를 연달아 바꾸면 마지막에 고른 동네 안내가 보인다", async ({ page }) => {
  await openApp(page);
  await page.locator("#goFeed").click();
  await expectToastShown(page, APT_ONLY);
  await clickFast(page, ['#scopeSeg [data-scope="mart"]', '#scopeSeg [data-scope="station"]']);
  await expectToastShown(page, "여의도역 글만 보여요");
});

test("둘러보기 바로 뒤에 올리기를 눌러도 로그인 안내가 동네 안내로 바뀌지 않는다", async ({ page }) => {
  await openApp(page);
  await clickFast(page, ["#goFeed", "#writeBtn"]);
  await expectToastShown(page, LOGIN_FIRST);
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
});

test("둘러보기 바로 뒤에 뜬 프로필 실패 안내가 동네 안내로 바뀌지 않는다", async ({ page }) => {
  await openApp(page);
  await signInProfileUnknown(page);
  await clickFast(page, ["#goFeed", "#writeBtn"]);
  await expectToastShown(page, PROFILE_FAILED);
});

test("범위를 바꾸자마자 뜬 프로필 실패 안내가 동네 안내로 바뀌지 않는다", async ({ page }) => {
  await openApp(page);
  await page.locator("#goFeed").click();
  await expectToastShown(page, APT_ONLY);
  await signInProfileUnknown(page);
  await clickFast(page, ['#scopeSeg [data-scope="station"]', "#writeBtn"]);
  await expectToastShown(page, PROFILE_FAILED);
});

// ---------- 화면이 열릴 때 (10cac63) ----------

test("로그인 없이 올리기를 누르면 열린 로그인 화면 위에 로그인 안내가 보인다", async ({ page }) => {
  await openApp(page);
  await page.locator("#goFeed").click();
  await expectToastShown(page, APT_ONLY);
  await page.locator("#writeBtn").click();
  await expectToastShown(page, LOGIN_FIRST);
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
});

test("글 상세에서 로그인 없이 제안하기를 누르면 열린 로그인 화면 위에 로그인 안내가 보인다", async ({ page }) => {
  await openApp(page);
  await page.locator("#goFeed").click();
  await page.locator('#feed .card[data-id="s1"]').click();
  await page.locator("#proposeBtn").click();
  await expectToastShown(page, LOGIN_FIRST);
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
});

test("피드에서 뜬 안내는 글을 눌러 상세를 열면 숨는다", async ({ page }) => {
  await openApp(page);
  await page.locator("#goFeed").click();
  await expectToastShown(page, APT_ONLY);
  await page.locator("#feed .card").first().click();
  await expect(page.locator("#detailSheet")).toHaveClass(/open/);
  await expectToastHidden(page);
});

test("피드에서 뜬 안내는 키보드로 글을 열어도 숨는다", async ({ page }) => {
  await openApp(page);
  await page.locator("#goFeed").click();
  await expectToastShown(page, APT_ONLY);
  await page.locator("#feed .card").first().press("Enter");
  await expect(page.locator("#detailSheet")).toHaveClass(/open/);
  await expectToastHidden(page);
});

test("로그인 화면에서 뜬 안내는 뒤로 갔다가 다른 화면을 열면 숨는다", async ({ page }) => {
  await openApp(page);
  await page.locator("#goFeed").click();
  await page.locator("#writeBtn").click();
  await expectToastShown(page, LOGIN_FIRST);
  await page.locator("#authSheet [data-back]").click();
  await page.locator("#locBtn").click();
  await expect(page.locator("#scopeSheet")).toHaveClass(/open/);
  await expectToastHidden(page);
});
