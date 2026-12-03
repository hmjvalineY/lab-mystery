// 序列比對台：把待鑑定者的序列和每一份參考序列逐一比對，點出不同的鹼基。
// 母系尋親案用來比對粒線體 DNA（evidence.mtdna）；動物案件用來比對 DNA 條碼（evidence.barcode）。
// 實驗台只檢查「有沒有找對差異的位置」；這些差異代表什麼，留到法庭判斷。

import { h, mount, rich } from "../dom.mjs";
import { shell, narration, feedback, stepHead, keepFocus, focusHeading } from "../ui.mjs";
import { seqDiff } from "../../lib/genetics.mjs";

const PER_ROW = 10;

export function sequenceState(ctx) {
  const P = ctx.P;
  P.benches ??= {};
  P.benches.sequence ??= { marks: {}, ok: {}, attempts: {}, show: {}, done: false, log: [] };
  return P.benches.sequence;
}

/** 這一台的設定與序列。 */
function setup(C) {
  const cfg = C.benches.sequence;
  const samples = C.evidence[cfg.source].samples;
  const label = (id) => cfg.labels?.[id] ?? id;
  return { cfg, samples, label, query: cfg.query, refs: cfg.references };
}

/** 教師預設進度：直接設成完成。 */
export function completeSequence(ctx) {
  const { samples, query, refs } = setup(ctx.C);
  const st = sequenceState(ctx);
  for (const r of refs) {
    st.marks[r] = seqDiff(samples[query], samples[r]);
    st.ok[r] = true;
  }
  st.done = true;
}

export function renderSequence(ctx, { first = false } = {}) {
  const { C } = ctx;
  const st = sequenceState(ctx);
  const { cfg, samples, label, query, refs } = setup(C);
  const q = samples[query];
  const redraw = () => keepFocus(() => renderSequence(ctx));

  const cards = refs.map((r, ri) => {
    const seq = samples[r];
    const marks = new Set(st.marks[r] ?? []);
    const ok = st.ok[r];
    const show = st.show[r] ?? {};
    const diff = seqDiff(q, seq);
    const rows = [];
    for (let start = 0; start < q.length; start += PER_ROW) {
      const idx = Array.from({ length: Math.min(PER_ROW, q.length - start) }, (_, j) => start + j);
      rows.push(h("div", { class: "lm-seq-block" },
        h("div", { class: "lm-seq-pos", "aria-hidden": "true" }, `${cfg.startPos + start}–${cfg.startPos + idx.at(-1)}`),
        h("div", { class: "lm-seq-row" },
          h("span", { class: "lm-seq-tag" }, "待"),
          idx.map((i) => h("span", { class: "lm-base lm-base-q" }, q[i])),
        ),
        h("div", { class: "lm-seq-row" },
          h("span", { class: "lm-seq-tag" }, "參"),
          idx.map((i) => {
            const marked = marks.has(i);
            const cls = ["lm-base", "lm-base-r"];
            if (marked) cls.push("is-marked");
            if (show.missed?.includes(i)) cls.push("is-missed");
            if (show.extra?.includes(i)) cls.push("is-extra");
            if (ok && diff.includes(i)) cls.push("is-diff");
            return h("button", {
              type: "button", class: cls.join(" "), id: `seq-${ri}-${i}`, disabled: ok,
              "aria-pressed": marked ? "true" : "false",
              "aria-label": `第 ${cfg.startPos + i} 位：待比對 ${q[i]}，參考 ${seq[i]}${marked ? "，已標記不同" : ""}`,
              onclick: () => {
                const m = new Set(st.marks[r] ?? []);
                if (m.has(i)) m.delete(i);
                else m.add(i);
                st.marks[r] = [...m].sort((a, b) => a - b);
                st.show[r] = {};
                ctx.save();
                redraw();
              },
            }, seq[i]);
          }),
        ),
      ));
    }
    let fb = null;
    if (ok) fb = feedback("correct", diff.length ? `比對完成：和${label(query)}有 ${diff.length} 處不同。` : `比對完成：和${label(query)}完全相同。`);
    else if (st.attempts[r]) {
      const missed = diff.filter((i) => !marks.has(i)).length;
      const extra = [...marks].filter((i) => !diff.includes(i)).length;
      fb = feedback("incorrect", "再比對一次",
        missed ? `還有 ${missed} 處不同沒有找到。` : null,
        extra ? `有 ${extra} 處其實相同，卻被標成不同。` : null,
        st.attempts[r] >= 2 ? "紅框是漏掉的位置，灰底是標錯的位置。" : "一格一格上下對照：上一列是待比對者，下一列是參考序列。");
    }
    return h("section", { class: `rt-card${ok ? " is-passed" : ""}`, "aria-labelledby": `seqref-${ri}` },
      stepHead(ri + 1, h("span", { id: `seqref-${ri}` }, `${label(query)} ↔ ${label(r)}`), ok ? "done" : marks.size || st.attempts[r] ? "active" : "todo"),
      h("div", { class: "lm-seq" }, rows),
      !ok && h("button", {
        type: "button", class: "rt-btn primary st-block", id: `seq-check-${ri}`,
        onclick: () => {
          st.attempts[r] = (st.attempts[r] ?? 0) + 1;
          const m = new Set(st.marks[r] ?? []);
          const missed = diff.filter((i) => !m.has(i));
          const extra = [...m].filter((i) => !diff.includes(i));
          st.log.push({ t: Date.now(), ref: r, missed: missed.length, extra: extra.length });
          if (!missed.length && !extra.length) {
            st.ok[r] = true;
            st.show[r] = {};
            if (refs.every((x) => st.ok[x])) {
              st.done = true;
              st.doneAt ??= Date.now();
            }
          } else {
            st.show[r] = st.attempts[r] >= 2 ? { missed, extra } : {};
          }
          ctx.save();
          redraw();
        },
      }, `確認這一組比對（已標記 ${marks.size} 處）`),
      fb,
    );
  });

  const summary = st.done && h("section", { class: "rt-card" },
    h("h2", { class: "lm-step-title" }, "比對結果"),
    h("table", { class: "lm-table" },
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "參考檢體"), h("th", { scope: "col" }, `和${label(query)}不同的位置`))),
      h("tbody", null, refs.map((r) => {
        const d = seqDiff(q, samples[r]);
        return h("tr", null, h("th", { scope: "row" }, label(r)), h("td", null, d.length ? `${d.length} 處（${d.map((i) => cfg.startPos + i).join("、")}）` : "完全相同"));
      })),
    ),
  );

  mount(ctx.root, shell({
    title: "序列比對台",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("h1", { class: "lm-page-title" }, "序列比對台"),
      narration(C.story.narrator, C.story.benchIntro.sequence),
      h("p", { class: "lm-help" }, rich(`${cfg.region ? `比對區段：${cfg.region}。` : ""}上一列（待）是**${label(query)}**，下一列（參）是參考檢體。點出參考序列裡**和上一列不同**的鹼基，再按確認。`)),
      cards,
      summary,
      st.done && feedback("correct", "序列比對完成", "結果已經記到證物。", "接下來想一想：哪些差異有意義？這些序列能說明誰和誰有關係？留到法庭上回答。"),
    ],
    footer: h("a", { class: `rt-btn${st.done ? " primary" : ""}`, href: "#/bag" }, st.done ? "完成，回證物袋" : "回證物袋"),
  }));
  if (first) focusHeading(ctx.root);
}
