// 教師測試模式的瀏覽器測試（網址加 ?teacher=1，由 tools/e2e.mjs 注入打包好的頁面執行）。
// 重點：教師選單能打開；45 種作答情境逐一載入、送審，結果都符合預期；預設進度與學生網址正常。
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
  const pick = (id) => { const el = document.getElementById(id); el.click(); return el; };
  const noOverflow = (where) => check(`${where}沒有超出手機寬度（${window.innerWidth}px）`,
    document.documentElement.scrollWidth <= window.innerWidth, `頁面寬 ${document.documentElement.scrollWidth}px`);

  try {
    await wait(300);
    check("教師測試模式免輸入組別代碼", !$("#group") && $(".st-scene-pos")?.textContent.includes("教師測試模式"), $(".st-scene-pos")?.textContent);

    // 1. 從設定打開教師選單
    $("button[aria-label=設定]").click();
    await wait(100);
    check("設定裡有「教師選單」", $("#settings-teacher"));
    pick("settings-teacher");
    await wait(200);
    check("進入教師選單", location.hash === "#/teacher" && $("main h1")?.textContent === "教師選單", location.hash);
    check("跳頁連結 7 個", $$(".lm-jump-grid a").length === 7, $$(".lm-jump-grid a").length);
    noOverflow("教師選單");

    // 2. 作答情境：逐一載入、送審、比對預期
    const all = globalThis.__SCENARIOS__.case01.scenarios;
    const usable = all.filter((s) => s.expect.verdict !== "invalid");
    check("作答情境清單列出可用的情境（不含格式錯誤）", $$("#scenario-list button").length === usable.length,
      `${$$("#scenario-list button").length}／${usable.length}：${$("#scenario-list")?.textContent.slice(0, 200)}`);
    let mismatched = [];
    for (const s of usable) {
      location.hash = "#/teacher";
      await wait(120);
      pick(`sc-${all.indexOf(s)}`);
      await wait(120);
      const banner = $("#scenario-banner")?.textContent ?? "";
      if (location.hash !== "#/court" || !banner.includes(s.name)) {
        mismatched.push(`${s.name}（沒有進到法庭或沒有提示）`);
        continue;
      }
      pick("court-submit");
      await wait(120);
      if (!$("#scenario-check.lm-expect-ok")) mismatched.push(`${s.name}：${$("#scenario-check")?.textContent}`);
    }
    check(`${usable.length} 種作答情境載入後送審，結果全部符合預期`, mismatched.length === 0, mismatched.join("；"));
    noOverflow("法庭（作答情境）");

    // 3. 預設進度
    location.hash = "#/teacher";
    await wait(150);
    pick("preset-rejected");
    await wait(200);
    check("預設「被主陷阱退回」：到法庭並顯示退回", location.hash === "#/court" && $("#verdict")?.dataset.hole?.startsWith("trap:"), `${location.hash} ${$("#verdict")?.dataset.hole}`);
    location.hash = "#/teacher";
    await wait(150);
    pick("preset-reviewed");
    await wait(200);
    check("預設「退回兩次後結案」：到結案頁並有辦案回顧", location.hash === "#/closed" && $$(".lm-review-item").length === 1, `${location.hash} ${$$(".lm-review-item").length}`);
    location.hash = "#/teacher";
    await wait(150);
    pick("preset-benches");
    await wait(200);
    check("預設「實驗台都完成」：證物袋顯示 3／3", location.hash === "#/bag" && $(".lm-progress")?.textContent.includes("實驗台 3／3"), $(".lm-progress")?.textContent);
    check("證物袋有教師選單入口", $("#bag-teacher")?.getAttribute("href") === "#/teacher");
    location.hash = "#/teacher";
    await wait(150);
    pick("preset-reset");
    await wait(200);
    location.hash = "#/bag";
    await wait(200);
    check("清空進度：實驗台回到 0／3", $(".lm-progress")?.textContent.includes("實驗台 0／3"), $(".lm-progress")?.textContent);

    // 4. 給學生的網址
    location.hash = "#/teacher";
    await wait(150);
    const link = () => $("#student-link").value;
    check("學生網址預設沒有參數", !link().includes("?"), link());
    pick("opt-gel");
    await wait(20);
    check("勾選電泳直接看結果 → 網址加 gel=result", link().includes("gel=result"), link());
    pick("opt-hints");
    await wait(20);
    check("勾選關閉提示升級 → 網址加 hints=off", link().includes("gel=result") && link().includes("hints=off"), link());
    check("學生網址不含教師模式", !link().includes("teacher"), link());

    // 5. 分配案件
    check("有「目前的案件」切換選單", $("#case-switch")?.options.length === globalThis.__CASE_INDEX__.cases.length);
    const groupsBox = $("#plan-groups");
    groupsBox.value = "12-15\n03-08\n21-22";
    groupsBox.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(50);
    check("輸入組別後列出分配表", $$("#assign-table tbody tr").length === 3, $("#assign-table")?.textContent.slice(0, 80));
    const roundBox = $("#plan-round");
    roundBox.value = "302-1203";
    roundBox.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(50);
    check("設定上課代號 → 網址帶 plan 參數", link().includes("plan="), link());
    const sel = $("#assign-0");
    sel.value = globalThis.__CASE_INDEX__.cases.at(-1).id;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(50);
    check("老師指定後表格標示「指定」", $$("#assign-table tbody tr")[0]?.textContent.includes("指定"), $$("#assign-table tbody tr")[0]?.textContent);
    noOverflow("教師選單（分配表）");
  } catch (e) {
    results.push({ name: "測試執行中發生例外", ok: false, detail: String((e && e.stack) || e) });
  }
  document.body.setAttribute("data-e2e", JSON.stringify(results));
  report(true);
})();
