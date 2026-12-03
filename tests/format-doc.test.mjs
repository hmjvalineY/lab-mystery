// 格式說明（cases/案件設定檔格式說明.md）要跟得上 case.json 與檢查程式：
// 頂層欄位、人物欄位、story／judge 欄位、檢查程式的每個錯誤代碼，都要寫在說明裡。

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const doc = readFileSync(resolve(root, "cases/案件設定檔格式說明.md"), "utf8");
const index = JSON.parse(readFileSync(resolve(root, "cases/index.json"), "utf8"));
// 全部案件（手寫的第一案與產生器做的各類型）
const ALL = index.cases.map((e) => JSON.parse(readFileSync(resolve(root, "cases", e.dir, "case.json"), "utf8")));
const checker = readFileSync(resolve(root, "tools/check-case.mjs"), "utf8");

test("頂層欄位：說明裡的「### `欄位`」和 case.json 一一對應", () => {
  const sec = doc.slice(doc.indexOf("## 二、頂層欄位"), doc.indexOf("## 三、"));
  const documented = [...sec.matchAll(/^### `([A-Za-z]+)`\s*$/gm)].map((m) => m[1]);
  const actual = [...new Set(ALL.flatMap((C) => Object.keys(C)))];
  assert.deepEqual([...documented].sort(), [...actual].sort(),
    `說明有但設定檔沒有：${documented.filter((k) => !actual.includes(k))}；設定檔有但說明沒有：${actual.filter((k) => !documented.includes(k))}`);
});

test("人物、劇情、法官、推論卡的欄位都有說明", () => {
  const fields = new Set(ALL.flatMap((C) => [
    ...Object.values(C.people).flatMap(Object.keys),
    ...Object.keys(C.story).filter((k) => k !== "note"),
    ...Object.keys(C.judge),
    ...Object.keys(C.reasoning).filter((k) => k !== "note"),
    ...Object.keys(C.benches).filter((k) => k !== "note"),
    ...C.story.evidenceBag.map((x) => x.type),
    ...Object.keys(C.evidence),
  ]));
  const missing = [...fields].filter((f) => !doc.includes(`\`${f}\``));
  assert.deepEqual(missing, [], `說明裡沒提到：${missing.join("、")}`);
});

test("檢查程式的每個錯誤代碼都列在說明裡", () => {
  const codes = new Set([...checker.matchAll(/(?:err|warn)\(\s*"([A-Z0-9_]+)"/g)].map((m) => m[1]));
  assert.ok(codes.size > 50, `只找到 ${codes.size} 個代碼，擷取方式可能壞了`);
  const missing = [...codes].filter((c) => !doc.includes(`\`${c}\``));
  assert.deepEqual(missing, [], `說明裡沒有：${missing.join("、")}`);
});
