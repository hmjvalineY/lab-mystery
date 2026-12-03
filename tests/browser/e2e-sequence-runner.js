// 母系尋親案（第 11 案）的瀏覽器測試：實驗台順序、序列比對台的點選與回饋、單親電泳。
// 由 tools/e2e.mjs 注入打包好的頁面，用無視窗 Edge 執行；網址指定 ?case=case11。
(async () => {
  const results = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const byText = (sel, text) => $$(sel).find((el) => el.textContent.includes(text));
  const report = (done) => { if (window.parent !== window) window.parent.postMessage({ e2e: results, done }, "*"); };
  const check = (name, ok, detail = "") => {
    results.push({ name, ok: !!ok, detail: ok ? "" : String(detail) });
    report(false);
  };
  const type = (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
  const submit = (form) => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  const noOverflow = (where) => check(`${where}沒有超出手機寬度（${window.innerWidth}px）`,
    document.documentElement.scrollWidth <= window.innerWidth, `頁面寬 ${document.documentElement.scrollWidth}px`);
  const go = async (hash) => { location.hash = hash; await wait(200); };

  try {
    try { localStorage.clear(); } catch { /* 讀不到也沒關係 */ }
    await wait(300);
    const C = globalThis.__CASES__.case11;
    const cfg = C.benches.sequence;
    const samples = C.evidence.mtdna.samples;
    const diffOf = (r) => [...samples[cfg.query]].map((b, i) => (b !== samples[r][i] ? i : -1)).filter((i) => i >= 0);

    // 1. 進入
    type($("#group"), "B-07");
    submit($("form.st-login-card"));
    await wait(200);
    check("網址指定第 11 案：簡報標題正確", $("main h1")?.textContent === C.title, $("main h1")?.textContent);
    check("頂部列顯示案件 11", $(".st-scene-pos").textContent.includes("案件 11"), $(".st-scene-pos").textContent);

    // 2. 證物袋：實驗台是血型、序列比對、電泳
    await go("#/bag");
    const benchIds = $$("[id^=bench-]").map((el) => el.id).filter((id) => id !== "bench-court");
    check("實驗台依序是血型、序列比對、電泳", JSON.stringify(benchIds) === JSON.stringify(["bench-blood", "bench-sequence", "bench-gel"]), benchIds.join(","));
    check("證物袋沒有系譜台", !$("#bench-pedigree"));

    // 3. 序列比對台
    await go("#/bench/sequence");
    check("進入序列比對台", $("main h1")?.textContent === "序列比對台", $("main h1")?.textContent);
    check("有三組比對", $$(".lm-seq").length === cfg.references.length, $$(".lm-seq").length);
    check("每組 30 個可點的鹼基", $$(".lm-base-r").length === 30 * cfg.references.length, $$(".lm-base-r").length);
    check("標示比對區段為教學用簡化片段", $(".lm-help")?.textContent.includes("教學用簡化"), $(".lm-help")?.textContent);
    noOverflow("序列比對台");

    const r0 = cfg.references[0];
    const d0 = diffOf(r0);
    // 什麼都沒標就確認
    $("#seq-check-0").click();
    await wait(100);
    check("沒標就確認：提示還有幾處沒找到", $(".rt-card .st-feedback, .rt-card [role=status], .rt-card")?.textContent.includes(`還有 ${d0.length} 處`) || document.body.textContent.includes(`還有 ${d0.length} 處`), document.body.textContent.slice(0, 200));
    // 第二次錯：顯示漏掉的位置
    $("#seq-check-0").click();
    await wait(100);
    check("第二次錯：紅框標出漏掉的位置", d0.length === 0 || $$(".lm-base-r.is-missed").length === d0.length, $$(".lm-base-r.is-missed").length);
    // 標一個其實相同的位置
    const same = [...Array(30).keys()].find((i) => !d0.includes(i));
    $(`#seq-0-${same}`).click();
    await wait(60);
    check("點一下會標記（aria-pressed）", $(`#seq-0-${same}`).getAttribute("aria-pressed") === "true");
    $(`#seq-0-${same}`).click();
    await wait(60);
    check("再點一下取消標記", $(`#seq-0-${same}`).getAttribute("aria-pressed") === "false");

    // 依正確答案標完三組
    for (const [ri, r] of cfg.references.entries()) {
      for (const i of diffOf(r)) {
        $(`#seq-${ri}-${i}`).click();
        await wait(40);
      }
      $(`#seq-check-${ri}`).click();
      await wait(100);
    }
    check("三組都比對完成", $$(".rt-card.is-passed").length === cfg.references.length, $$(".rt-card.is-passed").length);
    const rows = $$(".lm-table tbody tr");
    check("出現比對結果表", rows.length === cfg.references.length, rows.length);
    const relA = C.evidence.mtdna.lineage[C.solution[cfg.query]][0];
    const rowA = rows.find((tr) => tr.textContent.includes(cfg.labels[relA]));
    check("同一母系的檢體顯示完全相同", rowA?.textContent.includes("完全相同"), rowA?.textContent);
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("lab-mystery:case11")); } catch { /* 略 */ }
    check("進度存在第 11 案自己的紀錄", saved?.benches?.sequence?.done === true && typeof saved.benches.sequence.doneAt === "number", JSON.stringify(saved?.benches?.sequence ?? null).slice(0, 120));
    noOverflow("比對完成的序列比對台");

    await go("#/bag");
    check("證物袋：序列比對台標為完成", $("#bench-sequence")?.textContent.includes("完成"), $("#bench-sequence")?.textContent);

    // 4. 電泳台：只有父親和孩子
    await go("#/bench/gel");
    check("進入電泳台", $("main h1")?.textContent.includes("電泳"), $("main h1")?.textContent);
    noOverflow("電泳台");
  } catch (e) {
    check("測試過程沒有例外", false, e?.stack ?? e);
  }
  document.body.dataset.e2e = JSON.stringify(results);
  report(true);
})();
