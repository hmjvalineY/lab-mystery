#!/usr/bin/env node
// 彙整全班的作答紀錄（學生在結案頁下載的 JSON）。
// 用法：npm run summarize -- <放紀錄的資料夾>
//   會在該資料夾裡建立「彙整結果」資料夾，產生兩個 CSV（Excel 可直接開）：
//   各組摘要.csv：每組送審幾次、退回幾次、花多久、各實驗台嘗試次數、踩到哪些漏洞
//   漏洞統計.csv：每個漏洞有幾組踩到、共退回幾次，對應的迷思編號、標題與類型（A–H）
// 規則：同一組有多份紀錄時，取「匯出時間最晚」的一份；教師測試的紀錄預設略過（加 --include-teacher 可納入）。
// 作答紀錄格式（schema lab-mystery/record@1）由 web/record.mjs 的 buildRecord 產生。

import { readFileSync, readdirSync, mkdirSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { RECORD_SCHEMA, holeDetail, ruleLabel } from "../web/record.mjs";
import { parseHandbook } from "../lib/handbook.mjs";

const here = dirname(fileURLToPath(import.meta.url));

/** 各階段（對應 web/record.mjs 的 stageMinutes）與規格書第 3 節的建議時間。 */
export const STAGES = [
  ["reading", "看簡報與證物", 5],
  ["blood", "血型台", 8],
  ["pedigree", "系譜台", 8],
  ["gel", "電泳台", 8],
  ["court", "法庭", 12],
];

/**
 * @param {object[]} records 讀進來的紀錄（可含來源檔名 __file）
 * @param {object} C 案件資料
 * @param {Map} handbook 迷思手冊條目（parseHandbook().entries）
 * @param {{ includeTeacher?: boolean }} [opts]
 */
export function summarize(records, C, handbook, opts = {}) {
  const warnings = [];
  const latest = new Map();
  for (const r of records) {
    const src = r.__file ?? "（未知檔案）";
    if (r.schema !== RECORD_SCHEMA) {
      warnings.push(`${src}：不是作答紀錄（schema=${r.schema ?? "無"}），略過`);
      continue;
    }
    if (r.caseId !== C.id) {
      warnings.push(`${src}：是另一個案件（${r.caseId}）的紀錄，略過`);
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
      const h = holes.get(x.hole) ?? { hole: x.hole, groups: 0, total: 0, misconception: x.misconception ?? null };
      h.groups++;
      h.total += x.count;
      holes.set(x.hole, h);
    }
  }
  const holeRows = [...holes.values()].sort((a, b) => b.groups - a.groups || b.total - a.total).map((h) => {
    const d = holeDetail(C, h.hole);
    const m = h.misconception ? handbook.get(h.misconception) : null;
    return {
      ...h,
      rule: ruleLabel(h.hole),
      where: d.where,
      wrote: d.wrote ?? "",
      misconceptionTitle: m?.title ?? "",
      misconceptionType: m ? `${m.code} ${m.typeName}` : "",
    };
  });

  const typeCount = {};
  for (const h of holeRows) if (h.misconceptionType) typeCount[h.misconceptionType] = (typeCount[h.misconceptionType] ?? 0) + h.groups;

  const closed = groups.filter((g) => g.court?.closed);
  const mins = closed.map((g) => g.minutes).filter((m) => typeof m === "number");
  const stats = {
    groups: groups.length,
    closed: closed.length,
    firstTry: closed.filter((g) => g.summary.rejections === 0).length,
    medianMinutes: mins.length ? median(mins) : null,
    medianSubmissions: closed.length ? median(closed.map((g) => g.summary.submissions)) : null,
  };
  // 各階段時間的中位數（只算有完成該階段的組）
  const stageMedians = Object.fromEntries(STAGES.map(([k]) => {
    const xs = groups.map((g) => g.stageMinutes?.[k]).filter((x) => typeof x === "number");
    return [k, xs.length ? { median: median(xs), n: xs.length } : null];
  }));
  return { groups, holeRows, typeCount, stats, stageMedians, warnings };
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

export function groupsCsv(result) {
  return toCsv(
    ["組別", "已結案", "送審次數", "退回次數", "辦案分鐘", ...STAGES.map(([, label]) => `${label}（分）`),
      "血型台判讀次數", "系譜台檢查次數（狀態／帶因）", "電泳台嘗試（電極／時間／讀膠）", "電泳直接看結果", "踩到的漏洞"],
    result.groups.map((g) => {
      const b = g.benches ?? {};
      const blood = b.blood?.attempts ? Object.values(b.blood.attempts).reduce((x, y) => x + y, 0) : "";
      const ped = b.pedigree?.attempts ? `${b.pedigree.attempts.status ?? 0}／${b.pedigree.attempts.carrier ?? 0}` : "";
      const gel = b.gel?.attempts ? `${b.gel.attempts.electrode ?? 0}／${b.gel.attempts.time ?? 0}／${b.gel.attempts.read ?? 0}` : "";
      return [g.group, g.court?.closed ? "是" : "否", g.summary.submissions, g.summary.rejections, g.minutes ?? "",
        ...STAGES.map(([k]) => g.stageMinutes?.[k] ?? ""), blood, ped, gel,
        b.gel?.skipped ? "是" : "", (g.summary.holes ?? []).map((x) => `${x.hole}×${x.count}`).join(" ")];
    }),
  );
}

export function holesCsv(result) {
  return toCsv(
    ["漏洞編號", "類型", "位置", "學生寫的內容", "踩到的組數", "退回總次數", "迷思編號", "迷思", "迷思類型"],
    result.holeRows.map((h) => [h.hole, h.rule, h.where, h.wrote, h.groups, h.total, h.misconception ?? "", h.misconceptionTitle, h.misconceptionType]),
  );
}

export function formatReport(result) {
  const s = result.stats;
  const out = [];
  out.push(`=== 全班作答紀錄彙整：${s.groups} 組 ===`, "");
  out.push(`已結案 ${s.closed} 組，其中第一次送審就結案 ${s.firstTry} 組`);
  if (s.medianMinutes != null) out.push(`結案組的辦案時間中位數：約 ${s.medianMinutes} 分鐘`);
  if (s.medianSubmissions != null) out.push(`結案組的送審次數中位數：${s.medianSubmissions} 次`);
  if (Object.values(result.stageMedians ?? {}).some(Boolean)) {
    out.push("", "【各階段時間（中位數）／建議】");
    for (const [k, label, plan] of STAGES) {
      const m = result.stageMedians[k];
      out.push(`  ${label}：${m ? `${m.median} 分鐘（${m.n} 組）` : "—"}／建議 ${plan} 分鐘${m && m.median > plan * 1.5 ? "　⚠ 明顯超時" : ""}`);
    }
  }
  if (result.groups.length <= 3) {
    out.push("", "【各組時間】");
    for (const g of result.groups) {
      out.push(`  ${g.group}：共 ${g.minutes ?? "—"} 分鐘｜${STAGES.map(([k, label]) => `${label} ${g.stageMinutes?.[k] ?? "—"}`).join("、")}`);
    }
  }
  out.push("", "【最常見的漏洞】");
  if (!result.holeRows.length) out.push("  （沒有任何退回）");
  for (const h of result.holeRows.slice(0, 8)) {
    out.push(`  ${h.groups} 組／${h.total} 次　${h.rule}｜${h.where}${h.wrote ? `｜「${h.wrote}」` : ""}${h.misconception ? `　→ ${h.misconception} ${h.misconceptionTitle}` : ""}`);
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
  const casePath = resolve(args.find((a) => a.startsWith("--case="))?.slice(7) ?? join(here, "../cases/case01/case.json"));
  const C = JSON.parse(readFileSync(casePath, "utf8"));
  const handbook = parseHandbook(readFileSync(resolve(dirname(casePath), C.misconceptionHandbook), "utf8")).entries;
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
  const result = summarize(records, C, handbook, { includeTeacher: args.includes("--include-teacher") });
  const outDir = join(abs, "彙整結果");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "各組摘要.csv"), groupsCsv(result), "utf8");
  writeFileSync(join(outDir, "漏洞統計.csv"), holesCsv(result), "utf8");
  console.log(formatReport(result));
  console.log(`\n已寫入 ${basename(abs)}/彙整結果/各組摘要.csv、漏洞統計.csv（讀了 ${files.length} 個檔案）`);
}
