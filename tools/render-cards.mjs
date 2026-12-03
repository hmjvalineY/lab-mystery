#!/usr/bin/env node
// 由 case.json 產生給老師審閱的「推論卡庫.md」。
// 用法：node tools/render-cards.mjs [cases/case01/case.json]
// 真正的資料在 case.json；審閱稿是自動產生的，改內容請改 case.json 再重跑。

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const KIND = {
  ok: "✓ 正確",
  trap: "✗ 誘答",
  flaw: "△ 瑕疵",
  key: "★ 主卡",
  support: "✓ 輔助",
};
const LEVEL = ["① 反問", "② 指出證物", "③ 正確概念"];

function conclusionLine(c) {
  const opts = (k) => (c.conclusionOptions?.[k] ?? Object.keys(c.families ?? {})).join("／");
  return Object.keys(c.solution ?? {}).map((k) => `${k}屬於〔${opts(k)}〕`).join("，");
}

export function renderCards(c) {
  const rs = c.reasoning ?? {};
  const st = rs.strengths ?? {};
  const out = [];
  const p = (...lines) => out.push(...lines);

  p(
    `# 推論卡庫與法官語句：${c.story?.subtitle ?? c.title}`,
    "",
    "> **自動產生的審閱稿，請勿直接修改。** 內容在 [case.json](case.json) 的 `reasoning` 與 `judge`；改完後執行 `npm run cards` 重新產生，再跑 `npm run check` 檢查。",
    "> 迷思編號見 [迷思概念手冊_遺傳與鑑識篇.md](../../迷思概念手冊_遺傳與鑑識篇.md)。",
    "",
    "## 學生怎麼組卡",
    "",
    "每項證物：選一個「原理」＋選一個「推論」組成一張卡（可以組好幾張），再替這項證物選一次強度。選單裡正確與誘答的選項混在一起、順序打亂。",
    "",
    "> 根據〔證物〕，因為〔原理〕，推論：〔推論〕。",
    "",
    `強度選項：${Object.values(st).map((s) => `「${s}」`).join("、")}`,
    "",
    `最後選結論：${conclusionLine(c)}。`,
    "",
    "## 法官檢查順序（遇到第一個漏洞就退回，每次只說一個）",
    "",
    "1. 每項證物都有至少一張卡（否則用該證物的「未表態」語句）",
    "2. 沒有誘答：先看推論，再看原理（用該卡自己的三段語句）",
    "3. 原理和推論接得上：推論的「需要的原理」裡要有學生選的那一個（否則用全案共用的「原理接不上」）",
    "4. 每項證物的強度正確（用該證物的「強度錯」語句）",
    "5. 至少一張「足以確認」證物的主卡（否則用「缺少確認級證據」）",
    "6. 結論正確（否則用「結論錯誤」）",
    "7. 全部成立 → 結案；瑕疵卡的附註寫在判決書上",
    "",
    "同一個漏洞被退回時，語句依序升級：第 1 次 ①，第 2 次 ②，第 3 次起 ③。",
    "",
  );

  for (const ev of rs.evidence ?? []) {
    p(`## ${ev.id}　${ev.name}`, "", `正確強度：**${st[ev.expectStrength] ?? ev.expectStrength}**`, "");

    p("### 原理選項", "", "| 編號 | 類型 | 原理 | 迷思 |", "|---|---|---|---|");
    for (const x of ev.principles ?? []) p(`| ${x.id} | ${KIND[x.kind] ?? x.kind} | ${x.text} | ${x.misconception ?? ""} |`);
    p("");

    p("### 推論選項", "", "| 編號 | 類型 | 推論 | 需要的原理 | 迷思 |", "|---|---|---|---|---|");
    for (const x of ev.inferences ?? []) {
      p(`| ${x.id} | ${KIND[x.kind] ?? x.kind} | ${x.text} | ${(x.needsAnyOf ?? []).join(" 或 ")} | ${x.misconception ?? ""} |`);
    }
    p("");

    const traps = [...(ev.principles ?? []), ...(ev.inferences ?? [])].filter((x) => x.kind === "trap");
    if (traps.length) {
      p("### 誘答卡的法官語句", "");
      for (const t of traps) {
        p(`**${t.id}**（${t.misconception}）${t.text}`, "");
        (t.judge ?? []).forEach((line, i) => p(`- ${LEVEL[i]}：${line}`));
        p("");
      }
    }

    const flaws = [...(ev.principles ?? []), ...(ev.inferences ?? [])].filter((x) => x.kind === "flaw");
    if (flaws.length) {
      p("### 瑕疵卡的判決書附註", "");
      for (const f of flaws) p(`- **${f.id}**（${f.misconception}）${f.text}`, `  - ${f.note}`);
      p("");
    }

    p("### 這項證物的共用語句", "", "**未表態**", "");
    (ev.judge?.missing ?? []).forEach((line, i) => p(`- ${LEVEL[i]}：${line}`));
    p("");
    for (const [k, lines] of Object.entries(ev.judge?.strengthWrong ?? {})) {
      const label = k === "default" ? "其他錯誤強度" : `選了「${st[k] ?? k}」`;
      p(`**強度錯：${label}**`, "");
      lines.forEach((line, i) => p(`- ${LEVEL[i]}：${line}`));
      p("");
    }
  }

  const jg = c.judge ?? {};
  p("## 全案共用語句", "");
  const blocks = [
    ["principleMismatch", "原理和推論接不上"],
    ["noConfirm", "缺少確認級證據"],
    ["wrongConclusion", "結論錯誤"],
  ];
  for (const [k, label] of blocks) {
    p(`**${label}**`, "");
    (jg[k] ?? []).forEach((line, i) => p(`- ${LEVEL[i]}：${line}`));
    p("");
  }
  p("**結案**", "", `- ${jg.closing ?? ""}`, "");
  return out.join("\n");
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  // 不給路徑：替案件清單裡的每一案產生
  const here = dirname(fileURLToPath(import.meta.url));
  const casesDir = resolve(here, "../cases");
  const paths = process.argv[2]
    ? [resolve(process.argv[2])]
    : JSON.parse(readFileSync(resolve(casesDir, "index.json"), "utf8")).cases.map((m) => resolve(casesDir, m.dir, "case.json"));
  for (const casePath of paths) {
    const c = JSON.parse(readFileSync(casePath, "utf8"));
    if (!c.cardsDoc) {
      console.error(`${casePath}：case.json 沒有設定 cardsDoc`);
      process.exitCode = 1;
      continue;
    }
    const target = resolve(dirname(casePath), c.cardsDoc);
    writeFileSync(target, renderCards(c), "utf8");
    console.log(`已產生 ${target}`);
  }
}
