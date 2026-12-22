// 줌 기록 테스트. 스펙: 브레인 product/hanjumee/zoom-record 의 [자동] AC, 상태 만드는 법: decisions/hanjumee/0005-zoom-record-ledger 의 qa 절.
// 대부분 데모 모드다. localStorage["hanjum.demo.v2"]의 records(나는 me.id, 이웃은 닉네임)와 proposals로 상태를 만든다.
// "실제 DB 흉내" 절만 Supabase 응답을 가짜로 만들어 live 경로를 본다. 진짜 DB에는 요청이 가지 않는다.
const fs = require("fs");
const path = require("path");
const { test, expect } = require("@playwright/test");
const { expectToastShown } = require("./toast-check");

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

// ---------- 실제 DB 흉내 (AC27 앞 절반, live 경로) ----------

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
/** 가짜 Supabase. db를 바꾸면 다음 응답부터 바뀐다. db.recordsFail = 상태 코드면 기록 함수만 실패한다 */
async function openLive(page, db) {
  const errors = [], calls = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route(/supabase\.co/, (r) => {
    const url = new URL(r.request().url());
    const send = (status, json) => r.fulfill({ status, headers: CORS, contentType: "application/json", body: JSON.stringify(json) });
    if (r.request().method() === "OPTIONS") return r.fulfill({ status: 200, headers: CORS });
    const what = url.pathname.split("/rest/v1/")[1] || "";
    const eq = (k) => (url.searchParams.get(k) || "").replace(/^eq\./, "");
    const body = () => r.request().postDataJSON() || {};
    calls.push(what);
    switch (what) {
      case "rpc/hanjum_record_counts":
        if (db.recordsFail) return send(db.recordsFail, { code: db.recordsFail === 404 ? "PGRST202" : "XX000", message: "Could not find the function" });
        return send(200, body().p_ids.map((id) => ({ user_id: id, zoom: 0, noshow: 0, tags: {}, ...(db.counts[id] || {}) })));
      case "rpc/hanjum_complete_meet":
      case "rpc/hanjum_report_noshow":
        db.onRpc(what);
        return send(200, db.proposals[0]);
      case "hanjum_posts": {
        const uid = eq("user_id");
        return send(200, db.posts.filter((p) => !uid || p.user_id === uid));
      }
      case "hanjum_profiles": {
        const uid = eq("user_id");
        return send(200, db.profiles.filter((p) => !/^in\./.test(url.searchParams.get("user_id")) ? p.user_id === uid : true));
      }
      case "hanjum_proposals": return send(200, (db.proposals || []).map((p) => ({ ...p, hanjum_posts: db.posts.find((x) => x.id === p.post_id) })));
      case "hanjum_records": return send(200, db.ledger || []);
      default: return send(200, []);
    }
  });
  await page.goto("/index.html");
  await ready(page);
  expect(await page.evaluate(() => window.__app.dbMode)).toBe("live");
  return { errors, calls };
}
const liveDb = (over = {}) => ({
  posts: [
    { id: 1, user_id: "A", scope: "apt", apt_name: APT, dong_name: "여의도동", cat: "veg", title: "이웃 글", method: "cash", price: 1000, slots: 3, created_at: new Date().toISOString() },
    { id: 2, user_id: ME, scope: "apt", apt_name: APT, dong_name: "여의도동", cat: "veg", title: "내 글", method: "cash", price: 1000, slots: 3, created_at: new Date().toISOString() },
  ],
  profiles: [{ user_id: "A", nickname: "에이" }, { user_id: ME, nickname: NICK, apt_name: APT, dong_name: "여의도동" }],
  proposals: [], counts: { A: { zoom: 12, noshow: 1, tags: { [T.kind]: 2 } }, [ME]: { zoom: 4 } },
  ...over,
});
const liveProposal = (over = {}) => ({ id: 7, post_id: 2, user_id: "A", method: "cash", amount: 1000, content: "주세요", status: "accepted", meet_date: "내일", meet_time: "저녁 7:00", meet_place: "105동 앞", created_at: new Date().toISOString(), ...over });

for (const [name, status] of [["SQL 실행 전이라 기록 함수가 없어도", 404], ["기록 함수가 오류를 내도", 500]]) {
  test(`AC27·AC5 ${name} 피드와 닉네임은 보이고 줌 기록 자리만 비어 있다`, async ({ page }) => {
    const { errors, calls } = await openLive(page, liveDb({ recordsFail: status }));
    await signIn(page);
    await goFeed(page);
    expect(calls).toContain("rpc/hanjum_record_counts");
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
    expect(errors).toEqual([]);
  });
}

test("실제 DB에서 기록을 불러오면 이웃과 나의 줌 기록이 보이고 잠깐 실패해도 내 기록은 사라지지 않는다", async ({ page }) => {
  const db = liveDb();
  await openLive(page, db);
  await signIn(page);
  await goFeed(page);
  await expect(card(page, "1").locator(".rec")).toHaveText("12줌 · 약속 92%");
  await expectAcct(page, "4줌", "4줌 · 약속 100%");
  db.recordsFail = 500;
  await settle(page);
  await expectAcct(page, "4줌", "4줌 · 약속 100%");
  await expect(card(page, "1").locator(".rec")).toHaveCount(0);
});

test("실제 DB에서 만났어요를 누르면 상대와 내 계정 버튼의 줌이 바로 늘어난다", async ({ page }) => {
  const db = liveDb({ proposals: [liveProposal()] });
  db.onRpc = () => { db.proposals[0].status = "completed"; db.counts.A.zoom++; db.counts[ME].zoom++; };
  const { errors } = await openLive(page, db);
  await signIn(page);
  await goFeed(page);
  await openMine(page);
  await page.locator("#mineBody [data-appt]").click();
  await expect(apptWith(page)).toHaveText("에이 · 12줌 · 약속 92%");
  await page.locator("#apptComplete").click();
  await expect(appt(page).locator(".sheet-sub")).toHaveText("에이님과 나에게 1줌씩 쌓였어요.");
  await expect(apptWith(page)).toHaveText("에이 · 13줌 · 약속 92%");
  await expectAcct(page, "5줌", "5줌 · 약속 100%");
  expect(errors).toEqual([]);
});

for (const [side, name, ledger] of [
  ["me", "장부에 내가 안 나온 것으로 적힌", [{ proposal_id: 7, user_id: ME }]],
  ["other", "장부에 상대가 안 나온 것으로 적힌", [{ proposal_id: 7, user_id: "A" }]],
  ["", "장부에 줄이 없는", []],
]) {
  test(`AC20 실제 DB에서 ${name} 노쇼 약속은 그에 맞는 문구로 보인다`, async ({ page }) => {
    await openLive(page, liveDb({ proposals: [liveProposal({ status: "noshow" })], ledger }));
    await signIn(page);
    await goFeed(page);
    await openDetail(page, "2");
    await page.locator("#propsBtn").click();
    await propCard(page, "7").locator("[data-appt]").click();
    await expectNoshowSide(page, side);
  });
}
