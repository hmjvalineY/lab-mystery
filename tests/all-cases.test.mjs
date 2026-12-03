// 全部案件的測試：
// 1. 每一案都通過一致性檢查（不能有警告）
// 2. 每一案的作答情境，法官引擎的判定都符合預期；退回時給的是該漏洞的第一段語句
// 3. 每一案的每張誘答卡、瑕疵卡、錯誤強度都走得到
// 4. 產生器產生的案件和現在的檔案一致（沒有被手改、也不是舊版）

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkCase, loadCase } from "../tools/check-case.mjs";
import { judge, submissionFromScenario, indexCase } from "../lib/judge.mjs";
import { VARIANTS } from "../tools/case-variants.mjs";
import { generate, scenariosFor } from "../tools/generate-cases.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const index = JSON.parse(readFileSync(resolve(root, "cases/index.json"), "utf8"));

test("案件清單：至少 10 案，案號從 1 開始連號", () => {
  assert.ok(index.cases.length >= 10, `只有 ${index.cases.length} 案`);
  assert.deepEqual(index.cases.map((c) => c.no), index.cases.map((_, i) => i + 1));
});

for (const meta of index.cases) {
  const { c, docs } = loadCase(resolve(root, "cases", meta.dir, "case.json"));
  const scen = JSON.parse(readFileSync(resolve(root, "cases", meta.dir, "judge-scenarios.json"), "utf8")).scenarios;
  const { byId, evidence } = indexCase(c);
  const plain = (t) => t;
  const expectedLine = (r) => {
    const [kind, id] = r.hole.split(":");
    if (kind === "missing") return evidence.find((e) => e.id === id).judge.missing[0];
    if (kind === "trap") return byId.get(id).item.judge[0];
    if (kind === "mismatch") return c.judge.principleMismatch[0];
    if (kind === "strength") {
      const sw = evidence.find((e) => e.id === id).judge.strengthWrong;
      return (sw[r.given] ?? sw.default)[0];
    }
    return c.judge[kind][0];
  };

  test(`${meta.id}「${meta.title}」：一致性檢查通過、沒有警告`, () => {
    const r = checkCase(c, { docs });
    assert.deepEqual(r.errors.map((e) => `${e.code} ${e.msg}`), []);
    assert.deepEqual(r.warnings.map((w) => `${w.code} ${w.msg}`), []);
  });

  test(`${meta.id}：${scen.length} 種作答情境全部符合預期`, () => {
    assert.ok(scen.length >= 10, `只有 ${scen.length} 種情境`);
    for (const sc of scen) {
      const r = judge(c, submissionFromScenario(c, sc));
      assert.equal(r.verdict, sc.expect.verdict, `${sc.name}：${JSON.stringify(r)}`);
      if (r.verdict === "reject") {
        assert.equal(r.hole, sc.expect.hole, sc.name);
        assert.equal(plain(r.line), plain(expectedLine(r)), sc.name);
        if (sc.expect.misconception) assert.equal(r.misconception, sc.expect.misconception, sc.name);
      } else if (r.verdict === "close") {
        assert.deepEqual(r.annotations.map((a) => a.id), sc.expect.annotations, sc.name);
      }
    }
  });

  test(`${meta.id}：每張誘答卡、每一種錯誤強度都走得到`, () => {
    const base = evidence.map((ev) => {
      const key = ev.inferences.find((x) => x.kind === "key");
      return [key.needsAnyOf[0], key.id];
    });
    for (const [i, ev] of evidence.entries()) {
      const okP = ev.principles.find((p) => p.kind === "ok").id;
      const key = ev.inferences.find((x) => x.kind === "key");
      for (const t of [...ev.principles, ...ev.inferences].filter((x) => x.kind === "trap")) {
        const card = ev.principles.includes(t) ? [t.id, key.id] : [okP, t.id];
        const r = judge(c, submissionFromScenario(c, { cards: base.map((k, j) => (j === i ? card : k)) }));
        assert.equal(r.hole, `trap:${t.id}`, `${t.id}`);
      }
      for (const s of Object.keys(c.reasoning.strengths).filter((s) => s !== ev.expectStrength)) {
        const r = judge(c, submissionFromScenario(c, { cards: base, strengths: { [ev.id]: s } }));
        assert.equal(r.hole, `strength:${ev.id}`, `${ev.id} ${s}`);
      }
    }
    assert.equal(judge(c, submissionFromScenario(c, { cards: base })).verdict, "close");
  });
}

for (const spec of VARIANTS) {
  test(`${spec.id}：檔案和產生器的輸出一致（沒有被手改、不是舊版）`, () => {
    const c = generate(spec);
    const file = JSON.parse(readFileSync(resolve(root, "cases", spec.id, "case.json"), "utf8"));
    assert.deepEqual(file, JSON.parse(JSON.stringify(c)), "請執行 npm run generate 重新產生");
    const scen = JSON.parse(readFileSync(resolve(root, "cases", spec.id, "judge-scenarios.json"), "utf8"));
    assert.deepEqual(scen, JSON.parse(JSON.stringify(scenariosFor(c))));
    assert.ok(index.cases.some((m) => m.id === spec.id && m.no === spec.no && m.title === spec.title), "cases/index.json 沒有更新");
  });
}
