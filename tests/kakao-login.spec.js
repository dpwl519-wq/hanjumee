// 카카오로 시작하기 테스트 (데모 모드).
// 스펙: 브레인 product/hanjumee/kakao-login 의 AC, 테스트 방법: decisions/hanjumee/0004-kakao-oauth-implicit-callback "테스트" 절.
// 실제 카카오·Supabase로 갔다 오는 흐름(AC8~AC13, AC16~AC19, AC21)은 수동 확인 대상이다. 여기서는 브라우저 안에서 확인할 수 있는 것만 본다.
const { test, expect } = require("@playwright/test");

const OAUTH_KEY = "hanjum.oauth";
const KAKAO_YELLOW = "rgb(254, 229, 0)";

/** 앱을 데모 모드로 띄운다. Supabase 요청은 404로 막는다(lessons/ci/supabase-abort-slow-tests) */
async function openApp(page, url = "/index.html") {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/supabase\.co/, (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ code: "42P01", message: "relation does not exist" }) }));
  await page.goto(url);
  await page.waitForFunction(() => window.__app && window.__app.dbMode, null, { timeout: 15_000 });
  return errors;
}

/** 이 탭에서 카카오로 떠났다는 표식을 페이지보다 먼저 넣는다. once면 첫 로드에만 넣는다 */
async function markKakaoTab(page, { ageMs = 0, once = false } = {}) {
  await page.addInitScript(({ key, ageMs, once }) => {
    if (once) {
      if (sessionStorage.getItem("__qa_marked")) return;
      sessionStorage.setItem("__qa_marked", "1");
    }
    sessionStorage.setItem(key, JSON.stringify({ p: "kakao", t: Date.now() - ageMs }));
  }, { key: OAUTH_KEY, ageMs, once });
}

async function openSignin(page, mode = "signin") {
  await page.evaluate((m) => window.__app.openAuth(m), mode);
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
}

/** 위에서 아래 순서로 놓였는지 본다 */
async function topOf(locator) {
  const b = await locator.boundingBox();
  expect(b).not.toBeNull();
  return b.y;
}

// ---------- 버튼 (AC1~AC4) ----------

test("로그인 탭에서 이메일 칸 위에 노란 카카오로 시작하기 버튼과 또는 이메일로 구분선이 보인다", async ({ page }) => {
  const errors = await openApp(page);
  await openSignin(page, "signin");
  await expect(page.locator('#authTabs [data-auth="signin"]')).toHaveAttribute("aria-pressed", "true");
  const kakao = page.locator("#authSheet #kakaoGo");
  const or = page.locator("#authSheet .auth-or");
  const email = page.locator("#authSheet #auEmail");
  await expect(kakao).toBeVisible();
  await expect(kakao).toHaveText("카카오로 시작하기");
  await expect(kakao).toHaveCSS("background-color", KAKAO_YELLOW);
  await expect(or).toBeVisible();
  await expect(or).toHaveText("또는 이메일로");
  const [yK, yO, yE] = [await topOf(kakao), await topOf(or), await topOf(email)];
  expect(yK).toBeLessThan(yO);
  expect(yO).toBeLessThan(yE);
  expect(errors).toEqual([]);
});

test("회원가입 탭에도 같은 자리에 카카오로 시작하기 버튼과 구분선이 보인다", async ({ page }) => {
  await openApp(page);
  await openSignin(page, "signin");
  await page.locator('#authTabs [data-auth="signup"]').click();
  await expect(page.locator('#authTabs [data-auth="signup"]')).toHaveAttribute("aria-pressed", "true");
  const kakao = page.locator("#authSheet #kakaoGo");
  const or = page.locator("#authSheet .auth-or");
  const email = page.locator("#authSheet #auEmail");
  await expect(kakao).toBeVisible();
  await expect(kakao).toHaveText("카카오로 시작하기");
  await expect(kakao).toHaveCSS("background-color", KAKAO_YELLOW);
  await expect(or).toHaveText("또는 이메일로");
  const [yK, yO, yE] = [await topOf(kakao), await topOf(or), await topOf(email)];
  expect(yK).toBeLessThan(yO);
  expect(yO).toBeLessThan(yE);
});

for (const [mode, title] of [["forgot", "비밀번호 찾기"], ["sent", "메일을 보냈어요"], ["pending", "가입 확인 메일을 보냈어요"], ["reset", "새 비밀번호 정하기"]]) {
  test(`${title} 화면에는 카카오 버튼이 없다`, async ({ page }) => {
    await openApp(page);
    await openSignin(page, mode);
    await expect(page.locator("#authTitle")).toHaveText(title);
    await expect(page.locator("#kakaoGo")).toHaveCount(0);
    await expect(page.locator(".auth-or")).toHaveCount(0);
  });
}

test("프로필 설정 화면에는 카카오 버튼이 없다", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => window.__app.openProfileEdit(true));
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
  await expect(page.locator("#authTitle")).toHaveText("프로필 설정");
  await expect(page.locator("#kakaoGo")).toHaveCount(0);
  await expect(page.locator(".auth-or")).toHaveCount(0);
});

test("휴대폰 폭에서 카카오 버튼이 가로로 넘치지 않고 이메일 로그인 버튼과 너비가 같다", async ({ page }) => {
  await openApp(page);
  await openSignin(page, "signin");
  const k = await page.locator("#kakaoGo").boundingBox();
  const go = await page.locator("#authGo").boundingBox();
  const vw = page.viewportSize().width;
  expect(k.x).toBeGreaterThanOrEqual(0);
  expect(k.x + k.width).toBeLessThanOrEqual(vw);
  expect(Math.abs(k.width - go.width)).toBeLessThanOrEqual(1);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});

// ---------- 카카오로 보내기 (AC5~AC7) ----------

/** 카카오 버튼을 누르고, 가로챈 authorize 주소와 버튼 상태 기록을 돌려준다 */
async function clickKakaoAndCatch(page) {
  const seen = [];
  await page.exposeFunction("__qaRecord", (s) => { seen.push(s); });
  // 버튼이 바뀌는 순간을 기록한다. 이동이 시작되면 evaluate가 막히므로 클릭 전에 관찰자를 건다
  await page.evaluate(() => {
    const btn = document.getElementById("kakaoGo");
    const rec = () => window.__qaRecord({ text: btn.innerText.trim(), disabled: btn.disabled });
    new MutationObserver(rec).observe(btn, { attributes: true, childList: true, subtree: true, characterData: true });
  });
  let authorizeUrl = null;
  const caught = new Promise((resolve) => {
    // supabase.co 404 라우트보다 뒤에 등록해야 먼저 맞는다
    page.route(/\/auth\/v1\/authorize/, async (r) => {
      authorizeUrl = r.request().url();
      resolve();
      await r.fulfill({ status: 200, contentType: "text/html", body: "<html><body>kakao</body></html>" });
    });
  });
  await page.locator("#kakaoGo").click({ noWaitAfter: true });
  await caught;
  return { url: new URL(authorizeUrl), seen };
}

test("카카오로 시작하기를 누르면 버튼이 이동 중으로 바뀌어 잠기고 provider=kakao 인증 주소로 이동한다", async ({ page }) => {
  await openApp(page);
  await openSignin(page, "signin");
  const { url, seen } = await clickKakaoAndCatch(page);
  expect(seen).toContainEqual({ text: "카카오로 이동 중…", disabled: true });
  expect(url.pathname).toMatch(/\/auth\/v1\/authorize$/);
  expect(url.searchParams.get("provider")).toBe("kakao");
  expect(url.searchParams.get("redirect_to")).toBeTruthy();
});

test("로컬에서 카카오로 시작하기를 누르면 돌아올 주소가 http://localhost:4173/ 이다", async ({ page }) => {
  await openApp(page, "/index.html");
  await openSignin(page, "signin");
  const { url } = await clickKakaoAndCatch(page);
  expect(url.searchParams.get("redirect_to")).toBe("http://localhost:4173/");
});

test("주소에 쿼리나 해시가 붙어 있어도 돌아올 주소는 같은 출처와 경로만 쓴다", async ({ page }) => {
  await openApp(page, "/?sw=0&x=1");
  await openSignin(page, "signup");
  const { url } = await clickKakaoAndCatch(page);
  expect(url.searchParams.get("redirect_to")).toBe("http://localhost:4173/");
});

test("Supabase 클라이언트가 없으면 버튼이 원래대로 돌아오고 시작하지 못했다는 안내가 보인다", async ({ page }) => {
  await page.route("**/supabase.js", (r) => r.abort());
  await openApp(page);
  await openSignin(page, "signin");
  await page.locator("#kakaoGo").click();
  await expect(page.locator("#authErr")).toHaveText("카카오 로그인을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요");
  await expect(page.locator("#kakaoGo")).toHaveText("카카오로 시작하기");
  await expect(page.locator("#kakaoGo")).toBeEnabled();
  expect(new URL(page.url()).pathname).toBe("/index.html");
});

// ---------- 돌아왔을 때 (AC8·AC9 화면 일부, AC14, AC15) ----------

test("처음 프로필 설정 화면은 닉네임이 비어 있고 주사위로 닉네임을 뽑을 수 있다", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => window.__app.openProfileEdit(true));
  await expect(page.locator("#authTitle")).toHaveText("프로필 설정");
  await expect(page.locator("#pfNick")).toHaveValue("");
  await page.locator("#pfDice").click();
  await expect(page.locator("#pfNick")).not.toHaveValue("");
});

test("처음 프로필 설정에서 닉네임을 비우고 저장하면 닉네임을 적어 달라는 안내가 보이고 저장되지 않는다", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => window.__app.openProfileEdit(true));
  await page.locator("#pfNick").fill("");
  await page.locator("#pfSave").click();
  await expect(page.locator("#authErr")).toHaveText("닉네임을 적어 주세요");
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
  await expect(page.locator("#authTitle")).toHaveText("프로필 설정");
});

test("처음 프로필 설정에서 아파트·역·마트를 모두 비우고 저장하면 하나는 골라 달라는 안내가 보이고 저장되지 않는다", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => window.__app.openProfileEdit(true));
  await page.locator("#pfNick").fill("싱싱한대파");
  for (const id of ["#pfApt", "#pfStation", "#pfMart"]) await page.locator(id).fill("");
  // 빈 칸에 뜨는 추천 목록을 닫는다(사용자가 바깥을 누르는 것과 같게)
  await page.locator("#authTitle").click();
  await page.locator("#pfSave").click();
  await expect(page.locator("#authErr")).toHaveText("아파트·역·마트 중 하나는 골라 주세요");
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
  await expect(page.locator("#authTitle")).toHaveText("프로필 설정");
});

async function expectKakaoCancelled(page) {
  await expect(page.locator("#toast")).toHaveText("카카오 로그인을 취소했어요");
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
  await expect(page.locator("#authTitle")).toHaveText("로그인");
  await expect(page.locator('#authTabs [data-auth="signin"]')).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#kakaoGo")).toBeVisible();
  await expect(page.locator("body")).not.toContainText("링크가 만료됐어요");
  await expect(page.locator("#authTitle")).not.toHaveText("비밀번호 찾기");
}

test("카카오 동의 화면에서 취소하고 해시 오류로 돌아오면 취소 안내와 로그인 탭이 열린다", async ({ page }) => {
  await markKakaoTab(page);
  const errors = await openApp(page, "/#error=access_denied&error_description=The+user+has+denied+your+application+access.");
  await expectKakaoCancelled(page);
  expect(errors).toEqual([]);
});

test("카카오 동의 화면에서 취소하고 쿼리 오류로 돌아와도 취소 안내와 로그인 탭이 열린다", async ({ page }) => {
  await markKakaoTab(page);
  await openApp(page, "/?error=access_denied&error_description=denied");
  await expectKakaoCancelled(page);
});

test("카카오에서 access_denied가 아닌 오류로 돌아오면 실패 안내와 로그인 화면이 열린다", async ({ page }) => {
  await markKakaoTab(page);
  await openApp(page, "/#error=server_error&error_description=Unable+to+exchange+external+code");
  await expect(page.locator("#toast")).toHaveText("카카오 로그인에 실패했어요. 다시 시도해 주세요");
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
  await expect(page.locator("#authTitle")).toHaveText("로그인");
  await expect(page.locator("body")).not.toContainText("링크가 만료됐어요");
});

test("카카오에서 쿼리로 다른 오류를 달고 돌아와도 실패 안내와 로그인 화면이 열린다", async ({ page }) => {
  await markKakaoTab(page);
  await openApp(page, "/?error=server_error&error_description=x");
  await expect(page.locator("#toast")).toHaveText("카카오 로그인에 실패했어요. 다시 시도해 주세요");
  await expect(page.locator("#authTitle")).toHaveText("로그인");
});

// ---------- 메일 링크는 그대로 (AC21 중 자동으로 볼 수 있는 부분, 결정 0004) ----------

test("카카오로 떠난 적 없는 탭에서 만료된 메일 링크로 오면 링크 만료 안내와 비밀번호 찾기 화면이 열린다", async ({ page }) => {
  await openApp(page, "/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired");
  await expect(page.locator("#toast")).toContainText("링크가 만료됐어요");
  await expect(page.locator("#authSheet")).toHaveClass(/open/);
  await expect(page.locator("#authTitle")).toHaveText("비밀번호 찾기");
  await expect(page.locator("body")).not.toContainText("카카오 로그인을 취소했어요");
});

test("카카오로 떠난 지 15분이 넘은 탭에서 오류로 돌아오면 메일 링크로 보고 링크 만료 안내를 보여 준다", async ({ page }) => {
  await markKakaoTab(page, { ageMs: 16 * 60 * 1000 });
  await openApp(page, "/#error=access_denied&error_code=otp_expired");
  await expect(page.locator("#toast")).toContainText("링크가 만료됐어요");
  await expect(page.locator("#authTitle")).toHaveText("비밀번호 찾기");
});

test("카카오 취소를 한 번 처리한 뒤 같은 탭에서 만료된 메일 링크를 열면 링크 만료로 처리한다", async ({ page }) => {
  await markKakaoTab(page, { once: true });
  await openApp(page, "/#error=access_denied");
  await expectKakaoCancelled(page);
  await page.goto("/index.html#error=access_denied&error_code=otp_expired");
  await page.waitForFunction(() => window.__app && window.__app.dbMode, null, { timeout: 15_000 });
  await expect(page.locator("#toast")).toContainText("링크가 만료됐어요");
  await expect(page.locator("#authTitle")).toHaveText("비밀번호 찾기");
});

// ---------- 재검증: 프로필 조회 실패 (reviewer 지적 1, 앱 f88e068·296ad55) ----------
// 테스트 훅: window.__app.failProfileLoad(n) 다음 n번 조회를 실패로 흉내(로그인 한 번은 2번 시도), signInForTest(user) 로그인 직후 처리

const PROFILE_KEY = "hanjum.profile.v2";
const KAKAO_USER = { id: "qa-kakao-1", app_metadata: { provider: "kakao" } };
const SAVED_PROFILE = {
  id: KAKAO_USER.id, email: "", nickname: "기존닉네임", temp: 38.2,
  apt_name: "여의도 자이", dong_name: "여의도동", station_name: null, mart_name: null,
};

/** 이미 프로필이 있는 사용자로 만들어 둔다(데모 저장소) */
async function seedSavedProfile(page) {
  await page.evaluate(({ key, p }) => localStorage.setItem(key, JSON.stringify(p)), { key: PROFILE_KEY, p: SAVED_PROFILE });
}
const storedProfile = (page) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), PROFILE_KEY);
const meState = (page) => page.evaluate(() => {
  const m = window.__app.me;
  return m && { nickname: m.nickname, needsProfile: !!m.needsProfile, profileUnknown: !!m.profileUnknown };
});

async function signInWithProfileFails(page, fails) {
  await page.evaluate((n) => window.__app.failProfileLoad(n), fails);
  return page.evaluate((u) => window.__app.signInForTest(u), KAKAO_USER);
}

async function expectNoProfileSetup(page) {
  await expect(page.locator("#authTitle")).not.toHaveText("프로필 설정");
  await expect(page.locator("#pfSave")).toHaveCount(0);
}

test("프로필을 끝내 못 불러오면 프로필이 없어 보여도 처음 프로필 설정으로 보내지 않는다", async ({ page }) => {
  const errors = await openApp(page);
  const r = await signInWithProfileFails(page, 2);
  expect(r).toEqual({ needsProfile: false, profileFailed: true });
  expect(await page.evaluate(() => window.__app.profileFailsLeft)).toBe(0);
  expect(await meState(page)).toMatchObject({ needsProfile: false, profileUnknown: true });
  await expectNoProfileSetup(page);
  await expect(page.locator("body")).not.toContainText("undefined");
  expect(errors).toEqual([]);
});

test("프로필을 못 불러온 채 글 올리기를 누르면 불러오지 못했다는 안내만 뜨고 프로필 설정과 글쓰기 화면은 열리지 않는다", async ({ page }) => {
  await openApp(page);
  await goFeedPage(page);
  await signInWithProfileFails(page, 2);
  await page.evaluate(() => window.__app.failProfileLoad(2)); // 글쓰기 때 다시 불러오기도 실패
  await page.locator("#writeBtn").click();
  await expect(page.locator("#toast")).toHaveText("프로필을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요");
  await expect.poll(() => page.evaluate(() => window.__app.profileFailsLeft)).toBe(0);
  await expectNoProfileSetup(page);
  await expect(page.locator("#writeSheet")).not.toHaveClass(/open/);
  expect(await meState(page)).toMatchObject({ needsProfile: false, profileUnknown: true });
});

test("이미 프로필이 있는 사람은 프로필 조회가 실패해도 기존 닉네임과 동네가 덮어써지지 않는다", async ({ page }) => {
  await openApp(page);
  await goFeedPage(page);
  await seedSavedProfile(page);
  await signInWithProfileFails(page, 2);
  await page.evaluate(() => window.__app.failProfileLoad(2));
  await page.locator("#writeBtn").click();
  await expect(page.locator("#toast")).toHaveText("프로필을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요");
  await expect.poll(() => page.evaluate(() => window.__app.profileFailsLeft)).toBe(0);
  await expectNoProfileSetup(page);
  expect(await storedProfile(page)).toEqual(SAVED_PROFILE);
  // 다음 글 올리기에서 조회가 되면 기존 프로필을 그대로 쓴다
  await page.locator("#writeBtn").click();
  await expect.poll(async () => (await meState(page)).nickname).toBe("기존닉네임");
  expect(await meState(page)).toMatchObject({ needsProfile: false, profileUnknown: false });
  await expectNoProfileSetup(page);
  expect(await storedProfile(page)).toEqual(SAVED_PROFILE);
});

test("프로필 조회가 한 번 실패해도 다시 시도해 성공하면 기존 프로필로 로그인된다", async ({ page }) => {
  await openApp(page);
  await seedSavedProfile(page);
  const r = await signInWithProfileFails(page, 1);
  expect(r).toEqual({ needsProfile: false, profileFailed: false });
  expect(await meState(page)).toEqual({ nickname: "기존닉네임", needsProfile: false, profileUnknown: false });
  await expectNoProfileSetup(page);
  expect(await storedProfile(page)).toEqual(SAVED_PROFILE);
});

test("프로필 조회가 한 번 실패해도 다시 시도해 프로필이 정말 없으면 글 올리기 때 처음 프로필 설정이 열린다", async ({ page }) => {
  await openApp(page);
  await goFeedPage(page);
  const r = await signInWithProfileFails(page, 1);
  expect(r).toEqual({ needsProfile: true, profileFailed: false });
  await page.locator("#writeBtn").click();
  await expect(page.locator("#toast")).toHaveText("닉네임과 동네를 먼저 정해 주세요");
  await expect(page.locator("#authTitle")).toHaveText("프로필 설정");
  await expect(page.locator("#pfNick")).toHaveValue("");
});

async function goFeedPage(page) {
  await page.locator("#goFeed").click();
  await expect(page.locator("#feed .card").first()).toBeVisible();
}

// ---------- 재검증: 토큰은 해시에서만 (reviewer 지적 2) ----------

for (const marked of [false, true]) {
  test(`토큰이 쿼리에만 있는 주소로 열면 로그인 처리를 하지 않는다${marked ? " (카카오로 떠난 탭)" : ""}`, async ({ page }) => {
    if (marked) await markKakaoTab(page);
    const errors = await openApp(page, "/?access_token=x&refresh_token=y&expires_in=3600&token_type=bearer");
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__app.me)).toBeNull();
    for (const t of ["반가워요", "이메일 확인이 끝났어요", "카카오 로그인에 실패했어요", "링크가 만료됐어요"]) {
      await expect(page.locator("body")).not.toContainText(t);
    }
    await expect(page.locator("#authTitle")).not.toHaveText("새 비밀번호 정하기");
    expect(errors).toEqual([]);
  });
}

test("쿼리에 토큰과 취소 오류가 같이 있으면 토큰은 무시하고 카카오 취소로 처리한다", async ({ page }) => {
  await markKakaoTab(page);
  await openApp(page, "/?access_token=x&error=access_denied");
  await expectKakaoCancelled(page);
  expect(await page.evaluate(() => window.__app.me)).toBeNull();
});

// ---------- 재검증: 주소 정리 (reviewer 지적 5) ----------

for (const [label, url, marked] of [
  ["쿼리 카카오 취소", "/?sw=0&error=access_denied&error_description=denied", true],
  ["해시 카카오 실패", "/?sw=0#error=server_error&error_code=unexpected_failure&error_description=x", true],
  ["해시 메일 링크 만료", "/?sw=0#error=access_denied&error_code=otp_expired", false],
  ["쿼리 토큰과 오류가 섞인 주소", "/?sw=0&access_token=x&refresh_token=y&error=access_denied", true],
]) {
  test(`${label}로 돌아온 뒤 주소에서 인증 값만 지우고 ?sw=0 은 남긴다`, async ({ page }) => {
    if (marked) await markKakaoTab(page);
    await openApp(page, url);
    await expect(page.locator("#toast")).not.toHaveText("");
    await expect.poll(() => { const u = new URL(page.url()); return u.pathname + u.search + u.hash; }).toBe("/?sw=0");
  });
}
