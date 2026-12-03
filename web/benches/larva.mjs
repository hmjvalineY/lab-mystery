// 蠅蛆發育台（教學用簡化數據）：挑出最老的蛆 → 判斷齡期 → 算每天的有效積溫 → 倒推最晚產卵日 → 定出死亡時間範圍。
// 讀 evidence.larva；計算與檢查程式共用 lib/larva.mjs。
// 這一台只算出「死亡時間範圍」；和誰的不在場證明有關，留到法庭判斷。

import { h, mount, rich } from "../dom.mjs";
import { shell, narration, feedback, stepHead, keepFocus, focusHeading } from "../ui.mjs";
import { larvaAnalysis, effectiveDD, cumulativeBack } from "../../lib/larva.mjs";

export function larvaState(ctx) {
  const P = ctx.P;
  P.benches ??= {};
  P.benches.larva ??= { pick: null, stage: null, eff: {}, lay: null, range: null, ok: {}, attempts: {}, msg: {}, wrongDays: [], done: false, log: [] };
  return P.benches.larva;
}

/** 死亡時間範圍的選項（正解＋三種常見錯誤）。 */
export function rangeOptions(L, A) {
  const d = (i) => L.days[i].date;
  const [s, e] = A.window;
  return [
    { id: "window", text: `${d(s)}～${d(e)} 之間`, ok: true },
    { id: "exact", text: `剛好在 ${d(e)}`, misconception: "GF-35", hint: "蛆的年齡只能推出「最晚」是哪一天：蒼蠅可能晚一點才來產卵。再配合最後一次看到牠活著的日子，寫成一段範圍。" },
    { id: "after", text: `${d(e)} 之後`, hint: "產卵日是死亡「最晚」的那一天；死亡不會比產卵還晚。" },
    { id: "before", text: `${d(s)} 之前`, hint: `${d(s)} 還有人看到牠活著，死亡不會早於這一天。` },
  ];
}

/** 教師預設進度：直接設成完成。 */
export function completeLarva(ctx) {
  const L = ctx.C.evidence.larva;
  const A = larvaAnalysis(L);
  const st = larvaState(ctx);
  st.pick = A.oldestIndex;
  st.stage = A.stage.name;
  L.days.forEach((day, i) => { if (i >= A.lay) st.eff[i] = effectiveDD(day.mean, L.baseTemp); });
  st.lay = A.lay;
  st.range = "window";
  st.ok = { pick: true, stage: true, eff: true, lay: true, range: true };
  st.done = true;
}

export function renderLarva(ctx, { first = false } = {}) {
  const { C } = ctx;
  const L = C.evidence.larva;
  const A = larvaAnalysis(L);
  const st = larvaState(ctx);
  const days = L.days;
  const redraw = () => keepFocus(() => renderLarva(ctx));
  const tries = (k) => (st.attempts[k] = (st.attempts[k] ?? 0) + 1);
  const finish = (k, ok, msg) => {
    st.log.push({ t: Date.now(), step: k, ok });
    if (ok) {
      st.ok[k] = true;
      st.msg[k] = null;
    } else st.msg[k] = msg;
    ctx.save();
    redraw();
  };
  const fb = (k) => st.msg[k] && feedback("incorrect", st.msg[k].title, ...st.msg[k].lines);
  const stepState = (k, prev) => (st.ok[k] ? "done" : prev ? "active" : "todo");
  // 推算期間：從發現前一天往回到最晚產卵日（再多列一天，學生才看得出「已經夠了」）
  const from = Math.max(0, A.lay - 1);
  const rows = days.map((d, i) => ({ ...d, i })).filter((d) => d.i >= from).reverse();

  // ---------- 1. 挑標本 ----------
  const pickCard = h("section", { class: `rt-card${st.ok.pick ? " is-passed" : ""}` },
    stepHead(1, "挑出要用來推算的蛆", stepState("pick", true)),
    h("p", { class: "lm-help" }, `屍體上採到 ${L.specimens.length} 隻${L.fly}的幼蟲，已經量好體長。推算死亡時間要用哪一隻？`),
    h("div", { class: "lm-choice-row" }, L.specimens.map((len, i) =>
      h("label", { class: `lm-choice${st.pick === i ? " is-selected" : ""}` },
        h("input", { type: "radio", name: "larva-pick", id: `larva-pick-${i}`, value: String(i), checked: st.pick === i, disabled: st.ok.pick,
          onchange: () => { st.pick = i; st.msg.pick = null; ctx.save(); redraw(); } }),
        `${len} mm`))),
    !st.ok.pick && h("button", {
      type: "button", class: "rt-btn primary st-block", id: "larva-pick-check", disabled: st.pick == null,
      onclick: () => {
        tries("pick");
        const len = L.specimens[st.pick];
        finish("pick", st.pick === A.oldestIndex, {
          title: "這一隻不是最好的選擇",
          lines: [len === Math.min(...L.specimens) ? "最小的蛆是最晚孵化的，只能說明蒼蠅「還在」產卵。" : "還有比牠更大的蛆。",
            "最大、最老的蛆，來自最早來產卵的蒼蠅，才能推出屍體「至少」死了多久。"],
        });
      },
    }, "確認"),
    st.ok.pick && h("p", { class: "lm-note" }, `用最大的一隻：${A.oldest} mm。`),
    fb("pick"),
  );

  // ---------- 2. 齡期 ----------
  const stageCard = st.ok.pick && h("section", { class: `rt-card${st.ok.stage ? " is-passed" : ""}` },
    stepHead(2, "判斷齡期", stepState("stage", st.ok.pick)),
    h("div", { class: "lm-table-wrap" }, h("table", { class: "lm-table" },
      h("caption", { class: "lm-note", style: "text-align:left" }, `${L.fly}的發育（教學用簡化數據；發育下限 ${L.baseTemp} °C）`),
      h("thead", null, h("tr", null, ["齡期", "體長", "從產卵起需要的積溫", "課本：25 °C 時約"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, L.stages.map((sg) => h("tr", null,
        h("th", { scope: "row" }, sg.name), h("td", null, `${sg.minLen}–${sg.maxLen} mm`), h("td", null, `${sg.dd} 度日`), h("td", null, `${sg.typicalDays} 天`)))),
    )),
    h("fieldset", { class: "lm-choice-set" },
      h("legend", null, `${A.oldest} mm 的蛆是哪一個齡期？`),
      h("div", { class: "lm-choice-row" }, L.stages.map((sg, i) =>
        h("label", { class: `lm-choice${st.stage === sg.name ? " is-selected" : ""}` },
          h("input", { type: "radio", name: "larva-stage", id: `larva-stage-${i}`, value: sg.name, checked: st.stage === sg.name, disabled: st.ok.stage,
            onchange: () => { st.stage = sg.name; st.msg.stage = null; ctx.save(); redraw(); } }),
          sg.name))),
    ),
    !st.ok.stage && h("button", {
      type: "button", class: "rt-btn primary st-block", id: "larva-stage-check", disabled: !st.stage,
      onclick: () => { tries("stage"); finish("stage", st.stage === A.stage.name, { title: "齡期不對", lines: [`把 ${A.oldest} mm 拿去對表格的「體長」欄，看落在哪一列。`] }); },
    }, "確認"),
    st.ok.stage && h("p", { class: "lm-note" }, rich(`${A.stage.name}：從產卵起至少要累積 **${A.need} 度日**。`)),
    fb("stage"),
  );

  // ---------- 3. 有效積溫 ----------
  const effOptions = (mean) => [...new Set([mean, mean - L.baseTemp, 0])];
  const effCard = st.ok.stage && h("section", { class: `rt-card${st.ok.eff ? " is-passed" : ""}` },
    stepHead(3, "算出每一天的有效積溫", stepState("eff", st.ok.stage)),
    h("p", { class: "lm-help" }, rich(`蛆是變溫動物，天氣越暖長得越快。每一天的**有效積溫**＝當天平均溫度 − 發育下限 ${L.baseTemp} °C；低於下限的日子幾乎不發育，算 0。從發現的前一天往回填。`)),
    h("div", { class: "lm-larva-days" }, rows.map((d) => {
      const wrong = st.wrongDays.includes(d.i);
      return h("fieldset", { class: `lm-larva-day${wrong ? " is-wrong" : ""}` },
        h("legend", null, `${d.date}　平均 ${d.mean} °C`),
        h("div", { class: "lm-choice-row" }, effOptions(d.mean).map((v) =>
          h("label", { class: `lm-choice${st.eff[d.i] === v ? " is-selected" : ""}` },
            h("input", { type: "radio", name: `eff-${d.i}`, id: `eff-${d.i}-${v}`, value: String(v), checked: st.eff[d.i] === v, disabled: st.ok.eff,
              onchange: () => { st.eff[d.i] = v; st.wrongDays = st.wrongDays.filter((x) => x !== d.i); st.msg.eff = null; ctx.save(); redraw(); } }),
            `${v}`))),
        wrong && h("span", { class: "lm-read-flag" }, "算錯"),
      );
    })),
    !st.ok.eff && h("button", {
      type: "button", class: "rt-btn primary st-block", id: "larva-eff-check", disabled: rows.some((d) => st.eff[d.i] == null),
      onclick: () => {
        const n = tries("eff");
        const wrong = rows.filter((d) => st.eff[d.i] !== effectiveDD(d.mean, L.baseTemp)).map((d) => d.i);
        st.wrongDays = n >= 2 ? wrong : [];
        const usedRaw = wrong.some((i) => st.eff[i] === days[i].mean);
        const negative = wrong.some((i) => st.eff[i] < 0);
        finish("eff", !wrong.length, {
          title: `有 ${wrong.length} 天算錯了`,
          lines: [
            usedRaw ? `有效積溫不是平均溫度本身，要先減掉發育下限 ${L.baseTemp} °C。` : null,
            negative ? `平均溫度低於 ${L.baseTemp} °C 的日子，蛆幾乎不發育，算 0，不是負的。` : null,
            n >= 2 ? "紅框標出的是算錯的日子。" : "一天一天檢查：平均溫度 − 發育下限，低於下限算 0。",
          ],
        });
      },
    }, "確認積溫"),
    fb("eff"),
  );

  // ---------- 4. 倒推產卵日 ----------
  const cum = cumulativeBack(days, L.baseTemp);
  const layCard = st.ok.eff && h("section", { class: `rt-card${st.ok.lay ? " is-passed" : ""}` },
    stepHead(4, "往回累加，找出最晚的產卵日", stepState("lay", st.ok.eff)),
    h("p", { class: "lm-help" }, rich(`從發現的前一天往回累加有效積溫，**第一次達到 ${A.need} 度日**的那一天，就是蒼蠅最晚的產卵日。`)),
    h("div", { class: "lm-table-wrap" }, h("table", { class: "lm-table" },
      h("thead", null, h("tr", null, ["日期", "有效積溫", "往回累加"].map((t) => h("th", { scope: "col" }, t)))),
      h("tbody", null, rows.map((d) => h("tr", null, h("th", { scope: "row" }, d.date), h("td", null, `${effectiveDD(d.mean, L.baseTemp)}`), h("td", null, `${cum[d.i]}`)))),
    )),
    h("fieldset", { class: "lm-choice-set" },
      h("legend", null, "最晚的產卵日是哪一天？"),
      h("div", { class: "lm-choice-row" }, rows.map((d) =>
        h("label", { class: `lm-choice${st.lay === d.i ? " is-selected" : ""}` },
          h("input", { type: "radio", name: "larva-lay", id: `lay-${d.i}`, value: String(d.i), checked: st.lay === d.i, disabled: st.ok.lay,
            onchange: () => { st.lay = d.i; st.msg.lay = null; ctx.save(); redraw(); } }),
          d.date))),
    ),
    !st.ok.lay && h("button", {
      type: "button", class: "rt-btn primary st-block", id: "larva-lay-check", disabled: st.lay == null,
      onclick: () => {
        tries("lay");
        finish("lay", st.lay === A.lay, {
          title: "不是這一天",
          lines: [cum[st.lay] < A.need ? `累加到 ${days[st.lay].date} 只有 ${cum[st.lay]} 度日，還不夠 ${A.need}。` : `累加到 ${days[st.lay].date} 已經超過 ${A.need} 度日，但更晚的一天就已經夠了。`,
            "要找的是「第一次」達到所需積溫的那一天。"],
        });
      },
    }, "確認"),
    st.ok.lay && h("p", { class: "lm-note" }, rich(`往回累加到 **${days[A.lay].date}** 達到 ${cum[A.lay]} 度日：蒼蠅最晚在這一天產卵。`)),
    fb("lay"),
  );

  // ---------- 5. 死亡時間範圍 ----------
  const opts = rangeOptions(L, A);
  const rangeCard = st.ok.lay && h("section", { class: `rt-card${st.ok.range ? " is-passed" : ""}` },
    stepHead(5, "定出死亡時間範圍", stepState("range", st.ok.lay)),
    h("p", { class: "lm-help" }, rich(`${L.lastSeenNote}`)),
    h("fieldset", { class: "lm-choice-set" },
      h("legend", null, "這隻動物最可能在什麼時候死亡？"),
      h("div", { class: "lm-choice-col" }, opts.map((o) =>
        h("label", { class: `lm-choice${st.range === o.id ? " is-selected" : ""}` },
          h("input", { type: "radio", name: "larva-range", id: `range-${o.id}`, value: o.id, checked: st.range === o.id, disabled: st.ok.range,
            onchange: () => { st.range = o.id; st.msg.range = null; ctx.save(); redraw(); } }),
          o.text))),
    ),
    !st.ok.range && h("button", {
      type: "button", class: "rt-btn primary st-block", id: "larva-range-check", disabled: !st.range,
      onclick: () => {
        tries("range");
        const o = opts.find((x) => x.id === st.range);
        if (o.ok) {
          st.done = true;
          st.doneAt ??= Date.now();
        }
        finish("range", !!o.ok, { title: "再想一想", lines: [o.hint] });
      },
    }, "確認"),
    fb("range"),
  );

  const [ws, we] = A.window;
  mount(ctx.root, shell({
    title: "蠅蛆發育台",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("h1", { class: "lm-page-title" }, "蠅蛆發育台"),
      narration(C.story.narrator, C.story.benchIntro.larva),
      h("p", { class: "lm-badge-note" }, "⚠ 本台的發育數據是教學用簡化數據，不是真實鑑定標準。"),
      pickCard, stageCard, effCard, layCard, rangeCard,
      st.done && feedback("correct", "死亡時間推算完成", `死亡時間範圍：**${days[ws].date}～${days[we].date}**。結果已經記到證物一。`,
        "接下來想一想：這段時間裡，誰有不在場證明？留到法庭上回答。"),
    ],
    footer: h("a", { class: `rt-btn${st.done ? " primary" : ""}`, href: "#/bag" }, st.done ? "完成，回證物袋" : "回證物袋"),
  }));
  if (first) focusHeading(ctx.root);
}
