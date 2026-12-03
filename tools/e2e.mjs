#!/usr/bin/env node
// 瀏覽器自動操作測試：把測試程式注入打包好的頁面，用無視窗 Edge 執行，讀回結果。
// 有五組：學生身分（e2e-runner.js）、教師測試模式（e2e-teacher-runner.js，網址加 ?teacher=1）、母系尋親案的序列比對台（e2e-sequence-runner.js）、
// 動物案件的實驗台與法庭（e2e-animal-runner.js、e2e-animal-court-runner.js）。
// 每組用獨立的暫存設定檔，不會共用進度，也不會碰到平常用的瀏覽器。
// 依使用者的規定，請在隱藏桌面上執行（npm run test:browser 已包好）：
//   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\ASUS\.claude\tools\run-hidden-desktop.ps1 -Cwd "<專案資料夾>" -TimeoutSec 240 -Command "node tools/e2e.mjs > test-output\e2e.log 2>&1"

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildHtml } from "./build-web.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const BROWSERS = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
];
const SUITES = [
  { name: "學生身分（網址指定全班第一案）", runner: "tests/browser/e2e-runner.js", query: "?case=case01" },
  { name: "教師測試模式", runner: "tests/browser/e2e-teacher-runner.js", query: "?teacher=1&case=case01" },
  { name: "母系尋親案（序列比對台）", runner: "tests/browser/e2e-sequence-runner.js", query: "?case=case11" },
  { name: "動物案件（蠅蛆發育台、DNA 條碼）", runner: "tests/browser/e2e-animal-runner.js", query: "?case=case16" },
  { name: "動物案件的法庭（教師預設：正確報告）", runner: "tests/browser/e2e-animal-court-runner.js", query: "?teacher=1&case=case17&preset=report" },
];

const browser = BROWSERS.find((b) => existsSync(b));
if (!browser) {
  console.error("找不到 Edge 或 Chrome");
  process.exit(1);
}
const outDir = resolve(root, "test-output");
mkdirSync(outDir, { recursive: true });
const baseHtml = buildHtml();
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&");

let totalFail = 0;
let totalCount = 0;
for (const [k, suite] of SUITES.entries()) {
  console.log(`\n=== ${suite.name} ===`);
  const runnerPath = resolve(root, suite.runner);
  // 先檢查測試檔語法：語法錯誤時整段不會執行，瀏覽器也不會報錯，只會「讀不到結果」
  const syntax = spawnSync(process.execPath, ["--check", runnerPath], { encoding: "utf8" });
  if (syntax.status !== 0) {
    console.log(`✘ ${suite.runner} 有語法錯誤：\n` + syntax.stderr.split("\n").slice(0, 6).join("\n"));
    totalFail++;
    continue;
  }
  const runner = readFileSync(runnerPath, "utf8");
  // 用函式當取代值：測試程式裡的 $、$$ 在字串取代語法中有特殊意義，直接放字串會被改壞
  const html = baseHtml.replace("</body>", () => `<script>window.addEventListener("load", () => setTimeout(() => {\n${runner}\n}, 200));</script>\n</body>`);
  const page = join(outDir, `e2e-${k}.html`);
  writeFileSync(page, html, "utf8");
  // 外框：用寬 390px 的 <iframe> 裝遊戲，得到真正的手機寬度（無視窗模式的視窗最窄 500px）
  const frame = join(outDir, `e2e-frame-${k}.html`);
  writeFileSync(frame, `<!doctype html><meta charset="utf-8"><body>` +
    `<iframe src="${pathToFileURL(page).href}${suite.query}" style="width:390px;height:844px;border:0"></iframe>` +
    `<script>addEventListener("message", (e) => { if (e.data && e.data.e2e) { document.body.setAttribute("data-e2e", JSON.stringify(e.data.e2e)); document.body.setAttribute("data-e2e-done", e.data.done ? "1" : "0"); } });</script>`, "utf8");

  const profile = mkdtempSync(join(tmpdir(), "lab-mystery-e2e-"));
  const r = spawnSync(browser, [
    "--headless=new",
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    `--user-data-dir=${profile}`,
    "--window-size=500,900",
    // 虛擬時間額度要比測試裡所有 wait() 加起來長，不然結果還沒交回來瀏覽器就結束了
    "--virtual-time-budget=120000",
    "--allow-file-access-from-files",
    "--dump-dom",
    pathToFileURL(frame).href,
  ], { encoding: "utf8", timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
  rmSync(profile, { recursive: true, force: true });

  writeFileSync(join(outDir, `e2e-dom-${k}.html`), r.stdout ?? "", "utf8");
  const m = [...(r.stdout ?? "").matchAll(/<body[^>]*\sdata-e2e="([^"]*)"/g)].at(-1);
  if (!m) {
    console.log(`✘ 沒有讀到測試結果（結束碼 ${r.status}，已存到 test-output/e2e-dom-${k}.html）`);
    totalFail++;
    continue;
  }
  const results = JSON.parse(decode(m[1]));
  let fail = 0;
  for (const t of results) {
    if (!t.ok) fail++;
    console.log(`${t.ok ? "✔" : "✘"} ${t.name}${t.ok ? "" : `　→ ${t.detail}`}`);
  }
  const finished = /data-e2e-done="1"/.test(r.stdout ?? "");
  if (!finished) console.log(`✘ 測試沒有跑完：最後完成的是「${results.at(-1)?.name ?? "（無）"}」，之後就停住了`);
  console.log(`${suite.name}：${results.length - fail}／${results.length} 通過${finished ? "" : "（未跑完）"}`);
  totalFail += fail + (finished ? 0 : 1);
  totalCount += results.length;
}
console.log(`\n${totalFail ? "✘" : "✔"} 合計 ${totalCount - totalFail}／${totalCount} 通過`);
process.exit(totalFail ? 1 : 0);
