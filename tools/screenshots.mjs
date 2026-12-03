#!/usr/bin/env node
// 用無視窗（headless）的 Edge 替打包好的 dist/實驗室懸案.html 截圖，檢查手機寬度的畫面。
// 每張圖用獨立的暫存設定檔，不會碰到平常使用的瀏覽器，也不會共用進度。
// 依使用者的規定，請在隱藏桌面上執行：
//   powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\ASUS\.claude\tools\run-hidden-desktop.ps1 -Cwd "<專案資料夾>" -TimeoutSec 180 -Command "node tools/screenshots.mjs > test-output\shots.log 2>&1"

// 注意：新版無視窗模式的視窗最窄是 500px，直接設 390 會截到 500px 頁面的左半邊。
// 所以每張圖都先產生一個外框頁，用寬度剛好的 <iframe> 裝遊戲，得到真正的手機寬度。

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const page = resolve(root, "dist", "實驗室懸案.html");
const outDir = resolve(root, "test-output", "screenshots");
const BROWSERS = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
];

const SHOTS = [
  { name: "01-進入頁", query: "", hash: "#/", size: [390, 844] },
  { name: "02-案情簡報", query: "?teacher=1", hash: "#/briefing", size: [390, 1500] },
  { name: "03-證物袋", query: "?teacher=1", hash: "#/bag", size: [390, 1100] },
  { name: "04-證物一-血型紀錄", query: "?teacher=1", hash: "#/bag/X1", size: [390, 844] },
  { name: "05-證物二-篩檢與訪談", query: "?teacher=1", hash: "#/bag/X2", size: [390, 844] },
  { name: "06-附件-護理師陳述", query: "?teacher=1", hash: "#/bag/X4", size: [390, 844] },
  { name: "07-證物袋-深色", query: "?teacher=1&theme=dark", hash: "#/bag", size: [390, 1100] },
  { name: "08-證物二-深色", query: "?teacher=1&theme=dark", hash: "#/bag/X2", size: [390, 844] },
  { name: "09-證物袋-窄螢幕320", query: "?teacher=1", hash: "#/bag", size: [320, 1100] },
  { name: "10-血型台-開始", query: "?teacher=1", hash: "#/bench/blood", size: [390, 1300] },
  { name: "11-血型台-完成", query: "?teacher=1&preset=blood", hash: "#/bench/blood", size: [390, 1700] },
  { name: "12-系譜台-開始", query: "?teacher=1", hash: "#/bench/pedigree", size: [390, 2300] },
  { name: "13-系譜台-完成", query: "?teacher=1&preset=pedigree", hash: "#/bench/pedigree", size: [390, 2300] },
  { name: "14-電泳台-點樣", query: "?teacher=1", hash: "#/bench/gel", size: [390, 1100] },
  { name: "15-電泳台-讀膠", query: "?teacher=1&gel=result", hash: "#/bench/gel", size: [390, 1900] },
  { name: "16-電泳台-完成", query: "?teacher=1&preset=gel", hash: "#/bench/gel", size: [390, 2000] },
  { name: "17-電泳台-完成-深色", query: "?teacher=1&preset=gel&theme=dark", hash: "#/bench/gel", size: [390, 2000] },
  { name: "18-證物袋-實驗台完成", query: "?teacher=1&preset=benches", hash: "#/bag", size: [390, 1100] },
  { name: "19-證物三-判讀結果", query: "?teacher=1&preset=benches", hash: "#/bag/X3", size: [390, 844] },
  { name: "20-系譜台-窄螢幕320", query: "?teacher=1&preset=pedigree", hash: "#/bench/pedigree", size: [320, 2300] },
  { name: "21-法庭-空白", query: "?teacher=1&preset=benches", hash: "#/court", size: [390, 2300] },
  { name: "22-法庭-正確報告", query: "?teacher=1&preset=report", hash: "#/court", size: [390, 2300] },
  { name: "23-法庭-退回", query: "?teacher=1&preset=rejected", hash: "#/court", size: [390, 2500] },
  { name: "24-法庭-結案", query: "?teacher=1&preset=closed", hash: "#/court", size: [390, 2300] },
  { name: "25-法庭-退回-深色", query: "?teacher=1&preset=rejected&theme=dark", hash: "#/court", size: [390, 2500] },
  { name: "26-結案頁-有退回", query: "?teacher=1&preset=reviewed", hash: "#/closed", size: [390, 1900] },
  { name: "27-結案頁-一次結案", query: "?teacher=1&preset=closed", hash: "#/closed", size: [390, 1500] },
  { name: "28-結案頁-深色", query: "?teacher=1&preset=reviewed&theme=dark", hash: "#/closed", size: [390, 1900] },
  { name: "29-證物袋-已結案", query: "?teacher=1&preset=closed", hash: "#/bag", size: [390, 1200] },
  { name: "30-教師選單", query: "?teacher=1", hash: "#/teacher", size: [390, 2600] },
  { name: "31-第6案-簡報", query: "?teacher=1&case=case06", hash: "#/briefing", size: [390, 1300] },
  { name: "32-第6案-系譜台完成", query: "?teacher=1&case=case06&preset=pedigree", hash: "#/bench/pedigree", size: [390, 2300] },
  { name: "33-第6案-電泳台完成", query: "?teacher=1&case=case06&preset=gel", hash: "#/bench/gel", size: [390, 1900] },
  { name: "34-第8案-法庭退回", query: "?teacher=1&case=case08&preset=rejected", hash: "#/court", size: [390, 2500] },
  { name: "35-第11案-序列比對台", query: "?teacher=1&case=case11&preset=blood", hash: "#/bench/sequence", size: [390, 2000] },
  { name: "36-第11案-序列比對完成", query: "?teacher=1&case=case11&preset=sequence", hash: "#/bench/sequence", size: [390, 2400] },
  { name: "37-第11案-電泳台完成", query: "?teacher=1&case=case11&preset=gel", hash: "#/bench/gel", size: [390, 1900] },
  { name: "38-第11案-法庭退回", query: "?teacher=1&case=case11&preset=rejected", hash: "#/court", size: [390, 2500] },
  { name: "39-第16案-蠅蛆發育台", query: "?teacher=1&case=case16", hash: "#/bench/larva", size: [390, 1300] },
  { name: "40-第16案-蠅蛆發育台完成", query: "?teacher=1&case=case16&preset=larva", hash: "#/bench/larva", size: [390, 3600] },
  { name: "41-第16案-條碼比對完成", query: "?teacher=1&case=case16&preset=sequence", hash: "#/bench/sequence", size: [390, 2400] },
  { name: "42-第16案-電泳台完成", query: "?teacher=1&case=case16&preset=gel", hash: "#/bench/gel", size: [390, 1700] },
  { name: "43-第17案-法庭退回", query: "?teacher=1&case=case17&preset=rejected", hash: "#/court", size: [390, 2600] },
  { name: "44-第17案-結案", query: "?teacher=1&case=case17&preset=closed", hash: "#/closed", size: [390, 1800] },
];

const browser = BROWSERS.find((b) => existsSync(b));
if (!browser) {
  console.error("找不到 Edge 或 Chrome");
  process.exit(1);
}
if (!existsSync(page)) {
  console.error("找不到 dist/實驗室懸案.html，請先執行 npm run build");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

let failed = 0;
for (const s of SHOTS) {
  const profile = mkdtempSync(join(tmpdir(), "lab-mystery-shot-"));
  const out = join(outDir, `${s.name}.png`);
  const [w, hgt] = s.size;
  const frame = join(profile, "frame.html");
  writeFileSync(frame, `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:#9aa39c}iframe{display:block;border:0;width:${w}px;height:${hgt}px;background:#fff}</style>` +
    `<iframe src="${pathToFileURL(page).href + s.query + s.hash}"></iframe>`, "utf8");
  const url = pathToFileURL(frame).href;
  const r = spawnSync(browser, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    `--user-data-dir=${profile}`,
    `--window-size=${Math.max(w, 500)},${hgt}`,
    "--allow-file-access-from-files",
    "--virtual-time-budget=4000",
    `--screenshot=${out}`,
    url,
  ], { encoding: "utf8", timeout: 60000 });
  rmSync(profile, { recursive: true, force: true });
  const ok = existsSync(out) && statSync(out).size > 1000;
  if (!ok) failed++;
  console.log(`${ok ? "OK  " : "FAIL"} ${s.name}${ok ? "" : `（結束碼 ${r.status}）${r.stderr?.slice(0, 300) ?? ""}`}`);
}
console.log(failed ? `${failed} 張失敗` : `全部 ${SHOTS.length} 張完成：${outDir}`);
process.exit(failed ? 1 : 0);
