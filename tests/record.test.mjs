// 作答紀錄與全班彙整的測試：在 Node 裡模擬幾組學生送審，匯出紀錄，再彙整。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRecord, holeDetail, RECORD_SCHEMA } from "../web/record.mjs";
import { courtState, submitReport } from "../web/court.mjs";
import { summarize, groupsCsv, holesCsv } from "../tools/summarize-records.mjs";
import { parseHandbook } from "../lib/handbook.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const C = JSON.parse(readFileSync(resolve(here, "../cases/case01/case.json"), "utf8"));
const handbook = parseHandbook(readFileSync(resolve(here, "../迷思概念手冊_遺傳與鑑識篇.md"), "utf8")).entries;

const correctCards = () => C.reasoning.evidence.map((ev) => {
  const key = ev.inferences.find((i) => i.kind === "key");
  return { evidence: ev.id, principle: key.needsAnyOf[0], inference: key.id };
});
const correctStrengths = () => Object.fromEntries(C.reasoning.evidence.map((ev) => [ev.id, ev.expectStrength]));

/** 模擬一組：依序送出幾份報告，回傳匯出的紀錄。 */
function play(group, reports, { teacher = false, minutes = 25, exportedAt } = {}) {
  const P = { group, teacher, seen: {}, opened: ["X1", "X2"], startedAt: 1_000_000 };
  const ctx = { C, P, params: new URLSearchParams(), save() {} };
  const st = courtState(ctx);
  for (const rep of reports) {
    st.cards = rep.cards ?? correctCards();
    st.strengths = { ...correctStrengths(), ...(rep.strengths ?? {}) };
    st.conclusion = { ...C.solution, ...(rep.conclusion ?? {}) };
    submitReport(ctx);
  }
  if (st.closedAt) st.closedAt = P.startedAt + minutes * 60000;
  const r = buildRecord(C, P);
  if (exportedAt) r.exportedAt = exportedAt;
  return r;
}

const trapE2 = () => { const k = correctCards(); k[1] = { evidence: "E2", principle: "P2-4", inference: "T2-1" }; return k; };

test("作答紀錄：格式、組別代碼、不含姓名欄位、摘要正確", () => {
  const r = play("12-15", [{ cards: trapE2() }, { cards: trapE2() }, {}]);
  assert.equal(r.schema, RECORD_SCHEMA);
  assert.equal(r.group, "12-15");
  assert.equal(r.minutes, 25);
  assert.equal(r.court.closed, true);
  assert.deepEqual([r.summary.submissions, r.summary.rejections], [3, 2]);
  assert.deepEqual(r.summary.holes, [{ hole: "trap:T2-1", rule: "推理用了錯誤的想法", count: 2, misconception: "GF-08" }]);
  assert.deepEqual(r.summary.misconceptions, { "GF-08": 2 });
  assert.ok(!/姓名|name/i.test(JSON.stringify(Object.keys(r))));
});

test("每一種漏洞都查得到說明與「本庭提醒」", () => {
  const { scenarios } = JSON.parse(readFileSync(resolve(here, "../cases/case01/judge-scenarios.json"), "utf8"));
  const holes = new Set(scenarios.map((s) => s.expect.hole).filter(Boolean));
  for (const ev of C.reasoning.evidence) {
    for (const x of [...ev.principles, ...ev.inferences]) if (x.kind === "trap") holes.add(`trap:${x.id}`);
    for (const k of Object.keys(C.reasoning.strengths)) if (k !== ev.expectStrength) holes.add(`strength:${ev.id}`);
  }
  for (const hole of holes) {
    const d = holeDetail(C, hole, hole.startsWith("strength:") ? "confirm" : undefined);
    assert.ok(d.reminder?.startsWith("本庭提醒"), `${hole}：${d.reminder}`);
    assert.ok(d.where && !d.where.includes("已更改"), hole);
  }
  assert.match(holeDetail(C, "trap:T9-9").reminder, /找不到/);
});

test("全班彙整：取最新一份、略過教師測試與無關檔案、統計漏洞與迷思類型", () => {
  const records = [
    { ...play("12-15", [{ cards: trapE2() }], { exportedAt: "2026-11-27T01:00:00Z" }), __file: "舊.json" },
    { ...play("12-15", [{ cards: trapE2() }, { cards: trapE2() }, {}], { exportedAt: "2026-11-27T02:00:00Z" }), __file: "新.json" },
    { ...play("03-08", [{}], { minutes: 18 }), __file: "b.json" },
    { ...play("21-22", [{ strengths: { E2: "confirm" } }, {}], { minutes: 31 }), __file: "c.json" },
    { ...play("教師測試", [{}], { teacher: true }), __file: "t.json" },
    { schema: "something-else", __file: "x.json" },
    { ...play("09-10", [{}]), caseId: "case02", __file: "y.json" },
  ];
  const res = summarize(records, { case01: C }, handbook);
  assert.deepEqual(res.groups.map((g) => g.group), ["03-08", "12-15", "21-22"]);
  assert.equal(res.groups.find((g) => g.group === "12-15").summary.submissions, 3, "應取匯出時間最晚的那份");
  assert.deepEqual(res.stats, { groups: 3, closed: 3, firstTry: 1, medianMinutes: 25, medianSubmissions: 2 });
  const trap = res.holeRows.find((h) => h.hole === "trap:T2-1");
  assert.equal(trap.groups, 1);
  assert.equal(trap.total, 2);
  assert.match(trap.misconceptionTitle, /父親/);
  assert.equal(trap.misconceptionType, "C 過度類化型");
  assert.ok(res.holeRows.some((h) => h.hole === "strength:E2" && h.groups === 1));
  assert.equal(res.typeCount["C 過度類化型"], 1);
  assert.equal(res.warnings.length, 4, res.warnings.join("\n"));

  const g = groupsCsv(res);
  const hcsv = holesCsv(res);
  assert.ok(g.startsWith("﻿組別,"), "要有 BOM 讓 Excel 正確顯示中文");
  assert.equal(g.trim().split("\r\n").length, 4);
  assert.ok(hcsv.includes("GF-08"));
});

test("各階段時間：第一次進入到完成，未完成為 null，並出現在彙整與 CSV", () => {
  const m = 60000;
  const P = {
    group: "T1", seen: {}, opened: [], startedAt: 0,
    timeline: { briefing: 1000, bag: 2 * m, "bench/blood": 4 * m, "bench/pedigree": 11 * m, "bench/gel": 20 * m, court: 30 * m },
    benches: { blood: { done: true, doneAt: 10.5 * m }, pedigree: { done: true, doneAt: 19 * m }, gel: { done: false } },
    court: { submissions: [], closed: false },
  };
  const r = buildRecord(C, P);
  assert.deepEqual(r.stageMinutes, { reading: 4, blood: 6.5, pedigree: 8, gel: null, court: null });
  const res = summarize([{ ...r, __file: "t.json" }], { case01: C }, handbook);
  assert.deepEqual(res.stageMedians.blood, { median: 6.5, n: 1 });
  assert.equal(res.stageMedians.gel, null);
  const csv = groupsCsv(res);
  assert.ok(csv.includes("血型台（分）") && csv.includes(",6.5,"), csv.split("\r\n")[1]);
});

test("包含教師測試紀錄的選項", () => {
  const res = summarize([{ ...play("教師測試", [{}], { teacher: true }), __file: "t.json" }], { case01: C }, handbook, { includeTeacher: true });
  assert.equal(res.stats.groups, 1);
});
