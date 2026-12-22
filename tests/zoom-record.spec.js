// 줌 기록 테스트. 스펙: 브레인 product/hanjumee/zoom-record 의 [자동] AC, 상태 만드는 법: decisions/hanjumee/0005-zoom-record-ledger 의 qa 절.
// 대부분 데모 모드다. localStorage["hanjum.demo.v2"]의 records(나는 me.id, 이웃은 닉네임)와 proposals로 상태를 만든다.
// "실제 DB 흉내" 절만 Supabase 응답을 가짜로 만들어 live 경로를 본다. 진짜 DB에는 요청이 가지 않는다.
const fs = require("fs");
const path = require("path");
const { test, expect } = require("@playwright/test");
const { expectToastShown } = require("./toast-check");

// 테스트마다 새 브라우저 저장소를 쓰고 서로 기대지 않으므로 나눠서 돌린다. 한 줄로 돌리면 이 파일만 1분 40초쯤 걸린다
test.describe.configure({ mode: "parallel" });

const ME = "qa-me";
const NICK = "나눔이";
const APT = "여의도 자이";
const T = { time: "시간 약속 잘 지켜요", fresh: "재료가 신선해요", kind: "친절해요" };
const rec = (zoom, noshow = 0, tags = {}) => ({ zoom, noshow, tags });

// ---------- 준비 ----------

const myPost = (over = {}) => ({
  id: "l1", mine: true, owner: NICK, ownerId: ME, cat: "veg", title: "당근 한 봉지 나눠요", memo: "",
  method: "cash", price: 1000, want: "", meetDate: "내일", meetTime: "저녁 7:00", meetPlace: "105동 앞", placeKind: "apt",
  scope: "apt", aptName: APT, dongName: "여의도동", emoji: "🥕", slots: 5, acceptedCount: 0, proposalCount: 0,
  createdAt: Date.now(), ...over,
});
const otherPost = (over = {}) => myPost({ id: "o1", mine: false, owner: "모르는이웃", ownerId: undefined, title: "모르는 이웃의 글", ...over });
const proposal = (id, by, over = {}) => ({
  id, postId: "l1", mine: false, by, av: "🌿", method: "cash", amount: 1000, want: "", content: "반 봉지 주세요", note: "",
  time: "저녁 7:00", status: "pending", createdAt: Date.now(), ...over,
});
/** 내가 감자도리 글(s1)에 보낸 제안 */
const sentToS1 = (over = {}) => proposal("dp9", NICK, { postId: "s1", mine: true, ...over });

/** 데모 모드로 연다. 저장소는 첫 로드에만 넣어서 새로고침 뒤에는 앱이 저장한 값이 남는다 */
async function openApp(page, { demo, places, profile, login = false } = {}) {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/supabase\.co/, (r) =>
    r.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ code: "42P01", message: "relation does not exist" }) }));
  const store = {
    "hanjum.profile.v2": profile || { id: ME, email: "", nickname: NICK, apt_name: APT, dong_name: "여의도동", station_name: "여의도역", mart_name: "이마트 여의도점" },
  };
  if (demo) store["hanjum.demo.v2"] = { posts: [], proposals: [], seq: 100, records: {}, ...demo };
  if (places) store["hanjum.places.v1"] = places;
  await page.addInitScript((s) => {
    if (sessionStorage.getItem("__qa_seeded")) return;
    sessionStorage.setItem("__qa_seeded", "1");
    Object.keys(s).forEach((k) => localStorage.setItem(k, JSON.stringify(s[k])));
  }, store);
  await page.goto("/index.html");
  await ready(page);
  if (login) await signIn(page);
  return errors;
}
const ready = (page) => page.waitForFunction(() => window.__app && window.__app.dbMode, null, { timeout: 15_000 });
const signIn = (page) => page.evaluate((id) => window.__app.signInForTest({ id, app_metadata: { provider: "kakao" } }), ME);

async function goFeed(page, scope = "apt") {
  await page.locator(`.ld-card[data-go="${scope}"]`).click();
  await expect(page.locator("#feed .card").first()).toBeVisible();
}
const card = (page, id) => page.locator(`#feed .card[data-id="${id}"]`);
async function openDetail(page, id) {
  await card(page, id).click();
  await expect(page.locator("#detailSheet")).toHaveClass(/open/);
}
/** 상세의 나눔자 줄 */
const ownerRow = (page) => page.locator("#detailBody .info-row").filter({ hasText: "나눔자" });
async function openMine(page) {
  await page.locator('[data-nav="mine"]').click();
  await expect(page.locator("#mineSheet")).toHaveClass(/open/);
}
async function openProps(page) {
  await openDetail(page, "l1");
  await page.locator("#propsBtn").click();
  await expect(page.locator("#propsSheet")).toHaveClass(/open/);
}
const propCard = (page, pid) => page.locator(`#propsBody .prop[data-pid="${pid}"]`);
/** 잡은 약속 화면. 끝난 약속은 목록에 누를 곳이 없어서 받은 제안의 "일정·상태 관리"로 연다 */
async function openApptFromProps(page, pid) {
  await openProps(page);
  await propCard(page, pid).locator("[data-appt]").click();
  await expect(page.locator("#apptSheet")).toHaveClass(/open/);
}
const appt = (page) => page.locator("#apptBody");
const apptWith = (page) => page.locator("#apptBody .appt-with").first();
const closeAll = (page) => page.evaluate(() => window.__app.closeAll());
/** 버튼을 누른 뒤 뒤에서 도는 다시 불러오기까지 끝낸다 */
const settle = (page) => page.evaluate(() => window.__app.refresh());
async function expectAcct(page, short, full) {
  await expect(page.locator("#acctRec")).toHaveText(short);
  await expect(page.locator("#acctBtn")).toHaveAttribute("aria-label", [NICK, full, "내 계정"].filter(Boolean).join(" · "));
}

/** 줌 기록 자리가 비었을 때 남으면 안 되는 것 */
async function expectNoLeftover(locator) {
  const text = (await locator.innerText()).trim();
  expect(text).not.toMatch(/첫 나눔이에요|undefined|NaN|null|\d+줌|약속 \d/);
  expect(text, "혼자 남은 가운뎃점").not.toMatch(/·\s*·|^\s*·|·\s*$/);
}

/** 글자가 화면 밖이나 넘침을 숨기는 상자 밖으로 나가지 않는다 (말줄임표로 잘린 것도 잡는다) */
async function expectNotClipped(locator) {
  await expect(locator).toBeVisible();
  const bad = await locator.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rects = Array.from(range.getClientRects());
    if (!rects.length) return "글자가 안 그려짐";
    for (const r of rects) {
      if (r.left < -0.5 || r.right > window.innerWidth + 0.5) return `화면 밖: ${r.left}~${r.right}`;
      for (let p = el; p && p !== document.body; p = p.parentElement) {
        if (getComputedStyle(p).overflowX === "visible") continue;
        const b = p.getBoundingClientRect();
        if (r.left < b.left - 1 || r.right > b.right + 1) return `${p.className || p.id || p.tagName}에서 잘림: ${r.right} > ${b.right}`;
      }
    }
    return "";
  });
  expect(bad).toBe("");
}
async function expectNoSideScroll(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
}

// ---------- 보이는 모양 (AC1~AC6) ----------

const LOTTE = { apt: APT, station: "여의도역", mart: "롯데마트 제타플러스", dong: "여의도동", scope: "mart" };
for (const [scope, places, want] of [
  ["apt", null, { s1: "12줌 · 약속 100%", s3: "5줌 · 약속 100%", s5: "첫 나눔이에요" }],
  ["station", null, { s2: "1줌 · 약속 100%", s4: "23줌 · 약속 95%" }],
  ["mart", null, { k1: "3줌 · 약속 75%", k2: "2줌 · 약속 66%" }],
  ["mart", LOTTE, { k3: "15줌 · 약속 100%" }],
]) {
  test(`AC1 ${places ? places.mart : scope} 피드의 견본 이웃 카드에 정해진 줌 기록이 보인다`, async ({ page }) => {
    const errors = await openApp(page, { places });
    await goFeed(page, scope);
    for (const id of Object.keys(want)) await expect(card(page, id).locator(".rec")).toHaveText(want[id]);
    await expect(page.locator("#feed .card")).toHaveCount(Object.keys(want).length);
    expect(errors).toEqual([]);
  });
}

test("AC2 앱과 SQL 화면 파일에 매너·온도·°C가 없다", () => {
  for (const f of ["index.html", "setup.html", "seed.html"]) {
    const src = fs.readFileSync(path.join(__dirname, "..", f), "utf8");
    for (const w of ["매너", "온도", "°C", "&deg;C", "℃"]) expect(src.includes(w), `${f}의 ${w}`).toBe(false);
  }
});

test("AC2 바뀐 화면을 모두 열어도 화면 글자와 읽어 주는 말에 매너·온도·°C·36.5가 없다", async ({ page }) => {
  const seen = [];
  const clean = async (name, locator) => {
    await expect(locator, `${name} 화면이 열려야 한다`).toBeVisible();
    const text = await page.evaluate(() => {
      const b = document.body.cloneNode(true);
      b.querySelectorAll("script,style").forEach((e) => e.remove());
      const said = Array.from(b.querySelectorAll("*")).flatMap((e) => ["aria-label", "title", "alt", "placeholder"].map((a) => e.getAttribute(a) || ""));
      return b.textContent + "\n" + said.join("\n");
    });
    expect(text.match(/.{0,20}(매너|온도|°C|℃|36\.5).{0,20}/g), name).toBeNull();
    seen.push(name);
  };
  const P = { status: "accepted" };
  const errors = await openApp(page, {
    demo: {
      posts: [myPost()],
      records: { [ME]: rec(12) },
      proposals: [proposal("p1", "감자도리"), proposal("p2", "밤산책", P), proposal("p3", "요리하는곰", P),
        proposal("p4", "토마토밭", { status: "noshow", noshowSide: "me" }), proposal("p5", "밤장보기", { status: "noshow" })],
    },
  });
  await page.evaluate(() => window.__app.openAuth("signup"));
  await clean("회원가입", page.locator("#authSheet"));
  await closeAll(page);
  await signIn(page);
  await goFeed(page);
  await clean("피드·계정 버튼", page.locator("#acctBtn"));
  await openDetail(page, "s1");
  await clean("상세", ownerRow(page));
  await page.locator("#chatBtn").click();
  await clean("상세에서 연 채팅", page.locator("#chatMeta"));
  await page.locator("#chatForm .send").click();
  await page.locator("#chatSheet [data-back]").click();
  await page.locator("#proposeBtn").click();
  await clean("제안 보내기", page.locator("#proposeTitle"));
  await closeAll(page);
  await page.locator("#acctBtn").click();
  await clean("내 계정", page.locator("#accountTitle"));
  await closeAll(page);
  await openMine(page);
  await clean("내 나눔", page.locator("#mineBody .profile"));
  await page.locator("#mineBody [data-thread]").first().click();
  await clean("내 나눔에서 연 채팅", page.locator("#chatName"));
  await closeAll(page);
  await openProps(page);
  await clean("받은 제안", propCard(page, "p1"));
  await propCard(page, "p1").locator("[data-pick]").click();
  await clean("약속 잡기", page.locator("#apptConfirm"));
  await closeAll(page);
  await openApptFromProps(page, "p2");
  await clean("만나기 전", page.locator("#apptComplete"));
  await page.locator("#apptComplete").click();
  await clean("만남 완료", page.locator("#apptReview"));
  await page.locator("#apptReview").click();
  await clean("후기 남기기", page.locator("#reviewSend"));
  await page.locator("#reviewBody .rtag").first().click();
  await page.locator("#reviewSend").click();
  await clean("후기 보낸 뒤", page.locator("#reviewDone"));
  await settle(page);
  await closeAll(page);
  await openApptFromProps(page, "p3");
  await page.locator("#apptNoShow").click();
  await clean("노쇼 확인", page.locator("#noshowAsk"));
  await page.locator("#noshowYes").click();
  await clean("노쇼 신고함", page.locator("#apptDone"));
  await settle(page);
  for (const [pid, name] of [["p4", "노쇼 신고받음"], ["p5", "누군지 모르는 노쇼"]]) {
    await closeAll(page);
    await openApptFromProps(page, pid);
    await clean(name, page.locator("#apptDone"));
  }
  expect(seen).toHaveLength(18);
  expect(errors).toEqual([]);
});

test("AC3 12줌과 1줌과 첫 나눔이에요의 글자색이 같다", async ({ page }) => {
  await openApp(page);
  await goFeed(page, "apt");
  const color = (id) => card(page, id).locator(".rec").evaluate((e) => getComputedStyle(e).color);
  const twelve = await color("s1"), first = await color("s5");
  await page.locator('#scopeSeg [data-scope="station"]').click();
  await expect(card(page, "s2")).toBeVisible();
  const one = await color("s2");
  expect(first).toBe(twelve);
  expect(one).toBe(twelve);
});

test("AC4 0줌에 노쇼 1번인 이웃은 0줌 · 약속 0%로 보이고 첫 나눔이에요로 보이지 않는다", async ({ page }) => {
  await openApp(page, { demo: { records: { "감자도리": rec(0, 1) } } });
  await goFeed(page);
  await expect(card(page, "s1").locator(".rec")).toHaveText("0줌 · 약속 0%");
  await openDetail(page, "s1");
  await expect(ownerRow(page).locator(".rec")).toHaveText("0줌 · 약속 0%");
  await expect(ownerRow(page)).toContainText("약속 1번 중 0번 지켰어요");
  await expect(ownerRow(page)).not.toContainText("첫 나눔이에요");
});

test("AC4 내가 0줌에 노쇼 1번이면 계정 버튼은 0줌, 내 계정은 0줌 · 약속 0%로 보인다", async ({ page }) => {
  await openApp(page, { demo: { records: { [ME]: rec(0, 1) } }, login: true });
  await goFeed(page);
  await expectAcct(page, "0줌", "0줌 · 약속 0%");
  await page.locator("#acctBtn").click();
  await expect(page.locator("#accountBody .profile .rec")).toHaveText("0줌 · 약속 0%");
  await expect(page.locator("#accountBody .my-rec")).toContainText("약속 1번 중 0번 지켰어요");
  await expect(page.locator("#accountBody")).not.toContainText("아직 마친 나눔이 없어요");
});

for (const [zoom, noshow, text] of [[198, 1, "198줌 · 약속 99%"], [199, 1, "199줌 · 약속 99%"], [999, 1, "999줌 · 약속 99%"], [1, 199, "1줌 · 약속 0%"]]) {
  test(`약속 ${zoom + noshow}번 중 ${zoom}번 지킨 이웃은 소수점을 버린 ${text}로 보인다`, async ({ page }) => {
    await openApp(page, { demo: { records: { "감자도리": rec(zoom, noshow) } } });
    await goFeed(page);
    await expect(card(page, "s1").locator(".rec")).toHaveText(text);
    await openDetail(page, "s1");
    await expect(ownerRow(page)).toContainText(`약속 ${zoom + noshow}번 중 ${zoom}번 지켰어요`);
  });
}

test("AC5 기록을 못 불러온 이웃의 피드·상세·채팅·제안 보내기에는 줌 기록 자리가 비어 있다", async ({ page }) => {
  const errors = await openApp(page, { demo: { posts: [otherPost()] }, login: true });
  await goFeed(page);
  await expect(card(page, "o1").locator(".rec")).toHaveCount(0);
  await expectNoLeftover(card(page, "o1").locator(".card-foot"));
  await openDetail(page, "o1");
  await expect(ownerRow(page)).toContainText("모르는이웃");
  await expect(ownerRow(page).locator(".rec, .rec-line, .rec-tags")).toHaveCount(0);
  await expectNoLeftover(ownerRow(page).locator(".v"));
  await page.locator("#chatBtn").click();
  await expect(page.locator("#chatMeta")).toHaveText(`모르는 이웃의 글 · ${APT}`);
  await page.locator("#chatSheet [data-back]").click();
  await page.locator("#proposeBtn").click();
  await expect(page.locator("#proposeBody .sheet-sub")).toHaveText("모르는 이웃의 글 · 모르는이웃");
  expect(errors).toEqual([]);
});

test("AC5 기록을 못 불러온 이웃과의 받은 제안·약속·완료·후기 화면에도 줌 기록 자리가 비어 있다", async ({ page }) => {
  const errors = await openApp(page, { demo: { posts: [myPost()], proposals: [proposal("p1", "모르는이웃")] }, login: true });
  await goFeed(page);
  await openProps(page);
  await expect(propCard(page, "p1").locator(".who small")).toHaveText(`${APT} 인증`);
  await expect(propCard(page, "p1").locator(".rec-tags")).toHaveCount(0);
  await propCard(page, "p1").locator("[data-pick]").click();
  await expectNoLeftover(appt(page).locator(".sheet-sub"));
  await page.locator("#apptConfirm").click();
  await expect(apptWith(page)).toHaveText("모르는이웃");
  await page.locator("#apptComplete").click();
  await expect(page.locator("#apptTitle")).toHaveText("만남 완료");
  await expect(apptWith(page)).toHaveText("모르는이웃");
  await page.locator("#apptReview").click();
  await expect(page.locator("#reviewBody .sheet-sub")).toHaveText(/^모르는이웃 · 내일/);
  await expectNoLeftover(page.locator("#reviewBody .sheet-sub"));
  expect(errors).toEqual([]);
});

test.describe("가로 360px 화면", () => {
  test.use({ viewport: { width: 360, height: 740 } });
  const LONG_NICK = "가나다라마바사아자차카타"; // 닉네임은 12자까지
  for (const [label, r] of [["128줌 · 약속 100%", rec(128, 0, { [T.time]: 128, [T.fresh]: 127, [T.kind]: 126 })], ["첫 나눔이에요", rec(0)]]) {
    test(`AC6 피드·상세·받은 제안·내 계정·계정 버튼에서 ${label}가 넘치거나 잘리지 않는다`, async ({ page }) => {
      await openApp(page, {
        demo: { posts: [myPost()], records: { "감자도리": r, [ME]: r }, proposals: [proposal("p1", "감자도리")] },
        profile: { id: ME, email: "", nickname: LONG_NICK, apt_name: APT, dong_name: "여의도동", station_name: "여의도역", mart_name: "이마트 여의도점" },
        login: true,
      });
      await goFeed(page);
      const acct = page.locator("#acctRec");
      await expect(acct).toHaveText(label.split(" · ")[0]);
      await expectNotClipped(acct);
      const feedRec = card(page, "s1").locator(".rec");
      await expect(feedRec).toHaveText(label);
      await expectNotClipped(feedRec);
      await expectNoSideScroll(page);

      await openDetail(page, "s1");
      await expect(ownerRow(page).locator(".rec")).toHaveText(label);
      await expectNotClipped(ownerRow(page).locator(".rec"));
      for (const tag of await ownerRow(page).locator(".rec-tags span").all()) await expectNotClipped(tag);
      await expectNoSideScroll(page);
      await closeAll(page);

      await openProps(page);
      await expect(propCard(page, "p1").locator(".who small")).toContainText(label);
      await expectNotClipped(propCard(page, "p1").locator(".who small"));
      await expectNoSideScroll(page);
      await closeAll(page);

      await page.locator("#acctBtn").click();
      await expect(page.locator("#accountBody .profile .rec")).toHaveText(label);
      await expectNotClipped(page.locator("#accountBody .profile .rec"));
      for (const line of await page.locator("#accountBody .my-rec > *").all()) await expectNotClipped(line);
      await expectNoSideScroll(page);
    });
  }

  test("AC6 받은 제안에서 마트 이름이 30자이고 기록이 길어도 둘 다 잘리지 않는다", async ({ page }) => {
    const mart = "이마트 트레이더스 홀세일 클럽 영등포 여의도점 지하 일층 식품";
    await openApp(page, {
      demo: {
        posts: [myPost({ scope: "mart", martName: mart })],
        records: { "감자도리": rec(1280, 1, { [T.time]: 1000, [T.fresh]: 900, [T.kind]: 800 }) },
        proposals: [proposal("p1", "감자도리")],
      },
      profile: { id: ME, email: "", nickname: NICK, apt_name: APT, dong_name: "여의도동", station_name: "여의도역", mart_name: mart },
      login: true,
    });
    await goFeed(page, "mart");
    await openProps(page);
    const line = propCard(page, "p1").locator(".who small");
    await expect(line).toHaveText(`${mart} 인증 · 1280줌 · 약속 99%`);
    await expectNotClipped(line);
    for (const tag of await propCard(page, "p1").locator(".rec-tags span").all()) await expectNotClipped(tag);
    await expectNoSideScroll(page);
  });
});

// ---------- 상세·제안·계정·채팅 (AC7~AC15) ----------

test("AC7 감자도리 글 상세에 나눔 기록, 지킨 약속 수, 1줌의 뜻이 보인다", async ({ page }) => {
  await openApp(page);
  await goFeed(page);
  await openDetail(page, "s1");
  await expect(ownerRow(page).locator(".k")).toHaveText("나눔자 · 나눔 기록");
  await expect(ownerRow(page).locator(".rec")).toHaveText("12줌 · 약속 100%");
  await expect(ownerRow(page).getByText("약속 12번 중 12번 지켰어요", { exact: true })).toBeVisible();
  await expect(ownerRow(page).getByText("1줌은 이웃과 나눔을 한 번 마쳤다는 뜻이에요", { exact: true })).toBeVisible();
});

for (const [who, scope, places, id, tags] of [
  ["토마토밭", "station", null, "s4", [`🥬 ${T.fresh} 15`, `⏰ ${T.time} 12`, `😊 ${T.kind} 9`]],
  ["장보는토끼", "mart", null, "k1", [`😊 ${T.kind} 2`]],
  ["밤장보기", "mart", LOTTE, "k3", [`⏰ ${T.time} 9`, `😊 ${T.kind} 9`, `🥬 ${T.fresh} 4`]],
]) {
  test(`AC8 ${who} 글 상세에 받은 후기가 많은 순서로 보인다`, async ({ page }) => {
    await openApp(page, { places });
    await goFeed(page, scope);
    await openDetail(page, id);
    await expect(ownerRow(page).locator(".rec-tags > span")).toHaveText(tags);
  });
}

test("AC9 처음 온 102동주민 글 상세에는 첫 나눔이에요만 보이고 약속 0번과 후기 자리는 없다", async ({ page }) => {
  await openApp(page);
  await goFeed(page);
  await openDetail(page, "s5");
  await expect(ownerRow(page).locator(".rec")).toHaveText("첫 나눔이에요");
  await expect(page.locator("#detailBody")).not.toContainText("약속 0번");
  await expect(page.locator("#detailBody .rec-tags")).toHaveCount(0);
});

test("AC10 제안 보내기 제목 아래에 글 제목과 글쓴이의 줌 기록이 보인다", async ({ page }) => {
  await openApp(page, { login: true });
  await goFeed(page);
  await openDetail(page, "s1");
  await page.locator("#proposeBtn").click();
  await expect(page.locator("#proposeBody .sheet-sub")).toHaveText("대파 1단 반만 나눌 분 · 감자도리 · 12줌 · 약속 100%");
});

test("AC11 받은 제안마다 제안한 사람의 줌 기록과 후기가 보이고 수락을 눌러도 같은 기록이 보인다", async ({ page }) => {
  await openApp(page, { demo: { posts: [myPost()], proposals: [proposal("p1", "토마토밭"), proposal("p2", "밤산책"), proposal("p3", "102동주민")] }, login: true });
  await goFeed(page);
  await openProps(page);
  await expect(propCard(page, "p1").locator(".who small")).toHaveText(`${APT} 인증 · 23줌 · 약속 95%`);
  await expect(propCard(page, "p1").locator(".rec-tags > span")).toHaveText([`🥬 ${T.fresh} 15`, `⏰ ${T.time} 12`, `😊 ${T.kind} 9`]);
  await expect(propCard(page, "p2").locator(".who small")).toHaveText(`${APT} 인증 · 1줌 · 약속 100%`);
  await expect(propCard(page, "p2").locator(".rec-tags")).toHaveCount(0);
  await expect(propCard(page, "p3").locator(".who small")).toHaveText(`${APT} 인증 · 첫 나눔이에요`);
  await propCard(page, "p1").locator("[data-pick]").click();
  await expect(appt(page).locator(".sheet-sub")).toContainText("당근 한 봉지 나눠요 · 토마토밭 · 23줌 · 약속 95%");
});

test("AC12 나눔 기록이 없는 사람으로 로그인하면 첫 나눔이에요와 아직 없다는 안내가 보인다", async ({ page }) => {
  await openApp(page, { login: true });
  await goFeed(page);
  await expectAcct(page, "첫 나눔이에요", "첫 나눔이에요");
  await page.locator("#acctBtn").click();
  await expect(page.locator("#accountBody .profile .rec")).toHaveText("첫 나눔이에요");
  await expect(page.locator("#accountBody").getByText("아직 마친 나눔이 없어요", { exact: true })).toBeVisible();
  await expect(page.locator("#accountBody").getByText("아직 받은 후기가 없어요", { exact: true })).toBeVisible();
});

test("AC13 12줌인 사람으로 로그인하면 계정 버튼은 12줌, 내 계정과 내 나눔은 12줌 · 약속 100%로 보인다", async ({ page }) => {
  await openApp(page, { demo: { records: { [ME]: rec(12, 0, { [T.kind]: 3 }) } }, login: true });
  await goFeed(page);
  await expectAcct(page, "12줌", "12줌 · 약속 100%");
  await page.locator("#acctBtn").click();
  await expect(page.locator("#accountBody .profile .rec")).toHaveText("12줌 · 약속 100%");
  await expect(page.locator("#accountBody .my-rec")).toContainText("약속 12번 중 12번 지켰어요");
  await expect(page.locator("#accountBody .rec-tags > span")).toHaveText([`😊 ${T.kind} 3`]);
  await closeAll(page);
  await openMine(page);
  await expect(page.locator("#mineBody .profile .rec")).toHaveText("12줌 · 약속 100%");
});

test("AC14 상세에서 연 채팅 머리에는 줌 기록이 보이고 내 나눔에서 연 채팅은 그 자리가 비어 있다", async ({ page }) => {
  await openApp(page, { login: true });
  await goFeed(page);
  await expect(page.locator("#chatMeta")).toHaveText("");
  await openDetail(page, "s1");
  await page.locator("#chatBtn").click();
  await expect(page.locator("#chatMeta")).toHaveText(`대파 1단 반만 나눌 분 · ${APT} · 12줌 · 약속 100%`);
  await page.locator("#chatInput").fill("안녕하세요");
  await page.locator("#chatForm .send").click();
  await expect(page.locator("#bubbles .bubble.me")).toHaveText(["안녕하세요"]);
  await closeAll(page);
  await openMine(page);
  await page.locator("#mineBody [data-thread]").click();
  await expect(page.locator("#chatName")).toHaveText("감자도리");
  await expect(page.locator("#chatMeta")).toHaveText("대파 1단 반만 나눌 분");
});

test("AC15 회원가입 화면 아래에 나눔을 마칠 때마다 1줌씩 쌓인다는 안내가 보인다", async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => window.__app.openAuth("signup"));
  await expect(page.locator("#authSheet").getByText("나눔을 한 번 마칠 때마다 1줌씩 쌓여요.", { exact: true })).toBeVisible();
});

// ---------- 만남 완료·후기·노쇼 (AC16~AC20) ----------

const dealWith = (by, over) => ({
  posts: [myPost({ acceptedCount: 1, proposalCount: 1 })], records: { [ME]: rec(12) },
  proposals: [proposal("p1", by, { status: "accepted", ...over })],
});

test("AC16 만났어요를 누르면 두 사람 줌이 바로 1씩 늘고 완료 화면을 다시 열어도 또 늘지 않는다", async ({ page }) => {
  const errors = await openApp(page, { demo: dealWith("감자도리"), login: true });
  await goFeed(page);
  await openApptFromProps(page, "p1");
  await expect(apptWith(page)).toHaveText("감자도리 · 12줌 · 약속 100%");
  await page.locator("#apptComplete").click();
  await expect(appt(page).locator(".sheet-sub")).toHaveText("감자도리님과 나에게 1줌씩 쌓였어요.");
  await expectToastShown(page, "만남 완료로 표시했어요");
  await expect(apptWith(page)).toHaveText("감자도리 · 13줌 · 약속 100%");
  await expect(appt(page)).not.toContainText("→");
  await expect(appt(page)).toContainText("좋았던 점을 후기로 남겨 주세요. 상대 기록에 횟수로 보여요.");
  await expect(appt(page).locator(".rb-row").filter({ hasText: "나눔 기록" })).toContainText("둘 다 +1줌");
  await expect(appt(page).locator(".rb-row").filter({ hasText: "후기를 남기면" })).toContainText("상대 후기에 더해져요");
  await expectAcct(page, "13줌", "13줌 · 약속 100%");

  await closeAll(page);
  await openApptFromProps(page, "p1");
  await expect(page.locator("#apptTitle")).toHaveText("만남 완료");
  await expect(apptWith(page)).toHaveText("감자도리 · 13줌 · 약속 100%");
  await expectAcct(page, "13줌", "13줌 · 약속 100%");

  // 새로고침해도 그대로, 피드에서도 같다
  await page.reload();
  await ready(page);
  await signIn(page);
  await goFeed(page);
  await expectAcct(page, "13줌", "13줌 · 약속 100%");
  await expect(card(page, "s1").locator(".rec")).toHaveText("13줌 · 약속 100%");
  expect(errors).toEqual([]);
});

test("AC16 만났어요를 빠르게 두 번 눌러도 1줌만 늘어난다", async ({ page }) => {
  await openApp(page, { demo: dealWith("감자도리"), login: true });
  await goFeed(page);
  await openApptFromProps(page, "p1");
  await page.evaluate(() => { const b = document.getElementById("apptComplete"); b.click(); b.click(); });
  await expect(page.locator("#apptTitle")).toHaveText("만남 완료");
  await settle(page);
  await expect(apptWith(page)).toHaveText("감자도리 · 13줌 · 약속 100%");
  await expectAcct(page, "13줌", "13줌 · 약속 100%");
});

test("AC16 내가 제안한 사람일 때도 만났어요를 누르면 글쓴이와 나 모두 1줌 늘어난다", async ({ page }) => {
  await openApp(page, { demo: { proposals: [sentToS1({ status: "accepted" })] }, login: true });
  await goFeed(page);
  await expectAcct(page, "첫 나눔이에요", "첫 나눔이에요");
  await openMine(page);
  await page.locator("#mineBody [data-appt]").click();
  await page.locator("#apptComplete").click();
  await expect(appt(page).locator(".sheet-sub")).toHaveText("감자도리님과 나에게 1줌씩 쌓였어요.");
  await expect(apptWith(page)).toHaveText("감자도리 · 13줌 · 약속 100%");
  await expectAcct(page, "1줌", "1줌 · 약속 100%");
  await closeAll(page);
  await expect(card(page, "s1").locator(".rec")).toHaveText("13줌 · 약속 100%");
});

test("AC17 후기를 보내면 고른 태그가 보이고 상대의 줌과 약속 %와 내 계정 버튼 숫자는 바뀌지 않는다", async ({ page }) => {
  const errors = await openApp(page, { demo: dealWith("감자도리", { status: "completed" }), login: true });
  await goFeed(page);
  await openApptFromProps(page, "p1");
  await page.locator("#apptReview").click();
  await expect(page.locator("#reviewBody .sheet-sub")).toHaveText("감자도리 · 12줌 · 약속 100% · 내일 저녁 7:00 · 105동 앞");
  await page.locator("#reviewBody .rtag").nth(0).click();
  await page.locator("#reviewBody .rtag").nth(2).click();
  await page.locator("#reviewSend").click();
  await expect(page.locator("#reviewBody .appt-kicker")).toHaveText("감자도리님이 받은 후기에 더했어요");
  await expect(page.locator("#reviewBody .appt-with")).toHaveText(`${T.time} · ${T.kind}`);
  await expect(page.locator("#reviewBody")).not.toContainText("→");
  await expectAcct(page, "12줌", "12줌 · 약속 100%");
  await settle(page);
  await expectAcct(page, "12줌", "12줌 · 약속 100%");
  await closeAll(page);
  await openDetail(page, "s1");
  await expect(ownerRow(page).locator(".rec")).toHaveText("12줌 · 약속 100%");
  await expect(ownerRow(page).locator(".rec-tags > span")).toHaveText([`⏰ ${T.time} 9`, `🥬 ${T.fresh} 5`, `😊 ${T.kind} 4`]);
  expect(errors).toEqual([]);
});

test("AC18 만나기 전 약속 화면에 줌과 노쇼 규칙이 보이고 상대가 안 나왔어요를 누르면 신고 결과를 먼저 알려 준다", async ({ page }) => {
  await openApp(page, { demo: dealWith("감자도리"), login: true });
  await goFeed(page);
  await openApptFromProps(page, "p1");
  await expect(appt(page).locator(".rb-row").filter({ hasText: "만나서 나누면" }).locator(".v")).toHaveText("둘 다 1줌");
  await expect(appt(page).locator(".rb-row").filter({ hasText: "연락 없이 안 나오면" }).locator(".v")).toHaveText("약속 % 내려감, 7일 제한");
  await expect(page.locator("#noshowAsk")).toBeHidden();
  await page.locator("#apptNoShow").click();
  await expect(page.locator("#noshowAsk .s")).toBeVisible();
  await expect(page.locator("#noshowAsk .s")).toHaveText("신고하면 상대의 약속 %가 내려가고, 상대는 7일 동안 글·제안을 못 올려요. 되돌릴 수 없어요.");
  // 묻기만 했을 때는 아무것도 바뀌지 않는다
  await page.locator("#noshowNo").click();
  await expect(apptWith(page)).toHaveText("감자도리 · 12줌 · 약속 100%");
});

test("AC19 12줌에 약속 100%인 상대를 노쇼로 신고하면 상대만 약속 92%로 내려가고 내 기록은 그대로다", async ({ page }) => {
  const errors = await openApp(page, { demo: dealWith("감자도리"), login: true });
  await goFeed(page);
  await openApptFromProps(page, "p1");
  await page.locator("#apptNoShow").click();
  await page.locator("#noshowYes").click();
  await expect(page.locator("#apptTitle")).toHaveText("노쇼 신고를 접수했어요");
  await expectToastShown(page, "노쇼 신고를 접수했어요");
  await expect(appt(page).locator(".sheet-sub")).toHaveText("상대의 약속 %가 내려가고, 상대는 7일 동안 글·제안을 못 올려요.");
  await expect(apptWith(page)).toHaveText("감자도리 · 12줌 · 약속 92%");
  await expectAcct(page, "12줌", "12줌 · 약속 100%");
  await settle(page);
  await expectAcct(page, "12줌", "12줌 · 약속 100%");
  await closeAll(page);
  await openApptFromProps(page, "p1");
  await expect(page.locator("#apptTitle")).toHaveText("노쇼 신고를 접수했어요");
  await expect(apptWith(page)).toHaveText("감자도리 · 12줌 · 약속 92%");
  await closeAll(page);
  await expect(card(page, "s1").locator(".rec")).toHaveText("12줌 · 약속 92%");
  expect(errors).toEqual([]);
});

const SIDES = {
  other: { title: "노쇼 신고를 접수했어요", sub: "상대의 약속 %가 내려가고, 상대는 7일 동안 글·제안을 못 올려요.", rows: [["상대 약속 %", "내려가요"], ["상대 글·제안 제한", "7일"]] },
  me: { title: "노쇼 신고를 받았어요", sub: "내 약속 %가 내려가고, 신고받은 날부터 7일 동안 글·제안을 못 올려요.", rows: [["내 약속 %", "내려가요"], ["내 글·제안 제한", "7일"]] },
  "": { title: "노쇼 신고가 있었던 약속이에요", sub: "이 약속은 끝났어요.", rows: [] },
};
async function expectNoshowSide(page, side) {
  const w = SIDES[side];
  await expect(page.locator("#apptTitle")).toHaveText(w.title);
  await expect(appt(page).locator(".sheet-sub")).toHaveText(w.sub);
  await expect(appt(page).locator(".rule-box")).toHaveCount(w.rows.length ? 1 : 0);
  await expect(appt(page).locator(".rb-row .k")).toHaveText(w.rows.map((r) => r[0]));
  await expect(appt(page).locator(".rb-row .v")).toHaveText(w.rows.map((r) => r[1]));
  if (side !== "other") await expect(appt(page)).not.toContainText("상대의 약속 %가 내려가고");
}
for (const [side, name] of [["other", "내가 신고한 약속"], ["me", "내가 신고받은 약속"], ["", "누가 안 나왔는지 모르는 옛 약속"]]) {
  test(`AC20 ${name}을 열면 그 사람에게 맞는 문구와 규칙 상자가 보인다`, async ({ page }) => {
    await openApp(page, { demo: dealWith("감자도리", side ? { status: "noshow", noshowSide: side } : { status: "noshow" }), login: true });
    await goFeed(page);
    await openApptFromProps(page, "p1");
    await expectNoshowSide(page, side);
  });
}

// ---------- 옛 저장값 (AC28) ----------

test("AC28 휴대폰에 온도만 있는 옛 프로필과 데모 글이 있어도 오류 없이 열리고 나는 첫 나눔이에요로 보인다", async ({ page }) => {
  const errors = await openApp(page, {
    demo: {
      records: undefined, // 옛 저장소에는 records가 없다
      posts: [myPost({ temp: 38.2 }), otherPost({ temp: 37.1 })],
      proposals: [proposal("p1", "모르는이웃", { temp: 37.1, ownerTemp: 38.2, status: "accepted" })],
    },
    profile: { id: ME, email: "", nickname: NICK, temp: 38.2, apt_name: APT, dong_name: "여의도동", station_name: null, mart_name: null },
    login: true,
  });
  await goFeed(page);
  await expectAcct(page, "첫 나눔이에요", "첫 나눔이에요");
  await expect(card(page, "l1").locator(".rec")).toHaveText("첫 나눔이에요");
  await expect(card(page, "o1").locator(".rec")).toHaveCount(0);
  await openApptFromProps(page, "p1");
  await expect(apptWith(page)).toHaveText("모르는이웃");
  await expect(page.locator("body")).not.toContainText("38.2");
  expect(errors).toEqual([]);
});

// ---------- 뒤로 가기 (완료·노쇼·후기 뒤 열어 둔 화면) ----------

const openId = (page) => page.evaluate(() => Array.from(document.querySelectorAll(".page-view.open")).map((e) => e.id).join(","));
const back = (page, sheet) => page.locator(`#${sheet} [data-back]`).click();
const mineAppt = (page) => page.locator("#mineBody .mine-item").filter({ hasText: "감자도리" });

/** 약속 화면에서 하는 일 세 가지와, 그 뒤 화면에 보여야 할 값. 상대는 감자도리(12줌), 나는 12줌에서 시작한다 */
const ACTIONS = {
  "만남 완료": {
    start: "accepted", other: "13줌 · 약속 100%", mine: "13줌 · 약속 100%", state: "만남 완료", row: "후기 쓰기",
    act: async (page) => {
      await page.locator("#apptComplete").click();
      await expect(page.locator("#apptTitle")).toHaveText("만남 완료");
    },
  },
  "노쇼 신고": {
    start: "accepted", other: "12줌 · 약속 92%", mine: "12줌 · 약속 100%", state: "노쇼 신고", row: "노쇼 신고",
    act: async (page) => {
      await page.locator("#apptNoShow").click();
      await page.locator("#noshowYes").click();
      await expect(page.locator("#apptTitle")).toHaveText("노쇼 신고를 접수했어요");
    },
  },
  "후기": {
    start: "completed", other: "12줌 · 약속 100%", mine: "12줌 · 약속 100%", state: "후기 완료", row: "후기 완료", timeTag: 9,
    act: async (page) => {
      await page.locator("#apptReview").click();
      await sendReview(page);
      expect(await openId(page)).toBe("apptSheet");
      await expect(page.locator("#apptTitle")).toHaveText("후기까지 남겼어요");
    },
  },
};
async function sendReview(page) {
  await page.locator("#reviewBody .rtag").nth(0).click();
  await page.locator("#reviewSend").click();
  await expect(page.locator("#reviewTitle")).toHaveText("후기를 남겼어요");
  await page.locator("#reviewDone").click();
}

for (const [name, a] of Object.entries(ACTIONS)) {
  test(`${name} 뒤에 뒤로 가면 받은 제안, 글 상세, 피드 순서로 돌아가고 모두 새 값이 보인다`, async ({ page }) => {
    const deal = dealWith("감자도리", { status: a.start });
    deal.posts.push(...[1, 2, 3, 4].map((n) => otherPost({ id: `f${n}`, title: `채움 글 ${n}` })));
    const errors = await openApp(page, { demo: deal, login: true });
    await goFeed(page);
    // 피드를 내려 둔 채로 글을 연다
    const y = await page.evaluate(() => { window.scrollTo(0, 180); const y0 = window.scrollY; document.querySelector('#feed .card[data-id="l1"]').click(); return y0; });
    expect(y).toBeGreaterThan(100);
    await expect(page.locator("#detailSheet")).toHaveClass(/open/);
    await page.locator("#propsBtn").click();
    await propCard(page, "p1").locator("[data-appt]").click();
    await a.act(page);

    await back(page, "apptSheet");
    expect(await openId(page)).toBe("propsSheet");
    await expect(propCard(page, "p1").locator(".who small")).toHaveText(`${APT} 인증 · ${a.other}`);
    await expect(propCard(page, "p1").locator(".prop-state")).toHaveText(a.state);
    await expect(propCard(page, "p1").locator(".rec-tags > span").first()).toHaveText(`⏰ ${T.time} ${a.timeTag || 8}`);

    await back(page, "propsSheet");
    expect(await openId(page)).toBe("detailSheet");
    await expect(ownerRow(page).locator(".rec")).toHaveText(a.mine);
    await expect(page.locator("#detailBody .pt-state")).toHaveText(a.state);

    await back(page, "detailSheet");
    expect(await openId(page)).toBe("");
    expect(await page.evaluate(() => window.scrollY)).toBe(y);
    await expect(card(page, "s1").locator(".rec")).toHaveText(a.other);
    expect(errors).toEqual([]);
  });

  test(`내 나눔에서 연 약속에서 ${name} 뒤에 뒤로 가면 내 나눔에 새 값이 보인다`, async ({ page }) => {
    await openApp(page, { demo: dealWith("감자도리", { status: a.start }), login: true });
    await goFeed(page);
    await openMine(page);
    if (a.start === "completed") {
      await mineAppt(page).locator("[data-review]").click();
      await sendReview(page);
    } else {
      await mineAppt(page).locator("[data-appt]").click();
      await a.act(page);
      await back(page, "apptSheet");
    }
    expect(await openId(page)).toBe("mineSheet");
    await expect(page.locator("#mineBody .profile .rec")).toHaveText(a.mine);
    await expect(mineAppt(page)).toContainText(a.row);
    await expect(mineAppt(page).locator("[data-appt]")).toHaveCount(0);
    await back(page, "mineSheet");
    expect(await openId(page)).toBe("");
  });
}

// ---------- 실제 DB 흉내 (AC27 앞 절반, live 경로) ----------
// 가짜 서버는 받은 요청을 검사한다. 모르는 주소나 틀린 값에는 실패로 답하고, 정해 두지 않은 요청이 하나라도 오면 테스트가 실패한다.
// 브레인 lessons/ci/fake-server-must-check-requests

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
const RPC = { counts: "rpc/hanjum_record_counts", complete: "rpc/hanjum_complete_meet", noshow: "rpc/hanjum_report_noshow", review: "rpc/hanjum_leave_review" };

const liveDb = (over = {}) => ({
  posts: [
    { id: 1, user_id: "A", scope: "apt", apt_name: APT, dong_name: "여의도동", cat: "veg", title: "이웃 글", method: "cash", price: 1000, slots: 3, created_at: new Date().toISOString() },
    { id: 2, user_id: ME, scope: "apt", apt_name: APT, dong_name: "여의도동", cat: "veg", title: "내 글", method: "cash", price: 1000, slots: 9, created_at: new Date().toISOString() },
  ],
  profiles: [{ user_id: "A", nickname: "에이" }, { user_id: "B", nickname: "비" }, { user_id: ME, nickname: NICK, apt_name: APT, dong_name: "여의도동" }],
  proposals: [], reviews: [], ledger: [],
  counts: { A: rec(12, 1, { [T.kind]: 2 }), B: rec(1), [ME]: rec(4) },
  hold: {},  // { 주소: true } 이면 답하지 않는다. release로 풀 때까지 기다린다
  fail: {},  // { 주소: 상태 코드 } 이면 그 코드로 실패한다
  ...over,
});
const liveProposal = (over = {}) => ({ id: 7, post_id: 2, user_id: "A", method: "cash", amount: 1000, content: "주세요", status: "accepted", meet_date: "내일", meet_time: "저녁 7:00", meet_place: "105동 앞", created_at: new Date().toISOString(), ...over });

/** 가짜 Supabase가 한 요청에 줄 답 [상태, 내용]. 정해 두지 않은 요청이면 null */
function answer(db, method, what, query, body) {
  const no = (message) => [400, { code: "P0001", message }];
  const only = (...keys) => Object.keys(query).every((k) => ["select", "order", "limit"].includes(k) || keys.includes(k));
  const eq = (k) => (query[k] === undefined ? undefined : /^eq\./.test(query[k]) ? query[k].slice(3) : "?");
  const same = (row, ...keys) => keys.every((k) => eq(k) === undefined || String(row[k]) === eq(k));
  const bodyIs = (...keys) => JSON.stringify(Object.keys(body || {}).sort()) === JSON.stringify(keys.sort());

  if (method === "POST" && what === RPC.counts) {
    if (!bodyIs("p_ids") || !Array.isArray(body.p_ids) || !body.p_ids.length || !body.p_ids.every((id) => db.counts[id])) return null;
    return [200, body.p_ids.map((id) => ({ user_id: id, ...db.counts[id] }))];
  }
  if (method === "POST" && [RPC.complete, RPC.noshow, RPC.review].includes(what)) {
    if (what === RPC.review ? !bodyIs("p_id", "p_tags") : !bodyIs("p_id")) return null;
    const p = db.proposals.find((x) => x.id === body.p_id);
    if (!p) return no("약속을 찾을 수 없어요");
    const owner = db.posts.find((x) => x.id === p.post_id).user_id;
    const other = p.user_id === ME ? owner : p.user_id;
    if (what === RPC.review) {
      if (!Array.isArray(body.p_tags) || !body.p_tags.length || !body.p_tags.every((t) => Object.values(T).includes(t))) return null;
      if (p.status !== "completed") return no("만남을 완료한 뒤에 후기를 남길 수 있어요");
      db.reviews.push({ proposal_id: p.id, reviewer_id: ME });
      body.p_tags.forEach((t) => { db.counts[other].tags[t] = (db.counts[other].tags[t] || 0) + 1; });
      return [200, { proposal_id: p.id }];
    }
    if (!["accepted", "changed"].includes(p.status)) return no("확정된 약속만 처리할 수 있어요");
    if (what === RPC.complete) {
      p.status = "completed";
      db.counts[other].zoom++; db.counts[ME].zoom++;
    } else {
      p.status = "noshow";
      db.counts[other].noshow++;
      db.ledger.push({ proposal_id: p.id, user_id: other });
    }
    return [200, p];
  }
  if (method === "HEAD" && what === "hanjum_messages" && only("receiver_id", "read_at")) return [200, []];
  if (method !== "GET") return null;
  switch (what) {
    case "hanjum_posts":
      return only("scope", "apt_name", "user_id") ? [200, db.posts.filter((r) => same(r, "scope", "apt_name", "user_id"))] : null;
    case "hanjum_profiles": {
      const list = /^in\.\((.+)\)$/.exec(query.user_id || "");
      if (!only("user_id") || !query.user_id) return null;
      return [200, db.profiles.filter((r) => (list ? list[1].replace(/"/g, "").split(",").includes(r.user_id) : same(r, "user_id")))];
    }
    case "hanjum_proposals":
      if (!only("post_id")) return null;
      return [200, db.proposals.filter((r) => same(r, "post_id")).map((p) => (/hanjum_posts\(/.test(query.select) ? { ...p, hanjum_posts: db.posts.find((x) => x.id === p.post_id) } : p))];
    case "hanjum_reviews":
      return only("reviewer_id") && eq("reviewer_id") === ME ? [200, db.reviews] : null;
    case "hanjum_records":
      return only("result") && eq("result") === "noshow" ? [200, db.ledger] : null;
    case "hanjum_messages":
      return only() ? [200, []] : null;
    default: return null;
  }
}

/** 화면 시계를 1초씩 앞당기며 기다린다. 3초 제한이 여러 번 이어지는 화면도 실제로는 1초 안에 끝난다 */
async function skipUntil(page, done, what) {
  for (let s = 0; s <= 15; s++) {
    if (await done()) return;
    await page.clock.fastForward(1000);
    await new Promise((r) => setTimeout(r, 40));
  }
  throw new Error(`화면 시계로 15초가 지나도 안 됨: ${what}`);
}

test.describe("실제 DB 흉내", () => {
  let unexpected;
  test.beforeEach(() => { unexpected = []; });
  test.afterEach(() => { expect(unexpected, "가짜 서버에 정해 두지 않은 요청").toEqual([]); });

  /** 가짜 Supabase로 앱을 연다. db를 바꾸면 다음 답부터 바뀐다 */
  async function openLive(page, db, { clock = false } = {}) {
    const errors = [], calls = [], waiting = [];
    page.on("pageerror", (e) => errors.push(e.message));
    if (clock) await page.clock.install();
    await page.route(/supabase\.co/, (r) => {
      const req = r.request(), url = new URL(req.url());
      if (req.method() === "OPTIONS") return r.fulfill({ status: 200, headers: CORS });
      const what = url.pathname.replace("/rest/v1/", ""), query = Object.fromEntries(url.searchParams);
      const body = req.method() === "POST" ? req.postDataJSON() : undefined;
      calls.push({ what, method: req.method(), query, body });
      const run = () => {
        const [status, json] = db.fail[what]
          ? [db.fail[what], { code: db.fail[what] === 404 ? "PGRST202" : "XX000", message: db.fail[what] === 404 ? "Could not find the function" : "서버가 잠시 아파요" }]
          : answer(db, req.method(), what, query, body) || [418, { code: "QA", message: "정해 두지 않은 요청" }];
        if (status === 418) unexpected.push(`${req.method()} ${what} ${url.search} ${JSON.stringify(body)}`);
        return r.fulfill({ status, headers: { ...CORS, "content-range": "*/0" }, contentType: "application/json", body: req.method() === "HEAD" ? "" : JSON.stringify(json) });
      };
      if (db.hold[what]) waiting.push({ what, run }); else return run();
    });
    await page.goto("/index.html");
    const booted = () => page.evaluate(() => !!(window.__app && window.__app.dbMode));
    if (clock) await skipUntil(page, booted, "앱 열기"); else await ready(page);
    expect(await page.evaluate(() => window.__app.dbMode)).toBe("live");
    return {
      errors, calls,
      sent: (what) => calls.filter((c) => c.what === what).map((c) => c.body),
      release: async (what) => { delete db.hold[what]; for (const w of waiting.splice(0)) if (w.what === what) await w.run(); else waiting.push(w); },
    };
  }

  async function openLiveAppt(page) {
    await goFeed(page);
    await openDetail(page, "2");
    await page.locator("#propsBtn").click();
    await propCard(page, "7").locator("[data-appt]").click();
    await expect(page.locator("#apptSheet")).toHaveClass(/open/);
  }

  for (const [name, status] of [["SQL 실행 전이라 기록 함수가 없어도", 404], ["기록 함수가 오류를 내도", 500]]) {
    test(`AC27·AC5 ${name} 피드와 닉네임은 보이고 줌 기록 자리만 비어 있다`, async ({ page }) => {
      const { errors, sent } = await openLive(page, liveDb({ fail: { [RPC.counts]: status } }));
      await signIn(page);
      await goFeed(page);
      expect(sent(RPC.counts).length).toBeGreaterThan(0);
      await expectBlankRecords(page);
      expect(errors).toEqual([]);
    });
  }
  /** 이웃 글과 내 계정에 닉네임은 나오고 기록 자리만 비어 있다 */
  async function expectBlankRecords(page) {
    await expect(card(page, "1").locator(".rec")).toHaveCount(0);
    await expectNoLeftover(card(page, "1").locator(".card-foot"));
    await expectAcct(page, "", "");
    await openDetail(page, "1");
    await expect(ownerRow(page).locator(".v")).toContainText("에이");
    await expect(ownerRow(page).locator(".rec, .rec-line, .rec-tags")).toHaveCount(0);
    await closeAll(page);
    // 내 기록을 못 불러온 것을 "아직 없어요"로 말하지 않는다
    await page.locator("#acctBtn").click();
    await expect(page.locator("#accountBody")).toContainText(NICK);
    await expect(page.locator("#accountBody .rec, #accountBody .my-rec")).toHaveCount(0);
    await expect(page.locator("#accountBody")).not.toContainText(/첫 나눔이에요|아직 마친 나눔이 없어요|아직 받은 후기가 없어요/);
    await closeAll(page);
  }

  test("기록을 불러오면 이웃과 나의 줌 기록이 보이고 잠깐 실패해도 내 기록은 사라지지 않는다", async ({ page }) => {
    const db = liveDb();
    await openLive(page, db);
    await signIn(page);
    await goFeed(page);
    await expect(card(page, "1").locator(".rec")).toHaveText("12줌 · 약속 92%");
    await expectAcct(page, "4줌", "4줌 · 약속 100%");
    db.fail[RPC.counts] = 500;
    await settle(page);
    await expectAcct(page, "4줌", "4줌 · 약속 100%");
    await expect(card(page, "1").locator(".rec")).toHaveCount(0);
  });

  for (const [side, name, ledger] of [
    ["me", "장부에 내가 안 나온 것으로 적힌", [{ proposal_id: 7, user_id: ME }]],
    ["other", "장부에 상대가 안 나온 것으로 적힌", [{ proposal_id: 7, user_id: "A" }]],
    ["", "장부에 줄이 없는", []],
  ]) {
    test(`AC20 ${name} 노쇼 약속은 그에 맞는 문구로 보인다`, async ({ page }) => {
      await openLive(page, liveDb({ proposals: [liveProposal({ status: "noshow" })], ledger }));
      await signIn(page);
      await openLiveAppt(page);
      await expectNoshowSide(page, side);
    });
  }

  // 약속 화면에서 서버로 보내는 세 가지. prep은 누르기 직전까지, press는 보내는 버튼
  const SENDS = {
    "만났어요": {
      start: "accepted", rpc: RPC.complete, body: { p_id: 7 }, press: "#apptComplete", busy: "기록하는 중…", from: "propsSheet", sheet: "apptSheet",
      prep: async () => {}, title: ["#apptTitle", "만남 완료"], notice: "만남 완료로 표시했어요", state: "만남 완료", other: "13줌 · 약속 92%", me: "5줌",
      locked: ["#apptResched", "#apptNoShow"], reopen: (page) => propCard(page, "7").locator("[data-appt]").click(),
    },
    "노쇼 신고": {
      start: "accepted", rpc: RPC.noshow, body: { p_id: 7 }, press: "#noshowYes", busy: "신고하는 중…", from: "propsSheet", sheet: "apptSheet",
      prep: (page) => page.locator("#apptNoShow").click(), title: ["#apptTitle", "노쇼 신고를 접수했어요"], notice: "노쇼 신고를 접수했어요", state: "노쇼 신고", other: "12줌 · 약속 85%", me: "4줌",
      locked: ["#apptResched", "#apptComplete", "#noshowNo"],
      reopen: async (page) => { await propCard(page, "7").locator("[data-appt]").click(); },
    },
    "후기 보내기": {
      start: "completed", rpc: RPC.review, body: { p_id: 7, p_tags: [T.time, T.kind] }, press: "#reviewSend", busy: "보내는 중…", from: "apptSheet", sheet: "reviewSheet",
      prep: async (page) => { await page.locator("#apptReview").click(); await page.locator("#reviewBody .rtag").nth(0).click(); await page.locator("#reviewBody .rtag").nth(2).click(); },
      title: ["#reviewTitle", "후기를 남겼어요"], state: "후기 완료", other: "12줌 · 약속 92%", me: "4줌",
      locked: [], reopen: (page) => page.locator("#apptReview").click(),
    },
  };
  async function openSend(page, s, over = {}, opts) {
    // 다른 이웃의 제안을 더해 받은 제안 화면이 스크롤되게 한다
    const db = liveDb({ proposals: [liveProposal({ status: s.start }), ...[8, 9, 10, 11, 12].map((id) => liveProposal({ id, user_id: "B", status: "pending" }))], ...over });
    const live = await openLive(page, db, opts);
    await signIn(page);
    await openLiveAppt(page);
    await s.prep(page);
    return { db, live };
  }

  for (const [name, s] of Object.entries(SENDS)) {
    const idle = name;
    const title = (page) => page.locator(s.title[0]);

    test(`${name}를 두 번 눌러도 맞는 약속 번호와 값으로 한 번만 보내고 처리 중이라고 보인다`, async ({ page }) => {
      const { db, live } = await openSend(page, s);
      db.hold[s.rpc] = true;
      await page.evaluate((q) => { document.querySelector(q).click(); document.querySelector(q).click(); }, s.press);
      await expect(page.locator(s.press)).toHaveText(s.busy);
      await expect(page.locator(s.press)).toBeDisabled();
      for (const q of s.locked) await expect(page.locator(q)).toBeDisabled();
      await page.evaluate((q) => document.querySelector(q).click(), s.press);
      await live.release(s.rpc);
      await expect(title(page)).toHaveText(s.title[1]);
      if (s.notice) await expectToastShown(page, s.notice);
      if (s.sheet === "apptSheet") await expect(apptWith(page)).toHaveText(`에이 · ${s.other}`);
      await expect(page.locator("#acctRec")).toHaveText(s.me);
      await settle(page);
      expect(live.sent(s.rpc)).toEqual([s.body]);
      expect(live.errors).toEqual([]);
    });

    test(`${name}가 실패하면 이유가 보이고 버튼이 풀려 다시 보낼 수 있다`, async ({ page }) => {
      const { db, live } = await openSend(page, s);
      db.fail[s.rpc] = 500;
      await page.locator(s.press).click();
      await expectToastShown(page, "서버가 잠시 아파요");
      await expect(page.locator(s.press)).toHaveText(idle);
      for (const q of [s.press, ...s.locked]) await expect(page.locator(q)).toBeEnabled();
      await expect(page.locator("#acctRec")).toHaveText("4줌");
      delete db.fail[s.rpc];
      await page.locator(s.press).click();
      await expect(title(page)).toHaveText(s.title[1]);
      expect(live.sent(s.rpc)).toEqual([s.body, s.body]);
    });

    test(`${name} 처리 중에 뒤로 가면 그 화면에 머물고 끝나면 그 자리에서 새 값으로 바뀐다`, async ({ page }) => {
      const { db, live } = await openSend(page, s);
      db.hold[s.rpc] = true;
      await page.locator(s.press).click();
      await expect(page.locator(s.press)).toHaveText(s.busy);
      await back(page, s.sheet);
      expect(await openId(page)).toBe(s.from);
      // 다시 열어도 처리 중이라 또 보낼 수 없다
      await s.reopen(page);
      expect(await openId(page)).toBe(s.sheet);
      await expect(page.locator(s.press)).toHaveText(s.busy);
      await expect(page.locator(s.press)).toBeDisabled();
      await back(page, s.sheet);
      const y = await page.evaluate(() => { window.scrollTo(0, 120); return window.scrollY; });
      if (s.from === "propsSheet") expect(y).toBe(120);
      await live.release(s.rpc);
      if (s.from === "propsSheet") {
        await expect(propCard(page, "7").locator(".prop-state")).toHaveText(s.state);
        await expect(propCard(page, "7").locator(".who small")).toHaveText(`${APT} 인증 · ${s.other}`);
      } else await expect(page.locator("#apptTitle")).toHaveText("후기까지 남겼어요");
      await settle(page);
      expect(await openId(page)).toBe(s.from);
      if (s.from === "propsSheet") expect(await page.evaluate(() => window.scrollY)).toBe(y);
      expect(live.sent(s.rpc)).toEqual([s.body]);
      expect(live.errors).toEqual([]);
    });

    test(`${name} 뒤에 기록 함수가 답하지 않아도 화면이 넘어가고 옛 숫자 대신 빈칸이며 다시 답하면 숫자가 돌아온다`, async ({ page }) => {
      const { db, live } = await openSend(page, s, {}, { clock: true });
      await expect(page.locator("#acctRec")).toHaveText("4줌");
      db.hold[RPC.counts] = db.hold.hanjum_records = true;
      await page.locator(s.press).click();
      await expect(page.locator(s.press)).toHaveText(s.busy);
      const done = async () => (await title(page).textContent()) === s.title[1];
      expect(await done(), "기록을 기다리는 중").toBe(false);
      await skipUntil(page, done, s.title[1]);
      await expectAcct(page, "", "");
      if (s.sheet === "apptSheet") await expect(apptWith(page)).toHaveText("에이");
      else { await page.locator("#reviewDone").click(); await expect(apptWith(page)).toHaveText("에이"); }
      await back(page, "apptSheet");
      const blank = async () => {
        await expect(propCard(page, "7").locator(".who small")).toHaveText(`${APT} 인증`);
        await expect(propCard(page, "7").locator(".prop-state")).toHaveText(s.state);
        await expect(propCard(page, "7").locator(".rec-tags")).toHaveCount(0);
        await expectAcct(page, "", "");
      };
      await blank();
      // 뒤에서 도는 다시 불러오기까지 제한 시간이 지나도 그대로다
      const asked = live.sent(RPC.counts).length;
      for (let i = 0; i < 10; i++) { await page.clock.fastForward(1000); await new Promise((r) => setTimeout(r, 40)); }
      expect(live.sent(RPC.counts).length).toBeGreaterThan(asked);
      await blank();

      db.hold = {};
      await page.evaluate(() => { window.__done = false; window.__app.refresh().then(() => { window.__done = true; }); });
      await skipUntil(page, () => page.evaluate(() => window.__done), "다시 불러오기");
      await expect(page.locator("#acctRec")).toHaveText(s.me);
      await closeAll(page);
      await expect(card(page, "1").locator(".rec")).toHaveText(s.other);
      await openDetail(page, "2");
      await page.locator("#propsBtn").click();
      await expect(propCard(page, "7").locator(".who small")).toHaveText(`${APT} 인증 · ${s.other}`);
      expect(live.sent(s.rpc)).toEqual([s.body]);
      expect(live.errors).toEqual([]);
    });
  }

  test("후기를 보내면 이웃 글 상세의 태그 횟수가 늘고 줌은 그대로다", async ({ page }) => {
    const { db } = await openSend(page, SENDS["후기 보내기"]);
    await page.locator("#reviewSend").click();
    await expect(page.locator("#reviewBody .appt-kicker")).toHaveText("에이님이 받은 후기에 더했어요");
    await settle(page);
    await closeAll(page);
    await openDetail(page, "1");
    await expect(ownerRow(page).locator(".rec")).toHaveText("12줌 · 약속 92%");
    await expect(ownerRow(page).locator(".rec-tags > span")).toHaveText([`😊 ${T.kind} 3`, `⏰ ${T.time} 1`]);
    expect(db.reviews).toHaveLength(1);
  });

  test("만났어요 뒤에 목록을 다시 불러오지 못해도 뒤로 간 화면에는 새 값이 남는다", async ({ page }) => {
    const { db, live } = await openSend(page, SENDS["만났어요"]);
    db.fail.hanjum_proposals = 500;
    const before = live.calls.length;
    await page.locator("#apptComplete").click();
    await expect(page.locator("#apptTitle")).toHaveText("만남 완료");
    await settle(page);
    expect(live.calls.slice(before).some((c) => c.what === "hanjum_proposals")).toBe(true);
    await back(page, "apptSheet");
    await expect(propCard(page, "7").locator(".prop-state")).toHaveText("만남 완료");
    await expect(propCard(page, "7").locator(".who small")).toHaveText(`${APT} 인증 · 13줌 · 약속 92%`);
    await back(page, "propsSheet");
    await expect(page.locator("#detailBody .pt-state")).toHaveText("만남 완료");
    await expect(ownerRow(page).locator(".rec")).toHaveText("5줌 · 약속 100%");
  });

  test("기록 함수가 끝까지 답하지 않아도 피드와 닉네임은 보이고 기록만 빈칸이며 다시 답하면 숫자가 돌아온다", async ({ page }) => {
    const db = liveDb({ hold: { [RPC.counts]: true } });
    const { errors } = await openLive(page, db, { clock: true });
    await page.evaluate((id) => { window.__done = false; window.__app.signInForTest({ id, app_metadata: { provider: "kakao" } }).then(() => { window.__done = true; }); }, ME);
    await skipUntil(page, () => page.evaluate(() => window.__done), "로그인");
    await page.locator('.ld-card[data-go="apt"]').click();
    await skipUntil(page, () => card(page, "1").isVisible(), "피드");
    await expectBlankRecords(page);
    db.hold = {};
    await page.evaluate(() => { window.__done = false; window.__app.refresh().then(() => { window.__done = true; }); });
    await skipUntil(page, () => page.evaluate(() => window.__done), "다시 불러오기");
    await expect(card(page, "1").locator(".rec")).toHaveText("12줌 · 약속 92%");
    await expectAcct(page, "4줌", "4줌 · 약속 100%");
    expect(errors).toEqual([]);
  });
});
