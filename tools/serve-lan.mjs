#!/usr/bin/env node
// 讓手機在同一個 Wi-Fi 下打開遊戲（試玩用）。
// 用法：npm run build → npm run serve:lan → 手機瀏覽器輸入畫面上顯示的網址。按 Ctrl+C 結束。
//
// 只提供打包好的 dist/實驗室懸案.html 一個檔案、只能讀取，不收任何資料；作答紀錄仍存在各自的手機上。
// 第一次執行時 Windows 可能跳出防火牆詢問，選「私人網路」允許即可（學校公用網路不建議開放）。
// 有些學校 Wi-Fi 會隔離裝置彼此連線，連不上時改用手機熱點讓電腦和手機連同一個網路。
// 環境變數：HOST（預設 0.0.0.0，所有網路介面）、PORT（預設 5180）。

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const page = resolve(root, "dist", "實驗室懸案.html");
const host = process.env.HOST ?? "0.0.0.0";
const port = Number(process.env.PORT ?? 5180);

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method !== "GET" || url.pathname !== "/") {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("只提供遊戲首頁");
  }
  try {
    const body = await readFile(page);
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(body);
  } catch {
    res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("找不到 dist/實驗室懸案.html，請先在電腦上執行 npm run build");
  }
});

server.listen(port, host, () => {
  const actual = server.address().port;
  console.log(`遊戲網頁已啟動（只能讀取，不收資料）。按 Ctrl+C 結束。`);
  console.log(`PORT=${actual}`);
  if (host === "0.0.0.0") {
    const ips = Object.values(networkInterfaces()).flat().filter((n) => n && n.family === "IPv4" && !n.internal).map((n) => n.address);
    if (!ips.length) console.log("找不到區域網路位址：請確認電腦已連上 Wi-Fi。");
    for (const ip of ips) console.log(`手機請開：http://${ip}:${actual}/`);
    console.log(`教師測試模式：在網址後面加 ?teacher=1（D1 試玩請不要加，才能記到真實的時間）`);
  } else {
    console.log(`http://${host}:${actual}/`);
  }
});
