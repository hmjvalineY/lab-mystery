// 法官規則引擎的測試（工作清單 B3）
// 1. 跑完 judge-scenarios.json 的每個作答情境
// 2. 自動產生情境，確認每一張誘答卡、瑕疵卡、正解卡、每一句強度語句都走得到
// 3. 提示升級、教師關閉升級、漏洞次數紀錄

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { judge, recordRejection, submissionFromScenario, indexCase, RULES } from "../lib/judge.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const c = JSON.parse(readFileSync(resolve(here, "../cases/case01/case.json"), "utf8"));
const { scenarios } = JSON.parse(readFileSync(resolve(here, "../cases/case01/judge-scenarios.json"), "utf8"));
const { byId, evidence } = indexCase(c);
const evOf = (id) => evidence.find((e) => e.id === id);

/** 某個漏洞第 level 段應該出現的語句。 */
function expectedLine(result, level = 1) {
  const [kind, id] = result.hole.split(":");
  switch (kind) {
    case "missing":
      return evOf(id).judge.missing[level - 1];
    case "trap":
      return byId.get(id).item.judge[level - 1];
    case "mismatch":
      return c.judge.principleMismatch[level - 1];
    case "strength": {
      const sw = evOf(id).judge.strengthWrong;
      return (sw[result.given] ?? sw.default)[level - 1];
    }
    default:
      return c.judge[kind][level - 1];
  }
}

const MIN = [["P1-1", "I1-1"], ["P2-1", "I2-1"], ["P3-1", "I3-1"]];
const run = (sc, opts) => judge(c, submissionFromScenario(c, sc), opts);

// ---------- 1. 情境檔 ----------

test("情境檔至少 30 種，涵蓋工作清單要求的類型與每一條規則", () => {
  assert.ok(scenarios.length >= 30, `只有 ${scenarios.length} 種`);
  const groups = new Set(scenarios.map((s) => s.group));
  for (const g of ["答對但推理錯", "推理對但結論錯", "強度標錯", "漏掉證物", "瑕疵"]) {
    assert.ok(groups.has(g), `缺少「${g}」`);
  }
  assert.ok(scenarios.some((s) => s.name.includes("只有瑕疵卡")), "缺少「只有瑕疵卡」");
  const rules = new Set(scenarios.map((s) => run(s)).filter((r) => r.verdict === "reject").map((r) => r.rule));
  for (const n of Object.values(RULES)) assert.ok(rules.has(n), `沒有情境走到規則 ${n}`);
});

for (const sc of scenarios) {
  test(`情境〔${sc.group}〕${sc.name}`, () => {
    const r = run(sc);
    assert.equal(r.verdict, sc.expect.verdict, JSON.stringify(r));
    if (r.verdict === "reject") {
      assert.equal(r.hole, sc.expect.hole);
      assert.equal(r.level, 1);
      assert.equal(r.line, expectedLine(r, 1));
      assert.ok(r.line, "退回時一定要有法官語句");
      if (sc.expect.misconception) assert.equal(r.misconception, sc.expect.misconception);
      if (sc.expect.lineFrom) {
        const key = sc.expect.lineFrom.split(".")[1];
        assert.equal(r.line, evOf(r.evidence).judge.strengthWrong[key][0]);
      }
    }
    if (r.verdict === "close") {
      assert.deepEqual(r.annotations.map((a) => a.id), sc.expect.annotations);
      assert.equal(r.closing, c.judge.closing);
      for (const a of r.annotations) assert.match(a.note, /^本庭附註/);
    }
    if (r.verdict === "invalid") assert.ok(r.problems.length > 0);
  });
}

// ---------- 2. 自動產生：每張卡、每句語句都走得到 ----------

test("每一張誘答卡都會被抓到，並給出它自己的第一段語句", () => {
  for (const ev of evidence) {
    const i = evidence.indexOf(ev);
    const okP = ev.principles.find((p) => p.kind === "ok").id;
    const key = ev.inferences.find((x) => x.kind === "key");
    for (const t of [...ev.principles, ...ev.inferences].filter((x) => x.kind === "trap")) {
      const card = ev.principles.includes(t) ? [t.id, key.id] : [okP, t.id];
      const cards = MIN.map((k, j) => (j === i ? card : k));
      const r = run({ cards });
      assert.equal(r.verdict, "reject", t.id);
      assert.equal(r.hole, `trap:${t.id}`);
      assert.equal(r.line, t.judge[0]);
      assert.equal(r.misconception, t.misconception);
    }
  }
});

test("每張正解卡搭它可接受的每個原理，加進最小正解後都能結案", () => {
  for (const ev of evidence) {
    for (const inf of ev.inferences.filter((x) => x.kind === "key" || x.kind === "support")) {
      for (const p of inf.needsAnyOf) {
        const r = run({ cards: [...MIN, [p, inf.id]] });
        assert.equal(r.verdict, "close", `${p} + ${inf.id}：${JSON.stringify(r)}`);
      }
    }
  }
});

test("每張正解卡搭「不在可接受清單」的正確原理，都會被判原理接不上", () => {
  for (const ev of evidence) {
    const okPs = ev.principles.filter((p) => p.kind === "ok").map((p) => p.id);
    for (const inf of ev.inferences.filter((x) => x.kind === "key" || x.kind === "support")) {
      for (const p of okPs.filter((id) => !inf.needsAnyOf.includes(id))) {
        const r = run({ cards: [...MIN, [p, inf.id]] });
        assert.equal(r.hole, `mismatch:${inf.id}`, `${p} + ${inf.id}`);
      }
    }
  }
});

test("每張瑕疵卡都會結案，並在判決書附註", () => {
  for (const ev of evidence) {
    const key = ev.inferences.find((x) => x.kind === "key");
    for (const f of [...ev.principles, ...ev.inferences].filter((x) => x.kind === "flaw")) {
      const extra = ev.principles.includes(f) ? [f.id, key.id] : [f.needsAnyOf[0], f.id];
      const r = run({ cards: [...MIN, extra] });
      assert.equal(r.verdict, "close", f.id);
      assert.deepEqual(r.annotations.map((a) => a.id), [f.id]);
      assert.equal(r.annotations[0].note, f.note);
    }
  }
});

test("每一項證物選錯每一種強度，都會拿到對應的語句", () => {
  for (const ev of evidence) {
    for (const s of Object.keys(c.reasoning.strengths).filter((s) => s !== ev.expectStrength)) {
      const r = run({ cards: MIN, strengths: { [ev.id]: s } });
      assert.equal(r.hole, `strength:${ev.id}`);
      const lines = ev.judge.strengthWrong[s] ?? ev.judge.strengthWrong.default;
      assert.equal(r.line, lines[0], `${ev.id} 選 ${s}`);
    }
  }
});

test("每一項證物漏掉時，都會拿到該證物的「未表態」語句", () => {
  for (const ev of evidence) {
    const r = run({ cards: MIN.filter((_, j) => j !== evidence.indexOf(ev)) });
    assert.equal(r.hole, `missing:${ev.id}`);
    assert.equal(r.line, ev.judge.missing[0]);
  }
});

test("每一種結論錯法都退回（四種組合裡只有正解能結案）", () => {
  const fams = Object.keys(c.families);
  let closes = 0;
  for (const a of fams) {
    for (const b of fams) {
      const r = run({ cards: MIN, conclusion: { 嬰兒甲: a, 嬰兒乙: b } });
      if (r.verdict === "close") {
        closes++;
        assert.deepEqual({ 嬰兒甲: a, 嬰兒乙: b }, c.solution);
      } else assert.equal(r.hole, "wrongConclusion");
    }
  }
  assert.equal(closes, 1);
});

// ---------- 3. 提示升級 ----------

test("同一個漏洞連續退回：第 1、2、3 次依序升級，第 4 次起維持第 3 段", () => {
  const sc = { cards: [["P1-1", "I1-1"], ["P2-4", "T2-1"], ["P3-1", "I3-1"]] };
  const t = byId.get("T2-1").item;
  let history = {};
  const levels = [];
  for (let n = 0; n < 4; n++) {
    const r = run(sc, { history });
    levels.push(r.level);
    assert.equal(r.line, t.judge[Math.min(n, 2)]);
    history = recordRejection(history, r);
  }
  assert.deepEqual(levels, [1, 2, 3, 3]);
  assert.equal(history["trap:T2-1"], 4);
});

test("不同的漏洞各自計算次數", () => {
  let history = {};
  history = recordRejection(history, run({ cards: [["P1-1", "T1-1"], ...MIN.slice(1)] }));
  history = recordRejection(history, run({ cards: [["P1-1", "T1-1"], ...MIN.slice(1)] }));
  const r = run({ cards: [["P1-1", "T1-2"], ...MIN.slice(1)] }, { history });
  assert.equal(r.hole, "trap:T1-2");
  assert.equal(r.level, 1);
  const r2 = run({ cards: [["P1-1", "T1-1"], ...MIN.slice(1)] }, { history });
  assert.equal(r2.level, 3);
});

test("強度錯算同一個漏洞：先選「確認」、再改選「排除」，第二次給「排除」的第 2 段", () => {
  let history = {};
  const r1 = run({ cards: MIN, strengths: { E2: "confirm" } }, { history });
  history = recordRejection(history, r1);
  const r2 = run({ cards: MIN, strengths: { E2: "exclude" } }, { history });
  assert.equal(r2.hole, "strength:E2");
  assert.equal(r2.level, 2);
  assert.equal(r2.line, evOf("E2").judge.strengthWrong.exclude[1]);
});

test("教師關閉提示升級：永遠給第 1 段，但次數照樣記錄", () => {
  const sc = { cards: [["P1-1", "I1-1"], ["P2-4", "T2-1"], ["P3-1", "I3-1"]] };
  let history = {};
  for (let n = 0; n < 3; n++) {
    const r = run(sc, { history, escalate: false });
    assert.equal(r.level, 1);
    history = recordRejection(history, r);
  }
  assert.equal(history["trap:T2-1"], 3);
});

test("recordRejection 不改原本的物件；結案不增加次數", () => {
  const h0 = Object.freeze({ "trap:T1-1": 1 });
  const h1 = recordRejection(h0, run({ cards: [["P1-1", "T1-1"], ...MIN.slice(1)] }));
  assert.equal(h1["trap:T1-1"], 2);
  assert.equal(h0["trap:T1-1"], 1);
  const h2 = recordRejection(h1, run({ cards: MIN }));
  assert.deepEqual(h2, h1);
});

test("修正後結案：先踩主陷阱被退回，改成正解就結案", () => {
  let history = {};
  const r1 = run({ cards: [["P1-1", "I1-1"], ["P2-4", "T2-1"], ["P3-1", "I3-1"]], conclusion: { 嬰兒甲: "林家", 嬰兒乙: "陳家" } }, { history });
  assert.equal(r1.verdict, "reject");
  history = recordRejection(history, r1);
  const r2 = run({ cards: MIN }, { history });
  assert.equal(r2.verdict, "close");
});
