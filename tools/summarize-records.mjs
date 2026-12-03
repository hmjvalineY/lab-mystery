#!/usr/bin/env node
// 彙整全班的作答紀錄（學生在結案頁下載的 JSON）。各組可能拿到不同的案件，一起彙整。
// 用法：npm run summarize -- <放紀錄的資料夾>
//   會在該資料夾裡建立「彙整結果」資料夾，產生兩個 CSV（Excel 可直接開）：
//   各組摘要.csv：每組的案件、送審幾次、退回幾次、花多久、各階段時間、各實驗台嘗試次數、踩到哪些漏洞
//   漏洞統計.csv：每個漏洞（依案件）有幾組踩到、共退回幾次，對應的迷思編號、標題與類型（A–H）
// 規則：同一組有多份紀錄時，取「匯出時間最晚」的一份；教師測試的紀錄預設略過（加 --include-teacher 可納入）。
// 作答紀錄格式（schema lab-mystery/record@1）由 web/record.mjs 的 buildRecord 產生。

import { readFileSync, readdirSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { RECORD_SCHEMA, holeDetail, ruleLabel } from "../web/record.mjs";
import { parseHandbook } from "../lib/handbook.mjs";
import { loadAllCases } from "./build-web.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** 各階段（對應 web/record.mjs 的 stageMinutes）的名稱與建議時間（分鐘）。 */
export const STAGE_INFO = {
  reading: ["看簡報與證物", 5],
  blood: ["血型台", 8],
  pedigree: ["系譜台", 8],
  gel: ["電泳台", 8],
  sequence: ["序列比對台", 8],
  larva: ["蠅蛆發育台", 8],
  court: ["法庭", 12],
};
const STAGE_ORDER = Object.keys(STAGE_INFO);

/** 這批紀錄出現過的階段（依固定順序）。 */
export function stagesOf(groups) {
  const seen = new Set(groups.flatMap((g) => Object.keys(g.stageMinutes ?? {})));
  return [...STAGE_ORDER.filter((k) => seen.has(k)), ...[...seen].filter((k) => !STAGE_INFO[k])];
}
const stageLabel = (k) => STAGE_INFO[k]?.[0] ?? k;

/**
 * @param {object[]} records 讀進來的紀錄（可含來源檔名 __file）
 * @param {Record<string, object>} cases 案件資料 { caseId: case.json }
 * @param {Map} handbook 迷思手冊條目（parseHandbook().entries）
 * @param {{ includeTeacher?: boolean }} [opts]
 */
export function summarize(records, cases, handbook, opts = {}) {
  const warnings = [];
  const latest = new Map();
  for (const r of records) {
    const src = r.__file ?? "（未知檔案）";
    if (r.schema !== RECORD_SCHEMA) {
      warnings.push(`${src}：不是作答紀錄（schema=${r.schema ?? "無"}），略過`);
      continue;
    }
    const C = cases[r.caseId];
    if (!C) {
      warnings.push(`${src}：案件 ${r.caseId} 不在目前的案件清單裡，略過`);
      continue;
    }
    if (r.teacherTest && !opts.includeTeacher) {
      warnings.push(`${src}：教師測試紀錄，略過`);
      continue;
    }
    if (r.caseVersion !== C.version) warnings.push(`${src}：案件版本 ${r.caseVersion} 和目前的 ${C.version} 不同，漏洞說明可能對不上`);
    const prev = latest.get(r.group);
    if (prev) warnings.push(`組別 ${r.group} 有多份紀錄，取匯出時間最晚的一份`);
    if (!prev || String(r.exportedAt) > String(prev.exportedAt)) latest.set(r.group, r);
  }

  const groups = [...latest.values()].sort((a, b) => String(a.group).localeCompare(String(b.group), "zh-Hant", { numeric: true }));
  const holes = new Map();
  for (const g of groups) {
    for (const x of g.summary?.holes ?? []) {
      const key = `${g.caseId}|${x.hole}`;
      const h = holes.get(key) ?? { caseId: g.caseId, hole: x.hole, groups: 0, total: 0, misconception: x.misconception ?? null };
      h.groups++;
      h.total += x.count;
      holes.set(key, h);
    }
  }
  const holeRows = [...holes.values()].sort((a, b) => b.groups - a.groups || b.total - a.total).map((h) => {
    const d = holeDetail(cases[h.caseId], h.hole);
    const m = h.misconception ? handbook.get(h.misconception) : null;
    return {
      ...h,
      caseTitle: cases[h.caseId].title,
      rule: ruleLabel(h.hole),
      where: d.where,
      wrote: d.wrote ?? "",
      misconceptionTitle: m?.title ?? "",
      misconceptionType: m ? `${m.code} ${m.typeName}` : "",
    };
  });

  const typeCount = {};
  for (const h of holeRows) if (h.misconceptionType) typeCount[h.misconceptionType] = (typeCount[h.misconceptionType] ?? 0) + h.groups;
  const misconceptionCount = {};
  for (const h of holeRows) if (h.misconception) misconceptionCount[h.misconception] = (misconceptionCount[h.misconception] ?? 0) + h.groups;

  const closed = groups.filter((g) => g.court?.closed);
  const mins = closed.map((g) => g.minutes).filter((m) => typeof m === "number");
  const stats = {
    groups: groups.length,
    closed: closed.length,
    firstTry: closed.filter((g) => g.summary.rejections === 0).length,
    medianMinutes: mins.length ? median(mins) : null,
    medianSubmissions: closed.length ? median(closed.map((g) => g.summary.submissions)) : null,
  };
  const caseCount = {};
  for (const g of groups) caseCount[g.caseId] = (caseCount[g.caseId] ?? 0) + 1;
  // 各階段時間的中位數（只算有完成該階段的組）
  const stages = stagesOf(groups);
  const stageMedians = Object.fromEntries(stages.map((k) => {
    const xs = groups.map((g) => g.stageMinutes?.[k]).filter((x) => typeof x === "number");
    return [k, xs.length ? { median: median(xs), n: xs.length } : null];
  }));
  return { groups, cases, holeRows, typeCount, misconceptionCount, stats, stages, stageMedians, caseCount, warnings };
}

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const cell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
/** 產生 Excel 能正確顯示中文的 CSV（UTF-8 BOM、CRLF）。 */
export function toCsv(header, rows) {
  return "﻿" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** 各實驗台的嘗試次數，寫成一格：「血型台 3；系譜台 2／1；…」 */
function attemptsText(benches) {
  return Object.entries(benches ?? {}).filter(([, b]) => b?.attempts).map(([id, b]) => {
    const a = b.attempts;
    const v = typeof a === "object" ? Object.values(a).map((x) => x ?? 0).join("／") : a;
    return `${stageLabel(id)} ${v}`;
  }).join("；");
}

export function groupsCsv(result) {
  return toCsv(
    ["組別", "案件", "案件名稱", "已結案", "送審次數", "退回次數", "辦案分鐘", ...result.stages.map((k) => `${stageLabel(k)}（分）`),
      "各實驗台嘗試次數", "電泳直接看結果", "踩到的漏洞"],
    result.groups.map((g) => [
      g.group, g.caseId, result.cases[g.caseId]?.title ?? "", g.court?.closed ? "是" : "否", g.summary.submissions, g.summary.rejections, g.minutes ?? "",
      ...result.stages.map((k) => g.stageMinutes?.[k] ?? ""), attemptsText(g.benches),
      g.benches?.gel?.skipped ? "是" : "", (g.summary.holes ?? []).map((x) => `${x.hole}×${x.count}`).join(" "),
    ]),
  );
}

export function holesCsv(result) {
  return toCsv(
    ["案件", "案件名稱", "漏洞編號", "類型", "位置", "學生寫的內容", "踩到的組數", "退回總次數", "迷思編號", "迷思", "迷思類型"],
    result.holeRows.map((h) => [h.caseId, h.caseTitle, h.hole, h.rule, h.where, h.wrote, h.groups, h.total, h.misconception ?? "", h.misconceptionTitle, h.misconceptionType]),
  );
}

export function formatReport(result) {
  const s = result.stats;
  const out = [];
  out.push(`=== 全班作答紀錄彙整：${s.groups} 組、${Object.keys(result.caseCount).length} 個案件 ===`, "");
  out.push(`已結案 ${s.closed} 組，其中第一次送審就結案 ${s.firstTry} 組`);
  if (s.medianMinutes != null) out.push(`結案組的辦案時間中位數：約 ${s.medianMinutes} 分鐘`);
  if (s.medianSubmissions != null) out.push(`結案組的送審次數中位數：${s.medianSubmissions} 次`);
  if (Object.values(result.stageMedians ?? {}).some(Boolean)) {
    out.push("", "【各階段時間（中位數）／建議】");
    for (const k of result.stages) {
      const m = result.stageMedians[k];
      const plan = STAGE_INFO[k]?.[1];
      out.push(`  ${stageLabel(k)}：${m ? `${m.median} 分鐘（${m.n} 組）` : "—"}${plan ? `／建議 ${plan} 分鐘` : ""}${m && plan && m.median > plan * 1.5 ? "　⚠ 明顯超時" : ""}`);
    }
  }
  if (result.groups.length <= 3) {
    out.push("", "【各組時間】");
    for (const g of result.groups) {
      out.push(`  ${g.group}（${g.caseId}）：共 ${g.minutes ?? "—"} 分鐘｜${result.stages.map((k) => `${stageLabel(k)} ${g.stageMinutes?.[k] ?? "—"}`).join("、")}`);
    }
  }
  out.push("", "【最常見的漏洞】");
  if (!result.holeRows.length) out.push("  （沒有任何退回）");
  for (const h of result.holeRows.slice(0, 10)) {
    out.push(`  ${h.groups} 組／${h.total} 次　${h.caseId}｜${h.rule}｜${h.where}${h.wrote ? `｜「${h.wrote}」` : ""}${h.misconception ? `　→ ${h.misconception} ${h.misconceptionTitle}` : ""}`);
  }
  if (Object.keys(result.misconceptionCount).length) {
    out.push("", "【迷思（跨案件，踩到的組數）】");
    for (const [id, n] of Object.entries(result.misconceptionCount).sort((a, b) => b[1] - a[1]).slice(0, 10)) out.push(`  ${id}：${n}`);
  }
  if (Object.keys(result.typeCount).length) {
    out.push("", "【迷思類型（踩到的組數）】");
    for (const [t, n] of Object.entries(result.typeCount).sort((a, b) => b[1] - a[1])) out.push(`  ${t}：${n}`);
  }
  if (result.warnings.length) {
    out.push("", "【注意】");
    for (const w of result.warnings) out.push(`  ${w}`);
  }
  return out.join("\n");
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const dir = args.find((a) => !a.startsWith("--"));
  if (!dir) {
    console.error("用法：npm run summarize -- <放作答紀錄 JSON 的資料夾>");
    process.exit(1);
  }
  const all = loadAllCases(resolve(here, "../cases"));
  const first = Object.values(all.cases)[0];
  const handbook = parseHandbook(readFileSync(resolve(here, "../cases", all.index.cases[0].dir, first.misconceptionHandbook), "utf8")).entries;
  const abs = resolve(dir);
  const files = readdirSync(abs).filter((f) => f.toLowerCase().endsWith(".json") && statSync(join(abs, f)).isFile());
  const records = [];
  for (const f of files) {
    try {
      records.push({ ...JSON.parse(readFileSync(join(abs, f), "utf8").replace(/^﻿/, "")), __file: f });
    } catch {
      records.push({ __file: f, schema: "（讀不懂的 JSON）" });
    }
  }
  const result = summarize(records, all.cases, handbook, { includeTeacher: args.includes("--include-teacher") });
  const outDir = join(abs, "彙整結果");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "各組摘要.csv"), groupsCsv(result), "utf8");
  writeFileSync(join(outDir, "漏洞統計.csv"), holesCsv(result), "utf8");
  console.log(formatReport(result));
  console.log(`\n已寫入 ${basename(abs)}/彙整結果/各組摘要.csv、漏洞統計.csv（讀了 ${files.length} 個檔案）`);
}
