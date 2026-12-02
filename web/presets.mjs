// 教師用的預設進度與作答情境（備課、截圖、示範用）。
// 網址參數 ?teacher=1&preset=… 與教師選單（#/teacher）共用。

import { bloodState } from "./benches/blood.mjs";
import { pedigreeState } from "./benches/pedigree.mjs";
import { gelState, defaultOrder } from "./benches/gel.mjs";
import { courtState, submitReport } from "./court.mjs";
import { submissionFromScenario } from "../lib/judge.mjs";
import { xObligateCarriers } from "../lib/genetics.mjs";

export const PRESETS = [
  { id: "benches", title: "三個實驗台都完成", desc: "可以直接進法庭" },
  { id: "report", title: "正確報告（尚未送審）", desc: "每項證物一張主卡，強度與結論都對" },
  { id: "rejected", title: "被林先生主陷阱退回一次", desc: "看退回畫面與紅框標示" },
  { id: "closed", title: "第一次送審就結案", desc: "看結案頁" },
  { id: "reviewed", title: "被退回兩次後改對結案", desc: "看結案頁的辦案回顧" },
];
const COURT_PRESETS = ["report", "rejected", "closed", "reviewed"];

/** 清掉這台裝置的作答進度，但保留組別代碼、教師身分與開始時間。 */
export function resetProgress(P) {
  for (const k of ["benches", "court", "timeline"]) delete P[k];
  P.seen = {};
  P.opened = [];
}

/** 正確報告：每項證物放一張主卡（搭它可接受的第一個原理），強度與結論都正確。 */
export function correctReport(C) {
  return {
    cards: C.reasoning.evidence.map((ev) => {
      const key = ev.inferences.find((i) => i.kind === "key");
      return { evidence: ev.id, principle: key.needsAnyOf[0], inference: key.id };
    }),
    strengths: Object.fromEntries(C.reasoning.evidence.map((ev) => [ev.id, ev.expectStrength])),
    conclusion: { ...C.solution },
  };
}

/** 把某個實驗台（或全部）設成已完成。 */
export function completeBenches(ctx, which = ["blood", "pedigree", "gel"]) {
  const { C, P } = ctx;
  P.seen.briefing = true;
  if (which.includes("blood")) {
    const st = bloodState(ctx);
    for (const b of C.babies) {
      st.added[b] = { A: true, B: true };
      st.answer[b] = C.people[b].abo;
      st.correct[b] = true;
    }
    st.done = true;
  }
  if (which.includes("pedigree")) {
    const st = pedigreeState(ctx);
    for (const ch of C.benches.pedigree.charts) for (const n of ch.nodes) st.status[n.person] = C.people[n.person].g6pd;
    st.carriers = xObligateCarriers(C.people, C.babies);
    Object.assign(st, { phase: "done", done: true, wrong: [], msg: null });
  }
  if (which.includes("gel")) {
    const st = gelState(ctx);
    for (const b of C.babies) st.reads[b] = C.evidence.str.profiles[b].map((p) => [...p]);
    Object.assign(st, { order: defaultOrder(C), electrode: "bottom", time: C.benches.gel.goodTime, run: { mode: "normal" }, phase: "done", done: true, msg: null, wrongCells: [] });
  }
}

/** 套用預設進度：blood｜pedigree｜gel（可用逗號串接）、benches、report、rejected、closed、reviewed。 */
export function applyPreset(ctx, preset) {
  if (!preset) return;
  const { C } = ctx;
  const isCourt = COURT_PRESETS.includes(preset);
  completeBenches(ctx, preset === "benches" || isCourt ? ["blood", "pedigree", "gel"] : preset.split(","));
  if (!isCourt) return;
  const st = courtState(ctx);
  const ok = correctReport(C);
  Object.assign(st, { cards: ok.cards.map((k) => ({ ...k })), strengths: { ...ok.strengths }, conclusion: { ...ok.conclusion } });
  if (preset === "rejected" || preset === "reviewed") {
    // 林先生的主陷阱：「爸爸有蠶豆症所以是林家的」，結論也跟著錯
    const scenario = trapScenario(C);
    st.cards = scenario.cards;
    st.conclusion = scenario.conclusion;
  }
  if (preset !== "report") submitReport(ctx);
  if (preset === "reviewed") {
    // 再被同一個陷阱退回一次，然後改成正確報告結案
    submitReport(ctx);
    st.cards = ok.cards;
    st.conclusion = ok.conclusion;
    submitReport(ctx);
  }
}

/** 主陷阱的報告：證物二用「性聯病可以父傳子」＋「林先生有蠶豆症，所以甲是林家的」，結論兩個嬰兒對調。 */
function trapScenario(C) {
  const ok = correctReport(C);
  const ev = C.reasoning.evidence.find((e) => e.source === "g6pd");
  const i = C.reasoning.evidence.indexOf(ev);
  const trap = ev.inferences.find((x) => x.kind === "trap" && x.misconception === "GF-08");
  const principle = ev.principles.find((x) => x.kind === "trap" && x.misconception === "GF-08") ?? ev.principles.find((x) => x.kind === "ok");
  ok.cards[i] = { evidence: ev.id, principle: principle.id, inference: trap.id };
  ok.conclusion = Object.fromEntries(C.babies.map((b) => [b, Object.keys(C.families).find((f) => f !== C.solution[b])]));
  return ok;
}

/** 教師選單可載入的作答情境（「格式錯誤」那類學生在畫面上做不出來，不列）。 */
export function usableScenarios(scenarios) {
  return scenarios.filter((s) => s.expect.verdict !== "invalid");
}

/** 載入一個作答情境：清空進度、實驗台設成完成、把情境的報告放進法庭（尚未送審）。 */
export function loadScenario(ctx, sc) {
  const { C, P } = ctx;
  resetProgress(P);
  completeBenches(ctx);
  const sub = submissionFromScenario(C, sc);
  const st = courtState(ctx);
  Object.assign(st, {
    cards: sub.cards, strengths: sub.strengths, conclusion: sub.conclusion,
    history: {}, submissions: [], closed: false, last: null,
    loadedScenario: { group: sc.group, name: sc.name, expect: sc.expect },
  });
  ctx.save();
}
