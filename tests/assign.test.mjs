// 案件分配的測試：自動分配固定、可洗牌、範圍篩選；老師指定與全班同一案的優先順序。

import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeGroup, autoCase, poolCases, encodePlan, decodePlan, resolveCase, hashString } from "../web/assign.mjs";

// 假的 20 案清單：A 10 案、B 5 案、C 5 案
const index = {
  types: { A: "親子鑑定", B: "母系尋親", C: "動物案件" },
  cases: Array.from({ length: 20 }, (_, i) => ({
    id: `case${String(i + 1).padStart(2, "0")}`, no: i + 1, type: i < 10 ? "A" : i < 15 ? "B" : "C",
  })),
};
const P = (q) => new URLSearchParams(q);

test("組別代碼的寫法統一：空白、全形逗號、大小寫", () => {
  assert.equal(normalizeGroup(" 12 - 15 "), "12-15");
  assert.equal(normalizeGroup("3，8"), "3,8");
  assert.equal(normalizeGroup("t1"), "T1");
});

test("自動分配：同一組永遠同一案；寫法不同也一樣", () => {
  const a = resolveCase("12-15", index, P(""));
  assert.equal(a.source, "auto");
  assert.equal(resolveCase(" 12-15 ", index, P("")).caseId, a.caseId);
  for (let i = 0; i < 5; i++) assert.equal(resolveCase("12-15", index, P("")).caseId, a.caseId);
});

test("自動分配：不同組大致平均分到各案（200 組）", () => {
  const counts = {};
  for (let i = 1; i <= 200; i++) {
    const id = resolveCase(`${i}-${i + 1}`, index, P("")).caseId;
    counts[id] = (counts[id] ?? 0) + 1;
  }
  assert.equal(Object.keys(counts).length, 20, "每一案都要有人分到");
  assert.ok(Math.max(...Object.values(counts)) <= 25, JSON.stringify(counts));
});

test("換上課代號會重新洗牌", () => {
  const groups = Array.from({ length: 30 }, (_, i) => `G${i}`);
  const a = groups.map((g) => resolveCase(g, index, P("round=甲班")).caseId);
  const b = groups.map((g) => resolveCase(g, index, P("round=乙班")).caseId);
  assert.ok(a.filter((x, i) => x !== b[i]).length > 20);
});

test("案件範圍：類型、案號、範圍；寫錯時退回全部", () => {
  assert.deepEqual(poolCases(index, "B").map((c) => c.no), [11, 12, 13, 14, 15]);
  assert.deepEqual(poolCases(index, "1-3,20").map((c) => c.no), [1, 2, 3, 20]);
  assert.deepEqual(poolCases(index, "A,C").length, 15);
  assert.equal(poolCases(index, "Z").length, 20);
  for (let i = 0; i < 50; i++) {
    const id = resolveCase(`x${i}`, index, P("pool=C")).caseId;
    assert.ok(Number(id.slice(4)) >= 16, id);
  }
});

test("停用的案件不會被分配", () => {
  const idx = { ...index, cases: index.cases.map((c) => (c.no === 1 ? { ...c, enabled: false } : c)) };
  for (let i = 0; i < 200; i++) assert.notEqual(resolveCase(`g${i}`, idx, P("")).caseId, "case01");
});

test("分配表編碼後可以還原，組別代碼會統一寫法", () => {
  const code = encodePlan({ round: "302-1203", pool: "A", map: { " 12-15": "case07", "t1": "case03" } });
  assert.match(code, /^[A-Za-z0-9_-]+$/, "要能直接放進網址");
  assert.deepEqual(decodePlan(code), { round: "302-1203", pool: "A", map: { "12-15": "case07", T1: "case03" } });
  assert.equal(decodePlan("亂碼!!"), null);
});

test("優先順序：老師指定 > 全班同一案 > 自動", () => {
  const plan = encodePlan({ round: "r", pool: "B", map: { "12-15": "case18" } });
  assert.deepEqual(resolveCase("12-15", index, P(`plan=${plan}&case=case02`)), { caseId: "case18", source: "plan" });
  assert.deepEqual(resolveCase("03-08", index, P(`plan=${plan}&case=case02`)), { caseId: "case02", source: "url" });
  const auto = resolveCase("03-08", index, P(`plan=${plan}`));
  assert.equal(auto.source, "auto");
  assert.ok(["case11", "case12", "case13", "case14", "case15"].includes(auto.caseId), "沒指定的組別用分配表的上課代號與範圍");
  assert.equal(auto.caseId, autoCase("03-08", poolCases(index, "B"), "r"));
});

test("指定到不存在或停用的案件時，改用其他規則", () => {
  const plan = encodePlan({ map: { "12-15": "case99" } });
  assert.equal(resolveCase("12-15", index, P(`plan=${plan}`)).source, "auto");
  assert.equal(resolveCase("12-15", index, P("case=case99")).source, "auto");
});

test("雜湊固定（換瀏覽器、換電腦都一樣）", () => {
  assert.equal(hashString("|12-15"), hashString("|12-15"));
  assert.equal(hashString("a"), 0xe40c292c);
});
