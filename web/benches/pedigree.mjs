// 系譜台：讀兩家的訪談紀錄，在畫好的系譜骨架上點每個人，標出有沒有這個性聯性狀（疾病），再標出「必為帶因者」。
// 骨架（誰是誰的父母）已經畫好，這一台要練的是「從訪談讀出狀態」與「從親屬推回帶因者」。

import { h, mount } from "../dom.mjs";
import { shell, narration, feedback, stepHead, keepFocus, focusHeading, s } from "../ui.mjs";
import { xObligateCarriers } from "../../lib/genetics.mjs";

const NEXT = { unknown: "normal", normal: "affected", affected: "unknown" };
const statusText = (C) => { const t = C.traitInfo?.short ?? "這個性狀"; return { unknown: "還沒標", normal: `沒有${t}`, affected: `有${t}` }; };

export function pedigreeState(ctx) {
  const P = ctx.P;
  P.benches ??= {};
  P.benches.pedigree ??= { phase: "status", status: {}, carriers: [], attempts: { status: 0, carrier: 0 }, wrong: [], msg: null, done: false, log: [] };
  return P.benches.pedigree;
}

/** 教師預設進度：直接設成完成。 */
export function completePedigree(ctx) {
  const { C } = ctx;
  const st = pedigreeState(ctx);
  for (const ch of C.benches.pedigree.charts) for (const n of ch.nodes) st.status[n.person] = C.people[n.person].trait;
  st.carriers = xObligateCarriers(C.people, C.babies);
  Object.assign(st, { phase: "done", done: true, wrong: [], msg: null });
}

export function renderPedigree(ctx, { first = false } = {}) {
  const { C } = ctx;
  const st = pedigreeState(ctx);
  const charts = C.benches.pedigree.charts;
  const members = charts.flatMap((ch) => ch.nodes.map((n) => n.person));
  const labelOf = (id) => charts.flatMap((ch) => ch.nodes).find((n) => n.person === id)?.label.join("") ?? id;
  const redraw = () => keepFocus(() => renderPedigree(ctx));

  const activate = (id) => {
    const p = C.people[id];
    if (st.phase === "status") {
      st.status[id] = NEXT[st.status[id] ?? "unknown"];
      st.wrong = st.wrong.filter((x) => x !== id);
      st.msg = null;
    } else if (st.phase === "carrier") {
      if (p.sex === "M") {
        st.msg = { kind: "info", title: `${labelOf(id)}是男性`, lines: ["男性只有一條 X 染色體：帶著致病基因就會發病，沒發病就是沒有。所以男性不會是「帶因者」。"], misconception: "GF-10" };
      } else if (st.status[id] === "affected") {
        st.msg = { kind: "info", title: `${labelOf(id)}已經發病`, lines: ["帶因者指的是「帶有致病基因、自己沒發病」的人。"] };
      } else {
        st.carriers = st.carriers.includes(id) ? st.carriers.filter((x) => x !== id) : [...st.carriers, id];
        st.wrong = st.wrong.filter((x) => x !== id);
        st.msg = null;
      }
    } else return;
    ctx.save();
    redraw();
  };

  const checkStatus = () => {
    const unknown = members.filter((id) => (st.status[id] ?? "unknown") === "unknown");
    if (unknown.length) {
      st.msg = { kind: "partial", title: `還有 ${unknown.length} 人沒有標`, lines: [`每個人都要標：點一下是「${statusText(C).normal}」，再點一下是「${statusText(C).affected}」。`] };
    } else {
      st.attempts.status++;
      const wrong = members.filter((id) => st.status[id] !== C.people[id].trait);
      st.log.push({ t: Date.now(), check: "status", wrong });
      if (wrong.length) {
        st.wrong = st.attempts.status >= 2 ? wrong : [];
        st.msg = {
          kind: "incorrect", title: `有 ${wrong.length} 人的狀態和訪談不符`,
          lines: ["再讀一次上面的訪談紀錄，一句一句對照。", st.attempts.status >= 2 && "紅框標出的是不符的人。"],
        };
      } else {
        st.phase = "carrier";
        st.wrong = [];
        st.msg = { kind: "correct", title: "每個人的狀態都標對了", lines: ["接下來：找出**一定**帶有致病基因、只是自己沒發病的人，點一下標成帶因者。"] };
      }
    }
    ctx.save();
    redraw();
  };

  const checkCarriers = () => {
    st.attempts.carrier++;
    const obligate = xObligateCarriers(C.people, C.babies);
    const extra = st.carriers.filter((x) => !obligate.includes(x));
    const missing = obligate.filter((x) => !st.carriers.includes(x));
    st.log.push({ t: Date.now(), check: "carrier", extra, missing });
    if (!extra.length && !missing.length) {
      st.phase = "done";
      st.done = true;
      st.doneAt ??= Date.now();
      st.wrong = [];
      st.msg = null;
    } else {
      const lines = [];
      for (const f of extra) {
        const mom = C.people[f].mother;
        if (mom && obligate.includes(mom)) {
          lines.push(`${labelOf(f)}：她的媽媽一定帶因，但${labelOf(f)}從媽媽那裡拿到致病 X 的機率只有 1/2，是「可能」，不是「一定」。`);
        } else {
          lines.push(`${labelOf(f)}：沒有證據顯示她一定帶因（她的爸爸沒有患病，系譜上也沒有她患病的兒子）。沒聽說家裡有人患病，只能說機率低。`);
        }
      }
      if (missing.length) {
        if (st.attempts.carrier < 2) {
          lines.push(`還有 ${missing.length} 位「一定帶因」的人沒有標出來。必為帶因者要從親屬推回來：她的**爸爸患病**，或她生了**患病的兒子**。`);
        } else {
          for (const o of missing) {
            const dad = C.people[o].father;
            lines.push(dad && C.people[dad].trait === "affected"
              ? `想想${labelOf(o)}：她的爸爸患病，爸爸的 X 一定會傳給誰？`
              : `想想${labelOf(o)}：她的兒子患病，兒子的 X 是從誰那裡來的？`);
          }
        }
      }
      st.wrong = st.attempts.carrier >= 2 ? [...extra, ...missing] : extra;
      st.msg = { kind: "incorrect", title: "帶因者標得不對", lines };
    }
    ctx.save();
    redraw();
  };

  const obligateNow = xObligateCarriers(C.people, C.babies);
  const phaseNo = st.phase === "status" ? 1 : 2;

  mount(ctx.root, shell({
    title: "系譜台",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("h1", { class: "lm-page-title" }, "系譜台"),
      narration(C.story.narrator, C.story.benchIntro.pedigree),
      interviewsPanel(C),
      h("section", { class: "rt-card" },
        stepHead(1, `標出每個人有沒有${C.traitInfo?.short ?? "這個性狀"}`, st.phase === "status" ? "active" : "done"),
        stepHead(2, "標出必為帶因者", st.phase === "carrier" ? "active" : st.phase === "done" ? "done" : "todo"),
        h("p", { class: "lm-help", style: "margin-top:.5rem" },
          st.phase === "status" ? `點系譜上的每個人：點一下是「${statusText(C).normal}」，再點一下是「${statusText(C).affected}」（塗黑）。`
            : st.phase === "carrier" ? "點女性，標成帶因者（圓圈中間有一點）；再點一次取消。"
              : "系譜完成。"),
      ),
      charts.map((ch) => chartSvg(ch, C, st, activate, phaseNo)),
      legend(),
      st.msg && feedback(st.msg.kind, st.msg.title, st.msg.lines),
      st.phase === "status" && h("button", { type: "button", id: "check-status", class: "rt-btn primary st-block", onclick: checkStatus }, "檢查狀態"),
      st.phase === "carrier" && h("button", { type: "button", id: "check-carrier", class: "rt-btn primary st-block", onclick: checkCarriers }, "檢查帶因者"),
      st.done && feedback("correct", "兩張系譜都完成了",
        `必為帶因者：${obligateNow.map(labelOf).join("、")}。`,
        `接下來想一想：男孩的 X 染色體只來自母親。待鑑定的孩子如果有${C.traitInfo?.short ?? "這個性狀"}，致病基因可能從誰那裡來？這些系譜能說明什麼？留到法庭上回答。`),
    ],
    footer: h("a", { class: `rt-btn${st.done ? " primary" : ""}`, href: "#/bag" }, st.done ? "完成，回證物袋" : "回證物袋"),
  }));
  if (first) focusHeading(ctx.root);
}

function interviewsPanel(C) {
  const groups = C.story.evidenceBag.find((x) => x.interviewGroups)?.interviewGroups ?? [];
  return h("details", { class: "lm-paper lm-details", open: true },
    h("summary", null, "訪談紀錄（點這裡收起／展開）"),
    groups.map((g) => h("div", { class: "lm-talk-group" },
      h("h3", null, g.title),
      h("div", { class: "lm-talk" }, C.interviews.filter((iv) => iv.family === g.family).map((iv) =>
        h("div", { class: "lm-say" }, h("span", { class: "lm-say-who" }, iv.speaker), h("p", { class: "lm-say-text" }, `「${iv.text}」`)))),
    )),
  );
}

function chartSvg(ch, C, st, activate, phaseNo) {
  const pos = new Map(ch.nodes.map((n) => [n.person, n]));
  const fam = C.families[ch.family];
  const lines = [];
  const R = 13;
  // 配偶線與子女線
  for (const [a, b] of ch.couples) {
    const A = pos.get(a);
    const B = pos.get(b);
    const [L, Rt] = A.x < B.x ? [A, B] : [B, A];
    lines.push(s("line", { x1: L.x + R, y1: L.y, x2: Rt.x - R, y2: Rt.y, class: "lm-pline" }));
    const kids = ch.nodes.filter((n) => {
      const p = C.people[n.person];
      return (p.father === a && p.mother === b) || (p.father === b && p.mother === a);
    }).map((n) => ({ x: n.x, y: n.y }));
    const isFamily = (a === fam.father && b === fam.mother) || (a === fam.mother && b === fam.father);
    if (isFamily && ch.unknownChild) kids.push({ x: ch.unknownChild.x, y: ch.unknownChild.y });
    if (kids.length) {
      const mid = (A.x + B.x) / 2;
      const barY = A.y + (kids[0].y - A.y) / 2;
      const xs = [...kids.map((k) => k.x), mid];
      lines.push(s("line", { x1: mid, y1: A.y, x2: mid, y2: barY, class: "lm-pline" }));
      lines.push(s("line", { x1: Math.min(...xs), y1: barY, x2: Math.max(...xs), y2: barY, class: "lm-pline" }));
      for (const k of kids) lines.push(s("line", { x1: k.x, y1: barY, x2: k.x, y2: k.y - R, class: "lm-pline" }));
    }
  }

  const nodes = ch.nodes.map((n) => {
    const p = C.people[n.person];
    const status = st.status[n.person] ?? "unknown";
    const carrier = st.carriers.includes(n.person);
    const wrong = st.wrong.includes(n.person);
    const interactive = st.phase !== "done";
    const cls = `lm-pnode is-${status}${wrong ? " is-wrong" : ""}`;
    const shape = p.sex === "M"
      ? s("rect", { x: n.x - R, y: n.y - R, width: R * 2, height: R * 2, class: cls })
      : s("circle", { cx: n.x, cy: n.y, r: R, class: cls });
    const label = `${n.label.join("")}：${statusText(C)[status]}${carrier ? "，帶因者" : ""}`;
    const onkey = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        activate(n.person);
      }
    };
    return s("g", {
      id: `pn-${n.person}`, class: `lm-pgroup${interactive ? " is-interactive" : ""}`,
      role: interactive ? "button" : "img", tabindex: interactive ? 0 : null, "aria-label": label,
      onclick: interactive ? () => activate(n.person) : null, onkeydown: interactive ? onkey : null,
    },
    s("rect", { x: n.x - 24, y: n.y - 24, width: 48, height: 48, class: "lm-phit" }),
    shape,
    status === "unknown" && s("text", { x: n.x, y: n.y + 4, "text-anchor": "middle", class: "lm-pq" }, "?"),
    carrier && status !== "affected" && s("circle", { cx: n.x, cy: n.y, r: 4, class: "lm-pdot" }),
    n.label.map((t, i) => s("text", { x: n.x, y: n.y + R + 13 + i * 12, "text-anchor": "middle", class: "lm-svg-label" }, t)),
    );
  });

  const uc = ch.unknownChild;
  const unknownNode = uc && s("g", { role: "img", "aria-label": "待鑑定的寶寶" },
    s("rect", { x: uc.x - R, y: uc.y - R, width: R * 2, height: R * 2, class: "lm-pnode is-question" }),
    s("text", { x: uc.x, y: uc.y + 4, "text-anchor": "middle", class: "lm-pq" }, "?"),
    uc.label.map((t, i) => s("text", { x: uc.x, y: uc.y + R + 13 + i * 12, "text-anchor": "middle", class: "lm-svg-label lm-svg-muted" }, t)),
  );

  return h("figure", { class: "rt-visual lm-chart", "data-phase": phaseNo },
    h("figcaption", { class: "lm-chart-title" }, ch.title),
    s("svg", { viewBox: `0 0 ${ch.width} ${ch.height}`, class: "lm-chart-svg" }, lines, unknownNode, nodes),
  );
}

function legend() {
  const item = (svg, text) => h("span", { class: "lm-legend-item" }, svg, text);
  const box = (inner) => s("svg", { viewBox: "0 0 20 20", width: 18, height: 18, "aria-hidden": "true" }, inner);
  return h("p", { class: "lm-legend" },
    item(box(s("rect", { x: 3, y: 3, width: 14, height: 14, class: "lm-pnode is-normal" })), "男性"),
    item(box(s("circle", { cx: 10, cy: 10, r: 7, class: "lm-pnode is-normal" })), "女性"),
    item(box(s("rect", { x: 3, y: 3, width: 14, height: 14, class: "lm-pnode is-affected" })), "有這個性狀"),
    item(box([s("circle", { cx: 10, cy: 10, r: 7, class: "lm-pnode is-normal" }), s("circle", { cx: 10, cy: 10, r: 2.5, class: "lm-pdot" })]), "帶因者"),
  );
}
