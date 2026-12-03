// 教師選單（#/teacher，只在教師測試模式 ?teacher=1 開放）：
// 目前案件（切換）、跳到任一頁、載入預設進度、載入法官的作答情境、分配案件並產生給學生的網址（規格書 5.2）。

import { h, mount } from "./dom.mjs";
import { shell, focusHeading } from "./ui.mjs";
import { loadScenarios } from "./data.mjs";
import { PRESETS, applyPreset, resetProgress, usableScenarios, loadScenario } from "./presets.mjs";
import { autoCase, poolCases, encodePlan, normalizeGroup } from "./assign.mjs";
import { BENCH_INFO, benchOrder } from "./benches/registry.mjs";

const PRESET_TARGET = { benches: "#/bag", report: "#/court", rejected: "#/court", closed: "#/closed", reviewed: "#/closed" };

const scenarioCache = new Map();
// 分配規劃的暫存（切頁回來還在；不存檔）
const planDraft = { groups: "", round: "", types: new Set(), overrides: {}, gel: false, hints: false };

/** 預期結果的文字。 */
function expectText(expect) {
  if (expect.verdict === "close") return expect.annotations?.length ? `結案，附註 ${expect.annotations.join("、")}` : "結案";
  return `退回（${expect.hole}）`;
}

const caseLabel = (INDEX, c) => `${String(c.no).padStart(2, "0")}｜${c.title}（${INDEX.types?.[c.type] ?? c.type}）`;

export function renderTeacher(ctx, { first = false } = {}) {
  const { C, P, INDEX } = ctx;
  if (!P.teacher) {
    mount(ctx.root, shell({
      title: "教師選單", sub: ctx.sub(), onSettings: ctx.onSettings,
      main: [h("h1", { class: "lm-page-title" }, "教師選單"), h("p", null, "只有教師測試模式能用：在網址後面加上 ?teacher=1。")],
      footer: h("a", { class: "rt-btn primary", href: "#/bag" }, "回證物袋"),
    }));
    if (first) focusHeading(ctx.root);
    return;
  }

  // ---------- 作答情境 ----------
  const scenarioBox = h("div", { id: "scenario-list" }, h("p", { class: "lm-note" }, "載入中…"));
  const fillScenarios = (data) => {
    const list = usableScenarios(data.scenarios ?? []);
    if (!list.length) {
      scenarioBox.replaceChildren(h("p", { class: "lm-note" }, "這一案沒有作答情境。"));
      return;
    }
    const groups = [...new Set(list.map((s) => s.group))];
    scenarioBox.replaceChildren(
      h("p", { class: "lm-help" }, `共 ${list.length} 種。點一下會清空這台的進度、把實驗台設成完成，並把這份報告放進法庭（尚未送審）；按「送交審判長」就能看審判長怎麼回應。`),
      ...groups.map((g) => h("details", { class: "lm-paper lm-details" },
        h("summary", null, `${g}（${list.filter((s) => s.group === g).length}）`),
        h("ul", { class: "lm-list" }, list.filter((s) => s.group === g).map((s) => h("li", null,
          h("button", {
            type: "button", class: "ik-card lm-item", id: `sc-${data.scenarios.indexOf(s)}`,
            onclick: () => { loadScenario(ctx, s); ctx.go("#/court"); },
          }, h("span", { class: "lm-item-body" },
            h("span", { class: "lm-item-title" }, s.name),
            h("span", { class: "lm-item-desc" }, `預期：${expectText(s.expect)}`))),
        ))),
      )),
    );
  };
  if (scenarioCache.has(C.id)) fillScenarios(scenarioCache.get(C.id));
  else loadScenarios(C.id).then((d) => { scenarioCache.set(C.id, d); fillScenarios(d); })
    .catch((e) => scenarioBox.replaceChildren(h("p", { class: "st-error" }, String(e.message ?? e))));

  // ---------- 分配與學生網址 ----------
  const base = location.href.split(/[?#]/)[0];
  const linkBox = h("input", { id: "student-link", class: "lm-link-box", readonly: true, "aria-label": "學生用的網址" });
  const copyStatus = h("p", { class: "lm-note", role: "status", id: "link-status" });
  const tableBox = h("div", { id: "assign-table" });
  const allCases = INDEX.cases.filter((c) => c.enabled !== false);
  const types = Object.keys(INDEX.types ?? {}).filter((t) => allCases.some((c) => c.type === t));
  const refresh = () => {
    const pool = [...planDraft.types].sort().join(",");
    const cases = poolCases(INDEX, pool);
    const groups = [...new Set(planDraft.groups.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
    const map = {};
    for (const g of groups) if (planDraft.overrides[normalizeGroup(g)]) map[g] = planDraft.overrides[normalizeGroup(g)];
    const q = new URLSearchParams();
    if (planDraft.round || pool || Object.keys(map).length) q.set("plan", encodePlan({ round: planDraft.round, pool, map }));
    if (planDraft.gel) q.set("gel", "result");
    if (planDraft.hints) q.set("hints", "off");
    linkBox.value = base + (q.toString() ? `?${q}` : "");
    // 分配表
    if (!groups.length) {
      tableBox.replaceChildren(h("p", { class: "lm-note" }, `目前自動分配的範圍：${cases.length} 案。輸入各組的組別代碼，就能預覽誰拿到哪一案。`));
      return;
    }
    const assigned = groups.map((g) => {
      const auto = autoCase(g, cases, planDraft.round);
      const over = planDraft.overrides[normalizeGroup(g)];
      return { g, auto, final: over || auto, over };
    });
    const counts = {};
    for (const a of assigned) counts[a.final] = (counts[a.final] ?? 0) + 1;
    const dup = Object.values(counts).filter((n) => n > 1).length;
    tableBox.replaceChildren(
      h("div", { class: "lm-table-wrap" }, h("table", { class: "lm-table" },
        h("thead", null, h("tr", null, h("th", { scope: "col" }, "組別"), h("th", { scope: "col" }, "案件"), h("th", { scope: "col" }, "老師指定"))),
        h("tbody", null, assigned.map((a, i) => h("tr", { class: counts[a.final] > 1 ? "lm-dup-row" : null },
          h("th", { scope: "row" }, a.g),
          h("td", null, `${String(INDEX.cases.find((c) => c.id === a.final)?.no ?? "?").padStart(2, "0")}${a.over ? "（指定）" : ""}`),
          h("td", null, h("select", {
            id: `assign-${i}`, "aria-label": `${a.g} 指定案件`,
            onchange: (e) => {
              if (e.target.value) planDraft.overrides[normalizeGroup(a.g)] = e.target.value;
              else delete planDraft.overrides[normalizeGroup(a.g)];
              refresh();
            },
          }, h("option", { value: "" }, "自動"), allCases.map((c) => h("option", { value: c.id, selected: a.over === c.id }, String(c.no).padStart(2, "0"))))),
        ))),
      )),
      h("p", { class: "lm-note" }, dup ? `有 ${dup} 個案子分給了不只一組（底色標示）。可以換上課代號重新洗牌，或用「老師指定」調整。` : "每一組的案子都不一樣。"),
    );
  };

  const assignSection = h("section", { class: "rt-card", id: "assign-section" },
    h("h2", { class: "lm-step-title" }, "分配案件與學生網址"),
    h("p", { class: "lm-help" }, "學生輸入組別代碼後自動拿到一案（同一組換手機也是同一案）。可以限定案件範圍、換上課代號重新洗牌，或替某幾組指定案子；設定完把下面的網址發給全班。"),
    h("label", { class: "lm-field" }, h("span", null, "本次上課代號（換一個就重新洗牌，可留空）"),
      h("input", { id: "plan-round", value: planDraft.round, placeholder: "例如 302-1203", oninput: (e) => { planDraft.round = e.target.value.trim(); refresh(); } })),
    h("fieldset", { class: "lm-choice-set" },
      h("legend", null, "自動分配的案件範圍（都不勾＝全部）"),
      h("div", { class: "lm-choice-col" }, types.map((t) => h("label", { class: "st-switch" },
        h("input", { type: "checkbox", id: `plan-type-${t}`, checked: planDraft.types.has(t), onchange: (e) => { if (e.target.checked) planDraft.types.add(t); else planDraft.types.delete(t); refresh(); } }),
        `${t} ${INDEX.types[t]}（${allCases.filter((c) => c.type === t).length} 案）`))),
    ),
    h("label", { class: "lm-field" }, h("span", null, "各組的組別代碼（一行一組，用來預覽與指定；不填也能產生網址）"),
      h("textarea", { id: "plan-groups", rows: 4, class: "lm-textarea", placeholder: "12-15\n03-08\n21-22", oninput: (e) => { planDraft.groups = e.target.value; refresh(); } }, planDraft.groups)),
    tableBox,
    h("label", { class: "st-switch" }, h("input", { type: "checkbox", id: "opt-gel", checked: planDraft.gel, onchange: (e) => { planDraft.gel = e.target.checked; refresh(); } }),
      "電泳台直接看跑好的膠（時間不夠時）"),
    h("label", { class: "st-switch" }, h("input", { type: "checkbox", id: "opt-hints", checked: planDraft.hints, onchange: (e) => { planDraft.hints = e.target.checked; refresh(); } }),
      "關閉法庭的提示升級（審判長永遠只反問）"),
    linkBox,
    h("div", { class: "lm-btn-row" },
      h("button", { type: "button", class: "rt-btn primary", id: "copy-link", onclick: async () => {
        let ok = false;
        try { await navigator.clipboard.writeText(linkBox.value); ok = true; } catch { linkBox.select(); ok = document.execCommand?.("copy") ?? false; }
        copyStatus.textContent = ok ? "已複製。" : "請手動選取網址複製。";
      } }, "複製網址"),
    ),
    copyStatus,
    location.protocol === "file:" && h("p", { class: "lm-note" }, "目前是直接開檔案，這個網址只在這台電腦有效。給學生用請改用線上版網址或 npm run serve:lan。"),
  );
  refresh();

  const jumps = [["#/briefing", "案情簡報"], ["#/bag", "證物袋"], ...benchOrder(C).map((b) => [`#/bench/${b}`, BENCH_INFO[b].title]), ["#/court", "法庭"], ["#/closed", "結案頁"]];

  mount(ctx.root, shell({
    title: "教師選單",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("h1", { class: "lm-page-title" }, "教師選單"),
      h("p", { class: "lm-help" }, "備課與示範用。這裡的操作只影響這台裝置；教師測試模式的作答紀錄不會被彙整程式算進全班統計。"),

      h("section", { class: "rt-card" },
        h("h2", { class: "lm-step-title" }, "目前的案件"),
        h("p", { class: "lm-help" }, `${caseLabel(INDEX, ctx.caseMeta)}。切換後各案的進度分開保存。`),
        h("select", { id: "case-switch", class: "lm-select", "aria-label": "切換案件", onchange: (e) => ctx.switchCase(e.target.value) },
          allCases.map((c) => h("option", { value: c.id, selected: c.id === C.id }, caseLabel(INDEX, c)))),
      ),

      h("section", { class: "rt-card" },
        h("h2", { class: "lm-step-title" }, "跳到"),
        h("div", { class: "lm-jump-grid" }, jumps.map(([href, label]) => h("a", { class: "rt-btn", href }, label))),
      ),

      h("section", { class: "rt-card" },
        h("h2", { class: "lm-step-title" }, "載入預設進度"),
        h("p", { class: "lm-help" }, "會先清空這台這一案的進度。"),
        h("ul", { class: "lm-list" },
          PRESETS.map((p) => h("li", null, h("button", {
            type: "button", class: "ik-card lm-item", id: `preset-${p.id}`,
            onclick: () => { resetProgress(P); applyPreset(ctx, p.id); ctx.save(); ctx.go(PRESET_TARGET[p.id]); },
          }, h("span", { class: "lm-item-body" }, h("span", { class: "lm-item-title" }, p.title), h("span", { class: "lm-item-desc" }, p.desc))))),
          h("li", null, h("button", {
            type: "button", class: "ik-card lm-item", id: "preset-reset",
            onclick: () => { resetProgress(P); ctx.save(); ctx.go("#/briefing"); },
          }, h("span", { class: "lm-item-body" }, h("span", { class: "lm-item-title" }, "清空進度，從頭開始"), h("span", { class: "lm-item-desc" }, "保留教師測試模式")))),
        ),
      ),

      h("section", { class: "rt-card" },
        h("h2", { class: "lm-step-title" }, "法官的作答情境"),
        scenarioBox,
      ),

      assignSection,
    ],
    footer: h("a", { class: "rt-btn", href: "#/bag" }, "回證物袋"),
  }));
  if (first) focusHeading(ctx.root);
}
