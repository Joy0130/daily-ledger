"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const appJs = fs.readFileSync(path.join(root, "app.js"), "utf8");

function panelHtml(name) {
  const start = html.indexOf(`id="panel-${name}"`);
  assert.ok(start >= 0, `找不到 panel-${name}`);
  const next = html.indexOf('role="tabpanel"', html.indexOf('role="tabpanel"', start) + 1);
  return html.slice(start, next < 0 ? html.indexOf("</main>") : next);
}

/* 只模擬 app.js 會用到的 DOM 功能；元素來自真正的 index.html。 */
function openApp(transactions = [], { storage = {}, alerts = [] } = {}) {
  const byId = {};
  const makeElement = (id = "", attrs = {}) => ({
    id, attrs, value: "", textContent: "", innerHTML: "", dataset: {}, listeners: {},
    hidden: "hidden" in attrs, checked: false,
    classList: { add() { }, remove() { }, toggle() { } },
    getAttribute(n) { return this.attrs[n] ?? null; },
    setAttribute(n, v) { this.attrs[n] = v; },
    removeAttribute(n) { delete this.attrs[n]; },
    addEventListener(type, fn) { this.listeners[type] = fn; },
    fire(type, event = {}) { this.listeners[type]({ preventDefault() { }, target: this, ...event }); },
    focus() { }, scrollIntoView() { }, reset() { },
  });
  for (const [tag] of html.matchAll(/<[a-z][^>]*\sid="[^"]*"[^>]*>/g)) {
    const attrs = Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    byId[attrs.id] = makeElement(attrs.id, attrs);
  }
  const withRole = (role) => Object.values(byId).filter((el) => el.attrs.role === role);
  const expense = makeElement();
  expense.value = "expense";
  const card = makeElement();
  storage["daily-ledger-v1"] = JSON.stringify({
    transactions, categories: { expense: ["餐飲", "交通"], income: ["薪資"] },
  });
  vm.runInNewContext(appJs, {
    document: {
      getElementById: (id) => byId[id],
      querySelector: (s) => (s === ".card.balance" ? card : expense),
      querySelectorAll: (s) => s.includes('role="tabpanel"') ? withRole("tabpanel")
        : s.includes('role="tab"') ? withRole("tab") : [expense],
      addEventListener() { },
    },
    window: { addEventListener() { } },
    navigator: { onLine: true },
    localStorage: {
      getItem: (k) => storage[k] ?? null,
      setItem: (k, v) => { storage[k] = v; },
    },
    confirm: () => true, alert: (msg) => alerts.push(msg),
    structuredClone, setTimeout: () => 0, clearTimeout() { },
  });
  return byId;
}
const setMonth = (el, month) => el.monthInput.fire("change", { target: { value: month } });
const visiblePanels = (el) => ["ledger", "dashboard", "settings"]
  .filter((n) => !("hidden" in el[`panel-${n}`].attrs));
const tx = (id, date, amount, category = "餐飲") =>
  ({ id, type: "expense", amount, category, date, note: "" });

test("頁籤順序是記帳、儀表板、設定，預設停在記帳", () => {
  const tabs = [...html.matchAll(/role="tab"[^>]*>([^<]+)</g)].map((m) => m[1]);
  assert.deepEqual(tabs, ["記帳", "儀表板", "設定"]);
  assert.deepEqual(visiblePanels(openApp()), ["ledger"]);
});

test("兩張圖只在儀表板，記帳頁保留總覽、表單與明細", () => {
  for (const id of ["categoryStats", "trend"]) {
    assert.equal(html.split(`id="${id}"`).length - 1, 1);
    assert.ok(panelHtml("dashboard").includes(`id="${id}"`));
  }
  for (const id of ["sumBalance", "sumIncome", "sumExpense", "txForm", "txList"]) {
    assert.ok(panelHtml("ledger").includes(`id="${id}"`));
  }
});

test("點擊、鍵盤與同步狀態標籤都能切換頁籤", () => {
  const el = openApp();
  el["tab-dashboard"].fire("click");
  assert.deepEqual(visiblePanels(el), ["dashboard"]);
  assert.equal(el["tab-dashboard"].attrs["aria-selected"], "true");
  for (const [from, key, to] of [
    ["dashboard", "ArrowRight", "settings"], ["settings", "ArrowRight", "ledger"],
    ["ledger", "ArrowLeft", "settings"], ["settings", "ArrowLeft", "dashboard"],
    ["dashboard", "Home", "ledger"], ["ledger", "End", "settings"],
  ]) {
    el[`tab-${from}`].fire("keydown", { key });
    assert.deepEqual(visiblePanels(el), [to]);
  }
  el["tab-dashboard"].fire("click");
  el.syncBadge.fire("click");
  assert.deepEqual(visiblePanels(el), ["settings"]);
});

test("新增與刪除後，兩張圖立即更新", () => {
  const el = openApp([tx("a", "2026-05-01", 100)]);
  setMonth(el, "2026-05");
  el.amount.value = "250";
  el.date.value = "2026-05-02";
  el.category.value = "交通";
  el.txForm.fire("submit");
  assert.match(el.categoryStats.innerHTML, /交通[\s\S]*\$250/);
  assert.match(el.trend.innerHTML, /2026-05 支出 \$350/);

  const del = { dataset: { del: "a" } };
  el.txList.fire("click", { target: { closest: () => del } });
  assert.doesNotMatch(el.categoryStats.innerHTML, /餐飲/);
  assert.match(el.trend.innerHTML, /2026-05 支出 \$250/);
});

test("切換月份會更新圖表，空月份顯示提示", () => {
  const el = openApp([tx("a", "2026-05-01", 100), tx("b", "2026-04-01", 70, "交通")]);
  setMonth(el, "2026-04");
  assert.match(el.categoryStats.innerHTML, /交通/);
  assert.doesNotMatch(el.categoryStats.innerHTML, /餐飲/);
  const labels = [...el.trend.innerHTML.matchAll(/class="lab">([^<]+)/g)].map((m) => m[1]);
  assert.deepEqual(labels, ["25-11", "25-12", "26-01", "26-02", "26-03", "26-04"]);
  setMonth(el, "2020-01");
  assert.match(el.categoryStats.innerHTML, /本月尚無資料。/);
});

const importFile = (el, data) => el.importJson.listeners.change({
  target: { files: [{ text: async () => JSON.stringify(data) }] },
});
const categories = { expense: ["餐飲"], income: ["薪資"] };

test("匯入壞檔案會失敗，原本的帳本完全不變", async () => {
  const good = tx("b", "2026-05-02", 80);
  const { date, ...noDate } = good;
  const badFiles = {
    "缺少日期": { transactions: [good, noDate], categories },
    "日期不存在": { transactions: [{ ...good, date: "2026-13-01" }], categories },
    "金額是文字": { transactions: [{ ...good, amount: "80" }], categories },
    "類型不明": { transactions: [{ ...good, type: "other" }], categories },
    "缺少備註": { transactions: [{ ...good, note: undefined }], categories },
    "明細是 null": { transactions: [null], categories },
    "分類不完整": { transactions: [good], categories: {} },
    "日期是陣列": { transactions: [{ ...good, date: ["2026-05-02"] }], categories },
    "2 月 30 日": { transactions: [{ ...good, date: "2026-02-30" }], categories },
    "分類是空白": { transactions: [{ ...good, category: " " }], categories },
    "分類清單有非文字": { transactions: [good], categories: { ...categories, expense: [123, null, {}] } },
    "分類清單有空白": { transactions: [good], categories: { ...categories, expense: [" "] } },
    "編號重複": { transactions: [good, { ...good, amount: 5 }], categories },
    "編號是空的": { transactions: [{ ...good, id: "" }], categories },
    "編號含引號": { transactions: [{ ...good, id: 'a"b' }], categories },
    "整份是 null": null,
  };
  for (const [name, data] of Object.entries(badFiles)) {
    const storage = {}, alerts = [];
    const el = openApp([tx("a", "2026-05-01", 100)], { storage, alerts });
    setMonth(el, "2026-05");
    const before = storage["daily-ledger-v1"];
    await importFile(el, data);
    assert.match(alerts.join(), /匯入失敗/, name);
    assert.equal(storage["daily-ledger-v1"], before, name);
    assert.match(el.categoryStats.innerHTML, /\$100/, name);
  }
});

test("匯入正確的備份會成功並更新圖表", async () => {
  const storage = {}, alerts = [];
  const el = openApp([], { storage, alerts });
  await importFile(el, { transactions: [tx("帳-1", "2026-05-02", 80.5)], categories });
  setMonth(el, "2026-05");
  assert.deepEqual(alerts, ["匯入完成。"]);
  assert.match(storage["daily-ledger-v1"], /80\.5/);
  assert.match(el.categoryStats.innerHTML, /\$80\.5/);
});

test("沒有設定同步時，標籤顯示本機模式", () => {
  assert.match(html, /id="syncBadgeText">本機模式</);
});
