// 區域網路伺服器的測試：只綁本機 127.0.0.1（不會觸發防火牆詢問），確認只提供遊戲首頁。

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildHtml } from "../tools/build-web.mjs";
import { writeFileSync, mkdirSync } from "node:fs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("serve:lan 只提供遊戲首頁、其他路徑一律 404", async () => {
  mkdirSync(resolve(root, "dist"), { recursive: true });
  writeFileSync(resolve(root, "dist", "實驗室懸案.html"), buildHtml(), "utf8");
  const child = spawn(process.execPath, [resolve(root, "tools/serve-lan.mjs")], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  try {
    const port = await new Promise((ok, fail) => {
      let buf = "";
      const timer = setTimeout(() => fail(new Error(`伺服器沒有啟動：${buf}`)), 10000);
      child.stdout.on("data", (d) => {
        buf += d;
        const m = buf.match(/PORT=(\d+)/);
        if (m) {
          clearTimeout(timer);
          ok(Number(m[1]));
        }
      });
    });
    const base = `http://127.0.0.1:${port}`;
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get("content-type"), /text\/html/);
    assert.ok((await home.text()).includes("globalThis.__CASES__"));
    for (const p of ["/package.json", "/web/app.mjs", "/..%2Fpackage.json", "/cases/case01/case.json"]) {
      assert.equal((await fetch(base + p)).status, 404, p);
    }
    assert.equal((await fetch(`${base}/`, { method: "POST" })).status, 404);
  } finally {
    child.kill();
  }
});
