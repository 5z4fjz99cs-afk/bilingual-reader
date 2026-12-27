/* 双语阅读助手 —— 生词本逻辑 */

const $ = (id) => document.getElementById(id);

let ALL = [];
let VIEW = [];
let sortKey = "new";
let query = "";

/* ---------------- 基础 ---------------- */

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    t.hidden = true;
  }, 1900);
}

function msg(payload) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(payload, (res) => {
      const err = chrome.runtime.lastError;
      if (err) return resolve({ ok: false, error: err.message });
      resolve(res || { ok: false, error: "无响应" });
    });
  });
}

function fmtDate(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}

/* ---------------- 加载 ---------------- */

async function load() {
  const res = await msg({ type: "dsb:word-list" });
  if (!res.ok) {
    toast("读取生词本失败：" + (res.error || ""));
    return;
  }
  ALL = Array.isArray(res.items) ? res.items : [];
  apply();
}

function apply() {
  const q = query.trim().toLowerCase();
  let list = ALL;

  if (q) {
    list = list.filter((it) => {
      const hay = [
        it.word,
        it.pos,
        (it.meanings || []).join(" "),
        (it.synonyms || []).join(" "),
        it.sentence
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }

  const isKnown = (it) => !!(it.review && it.review.known);

  const sorted = list.slice();
  if (sortKey === "new") sorted.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  else if (sortKey === "old") sorted.sort((a, b) => (a.addedAt || 0) - (b.addedAt || 0));
  else if (sortKey === "az") sorted.sort((a, b) => String(a.word).localeCompare(String(b.word)));
  else if (sortKey === "review")
    sorted.sort((a, b) => {
      const ka = isKnown(a) ? 1 : 0;
      const kb = isKnown(b) ? 1 : 0;
      if (ka !== kb) return ka - kb;
      return (a.review && a.review.lastAt ? a.review.lastAt : 0) -
        (b.review && b.review.lastAt ? b.review.lastAt : 0);
    });

  VIEW = sorted;
  render();
}

/* ---------------- 渲染 ---------------- */

function render() {
  const listEl = $("list");
  const emptyEl = $("empty");

  $("count").textContent = ALL.length;

  const known = ALL.filter((i) => i.review && i.review.known).length;
  const todo = ALL.length - known;
  const reviewed = ALL.filter((i) => i.review && i.review.times > 0).length;

  $("stats").innerHTML = ALL.length
    ? `<span>共 <b>${ALL.length}</b> 个生词</span>
       <span>待复习 <b>${todo}</b></span>
       <span>已掌握 <b>${known}</b></span>
       <span>复习过 <b>${reviewed}</b></span>`
    : "";

  if (!VIEW.length) {
    listEl.innerHTML = "";
    emptyEl.hidden = false;
    if (ALL.length && query) {
      emptyEl.querySelector("p").textContent = "没有匹配的生词";
      emptyEl.querySelector(".hint").textContent = "换个关键词试试";
    } else {
      emptyEl.querySelector("p").textContent = "还没有收藏的生词";
      emptyEl.querySelector(".hint").textContent =
        "在网页上划选英文单词，点卡片里的 ☆ 就能存进来";
    }
    return;
  }

  emptyEl.hidden = true;

  listEl.innerHTML = VIEW.map((it) => {
    const meanings = (it.meanings || []).map((m) => `<li>${esc(m)}</li>`).join("");
    const syn = (it.synonyms || []).length
      ? `<div class="item-syn">同义 <i>${esc(it.synonyms.join(" · "))}</i></div>`
      : "";
    const ex = it.example
      ? `<div class="item-ex">${esc(it.example)}${
          it.exampleZh ? "<br />" + esc(it.exampleZh) : ""
        }</div>`
      : "";
    const ctx = it.sentence ? `<div class="item-ctx">${esc(it.sentence)}</div>` : "";
    const knownTag = it.review && it.review.known ? `<span class="tag-known">已掌握</span>` : "";
    const src = it.url
      ? `<a href="${esc(it.url)}" target="_blank" rel="noreferrer" title="${esc(
          it.title || it.url
        )}">${esc(it.title || it.url)}</a>`
      : "";
    const sep = src ? `<span class="dot-sep">·</span>` : "";

    return `<article class="item" data-word="${esc(it.word)}">
      <button class="del" title="删除" data-del="${esc(it.word)}">✕</button>
      <div class="item-head">
        <span class="item-word">${esc(it.word)}</span>
        ${it.phonetic ? `<span class="item-phon">${esc(it.phonetic)}</span>` : ""}
        ${it.pos ? `<span class="item-pos">${esc(it.pos)}</span>` : ""}
      </div>
      <ul class="item-meanings">${meanings}</ul>
      ${syn}
      ${ex}
      ${ctx}
      <div class="item-foot">
        <div class="item-meta">
          ${knownTag}
          ${src}${sep}
          <span>${fmtDate(it.addedAt)}</span>
        </div>
      </div>
    </article>`;
  }).join("");
}

/* ---------------- 删除 / 清空 ---------------- */

$("list").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-del]");
  if (!btn) return;
  const word = btn.getAttribute("data-del");
  if (!confirm(`删除「${word}」？`)) return;
  const res = await msg({ type: "dsb:word-remove", word });
  if (res.ok) {
    ALL = ALL.filter((x) => String(x.word).toLowerCase() !== word.toLowerCase());
    apply();
    toast("已删除");
  } else {
    toast("删除失败");
  }
});

$("btn-clear").addEventListener("click", async () => {
  if (!ALL.length) return toast("生词本是空的");
  if (!confirm(`确定清空全部 ${ALL.length} 个生词？此操作不可撤销。`)) return;
  for (const it of ALL.slice()) {
    await msg({ type: "dsb:word-remove", word: it.word });
  }
  ALL = [];
  apply();
  toast("已清空");
});

/* ---------------- 搜索 / 排序 ---------------- */

$("search").addEventListener("input", (e) => {
  query = e.target.value;
  apply();
});

$("sort").addEventListener("change", (e) => {
  sortKey = e.target.value;
  apply();
});

/* ---------------- 导出 ---------------- */

function csvCell(v) {
  return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
}

$("btn-export").addEventListener("click", () => {
  if (!ALL.length) return toast("没有可导出的生词");
  const head = [
    "单词",
    "音标",
    "词性",
    "中文释义",
    "同义词",
    "例句",
    "例句翻译",
    "原文上下文",
    "来源标题",
    "来源链接",
    "添加时间"
  ];
  const rows = ALL.map((it) =>
    [
      it.word,
      it.phonetic,
      it.pos,
      (it.meanings || []).join("；"),
      (it.synonyms || []).join("；"),
      it.example,
      it.exampleZh,
      it.sentence,
      it.title,
      it.url,
      it.addedAt ? new Date(it.addedAt).toLocaleString("zh-CN") : ""
    ]
      .map(csvCell)
      .join(",")
  );
  const csv = "\ufeff" + [head.map(csvCell).join(","), ...rows].join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(
    d.getDate()
  ).padStart(2, "0")}`;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `生词本-${stamp}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`已导出 ${ALL.length} 个生词`);
});

/* ---------------- 复习闪卡 ---------------- */

const rv = {
  queue: [],
  i: 0,
  shown: false,
  awaiting: false
};

function rvCurrent() {
  return rv.queue[rv.i];
}

function rvRender() {
  const item = rvCurrent();
  if (!item) return rvEnd();

  $("rv-progress").textContent = `${rv.i + 1} / ${rv.queue.length}`;
  $("rv-word").textContent = item.word;
  $("rv-phon").textContent = rv.shown ? item.phonetic || "" : "";
  $("rv-pos").textContent = item.pos || "";
  $("rv-pos").hidden = !item.pos;

  $("rv-meanings").innerHTML = (item.meanings || []).map((m) => `<li>${esc(m)}</li>`).join("");
  $("rv-syn").innerHTML = (item.synonyms || []).length
    ? `同义 <i>${esc(item.synonyms.join(" · "))}</i>`
    : "";
  $("rv-syn").hidden = !(item.synonyms || []).length;
  $("rv-ex").textContent = item.example || "";
  $("rv-ex").hidden = !item.example;
  $("rv-exzh").textContent = item.exampleZh || "";
  $("rv-exzh").hidden = !item.exampleZh;
  $("rv-ctx").textContent = item.sentence || "";
  $("rv-ctx").hidden = !item.sentence;

  $("rv-answer").hidden = !rv.shown;
  $("rv-show").hidden = rv.shown;
  $("rv-know").hidden = !rv.shown;
  $("rv-unknown").hidden = !rv.shown;
  $("flash").querySelector(".flash-hint").hidden = rv.shown;
}

function rvStart() {
  const todo = ALL.filter((it) => !(it.review && it.review.known));
  const pool = todo.length ? todo : ALL;
  if (!pool.length) return toast("生词本是空的");

  rv.queue = pool.slice().sort((a, b) => {
    const ta = a.review && a.review.lastAt ? a.review.lastAt : 0;
    const tb = b.review && b.review.lastAt ? b.review.lastAt : 0;
    return ta - tb;
  });
  rv.i = 0;
  rv.shown = false;
  rv.awaiting = false;
  $("review-view").hidden = false;
  document.body.style.overflow = "hidden";
  rvRender();
  toast(todo.length ? "复习待掌握的生词" : "全部已掌握，再刷一遍");
}

function rvEnd() {
  $("review-view").hidden = true;
  document.body.style.overflow = "";
  toast("这轮复习完成 🎉");
  load();
}

function rvNext() {
  rv.shown = false;
  rv.awaiting = false;
  rv.i += 1;
  if (rv.i >= rv.queue.length) return rvEnd();
  rvRender();
}

async function rvMark(known) {
  const item = rvCurrent();
  if (!item || rv.awaiting) return;
  rv.awaiting = true;
  $("rv-know").disabled = true;
  $("rv-unknown").disabled = true;

  const res = await msg({ type: "dsb:word-review", word: item.word, known });
  if (res.ok) {
    const local = ALL.find((x) => x.word === item.word);
    if (local) {
      const r = local.review || { times: 0, lastAt: 0, known: 0 };
      r.times = (r.times || 0) + 1;
      r.lastAt = Date.now();
      r.known = known ? 1 : 0;
      local.review = r;
    }
  }

  $("rv-know").disabled = false;
  $("rv-unknown").disabled = false;

  if (known) {
    rvNext();
  } else {
    // 不熟的移到队尾，本轮稍后再刷一次
    const cur = rv.queue.splice(rv.i, 1)[0];
    rv.shown = false;
    rv.awaiting = false;
    if (rv.queue.length === 0) {
      // 只剩这一个词，留在原地免得空转
      rv.queue.push(cur);
      rvRender();
      toast("这个词还不太熟，先记一下再来");
      return;
    }
    rv.queue.push(cur);
    if (rv.i >= rv.queue.length) rv.i = 0;
    rvRender();
  }
}

$("rv-show").addEventListener("click", () => {
  rv.shown = true;
  rvRender();
});

$("rv-know").addEventListener("click", () => rvMark(true));
$("rv-unknown").addEventListener("click", () => rvMark(false));

$("rv-close").addEventListener("click", () => {
  $("review-view").hidden = true;
  document.body.style.overflow = "";
  load();
});

$("btn-review").addEventListener("click", rvStart);

document.addEventListener("keydown", (e) => {
  if ($("review-view").hidden) return;
  if (e.key === "Escape") {
    $("review-view").hidden = true;
    document.body.style.overflow = "";
    load();
  } else if (e.key === " " || e.key === "Enter") {
    e.preventDefault();
    if (!rv.shown) {
      rv.shown = true;
      rvRender();
    }
  } else if (e.key === "1" && rv.shown) {
    rvMark(false);
  } else if (e.key === "2" && rv.shown) {
    rvMark(true);
  }
});

/* ---------------- 启动 ---------------- */

(async () => {
  if (location.hash === "#review") {
    await load();
    rvStart();
  } else {
    await load();
  }
})();
