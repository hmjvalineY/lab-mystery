#!/usr/bin/env node
// 產生教師用的「全部案件總覽（含答案）」：cases/全部案件總覽.md
// 用法：npm run overview（改了案件之後重新產生；tests/overview.test.mjs 會檢查是否最新）

import { writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadAllCases } from "./build-web.mjs";
import { STAGE_INFO } from "./summarize-records.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const OVERVIEW_PATH = resolve(root, "cases/全部案件總覽.md");

const strip = (t) => t.replace(/\*\*/g, "");

/** 由案件資料組出總覽的 Markdown。 */
export function renderOverview(index, cases) {
  const out = [];
  const p = (...l) => out.push(...l);
  const list = index.cases;
  const byType = (t) => list.filter((e) => e.type === t);
  p(
    "# 全部案件總覽（教師用，含答案）",
    "",
    "> **自動產生，請勿直接修改。** 改案件後執行 `npm run overview` 重新產生。",
    "> 這份文件有正解，**不要給學生看**。",
    "",
    `共 ${list.length} 案：${Object.entries(index.types).map(([t, name]) => `${t} ${name} ${byType(t).length} 案`).join("、")}。`,
    "",
    "## 分配方式",
    "",
    "- **自動分配**：學生在進入頁輸入組別代碼，系統依代碼固定分到一案（同一個代碼每次都拿到同一案）。",
    "- **老師指定**：網址加 `?teacher=1`，在證物袋的「教師選單 → 分配案件與學生網址」選案件範圍（A／B／C 類）、或逐組指定案件，產生學生網址。",
    "- **全班同一案**：網址加 `?case=case05` 這類參數。",
    "- 換一輪分配：在教師選單把「輪次」改成別的數字，同一組代碼會分到不同的案件。",
    "",
    "## 一覽",
    "",
    "| 案號 | 類型 | 案名 | 實驗台 | 正解 | 各證據強度 |",
    "|---|---|---|---|---|---|",
  );
  for (const e of list) {
    const c = cases[e.id];
    const order = c.benchOrder ?? ["blood", "pedigree", "gel"];
    const sol = Object.entries(c.solution).map(([k, v]) => `${k} → ${v}`).join("；");
    const st = c.reasoning.evidence.map((ev) => `${ev.name.replace(/：.*/, "")}：${c.reasoning.strengths[ev.expectStrength]}`).join("<br>");
    p(`| ${String(e.no).padStart(2, "0")} | ${e.type} ${index.types[e.type]} | ${e.title} | ${order.map((b) => STAGE_INFO[b]?.[0] ?? b).join("、")} | ${sol} | ${st} |`);
  }
  for (const [t, name] of Object.entries(index.types)) {
    p("", `## ${t} 類：${name}`);
    for (const e of byType(t)) {
      const c = cases[e.id];
      p("", `### 第 ${e.no} 案　${e.title}（${e.id}）`, "");
      p(`**案情**：${strip(c.story.opening.slice(0, -1).join(""))}`, "");
      p(`**正解**：${Object.entries(c.solution).map(([k, v]) => `${k} → **${v}**`).join("；")}`, "");
      p("| 證物 | 正確強度 | 主卡（正解推論） | 誘答涉及的迷思 |", "|---|---|---|---|");
      for (const ev of c.reasoning.evidence) {
        const key = ev.inferences.find((x) => x.kind === "key");
        const traps = [...new Set([...ev.principles, ...ev.inferences].filter((x) => x.kind === "trap").map((x) => x.misconception))];
        p(`| ${ev.name} | ${c.reasoning.strengths[ev.expectStrength]} | ${key.text} | ${traps.join("、")} |`);
      }
      const demo = c.reasoning.demoTrap;
      if (demo) {
        const ev = c.reasoning.evidence.find((x) => x.inferences.some((i) => i.id === demo.inference));
        const tr = ev.inferences.find((i) => i.id === demo.inference);
        p("", `**最常見的陷阱**（教師預設進度「被主陷阱退回」）：${tr.text}（${tr.misconception}）`);
      }
      p("", `推論卡與法官語句全文：[${e.dir}/推論卡庫.md](${e.dir}/推論卡庫.md)`);
    }
  }
  p("");
  return out.join("\n");
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const { index, cases } = loadAllCases(resolve(root, "cases"));
  writeFileSync(OVERVIEW_PATH, renderOverview(index, cases));
  console.log(`已產生 ${OVERVIEW_PATH}`);
}
