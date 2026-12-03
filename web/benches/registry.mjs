// 實驗台登記表：每一台的名稱、圖示、說明、畫面，以及「教師預設進度：直接完成」。
// 各案件用 case.json 的 benchOrder 指定要用哪幾台（沒寫就是血型、系譜、電泳）。
// 新增實驗台：寫好 web/benches/<名稱>.mjs（匯出 render 與 complete），在這裡登記即可。

import { renderBlood, completeBlood } from "./blood.mjs";
import { renderPedigree, completePedigree } from "./pedigree.mjs";
import { renderGel, completeGel } from "./gel.mjs";
import { renderSequence, completeSequence } from "./sequence.mjs";
import { renderLarva, completeLarva } from "./larva.mjs";

export const BENCH_INFO = {
  blood: { icon: "🧫", title: "血型台", desc: "滴抗 A、抗 B 血清，判讀凝集", render: renderBlood, complete: completeBlood },
  pedigree: { icon: "🌳", title: "系譜台", desc: "讀訪談，標出誰患病、誰一定帶因", render: renderPedigree, complete: completePedigree },
  gel: { icon: "🔬", title: "電泳台", desc: "點樣、通電、逐位點讀膠", render: renderGel, complete: completeGel },
  sequence: { icon: "🔤", title: "序列比對台", desc: "逐一比對序列，點出不同的鹼基", render: renderSequence, complete: completeSequence },
  larva: { icon: "🪰", title: "蠅蛆發育台", desc: "挑最老的蛆、算積溫，推算死亡時間", render: renderLarva, complete: completeLarva },
};

export const DEFAULT_ORDER = ["blood", "pedigree", "gel"];

/** 這一案要用的實驗台（依順序）。 */
export function benchOrder(C) {
  return (C?.benchOrder ?? DEFAULT_ORDER).filter((b) => BENCH_INFO[b]);
}
