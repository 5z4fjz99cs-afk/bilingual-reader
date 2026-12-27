// 离线行为测试：node tests/background.test.cjs（零依赖，不联网，不需要真 Key）
// 用假的 chrome.* 宿主 + 假 fetch 加载 src/background.js，验证：
//   - 默认不内置 API Key，未填 Key 时拒绝请求且不发 fetch
//   - 填了 Key 后请求地址、请求头正确
//   - 生词本增/改/复习/删链路
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const store = {};
const onInstalled = [];
const onMessage = [];
const onCommand = [];
let fetchCalls = 0;
let lastFetch = null;

const chrome = {
  storage: {
    local: {
      get: async (k) => ({ [k]: store[k] }),
      set: async (o) => { Object.assign(store, o); }
    }
  },
  runtime: {
    onInstalled: { addListener: (f) => onInstalled.push(f) },
    onMessage: { addListener: (f) => onMessage.push(f) }
  },
  commands: { onCommand: { addListener: (f) => onCommand.push(f) } },
  tabs: { query: async () => [], sendMessage: async () => {} }
};

const sandbox = {
  chrome,
  console,
  setTimeout, clearTimeout,
  AbortController,
  URLSearchParams,
  fetch: async (url, init) => {
    fetchCalls++;
    lastFetch = { url, init };
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({ choices: [{ message: { content: "你好，世界" } }] })
    };
  }
};
vm.createContext(sandbox);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, "..", "src", "background.js"), "utf8"),
  sandbox,
  { filename: "background.js" }
);

const send = (msg) => new Promise((res) => onMessage[0](msg, {}, res));
const assert = (cond, label) => {
  if (!cond) { console.error("FAIL:", label); process.exitCode = 1; }
  else console.log("ok  -", label);
};

(async () => {
  for (const f of onInstalled) await f();
  assert(store.dsbSettings && store.dsbSettings.apiKey === "", "onInstalled: apiKey defaults to empty string");
  assert(store.dsbSettings.baseURL === "https://api.deepseek.com", "onInstalled: baseURL = DeepSeek API");

  let r = await send({ type: "dsb:translate", text: "hello world", lang: "简体中文" });
  assert(r.ok === false && /API Key/.test(r.error), "translate without key: rejected with API Key hint");
  assert(fetchCalls === 0, "translate without key: fetch not called");

  r = await send({ type: "dsb:lookup", word: "serendipity" });
  assert(r.ok === false && /API Key/.test(r.error), "lookup without key: rejected with API Key hint");
  assert(fetchCalls === 0, "lookup without key: fetch not called");

  // 用户填了 Key（假 Key，仅离线测试）
  store.dsbSettings = { ...store.dsbSettings, apiKey: "sk-test-fake" };
  r = await send({ type: "dsb:translate", text: "hello world", lang: "简体中文" });
  assert(r.ok === true && r.text === "你好，世界", "translate with key: returns model text");
  assert(fetchCalls === 1, "translate with key: exactly one fetch");
  assert(lastFetch.url === "https://api.deepseek.com/chat/completions", "translate: correct endpoint");
  assert(lastFetch.init.headers.Authorization === "Bearer sk-test-fake", "translate: Authorization from saved key only");

  r = await send({ type: "dsb:word-add", entry: { word: "serendipity", phonetic: "/ˌserənˈdɪpəti/", meanings: ["机缘巧合"], synonyms: [], example: "", exampleZh: "", sentence: "A test sentence.", url: "https://example.com/a", title: "A" } });
  assert(r.ok === true && r.total === 1 && r.existed === false, "word-add: adds new word");
  r = await send({ type: "dsb:word-add", entry: { word: "Serendipity", meanings: ["机缘巧合（更新）"] } });
  assert(r.ok === true && r.total === 1 && r.existed === true, "word-add: same word (case-insensitive) updates in place");
  r = await send({ type: "dsb:stats" });
  assert(r.ok === true && r.count === 1, "stats: count = 1");
  r = await send({ type: "dsb:word-review", word: "serendipity", known: true });
  assert(r.ok === true, "word-review: accepted");
  r = await send({ type: "dsb:word-list" });
  const item = r.items[0];
  assert(item.meanings[0] === "机缘巧合（更新）", "word-list: updated meanings kept");
  assert(item.review.times === 1 && item.review.known === 1, "word-list: review record saved");
  assert(item.url === "https://example.com/a" && item.sentence === "A test sentence.", "word-list: source url/sentence survived the update");
  r = await send({ type: "dsb:word-remove", word: "serendipity" });
  assert(r.ok === true && r.total === 0, "word-remove: removed");
  r = await send({ type: "dsb:word-review", word: "serendipity", known: true });
  assert(r.ok === false && /不在生词本/.test(r.error), "word-review: unknown word rejected");
  r = await send({ type: "dsb:nope" });
  assert(r.ok === false && /unknown message/.test(r.error), "unknown message type rejected");

  console.log(process.exitCode ? "RESULT: FAILED" : "RESULT: ALL PASSED");
})();
