// 電泳台：點樣 → 通電設定（電極方向、時間）→ 讀膠。
// 標準品用「等位基因標準品」（真實 STR 鑑定的做法）：每條帶直接標重複次數，學生把待鑑定者的條帶水平對過去讀數字。
// 比對對象的條帶由技術員先判讀；學生只讀待鑑定者（控制在一節課的時間內）。
// 教師可在網址加 ?gel=result，直接從「讀膠」開始（規格書 5.2 的「直接看結果」）。

import { h, mount, rich } from "../dom.mjs";
import { shell, narration, feedback, stepHead, keepFocus, focusHeading, s } from "../ui.mjs";

const LADDER = "ladder";
const STEP = 11; // 相鄰重複次數的間距（SVG 單位）
const GAP = 26; // 位點之間的空白
const LANE_X0 = 58;
const LANE_DX = 41;
const BAND_W = 33;
const WELL_Y = 30;

export function gelState(ctx) {
  const P = ctx.P;
  P.benches ??= {};
  P.benches.gel ??= {
    phase: "load", order: [], electrode: null, time: null, run: null, reads: {}, wrongCells: [],
    attempts: { electrode: 0, time: 0, read: 0 }, done: false, msg: null, guideY: null, log: [],
  };
  const st = P.benches.gel;
  if (ctx.params.get("gel") === "result" && st.phase === "load") {
    st.order = defaultOrder(ctx.C);
    st.electrode = "bottom";
    st.time = ctx.C.benches.gel.goodTime;
    st.run = { mode: "normal" };
    st.phase = "read";
    st.skipped = true;
  }
  return st;
}

/** 教師預設進度：直接設成完成。 */
export function completeGel(ctx) {
  const { C } = ctx;
  const st = gelState(ctx);
  for (const b of gelReads(C)) st.reads[b] = C.evidence.str.profiles[b].map((p) => [...p]);
  Object.assign(st, { order: defaultOrder(C), electrode: "bottom", time: C.benches.gel.goodTime, run: { mode: "normal" }, phase: "done", done: true, msg: null, wrongCells: [] });
}

/** 學生自己判讀的樣本：親子案是待鑑定的孩子；動物案件由 benches.gel.studentReads 指定。 */
export function gelReads(C) {
  return C.benches.gel.studentReads ?? C.babies;
}

export function defaultOrder(C) {
  return [LADDER, ...C.benches.gel.technicianReads, ...gelReads(C)];
}

/** 每個位點在膠上的範圍與位置（大片段在上、小片段在下）。 */
export function gelLayout(C) {
  const { loci, profiles } = C.evidence.str;
  const all = Object.values(profiles);
  const ranges = loci.map((_, i) => {
    const vals = all.flatMap((p) => p[i]);
    return { lo: Math.min(...vals) - 1, hi: Math.max(...vals) + 1 };
  });
  const order = loci.map((l, i) => i).sort((a, b) => loci[b].offsetBp - loci[a].offsetBp);
  const top = {};
  let y = WELL_Y + 22;
  for (const i of order) {
    top[i] = y;
    y += (ranges[i].hi - ranges[i].lo) * STEP + GAP;
  }
  const gelBottom = y - GAP + 16;
  return { loci, ranges, top, gelBottom, height: gelBottom + 22, yOf: (i, a) => top[i] + (ranges[i].hi - a) * STEP };
}

export function renderGel(ctx, { first = false } = {}) {
  const { C } = ctx;
  const st = gelState(ctx);
  const cfg = C.benches.gel;
  const layout = gelLayout(C);
  const { loci, profiles } = C.evidence.str;
  const redraw = () => keepFocus(() => renderGel(ctx));
  const nameOf = (id) => (id === LADDER ? "標準" : id);
  const samples = [LADDER, ...cfg.technicianReads, ...gelReads(C)];
  const set = (patch) => { Object.assign(st, patch); ctx.save(); redraw(); };

  // ---------- 1. 點樣 ----------
  const loadCard = h("section", { class: "rt-card" },
    stepHead(1, "點樣", st.phase === "load" ? "active" : "done"),
    st.phase === "load" ? [
      h("p", { class: "lm-help" }, "依序點一下樣本，把它點進下一個樣品孔。分子量標準（等位基因標準品）也要點。"),
      h("div", { class: "lm-tubes" }, samples.map((id, i) => {
        const at = st.order.indexOf(id);
        return h("button", {
          type: "button", id: `tube-${i}`, class: `lm-tube${at >= 0 ? " is-loaded" : ""}`, disabled: at >= 0,
          onclick: () => { st.order.push(id); st.log.push({ t: Date.now(), load: id }); ctx.save(); redraw(); },
        }, h("span", { class: "lm-tube-cap", "aria-hidden": "true" }, at >= 0 ? at + 1 : "🧪"),
        id === LADDER ? "標準品" : id);
      })),
      gelSvg(ctx, layout, st, { mode: "wells" }),
      h("div", { class: "lm-btn-row" },
        h("button", { type: "button", id: "load-reset", class: "rt-btn", disabled: !st.order.length, onclick: () => set({ order: [] }) }, "重新點樣"),
        h("button", {
          type: "button", id: "load-done", class: "rt-btn primary", disabled: st.order.length !== samples.length,
          onclick: () => set({ phase: "run", msg: null }),
        }, st.order.length === samples.length ? "點樣完成" : `已點 ${st.order.length}／${samples.length}`),
      ),
    ] : h("p", { class: "lm-note" }, st.skipped ? "教師設定：直接看跑好的膠。" : `已依序點入：${st.order.map(nameOf).join("、")}。`),
  );

  // ---------- 2. 通電 ----------
  const runCard = st.phase !== "load" && h("section", { class: "rt-card" },
    stepHead(2, "通電", st.phase === "run" ? "active" : "done"),
    st.phase === "run" ? [
      h("fieldset", { class: "lm-choice-set" },
        h("legend", null, "正極（＋）要接在哪一邊？"),
        h("div", { class: "lm-choice-col" }, [["bottom", "膠的下方（遠離樣品孔）"], ["top", "膠的上方（靠近樣品孔）"]].map(([v, l]) =>
          h("label", { class: `lm-choice${st.electrode === v ? " is-selected" : ""}` },
            h("input", { type: "radio", name: "electrode", id: `electrode-${v}`, value: v, checked: st.electrode === v, onchange: () => set({ electrode: v }) }), l))),
      ),
      h("fieldset", { class: "lm-choice-set" },
        h("legend", null, "通電多久？"),
        h("div", { class: "lm-choice-row" }, cfg.timeOptions.map((t) =>
          h("label", { class: `lm-choice${st.time === t ? " is-selected" : ""}` },
            h("input", { type: "radio", name: "time", id: `time-${t}`, value: String(t), checked: st.time === t, onchange: () => set({ time: t }) }), `${t} 分鐘`))),
      ),
      h("button", {
        type: "button", id: "run", class: "rt-btn primary st-block", disabled: !st.electrode || !st.time,
        onclick: () => {
          st.log.push({ t: Date.now(), run: { electrode: st.electrode, time: st.time } });
          if (st.electrode !== "bottom") {
            st.attempts.electrode++;
            st.run = { mode: "reverse" };
            st.msg = { kind: "incorrect", title: "樣本往上跑出膠外了！", misconception: "GF-18",
              lines: ["DNA 骨架上的磷酸根帶**負電**，會被哪一極吸引？", "技術員已經換好一片新膠、重新點樣。改好電極方向再跑一次。"] };
          } else if (st.time < cfg.goodTime) {
            st.attempts.time++;
            st.run = { mode: "short" };
            st.msg = { kind: "partial", title: "跑得太短了", lines: ["條帶還擠在樣品孔附近，分不開。換一片新膠，跑久一點。"] };
          } else if (st.time > cfg.goodTime) {
            st.attempts.time++;
            st.run = { mode: "long" };
            st.msg = { kind: "incorrect", title: "跑太久了：最下面的條帶不見了", misconception: "GF-19",
              lines: ["凝膠像篩網，**小片段**鑽得快、跑得遠，最先跑出膠外。時間要拿捏，換一片新膠再跑一次。"] };
          } else {
            st.run = { mode: "normal" };
            st.phase = "read";
            st.msg = { kind: "correct", title: "電泳完成", lines: ["條帶分開了。接下來讀待鑑定者的條帶。"] };
          }
          ctx.save();
          redraw();
        },
      }, "通電"),
      st.run && st.run.mode !== "normal" && gelSvg(ctx, layout, st, { mode: st.run.mode }),
    ] : h("p", { class: "lm-note" }, `正極接在下方，通電 ${cfg.goodTime} 分鐘。`),
  );

  // ---------- 3. 讀膠 ----------
  let readCard = null;
  if (st.phase === "read" || st.phase === "done") {
    const done = st.phase === "done";
    for (const b of gelReads(C)) st.reads[b] ??= loci.map(() => [null, null]);
    const cellWrong = (b, i) => st.wrongCells.includes(`${b}|${i}`);
    // 作答：每個嬰兒一個區塊、每個位點一列（手機上一列放不下六個選單）
    const inputs = !done && h("div", { class: "lm-read-grid" }, gelReads(C).map((b, bi) =>
      h("fieldset", { class: "lm-read-baby" },
        h("legend", null, `${b}的條帶（重複次數）`),
        loci.map((l, i) => h("div", { class: `lm-read-row${cellWrong(b, i) ? " is-wrong" : ""}` },
          h("span", { class: "lm-read-locus" }, l.name),
          h("span", { class: "lm-read-pair" }, [0, 1].map((k) => {
            const { lo, hi } = layout.ranges[i];
            return h("select", {
              id: `read-${bi}-${i}-${k}`, "aria-label": `${b} ${l.name} 第 ${k + 1} 條帶`, "aria-invalid": cellWrong(b, i) ? "true" : null,
              onchange: (e) => {
                st.reads[b][i][k] = e.target.value === "" ? null : Number(e.target.value);
                st.wrongCells = st.wrongCells.filter((x) => x !== `${b}|${i}`);
                ctx.save();
                redraw();
              },
            }, h("option", { value: "" }, "—"),
            Array.from({ length: hi - lo + 1 }, (_, j) => lo + j).map((v) => h("option", { value: String(v), selected: st.reads[b][i][k] === v }, v)));
          })),
          cellWrong(b, i) && h("span", { class: "lm-read-flag" }, "讀錯"),
        )),
      )));
    // 完成：六個樣本的判讀結果表
    const table = done && h("div", { class: "lm-table-wrap" }, h("table", { class: "lm-table lm-read-table" },
      h("thead", null, h("tr", null, h("th", { scope: "col" }, "樣本"), loci.map((l) => h("th", { scope: "col" }, l.name)))),
      h("tbody", null,
        gelReads(C).map((b) => h("tr", null, h("th", { scope: "row" }, b), loci.map((_, i) => h("td", null, profiles[b][i].join(", "))))),
        cfg.technicianReads.map((id) => h("tr", { class: "lm-tech-row" },
          h("th", { scope: "row" }, `${id}＊`),
          loci.map((_, i) => h("td", null, profiles[id][i].join(", "))),
        )),
      ),
    ), h("p", { class: "lm-note" }, "＊技術員判讀"));
    readCard = h("section", { class: "rt-card" },
      stepHead(3, "讀膠", done ? "done" : "active"),
      h("p", { class: "lm-help" }, rich(done ? "讀膠完成。待鑑定者的條帶由你判讀，其他人的由技術員判讀。"
        : "把待鑑定者的每條帶**水平往左**對到最左邊的標準，讀出重複次數。點一下條帶，會出現一條對照線。")),
      gelSvg(ctx, layout, st, { mode: "normal", interactive: !done }),
      h("p", { class: "lm-note" }, done ? "表中數字是重複次數。" : `這些人的條帶已由技術員判讀：${cfg.technicianReads.join("、")}（讀完後一起列出）。`),
      inputs,
      table,
      !done && h("button", {
        type: "button", id: "check-read", class: "rt-btn primary st-block",
        onclick: () => {
          const empty = gelReads(C).some((b) => st.reads[b].some((pair) => pair.some((v) => v == null)));
          if (empty) {
            st.msg = { kind: "partial", title: "還有格子沒有填", lines: ["每個位點都要讀兩條帶；只看到一條時，表示兩條一樣長，兩格填同一個數字。"] };
          } else {
            st.attempts.read++;
            const wrong = [];
            gelReads(C).forEach((b) => loci.forEach((_, i) => {
              const got = [...st.reads[b][i]].sort((x, y) => x - y).join(",");
              const want = [...profiles[b][i]].sort((x, y) => x - y).join(",");
              if (got !== want) wrong.push(`${b}|${i}`);
            }));
            st.log.push({ t: Date.now(), read: wrong });
            if (wrong.length) {
              st.wrongCells = st.attempts.read >= 2 ? wrong : [];
              st.msg = { kind: "incorrect", title: `有 ${wrong.length} 個位點讀錯了`,
                lines: ["把條帶**水平往左**對到標準，看對到哪個數字。點一下條帶會出現對照線。", st.attempts.read >= 2 && "紅框標出的是讀錯的位點。"] };
            } else {
              st.phase = "done";
              st.done = true;
              st.doneAt ??= Date.now();
              st.wrongCells = [];
              st.guideY = null;
              st.msg = null;
            }
          }
          ctx.save();
          redraw();
        },
      }, "確認判讀"),
    );
  }

  mount(ctx.root, shell({
    title: "電泳台",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("h1", { class: "lm-page-title" }, "電泳台"),
      narration(C.story.narrator, C.story.benchIntro.gel),
      loadCard,
      runCard,
      st.msg && st.phase !== "done" && feedback(st.msg.kind, st.msg.title, st.msg.lines),
      readCard,
      st.done && feedback("correct", "電泳與判讀完成", "結果已經記到證物三。",
        "接下來想一想：這些條帶能說明誰和誰有關係？留到法庭上回答。"),
    ],
    footer: h("a", { class: `rt-btn${st.done ? " primary" : ""}`, href: "#/bag" }, st.done ? "完成，回證物袋" : "回證物袋"),
  }));
  if (first) focusHeading(ctx.root);
}

/** 畫凝膠。mode：wells（只有樣品孔）／normal／short（跑太短）／long（跑太久）／reverse（電極接反）。 */
function gelSvg(ctx, layout, st, { mode, interactive = false }) {
  const { C } = ctx;
  const { loci, profiles } = C.evidence.str;
  const W = 360;
  const H = layout.height;
  const lanes = st.order;
  // 泳道數依樣本數（標準品＋技術員判讀＋待鑑定）；樣本多時把間距縮小，仍放得進 360 寬
  const nLanes = defaultOrder(C).length;
  const dx = Math.min(LANE_DX, (W - LANE_X0 - BAND_W - 4) / Math.max(1, nLanes - 1));
  const laneX = (k) => LANE_X0 + k * dx;
  const wellBottom = WELL_Y + 6;
  const mapY = (y) => (mode === "short" ? wellBottom + (y - wellBottom) * 0.2 : mode === "long" ? wellBottom + (y - wellBottom) * 1.9 : y);
  const plusTop = st.electrode === "top" && mode === "reverse";
  const parts = [];

  const gelH = mode === "wells" ? 34 : layout.gelBottom - WELL_Y + 8;
  parts.push(s("rect", { x: LANE_X0 - 8, y: WELL_Y - 4, width: W - LANE_X0 + 2, height: gelH, rx: 6, class: "lm-gel" }));
  // 電極
  if (mode !== "wells") {
    parts.push(s("text", { x: 12, y: WELL_Y + 8, class: "lm-electrode" }, plusTop ? "＋" : "－"));
    parts.push(s("text", { x: 12, y: layout.gelBottom, class: "lm-electrode" }, plusTop ? "－" : "＋"));
  }
  // 樣品孔與名稱
  for (let k = 0; k < nLanes; k++) {
    const id = lanes[k];
    parts.push(s("rect", { x: laneX(k), y: WELL_Y, width: BAND_W, height: 6, rx: 1.5, class: `lm-wellslot${id ? " is-loaded" : ""}` }));
    if (id) parts.push(s("text", { x: laneX(k) + BAND_W / 2, y: WELL_Y - 8, "text-anchor": "middle", class: "lm-lane-label" }, id === LADDER ? "標準" : id));
  }
  if (mode === "wells") {
    parts.push(s("text", { x: 4, y: WELL_Y + 7, class: "lm-locus-label" }, "樣品孔"));
    return s("svg", { viewBox: `0 0 ${W} ${WELL_Y + 34}`, class: "lm-gel-svg", role: "img", "aria-label": `樣品孔：已點 ${lanes.length} 個` }, parts);
  }

  // 標準品的數字（左側）與位點名稱
  if (mode === "normal") {
    loci.forEach((l, i) => {
      const { lo, hi } = layout.ranges[i];
      parts.push(s("text", { x: 4, y: layout.top[i] - 6, class: "lm-locus-label" }, l.name));
      for (let a = lo; a <= hi; a++) {
        parts.push(s("text", { x: LANE_X0 - 12, y: layout.yOf(i, a) + 3.5, "text-anchor": "end", class: "lm-ladder-num" }, a));
      }
    });
  }
  // 條帶
  if (mode === "reverse") {
    parts.push(s("text", { x: W / 2 + 20, y: layout.gelBottom / 2, "text-anchor": "middle", class: "lm-gel-msg" }, "↑ 樣本往負極跑出膠外"));
    parts.push(s("text", { x: W / 2 + 20, y: layout.gelBottom / 2 + 18, "text-anchor": "middle", class: "lm-gel-msg" }, "膠上沒有任何條帶"));
  } else {
    let lost = 0;
    lanes.forEach((id, k) => {
      const bands = id === LADDER
        ? loci.flatMap((_, i) => {
          const { lo, hi } = layout.ranges[i];
          return Array.from({ length: hi - lo + 1 }, (_, j) => ({ i, a: lo + j }));
        })
        : loci.flatMap((_, i) => [...new Set(profiles[id][i])].map((a) => ({ i, a })));
      for (const { i, a } of bands) {
        const y = mapY(layout.yOf(i, a));
        if (y > layout.gelBottom - 3) {
          lost++;
          continue;
        }
        const homo = id !== LADDER && profiles[id][i][0] === profiles[id][i][1];
        parts.push(s("rect", {
          x: laneX(k), y: y - 2, width: BAND_W, height: homo ? 5 : 4, rx: 1.5,
          class: `lm-band${id === LADDER ? " is-ladder" : ""}${interactive && id !== LADDER ? " is-tappable" : ""}`,
          onclick: interactive && id !== LADDER ? () => { st.guideY = y; ctx.save(); keepFocus(() => renderGel(ctx)); } : null,
        }));
      }
    });
    if (mode === "long" && lost) parts.push(s("text", { x: W / 2 + 20, y: layout.gelBottom + 16, "text-anchor": "middle", class: "lm-gel-msg" }, "↓ 有些條帶已經跑出膠外"));
    if (mode === "short") parts.push(s("text", { x: W / 2 + 20, y: layout.gelBottom / 2 + 40, "text-anchor": "middle", class: "lm-gel-msg" }, "條帶擠在一起，分不開"));
  }
  if (interactive && st.guideY != null) {
    parts.push(s("line", { x1: 4, y1: st.guideY, x2: W - 4, y2: st.guideY, class: "lm-guide" }));
  }
  const label = mode === "normal"
    ? `電泳結果。由上而下是${[...loci.keys()].sort((a, b) => layout.top[a] - layout.top[b]).map((i) => loci[i].name).join("、")}；${lanes.map((id) => (id === LADDER ? "標準" : id)).join("、")}。各樣本的數字請看下方表格。`
    : mode === "short" ? "電泳結果：條帶擠在一起" : mode === "long" ? "電泳結果：部分條帶跑出膠外" : "電泳結果：沒有條帶";
  return s("svg", { viewBox: `0 0 ${W} ${H}`, class: "lm-gel-svg", role: "img", "aria-label": label }, parts);
}
