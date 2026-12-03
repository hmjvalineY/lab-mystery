// 實驗室懸案：學生端主程式
// 路由用網址的 # 部分：
//   #/ 進入頁　#/briefing 案情簡報　#/bag 證物袋　#/bag/X2 打開某件證物
//   #/bench/blood 血型台　#/bench/pedigree 系譜台　#/bench/gel 電泳台　#/court 法庭　#/closed 結案頁
//   #/teacher 教師選單（只在教師測試模式）：跳頁、預設進度、作答情境、產生學生網址
// 教師測試模式（規格書 5.2）：網址加 ?teacher=1，免輸入組別代碼，可直接開任何頁面。
//   再加 &preset=… 直接載入預設進度（備課、截圖用）：
//   blood｜pedigree｜gel｜benches（實驗台已完成）、report（正確報告、尚未送審）、
//   rejected（踩到林先生主陷阱的報告、已被退回一次）、closed（正確報告、已結案）、
//   reviewed（被主陷阱退回兩次後改對結案，用來看結案頁的辦案回顧）
// 教師設定：?gel=result 讓電泳台直接從讀膠開始；?hints=off 關閉法庭的提示升級。
// 截圖或預覽用：?theme=dark／light 暫時切換外觀（不存檔）。

import { h, mount, rich } from "./dom.mjs";
import { loadCase, loadCaseIndex } from "./data.mjs";
import { loadProgress, saveProgress, clearProgress, loadPrefs, savePrefs, applyPrefs, loadSession, saveSession } from "./store.mjs";
import { resolveCase } from "./assign.mjs";
import { shell, narration, focusHeading } from "./ui.mjs";
import { BENCH_INFO, benchOrder } from "./benches/registry.mjs";
import { gelReads } from "./benches/gel.mjs";
import { renderCourt, benchesDone } from "./court.mjs";
import { renderClosed } from "./closed.mjs";
import { downloadRecord } from "./record.mjs";
import { applyPreset } from "./presets.mjs";
import { renderTeacher } from "./teacher.mjs";

const root = document.getElementById("app");
const params = new URLSearchParams(location.search);

let INDEX = null; // 案件清單
let S = null; // 這台裝置的組別與案件
let C = null; // 目前案件的資料
let P = null; // 目前案件的進度
let prefs = loadPrefs();
let sheetFromApp = false; // 證物是從證物袋點開的（關閉時用「上一頁」），還是直接開網址進來的

const COURT = { icon: "⚖️", title: "法庭", desc: "組好推理鏈，送審判長審理" };
/** 這一案的實驗台（清單＋說明）。 */
const benchesOf = () => benchOrder(C).map((id) => ({ id, ...BENCH_INFO[id] }));

const GROUP_RE = /^[0-9A-Za-z+\-,， ]{1,20}$/;

start();

function showFatal(e) {
  mount(root, h("main", { class: "st-login" }, h("div", { class: "st-login-card" },
    h("div", { class: "st-logo", "aria-hidden": "true" }, "⚠️"),
    h("h1", null, "打不開案件"),
    h("p", { class: "st-error", role: "alert" }, String(e.message ?? e)),
    h("p", { class: "lm-help" }, "如果是直接雙擊開啟，請改用打包好的「實驗室懸案.html」；開發時請用 npm run dev。"),
  )));
}

async function start() {
  applyPrefs(themeOverride(prefs));
  try {
    INDEX = await loadCaseIndex();
    S = loadSession();
    // 舊版只存在第一案的進度裡：搬到新的 session
    if (!S.group) {
      const old = loadProgress("case01");
      if (old.group) S = { group: old.group, teacher: !!old.teacher, caseId: "case01" };
    }
    const exists = (id) => INDEX.cases.some((c) => c.id === id && c.enabled !== false);
    if (params.get("teacher") === "1") {
      S.teacher = true;
      S.group ??= "教師測試";
      const want = params.get("case");
      if (want && exists(want)) S.caseId = want;
      if (!exists(S.caseId)) S.caseId = INDEX.cases[0].id;
    } else if (S.group) {
      // 學生：每次開啟都依目前網址重新決定案件（老師換了分配表也會跟上）；各案進度分開保存
      if (S.teacher) S = { group: null, teacher: false, caseId: null };
      else S.caseId = resolveCase(S.group, INDEX, params).caseId;
    }
    saveSession(S);
    if (S.group) await openCase(S.caseId);
    if (S.teacher) {
      applyPreset(ctx(), params.get("preset"));
      save();
    }
  } catch (e) {
    showFatal(e);
    return;
  }
  window.addEventListener("hashchange", render);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") document.querySelector("[data-close-sheet]")?.click();
  });
  render();
}

/** 打開某一案：讀資料與這一案的進度，並記上目前的組別。 */
async function openCase(id) {
  C = await loadCase(id);
  P = loadProgress(id);
  P.group = S.group;
  P.teacher = !!S.teacher;
  P.startedAt ??= Date.now(); // 辦案時間從第一次進入這一案算起
  document.title = `實驗室懸案｜${C.title}`;
  save();
}

/** 教師切換案件。 */
async function switchCase(id) {
  S.caseId = id;
  saveSession(S);
  await openCase(id);
  go("#/briefing");
}

function caseMeta() {
  return INDEX.cases.find((c) => c.id === C?.id) ?? { no: 0, type: "", title: C?.title ?? "" };
}

function caseTag() {
  return `案件 ${String(caseMeta().no).padStart(2, "0")}`;
}

function themeOverride(p) {
  const t = params.get("theme");
  return t === "dark" || t === "light" ? { ...p, theme: t } : p;
}

function save() {
  saveProgress(C.id, P);
}

function go(hash, { replace = false } = {}) {
  // 網址已經是這一頁時不會觸發 hashchange，要自己重畫
  if (location.hash === hash) return render();
  if (replace) location.replace(hash);
  else location.hash = hash;
}

/** 給各實驗台用的共用環境。 */
function ctx() {
  return {
    C, P, root, params, save, go, onSettings: openSettings, INDEX, caseMeta: caseMeta(), caseTag: caseTag(), switchCase,
    sub: () => (P.teacher ? `教師測試模式｜${caseTag()}` : `組別 ${P.group}｜${caseTag()}`),
  };
}

// ---------- 路由 ----------

/** 記下第一次進入每一頁的時間（試玩時計算各階段花多久）。 */
function markVisit(page, sub) {
  const key = page === "bench" ? `bench/${sub}` : page;
  const ok = ["briefing", "bag", "court", "closed"].includes(key) || (page === "bench" && benchOrder(C).includes(sub));
  if (!ok) return;
  P.timeline ??= {};
  if (P.timeline[key]) return;
  P.timeline[key] = Date.now();
  save();
}

function render() {
  const [, page = "", sub] = location.hash.replace(/^#/, "").split("/");
  if (!S.group || !C) return renderLogin();
  markVisit(page, sub);
  if (page === "briefing") return renderBriefing();
  if (page === "bag") return renderBag(sub);
  // 換到實驗台時 first: true（焦點移到標題）；實驗台內部每次操作的重畫不經過這裡
  if (page === "bench" && benchOrder(C).includes(sub)) return BENCH_INFO[sub].render(ctx(), { first: true });
  if (page === "court") return renderCourt(ctx(), { first: true });
  if (page === "closed") return renderClosed(ctx(), { first: true });
  if (page === "teacher") return renderTeacher(ctx(), { first: true });
  // 首頁：還沒看過簡報就先看簡報
  go(P.seen.briefing ? "#/bag" : "#/briefing", { replace: true });
}

// ---------- 進入頁 ----------

function renderLogin() {
  const input = h("input", {
    id: "group", name: "group", autocomplete: "off", inputmode: "text", maxlength: "20",
    placeholder: "例如 12-15", "aria-describedby": "group-help group-err",
  });
  const err = h("p", { id: "group-err", class: "st-error", role: "alert", hidden: true });
  const submit = async (e) => {
    e.preventDefault();
    const v = input.value.trim();
    if (!v) return showErr("請輸入組別代碼。");
    if (!GROUP_RE.test(v)) return showErr("組別代碼只能用數字、英文字母和 - + , 這些符號。請不要輸入姓名。");
    const r = resolveCase(v, INDEX, params);
    S = { group: v, teacher: false, caseId: r.caseId };
    saveSession(S);
    try {
      await openCase(r.caseId);
    } catch (err2) {
      return showFatal(err2);
    }
    P.assignedBy = r.source;
    save();
    go(P.seen.briefing ? "#/bag" : "#/briefing");
  };
  function showErr(msg) {
    err.textContent = msg;
    err.hidden = false;
    input.setAttribute("aria-invalid", "true");
    input.focus();
  }
  mount(root, h("main", { class: "st-login" },
    h("form", { class: "st-login-card", onsubmit: submit, novalidate: true },
      h("div", { class: "st-logo", "aria-hidden": "true" }, "🔬"),
      h("h1", null, "實驗室懸案"),
      h("p", { class: "st-sub" }, "鑑識推理遊戲：輸入組別代碼，領取你們的案件"),
      h("div", { class: "lm-field" },
        h("label", { for: "group" }, "組別代碼"),
        input,
        h("p", { id: "group-help", class: "lm-help" }, "填你們這組的座號，例如 12-15。不要填姓名。"),
        err,
      ),
      h("button", { type: "submit", class: "rt-btn primary st-block" }, "進入實驗室"),
      h("p", { class: "st-dev-note" }, "進度只存在這台裝置上。"),
    ),
  ));
  input.focus();
}

// ---------- 案情簡報 ----------

function renderBriefing() {
  const st = C.story;
  P.seen.briefing = true;
  save();
  mount(root, shell({
    title: "案情簡報",
    sub: ctx().sub(),
    onSettings: openSettings,
    main: [
      h("div", null, h("span", { class: "lm-case-tag" }, `委託鑑定　${caseTag()}`)),
      h("h1", { class: "lm-page-title" }, C.title),
      narration(st.narrator, st.opening, `${st.narrator.name}的簡報`),
    ],
    footer: h("a", { class: "rt-btn primary", href: "#/bag" }, "打開證物袋"),
  }));
  focusHeading(root);
}

// ---------- 證物袋 ----------

function benchStatus(id) {
  const b = P.benches?.[id];
  if (!b) return "todo";
  return b.done ? "done" : "active";
}

function renderBag(openId) {
  const bag = C.story.evidenceBag;
  const opened = new Set(P.opened);
  const n = bag.filter((x) => opened.has(x.id)).length;
  const BENCHES = benchesOf();
  const benchDone = BENCHES.filter((b) => benchStatus(b.id) === "done").length;
  const benchTotal = BENCHES.length;
  const courtOpen = benchesDone(P, C) || P.teacher;
  const submissions = P.court?.submissions?.length ?? 0;

  const evidenceList = h("ul", { class: "lm-list" }, bag.map((x) =>
    h("li", null, h("button", {
      type: "button", class: "ik-card lm-item", id: `ev-${x.id}`,
      onclick: () => { sheetFromApp = true; go(`#/bag/${x.id}`); },
    },
      h("span", { class: "lm-item-icon", "aria-hidden": "true" }, x.icon),
      h("span", { class: "lm-item-body" },
        h("span", { class: "lm-item-title" }, x.title),
        h("span", { class: "lm-item-desc" }, summaryOf(x)),
      ),
      opened.has(x.id) ? h("span", { class: "rt-badge ok" }, "已看") : h("span", { class: "rt-badge warn" }, "未看"),
    )),
  ));

  // 每列各自產生標籤（同一個 DOM 元素只能放在一個地方）
  const badge = (state) => ({ done: () => h("span", { class: "rt-badge ok" }, "完成"), active: () => h("span", { class: "rt-badge warn" }, "進行中"), todo: () => h("span", { class: "rt-badge" }, "未開始") })[state]();
  const itemBody = (b) => [
    h("span", { class: "lm-item-icon", "aria-hidden": "true" }, b.icon),
    h("span", { class: "lm-item-body" }, h("span", { class: "lm-item-title" }, b.title), h("span", { class: "lm-item-desc" }, b.desc)),
  ];
  const courtBadge = P.court?.closed ? h("span", { class: "rt-badge ok" }, "已結案")
    : submissions ? h("span", { class: "rt-badge warn" }, `已送審 ${submissions} 次`) : h("span", { class: "rt-badge" }, "未開始");
  const benchList = h("ul", { class: "lm-list" },
    BENCHES.map((b) => h("li", null, h("a", { class: "ik-card lm-item", href: `#/bench/${b.id}`, id: `bench-${b.id}` }, itemBody(b), badge(benchStatus(b.id))))),
    h("li", null, courtOpen
      ? h("a", { class: "ik-card lm-item lm-court-item", href: "#/court", id: "bench-court" }, itemBody(COURT), courtBadge)
      : h("button", { type: "button", class: "ik-card lm-item", id: "bench-court", disabled: true, "aria-describedby": "court-note" }, itemBody(COURT), h("span", { class: "rt-badge" }, "未開放"))),
  );

  mount(root, shell({
    title: "證物袋",
    sub: ctx().sub(),
    onSettings: openSettings,
    main: [
      h("div", null, h("span", { class: "lm-case-tag" }, `委託鑑定　${caseTag()}`)),
      h("h1", { class: "lm-page-title" }, "證物袋"),
      P.teacher && h("a", { class: "rt-btn st-block", href: "#/teacher", id: "bag-teacher" }, "🧑‍🏫 教師選單：跳頁、預設進度、作答情境、學生網址"),
      P.court?.closed && h("a", { class: "ik-card lm-item lm-court-item", href: "#/closed", id: "bag-closed" },
        h("span", { class: "lm-item-icon", "aria-hidden": "true" }, "🏁"),
        h("span", { class: "lm-item-body" }, h("span", { class: "lm-item-title" }, "本案已結案"), h("span", { class: "lm-item-desc" }, "看結案揭曉、辦案回顧，下載作答紀錄")),
      ),
      h("div", { class: "lm-progress", role: "status" },
        h("span", null, `證物 ${n}／${bag.length}`),
        h("span", { class: "lm-progress-bar", "aria-hidden": "true" }, h("span", { style: `width:${(n / bag.length) * 100}%` })),
        h("span", null, `實驗台 ${benchDone}／${benchTotal}`),
      ),
      h("h2", { class: "lm-section-title" }, "證物與附件"),
      evidenceList,
      h("h2", { class: "lm-section-title" }, "實驗台"),
      benchList,
      h("p", { id: "court-note", class: "lm-note" }, courtOpen
        ? "實驗台都完成了。進法庭前，想想每一項證物能說明什麼、說明不了什麼。"
        : `三個實驗台都完成後，法庭才會開放（目前 ${benchDone}／${benchTotal}）。`),
    ],
    footer: h("a", { class: "rt-btn", href: "#/briefing" }, "重看案情簡報"),
  }));

  const x = bag.find((e) => e.id === openId);
  if (x) openEvidence(x);
  else focusHeading(root);
}

function summaryOf(x) {
  if (x.type === "bloodRecords" && P.benches?.blood?.done) return "待鑑定者的血型已在血型台驗好";
  if (x.id === "X3" && P.benches?.gel?.done) return "已在電泳台完成 STR 判讀";
  if (x.intro) return x.intro;
  if (x.type === "screeningAndInterviews") return `篩檢通知 ${x.notices.length} 份、家族訪談紀錄 ${x.interviewGroups.length} 家`;
  if (x.type === "quote") return x.summary ?? "當晚值班護理師的書面陳述";
  return x.text ?? "";
}

// ---------- 證物內容 ----------

function openEvidence(x) {
  if (!P.opened.includes(x.id)) {
    P.opened.push(x.id);
    save();
    const fromApp = sheetFromApp;
    renderBag(null);
    sheetFromApp = fromApp;
  }
  const close = () => {
    if (sheetFromApp) history.back();
    else go("#/bag", { replace: true });
    sheetFromApp = false;
  };
  const sheet = h("div", { class: "st-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "sheet-title" },
    h("div", { class: "st-sheet-head" },
      h("h2", { id: "sheet-title", tabindex: "-1" }, h("span", { "aria-hidden": "true" }, `${x.icon} `), x.title),
      h("button", { type: "button", class: "rt-btn-icon", "aria-label": "關閉", "data-close-sheet": true, onclick: close }, "✕"),
    ),
    evidenceBody(x),
    h("button", { type: "button", class: "rt-btn st-block", onclick: close }, "放回證物袋"),
  );
  const backdrop = h("div", { class: "st-sheet-backdrop", onclick: (e) => { if (e.target === backdrop) close(); } }, sheet);
  root.append(backdrop);
  sheet.querySelector("#sheet-title").focus();
}

function evidenceBody(x) {
  switch (x.type) {
    case "bloodRecords": {
      const tested = P.benches?.blood?.done;
      return h("div", { class: "lm-paper" },
        h("p", { class: "lm-intro" }, x.intro),
        h("table", { class: "lm-table" },
          h("thead", null, h("tr", null, h("th", { scope: "col" }, "姓名"), h("th", { scope: "col" }, "血型"), h("th", { scope: "col" }, "資料來源"))),
          h("tbody", null, x.records.map((r) => h("tr", null,
            h("th", { scope: "row" }, r.label),
            r.pending && !tested
              ? h("td", { class: "lm-abo" }, h("span", { class: "lm-pending" }, r.pending))
              : h("td", { class: "lm-abo" }, `${C.people[r.person].abo} 型`),
            h("td", null, r.source ?? (tested ? "本實驗室血型台" : "—")),
          ))),
        ),
        h("p", { class: "lm-note", style: "margin-top:.5rem" }, tested ? "待鑑定者的血型已在血型台驗好。" : "待鑑定者的血型，要到血型台自己驗。"),
      );
    }
    case "screeningAndInterviews":
      return h("div", { style: "display:grid;gap:.75rem" },
        x.notices.map((n) => h("section", { class: "lm-paper" },
          h("h3", null, n.title, h("span", { class: `lm-flag ${n.flag}` }, n.flag === "bad" ? "需複檢／已確診" : "正常")),
          h("ul", { class: "lm-notice-lines" }, n.lines.map((l) => h("li", null, l))),
        )),
        x.interviewGroups.map((g) => h("section", { class: "lm-paper" },
          h("h3", null, g.title, h("span", { class: "lm-byline" }, `（${g.byline}）`)),
          h("div", { class: "lm-talk" }, C.interviews.filter((iv) => iv.family === g.family).map((iv) =>
            h("div", { class: "lm-say" },
              h("span", { class: "lm-say-who" }, iv.speaker),
              h("p", { class: "lm-say-text" }, `「${iv.text}」`),
            ),
          )),
        )),
      );
    case "quote":
      return h("div", { class: "lm-paper" }, h("p", { class: "lm-quote" }, x.text));
    default: {
      const gelDone = x.id === "X3" && P.benches?.gel?.done;
      const { loci, profiles } = C.evidence.str;
      return h("div", { class: "lm-paper" },
        h("p", null, x.text),
        x.lines && h("ul", { class: "lm-notice-lines" }, x.lines.map((l) => h("li", null, rich(l)))),
        gelDone && h("table", { class: "lm-table", style: "margin-top:.5rem" },
          h("caption", { class: "lm-note", style: "text-align:left" }, "電泳台判讀結果（數字是重複次數）"),
          h("thead", null, h("tr", null, h("th", { scope: "col" }, "樣本"), loci.map((l) => h("th", { scope: "col" }, l.name)))),
          h("tbody", null, [...C.benches.gel.technicianReads, ...gelReads(C)].map((id) => h("tr", null,
            h("th", { scope: "row" }, id), loci.map((_, i) => h("td", null, profiles[id][i].join(", ")))))),
        ),
      );
    }
  }
}

// ---------- 設定 ----------

function openSettings() {
  const radio = (name, value, label, checked, onchange) =>
    h("label", { class: "st-switch" }, h("input", { type: "radio", name, value, checked, onchange }), label);
  const set = (k, v) => {
    prefs = { ...prefs, [k]: v };
    savePrefs(prefs);
    applyPrefs(prefs);
  };
  let backdrop;
  const close = () => backdrop.remove();
  const sheet = h("div", { class: "st-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "settings-title" },
    h("div", { class: "st-sheet-head" },
      h("h2", { id: "settings-title", tabindex: "-1" }, "設定"),
      h("button", { type: "button", class: "rt-btn-icon", "aria-label": "關閉", "data-close-sheet": true, onclick: close }, "✕"),
    ),
    h("fieldset", { class: "st-setting", style: "border:0;padding:0;margin:0" },
      h("legend", { style: "font-weight:600" }, "字級"),
      [[1, "標準"], [1.15, "大"], [1.3, "特大"]].map(([v, l]) => radio("font", String(v), l, prefs.fontScale === v, () => set("fontScale", v))),
    ),
    h("fieldset", { class: "st-setting", style: "border:0;padding:0;margin:0" },
      h("legend", { style: "font-weight:600" }, "外觀"),
      [["auto", "跟隨裝置"], ["light", "淺色"], ["dark", "深色"]].map(([v, l]) => radio("theme", v, l, prefs.theme === v, () => set("theme", v))),
    ),
    h("label", { class: "st-switch" },
      h("input", { type: "checkbox", checked: prefs.reduceMotion, onchange: (e) => set("reduceMotion", e.target.checked) }),
      "減少動態效果",
    ),
    h("hr", { style: "border:0;border-top:1px solid var(--line);width:100%" }),
    P.teacher && h("button", { type: "button", class: "rt-btn primary", id: "settings-teacher", onclick: () => { close(); go("#/teacher"); } }, "教師選單"),
    h("button", { type: "button", class: "rt-btn", id: "settings-export", onclick: () => downloadRecord(C, P) }, "下載作答紀錄（目前進度）"),
    h("button", { type: "button", class: "rt-btn", onclick: () => {
      // 各案的進度保留在這台裝置；換回原本的代碼會回到原本的案子與進度
      S = { group: null, teacher: false, caseId: null };
      saveSession(S);
      C = null;
      close();
      go("#/");
      render();
    } }, "換一個組別代碼"),
    h("button", { type: "button", class: "rt-btn danger", onclick: async () => {
      if (!confirm("確定要重新開始這一案嗎？這台裝置上這一案的進度會全部清除。")) return;
      clearProgress(C.id);
      await openCase(C.id);
      close();
      go("#/");
      render();
    } }, "重新開始這一案"),
  );
  backdrop = h("div", { class: "st-sheet-backdrop", onclick: (e) => { if (e.target === backdrop) close(); } }, sheet);
  root.append(backdrop);
  sheet.querySelector("#settings-title").focus();
}
