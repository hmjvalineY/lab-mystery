// 教師用的「全部案件總覽」要跟著案件資料更新（改案件後執行 npm run overview）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderOverview, OVERVIEW_PATH } from "../tools/case-overview.mjs";
import { loadAllCases } from "../tools/build-web.mjs";

test("全部案件總覽是最新的，且每一案都列出正解", () => {
  const { index, cases } = loadAllCases();
  const fresh = renderOverview(index, cases);
  const doc = readFileSync(OVERVIEW_PATH, "utf8").replace(/\r\n/g, "\n");
  assert.equal(doc, fresh, "cases/全部案件總覽.md 不是最新版，請執行 npm run overview");
  for (const e of index.cases) {
    assert.ok(doc.includes(`### 第 ${e.no} 案　${e.title}`), `總覽缺少第 ${e.no} 案`);
    for (const v of Object.values(cases[e.id].solution)) assert.ok(doc.includes(`→ **${v}**`), `第 ${e.no} 案沒有列出正解 ${v}`);
  }
});
