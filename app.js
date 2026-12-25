"use strict";
/* 日常收支記帳 — GitHub Pages 靜態前端 + GitHub Gist 同步。
   資料主存於使用者自己的 secret Gist（ledger.json），localStorage 為本機快取/離線備援。
   Token 只由使用者在設定介面輸入並存於 localStorage，切勿寫死在程式碼。 */
const STORAGE_KEY = "daily-ledger-v1";
const DEFAULT_CATEGORIES = {
  expense: ["餐飲", "交通", "購物", "娛樂", "居住", "醫療", "教育", "其他支出"],
  income: ["薪資", "獎金", "投資", "其他收入"],
};
const $ = (id) => document.getElementById(id);
const money = (n) => (n < 0 ? "-$" : "$") +
  Math.abs(n).toLocaleString("zh-TW", { maximumFractionDigits: 2 });
const pad = (n) => String(n).padStart(2, "0");
const dateWithOffset = (days = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const todayStr = () => dateWithOffset(0);
const monthOf = (dateStr) => dateStr.slice(0, 7);

let state = load();
let currentMonth = todayStr().slice(0, 7);
let editingId = null;
let managingCategories = false;
let editBaseline = "";

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (Array.isArray(data.transactions) && data.categories) return data;
    }
  } catch (e) { /* 資料損壞時以空白帳本開始 */ }
  return { transactions: [], categories: structuredClone(DEFAULT_CATEGORIES) };
}
function saveLocal() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
function save() { saveLocal(); markPendingAndSchedulePush(); }
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function esc(s) {
  return String(s).replace(/[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function formType() {
  return document.querySelector('input[name="type"]:checked').value;
}
/* 編輯中的紀錄若用了已刪除的分類，仍要列出來，否則無法儲存。 */
function categoryChoices(type) {
  const cats = state.categories[type];
  const t = editingId && state.transactions.find((x) => x.id === editingId);
  return t && t.type === type && !cats.includes(t.category) ? [...cats, t.category] : cats;
}
function formValues() {
  return JSON.stringify([formType(), $("amount").value, $("date").value, $("category").value,
    $("customCategory").value.trim(), $("note").value.trim()]);
}
function hasUnsavedInput() {
  if (editingId) return formValues() !== editBaseline;
  return Boolean($("amount").value || $("note").value.trim() || $("customCategory").value.trim());
}
function fillCategoryOptions() {
  const type = formType();
  const cats = categoryChoices(type);
  const prevCat = $("category").value;
  $("category").innerHTML = cats
    .map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  if (cats.includes(prevCat)) $("category").value = prevCat;
  renderCategoryChips();

  const all = [...new Set([...state.categories.expense, ...state.categories.income,
  ...state.transactions.map((t) => t.category)])];
  const prev = $("filterCategory").value;
  $("filterCategory").innerHTML = '<option value="">全部分類</option>' +
    all.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  $("filterCategory").value = prev;
}
function renderCategoryChips() {
  const type = formType();
  const selected = $("category").value;
  const isCustom = !$("customCategory").hidden;
  const canDel = state.categories[type].length > 1;
  if (!canDel) managingCategories = false;
  $("categoryChips").innerHTML = categoryChoices(type).map((c) => {
    const chip = `<button type="button" class="chip" data-cat="${esc(c)}" aria-pressed="${!isCustom && selected === c}">${esc(c)}</button>`;
    return canDel && managingCategories && state.categories[type].includes(c)
      ? `<span class="chip-wrap">${chip}<button type="button" class="chip-del" data-del-cat="${esc(c)}" aria-label="刪除分類 ${esc(c)}" title="刪除分類">×</button></span>`
      : chip;
  }).join("") +
    `<button type="button" class="chip custom-toggle" data-custom="1" aria-pressed="${isCustom}">+ 自訂</button>` +
    (canDel ? `<button type="button" class="chip manage-toggle" data-manage-cat="1" aria-pressed="${managingCategories}">${managingCategories ? "完成" : "管理"}</button>` : "");
}

function updateDateQuickButtons() {
  const val = $("date").value;
  $("dateToday").setAttribute("aria-pressed", String(val === dateWithOffset(0)));
  $("dateYesterday").setAttribute("aria-pressed", String(val === dateWithOffset(-1)));
}

function monthTxs() {
  return state.transactions.filter((t) => monthOf(t.date) === currentMonth);
}
function render() {
  $("monthInput").value = currentMonth;
  $("thisMonth").hidden = currentMonth === todayStr().slice(0, 7);
  fillCategoryOptions();
  const txs = monthTxs();
  const income = txs.filter((t) => t.type === "income")
    .reduce((s, t) => s + t.amount, 0);
  const expense = txs.filter((t) => t.type === "expense")
    .reduce((s, t) => s + t.amount, 0);
  const balance = income - expense;
  $("sumIncome").textContent = money(income);
  $("sumExpense").textContent = money(expense);
  $("sumBalance").textContent = money(balance);
  const balCard = document.querySelector(".card.balance");
  balCard.classList.toggle("positive", balance > 0);
  balCard.classList.toggle("negative", balance < 0);
  renderList(txs);
  renderStats(txs);
  renderTrend();
}
function formatDateHeading(dateStr) {
  const today = todayStr();
  const d = new Date(dateStr + "T00:00:00");
  const yest = new Date(today + "T00:00:00");
  yest.setDate(yest.getDate() - 1);
  const yestStr = `${yest.getFullYear()}-${pad(yest.getMonth() + 1)}-${pad(yest.getDate())}`;
  const weekday = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
  const tag = dateStr === today ? " · 今天" : dateStr === yestStr ? " · 昨天" : "";
  return `${dateStr}（${weekday}）${tag}`;
}
function renderList(txs) {
  const q = $("search").value.trim().toLowerCase();
  const ft = $("filterType").value, fc = $("filterCategory").value;
  const rows = txs.filter((t) =>
    (!ft || t.type === ft) && (!fc || t.category === fc) &&
    (!q || t.note.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  $("emptyState").hidden = txs.length > 0;
  $("filterEmptyState").hidden = !(txs.length > 0 && rows.length === 0);
  const net = rows.reduce((s, t) => s + (t.type === "income" ? t.amount : -t.amount), 0);
  $("listSummary").textContent = rows.length
    ? `${rows.length} 筆 · 淨額 ${net >= 0 ? "+" : ""}${money(net)}` : "";
  if (!rows.length) { $("txList").innerHTML = ""; return; }

  const groups = new Map();
  for (const t of rows) {
    if (!groups.has(t.date)) groups.set(t.date, []);
    groups.get(t.date).push(t);
  }
  $("txList").innerHTML = [...groups.entries()].map(([date, items]) => {
    const dayNet = items.reduce((s, t) => s + (t.type === "income" ? t.amount : -t.amount), 0);
    return `
      <section class="tx-group">
        <div class="tx-group-header">
          <span>${formatDateHeading(date)}</span>
          <span class="tx-group-sum">${dayNet >= 0 ? "+" : ""}${money(dayNet)}</span>
        </div>
        <ul class="tx-list">
          ${items.map((t) => `
            <li class="tx" data-row-edit="${t.id}" title="點擊編輯">
              <div class="main">
                <div class="cat">${esc(t.category)}</div>
                ${t.note ? `<div class="meta">${esc(t.note)}</div>` : ""}
              </div>
              <div class="amt ${t.type}">${t.type === "income" ? "+" : "-"}${money(t.amount)}</div>
              <div class="ops">
                <button type="button" data-edit="${t.id}" aria-label="編輯 ${esc(t.category)}">編輯</button>
                <button type="button" data-del="${t.id}" aria-label="刪除 ${esc(t.category)}">刪除</button>
              </div>
            </li>`).join("")}
        </ul>
      </section>`;
  }).join("");
}
function renderStats(txs) {
  const groups = {};
  const typeTotals = { income: 0, expense: 0 };
  for (const t of txs) {
    typeTotals[t.type] += t.amount;
    const k = t.type + "|" + t.category;
    groups[k] = groups[k] || { type: t.type, category: t.category, total: 0 };
    groups[k].total += t.amount;
  }
  const rows = Object.values(groups).sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...rows.map((r) => r.total));
  $("categoryStats").innerHTML = rows.length ? rows.map((r) => {
    const base = typeTotals[r.type] || 1;
    const pct = Math.round((r.total / base) * 100);
    return `
    <div class="stat-row" data-stat-type="${r.type}" data-stat-cat="${esc(r.category)}" role="button" tabindex="0" title="點擊查看「${esc(r.category)}」明細">
      <span class="stat-cat" title="${esc(r.category)}">${esc(r.category)}</span>
      <div class="bar ${r.type}"><i style="width:${(r.total / max) * 100}%"></i></div>
      <span class="val"><span class="pct">${pct}%</span>${r.type === "income" ? "+" : "-"}${money(r.total)}</span>
    </div>`;
  }).join("") : '<p class="empty">本月尚無資料。</p>';
}
function renderTrend() {
  const [y, m] = currentMonth.split("-").map(Number);
  const cols = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1);
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    const txs = state.transactions.filter((t) => monthOf(t.date) === key);
    cols.push({
      key,
      income: txs.filter((t) => t.type === "income").reduce((s, t) => s + t.amount, 0),
      expense: txs.filter((t) => t.type === "expense").reduce((s, t) => s + t.amount, 0)
    });
  }
  const max = Math.max(1, ...cols.flatMap((c) => [c.income, c.expense]));
  $("trend").innerHTML = cols.map((c) => `
    <div class="col${c.key === currentMonth ? " active" : ""}" data-month="${c.key}" role="button" tabindex="0"
      aria-label="切換到 ${c.key}，收入 ${money(c.income)}，支出 ${money(c.expense)}" title="點擊切換到 ${c.key}"><div class="bars">
      <div class="b inc" title="${c.key} 收入 ${money(c.income)}" style="height:${(c.income / max) * 100}%"></div>
      <div class="b exp" title="${c.key} 支出 ${money(c.expense)}" style="height:${(c.expense / max) * 100}%"></div>
    </div><span class="lab">${c.key.slice(2)}</span></div>`).join("");
}

let toastTimer = null;
function showToast(msg, onUndo) {
  $("toastMsg").textContent = msg;
  const undoBtn = $("toastUndo");
  undoBtn.hidden = !onUndo;
  undoBtn.onclick = onUndo ? () => { clearTimeout(toastTimer); $("toast").hidden = true; onUndo(); } : null;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $("toast").hidden = true; }, onUndo ? 5000 : 2800);
}

function resetForm() {
  editingId = null;
  managingCategories = false;
  $("txForm").reset();
  document.querySelector('input[name="type"][value="expense"]').checked = true;
  $("date").value = todayStr();
  updateDateQuickButtons();
  $("customCategory").hidden = true;
  $("formTitle").textContent = "記一筆";
  $("submitBtn").textContent = "新增";
  $("cancelEdit").hidden = true;
  $("editHint").hidden = true;
  $("formPanel").classList.remove("editing");
  fillCategoryOptions();
}
$("categoryChips").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn) return;
  if (btn.dataset.manageCat) {
    managingCategories = !managingCategories;
    renderCategoryChips();
    return;
  }
  if (btn.dataset.delCat) {
    const type = formType();
    const cat = btn.dataset.delCat;
    const idx = state.categories[type].indexOf(cat);
    if (idx < 0) return;
    state.categories[type].splice(idx, 1);
    save();
    fillCategoryOptions();
    showToast(`已刪除分類：${cat}`, () => {
      if (!state.categories[type].includes(cat)) {
        state.categories[type].splice(Math.min(idx, state.categories[type].length), 0, cat);
        save();
        fillCategoryOptions();
      }
    });
    return;
  }
  if (btn.dataset.custom) {
    $("customCategory").hidden = false;
    $("customCategory").focus();
  } else if (btn.dataset.cat) {
    $("category").value = btn.dataset.cat;
    $("customCategory").hidden = true;
    $("customCategory").value = "";
    if (!$("amount").value) $("amount").focus();
  }
  renderCategoryChips();
});
$("txForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const type = formType();
  const amount = Number($("amount").value);
  const custom = $("customCategory").hidden ? "" : $("customCategory").value.trim();
  const category = custom || $("category").value;
  if (!category) { showToast("請先選擇或輸入分類。"); return; }
  if (!(amount > 0) || !$("date").value) { showToast("請填寫正確的金額與日期。"); return; }
  if (custom && !state.categories[type].includes(custom)) state.categories[type].push(custom);
  const data = {
    type, amount, category, date: $("date").value,
    note: $("note").value.trim()
  };
  const wasEditing = Boolean(editingId);
  if (editingId) {
    const t = state.transactions.find((x) => x.id === editingId);
    if (t) Object.assign(t, data);
  } else {
    state.transactions.push({ id: uid(), ...data });
  }
  save();
  currentMonth = monthOf(data.date);
  resetForm();
  render();
  showToast(wasEditing ? `已更新：${category} ${money(amount)}` : `已新增：${category} ${money(amount)}`);
  if (!wasEditing) $("amount").focus();
});
$("txList").addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  const row = e.target.closest("[data-row-edit]");
  const editId = btn ? btn.dataset.edit : row && row.dataset.rowEdit;
  const delId = btn && btn.dataset.del;
  if (!btn && row) {
    const sel = window.getSelection();
    if (!sel.isCollapsed && row.contains(sel.anchorNode)) return;
  }
  if (editId) {
    if (editId === editingId) { $("amount").focus(); return; }
    if (hasUnsavedInput() && !confirm("表單裡有還沒儲存的內容，要放棄嗎？")) return;
    const t = state.transactions.find((x) => x.id === editId);
    if (!t) return;
    editingId = t.id;
    document.querySelector(`input[name="type"][value="${t.type}"]`).checked = true;
    $("customCategory").hidden = true;
    fillCategoryOptions();
    $("amount").value = t.amount; $("date").value = t.date;
    updateDateQuickButtons();
    $("category").value = t.category; $("customCategory").value = "";
    renderCategoryChips();
    $("note").value = t.note;
    editBaseline = formValues();
    $("formTitle").textContent = "編輯紀錄";
    $("submitBtn").textContent = "儲存";
    $("cancelEdit").hidden = false;
    $("editHint").hidden = false;
    $("formPanel").classList.add("editing");
    $("formPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
    $("amount").focus();
  }
  if (delId) {
    const idx = state.transactions.findIndex((x) => x.id === delId);
    if (idx < 0) return;
    const removed = state.transactions[idx];
    state.transactions.splice(idx, 1);
    if (editingId === delId) resetForm();
    save(); render();
    showToast(`已刪除：${removed.category} ${money(removed.amount)}`, () => {
      state.transactions.splice(Math.min(idx, state.transactions.length), 0, removed);
      save(); render();
    });
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && editingId) resetForm();
});
$("cancelEdit").addEventListener("click", resetForm);
document.querySelectorAll('input[name="type"]').forEach((r) =>
  r.addEventListener("change", () => {
    managingCategories = false;
    $("customCategory").hidden = true;
    $("customCategory").value = "";
    fillCategoryOptions();
  }));
document.querySelectorAll("[data-date-offset]").forEach((btn) =>
  btn.addEventListener("click", () => {
    $("date").value = dateWithOffset(Number(btn.dataset.dateOffset));
    updateDateQuickButtons();
  }));
$("date").addEventListener("input", updateDateQuickButtons);
$("clearFilters").addEventListener("click", () => {
  $("search").value = "";
  $("filterType").value = "";
  $("filterCategory").value = "";
  render();
});
["search", "filterType", "filterCategory"].forEach((id) =>
  $(id).addEventListener("input", render));
function shiftMonth(delta) {
  const [y, m] = currentMonth.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  currentMonth = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  render();
}
$("prevMonth").addEventListener("click", () => shiftMonth(-1));
$("nextMonth").addEventListener("click", () => shiftMonth(1));
$("thisMonth").addEventListener("click", () => {
  currentMonth = todayStr().slice(0, 7); render();
});
$("monthInput").addEventListener("change", (e) => {
  if (e.target.value) { currentMonth = e.target.value; render(); }
});

function download(name, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
/* 匯出選單：選了格式、點選單外或按 Esc 就收起 */
const exportMenu = $("exportMenu");
exportMenu.addEventListener("click", (e) => { if (e.target.closest(".menu-list button")) exportMenu.open = false; });
document.addEventListener("click", (e) => { if (!exportMenu.contains(e.target)) exportMenu.open = false; });
exportMenu.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && exportMenu.open) { exportMenu.open = false; exportMenu.querySelector("summary").focus(); }
});
$("exportJson").addEventListener("click", () =>
  download("ledger-backup.json", JSON.stringify(state, null, 2), "application/json"));
$("exportCsv").addEventListener("click", () => {
  const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = ["id,type,amount,category,date,note", ...state.transactions
    .slice().sort((a, b) => a.date.localeCompare(b.date))
    .map((t) => [t.id, t.type, t.amount, t.category, t.date, t.note].map(cell).join(","))];
  download("transactions.csv", "\ufeff" + lines.join("\n"), "text/csv;charset=utf-8");
});
const isName = (v) => typeof v === "string" && v.trim() !== "";
function isDate(v) {
  const d = new Date(v);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}
function validTx(t) {
  return Boolean(t) && typeof t.id === "string" && /^[^"&<>]+$/.test(t.id) &&
    (t.type === "income" || t.type === "expense") &&
    Number.isFinite(t.amount) && t.amount > 0 &&
    isName(t.category) && typeof t.note === "string" && isDate(t.date);
}
function validBackup(d) {
  return validEnvelope(d) && d.transactions.every(validTx) &&
    [...d.categories.expense, ...d.categories.income].every(isName) &&
    new Set(d.transactions.map((t) => t.id)).size === d.transactions.length;
}
$("importJson").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!validBackup(data)) throw new Error("格式不符");
    if (!confirm("匯入將覆蓋目前全部資料，確定嗎？")) return;
    state = data; save(); resetForm(); render();
    showToast("匯入完成。");
  } catch (err) { showToast("匯入失敗：檔案格式不正確。"); }
  e.target.value = "";
});
$("clearAll").addEventListener("click", () => {
  if (!confirm("確定清除全部記帳資料？此動作無法復原。")) return;
  state = { transactions: [], categories: structuredClone(DEFAULT_CATEGORIES) };
  save(); resetForm(); render();
});

resetForm();
render();

/* ---------- 頁籤切換 ---------- */
(function initTabs() {
  const tabs = [...document.querySelectorAll('.tablist [role="tab"]')];
  const panels = [...document.querySelectorAll('.tabpanels > [role="tabpanel"]')];
  function selectTab(target, moveFocus) {
    for (const tab of tabs) {
      const selected = tab === target;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    for (const panel of panels) {
      const active = panel.getAttribute("aria-labelledby") === target.id;
      if (active) panel.removeAttribute("hidden");
      else panel.setAttribute("hidden", "until-found");
    }
    if (moveFocus) {
      target.focus();
      target.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => selectTab(tab, false));
    tab.addEventListener("keydown", (e) => {
      const next = e.key === "ArrowRight" ? (i + 1) % tabs.length :
        e.key === "ArrowLeft" ? (i - 1 + tabs.length) % tabs.length :
          e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
      if (next < 0) return;
      e.preventDefault();
      selectTab(tabs[next], true);
    });
  });
  panels.forEach((panel) => {
    panel.addEventListener("beforematch", () => {
      const tab = $(panel.getAttribute("aria-labelledby"));
      if (tab) selectTab(tab, false);
    });
  });
  $("syncBadge").addEventListener("click", () => selectTab($("tab-settings"), true));
  $("categoryStats").addEventListener("click", (e) => {
    const row = e.target.closest("[data-stat-cat]");
    if (!row) return;
    $("search").value = "";
    $("filterType").value = row.dataset.statType || "";
    $("filterCategory").value = row.dataset.statCat || "";
    selectTab($("tab-ledger"), false);
    render();
    $("listPanel").focus({ preventScroll: true });
    $("listPanel").scrollIntoView({ block: "start" });
    showToast(`已篩選分類：${row.dataset.statCat}`);
  });
  $("trend").addEventListener("click", (e) => {
    const col = e.target.closest("[data-month]");
    if (!col) return;
    currentMonth = col.dataset.month;
    render();
    $("trend").querySelector(`[data-month="${currentMonth}"]`).focus();
    showToast(`已切換到 ${currentMonth}`);
  });
  ["categoryStats", "trend"].forEach((id) =>
    $(id).addEventListener("keydown", (e) => {
      const target = e.target.closest('[role="button"]');
      if (!target || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault();
      target.click();
    }));
})();

/* ---------- GitHub Gist 同步 ----------
   API 依 GitHub 官方文件：POST /gists 建立（public:false = secret gist）、
   GET /gists/{id} 讀取、PATCH /gists/{id} 更新，Authorization: Bearer <token>。
   需要 fine-grained token 的 Gists (write) 帳戶權限，或 classic token 的 gist scope。 */
const SYNC_KEY = "daily-ledger-sync-v1";
const GIST_FILENAME = "ledger.json";
const GIST_DESCRIPTION = "日常收支記帳資料 (daily-ledger)";
const API = "https://api.github.com";
let syncCfg = loadSyncCfg();
let pushTimer = null, syncing = false;

function loadSyncCfg() {
  try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; }
  catch (e) { return {}; }
}
function saveSyncCfg() { localStorage.setItem(SYNC_KEY, JSON.stringify(syncCfg)); }
function gistConfigured() { return Boolean(syncCfg.token && syncCfg.gistId); }
function setSyncStatus(msg, kind) {
  const el = $("syncStatus");
  el.textContent = msg;
  el.className = "sync-status" + (kind ? " " + kind : "");
  const badge = $("syncBadge");
  badge.className = "sync-badge" + (kind ? " " + kind : "");
  $("syncBadgeText").textContent = !gistConfigured() ? "本機模式" :
    kind === "ok" ? "已同步" :
      kind === "err" ? "同步失敗" :
        kind === "warn" ? "待同步" : "同步中…";
}
function envelope() {
  return {
    app: "daily-ledger", version: 1,
    updatedAt: new Date().toISOString(),
    transactions: state.transactions, categories: state.categories
  };
}
function validEnvelope(d) {
  return d && Array.isArray(d.transactions) && d.categories &&
    Array.isArray(d.categories.expense) && Array.isArray(d.categories.income);
}
async function gh(path, options = {}) {
  const res = await fetch(API + path, {
    ...options, headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": "Bearer " + syncCfg.token,
      "X-GitHub-Api-Version": "2026-03-10",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {})
    }
  });
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json()).message || ""; } catch (e) { }
    const hint = res.status === 401 ? "token 無效或已過期" :
      res.status === 404 ? "找不到 Gist，或 token 沒有 Gists 權限" :
        res.status === 403 ? "權限不足或 API 速率限制" : detail;
    throw new Error(`GitHub API ${res.status}：${hint}`);
  }
  return res.status === 204 ? null : res.json();
}
async function readRemote() {
  const gist = await gh(`/gists/${encodeURIComponent(syncCfg.gistId)}`);
  const file = gist.files && gist.files[GIST_FILENAME];
  if (!file) throw new Error(`Gist 裡找不到 ${GIST_FILENAME}`);
  let content = file.content;
  if (file.truncated || content == null) {
    const res = await fetch(file.raw_url, {
      headers: {
        "Authorization": "Bearer " + syncCfg.token
      }
    });
    if (!res.ok) throw new Error("讀取 Gist 原始檔案失敗");
    content = await res.text();
  }
  const data = JSON.parse(content);
  if (!validEnvelope(data)) throw new Error("Gist 裡的記帳資料格式不正確");
  return data;
}
function adoptRemote(data) {
  state = { transactions: data.transactions, categories: data.categories };
  saveLocal();
  syncCfg.remoteUpdatedAt = data.updatedAt || null;
  syncCfg.pending = false;
  saveSyncCfg();
  resetForm(); render();
}

function markPendingAndSchedulePush() {
  if (!gistConfigured()) return;
  syncCfg.pending = true;
  saveSyncCfg();
  setSyncStatus("本機已儲存，準備同步到 Gist…", "warn");
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => pushToGist(false), 800);
}
async function pushToGist(manual) {
  if (!gistConfigured() || syncing) return;
  if (!navigator.onLine) {
    setSyncStatus("目前離線，資料已存在本機，恢復連線後會自動同步。", "warn");
    return;
  }
  syncing = true;
  setSyncStatus("同步中：檢查 Gist 最新版本…");
  try {
    /* 寫入前先抓最新版，避免覆蓋另一台裝置的修改 */
    const remote = await readRemote();
    if (remote.updatedAt && syncCfg.remoteUpdatedAt &&
      remote.updatedAt !== syncCfg.remoteUpdatedAt) {
      const overwrite = confirm(
        "偵測到 Gist 上有其他裝置更新的版本。\n" +
        "按「確定」用這台裝置的資料覆蓋 Gist；按「取消」改用 Gist 的版本（本機未同步修改會被取代）。");
      if (!overwrite) {
        adoptRemote(remote);
        setSyncStatus("已改用 Gist 上的最新版本。", "ok");
        return;
      }
    }
    const env = envelope();
    await gh(`/gists/${encodeURIComponent(syncCfg.gistId)}`, {
      method: "PATCH",
      body: JSON.stringify({
        description: GIST_DESCRIPTION,
        files: { [GIST_FILENAME]: { content: JSON.stringify(env, null, 2) } }
      })
    });
    syncCfg.remoteUpdatedAt = env.updatedAt;
    syncCfg.pending = false;
    syncCfg.lastSyncedAt = new Date().toLocaleString("zh-TW");
    saveSyncCfg();
    setSyncStatus(`已同步到 Gist（${syncCfg.lastSyncedAt}）。`, "ok");
  } catch (err) {
    syncCfg.pending = true; saveSyncCfg();
    setSyncStatus(`同步失敗，資料已保留在本機，稍後會再試：${err.message}`, "err");
    if (manual) showToast("同步失敗：" + err.message);
  } finally { syncing = false; }
}
async function pullFromGist(manual) {
  if (!gistConfigured() || syncing) return;
  syncing = true;
  setSyncStatus("同步中：從 Gist 載入…");
  try {
    const remote = await readRemote();
    if (syncCfg.pending && remote.updatedAt !== syncCfg.remoteUpdatedAt) {
      const useRemote = confirm(
        "本機有未同步的修改，Gist 上也有較新的版本。\n" +
        "按「確定」用 Gist 版本取代本機；按「取消」保留本機並推送覆蓋 Gist。");
      syncing = false;
      if (useRemote) {
        adoptRemote(remote);
        setSyncStatus("已載入 Gist 上的最新版本。", "ok");
      }
      else await pushToGist(manual);
      return;
    }
    adoptRemote(remote);
    syncCfg.lastSyncedAt = new Date().toLocaleString("zh-TW");
    saveSyncCfg();
    setSyncStatus(`已從 Gist 載入最新資料（${syncCfg.lastSyncedAt}）。`, "ok");
  } catch (err) {
    setSyncStatus(`從 Gist 載入失敗，先使用本機快取：${err.message}`, "err");
    if (manual) showToast("載入失敗：" + err.message);
  } finally { syncing = false; }
}

async function findExistingGist() {
  const gists = await gh("/gists?per_page=100");
  const found = gists.find((g) => g.description === GIST_DESCRIPTION &&
    g.files && g.files[GIST_FILENAME]);
  return found ? found.id : null;
}
async function connectGist() {
  const token = $("gistToken").value.trim();
  const gistId = $("gistId").value.trim();
  if (!token) { showToast("請先貼上 GitHub token，或匯入 .env 檔。"); return; }
  syncCfg = { ...syncCfg, token, gistId: gistId || syncCfg.gistId || "" };
  saveSyncCfg();
  setSyncStatus("連線中…");
  try {
    if (!syncCfg.gistId) {
      const existing = await findExistingGist();
      if (existing) {
        syncCfg.gistId = existing; saveSyncCfg();
        $("gistId").value = existing;
        setSyncStatus("找到既有的記帳 Gist，載入中…");
      } else {
        const env = envelope();
        const created = await gh("/gists", {
          method: "POST",
          body: JSON.stringify({
            description: GIST_DESCRIPTION, public: false,
            files: { [GIST_FILENAME]: { content: JSON.stringify(env, null, 2) } }
          })
        });
        syncCfg.gistId = created.id;
        syncCfg.remoteUpdatedAt = env.updatedAt;
        syncCfg.pending = false;
        saveSyncCfg();
        $("gistId").value = created.id;
        setSyncStatus("已建立 secret Gist 並上傳目前帳本。其他裝置填同一組 token 即可同步。", "ok");
        return;
      }
    }
    /* 已有 Gist：本機有資料且與遠端不同時，讓使用者決定以哪邊為準 */
    const remote = await readRemote();
    const localDiffers = state.transactions.length > 0 &&
      JSON.stringify(state.transactions) !== JSON.stringify(remote.transactions);
    if (localDiffers && !confirm(
      "Gist 上已有記帳資料，本機也有不同的資料。\n" +
      "按「確定」用 Gist 資料取代本機；按「取消」用本機資料覆蓋 Gist。")) {
      syncCfg.remoteUpdatedAt = remote.updatedAt; saveSyncCfg();
      await pushToGist(true);
      return;
    }
    adoptRemote(remote);
    setSyncStatus("連線成功，已載入 Gist 上的帳本。", "ok");
  } catch (err) {
    setSyncStatus(`連線失敗：${err.message}`, "err");
    showToast("連線失敗：" + err.message);
  }
}
function disconnectGist() {
  if (!confirm("解除連線將清除這台裝置儲存的 token 與 Gist 設定（Gist 上的資料不受影響）。確定嗎？")) return;
  syncCfg = {};
  localStorage.removeItem(SYNC_KEY);
  $("gistToken").value = ""; $("gistId").value = "";
  updateSyncButtons();
  setSyncStatus("已解除連線，資料只存在這台裝置。", "warn");
}

/* 解析使用者本機選取的 .env（KEY=value，一行一組，# 為註解）。
   檔案只在瀏覽器前端解析，不上傳、不部署；設定存入 localStorage。 */
function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.trim().match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) ||
      (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}
$("importEnv").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const env = parseEnv(await file.text());
    const token = env.GITHUB_TOKEN || "";
    if (!token) { showToast(".env 裡找不到 GITHUB_TOKEN，請確認已填寫。"); return; }
    $("gistToken").value = token;
    if (env.GIST_ID) $("gistId").value = env.GIST_ID;
    updateSyncButtons();
    setSyncStatus("已匯入 .env 設定，連線中…");
    await connectGist();
  } catch (err) { showToast("匯入 .env 失敗：" + err.message); }
  e.target.value = "";
});
/* token 與 Gist ID 都空白時，藏起「立即同步」「解除連線」，避免誤按 */
function updateSyncButtons() {
  const empty = !$("gistToken").value.trim() && !$("gistId").value.trim();
  $("syncNow").hidden = empty;
  $("disconnectGist").hidden = empty;
}
$("gistToken").addEventListener("input", updateSyncButtons);
$("gistId").addEventListener("input", updateSyncButtons);
$("connectGist").addEventListener("click", connectGist);
$("syncNow").addEventListener("click", () =>
  syncCfg.pending ? pushToGist(true) : pullFromGist(true));
$("disconnectGist").addEventListener("click", disconnectGist);
window.addEventListener("online", () => { if (syncCfg.pending) pushToGist(false); });

(function initSync() {
  if (syncCfg.token) $("gistToken").value = syncCfg.token;
  if (syncCfg.gistId) $("gistId").value = syncCfg.gistId;
  updateSyncButtons();
  if (gistConfigured()) {
    setSyncStatus(syncCfg.pending
      ? "有未同步的本機修改，正在同步…" : "已設定 Gist 同步，載入最新資料中…");
    if (syncCfg.pending) pushToGist(false); else pullFromGist(false);
  }
})();
