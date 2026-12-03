// 教師用的預設進度與作答情境（備課、截圖、示範用）。
// 網址參數 ?teacher=1&preset=… 與教師選單（#/teacher）共用。

import { courtState, submitReport } from "./court.mjs";
import { submissionFromScenario, conclusionQuestions } from "../lib/judge.mjs";
import { BENCH_INFO, benchOrder } from "./benches/registry.mjs";

export const PRESETS = [
  { id: "benches", title: "所有實驗台都完成", desc: "可以直接進法庭" },
  { id: "report", title: "正確報告（尚未送審）", desc: "每項證物一張主卡，強度與結論都對" },
  { id: "rejected", title: "被主陷阱退回一次", desc: "看退回畫面與紅框標示" },
  { id: "closed", title: "第一次送審就結案", desc: "看結案頁" },
  { id: "reviewed", title: "被退回兩次後改對結案", desc: "看結案頁的辦案回顧" },
];
const COURT_PRESETS = ["report", "rejected", "closed", "reviewed"];

/** 清掉這台裝置這一案的作答進度，但保留組別代碼、教師身分與開始時間。 */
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

/** 把指定的實驗台（預設：這一案全部）設成已完成。 */
export function completeBenches(ctx, which = benchOrder(ctx.C)) {
  ctx.P.seen.briefing = true;
  for (const b of which) if (benchOrder(ctx.C).includes(b)) BENCH_INFO[b].complete(ctx);
}

/** 套用預設進度：實驗台名稱（可用逗號串接）、benches、report、rejected、closed、reviewed。 */
export function applyPreset(ctx, preset) {
  if (!preset) return;
  const { C } = ctx;
  const isCourt = COURT_PRESETS.includes(preset);
  completeBenches(ctx, preset === "benches" || isCourt ? benchOrder(C) : preset.split(","));
  if (!isCourt) return;
  const st = courtState(ctx);
  const ok = correctReport(C);
  Object.assign(st, { cards: ok.cards.map((k) => ({ ...k })), strengths: { ...ok.strengths }, conclusion: { ...ok.conclusion } });
  if (preset === "rejected" || preset === "reviewed") {
    const t = trapReport(C);
    st.cards = t.cards;
    st.conclusion = t.conclusion;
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

/**
 * 主陷阱的報告：把一張主卡換成案件指定的示範陷阱（reasoning.demoTrap），結論也換成錯的。
 * 沒有指定時，用第一張誘答推論搭它那項證物的第一個正確原理。
 */
function trapReport(C) {
  const ok = correctReport(C);
  const demo = C.reasoning.demoTrap;
  const ev = demo ? C.reasoning.evidence.find((e) => e.inferences.some((x) => x.id === demo.inference))
    : C.reasoning.evidence.find((e) => e.inferences.some((x) => x.kind === "trap"));
  const i = C.reasoning.evidence.indexOf(ev);
  const inference = demo?.inference ?? ev.inferences.find((x) => x.kind === "trap").id;
  const principle = demo?.principle ?? ev.principles.find((x) => x.kind === "ok").id;
  ok.cards[i] = { evidence: ev.id, principle, inference };
  ok.conclusion = wrongConclusion(C);
  return ok;
}

/** 一個錯的結論：每一題都選一個不是正解的選項。 */
export function wrongConclusion(C) {
  return Object.fromEntries(conclusionQuestions(C).map(({ key, options }) => [key, options.find((o) => o !== C.solution[key]) ?? C.solution[key]]));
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
