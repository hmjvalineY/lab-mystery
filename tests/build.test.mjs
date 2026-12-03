// 打包程式的測試：產生的單一 HTML 要內嵌樣式、程式與案件資料，且程式語法正確。

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildHtml } from "../tools/build-web.mjs";

const html = buildHtml();

test("不再引用外部檔案（可離線雙擊開啟）", () => {
  assert.ok(!/<link[^>]+href="styles\.css"/.test(html), "還有外部樣式表");
  assert.ok(!/<script[^>]+src=/.test(html), "還有外部程式");
  assert.ok(html.includes("globalThis.__CASES__ = {"), "沒有內嵌案件資料");
  assert.ok(html.includes("globalThis.__CASE_INDEX__ = {"), "沒有內嵌案件清單");
});

test("內嵌的程式沒有殘留 import／export，且語法正確", () => {
  const scripts = [...html.matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.equal(scripts.length, 1);
  const code = scripts[0];
  assert.ok(!/^\s*(import|export)\s/m.test(code), "還有 import／export");
  const dir = mkdtempSync(join(tmpdir(), "lab-mystery-build-"));
  try {
    const f = join(dir, "bundle.mjs");
    writeFileSync(f, code, "utf8");
    const r = spawnSync(process.execPath, ["--check", f], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("教師選單用的作答情境有內嵌", () => {
  const m = html.match(/globalThis\.__SCENARIOS__ = (\{.*\});<\/script>/);
  assert.ok(m, "沒有內嵌作答情境");
  assert.ok(JSON.parse(m[1]).case01.scenarios.length >= 30);
});

test("模組循環引用會被打包程式擋下", async () => {
  const { bundle } = await import("../tools/build-web.mjs");
  const dir = mkdtempSync(join(tmpdir(), "lab-mystery-cycle-"));
  try {
    writeFileSync(join(dir, "a.mjs"), 'import { b } from "./b.mjs";\nexport const a = 1;\n', "utf8");
    writeFileSync(join(dir, "b.mjs"), 'import { a } from "./a.mjs";\nexport const b = 2;\n', "utf8");
    assert.throws(() => bundle(join(dir, "a.mjs")), /循環引用/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("內嵌了案件清單裡每一個啟用中的案件", () => {
  const idx = JSON.parse(html.match(/globalThis\.__CASE_INDEX__ = (\{.*\});<\/script>/)[1]);
  const cases = JSON.parse(html.match(/globalThis\.__CASES__ = (\{.*\});<\/script>/)[1].replace(/<\\\/script/gi, "</script"));
  assert.ok(idx.cases.length >= 1);
  for (const m of idx.cases) {
    assert.equal(cases[m.id]?.id, m.id, m.id);
    assert.ok(cases[m.id].story.opening.length > 0);
  }
});
