/* 双语阅读助手 —— 弹窗逻辑 */

const DEFAULTS = {
  apiKey: "",
  baseURL: "https://api.deepseek.com",
  model: "deepseek-flash",
  targetLang: "简体中文",
  autoSelect: false,
  enabled: true,
  concurrency: 4
};

const $ = (id) => document.getElementById(id);

let saveTimer = 0;

/* ---------- 读取 ---------- */

async function readSettings() {
  const { dsbSettings } = await chrome.storage.local.get("dsbSettings");
  return { ...DEFAULTS, ...(dsbSettings || {}) };
}

function fill(s) {
  $("enabled").checked = s.enabled !== false;
  $("apiKey").value = s.apiKey || "";
  $("model").value = s.model || DEFAULTS.model;
  $("lang").value = s.targetLang || DEFAULTS.targetLang;
  $("autoSelect").checked = !!s.autoSelect;
  document.body.classList.toggle("disabled", s.enabled === false);
}

/* ---------- 写入 ---------- */

async function persist(patch) {
  const cur = await readSettings();
  await chrome.storage.local.set({ dsbSettings: { ...cur, ...patch } });
}

function flash(msg, kind) {
  const txt = $("status-text");
  const dot = $("status-dot");
  txt.textContent = msg;
  dot.className = "dot " + (kind || "ok");
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 420);
}

async function save() {
  const s = {
    enabled: $("enabled").checked,
    apiKey: $("apiKey").value.trim(),
    model: $("model").value,
    targetLang: $("lang").value,
    autoSelect: $("autoSelect").checked
  };
  await persist(s);
  document.body.classList.toggle("disabled", !s.enabled);
  refreshStatus(s);
  const btn = $("btn-save");
  btn.textContent = "已保存";
  btn.classList.add("saved");
  setTimeout(() => {
    btn.textContent = "保存设置";
    btn.classList.remove("saved");
  }, 1400);
}

function refreshStatus(s) {
  if (!s.enabled) {
    flash("已停用，划词与对照都不会触发", "warn");
    return;
  }
  if (!s.apiKey) {
    flash("请填入 DeepSeek API Key", "warn");
    return;
  }
  flash("就绪 · 选中文字就会弹出「译」", "ok");
}

/* ---------- 生词本 ---------- */

function updateWordCount() {
  chrome.runtime.sendMessage({ type: "dsb:stats" }, (res) => {
    void chrome.runtime.lastError;
    const n = res && res.ok ? res.count || 0 : 0;
    $("wb-num").textContent = n;
  });
}

function openWordbook(hash) {
  const url = chrome.runtime.getURL("src/wordbook.html") + (hash || "");
  chrome.tabs.create({ url });
  window.close();
}

/* ---------- 页面命令 ---------- */

async function activeTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs && tabs[0];
}

async function cmdToPage(type, okMsg) {
  const tab = await activeTab();
  if (!tab || !tab.id) return flash("找不到当前标签页", "err");
  if (/^(edge|chrome|about|devtools|view-source):/i.test(tab.url || "")) {
    return flash("此页面无法注入脚本，换普通网页试试", "err");
  }
  chrome.tabs.sendMessage(tab.id, { type }, () => {
    if (chrome.runtime.lastError) {
      flash("页面还没加载脚本，刷新一下再试", "err");
      return;
    }
    window.close();
  });
}

/* ---------- 事件 ---------- */

$("enabled").addEventListener("change", () => {
  document.body.classList.toggle("disabled", !$("enabled").checked);
  scheduleSave();
});

$("apiKey").addEventListener("input", scheduleSave);

$("btn-eye").addEventListener("click", () => {
  const inp = $("apiKey");
  inp.type = inp.type === "password" ? "text" : "password";
});

["model", "lang", "autoSelect"].forEach((id) => {
  $(id).addEventListener("change", scheduleSave);
});

$("btn-save").addEventListener("click", save);

$("btn-page").addEventListener("click", () => cmdToPage("dsb:cmd-toggle"));
$("btn-select").addEventListener("click", () => cmdToPage("dsb:cmd-select"));

$("btn-wordbook").addEventListener("click", () => openWordbook(""));
$("btn-review").addEventListener("click", () => openWordbook("#review"));

/* ---------- 启动 ---------- */

(async () => {
  const s = await readSettings();
  fill(s);
  refreshStatus(s);
  updateWordCount();
})();
