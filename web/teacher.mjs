// 教師選單（#/teacher，只在教師測試模式 ?teacher=1 開放）：
// 跳到任一頁、載入預設進度、載入法官的作答情境、產生給學生的網址（規格書 5.2）。

import { h, mount } from "./dom.mjs";
import { shell, focusHeading } from "./ui.mjs";
import { loadScenarios } from "./data.mjs";
import { PRESETS, applyPreset, resetProgress, usableScenarios, loadScenario } from "./presets.mjs";

const JUMPS = [
  ["#/briefing", "案情簡報"], ["#/bag", "證物袋"], ["#/bench/blood", "血型台"], ["#/bench/pedigree", "系譜台"],
  ["#/bench/gel", "電泳台"], ["#/court", "法庭"], ["#/closed", "結案頁"],
];
const PRESET_TARGET = { benches: "#/bag", report: "#/court", rejected: "#/court", closed: "#/closed", reviewed: "#/closed" };

let scenarioCache = null;

/** 預期結果的文字。 */
function expectText(C, expect) {
  if (expect.verdict === "close") return expect.annotations?.length ? `結案，附註 ${expect.annotations.join("、")}` : "結案";
  return `退回（${expect.hole}）`;
}

export function renderTeacher(ctx, { first = false } = {}) {
  const { C, P } = ctx;
  if (!P.teacher) {
    mount(ctx.root, shell({
      title: "教師選單", sub: ctx.sub(), onSettings: ctx.onSettings,
      main: [h("h1", { class: "lm-page-title" }, "教師選單"), h("p", null, "只有教師測試模式能用：在網址後面加上 ?teacher=1。")],
      footer: h("a", { class: "rt-btn primary", href: "#/bag" }, "回證物袋"),
    }));
    if (first) focusHeading(ctx.root);
    return;
  }

  const base = location.href.split(/[?#]/)[0];
  const opts = { gel: false, hints: false };
  const linkBox = h("input", { id: "student-link", class: "lm-link-box", readonly: true, "aria-label": "學生用的網址" });
  const copyStatus = h("p", { class: "lm-note", role: "status", id: "link-status" });
  const refreshLink = () => {
    const q = new URLSearchParams();
    if (opts.gel) q.set("gel", "result");
    if (opts.hints) q.set("hints", "off");
    linkBox.value = base + (q.toString() ? `?${q}` : "");
  };
  refreshLink();

  const scenarioBox = h("div", { id: "scenario-list" }, h("p", { class: "lm-note" }, "載入中…"));
  const fillScenarios = (data) => {
    const list = usableScenarios(data.scenarios);
    const groups = [...new Set(list.map((s) => s.group))];
    scenarioBox.replaceChildren(
      h("p", { class: "lm-help" }, `共 ${list.length} 種。點一下會清空這台的進度、把三個實驗台設成完成，並把這份報告放進法庭（尚未送審）；按「送交審判長」就能看審判長怎麼回應。`),
      ...groups.map((g) => h("details", { class: "lm-paper lm-details" },
        h("summary", null, `${g}（${list.filter((s) => s.group === g).length}）`),
        h("ul", { class: "lm-list" }, list.filter((s) => s.group === g).map((s) => h("li", null,
          h("button", {
            type: "button", class: "ik-card lm-item", id: `sc-${data.scenarios.indexOf(s)}`,
            onclick: () => { loadScenario(ctx, s); ctx.go("#/court"); },
          }, h("span", { class: "lm-item-body" },
            h("span", { class: "lm-item-title" }, s.name),
            h("span", { class: "lm-item-desc" }, `預期：${expectText(C, s.expect)}`))),
        ))),
      )),
    );
  };
  if (scenarioCache) fillScenarios(scenarioCache);
  else loadScenarios().then((d) => { scenarioCache = d; fillScenarios(d); })
    .catch((e) => scenarioBox.replaceChildren(h("p", { class: "st-error" }, String(e.message ?? e))));

  mount(ctx.root, shell({
    title: "教師選單",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("h1", { class: "lm-page-title" }, "教師選單"),
      h("p", { class: "lm-help" }, "備課與示範用。這裡的操作只影響這台裝置；教師測試模式的作答紀錄不會被彙整程式算進全班統計。"),

      h("section", { class: "rt-card" },
        h("h2", { class: "lm-step-title" }, "跳到"),
        h("div", { class: "lm-jump-grid" }, JUMPS.map(([href, label]) => h("a", { class: "rt-btn", href }, label))),
      ),

      h("section", { class: "rt-card" },
        h("h2", { class: "lm-step-title" }, "載入預設進度"),
        h("p", { class: "lm-help" }, "會先清空這台的進度。"),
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

      h("section", { class: "rt-card" },
        h("h2", { class: "lm-step-title" }, "給學生的網址"),
        h("label", { class: "st-switch" }, h("input", { type: "checkbox", id: "opt-gel", onchange: (e) => { opts.gel = e.target.checked; refreshLink(); } }),
          "電泳台直接看跑好的膠（時間不夠時）"),
        h("label", { class: "st-switch" }, h("input", { type: "checkbox", id: "opt-hints", onchange: (e) => { opts.hints = e.target.checked; refreshLink(); } }),
          "關閉法庭的提示升級（審判長永遠只反問）"),
        linkBox,
        h("div", { class: "lm-btn-row" },
          h("button", { type: "button", class: "rt-btn primary", id: "copy-link", onclick: async () => {
            let ok = false;
            try { await navigator.clipboard.writeText(linkBox.value); ok = true; } catch { linkBox.select(); ok = document.execCommand?.("copy") ?? false; }
            copyStatus.textContent = ok ? "已複製。" : "請手動選取網址複製。";
          } }, "複製網址"),
          h("a", { class: "rt-btn", id: "try-link", href: "#", onclick: (e) => {
            e.preventDefault();
            const q = new URLSearchParams(linkBox.value.split("?")[1] ?? "");
            q.set("teacher", "1");
            location.href = `${base}?${q}#/bag`;
          } }, "在這台試試"),
        ),
        copyStatus,
        location.protocol === "file:" && h("p", { class: "lm-note" }, "目前是直接開檔案，這個網址只在這台電腦有效。給學生用請改用 npm run serve:lan 或放上學校網頁空間。"),
      ),
    ],
    footer: h("a", { class: "rt-btn", href: "#/bag" }, "回證物袋"),
  }));
  if (first) focusHeading(ctx.root);
}
