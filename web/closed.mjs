// 結案頁：結案揭曉、判決書附註、辦案回顧（每個被退回的漏洞＋審判長的「本庭提醒」）、下載作答紀錄。

import { h, mount, rich } from "./dom.mjs";
import { shell, feedback, focusHeading } from "./ui.mjs";
import { holeSummary, holeDetail, ruleLabel, downloadRecord, copyRecord } from "./record.mjs";

export function renderClosed(ctx, { first = false } = {}) {
  const { C, P } = ctx;
  const court = P.court;
  if (!court?.closed) {
    mount(ctx.root, shell({
      title: "結案", sub: ctx.sub(), onSettings: ctx.onSettings,
      main: [h("h1", { class: "lm-page-title" }, "結案"), h("p", null, "審判長准予結案之後，這裡才會揭曉真相。")],
      footer: h("a", { class: "rt-btn primary", href: "#/court" }, "去法庭"),
    }));
    if (first) focusHeading(ctx.root);
    return;
  }
  const subs = court.submissions;
  const rejections = subs.filter((s) => s.verdict === "reject").length;
  const holes = holeSummary(subs);
  const minutes = P.startedAt && court.closedAt ? Math.max(1, Math.round((court.closedAt - P.startedAt) / 60000)) : null;
  const annotations = court.last?.annotations ?? [];
  const status = h("p", { class: "lm-note", id: "export-status", role: "status" });

  mount(ctx.root, shell({
    title: "結案",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("div", null, h("span", { class: "lm-case-tag lm-case-closed" }, `結案　${ctx.caseTag ?? ""}`)),
      h("h1", { class: "lm-page-title" }, `結案揭曉：${C.title}`),
      h("section", { class: "lm-paper lm-reveal", "aria-label": "結案揭曉" },
        h("div", { class: "lm-story" }, C.story.closing.map((p) => h("p", null, rich(p))))),
      annotations.length > 0 && h("section", { class: "lm-paper" },
        h("h2", { class: "lm-step-title" }, "判決書附註"),
        annotations.map((a) => h("p", null, a.note))),
      h("section", { class: "rt-card", "aria-labelledby": "review-title" },
        h("h2", { class: "lm-step-title", id: "review-title" }, "你們的辦案紀錄"),
        h("dl", { class: "lm-stats" },
          h("div", null, h("dt", null, "送審"), h("dd", null, `${subs.length} 次`)),
          h("div", null, h("dt", null, "被退回"), h("dd", null, `${rejections} 次`)),
          minutes != null && h("div", null, h("dt", null, "辦案時間"), h("dd", null, `約 ${minutes} 分鐘`)),
        ),
        rejections === 0
          ? feedback("correct", "第一次送審就結案！", "每一步都站得住。想一想：如果審判長追問，你能說出每張卡為什麼成立嗎？")
          : [
            h("p", { class: "lm-help" }, "被退回的地方，以及審判長最後的提醒。回頭看看：當時為什麼會這樣想？"),
            h("ol", { class: "lm-review" }, holes.map((x) => {
              const d = holeDetail(C, x.hole, x.given);
              return h("li", { class: "lm-review-item" },
                h("div", { class: "lm-review-head" },
                  h("strong", null, ruleLabel(x.hole)),
                  h("span", { class: "rt-badge" }, d.where),
                  x.count > 1 && h("span", { class: "rt-badge warn" }, `退回 ${x.count} 次`),
                ),
                d.wrote && h("p", { class: "lm-review-wrote" }, "你們寫的：", h("span", null, d.wrote)),
                h("p", { class: "lm-review-reminder" }, rich(d.reminder)),
              );
            })),
          ],
      ),
      h("section", { class: "rt-card" },
        h("h2", { class: "lm-step-title" }, "交給老師"),
        h("p", { class: "lm-help" }, "下載作答紀錄，依老師的指示上傳或傳送。紀錄裡只有組別代碼，沒有姓名。"),
        h("div", { class: "lm-btn-row" },
          h("button", { type: "button", id: "export-download", class: "rt-btn primary", onclick: () => {
            status.textContent = downloadRecord(C, P) ? "已開始下載。" : "這台裝置不能下載，請改用「複製紀錄」。";
          } }, "下載作答紀錄"),
          h("button", { type: "button", id: "export-copy", class: "rt-btn", onclick: async () => {
            status.textContent = (await copyRecord(C, P)) ? "已複製，可以貼到老師指定的地方。" : "複製失敗，請改用下載。";
          } }, "複製紀錄"),
        ),
        status,
      ),
    ],
    footer: [h("a", { class: "rt-btn", href: "#/court" }, "看判決"), h("a", { class: "rt-btn primary", href: "#/bag" }, "回證物袋")],
  }));
  if (first) focusHeading(ctx.root);
}
