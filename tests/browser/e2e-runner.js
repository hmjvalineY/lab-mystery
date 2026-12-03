// 在瀏覽器裡自動操作遊戲的測試（由 tools/e2e.mjs 注入打包好的頁面，用無視窗 Edge 執行）。
// 結果以 JSON 寫進 body 的 data-e2e 屬性，tools/e2e.mjs 從輸出的 DOM 讀回來。
(async () => {
  const results = [];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const byText = (sel, text) => $$(sel).find((el) => el.textContent.includes(text));
  // 每做完一項就把目前的結果交給外框：萬一中途卡住，也看得到停在哪裡
  const report = (done) => { if (window.parent !== window) window.parent.postMessage({ e2e: results, done }, "*"); };
  const check = (name, ok, detail = "") => {
    results.push({ name, ok: !!ok, detail: ok ? "" : String(detail) });
    report(false);
  };
  const type = (el, v) => { el.value = v; el.dispatchEvent(new Event("input", { bubbles: true })); };
  const submit = (form) => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  // 測試在寬 390px 的內框裡跑：頁面不能比畫面寬（手機上不能左右捲動）
  const noOverflow = (where) => check(`${where}沒有超出手機寬度（${window.innerWidth}px）`,
    document.documentElement.scrollWidth <= window.innerWidth, `頁面寬 ${document.documentElement.scrollWidth}px`);

  try {
    try { localStorage.clear(); } catch { /* 讀不到也沒關係 */ }
    await wait(300);

    // 1. 進入頁
    check("一開始顯示進入頁", $("#group"), "找不到組別代碼輸入框");
    const form = $("form.st-login-card");
    submit(form);
    await wait(50);
    check("空白送出會提示", !$("#group-err").hidden && $("#group-err").textContent.includes("請輸入"), $("#group-err").textContent);
    type($("#group"), "王小明");
    submit(form);
    await wait(50);
    check("輸入中文姓名會被擋下", $("#group-err").textContent.includes("不要輸入姓名") && $("#group"), $("#group-err").textContent);
    check("錯誤時輸入框標示 aria-invalid", $("#group").getAttribute("aria-invalid") === "true");
    type($("#group"), "12-15");
    submit(form);
    await wait(200);

    // 2. 案情簡報
    check("送出後進入案情簡報", location.hash === "#/briefing", location.hash);
    check("簡報標題是案件名稱", $("main h1")?.textContent === globalThis.__CASES__.case01.title, $("main h1")?.textContent);
    check("簡報有 6 段", $$(".lm-story p").length === globalThis.__CASES__.case01.story.opening.length, $$(".lm-story p").length);
    check("粗體有轉成 <strong>", $(".lm-story strong")?.textContent === "每一步都站得住的推理。", $(".lm-story strong")?.textContent);
    check("頂部列顯示組別", $(".st-scene-pos").textContent.includes("組別 12-15"), $(".st-scene-pos").textContent);
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem("lab-mystery:case01")); } catch { /* 略 */ }
    check("進度存在 localStorage，只有組別代碼", saved?.group === "12-15" && !JSON.stringify(saved).includes("王小明"), JSON.stringify(saved));

    // 3. 證物袋
    byText("a", "打開證物袋").click();
    await wait(200);
    check("進入證物袋", location.hash === "#/bag", location.hash);
    const items = $$(".lm-list")[0].querySelectorAll("button");
    check("證物袋有 4 件", items.length === 4, items.length);
    check("一開始已查看 0／4", $(".lm-progress").textContent.includes("0／4"), $(".lm-progress").textContent);
    check("三個實驗台可以進入、法庭還不能按", $$(".lm-list")[1].querySelectorAll("a.ik-card").length === 3 && $$(".lm-list")[1].querySelectorAll("button:disabled").length === 1);
    check("實驗台一開始都標成未開始", ["blood", "pedigree", "gel"].every((b) => document.getElementById(`bench-${b}`)?.textContent.includes("未開始")));

    // 4. 打開證物一
    items[0].click();
    await wait(200);
    check("點證物一打開抽屜", $("[role=dialog]") && location.hash === "#/bag/X1", location.hash);
    check("抽屜標題正確", $("#sheet-title")?.textContent.includes("證物一"), $("#sheet-title")?.textContent);
    check("焦點移到抽屜標題", document.activeElement?.id === "sheet-title", document.activeElement?.id);
    const rows = $$(".lm-table tbody tr");
    check("血型表 6 列", rows.length === 6, rows.length);
    check("父母血型來自案件資料", rows[0].textContent.includes("A 型") && rows[2].textContent.includes("O 型"), rows.map((r) => r.textContent).join("|"));
    check("嬰兒血型顯示待驗（不洩漏答案）", rows[4].textContent.includes("待驗") && !rows[4].textContent.includes("O 型"), rows[4].textContent);
    check("背後的證物袋已更新為 1／4", $(".lm-progress").textContent.includes("1／4"), $(".lm-progress").textContent);
    byText("button", "放回證物袋").click();
    await wait(200);
    check("放回證物袋後抽屜關閉", !$("[role=dialog]") && location.hash === "#/bag", location.hash);
    check("證物一標成已看", $$(".lm-list")[0].querySelectorAll("button")[0].textContent.includes("已看"));

    // 5. 證物二：篩檢通知與訪談
    $$(".lm-list")[0].querySelectorAll("button")[1].click();
    await wait(200);
    const bubbles = $$(".lm-say");
    check("證物二有 8 句訪談", bubbles.length === globalThis.__CASES__.case01.interviews.length, bubbles.length);
    check("訪談原文正確", bubbles[1]?.textContent.includes("一定是我遺傳的嘛"), bubbles[1]?.textContent);
    check("篩檢通知 2 份", $$(".lm-notice-lines").length === 2);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await wait(200);
    check("按 Esc 關閉抽屜", !$("[role=dialog]"), "抽屜還在");

    // 6. 直接開網址進入某件證物，關閉後留在證物袋
    location.hash = "#/bag/X4";
    await wait(200);
    check("直接開網址可打開附件", $("#sheet-title")?.textContent.includes("張護理師"), $("#sheet-title")?.textContent);
    $("[data-close-sheet]").click();
    await wait(200);
    check("直接開網址的抽屜關閉後回到證物袋", location.hash === "#/bag" && !$("[role=dialog]"), location.hash);

    // 7. 設定
    $("button[aria-label=設定]").click();
    await wait(100);
    check("設定抽屜打開", $("#settings-title"));
    $$("input[name=font]").find((i) => i.value === "1.15").click();
    await wait(50);
    check("字級改成大", getComputedStyle(document.documentElement).getPropertyValue("--font-scale").trim() === "1.15",
      getComputedStyle(document.documentElement).getPropertyValue("--font-scale"));
    $$("input[name=theme]").find((i) => i.value === "dark").click();
    await wait(50);
    check("外觀改成深色", document.documentElement.dataset.theme === "dark", document.documentElement.dataset.theme);
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    check("深色時背景確實變深", bodyBg === "rgb(20, 24, 21)",
      `body=${bodyBg}，transition=${getComputedStyle(document.body).transition}`);
    byText("button", "換一個組別代碼").click();
    await wait(200);
    check("換組別回到進入頁", $("#group"), location.hash);

    // 8. 重新登入：已看過簡報，直接到證物袋，進度保留
    type($("#group"), "12-15");
    submit($("form.st-login-card"));
    await wait(200);
    check("再次進入直接到證物袋", location.hash === "#/bag", location.hash);
    check("之前的進度保留（證物 3／4）", $(".lm-progress").textContent.includes("3／4"), $(".lm-progress").textContent);
    noOverflow("證物袋");

    const CASE = globalThis.__CASES__.case01;
    const fire = (el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const pick = (id) => { const el = document.getElementById(id); el.click(); return el; };

    // 9. 血型台
    location.hash = "#/bench/blood";
    await wait(200);
    check("進入血型台", $("main h1")?.textContent === "血型台", $("main h1")?.textContent);
    check("血清還沒滴完不能判讀", !$("input[name=abo-0]"));
    pick("add-0-A");
    await wait(50);
    pick("add-0-B");
    await wait(50);
    check("兩種血清都滴完出現判讀選項", $$("input[name=abo-0]").length === 4);
    const aboA = CASE.people[CASE.babies[0]].abo;
    const wrongA = aboA === "O" ? "A" : "O";
    pick(`abo-0-${wrongA}`);
    await wait(50);
    pick("check-0");
    await wait(50);
    check("判讀錯誤會提示該看哪一格", $(".rt-feedback.is-incorrect")?.textContent.includes("凝集"), $(".rt-feedback.is-incorrect")?.textContent);
    pick(`abo-0-${aboA}`);
    await wait(50);
    pick("check-0");
    await wait(50);
    check("改對後判讀正確", $$(".rt-feedback.is-correct")[0]?.textContent.includes(`${aboA} 型`), $$(".rt-feedback.is-correct")[0]?.textContent);
    pick("add-1-A");
    await wait(50);
    pick("add-1-B");
    await wait(50);
    pick(`abo-1-${CASE.people[CASE.babies[1]].abo}`);
    await wait(50);
    pick("check-1");
    await wait(50);
    check("兩名嬰兒都驗完，血型台完成", $$(".rt-feedback.is-correct").some((x) => x.textContent.includes("都驗好了")));
    noOverflow("血型台");

    // 10. 系譜台
    location.hash = "#/bench/pedigree";
    await wait(200);
    const nodes = CASE.benches.pedigree.charts.flatMap((c) => c.nodes.map((n) => n.person));
    check("系譜台有全部系譜成員", $$(".lm-pgroup").length === nodes.length, $$(".lm-pgroup").length);
    pick("check-status");
    await wait(50);
    check("沒標完就檢查會提示", $(".rt-feedback.is-partial")?.textContent.includes(`還有 ${nodes.length} 人`), $(".rt-feedback")?.textContent);
    const tapNode = async (id, n) => { for (let k = 0; k < n; k++) { fire(document.getElementById(`pn-${id}`)); await wait(20); } };
    const decoy = nodes.find((id) => CASE.people[id].trait === "affected" && CASE.people[id].sex === "M" && id !== "林先生");
    for (const id of nodes) await tapNode(id, id === decoy ? 1 : CASE.people[id].trait === "affected" ? 2 : 1);
    pick("check-status");
    await wait(50);
    check("狀態標錯一人會被抓到", $(".rt-feedback.is-incorrect")?.textContent.includes("有 1 人"), $(".rt-feedback")?.textContent);
    check("第一次錯不標出是誰", $$(".lm-pnode.is-wrong").length === 0);
    pick("check-status");
    await wait(50);
    check("第二次錯會用紅框標出", $$(".lm-pnode.is-wrong").length === 1, $$(".lm-pnode.is-wrong").length);
    await tapNode(decoy, 1);
    pick("check-status");
    await wait(50);
    check("狀態全對後進入標帶因者", $("#check-carrier") && $(".rt-feedback.is-correct"), $(".rt-feedback")?.textContent);
    await tapNode("林先生", 1);
    check("點男性會說明男性不會是帶因者", $(".rt-feedback.is-review")?.textContent.includes("男性"), $(".rt-feedback")?.textContent);
    await tapNode("陳太太", 1);
    await tapNode("陳太太的媽媽", 1);
    pick("check-carrier");
    await wait(50);
    const carrierMsg = $(".rt-feedback.is-incorrect")?.textContent ?? "";
    check("把陳太太標成帶因者會提示「1/2，不是一定」", carrierMsg.includes("1/2"), carrierMsg);
    check("漏標的人第一次只說人數", carrierMsg.includes("還有 1 位"), carrierMsg);
    await tapNode("陳太太", 1);
    await tapNode("林先生的媽媽", 1);
    pick("check-carrier");
    await wait(50);
    check("帶因者全對，系譜台完成", $$(".rt-feedback.is-correct").some((x) => x.textContent.includes("兩張系譜都完成了")), $(".rt-feedback")?.textContent);
    check("完成後系譜不能再點", !$(".lm-pgroup.is-interactive"));
    noOverflow("系譜台");

    // 11. 電泳台
    location.hash = "#/bench/gel";
    await wait(200);
    const tubes = $$(".lm-tube");
    check("電泳台有 7 個樣本（含標準）", tubes.length === 7, tubes.length);
    check("還沒點完不能進下一步", $("#load-done").disabled);
    for (let k = 0; k < tubes.length; k++) { pick(`tube-${k}`); await wait(20); }
    check("點完 7 個樣本可以進下一步", !$("#load-done").disabled);
    pick("load-done");
    await wait(50);
    pick("electrode-top");
    await wait(20);
    pick(`time-${CASE.benches.gel.goodTime}`);
    await wait(20);
    pick("run");
    await wait(50);
    check("電極接反：樣本跑出膠外", $(".rt-feedback.is-incorrect")?.textContent.includes("跑出膠外") && $(".lm-gel-msg"), $(".rt-feedback")?.textContent);
    pick("electrode-bottom");
    await wait(20);
    pick(`time-${Math.max(...CASE.benches.gel.timeOptions)}`);
    await wait(20);
    pick("run");
    await wait(50);
    check("跑太久：提示小片段跑得快", $(".rt-feedback.is-incorrect")?.textContent.includes("小片段"), $(".rt-feedback")?.textContent);
    pick(`time-${Math.min(...CASE.benches.gel.timeOptions)}`);
    await wait(20);
    pick("run");
    await wait(50);
    check("跑太短：提示條帶分不開", $(".rt-feedback.is-partial")?.textContent.includes("分不開"), $(".rt-feedback")?.textContent);
    pick(`time-${CASE.benches.gel.goodTime}`);
    await wait(20);
    pick("run");
    await wait(50);
    check("設定正確後進入讀膠", $("#check-read"), $(".rt-feedback")?.textContent);
    const ladderNums = $$(".lm-ladder-num").length;
    check("讀膠時標準品有標數字", ladderNums > 20, ladderNums);
    const setSel = async (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event("change", { bubbles: true })); await wait(10); };
    const fillReads = async (bad) => {
      for (let bi = 0; bi < CASE.babies.length; bi++) {
        const prof = CASE.evidence.str.profiles[CASE.babies[bi]];
        for (let i = 0; i < prof.length; i++) {
          await setSel(`read-${bi}-${i}-0`, prof[i][0]);
          await setSel(`read-${bi}-${i}-1`, bad && bi === 0 && i === 0 ? prof[i][1] + 1 : prof[i][1]);
        }
      }
    };
    pick("check-read");
    await wait(50);
    check("沒填完會提示", $(".rt-feedback.is-partial")?.textContent.includes("沒有填"), $(".rt-feedback")?.textContent);
    await fillReads(true);
    pick("check-read");
    await wait(50);
    check("讀錯一個位點會被抓到", $(".rt-feedback.is-incorrect")?.textContent.includes("有 1 個位點"), $(".rt-feedback")?.textContent);
    pick("check-read");
    await wait(50);
    check("第二次錯會標出哪一列", $$(".lm-read-row.is-wrong").length === 1, $$(".lm-read-row.is-wrong").length);
    noOverflow("電泳台（讀膠中）");
    await fillReads(false);
    pick("check-read");
    await wait(50);
    check("讀對後電泳台完成", $$(".rt-feedback.is-correct").some((x) => x.textContent.includes("電泳與判讀完成")), $(".rt-feedback")?.textContent);
    check("完成後列出 6 個樣本的判讀結果", $$(".lm-read-table tbody tr").length === 6, $$(".lm-read-table tbody tr").length);
    noOverflow("電泳台（完成）");

    // 12. 回證物袋：實驗台完成、證物更新
    location.hash = "#/bag";
    await wait(200);
    check("證物袋顯示實驗台 3／3", $(".lm-progress").textContent.includes("實驗台 3／3"), $(".lm-progress").textContent);
    check("三個實驗台都標成完成", ["blood", "pedigree", "gel"].every((b) => document.getElementById(`bench-${b}`)?.textContent.includes("完成")));
    location.hash = "#/bag/X1";
    await wait(200);
    const r4 = $$(".lm-table tbody tr")[4]?.textContent ?? "";
    check("證物一的嬰兒血型更新為驗出的結果", r4.includes(`${aboA} 型`) && !r4.includes("待驗"), r4);
    location.hash = "#/bag/X3";
    await wait(200);
    check("證物三列出電泳判讀結果", $$(".lm-table tbody tr").length === 6, $$(".lm-table tbody tr").length);
    noOverflow("證物三");

    // 13. 法庭
    location.hash = "#/bag";
    await wait(200);
    const courtLink = document.getElementById("bench-court");
    check("實驗台都完成後法庭開放", courtLink?.tagName === "A" && courtLink.textContent.includes("未開始"), courtLink?.outerHTML.slice(0, 80));
    location.hash = "#/teacher";
    await wait(200);
    check("學生身分打不開教師選單", $("main").textContent.includes("只有教師測試模式能用") && !$("#scenario-list"), $("main").textContent.slice(0, 60));
    location.hash = "#/closed";
    await wait(200);
    check("結案前打開結案頁不會先看到揭曉", $("main").textContent.includes("准予結案之後") && !$("main").textContent.includes(CASE.story.closing[0].slice(0, 12)), $("main").textContent.slice(0, 80));
    location.hash = "#/court";
    await wait(200);
    check("進入法庭", $("main h1")?.textContent.includes("法庭"), $("main h1")?.textContent);
    const R = CASE.reasoning;
    const verdict = () => ({ hole: $("#verdict")?.dataset.hole, line: $("#verdict .lm-verdict-line")?.textContent ?? "", text: $("#verdict")?.textContent ?? "" });
    const plain = (t) => t.replace(/\*\*/g, "");
    const card = (id) => R.evidence.flatMap((e) => [...e.principles, ...e.inferences]).find((x) => x.id === id);
    const submitCourt = async () => { pick("court-submit"); await wait(100); };

    await submitCourt();
    check("空白報告送審：指出證物一未表態", verdict().hole === "missing:E1" && verdict().line === plain(R.evidence[0].judge.missing[0]), JSON.stringify(verdict()));
    check("未表態的證物區塊被標出", document.getElementById("sec-E1")?.classList.contains("is-flagged"));

    const addCard = async (ev, p, i) => {
      pick(`add-card-${ev}`);
      await wait(50);
      pick(`pp-${p}`);
      await wait(10);
      pick(`pi-${i}`);
      await wait(10);
      pick("card-save");
      await wait(80);
    };
    pick("add-card-E1");
    await wait(50);
    check("組卡時沒選完不能放進報告", $("#card-save").disabled);
    const pOrder = $$("input[name=pick-principle]").map((x) => x.value).join(",");
    check("原理選項順序有打亂", pOrder !== R.evidence[0].principles.map((x) => x.id).join(","), pOrder);
    pick("pp-P1-1");
    await wait(10);
    pick("pi-T1-1");
    await wait(10);
    check("預覽句子即時組好", $(".lm-preview").textContent.includes("根據證物一") && $(".lm-preview").textContent.includes(card("T1-1").text), $(".lm-preview").textContent);
    noOverflow("法庭（組卡抽屜）");
    pick("card-save");
    await wait(80);
    check("推論卡放進報告", $$(".lm-card").length === 1);
    await addCard("E2", "P2-1", "I2-1");
    await addCard("E3", "P3-1", "I3-1");
    for (const ev of R.evidence) { pick(`st-${ev.id}-${ev.expectStrength}`); await wait(20); }
    CASE.babies.forEach((b, bi) => pick(`cc-${bi}-${CASE.solution[b]}`));
    await wait(50);

    await submitCourt();
    check("答對但推理錯：被誘答卡 T1-1 退回", verdict().hole === "trap:T1-1" && verdict().line === plain(card("T1-1").judge[0]), JSON.stringify(verdict()));
    check("退回時標出那張卡", $$(".lm-card.is-flagged").length === 1 && $(".lm-card.is-flagged").textContent.includes(card("T1-1").text));
    await submitCourt();
    check("同一個漏洞再送：提示升到第 2 段", verdict().line === plain(card("T1-1").judge[1]) && verdict().text.includes("提示 2／3"), JSON.stringify(verdict()));

    pick("add-card-E1");
    await wait(50);
    pick("pp-P1-1");
    pick("pi-T1-1");
    await wait(10);
    pick("card-save");
    await wait(50);
    check("重複的卡會被擋下", $(".st-sheet .st-error:not([hidden])")?.textContent.includes("一樣的卡"));
    $("[data-close-sheet]").click();
    await wait(50);

    pick("card-edit-0");
    await wait(50);
    check("修改時帶入原本的選擇", document.getElementById("pi-T1-1")?.checked === true);
    pick("pi-I1-1");
    await wait(10);
    pick("card-save");
    await wait(80);
    check("修改後誘答卡換成主卡", $$(".lm-card")[0].textContent.includes(card("I1-1").text));

    pick("st-E2-confirm");
    await wait(50);
    await submitCourt();
    check("系譜標成「足以確認」：退回並說明一半機率", verdict().hole === "strength:E2" && verdict().line === plain(R.evidence[1].judge.strengthWrong.confirm[0]), JSON.stringify(verdict()));
    check("強度錯的證物區塊被標出", document.getElementById("sec-E2")?.classList.contains("is-flagged"));
    pick("st-E2-support");
    CASE.babies.forEach((b, bi) => pick(`cc-${bi}-${Object.keys(CASE.families).find((f) => f !== CASE.solution[b])}`));
    await wait(50);
    await submitCourt();
    check("推理對但結論錯：退回", verdict().hole === "wrongConclusion", JSON.stringify(verdict()));
    check("結論區塊被標出", document.getElementById("sec-conclusion")?.classList.contains("is-flagged"));
    CASE.babies.forEach((b, bi) => pick(`cc-${bi}-${CASE.solution[b]}`));
    await wait(50);
    await submitCourt();
    check("推理全部成立：准予結案", $("#verdict.is-close") && verdict().text.includes(CASE.judge.verdicts.close) && verdict().text.includes(CASE.judge.closing), JSON.stringify(verdict()));
    check("結案畫面沒有多出的「0」", !/(^|\s)0(\s|$)/.test($("#verdict").innerText), $("#verdict").innerText);
    check("結案後報告鎖定（不能送審、新增、修改）", !$("#court-submit") && !$("[id^=add-card-]") && !$("[id^=card-edit-]") && $$("input[name^=strength-]").every((x) => x.disabled));
    noOverflow("法庭（結案）");
    let saved2 = null;
    try { saved2 = JSON.parse(localStorage.getItem("lab-mystery:case01")); } catch { /* 略 */ }
    // 空白、T1-1、T1-1、強度錯、結論錯、結案
    check("送審紀錄存在這台裝置（6 次）", saved2?.court?.submissions?.length === 6 && saved2.court.closed === true, JSON.stringify(saved2?.court?.submissions?.map((x) => x.hole)));
    location.hash = "#/bag";
    await wait(200);
    check("證物袋的法庭標成已結案", document.getElementById("bench-court")?.textContent.includes("已結案"));
    check("證物袋出現「本案已結案」入口", document.getElementById("bag-closed")?.getAttribute("href") === "#/closed");

    // 14. 結案頁
    location.hash = "#/court";
    await wait(200);
    pick("to-closed");
    await wait(200);
    check("從判決進入結案頁", location.hash === "#/closed" && $("main h1")?.textContent.includes("結案揭曉"), location.hash);
    check("結案揭曉的劇情全部出現", $$(".lm-reveal p").length === CASE.story.closing.length && $(".lm-reveal").textContent.includes(CASE.story.closing.at(-1)), $$(".lm-reveal p").length);
    const stats = $(".lm-stats")?.textContent ?? "";
    check("辦案紀錄：送審 6 次、退回 5 次、有辦案時間", stats.includes("6 次") && stats.includes("5 次") && stats.includes("分鐘"), stats);
    const reviewItems = $$(".lm-review-item");
    check("辦案回顧列出 4 種漏洞（同一漏洞合併）", reviewItems.length === 4, reviewItems.map((x) => x.querySelector("strong")?.textContent).join("、"));
    const trapItem = reviewItems.find((x) => x.textContent.includes(card("T1-1").text));
    check("誘答卡的回顧：顯示當時寫的卡、退回次數與本庭提醒", trapItem && trapItem.textContent.includes("退回 2 次") && trapItem.querySelector(".lm-review-reminder")?.textContent === plain(card("T1-1").judge[2]),
      trapItem?.textContent);
    const strengthItem = reviewItems.find((x) => x.textContent.includes("證據強度標錯"));
    check("強度的回顧：顯示當時選的強度", strengthItem?.textContent.includes("足以確認"), strengthItem?.textContent);
    check("結案頁有下載與複製紀錄的按鈕", $("#export-download") && $("#export-copy"));
    noOverflow("結案頁");
    pick("export-download");
    await wait(50);
    check("按下載作答紀錄會回應", $("#export-status")?.textContent.length > 0, $("#export-status")?.textContent);
    let saved3 = null;
    try { saved3 = JSON.parse(localStorage.getItem("lab-mystery:case01")); } catch { /* 略 */ }
    const tl = saved3?.timeline ?? {};
    check("各階段的進入時間都有記錄（試玩計時用）",
      ["briefing", "bag", "bench/blood", "bench/pedigree", "bench/gel", "court", "closed"].every((k) => typeof tl[k] === "number")
      && ["blood", "pedigree", "gel"].every((b) => typeof saved3.benches[b].doneAt === "number") && typeof saved3.court.closedAt === "number",
      JSON.stringify(tl));
  } catch (e) {
    results.push({ name: "測試執行中發生例外", ok: false, detail: String(e && e.stack || e) });
  }
  document.body.setAttribute("data-e2e", JSON.stringify(results));
  // 在內框裡跑時，把結果交給外框（無視窗瀏覽器只會輸出外框的 DOM）
  report(true);
})();
