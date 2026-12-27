/* ============================================================
 * 双语阅读助手 —— 内容脚本
 *   1) 划词：单词给音标/词性/释义/同义词/例句，句子给译文
 *   2) 一键收藏生词本（带上下文原句）
 *   3) 整页中英对照，原文永远保留
 * ============================================================ */
(() => {
  "use strict";
  if (window.__DSB_LOADED__) return;
  window.__DSB_LOADED__ = true;

  const DEF = { targetLang: "简体中文", autoSelect: false, concurrency: 4, enabled: true };
  let S = { ...DEF };

  chrome.storage.local
    .get("dsbSettings")
    .then(({ dsbSettings }) => {
      S = { ...DEF, ...(dsbSettings || {}) };
    })
    .catch(() => {});

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area === "local" && ch.dsbSettings) S = { ...DEF, ...(ch.dsbSettings.newValue || {}) };
  });

  /* ---------------- 通道 ---------------- */

  function send(msg) {
    return new Promise((resolve) => {
      let done = false;
      const timer = setTimeout(() => {
        if (!done) {
          done = true;
          resolve({ ok: false, error: "响应超时" });
        }
      }, 60000);
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          const err = chrome.runtime.lastError;
          if (err) return resolve({ ok: false, error: "扩展连接中断，请刷新页面" });
          resolve(res || { ok: false, error: "无响应" });
        });
      } catch (e) {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve({ ok: false, error: String(e) });
        }
      }
    });
  }

  /* ---------------- 样式 ---------------- */

  const CSS = `
:host{all:initial}
[hidden]{display:none !important}
*{box-sizing:border-box;margin:0;padding:0}
button{font:inherit;cursor:pointer;border:0;background:none;color:inherit}
.layer{position:fixed;inset:0;pointer-events:none;font:14px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#1f2430;-webkit-font-smoothing:antialiased;text-align:left}
.selbtn{position:fixed;width:32px;height:32px;border-radius:50%;background:#3b6cf6;color:#fff;font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;pointer-events:auto;box-shadow:0 6px 18px rgba(40,70,180,.38);transition:transform .12s ease;z-index:5}
.selbtn:hover{transform:scale(1.09)}
.card{position:fixed;pointer-events:auto;background:#fff;border-radius:14px;box-shadow:0 16px 48px rgba(10,20,50,.20),0 0 0 1px rgba(10,20,50,.06);max-height:min(72vh,560px);display:flex;flex-direction:column;overflow:hidden;z-index:6;animation:dsbIn .14s ease}
@keyframes dsbIn{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.card-hd{display:flex;align-items:center;gap:8px;padding:10px 12px 8px 16px;flex:none}
.word{font-size:19px;font-weight:700;letter-spacing:.01em;word-break:break-word}
.phon{font-size:13px;color:#8a93a6;font-family:"Cambria","Times New Roman",serif}
.tag{font-size:12px;color:#3b6cf6;background:#eef3ff;border-radius:6px;padding:2px 8px;font-weight:600}
.spacer{flex:1}
.mini{pointer-events:auto;font-size:12.5px;color:#6b7488;padding:4px 9px;border-radius:7px;line-height:1}
.mini:hover{background:#f1f4f9;color:#1f2430}
.mini.on{color:#e0a100}
.card-body{padding:2px 16px 14px;overflow:auto;display:flex;flex-direction:column;gap:9px}
.card-body .tr{font-size:15.5px;line-height:1.72;white-space:pre-wrap;word-break:break-word}
.card-body .src{font-size:12.5px;color:#8a93a6;line-height:1.6;white-space:pre-wrap;word-break:break-word;border-left:2px solid #e6eaf2;padding-left:9px;max-height:120px;overflow:auto}
.loading{color:#9aa3b5}
.row{display:flex;gap:8px;align-items:baseline}
.pos{font-size:12px;color:#3b6cf6;background:#f2f6ff;border-radius:5px;padding:1px 6px;flex:none;font-weight:600}
.meanings{list-style:none;display:flex;flex-direction:column;gap:2px}
.meanings li{font-size:14.5px;line-height:1.6}
.syn-line{font-size:13px;color:#6b7488;line-height:1.6}
.syn-line b{color:#8a93a6;font-weight:500;margin-right:6px}
.syn-line i{font-style:normal;color:#3b6cf6}
.divider{height:1px;background:#eef1f6;margin:2px 0}
.ex-en{font-size:13.5px;line-height:1.65;color:#2b3242}
.ex-zh{font-size:12.5px;line-height:1.6;color:#8a93a6;margin-top:2px}
.ctx{font-size:12px;color:#9aa3b5;line-height:1.55;max-height:60px;overflow:auto;border-left:2px solid #eef1f6;padding-left:8px}
.err{font-size:13px;color:#d64545;line-height:1.6;word-break:break-word}
.panel{position:fixed;top:14px;right:14px;pointer-events:auto;display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.96);backdrop-filter:blur(10px);border-radius:12px;padding:7px 8px 7px 13px;box-shadow:0 8px 26px rgba(10,20,50,.16),0 0 0 1px rgba(10,20,50,.06);font-size:12.5px;color:#4a5468;z-index:7}
.dot{width:7px;height:7px;border-radius:50%;background:#3b6cf6;flex:none;animation:dsbPulse 1.2s infinite}
@keyframes dsbPulse{0%,100%{opacity:1}50%{opacity:.35}}
.panel .pct{font-variant-numeric:tabular-nums;min-width:48px}
.panel .mini{font-size:12px;padding:4px 8px}
.toast{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);pointer-events:none;background:rgba(28,33,44,.94);color:#fff;font-size:13px;padding:9px 18px;border-radius:99px;z-index:8;animation:dsbToast .18s ease}
@keyframes dsbToast{from{opacity:0;transform:translate(-50%,6px)}to{opacity:1;transform:translate(-50%,0)}}
@media (prefers-color-scheme:dark){
.layer{color:#e6eaf2}
.card{background:#1e222c;box-shadow:0 16px 48px rgba(0,0,0,.55),0 0 0 1px rgba(255,255,255,.08)}
.card-hd{border-color:#2a3040}
.mini{color:#9aa3b5}
.mini:hover{background:#2a3040;color:#e6eaf2}
.card-body .tr{color:#e6eaf2}
.card-body .src{border-color:#2a3040;color:#8d97ab}
.pos{background:#24304d;color:#8fb0ff}
.syn-line{color:#9aa3b5}
.syn-line i{color:#8fb0ff}
.divider{background:#2a3040}
.ex-en{color:#d5dbe8}
.ex-zh{color:#8d97ab}
.ctx{border-color:#2a3040;color:#7c8699}
.panel{background:rgba(30,34,44,.96);color:#c9d1e0;box-shadow:0 8px 26px rgba(0,0,0,.5),0 0 0 1px rgba(255,255,255,.07)}
}
`;

  /* ---------------- UI ---------------- */

  const host = document.createElement("div");
  host.id = "dsb-host";
  host.setAttribute("data-dsb", "1");
  host.style.cssText =
    "all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
<style>${CSS}</style>
<div class="layer">
  <button class="selbtn" hidden>译</button>
  <div class="card" hidden>
    <div class="card-hd">
      <span class="word" hidden></span>
      <span class="tag" hidden>译文</span>
      <span class="phon" hidden></span>
      <span class="spacer"></span>
      <button class="mini star" hidden title="收藏到生词本">☆</button>
      <button class="mini copy" hidden title="复制译文">复制</button>
      <button class="mini close" title="关闭">✕</button>
    </div>
    <div class="card-body"></div>
  </div>
  <div class="panel" hidden>
    <span class="dot"></span>
    <span class="pct">0/0</span>
    <button class="mini ps">停止</button>
    <button class="mini pc">清除</button>
  </div>
  <div class="toast" hidden></div>
</div>`;

  const q = (sel) => shadow.querySelector(sel);
  const selBtn = q(".selbtn");
  const card = q(".card");
  const cardBody = q(".card-body");
  const wordEl = q(".word");
  const tagEl = q(".tag");
  const phonEl = q(".phon");
  const starBtn = q(".star");
  const copyBtn = q(".copy");
  const closeBtn = q(".close");
  const panel = q(".panel");
  const pctEl = q(".pct");
  const psBtn = q(".ps");
  const pcBtn = q(".pc");
  const toastEl = q(".toast");

  document.documentElement.appendChild(host);

  /* ---------------- 状态 ---------------- */

  const state = {
    open: false,
    text: "",
    rect: null,
    entry: null,
    sentence: "",
    saved: false,
    token: 0
  };

  let autoTimer = 0;
  let toastTimer = 0;

  /* ---------------- 小工具 ---------------- */

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
    }, 1900);
  }

  function isInUI(node) {
    if (!node) return false;
    return node === host || (node.getRootNode && node.getRootNode() === shadow);
  }

  function isOwnPath(e) {
    try {
      const path = e.composedPath ? e.composedPath() : [];
      return path.some((n) => n === host || (n && n.getRootNode && n.getRootNode() === shadow));
    } catch {
      return false;
    }
  }

  function looksLikeWord(t) {
    if (!t || t.length > 48) return false;
    const parts = t.trim().split(/\s+/);
    if (parts.length > 4) return false;
    return /^[A-Za-z][A-Za-z'’\-.\s]*$/.test(t) && /[A-Za-z]{2}/.test(t);
  }

  function contextSentence(node, word) {
    let el = node;
    if (el && el.nodeType === 3) el = el.parentElement;
    el = el && el.closest && el.closest("p,li,td,th,dd,dt,figcaption,blockquote,h1,h2,h3,h4,h5,h6,div");
    if (!el) return "";
    const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    if (!txt) return "";
    const sents = txt.split(/(?<=[.!?。！？;；])\s+/);
    const lower = String(word || "").toLowerCase();
    const hit = sents.find((s) => s.toLowerCase().includes(lower));
    return (hit || txt).slice(0, 320);
  }

  /* ---------------- 卡片定位 ---------------- */

  function positionCard(rect) {
    if (!rect) return;
    const w = Math.min(404, Math.max(260, Math.round(innerWidth * 0.34)));
    card.style.width = w + "px";
    card.style.maxWidth = "calc(100vw - 24px)";

    // 先摆放再测量，测完修正
    card.style.left = "12px";
    card.style.top = "12px";
    const h = Math.min(card.offsetHeight || 260, innerHeight - 24);

    let left = rect.left;
    if (left + w > innerWidth - 12) left = innerWidth - w - 12;
    if (left < 12) left = 12;

    let top = rect.bottom + 8;
    if (top + h > innerHeight - 12) top = rect.top - h - 8;
    if (top < 12) top = 12;

    card.style.left = Math.round(left) + "px";
    card.style.top = Math.round(top) + "px";
  }

  /* ---------------- 选中 ---------------- */

  function showSelBtn(rect) {
    const size = 32;
    let left = rect.right + 8;
    let top = rect.top - size - 4;
    if (left + size > innerWidth - 8) left = Math.max(8, rect.left - size - 8);
    if (top < 8) top = rect.bottom + 4;
    selBtn.style.left = Math.round(left) + "px";
    selBtn.style.top = Math.round(top) + "px";
    selBtn.hidden = false;
  }

  function checkSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (!text || text.length < 2 || text.length > 4000) return;
    if (isInUI(sel.anchorNode)) return;

    let rect;
    try {
      rect = sel.getRangeAt(0).getBoundingClientRect();
    } catch {
      return;
    }
    if (!rect || (!rect.width && !rect.height)) return;

    state.rect = rect;
    showSelBtn(rect);

    if (S.autoSelect) {
      clearTimeout(autoTimer);
      autoTimer = setTimeout(() => openCard(text, rect, false), 260);
    }
  }

  document.addEventListener(
    "mouseup",
    (e) => {
      if (isOwnPath(e)) return;
      setTimeout(checkSelection, 20);
    },
    true
  );

  document.addEventListener(
    "mousedown",
    (e) => {
      if (isOwnPath(e)) return;
      hideCard();
    },
    true
  );

  document.addEventListener(
    "keyup",
    (e) => {
      if (e.shiftKey || e.key === "Shift") setTimeout(checkSelection, 20);
    },
    true
  );

  document.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") hideCard();
    },
    true
  );

  window.addEventListener("scroll", hideCard, { capture: true, passive: true });
  window.addEventListener("resize", hideCard);

  selBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const sel = window.getSelection();
    const text = sel ? sel.toString().replace(/\s+/g, " ").trim() : state.text;
    if (text) openCard(text, state.rect, false);
  });

  closeBtn.addEventListener("click", hideCard);

  function hideCard() {
    card.hidden = true;
    cardBody.innerHTML = "";
    state.open = false;
    state.entry = null;
  }

  /* ---------------- 卡片内容 ---------------- */

  function renderSentence(text, trText) {
    state.entry = null;
    wordEl.hidden = true;
    phonEl.hidden = true;
    starBtn.hidden = true;
    copyBtn.hidden = false;
    tagEl.hidden = false;
    tagEl.textContent = "译文";
    cardBody.innerHTML = "";
    const tr = document.createElement("div");
    tr.className = "tr";
    tr.textContent = trText;
    const src = document.createElement("div");
    src.className = "src";
    src.textContent = text;
    cardBody.appendChild(tr);
    cardBody.appendChild(src);
  }

  function renderError(msg) {
    cardBody.innerHTML = "";
    const d = document.createElement("div");
    d.className = "err";
    d.textContent = msg;
    cardBody.appendChild(d);
  }

  function renderWord(entry, ctx) {
    state.entry = entry;
    state.saved = false;
    wordEl.hidden = false;
    tagEl.hidden = true;
    wordEl.textContent = entry.word;
    phonEl.hidden = !entry.phonetic;
    phonEl.textContent = entry.phonetic || "";
    starBtn.hidden = false;
    starBtn.textContent = "☆";
    starBtn.classList.remove("on");
    copyBtn.hidden = false;

    cardBody.innerHTML = "";

    if (entry.pos) {
      const row = document.createElement("div");
      row.className = "row";
      const pos = document.createElement("span");
      pos.className = "pos";
      pos.textContent = entry.pos;
      row.appendChild(pos);
      cardBody.appendChild(row);
    }

    const ul = document.createElement("ul");
    ul.className = "meanings";
    (entry.meanings || []).forEach((m) => {
      const li = document.createElement("li");
      li.textContent = m;
      ul.appendChild(li);
    });
    cardBody.appendChild(ul);

    if (entry.synonyms && entry.synonyms.length) {
      const syn = document.createElement("div");
      syn.className = "syn-line";
      const b = document.createElement("b");
      b.textContent = "同义词";
      syn.appendChild(b);
      syn.appendChild(document.createTextNode(entry.synonyms.join(" · ")));
      cardBody.appendChild(syn);
    }

    if (entry.example) {
      cardBody.appendChild(divider());
      const ex = document.createElement("div");
      ex.className = "ex-en";
      ex.textContent = entry.example;
      cardBody.appendChild(ex);
      if (entry.exampleZh) {
        const zh = document.createElement("div");
        zh.className = "ex-zh";
        zh.textContent = entry.exampleZh;
        cardBody.appendChild(zh);
      }
    }

    if (ctx && ctx.toLowerCase().indexOf(entry.word.toLowerCase()) >= 0) {
      cardBody.appendChild(divider());
      const c = document.createElement("div");
      c.className = "ctx";
      c.textContent = ctx;
      cardBody.appendChild(c);
    }
  }

  function divider() {
    const d = document.createElement("div");
    d.className = "divider";
    return d;
  }

  /* ---------------- 打开卡片 ---------------- */

  async function openCard(text, rect, auto) {
    state.text = text;
    state.rect = rect;
    state.entry = null;
    state.saved = false;
    state.open = true;
    state.token += 1;
    const token = state.token;

    selBtn.hidden = true;
    card.hidden = false;
    cardBody.innerHTML = "";
    const loading = document.createElement("div");
    loading.className = "tr loading";
    loading.textContent = "查询中…";
    cardBody.appendChild(loading);

    if (looksLikeWord(text)) {
      wordEl.hidden = false;
      wordEl.textContent = text;
      tagEl.hidden = true;
      phonEl.hidden = true;
    } else {
      wordEl.hidden = true;
      tagEl.hidden = false;
      tagEl.textContent = "译文";
      phonEl.hidden = true;
    }
    positionCard(rect);

    const isWord = looksLikeWord(text);
    const res = isWord
      ? await send({ type: "dsb:lookup", word: text })
      : await send({ type: "dsb:translate", text, lang: S.targetLang });

    if (token !== state.token) return; // 已经切换了别的选区

    if (!res || !res.ok) {
      renderError((res && res.error) || "翻译失败");
      return;
    }

    if (isWord) {
      const ctx = contextSentence(window.getSelection() && window.getSelection().anchorNode, text);
      state.sentence = ctx;
      renderWord(res.entry, ctx);
    } else {
      renderSentence(text, res.text);
    }
    positionCard(rect);
  }

  /* ---------------- 收藏 ---------------- */

  starBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    if (!state.entry) return;
    if (state.saved) {
      toast("已在生词本里");
      return;
    }
    starBtn.textContent = "…";
    const res = await send({
      type: "dsb:word-add",
      entry: {
        ...state.entry,
        word: state.entry.word || state.text,
        sentence: state.sentence || "",
        url: location.href,
        title: document.title
      }
    });
    if (res && res.ok) {
      state.saved = true;
      starBtn.textContent = "★";
      starBtn.classList.add("on");
      toast(res.existed ? "已更新生词本" : "已加入生词本 · 共 " + res.total + " 个");
    } else {
      starBtn.textContent = "☆";
      toast("收藏失败：" + ((res && res.error) || "未知错误"));
    }
  });

  copyBtn.addEventListener("click", async () => {
    const tr = cardBody.querySelector(".tr");
    const txt = tr ? tr.textContent : "";
    if (!txt) return;
    try {
      await navigator.clipboard.writeText(txt);
      toast("已复制");
    } catch {
      toast("复制失败");
    }
  });

  /* ---------------- 整页翻译 ---------------- */

  const BLOCK_SEL =
    "p,li,dd,dt,blockquote,td,th,figcaption,summary,h1,h2,h3,h4,h5,h6,article>div,section>div";

  const page = {
    running: false,
    done: 0,
    total: 0,
    active: 0,
    aborted: false,
    queue: [],
    fails: 0
  };

  function looksTranslatable(txt) {
    const t = String(txt || "").trim();
    if (t.length < 8) return false;
    if (!/[\p{L}]/u.test(t)) return false;
    if (/^(https?:\/\/|www\.)\S+$/i.test(t)) return false;
    if (S.targetLang.includes("中文")) {
      const cjk = (t.match(/[\u4e00-\u9fff]/g) || []).length;
      if (cjk / t.length > 0.3) return false; // 已经是中文
    }
    return true;
  }

  function collectBlocks() {
    const out = [];
    const seen = new Set();
    const nodes = document.querySelectorAll(BLOCK_SEL);
    for (const el of nodes) {
      if (!el.isConnected) continue;
      if (el.closest("pre,code,script,style,textarea,select,button,#dsb-host")) continue;
      if (el.dataset.dsbDone) continue;
      if (el.querySelector(BLOCK_SEL)) continue; // 容器块跳过
      if (seen.has(el)) continue;
      const txt = (el.innerText || el.textContent || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").trim();
      if (!looksTranslatable(txt)) continue;
      seen.add(el);
      out.push({ el, text: txt });
    }
    return out;
  }

  function insertTranslation(el, trText) {
    if (el.dataset.dsbDone) return;
    el.dataset.dsbDone = "1";
    const div = document.createElement("div");
    div.className = "dsb-tr";
    div.setAttribute("data-dsb-tr", "1");
    div.textContent = trText;
    const tag = el.tagName.toLowerCase();
    if (tag === "td" || tag === "th") {
      el.appendChild(div);
    } else {
      el.insertAdjacentElement("afterend", div);
    }
  }

  function updatePanel() {
    pctEl.textContent = page.done + "/" + page.total;
    psBtn.textContent = page.running ? "停止" : "完成";
  }

  function showPanel() {
    panel.hidden = false;
  }

  function stopPage() {
    page.aborted = true;
    page.running = false;
    page.queue = [];
    updatePanel();
    setTimeout(() => {
      if (!page.running) panel.hidden = true;
    }, 1200);
  }

  function clearPage() {
    stopPage();
    document.querySelectorAll(".dsb-tr").forEach((n) => n.remove());
    document.querySelectorAll("[data-dsb-done]").forEach((n) => {
      delete n.dataset.dsbDone;
    });
    panel.hidden = true;
  }

  async function translateBlock(item) {
    if (page.aborted) return;
    const res = await send({ type: "dsb:translate", text: item.text, lang: S.targetLang });
    if (page.aborted) return;
    if (res && res.ok && res.text) {
      insertTranslation(item.el, res.text);
      page.fails = 0;
    } else {
      page.fails += 1;
      if (res && res.status && res.status !== 429 && res.status < 500) {
        // 密钥 / 余额 / 参数错误：直接停
        toast("翻译中断：" + (res.error || "API 错误"));
        page.aborted = true;
      } else if (page.fails >= 4) {
        toast("连续失败，已暂停：" + ((res && res.error) || "网络错误"));
        page.aborted = true;
      }
    }
  }

  function pump() {
    while (!page.aborted && page.active < Math.max(1, S.concurrency) && page.queue.length) {
      const item = page.queue.shift();
      page.active += 1;
      translateBlock(item)
        .catch(() => {})
        .finally(() => {
          page.active -= 1;
          page.done += 1;
          updatePanel();
          pump();
        });
    }
    if (!page.aborted && page.active === 0 && page.queue.length === 0 && page.running) {
      page.running = false;
      updatePanel();
      toast("整页对照完成");
      setTimeout(() => {
        if (!page.running) panel.hidden = true;
      }, 2200);
    }
  }

  function startPage() {
    const blocks = collectBlocks();
    if (!blocks.length) {
      toast("没找到可翻译的正文");
      return;
    }
    page.running = true;
    page.done = 0;
    page.total = blocks.length;
    page.active = 0;
    page.aborted = false;
    page.fails = 0;
    page.queue = blocks;
    showPanel();
    updatePanel();
    pump();
  }

  function togglePage() {
    if (page.running) {
      stopPage();
      return;
    }
    if (document.querySelector(".dsb-tr")) {
      clearPage();
      toast("已清除译文");
      return;
    }
    startPage();
  }

  psBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (page.running) stopPage();
    else panel.hidden = true;
  });
  pcBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    clearPage();
  });

  /* ---------------- 来自后台的命令 ---------------- */

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || !msg.type) return;
    if (msg.type === "dsb:cmd-toggle") togglePage();
    if (msg.type === "dsb:cmd-select") {
      const sel = window.getSelection();
      const text = sel ? sel.toString().replace(/\s+/g, " ").trim() : "";
      if (text && text.length >= 2) {
        let rect;
        try {
          rect = sel.getRangeAt(0).getBoundingClientRect();
        } catch {
          rect = null;
        }
        openCard(text, rect || { left: 100, top: 100, right: 100, bottom: 100 }, false);
      } else {
        toast("先选中一段文字再按 Alt+S");
      }
    }
  });
})();
