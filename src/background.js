"use strict";

/* ============================================================
 * 双语阅读助手 —— 后台服务
 * 职责：
 *   1) 代理 DeepSeek API（key 不出扩展，页面拿不到）
 *   2) 单词词典查询（音标 / 词性 / 中文释义 / 同义词 / 例句）
 *   3) 生词本的增删查改与复习记录
 * ============================================================ */

const DEFAULT_SETTINGS = {
  // 不内置任何密钥：用户在自己的浏览器里通过扩展弹窗填写
  apiKey: "",
  baseURL: "https://api.deepseek.com",
  model: "deepseek-flash",
  targetLang: "简体中文",
  autoSelect: false,
  enabled: true,
  concurrency: 4,
  // 关掉模型的推理过程：翻译和查词不需要思考，
  // 实测快 3 倍且省 95% completion tokens
  fastMode: true
};

const CACHE_MAX = 1500;
const cache = new Map();
const WORD_LIMIT = 2000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- 设置 ---------------- */

async function getSettings() {
  const { dsbSettings } = await chrome.storage.local.get("dsbSettings");
  return { ...DEFAULT_SETTINGS, ...(dsbSettings || {}) };
}

chrome.runtime.onInstalled.addListener(async () => {
  const { dsbSettings } = await chrome.storage.local.get("dsbSettings");
  await chrome.storage.local.set({
    dsbSettings: { ...DEFAULT_SETTINGS, ...(dsbSettings || {}) }
  });
});

/* ---------------- 缓存 ---------------- */

function cacheGet(k) {
  if (!cache.has(k)) return undefined;
  const v = cache.get(k);
  cache.delete(k);
  cache.set(k, v); // LRU 触碰
  return v;
}

function cachePut(k, v) {
  if (cache.size >= CACHE_MAX) {
    const first = cache.keys().next().value;
    cache.delete(first);
  }
  cache.set(k, v);
}

/* ---------------- 提示词 ---------------- */

const SYS_TRANSLATE = (lang) => `你是一个专业的翻译引擎，把用户提供的文本翻译成${lang}。

硬性要求：
1. 只输出译文本身，不要解释、不要引号、不要"译文："之类的标签。
2. 完整保留原文的段落结构与换行。
3. 人名、品牌名、代码标识符、公式、URL 保持原样。
4. 如果原文已经是${lang}，原样返回。
5. 不要扩写、不要缩写、不要润色，忠实于原意。
6. 不要输出任何 markdown 修饰。`;

const SYS_LOOKUP = `你是一部面向中文学习者的英汉词典。用户输入一个英文单词或短语，你只输出严格合法的 JSON，字段与要求如下：

{
  "word": "用户输入的原词（原样，保留大小写）",
  "phonetic": "/美式或英式 IPA，两侧带斜杠/",
  "pos": "主要词性缩写，如 n. / v. / adj. / adv. / phr.，多个用 / 分隔",
  "meanings": ["按常用度排序的中文释义，最多 4 条，每条不超过 20 字"],
  "synonyms": ["真正可以替换该词的英文同义词或近义表达，最多 6 个，不要凑数"],
  "example": "一个地道、自然的英文例句，8-20 词，体现该词典型用法",
  "exampleZh": "例句的中文翻译"
}

规则：
- 只输出 JSON 对象本身，不要 markdown 代码块、不要任何前后缀。
- 音标必须使用标准 IPA。
- 释义要贴合中文表达习惯，避免生硬直译。
- 如果输入是短语，pos 用 phr.，meanings 给短语的整体含义。`;

/* ---------------- HTTP ---------------- */

function parseJsonLoose(s) {
  if (!s) return null;
  let t = String(s).trim();
  t = t.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "").trim();
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a >= 0 && b > a) t = t.slice(a, b + 1);
  try {
    return JSON.parse(t);
  } catch {
    return null;
  }
}

async function postChat(payload, { timeout = 30000 } = {}) {
  const s = await getSettings();
  if (!s.apiKey) {
    return {
      ok: false,
      status: 0,
      error: "尚未配置 DeepSeek API Key：请点击工具栏的「译」图标，填入自己的 Key 后重试"
    };
  }
  const url = String(s.baseURL || "").replace(/\/+$/, "") + "/chat/completions";
  const body = { ...payload, model: s.model };
  if (s.fastMode !== false) body.reasoning_effort = "none";
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + s.apiKey
      },
      body: JSON.stringify(body),
      signal: ac.signal
    });
    const raw = await res.text();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      /* 非 JSON 响应 */
    }
    if (!res.ok) {
      const msg =
        (data && data.error && (data.error.message || data.error.type)) ||
        raw.slice(0, 240) ||
        "HTTP " + res.status;
      return { ok: false, status: res.status, error: msg };
    }
    const text =
      data && data.choices && data.choices[0] && data.choices[0].message
        ? data.choices[0].message.content
        : "";
    return { ok: true, status: res.status, text: String(text || "").trim() };
  } catch (e) {
    const aborted = e && (e.name === "AbortError" || String(e).includes("aborted"));
    return { ok: false, status: 0, error: aborted ? "请求超时" : String((e && e.message) || e) };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- 翻译 ---------------- */

async function translate(text, lang) {
  const t = String(text || "").trim();
  if (!t) return { ok: false, error: "空文本" };
  const ck = "T|" + lang + "|" + t;
  const hit = cacheGet(ck);
  if (hit) return { ok: true, text: hit, cached: true };

  let last = { ok: false, error: "未知错误" };
  for (let i = 0; i < 2; i++) {
    const r = await postChat(
      {
        messages: [
          { role: "system", content: SYS_TRANSLATE(lang) },
          { role: "user", content: t }
        ],
        temperature: 0.1,
        max_tokens: Math.min(4096, Math.max(1200, t.length * 3 + 300))
      },
      { timeout: 40000 }
    );
    if (r.ok && r.text) {
      cachePut(ck, r.text);
      return r;
    }
    last = r;
    // 401/402/400 这类重试没意义，直接返回
    if (r.status && r.status !== 429 && r.status < 500) break;
    if (i === 0) await sleep(700);
  }
  return last;
}

/* ---------------- 单词查询 ---------------- */

async function lookup(word) {
  const w = String(word || "").trim();
  if (!w) return { ok: false, error: "空单词" };
  const ck = "D|" + w.toLowerCase();
  const hit = cacheGet(ck);
  if (hit) return { ok: true, entry: hit, cached: true };

  const messages = [
    { role: "system", content: SYS_LOOKUP },
    { role: "user", content: w }
  ];

  let r = await postChat(
    { messages, temperature: 0.2, max_tokens: 1500, response_format: { type: "json_object" } },
    { timeout: 30000 }
  );
  let obj = r.ok ? parseJsonLoose(r.text) : null;

  if (!obj && r.ok) {
    // 个别模型对 json_object 不老实，退一步再试
    r = await postChat({ messages, temperature: 0.2, max_tokens: 1500 }, { timeout: 30000 });
    obj = r.ok ? parseJsonLoose(r.text) : null;
  }

  if (!obj) {
    if (!r.ok) return r;
    return { ok: false, error: "词典返回格式异常" };
  }

  const entry = {
    word: String(obj.word || w),
    phonetic: String(obj.phonetic || ""),
    pos: String(obj.pos || ""),
    meanings: Array.isArray(obj.meanings) ? obj.meanings.map(String).slice(0, 6) : [],
    synonyms: Array.isArray(obj.synonyms) ? obj.synonyms.map(String).slice(0, 8) : [],
    example: String(obj.example || ""),
    exampleZh: String(obj.exampleZh || "")
  };
  if (!entry.meanings.length) return { ok: false, error: "没有查到释义" };
  cachePut(ck, entry);
  return { ok: true, entry };
}

/* ---------------- 生词本 ---------------- */

async function readWordbook() {
  const { dsbWordbook } = await chrome.storage.local.get("dsbWordbook");
  return Array.isArray(dsbWordbook) ? dsbWordbook : [];
}

async function writeWordbook(list) {
  await chrome.storage.local.set({ dsbWordbook: list.slice(0, WORD_LIMIT) });
}

async function wordAdd(entry) {
  if (!entry || !entry.word) return { ok: false, error: "缺少单词" };
  const list = await readWordbook();
  const key = String(entry.word).toLowerCase();
  const idx = list.findIndex((x) => String(x.word).toLowerCase() === key);
  const now = Date.now();
  const rec = {
    word: String(entry.word),
    phonetic: String(entry.phonetic || ""),
    pos: String(entry.pos || ""),
    meanings: Array.isArray(entry.meanings) ? entry.meanings : [],
    synonyms: Array.isArray(entry.synonyms) ? entry.synonyms : [],
    example: String(entry.example || ""),
    exampleZh: String(entry.exampleZh || ""),
    sentence: String(entry.sentence || ""),
    url: String(entry.url || ""),
    title: String(entry.title || ""),
    addedAt: now,
    review: { times: 0, lastAt: 0, known: 0 }
  };
  if (idx >= 0) {
    // 已存在：刷新释义与来源，保留复习进度；
    // 新 entry 没带的字段（例如重复收藏时没带原文句子/来源）沿用旧值，别把旧来源清空
    const prev = list[idx];
    for (const k of ["phonetic", "pos", "example", "exampleZh", "sentence", "url", "title"]) {
      if (!rec[k] && prev[k]) rec[k] = prev[k];
    }
    rec.review = prev.review || rec.review;
    list[idx] = rec;
  } else {
    list.unshift(rec);
  }
  await writeWordbook(list);
  return { ok: true, total: list.length, existed: idx >= 0 };
}

async function wordRemove(word) {
  const list = await readWordbook();
  const key = String(word || "").toLowerCase();
  const next = list.filter((x) => String(x.word).toLowerCase() !== key);
  await writeWordbook(next);
  return { ok: true, total: next.length };
}

async function wordReview(word, known) {
  const list = await readWordbook();
  const key = String(word || "").toLowerCase();
  const item = list.find((x) => String(x.word).toLowerCase() === key);
  if (!item) return { ok: false, error: "不在生词本" };
  const r = item.review || { times: 0, lastAt: 0, known: 0 };
  r.times = (r.times || 0) + 1;
  r.lastAt = Date.now();
  r.known = known ? 1 : 0;
  item.review = r;
  await writeWordbook(list);
  return { ok: true };
}

/* ---------------- 消息路由 ---------------- */

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const type = msg && msg.type;
  if (!type) return;

  (async () => {
    try {
      switch (type) {
        case "dsb:translate": {
          const s = await getSettings();
          return sendResponse(await translate(msg.text, msg.lang || s.targetLang));
        }
        case "dsb:lookup":
          return sendResponse(await lookup(msg.word));
        case "dsb:word-add":
          return sendResponse(await wordAdd(msg.entry));
        case "dsb:word-remove":
          return sendResponse(await wordRemove(msg.word));
        case "dsb:word-review":
          return sendResponse(await wordReview(msg.word, msg.known));
        case "dsb:word-list": {
          const list = await readWordbook();
          return sendResponse({ ok: true, items: list });
        }
        case "dsb:stats": {
          const list = await readWordbook();
          return sendResponse({ ok: true, count: list.length });
        }
        default:
          return sendResponse({ ok: false, error: "unknown message: " + type });
      }
    } catch (e) {
      sendResponse({ ok: false, error: String((e && e.message) || e) });
    }
  })();

  return true; // 异步响应
});

/* ---------------- 快捷键 ---------------- */

chrome.commands.onCommand.addListener(async (cmd) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  const type = cmd === "translate-selection" ? "dsb:cmd-select" : "dsb:cmd-toggle";
  try {
    await chrome.tabs.sendMessage(tab.id, { type });
  } catch {
    /* 页面没有内容脚本（比如扩展商店页） */
  }
});
