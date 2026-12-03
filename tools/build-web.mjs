#!/usr/bin/env node
// 把 web/ 打包成一個 HTML 檔（dist/實驗室懸案.html）：樣式、程式、案件資料全部內嵌，
// 雙擊就能離線開啟，也可以直接放到任何靜態網頁空間。沒有任何套件相依。
//
// 打包方式很單純，所以 web/ 與 lib/ 的模組要遵守：
//   - 只用具名 export：export function／export async function／export const／export class
//   - import 寫成一行：import { a, b as c } from "./x.mjs";
// 違反時這支程式會停下來並說明哪一行。

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const projectRoot = resolve(here, "..");
const webDir = resolve(projectRoot, "web");

const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["'];?\s*$/;
const EXPORT_RE = /^export\s+(async\s+function|function|const|let|class)\s+([A-Za-z_$][\w$]*)/;

export function bundle(entry) {
  const order = [];
  const seen = new Set();
  const stack = [];
  const visit = (file, from) => {
    // 模組互相 import（循環）時，打包後會在模組還沒定義前就被使用，所以直接擋下
    if (stack.includes(file)) throw new Error(`模組循環引用：${[...stack.slice(stack.indexOf(file)), file].map(rel).join(" → ")}`);
    if (seen.has(file)) return;
    seen.add(file);
    stack.push(file);
    let src;
    try {
      src = readFileSync(file, "utf8");
    } catch {
      throw new Error(`找不到模組 ${rel(file)}（被 ${from ? rel(from) : "進入點"} 引用）`);
    }
    const imports = [];
    const exports = [];
    const body = src.split(/\r?\n/).map((line, i) => {
      const where = `${rel(file)} 第 ${i + 1} 行`;
      const im = line.match(IMPORT_RE);
      if (im) {
        const target = resolve(dirname(file), im[2]);
        imports.push(target);
        const names = im[1].split(",").map((s) => s.trim()).filter(Boolean)
          .map((s) => s.replace(/\s+as\s+/, ": "));
        return `const { ${names.join(", ")} } = __m[${JSON.stringify(rel(target))}];`;
      }
      if (/^\s*import[\s{*"']/.test(line)) throw new Error(`${where}：import 要寫成一行的具名匯入 → ${line.trim()}`);
      const ex = line.match(EXPORT_RE);
      if (ex) {
        exports.push(ex[2]);
        return line.replace(/^export\s+/, "");
      }
      if (/^\s*export\b/.test(line)) throw new Error(`${where}：只支援 export function／const／class → ${line.trim()}`);
      return line;
    });
    for (const t of imports) visit(t, file);
    stack.pop();
    order.push({ file, body: body.join("\n"), exports });
  };
  visit(entry, null);
  return order
    .map(({ file, body, exports }) =>
      `// ---- ${rel(file)} ----\n__m[${JSON.stringify(rel(file))}] = (() => {\n${body}\nreturn { ${exports.join(", ")} };\n})();`)
    .join("\n\n");
}

function rel(f) {
  return relative(projectRoot, f).replace(/\\/g, "/");
}

/** 讓內嵌的文字不會提早結束 <script>／<style>。 */
const safeScript = (s) => s.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
const safeStyle = (s) => s.replace(/<\/style/gi, "<\\/style");

/** 讀案件清單與所有啟用中的案件（含作答情境）。 */
export function loadAllCases(casesDir = resolve(projectRoot, "cases")) {
  const index = JSON.parse(readFileSync(resolve(casesDir, "index.json"), "utf8"));
  const enabled = index.cases.filter((c) => c.enabled !== false);
  const cases = {};
  const scenarios = {};
  for (const meta of enabled) {
    const dir = resolve(casesDir, meta.dir);
    cases[meta.id] = JSON.parse(readFileSync(resolve(dir, "case.json"), "utf8"));
    if (cases[meta.id].id !== meta.id) throw new Error(`cases/${meta.dir}/case.json 的 id 是 ${cases[meta.id].id}，和清單的 ${meta.id} 不同`);
    try {
      scenarios[meta.id] = JSON.parse(readFileSync(resolve(dir, "judge-scenarios.json"), "utf8"));
    } catch {
      scenarios[meta.id] = { scenarios: [] };
    }
  }
  return { index: { ...index, cases: enabled }, cases, scenarios };
}

export function buildHtml() {
  const html = readFileSync(resolve(webDir, "index.html"), "utf8");
  const css = readFileSync(resolve(webDir, "styles.css"), "utf8");
  const all = loadAllCases();
  const indexJson = JSON.stringify(all.index);
  const casesJson = JSON.stringify(all.cases);
  // 作答情境給教師選單用
  const scenariosJson = JSON.stringify(all.scenarios);
  const js = bundle(resolve(webDir, "app.mjs"));
  const stamp = new Date().toISOString().slice(0, 16).replace("T", " ");

  const linkRe = /<link rel="stylesheet" href="styles\.css">/;
  const scriptRe = /<script type="module" src="app\.mjs"><\/script>/;
  if (!linkRe.test(html) || !scriptRe.test(html)) throw new Error("web/index.html 的 <link>／<script> 寫法和打包程式預期的不同");

  return html
    .replace("<title>", `<!-- 實驗室懸案　打包時間 ${stamp}；原始碼在 web/、lib/、cases/，請勿直接修改這個檔案 -->\n  <title>`)
    .replace(linkRe, () => `<style>\n${safeStyle(css)}\n</style>`)
    .replace(scriptRe, () =>
      `<script>globalThis.__CASE_INDEX__ = ${safeScript(indexJson)};</script>\n` +
      `<script>globalThis.__CASES__ = ${safeScript(casesJson)};</script>\n` +
      `<script>globalThis.__SCENARIOS__ = ${safeScript(scenariosJson)};</script>\n` +
      `<script type="module">\nconst __m = {};\n${safeScript(js)}\n</script>`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const out = resolve(projectRoot, "dist", "實驗室懸案.html");
  mkdirSync(dirname(out), { recursive: true });
  const html = buildHtml();
  writeFileSync(out, html, "utf8");
  console.log(`已產生 ${rel(out)}（${(Buffer.byteLength(html) / 1024).toFixed(1)} KB）`);
}
