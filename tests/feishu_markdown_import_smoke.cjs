const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const appCode = fs.readFileSync(path.join(__dirname, "../src/app.js"), "utf8");

function section(startMarker, endMarker) {
  const start = appCode.indexOf(startMarker);
  const end = appCode.indexOf(endMarker, start);
  assert(start >= 0 && end > start, `Missing slice: ${startMarker} -> ${endMarker}`);
  return appCode.slice(start, end);
}

const slice = [
  "const DEFAULT_TXT_REMARK = '如需完整提示词文档，评论区留言或私信领取';",
  "function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }",
  "function normalizeObsidianImagePath(p) { return String(p || '').replace(/^\\.\\//, ''); }",
  "function normalizeTxtCardSettings(raw = {}) { return { enabled: raw.enabled !== false, fileName: raw.fileName || '提示词.txt', tagText: raw.tagText || '提示词文档', showPreview: raw.showPreview !== false, rawText: String(raw.rawText || ''), remarkText: raw.remarkText || DEFAULT_TXT_REMARK }; }",
  "const els = {};",
  "const localStorage = { getItem: () => null, setItem: () => {} };",
  section("const FEISHU_RULES_STORAGE_KEY =", "function adaptCurrentImportSource("),
].join("\n");

const ctx = {
  Number,
  String,
  Boolean,
  Array,
  Object,
  Map,
  Set,
  Math,
  RegExp,
  JSON,
  parseInt,
  parseFloat,
  isNaN,
  isFinite,
  encodeURIComponent,
  decodeURIComponent,
};
vm.runInNewContext(slice, ctx);

// 1. Neutral Feishu body text rgb(31, 35, 41) must NOT be wrapped as colored text, whereas semantic colors ARE converted
assert.strictEqual(ctx.parseCssColorToHex("rgb(31, 35, 41)", false), "");
assert.strictEqual(ctx.parseCssColorToHex("#1f2329", false), "");
assert.strictEqual(ctx.parseCssColorToHex("transparent", true), "");
assert.strictEqual(ctx.parseCssColorToHex("#ffffff", true), "");
assert.strictEqual(ctx.parseCssColorToHex("red", false), "#dc2626");
assert.strictEqual(ctx.parseCssColorToHex("light-yellow", true), "#fff3a3");
assert.strictEqual(ctx.parseCssColorToHex("rgb(216, 57, 49)", false), "#d83931");

// 2. Feishu Markdown adaptation + customizable rules + custom regex/literal replacements
const sampleFeishuMd = [
  "---",
  "title: 飞书测试标题",
  "---",
  "### 一、飞书导出语法 \\#1",
  "::: callout 💡",
  "这是一段高亮提示块，包含 ==重点结论== 和 <u>下划线要点</u>，以及 <span style=\"color: rgb(31, 35, 41)\">普通深灰正文</span> 与 <span style=\"color: rgb(216, 57, 49)\">红色警示词</span>。",
  ":::",
  "- [x] 已完成评测 [查看原表](https://feishu.cn/docx/AbCdEf123456)",
  "- [ ] 待补充四宫格实况",
].join("\n");

const defaultRules = ctx.defaultFeishuAdaptRules();
const adaptedDefault = ctx.adaptMarkdownWithFeishuRules(sampleFeishuMd, defaultRules, "");
assert(adaptedDefault.includes("# 飞书测试标题"), "YAML title should become H1 under default titleMode=h1");
assert(adaptedDefault.includes("### 一、飞书导出语法 #1"), "Escaped punctuation outside code blocks should unescape cleanly");
assert(adaptedDefault.includes("> 💡 这是一段高亮提示块"), "Callout should map to blockquote in quote mode");
assert(adaptedDefault.includes("{{bg:#fff3a3|重点结论}}"), "==text== should map to write-then-publish highlight syntax");
assert(adaptedDefault.includes("{{underline:solid|下划线要点}}"), "<u> should map to write-then-publish underline syntax");
assert(!adaptedDefault.includes("#1f2329"), "Neutral body rgb(31,35,41) must not produce color tags");
assert(adaptedDefault.includes("{{color:#d83931|红色警示词}}"), "Semantic red text must produce {{color:#d83931|...}}");
assert(adaptedDefault.includes("- ✅ 已完成评测 查看原表"), "Default linkMode=text should strip external URL clutter for cards");
assert(adaptedDefault.includes("- ⬜ 待补充四宫格实况"), "Todo items should convert to card-friendly emoji markers");

// 3. Custom user rule overrides (headingCap=all-h2, titleMode=strip, keepColor=false, linkMode=append, customReplacements)
const customRules = ctx.normalizeFeishuAdaptRules({
  titleMode: "strip",
  headingCap: "all-h2",
  calloutMode: "highlight",
  linkMode: "append",
  keepHighlight: true,
  keepColor: false,
  keepUnderline: false,
  todoEmoji: false,
  compactBlank: true,
  customReplacements: "四宫格实况 => 4×1横向实况\n/评测/g => 实测",
});
const adaptedCustom = ctx.adaptMarkdownWithFeishuRules(sampleFeishuMd, customRules, "");
assert(!adaptedCustom.includes("飞书测试标题"), "titleMode=strip should omit document title");
assert(adaptedCustom.includes("## 一、飞书导出语法 #1"), "headingCap=all-h2 should normalize headings to H2");
assert(!adaptedCustom.includes("{{color:"), "keepColor=false should strip inline colors");
assert(!adaptedCustom.includes("{{underline:"), "keepUnderline=false should strip underlines");
assert(adaptedCustom.includes("查看原表 (https://feishu.cn/docx/AbCdEf123456)") || adaptedCustom.includes("查看原表（https://feishu.cn/docx/AbCdEf123456）"), "linkMode=append should append URL");
assert(adaptedCustom.includes("已完成实测"), "Regex custom replacement should apply");
assert(adaptedCustom.includes("4×1横向实况"), "Literal custom replacement should apply");

// 4. Verify server.py SSRF protection & Feishu doc URL classifier (excluding /page/ Miaoda apps)
execFileSync("python3", [
  "-B",
  "-c",
  [
    "import server",
    "assert server.is_feishu_doc_url('https://xxx.feishu.cn/docx/AbCdEf123456')",
    "assert server.is_feishu_doc_url('https://xxx.feishu.cn/wiki/WiKiToken999')",
    "assert not server.is_feishu_doc_url('https://xxx.feishu.cn/page/MiaodaApp123')",
    "blocked = False",
    "try:",
    "    server.validate_public_http_url('http://127.0.0.1:5173/api/import/status')",
    "except ValueError:",
    "    blocked = True",
    "assert blocked, 'Loopback URL must be blocked by SSRF check'",
  ].join("\n"),
], { cwd: path.join(__dirname, "..") });

console.log("OK: Feishu/Markdown format adaptation, user customizable rules, regex replacements, and server SSRF guards pass");
