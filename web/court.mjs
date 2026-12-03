// 法庭：學生替每項證物組推論卡（原理＋推論）、選強度、選結論，送交審判長。
// 判定交給 lib/judge.mjs（規格書 5.3）；這裡只負責介面、紀錄與標示漏洞位置。
// 教師設定：網址加 ?hints=off 關閉提示升級（永遠只給反問，但次數照樣記錄）。

import { h, mount, rich } from "./dom.mjs";
import { shell, narration, keepFocus, focusHeading, openSheet, shuffled } from "./ui.mjs";
import { judge, recordRejection, conclusionQuestions } from "../lib/judge.mjs";
import { benchOrder } from "./benches/registry.mjs";

export function courtState(ctx) {
  const P = ctx.P;
  P.court ??= { cards: [], strengths: {}, conclusion: {}, history: {}, submissions: [], closed: false, last: null };
  return P.court;
}

export function benchesDone(P, C) {
  return benchOrder(C).every((b) => P.benches?.[b]?.done);
}

/** 送審（也給教師預設進度用）。 */
export function submitReport(ctx) {
  const { C, params } = ctx;
  const st = courtState(ctx);
  const sub = { cards: st.cards, strengths: st.strengths, conclusion: st.conclusion };
  const r = judge(C, sub, { history: st.history, escalate: params.get("hints") !== "off" });
  const entry = { t: Date.now(), verdict: r.verdict, hole: r.hole ?? null, level: r.level ?? null, misconception: r.misconception ?? null, given: r.given ?? null, cards: st.cards.length };
  st.submissions.push(entry);
  if (r.verdict === "reject") {
    st.history = recordRejection(st.history, r);
    const k = r.cardIndex != null ? st.cards[r.cardIndex] : null;
    st.last = { verdict: "reject", hole: r.hole, ruleName: r.ruleName, line: r.line, level: r.level, evidence: r.evidence ?? null,
      cardKey: k ? `${k.principle}|${k.inference}` : null, n: st.submissions.length };
  } else if (r.verdict === "close") {
    st.closed = true;
    st.closedAt = entry.t;
    st.last = { verdict: "close", closing: r.closing, annotations: r.annotations, n: st.submissions.length };
  } else {
    st.last = { verdict: "invalid", line: "報告格式有問題，請重新整理頁面再試一次。", n: st.submissions.length };
  }
  ctx.save();
  return r;
}

export function renderCourt(ctx, { first = false } = {}) {
  const { C, P } = ctx;
  const st = courtState(ctx);
  const R = C.reasoning;
  const redraw = () => keepFocus(() => renderCourt(ctx));
  const locked = st.closed;
  const byId = new Map(R.evidence.flatMap((ev) => [...ev.principles, ...ev.inferences].map((x) => [x.id, x])));

  if (!benchesDone(P, C) && !P.teacher) {
    mount(ctx.root, shell({
      title: "法庭", sub: ctx.sub(), onSettings: ctx.onSettings,
      main: [h("h1", { class: "lm-page-title" }, "法庭"), h("p", null, "三個實驗台都完成後，才能把鑑定報告送進法庭。")],
      footer: h("a", { class: "rt-btn primary", href: "#/bag" }, "回證物袋"),
    }));
    if (first) focusHeading(ctx.root);
    return;
  }

  const last = st.last;
  const hiCard = (k) => last?.verdict === "reject" && last.cardKey === `${k.principle}|${k.inference}`;
  const hiEvidence = (evId) => last?.verdict === "reject" && (
    (["missing", "strength"].includes(last.ruleName) && last.evidence === evId) ||
    (last.ruleName === "noConfirm" && R.evidence.find((e) => e.id === evId)?.expectStrength === "confirm"));

  // ---------- 推論卡組裝抽屜 ----------
  const compose = (evId, editIndex = null) => {
    const ev = R.evidence.find((e) => e.id === evId);
    const draft = editIndex != null ? { ...st.cards[editIndex] } : { evidence: evId, principle: null, inference: null };
    const seed = `${P.group}|${evId}`;
    const principles = shuffled(ev.principles, `${seed}|p`);
    const inferences = shuffled(ev.inferences, `${seed}|i`);
    let close;
    const preview = h("p", { class: "lm-cardtext lm-preview", "aria-live": "polite" });
    const msg = h("p", { class: "st-error", role: "alert", hidden: true });
    const save = h("button", { type: "button", id: "card-save", class: "rt-btn primary", disabled: true }, editIndex != null ? "更新這張卡" : "放進報告");
    const refresh = () => {
      preview.replaceChildren(...sentence(ev, byId.get(draft.principle), byId.get(draft.inference)));
      save.disabled = !draft.principle || !draft.inference;
    };
    const group = (name, label, items, key, prefix) => h("fieldset", { class: "lm-choice-set" },
      h("legend", null, label),
      h("div", { class: "lm-choice-col" }, items.map((x) => h("label", { class: "lm-choice lm-choice-long" },
        h("input", {
          type: "radio", name, id: `${prefix}-${x.id}`, value: x.id, checked: draft[key] === x.id,
          onchange: () => { draft[key] = x.id; msg.hidden = true; refresh(); },
        }),
        h("span", null, x.text),
      ))),
    );
    save.addEventListener("click", () => {
      const dup = st.cards.some((k, i) => i !== editIndex && k.evidence === evId && k.principle === draft.principle && k.inference === draft.inference);
      if (dup) {
        msg.textContent = "報告裡已經有一張一樣的卡了。";
        msg.hidden = false;
        return;
      }
      if (editIndex != null) st.cards[editIndex] = draft;
      else st.cards.push(draft);
      ctx.save();
      close();
      redraw();
    });
    close = openSheet({
      root: ctx.root,
      title: `${editIndex != null ? "修改" : "新增"}推論卡：${ev.name}`,
      body: [
        h("p", { class: "lm-help" }, "選一個「原理」、選一個「推論」，組成一句話。選項順序是打亂的。"),
        group("pick-principle", "因為（原理）", principles, "principle", "pp"),
        group("pick-inference", "推論", inferences, "inference", "pi"),
      ],
      footer: [h("div", { class: "lm-preview-box" }, h("span", { class: "lm-note" }, "預覽"), preview), msg,
        h("div", { class: "lm-btn-row" }, h("button", { type: "button", class: "rt-btn", onclick: () => close() }, "取消"), save)],
    });
    refresh();
  };

  // ---------- 每項證物的區塊 ----------
  const sections = R.evidence.map((ev) => {
    const mine = st.cards.map((k, i) => ({ k, i })).filter(({ k }) => k.evidence === ev.id);
    return h("section", { class: `rt-card lm-ev-section${hiEvidence(ev.id) ? " is-flagged" : ""}`, id: `sec-${ev.id}`, "aria-labelledby": `sec-title-${ev.id}` },
      h("div", { class: "rt-card-head" },
        h("h2", { class: "lm-step-title", id: `sec-title-${ev.id}` }, ev.name),
        h("span", { class: `rt-badge${mine.length && st.strengths[ev.id] ? " ok" : ""}` }, `${mine.length} 張卡`),
      ),
      mine.length
        ? h("ol", { class: "lm-cards" }, mine.map(({ k, i }) => h("li", { id: `card-${i}`, class: `lm-card${hiCard(k) ? " is-flagged" : ""}` },
          h("p", { class: "lm-cardtext" }, sentence(ev, byId.get(k.principle), byId.get(k.inference))),
          !locked && h("div", { class: "lm-card-actions" },
            h("button", { type: "button", class: "rt-btn-small", id: `card-edit-${i}`, onclick: () => compose(ev.id, i) }, "修改"),
            h("button", { type: "button", class: "rt-btn-small", id: `card-del-${i}`, onclick: () => { st.cards.splice(i, 1); ctx.save(); redraw(); } }, "刪除"),
          ),
          hiCard(k) && h("p", { class: "lm-flag-note" }, "⚠ 審判長指出的是這張卡"),
        )))
        : h("p", { class: "lm-note" }, "還沒有推論卡。這項證物說明了什麼，或說明不了什麼？"),
      !locked && h("button", { type: "button", class: "rt-btn st-block", id: `add-card-${ev.id}`, onclick: () => compose(ev.id) }, "＋ 新增推論卡"),
      h("fieldset", { class: "lm-choice-set" },
        h("legend", null, "這項證物的強度"),
        h("div", { class: "lm-choice-col" }, Object.entries(R.strengths).map(([key, label]) =>
          h("label", { class: `lm-choice${st.strengths[ev.id] === key ? " is-selected" : ""}` },
            h("input", {
              type: "radio", name: `strength-${ev.id}`, id: `st-${ev.id}-${key}`, value: key, checked: st.strengths[ev.id] === key, disabled: locked,
              onchange: () => { st.strengths[ev.id] = key; ctx.save(); redraw(); },
            }), label))),
      ),
    );
  });

  // ---------- 結論 ----------
  const conclusion = h("section", { class: `rt-card${last?.verdict === "reject" && last.ruleName === "wrongConclusion" ? " is-flagged" : ""}`, id: "sec-conclusion" },
    h("h2", { class: "lm-step-title" }, "結論"),
    conclusionQuestions(C).map(({ key: b, label, options }, bi) => h("fieldset", { class: "lm-choice-set" },
      h("legend", null, label),
      h("div", { class: "lm-choice-row" }, options.map((f) => h("label", { class: `lm-choice${st.conclusion[b] === f ? " is-selected" : ""}` },
        h("input", { type: "radio", name: `concl-${bi}`, id: `cc-${bi}-${f}`, value: f, checked: st.conclusion[b] === f, disabled: locked,
          onchange: () => { st.conclusion[b] = f; ctx.save(); redraw(); } }), f))),
    )),
  );

  // ---------- 審判長的意見 ----------
  const verdictPanel = last && h("section", { class: `lm-verdict is-${last.verdict}`, id: "verdict", tabindex: "-1", "aria-live": "polite", "data-hole": last.hole ?? "" },
    h("div", { class: "lm-verdict-head" },
      h("span", { class: "rt-avatar", "aria-hidden": "true" }, "⚖️"),
      h("span", { class: "lm-verdict-who" }, "審判長"),
      h("span", { class: "lm-verdict-stamp" }, last.verdict === "close" ? C.judge.verdicts.close : C.judge.verdicts.reject),
    ),
    last.verdict === "close"
      ? [h("p", { class: "lm-verdict-line" }, last.closing),
        last.annotations?.length > 0 && h("div", { class: "lm-annotations" },
          h("strong", null, "判決書附註"),
          last.annotations.map((a) => h("p", null, a.note))),
        h("a", { class: "rt-btn primary st-block", href: "#/closed", id: "to-closed" }, "看結案揭曉")]
      : [h("p", { class: "lm-verdict-line" }, rich(last.line)),
        h("p", { class: "lm-note" }, `第 ${last.n} 次送審${last.level ? `｜提示 ${last.level}／3` : ""}`),
        jumpButton(last)],
  );

  // 教師選單載入的作答情境：顯示情境名稱與預期，第一次送審後比對結果
  const ls = P.teacher && st.loadedScenario;
  let teacherBanner = null;
  if (ls) {
    const exp = ls.expect;
    const want = exp.verdict === "close" ? `結案${exp.annotations?.length ? `（附註 ${exp.annotations.join("、")}）` : ""}` : `退回（${exp.hole}）`;
    const firstSub = st.submissions[0];
    let verdictLine = null;
    if (firstSub) {
      const gotNotes = (st.last?.verdict === "close" && st.submissions.length === 1 ? st.last.annotations ?? [] : []).map((a) => a.id);
      const ok = firstSub.verdict === exp.verdict && (exp.hole ? firstSub.hole === exp.hole : true)
        && (exp.verdict !== "close" || !exp.annotations || exp.annotations.join() === gotNotes.join());
      const got = firstSub.verdict === "close" ? "結案" : `退回（${firstSub.hole}）`;
      verdictLine = h("p", { class: ok ? "lm-expect-ok" : "lm-expect-bad", id: "scenario-check" }, ok ? `✔ 第一次送審的結果符合預期：${got}` : `✘ 不符合預期：實際是${got}`);
    }
    teacherBanner = h("section", { class: "lm-teacher-banner", id: "scenario-banner" },
      h("strong", null, "教師測試：已載入作答情境"),
      h("p", null, `〔${ls.group}〕${ls.name}`),
      h("p", null, `預期：${want}`),
      verdictLine,
      h("a", { class: "rt-btn-small", href: "#/teacher" }, "回教師選單"),
    );
  }

  mount(ctx.root, shell({
    title: "法庭",
    sub: ctx.sub(),
    onSettings: ctx.onSettings,
    main: [
      h("h1", { class: "lm-page-title" }, "法庭：鑑定報告"),
      teacherBanner,
      narration(C.story.narrator, C.story.benchIntro.court),
      h("p", { class: "lm-help" }, rich("每項證物至少放一張推論卡，並選出它的強度；最後選結論，送交審判長。**答案對但推理有漏洞，一樣會被退回。**")),
      sections,
      conclusion,
      verdictPanel,
      !locked && h("button", { type: "button", id: "court-submit", class: "rt-btn primary st-block", onclick: () => {
        submitReport(ctx);
        redraw();
        const v = document.getElementById("verdict");
        v?.scrollIntoView({ block: "center" });
        v?.focus({ preventScroll: true });
      } }, st.submissions.length ? "修改好了，再送一次" : "送交審判長"),
      locked && h("p", { class: "lm-note" }, "報告已結案，不能再修改。"),
    ],
    footer: h("a", { class: "rt-btn", href: "#/bag" }, "回證物袋"),
  }));
  if (first) focusHeading(ctx.root);
}

/**
 * 「根據〔證物〕，因為〔原理〕，推論：〔推論〕。」
 * （原本是「所以〔推論〕」，但 18 張推論卡的內文自己就帶「所以」，組起來會變成「所以……，所以……」。）
 */
function sentence(ev, p, inf) {
  const blank = (x) => (x ? h("strong", null, x.text) : h("span", { class: "lm-blank" }, "＿＿＿"));
  return ["根據", ev.name.replace(/：.*/, ""), "，因為", blank(p), "，推論：", blank(inf), "。"];
}

/** 退回時，跳到審判長指出的位置。 */
function jumpButton(last) {
  const [selector, label] = last.cardKey ? [".lm-card.is-flagged", "看是哪一張卡"]
    : last.ruleName === "wrongConclusion" ? ["#sec-conclusion", "看結論"]
      : [".lm-ev-section.is-flagged", "看是哪一項證物"];
  return h("button", { type: "button", class: "rt-btn-small", id: "verdict-jump", onclick: () => {
    document.querySelector(selector)?.scrollIntoView({ block: "center" });
  } }, label);
}
