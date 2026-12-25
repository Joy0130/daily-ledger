"use strict";
/* 用真的瀏覽器操作網頁，只用假資料，並擋掉所有對外連線。 */
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

const pageUrl = pathToFileURL(path.join(__dirname, "..", "index.html")).href;
const now = new Date();
const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const tx = (id, category, amount, note, type = "expense") =>
  ({ id, type, amount, category, date: `${month}-01`, note });
const sample = [tx("a", "餐飲", 120, "午餐便當"), tx("b", "交通", 60, "捷運")];
const categories = { expense: ["餐飲", "交通", "購物"], income: ["薪資"] };

let browser;
/* 用電腦上已裝的 Google Chrome，不另外下載 playwright 的瀏覽器 */
before(async () => { browser = await chromium.launch({ channel: "chrome" }); });
after(async () => { await browser?.close(); });

async function openPage(t, { transactions = sample, cats = categories, width = 1200, height = 800, touch = false, acceptDialogs = true } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  t.after(() => context.close());
  await context.route(/^https?:/, (route) => route.abort());
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  page.dialogs = [];
  page.on("dialog", (d) => {
    page.dialogs.push(d.message());
    return acceptDialogs ? d.accept() : d.dismiss();
  });
  await page.addInitScript((data) => localStorage.setItem("daily-ledger-v1", JSON.stringify(data)),
    { transactions, categories: cats });
  await page.goto(pageUrl);
  return page;
}
const row = (page, id) => page.locator(`[data-row-edit="${id}"]`);
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("daily-ledger-v1")));

test("點儀表板分類時，會清掉舊搜尋字並顯示那個分類的明細", async (t) => {
  const page = await openPage(t);
  await page.fill("#search", "捷運");
  await page.click("#tab-dashboard");
  await page.click('[data-stat-cat="餐飲"]');
  assert.equal(await page.inputValue("#search"), "");
  assert.deepEqual(await page.locator(".tx .cat").allInnerTexts(), ["餐飲"]);
});

test("手機上點儀表板分類後，畫面會捲到明細", async (t) => {
  const page = await openPage(t, { width: 375 });
  await page.click("#tab-dashboard");
  await page.click('[data-stat-cat="餐飲"]');
  await page.waitForFunction(() => {
    const r = document.querySelector(".tx").getBoundingClientRect();
    return r.top >= 0 && r.bottom <= innerHeight;
  });
});

for (const width of [320, 375, 390, 430, 660, 1200]) {
  test(`寬度 ${width} 時，大金額不會擠壞總覽卡片`, async (t) => {
    for (const amount of [500, 120000, 1234567.89, 123456789.99]) {
      const page = await openPage(t, {
        width, transactions: [tx("a", "餐飲", amount, ""), tx("b", "薪資", amount, "", "income")],
      });
      const bad = await page.locator(".card").evaluateAll((cards) => cards.filter((card) => {
        const box = card.getBoundingClientRect();
        const label = card.querySelector("span").getClientRects().length;
        const value = card.querySelector("strong").getBoundingClientRect();
        const text = document.createRange();
        text.selectNodeContents(card.querySelector("strong"));
        const right = Math.max(value.right, text.getBoundingClientRect().right);
        return right > box.right || box.right > innerWidth || label > 1 ||
          card.querySelector("span").offsetHeight > 30;
      }).map((card) => card.innerText));
      assert.deepEqual(bad, [], `金額 ${amount}`);
    }
  });
}

test("有還沒存的新帳時，點別筆會先問；選不要就保留草稿", async (t) => {
  const page = await openPage(t, { acceptDialogs: false });
  await page.fill("#amount", "777");
  await page.fill("#note", "草稿");
  await row(page, "a").click();
  assert.equal(page.dialogs.length, 1);
  assert.equal(await page.innerText("#formTitle"), "記一筆");
  assert.equal(await page.inputValue("#amount"), "777");
  assert.equal(await page.inputValue("#note"), "草稿");
});

test("編輯到一半點別筆會先問；選好就換過去", async (t) => {
  const page = await openPage(t);
  await row(page, "a").click();
  await page.fill("#amount", "999");
  await row(page, "b").click();
  assert.equal(page.dialogs.length, 1);
  assert.equal(await page.inputValue("#amount"), "60");
});

test("編輯到一半再點同一筆，不會洗掉修改", async (t) => {
  const page = await openPage(t);
  await row(page, "a").click();
  await page.fill("#amount", "999");
  await row(page, "a").click();
  assert.equal(await page.inputValue("#amount"), "999");
});

test("沒有未存內容時，點別筆不會多問", async (t) => {
  const page = await openPage(t);
  await row(page, "a").click();
  await row(page, "b").click();
  assert.deepEqual(page.dialogs, []);
  assert.equal(await page.inputValue("#amount"), "60");
});

test("拖曳選取備註文字，不會跳進編輯", async (t) => {
  const page = await openPage(t);
  const note = row(page, "a").locator(".meta");
  await note.scrollIntoViewIfNeeded();
  const box = await note.boundingBox();
  await page.mouse.move(box.x + 1, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 40, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  assert.equal(await page.innerText("#formTitle"), "記一筆");
  assert.notEqual(await page.evaluate(() => getSelection().toString()), "");
});

for (const key of ["Enter", "Space"]) {
  test(`鍵盤 ${key} 可以操作分類列與趨勢圖`, async (t) => {
    const page = await openPage(t);
    await page.click("#tab-dashboard");
    const col = page.locator("#trend .col").first();
    const target = await col.getAttribute("data-month");
    await page.locator(".stat-row").last().focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.month), target);
    await page.keyboard.press(key);
    assert.equal(await page.inputValue("#monthInput"), target);
    assert.equal(await page.evaluate(() => document.activeElement.dataset.month), target, "重畫後焦點要留著");

    await page.click("#thisMonth");
    await page.locator('[data-stat-cat="餐飲"]').focus();
    await page.keyboard.press(key);
    assert.deepEqual(await page.locator(".tx .cat").allInnerTexts(), ["餐飲"]);
  });
}

test("分類被刪掉後，舊帳仍可修改，而且分類不會偷偷跑回清單", async (t) => {
  const page = await openPage(t, { cats: { expense: ["餐飲", "購物"], income: ["薪資"] } });
  await row(page, "b").click();
  assert.equal(await page.locator('#categoryChips [aria-pressed="true"]').innerText(), "交通");
  await page.fill("#amount", "70");
  await page.click("#submitBtn");
  const data = await stored(page);
  assert.deepEqual(data.transactions.find((x) => x.id === "b"), tx("b", "交通", 70, "捷運"));
  assert.deepEqual(data.categories.expense, ["餐飲", "購物"]);
});

test("沒有分類可選時，按新增會說明原因", async (t) => {
  const page = await openPage(t, { transactions: [], cats: { expense: [], income: ["薪資"] } });
  await page.fill("#amount", "10");
  await page.click("#submitBtn");
  assert.match(await page.innerText("#toastMsg"), /分類/);
});

/* ---------- 儀表板排版 ---------- */
const longName = "超級長的自訂分類名稱測試";
const screens = [
  { name: "小手機", width: 320, height: 568, touch: true, sideBySide: false },
  { name: "手機", width: 390, height: 844, touch: true, sideBySide: false },
  { name: "手機橫拿", width: 844, height: 390, touch: true, sideBySide: true },
  { name: "平板直拿", width: 768, height: 1024, touch: true, sideBySide: false },
  { name: "平板橫拿", width: 1024, height: 768, touch: true, sideBySide: true },
  { name: "筆電", width: 1366, height: 768, touch: false, sideBySide: true },
  { name: "大電腦", width: 1920, height: 1080, touch: false, sideBySide: true },
];
async function openDashboard(t, screen, scale = 1) {
  const page = await openPage(t, {
    ...screen,
    transactions: [tx("a", "薪資", 48000 * scale, "", "income"), tx("b", "居住", 15000 * scale, ""),
      tx("c", "餐飲", 8200 * scale, ""), tx("d", longName, 600, "")],
  });
  await page.click("#tab-dashboard");
  return page;
}
const measure = (page) => page.evaluate(() => {
  const box = (el) => el.getBoundingClientRect();
  const all = (s) => [...document.querySelectorAll(`#panel-dashboard ${s}`)];
  const panels = all(".panel").map(box);
  return {
    pageWidth: document.documentElement.scrollWidth,
    tracks: all(".stat-row .bar").map((el) => Math.round(box(el).width)),
    fills: all(".stat-row .bar i").map((el) => box(el).width),
    rowHeights: all(".stat-row").map((el) => box(el).height),
    cutNames: all(".stat-cat").filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.innerText),
    labelLines: all(".trend .lab").map((el) => el.getClientRects().length > 1 || box(el).height > 24 ? 2 : 1),
    labelsOverflow: all(".trend .col").filter((el) => box(el.querySelector(".lab")).width > box(el).width + 0.5).length,
    sideBySide: Math.abs(panels[0].top - panels[1].top) < 2,
    totalWidth: Math.max(...panels.map((p) => p.right)) - Math.min(...panels.map((p) => p.left)),
    chartHeight: box(all(".trend .bars")[0]).height,
    tallestBar: Math.max(...all(".trend .b").map((el) => box(el).height)),
  };
});

for (const screen of screens) {
  for (const [label, scale] of [["一般金額", 1], ["超大金額", 300.001]]) {
    test(`儀表板在${screen.name}（${screen.width}）放${label}時排版正常`, async (t) => {
      const m = await measure(await openDashboard(t, screen, scale));
      assert.equal(m.pageWidth, screen.width, "畫面不能被撐寬");
      assert.equal(new Set(m.tracks).size, 1, `長條底框要一樣長：${m.tracks}`);
      assert.ok(m.tracks[0] >= 100, `長條底框太短：${m.tracks[0]}`);
      assert.ok(Math.abs(m.fills[1] / m.fills[0] - 15 / 48) < 0.02, "長條長度要照金額比例");
      assert.deepEqual(m.cutNames, [], "分類名稱要看得到全名");
      assert.ok(m.labelLines.every((n) => n === 1), "月份不能斷行");
      assert.equal(m.labelsOverflow, 0, "月份不能超出欄位");
      assert.equal(m.sideBySide, screen.sideBySide, "兩張圖的排列方式");
      assert.ok(Math.abs(m.tallestBar - m.chartHeight) < 1, "最高的柱子要用滿圖表高度");
      if (screen.touch) assert.ok(Math.min(...m.rowHeights) >= 44, `每列要好按：${m.rowHeights}`);
    });
  }
}

test("電腦上儀表板會加寬、趨勢圖會加高，頁籤位置不會跳動", async (t) => {
  const page = await openDashboard(t, screens.at(-1));
  const m = await measure(page);
  assert.ok(m.totalWidth >= 1200, `寬度 ${m.totalWidth}`);
  assert.ok(m.chartHeight >= 200, `高度 ${m.chartHeight}`);
  const before = await page.locator("#tab-ledger").boundingBox();
  await page.click("#tab-ledger");
  assert.equal((await page.locator("#tab-ledger").boundingBox()).x, before.x);
});

test("設定頁 token 與 Gist ID 都空白時，不顯示立即同步與解除連線", async (t) => {
  const page = await openPage(t);
  await page.click("#tab-settings");
  const buttons = ["#syncNow", "#disconnectGist"];
  for (const b of buttons) assert.equal(await page.isVisible(b), false);
  await page.fill("#gistId", "abc");
  for (const b of buttons) assert.equal(await page.isVisible(b), true);
  await page.fill("#gistId", "  ");
  for (const b of buttons) assert.equal(await page.isVisible(b), false);
  await page.fill("#gistToken", "ghp_fake");
  for (const b of buttons) assert.equal(await page.isVisible(b), true);
});

test("已連線時顯示同步按鈕，解除連線後隱藏", async (t) => {
  const context = await browser.newContext();
  t.after(() => context.close());
  await context.route(/^https?:/, (route) => route.abort());
  await context.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("daily-ledger-sync-v1", JSON.stringify({ token: "ghp_fake", gistId: "g1" }));
  });
  const page = await context.newPage();
  page.on("dialog", (d) => d.accept());
  await page.goto(pageUrl);
  await page.click("#tab-settings");
  assert.equal(await page.isVisible("#disconnectGist"), true);
  await page.click("#disconnectGist");
  assert.equal(await page.isVisible("#syncNow"), false);
  assert.equal(await page.isVisible("#disconnectGist"), false);
});

test("資料管理只顯示匯出與匯入，點匯出才選格式並下載", async (t) => {
  const page = await openPage(t);
  await page.click("#tab-settings");
  assert.equal(await page.isVisible("#exportJson"), false);
  assert.equal(await page.isVisible("#exportCsv"), false);
  await page.click("#exportMenu summary");
  assert.equal(await page.isVisible("#exportCsv"), true);
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#exportCsv")]);
  assert.equal(download.suggestedFilename(), "transactions.csv");
  assert.equal(await page.isVisible("#exportCsv"), false);
  await page.click("#exportMenu summary");
  await page.click("#panel-settings h2");
  assert.equal(await page.isVisible("#exportJson"), false);
  await page.click("#exportMenu summary");
  await page.keyboard.press("Escape");
  assert.equal(await page.isVisible("#exportJson"), false);
});
