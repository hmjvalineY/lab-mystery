// 血型台：在玻片上對待鑑定者的血滴加抗 A、抗 B 血清，觀察凝集，自己判讀血型。
// 實驗台只即時檢查「判讀」，推理對錯留給法庭。

import { h, mount } from "../dom.mjs";
import { shell, narration, feedback, stepHead, keepFocus, focusHeading, seeded, s } from "../ui.mjs";

const TYPES = ["A", "B", "AB", "O"];
const SERA = [
  { key: "A", label: "抗 A 血清", cls: "lm-serum-a" },
  { key: "B", label: "抗 B 血清", cls: "lm-serum-b" },
];

/** 這個血型的紅血球上有哪些抗原。 */
const antigens = (abo) => ({ A: abo.includes("A"), B: abo.includes("B") });

export function bloodState(ctx) {
  const P = ctx.P;
  P.benches ??= {};
  P.benches.blood ??= { done: false, added: {}, answer: {}, correct: {}, attempts: {}, log: [] };
  return P.benches.blood;
}

/** 教師預設進度：直接設成完成。 */
export function completeBlood(ctx) {
  const st = bloodState(ctx);
  for (const b of ctx.C.babies) {
    st.added[b] = { A: true, B: true };
    st.answer[b] = ctx.C.people[b].abo;
    st.correct[b] = true;
  }
  st.done = true;
}

export function renderBlood(ctx, { first = false } = {}) {
  const { C } = ctx;
  const st = bloodState(ctx);
  const redraw = () => keepFocus(() => renderBlood(ctx));
  const babies = C.babies;
  const labelOf = (b) => C.story.evidenceBag.find((x) => x.type === "bloodRecords")?.records.find((r) => r.person === b)?.label ?? b;

  const cards = babies.map((b, i) => {
    st.added[b] ??= { A: false, B: false };
    const abo = C.people[b].abo;
    const ag = antigens(abo);
    const bothAdded = st.added[b].A && st.added[b].B;
    const isCorrect = st.correct[b];
    const state = isCorrect ? "done" : st.added[b].A || st.added[b].B ? "active" : "todo";

    const slide = s("svg", { viewBox: "0 0 320 150", class: "lm-slide", role: "img",
      "aria-label": `${labelOf(b)}的玻片：` + SERA.map((se) => `${se.label}${st.added[b][se.key] ? (ag[se.key] ? "，已加，有凝集" : "，已加，沒有凝集") : "，還沒加"}`).join("；") },
    s("rect", { x: 4, y: 4, width: 312, height: 142, rx: 10, class: "lm-slide-glass" }),
    SERA.map((se, k) => well(`${b}-${se.key}`, 85 + k * 150, 70, st.added[b][se.key], st.added[b][se.key] && ag[se.key], se)),
    );

    const addButtons = SERA.map((se) => h("button", {
      type: "button", id: `add-${i}-${se.key}`, class: "rt-btn", disabled: st.added[b][se.key] || isCorrect,
      onclick: () => {
        st.added[b][se.key] = true;
        st.log.push({ t: Date.now(), baby: b, add: se.key });
        ctx.save();
        redraw();
      },
    }, st.added[b][se.key] ? `已滴${se.label}` : `滴入${se.label}`));

    const choiceName = `abo-${i}`;
    const reading = bothAdded && h("fieldset", { class: "lm-choice-set" },
      h("legend", null, `判讀：${labelOf(b)}是哪一型？`),
      h("div", { class: "lm-choice-row" }, TYPES.map((t) => h("label", { class: `lm-choice${st.answer[b] === t ? " is-selected" : ""}` },
        h("input", {
          type: "radio", name: choiceName, id: `${choiceName}-${t}`, value: t, checked: st.answer[b] === t, disabled: isCorrect,
          onchange: () => { st.answer[b] = t; ctx.save(); redraw(); },
        }),
        `${t} 型`,
      ))),
      !isCorrect && h("button", {
        type: "button", id: `check-${i}`, class: "rt-btn primary st-block", disabled: !st.answer[b],
        onclick: () => {
          st.attempts[b] = (st.attempts[b] ?? 0) + 1;
          st.correct[b] = st.answer[b] === abo;
          st.log.push({ t: Date.now(), baby: b, answer: st.answer[b], ok: st.correct[b] });
          if (babies.every((x) => st.correct[x])) {
            st.done = true;
            st.doneAt ??= Date.now();
          }
          ctx.save();
          redraw();
        },
      }, "確認判讀"),
    );

    let fb = null;
    if (isCorrect) fb = feedback("correct", `判讀正確：${labelOf(b)}是 ${abo} 型。`);
    else if (st.attempts[b] && st.answer[b] && st.correct[b] === false) fb = feedback("incorrect", "再看一次玻片", explainWrong(abo, st.answer[b]));

    return h("section", { class: `rt-card${isCorrect ? " is-passed" : ""}`, "aria-labelledby": `baby-${i}` },
      stepHead(i + 1, h("span", { id: `baby-${i}` }, `${labelOf(b)}的血液`), state),
      slide,
      h("div", { class: "lm-btn-row" }, addButtons),
      !bothAdded && h("p", { class: "lm-note" }, "兩種血清都滴完，才能判讀。"),
      reading,
      fb,
    );
  });

  const done = st.done;
  mount(ctx.root, shell({
    title: "血型台",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("h1", { class: "lm-page-title" }, "血型台"),
      narration(C.story.narrator, C.story.benchIntro.blood),
      cards,
      done && feedback("correct", "血型都驗好了", `結果已經記到證物一：${babies.map((b) => `${b} ${C.people[b].abo} 型`).join("、")}。`,
        "接下來想一想：每一家各自生得出什麼血型的孩子？這要留到法庭上回答。"),
    ],
    footer: h("a", { class: `rt-btn${done ? " primary" : ""}`, href: "#/bag" }, done ? "完成，回證物袋" : "回證物袋"),
  }));
  if (first) focusHeading(ctx.root);
}

/** 依學生選的答案和正確答案的差別，指出該重看哪一格（對應迷思 GF-05、GF-06）。 */
function explainWrong(abo, answer) {
  const want = antigens(abo);
  const got = antigens(answer);
  const lines = [];
  for (const x of ["A", "B"]) {
    if (want[x] && !got[x]) lines.push(`抗 ${x} 那格**凝集了**，表示紅血球上**有 ${x} 抗原**（凝集是試劑裡的抗 ${x} 抗體抓住了紅血球上的 ${x} 抗原）。`);
    if (!want[x] && got[x]) lines.push(`抗 ${x} 那格**沒有凝集**，表示紅血球上**沒有 ${x} 抗原**。`);
  }
  if (abo === "O") lines.push("兩格都沒有凝集時，代表 A、B 抗原都沒有，這就是 O 型（O 型不是有一種「O 抗原」）。");
  return lines;
}

/** 玻片上的一個圓：沒加血清時是均勻的血；加了之後依是否凝集畫成均勻或成團。 */
function well(seed, cx, cy, added, agglutinated, serum) {
  const rnd = seeded(seed);
  const r = 50;
  const dots = [];
  if (agglutinated) {
    // 成團：幾個團塊，每團很多紅血球，中間露出淡色液體
    const clumps = 7;
    for (let k = 0; k < clumps; k++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * (r - 14);
      const ccx = cx + Math.cos(a) * d;
      const ccy = cy + Math.sin(a) * d;
      for (let j = 0; j < 14; j++) {
        const aa = rnd() * Math.PI * 2;
        const dd = rnd() * 7;
        dots.push([ccx + Math.cos(aa) * dd, ccy + Math.sin(aa) * dd, 2.6]);
      }
    }
  } else {
    for (let j = 0; j < 90; j++) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd()) * (r - 4);
      dots.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d, 2.2]);
    }
  }
  return s("g", null,
    s("circle", { cx, cy, r, class: `lm-well${agglutinated ? " is-clear" : ""}${added ? ` ${serum.cls}` : ""}` }),
    dots.map(([x, y, rr]) => s("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: rr, class: "lm-rbc" })),
    // 畫面上只寫「已加／未加」，凝集與否要學生自己看（螢幕閱讀器另由整張玻片的 aria-label 說明）
    s("text", { x: cx, y: cy + r + 16, "text-anchor": "middle", class: "lm-svg-label" },
      `${serum.label}（${added ? "已加" : "未加"}）`),
  );
}
