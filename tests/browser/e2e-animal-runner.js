// 動物案件（第 16 案）的瀏覽器測試：實驗台順序、蠅蛆發育台的每一步與回饋、序列比對台（DNA 條碼）、證物袋的行蹤附件。
// 由 tools/e2e.mjs 注入打包好的頁面，用無視窗 Edge 執行；網址指定 ?case=case16。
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
  const type = (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
  const submit = (form) => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  const noOverflow = (where) => check(`${where}沒有超出手機寬度（${window.innerWidth}px）`,
    document.documentElement.scrollWidth <= window.innerWidth, `頁面寬 ${document.documentElement.scrollWidth}px`);
  const go = async (hash) => { location.hash = hash; await wait(200); };
  const tap = async (id, ms = 80) => { const el = document.getElementById(id); if (!el) throw new Error(`找不到 #${id}`); el.click(); await wait(ms); };
  const text = () => document.querySelector("main")?.textContent ?? "";

  try {
    try { localStorage.clear(); } catch { /* 讀不到也沒關係 */ }
    await wait(300);
    const C = globalThis.__CASES__.case16;
    const L = C.evidence.larva;

    // 1. 進入
    type($("#group"), "C-03");
    submit($("form.st-login-card"));
    await wait(200);
    check("網址指定第 16 案：簡報標題正確", $("main h1")?.textContent === C.title, $("main h1")?.textContent);

    // 2. 證物袋
    await go("#/bag");
    const benchIds = $$("[id^=bench-]").map((el) => el.id).filter((id) => id !== "bench-court");
    check("實驗台依序是蠅蛆發育、序列比對、電泳", JSON.stringify(benchIds) === JSON.stringify(["bench-larva", "bench-sequence", "bench-gel"]), benchIds.join(","));
    $$(".lm-list")[0].querySelectorAll("button")[3].click();
    await wait(200);
    check("附件列出嫌疑人的行蹤（條列）", $$(".st-sheet .lm-notice-lines li").length === 2, $$(".st-sheet .lm-notice-lines li").length);
    $("[data-close-sheet]")?.click();
    await wait(150);

    // 3. 蠅蛆發育台
    await go("#/bench/larva");
    check("進入蠅蛆發育台", $("main h1")?.textContent === "蠅蛆發育台", $("main h1")?.textContent);
    check("標示教學用簡化數據", text().includes("教學用簡化數據"));
    noOverflow("蠅蛆發育台");
    const oldest = Math.max(...L.specimens);
    const smallest = L.specimens.indexOf(Math.min(...L.specimens));
    await tap(`larva-pick-${smallest}`);
    await tap("larva-pick-check", 120);
    check("挑最小的蛆：提示要用最老的", text().includes("最大、最老的蛆"), text().slice(0, 300));
    await tap(`larva-pick-${L.specimens.indexOf(oldest)}`);
    await tap("larva-pick-check", 120);
    check("挑最大的蛆：進到判斷齡期", !!document.getElementById("larva-stage-check"));

    const stageIdx = L.stages.findIndex((s) => oldest >= s.minLen && oldest <= s.maxLen);
    await tap(`larva-stage-${(stageIdx + 1) % L.stages.length}`);
    await tap("larva-stage-check", 120);
    check("齡期選錯：提示對照體長", text().includes("體長"));
    await tap(`larva-stage-${stageIdx}`);
    await tap("larva-stage-check", 120);
    check("齡期選對：進到有效積溫", !!document.getElementById("larva-eff-check"));

    // 有效積溫：先全部填「平均溫度」（常見錯誤），再改成正確
    const rowIdx = [...new Set($$("[id^=eff-]").map((el) => Number(el.id.split("-")[1])))];
    check("列出要計算的日子", rowIdx.length >= 3, rowIdx.length);
    for (const i of rowIdx) await tap(`eff-${i}-${L.days[i].mean}`, 30);
    await tap("larva-eff-check", 120);
    check("直接用平均溫度：提示要減掉發育下限", text().includes("要先減掉發育下限"), text().slice(-300));
    await tap("larva-eff-check", 120);
    check("第二次錯：紅框標出算錯的日子", $$(".lm-larva-day.is-wrong").length === rowIdx.length, $$(".lm-larva-day.is-wrong").length);
    for (const i of rowIdx) await tap(`eff-${i}-${Math.max(0, L.days[i].mean - L.baseTemp)}`, 30);
    await tap("larva-eff-check", 120);
    check("積溫算對：出現往回累加表", !!document.getElementById("larva-lay-check") && $$(".lm-table").length >= 2);

    // 倒推產卵日：先選太晚的一天
    const cum = []; let sum = 0;
    for (let i = L.days.length - 1; i >= 0; i--) { sum += Math.max(0, L.days[i].mean - L.baseTemp); cum[i] = sum; }
    const need = L.stages[stageIdx].dd;
    let lay = L.days.length - 1;
    while (cum[lay] < need) lay--;
    await tap(`lay-${L.days.length - 1}`);
    await tap("larva-lay-check", 120);
    check("產卵日選太晚：提示積溫還不夠", text().includes("還不夠"), text().slice(-200));
    await tap(`lay-${lay}`);
    await tap("larva-lay-check", 120);
    check("產卵日選對：進到死亡時間範圍", !!document.getElementById("larva-range-check"));

    await tap("range-exact");
    await tap("larva-range-check", 120);
    check("選「剛好那一天」：提示要寫成範圍", text().includes("寫成一段範圍"), text().slice(-200));
    await tap("range-window");
    await tap("larva-range-check", 150);
    check("死亡時間範圍正確：完成", text().includes("死亡時間推算完成") && text().includes(`${L.days[L.lastSeen].date}～${L.days[lay].date}`), text().slice(-200));
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("lab-mystery:case16")); } catch { /* 略 */ }
    check("蠅蛆台進度與完成時間已存", saved?.benches?.larva?.done === true && typeof saved.benches.larva.doneAt === "number");
    noOverflow("完成的蠅蛆發育台");

    // 4. 序列比對台：DNA 條碼
    await go("#/bench/sequence");
    const cfg = C.benches.sequence;
    check("序列比對台用 DNA 條碼", $(".lm-help")?.textContent.includes("COI"), $(".lm-help")?.textContent);
    const samples = C.evidence.barcode.samples;
    for (const [ri, r] of cfg.references.entries()) {
      for (let i = 0; i < samples[cfg.query].length; i++) if (samples[cfg.query][i] !== samples[r][i]) await tap(`seq-${ri}-${i}`, 20);
      await tap(`seq-check-${ri}`, 100);
    }
    check("三組條碼都比對完成", $$(".rt-card.is-passed").length === cfg.references.length, $$(".rt-card.is-passed").length);

    // 5. 證物袋：兩台完成、電泳未開始
    await go("#/bag");
    check("證物袋：蠅蛆與序列完成、電泳未開始",
      $("#bench-larva")?.textContent.includes("完成") && $("#bench-sequence")?.textContent.includes("完成") && $("#bench-gel")?.textContent.includes("未開始"));
  } catch (e) {
    check("測試過程沒有例外", false, e?.stack ?? e);
  }
  document.body.dataset.e2e = JSON.stringify(results);
  report(true);
})();
