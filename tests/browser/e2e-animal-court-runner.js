// 動物案件的法庭（教師預設進度：正確報告尚未送審）：結論改成「盜獵這頭…的是」、選錯會被退回、改對可以結案。
// 由 tools/e2e.mjs 注入打包好的頁面；網址指定 ?teacher=1&case=case17&preset=report。
(async () => {
  const results = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const report = (done) => { if (window.parent !== window) window.parent.postMessage({ e2e: results, done }, "*"); };
  const check = (name, ok, detail = "") => {
    results.push({ name, ok: !!ok, detail: ok ? "" : String(detail) });
    report(false);
  };
  const noOverflow = (where) => check(`${where}沒有超出手機寬度（${window.innerWidth}px）`,
    document.documentElement.scrollWidth <= window.innerWidth, `頁面寬 ${document.documentElement.scrollWidth}px`);

  try {
    await wait(400);
    const C = globalThis.__CASES__.case17;
    const key = Object.keys(C.solution)[0];
    const [right, wrong] = [C.solution[key], C.conclusionOptions[key].find((x) => x !== C.solution[key])];
    location.hash = "#/court";
    await wait(250);
    const legend = $("#sec-conclusion legend")?.textContent;
    check("結論的問句來自 conclusionLabels", legend === C.conclusionLabels[key], legend);
    check("結論選項是兩位嫌疑人", $$("#sec-conclusion input[type=radio]").map((x) => x.value).join() === C.conclusionOptions[key].join());
    noOverflow("動物案件的法庭");

    // 選錯結論送審
    $(`#cc-0-${wrong}`).click();
    await wait(80);
    $("#court-submit").click();
    await wait(300);
    check("結論選錯：被退回且標出結論", $("#verdict")?.dataset.hole === "wrongConclusion" && $("#sec-conclusion")?.classList.contains("is-flagged"), $("#verdict")?.dataset.hole);
    check("退回語句沒有直接說出答案", !$("#verdict")?.textContent.includes(`是${right}`), $("#verdict")?.textContent);

    $(`#cc-0-${right}`).click();
    await wait(80);
    $("#court-submit").click();
    await wait(300);
    check("改對結論：准予結案", $("#verdict")?.classList.contains("is-close") && !!$("#to-closed"), $("#verdict")?.className);
    $("#to-closed")?.click();
    await wait(300);
    check("結案頁顯示案件編號與結案劇情", document.body.textContent.includes("案件 17") && document.body.textContent.includes(C.story.closing[0]), document.querySelector("main")?.textContent.slice(0, 200));
  } catch (e) {
    check("測試過程沒有例外", false, e?.stack ?? e);
  }
  document.body.dataset.e2e = JSON.stringify(results);
  report(true);
})();
