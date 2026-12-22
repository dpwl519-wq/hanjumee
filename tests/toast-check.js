// 안내(토스트)가 사용자 눈에 실제로 보이는지 확인하는 도우미.
// toHaveText만 쓰면 숨겨진(show 클래스가 없는) 토스트의 글자도 통과한다. 브레인 lessons/ci/late-toast-overwrites-notice
const { expect } = require("@playwright/test");

/** 첫 화면을 떠난 뒤 동네 안내가 90ms 늦게 뜬다. 그보다 길게 지켜본다 */
const WATCH_MS = 200;

/** 안내가 보이고(show 클래스, 투명도 1), WATCH_MS 동안 다른 글로 바뀌거나 숨지 않는다 */
async function expectToastShown(page, text) {
  const toast = page.locator("#toast");
  await expect(toast).toHaveText(text);
  await expect(toast).toHaveClass(/(^|\s)show(\s|$)/);
  const broken = await page.evaluate(({ text, ms }) => new Promise((resolve) => {
    const el = document.getElementById("toast");
    const until = performance.now() + ms;
    (function look() {
      if (el.textContent !== text) return resolve(`글이 바뀜: ${el.textContent}`);
      if (!el.classList.contains("show")) return resolve("숨겨짐");
      if (performance.now() >= until) return resolve("");
      setTimeout(look, 10);
    })();
  }), { text, ms: WATCH_MS });
  expect(broken, `안내 "${text}"가 ${WATCH_MS}ms 동안 그대로 보여야 한다`).toBe("");
  await expect(toast).toHaveCSS("opacity", "1");
  await expect(toast).toBeInViewport({ ratio: 1 });
}

/** 안내가 숨었다. 저절로 사라지는 시간(2.4초)보다 훨씬 짧게만 기다린다 */
async function expectToastHidden(page) {
  const toast = page.locator("#toast");
  await expect(toast).not.toHaveClass(/(^|\s)show(\s|$)/, { timeout: 800 });
  await expect(toast).toHaveCSS("opacity", "0", { timeout: 800 });
}

module.exports = { expectToastShown, expectToastHidden };
