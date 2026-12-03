#!/usr/bin/env node
// 案件產生器：依「情境設定」產生新的案件（case.json、作答情境、推論卡庫審閱稿），並更新 cases/index.json。
// 用法：npm run generate          產生全部
//       npm run generate -- case05 只產生一案
// 每一案產生後立刻跑一致性檢查（tools/check-case.mjs）；有任何錯誤就停下來，不寫出錯的案子。
// 第一案（case01）是手寫的，不會被覆蓋。
//
// A 類（親子鑑定，實驗台：血型、系譜、電泳）的設定項目：
//   setting   情境（見 SETTINGS）
//   fams      兩家姓氏 [A, B]：A 是第一個孩子的親生家庭
//   kids      2（兩名嬰兒抱錯）或 1（一個孩子、兩對自稱的父母）
//   trait     g6pd｜hemophilia｜colorblind（紅綠色盲只用在大一點的孩子）
//   blood     indistinguishable（血型無法區分）｜exclude（血型可以排除某一家）
//   xlinked   support（系譜支持 A 家）｜tie（兩位母親帶因機率相同，無法區分）
//   lure      none｜husband（B 家父親也有這個病：「一定是我遺傳的」陷阱）
//   seed      亂數種子（決定血型與 STR 數據）

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { aboCompatibility, strCompare, strSharedBands, xObligateCarriers, seqDiff } from "../lib/genetics.mjs";
import { larvaAnalysis } from "../lib/larva.mjs";
import { checkCase } from "./check-case.mjs";
import { renderCards } from "./render-cards.mjs";
import { VARIANTS } from "./case-variants.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const HANDBOOK = "../../迷思概念手冊_遺傳與鑑識篇.md";

// ---------- 小工具 ----------

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const int = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));

// ---------- 性狀 ----------

export const TRAITS = {
  g6pd: {
    info: { name: "G6PD 缺乏症", short: "蠶豆症", inheritance: "XR" },
    diagnosis: "國小的時候驗出蠶豆症，從小就不能吃蠶豆、不能碰樟腦丸",
    brother: "小時候吃了蠶豆，臉色發黃送急診，才知道是蠶豆症。",
    grandpa: "我媽說外公一輩子都不碰蠶豆",
    brother2: "小時候感冒吃了藥，突然臉色發白、尿變成深色，送醫才知道是蠶豆症。",
    grandpa2: "我媽說外公年輕時吃了一盤炒蠶豆就住院了",
    none: "發過病",
    noun: "這種病",
    newborn: true,
  },
  hemophilia: {
    info: { name: "血友病 A", short: "血友病", inheritance: "XR" },
    diagnosis: "小時候拔牙，血流了好幾天才止住，檢查後才知道是血友病",
    brother: "小時候跌倒，膝蓋腫得很大，送醫後才知道是血友病。",
    grandpa: "我媽說外公年輕時關節常常腫痛，要定期打凝血因子",
    brother2: "國小打預防針，針孔附近瘀青了好幾天，檢查後才知道是血友病。",
    grandpa2: "我媽說外公以前只要輕輕撞到，就會一大片瘀青",
    none: "這個病",
    noun: "這種病",
    newborn: true,
  },
  colorblind: {
    info: { name: "紅綠色盲", short: "紅綠色盲", inheritance: "XR" },
    diagnosis: "國中健康檢查才發現自己是紅綠色盲",
    brother: "小時候常把紅色和綠色的蠟筆拿錯，檢查後才知道是紅綠色盲。",
    grandpa: "我媽說外公一直分不清紅綠燈的顏色，都是看燈的位置",
    brother2: "畫畫時總把樹葉塗成咖啡色，老師提醒後去檢查，才知道是紅綠色盲。",
    grandpa2: "我媽說外公年輕時想當電工，卻因為分不清電線的顏色沒考上",
    none: "這個問題",
    noun: "紅綠色盲",
    newborn: false,
  },
};

/** 待鑑定孩子的檢查報告（證物二）。 */
function notice(trait, kid, wearer, kids, age) {
  if (kids === 2) {
    const who = `受檢者：${wearer.mom}之子（手環：${wearer.s}）`;
    if (trait === "g6pd") {
      return { title: `新生兒篩檢結果通知（${kid}）`, flag: "bad", lines: [who, "檢查項目：葡萄糖-6-磷酸去氫酶（G6PD）缺乏症", "結果：疑似陽性，已於複檢確診。", "照護提醒：避免接觸樟腦丸（萘丸）、紫藥水；避免食用蠶豆及其製品；就醫時主動告知醫師。"] };
    }
    return { title: `凝血檢查報告（${kid}）`, flag: "bad", lines: [who, "檢查原因：注射維生素 K 後針孔持續滲血", "結果：第八凝血因子活性偏低，診斷為血友病 A。", "照護提醒：避免碰撞與肌肉注射；受傷或手術前須先告知醫師。"] };
  }
  if (trait === "colorblind") {
    return { title: `學校色覺檢查結果（${kid}）`, flag: "bad", lines: [`受檢者：${kid}（${age} 歲）`, "檢查方式：石原氏色覺檢查表", "結果：紅綠色覺異常，建議至眼科複查。"] };
  }
  if (trait === "hemophilia") {
    return { title: `醫院檢查報告（${kid}）`, flag: "bad", lines: [`受檢者：${kid}（約 ${age} 歲）`, "檢查原因：跌倒後膝蓋腫脹、瘀青久久不退", "結果：第八凝血因子活性偏低，診斷為血友病 A。"] };
  }
  return { title: `醫院檢查報告（${kid}）`, flag: "bad", lines: [`受檢者：${kid}（約 ${age} 歲）`, "檢查項目：葡萄糖-6-磷酸去氫酶（G6PD）", "結果：G6PD 缺乏症。"] };
}

// ---------- 系譜範本 ----------
// P1：先生的父母、太太的父母與兩個弟弟（太太娘家沒有患者 → 帶因機率不明、偏低）
// P2：太太的外公與哥哥患病 → 太太的媽媽必為帶因者，太太帶因機率 1/2

function familyP1(s, husbandAffected) {
  const n = (x) => `${s}${x}`;
  const people = {
    [n("先生的爸爸")]: { sex: "M", trait: "normal" },
    [n("先生的媽媽")]: { sex: "F", trait: "normal" },
    [n("太太的爸爸")]: { sex: "M", trait: "normal" },
    [n("太太的媽媽")]: { sex: "F", trait: "normal" },
    [n("先生")]: { sex: "M", trait: husbandAffected ? "affected" : "normal", father: n("先生的爸爸"), mother: n("先生的媽媽") },
    [n("太太")]: { sex: "F", trait: "normal", father: n("太太的爸爸"), mother: n("太太的媽媽") },
    [n("太太的大弟")]: { sex: "M", trait: "normal", father: n("太太的爸爸"), mother: n("太太的媽媽") },
    [n("太太的二弟")]: { sex: "M", trait: "normal", father: n("太太的爸爸"), mother: n("太太的媽媽") },
  };
  const chart = {
    width: 360, height: 260,
    nodes: [
      { person: n("先生的爸爸"), x: 40, y: 40, label: [`${s}先生`, "的爸爸"] },
      { person: n("先生的媽媽"), x: 110, y: 40, label: [`${s}先生`, "的媽媽"] },
      { person: n("太太的爸爸"), x: 220, y: 40, label: [`${s}太太`, "的爸爸"] },
      { person: n("太太的媽媽"), x: 300, y: 40, label: [`${s}太太`, "的媽媽"] },
      { person: n("先生"), x: 75, y: 130, label: [`${s}先生`] },
      { person: n("太太"), x: 190, y: 130, label: [`${s}太太`] },
      { person: n("太太的大弟"), x: 260, y: 130, label: ["大弟"] },
      { person: n("太太的二弟"), x: 320, y: 130, label: ["二弟"] },
    ],
    couples: [[n("先生的爸爸"), n("先生的媽媽")], [n("太太的爸爸"), n("太太的媽媽")], [n("先生"), n("太太")]],
    unknownChild: { x: 132, y: 220, label: ["這家的", "孩子？"] },
  };
  return { people, chart, template: "P1" };
}

function familyP2(s, husbandAffected) {
  const n = (x) => `${s}${x}`;
  const people = {
    [n("太太的外公")]: { sex: "M", trait: "affected" },
    [n("太太的外婆")]: { sex: "F", trait: "normal" },
    [n("太太的爸爸")]: { sex: "M", trait: "normal" },
    [n("太太的媽媽")]: { sex: "F", trait: "normal", father: n("太太的外公"), mother: n("太太的外婆") },
    [n("太太的哥哥")]: { sex: "M", trait: "affected", father: n("太太的爸爸"), mother: n("太太的媽媽") },
    [n("太太")]: { sex: "F", trait: "normal", father: n("太太的爸爸"), mother: n("太太的媽媽") },
    [n("先生")]: { sex: "M", trait: husbandAffected ? "affected" : "normal" },
  };
  const chart = {
    width: 360, height: 350,
    nodes: [
      { person: n("太太的外公"), x: 160, y: 40, label: ["外公"] },
      { person: n("太太的外婆"), x: 240, y: 40, label: ["外婆"] },
      { person: n("太太的爸爸"), x: 110, y: 130, label: [`${s}太太`, "的爸爸"] },
      { person: n("太太的媽媽"), x: 200, y: 130, label: [`${s}太太`, "的媽媽"] },
      { person: n("太太的哥哥"), x: 110, y: 220, label: ["哥哥"] },
      { person: n("太太"), x: 200, y: 220, label: [`${s}太太`] },
      { person: n("先生"), x: 290, y: 220, label: [`${s}先生`] },
    ],
    couples: [[n("太太的外公"), n("太太的外婆")], [n("太太的爸爸"), n("太太的媽媽")], [n("先生"), n("太太")]],
    unknownChild: { x: 245, y: 310, label: ["這家的", "孩子？"] },
  };
  return { people, chart, template: "P2" };
}

/** 一家的訪談（4 句），事實（facts）對應系譜狀態。 */
function interviewsOf(fam, tr, lureLine, variant = 0) {
  const { s, template, husbandAffected } = fam;
  const n = (x) => `${s}${x}`;
  const out = [];
  const fact = (person, trait, mention) => ({ person: n(person), trait, mention });
  if (template === "P1") {
    out.push(husbandAffected
      ? { family: fam.name, speaker: n("先生"), role: "clue", text: `我${tr.diagnosis}。我爸媽都沒有${tr.noun === "這種病" ? "這個病" : tr.noun}。`,
        facts: [fact("先生", "affected", tr.diagnosis.slice(0, 6)), fact("先生的爸爸", "normal", "我爸媽"), fact("先生的媽媽", "normal", "我爸媽")] }
      : { family: fam.name, speaker: n("先生"), role: "clue", text: `我和我爸媽都沒有${tr.info.short}。`,
        facts: [fact("先生", "normal", "我和我爸媽"), fact("先生的爸爸", "normal", "我和我爸媽"), fact("先生的媽媽", "normal", "我和我爸媽")] });
    out.push(lureLine
      ? { family: fam.name, speaker: n("先生"), role: "trap", misconception: "GF-08", text: lureLine, facts: [] }
      : { family: fam.name, speaker: n("先生"), role: "distractor", text: `我們家這邊，從來沒聽說有人有${tr.noun}。`, facts: [] });
    out.push({ family: fam.name, speaker: n("太太"), role: "clue", text: `我沒有${tr.info.short}。我爸爸、媽媽，還有我兩個弟弟，也都沒有。`,
      facts: [fact("太太", "normal", `我沒有${tr.info.short}`), fact("太太的爸爸", "normal", "我爸爸"), fact("太太的媽媽", "normal", "媽媽"),
        fact("太太的大弟", "normal", "兩個弟弟"), fact("太太的二弟", "normal", "兩個弟弟")] });
    out.push({ family: fam.name, speaker: n("太太"), role: "uncertainty", text: "我媽媽那邊的親戚比較少聯絡，沒聽說誰有。", facts: [] });
  } else {
    out.push({ family: fam.name, speaker: n("太太"), role: "clue", text: `我哥哥${variant ? tr.brother2 : tr.brother}`, facts: [fact("太太的哥哥", "affected", "我哥哥")] });
    out.push({ family: fam.name, speaker: n("太太"), role: "clue", text: `我外公也是，${variant ? tr.grandpa2 : tr.grandpa}。外婆就沒有。`,
      facts: [fact("太太的外公", "affected", "外公也是"), fact("太太的外婆", "normal", "外婆就沒有")] });
    out.push({ family: fam.name, speaker: n("太太"), role: "clue", text: `我爸媽，還有我自己，都沒有${tr.none}。`,
      facts: [fact("太太的爸爸", "normal", "我爸媽"), fact("太太的媽媽", "normal", "我爸媽"), fact("太太", "normal", "我自己")] });
    out.push(husbandAffected
      ? { family: fam.name, speaker: n("先生"), role: lureLine ? "trap" : "clue", ...(lureLine ? { misconception: "GF-08" } : {}),
        text: lureLine ? `我自己也有${tr.info.short}。${lureLine}` : `我自己也有${tr.info.short}。`, facts: [fact("先生", "affected", "我自己也有")] }
      : { family: fam.name, speaker: n("先生"), role: "distractor", text: `我們${s}家沒有人有${tr.noun}。`, note: "父系病史和兒子的性聯疾病無關",
        facts: [fact("先生", "normal", `${s}家沒有人`)] });
  }
  return out;
}

// ---------- 血型 ----------

const ABO = ["A", "B", "AB", "O"];

/** 搜尋符合模式的血型組合：parents { famName: { dad, mom } }、kids { kid: abo }。 */
function findBlood(r, spec, famNames, kidTruth) {
  const kids = Object.keys(kidTruth);
  for (let t = 0; t < 20000; t++) {
    const parents = Object.fromEntries(famNames.map((f) => [f, { dad: pick(r, ABO), mom: pick(r, ABO) }]));
    const kidAbo = Object.fromEntries(kids.map((k) => [k, pick(r, ABO)]));
    const compat = (k, f) => aboCompatibility(kidAbo[k], parents[f].mom, parents[f].dad);
    // 正解一定要成立
    if (!kids.every((k) => compat(k, kidTruth[k]).compatible)) continue;
    const pairs = kids.flatMap((k) => famNames.map((f) => ({ k, f, c: compat(k, f) })));
    const excluded = pairs.filter((p) => !p.c.compatible);
    const withReq = pairs.filter((p) => p.c.compatible && (p.c.requirements.mother || p.c.requirements.father));
    // 「孩子的血型和父母都不同」卻相容：GF-02 陷阱的素材
    const surprising = pairs.filter((p) => p.c.compatible && ![parents[p.f].dad, parents[p.f].mom].includes(kidAbo[p.k]));
    if (spec.blood === "indistinguishable") {
      if (excluded.length) continue;
      if (withReq.length < 1 || surprising.length < 1) continue;
    } else {
      if (excluded.length < 1) continue;
      // 兩名嬰兒時：對調後至少有一名不可能（血型能排除錯誤的配對）
      if (withReq.filter((p) => p.f === kidTruth[p.k]).length < 1) continue;
    }
    if (new Set(Object.values(parents).flatMap((p) => [p.dad, p.mom])).size < 3) continue; // 太單調的不要
    return { parents, kidAbo, compat, excluded, withReq, surprising };
  }
  throw new Error(`${spec.id}：找不到符合「${spec.blood}」的血型組合`);
}

// ---------- STR ----------

export const LOCI = [
  { name: "位點1", repeatBp: 4, offsetBp: 100, alleleRange: [8, 20] },
  { name: "位點2", repeatBp: 4, offsetBp: 200, alleleRange: [5, 15] },
  { name: "位點3", repeatBp: 4, offsetBp: 300, alleleRange: [15, 28] },
];
const DRAW = [[10, 17], [6, 13], [18, 25]];

/**
 * 搜尋 STR 數據：孩子的每條帶都來自親生父母；另一家至少 2 個位點湊不起來；
 * 「只數和父親共有幾條帶」會指向錯的家（誘答父親＝另一家的父親）；位點 1 兩條帶都在誘答父親身上、他太太一條都沒有。
 */
function findStr(r, spec, fams, kidTruth) {
  const kids = Object.keys(kidTruth);
  const k1 = kids[0];
  const famOf = (f) => fams.find((x) => x.name === f);
  const A = famOf(kidTruth[k1]);
  const B = fams.find((x) => x !== A);
  const lociNames = LOCI.map((l) => l.name);
  const allele = (i) => int(r, DRAW[i][0], DRAW[i][1]);
  const pair = (i) => [allele(i), allele(i)].sort((a, b) => a - b);
  for (let t = 0; t < 50000; t++) {
    const prof = {};
    prof[A.dad] = LOCI.map((_, i) => pair(i));
    prof[A.mom] = LOCI.map((_, i) => pair(i));
    prof[k1] = LOCI.map((_, i) => [pick(r, prof[A.mom][i]), pick(r, prof[A.dad][i])].sort((a, b) => a - b));
    // 誘答父親：刻意帶著孩子的條帶（位點 1 兩條都有）
    prof[B.dad] = LOCI.map((_, i) => (i === 0 ? [...prof[k1][0]] : [pick(r, prof[k1][i]), allele(i)].sort((a, b) => a - b)));
    prof[B.mom] = LOCI.map((_, i) => pair(i));
    if (kids.length === 2) {
      const k2 = kids[1];
      prof[k2] = LOCI.map((_, i) => [pick(r, prof[B.mom][i]), pick(r, prof[B.dad][i])].sort((a, b) => a - b));
    }
    // 檢查條件
    const ex = (k, F) => strCompare(prof[k], prof[F.mom], prof[F.dad], lociNames).excluded;
    if (ex(k1, A).length || ex(k1, B).length < 2) continue;
    if (prof[B.mom][0].some((x) => prof[k1][0].includes(x))) continue; // 位點 1：誘答父親的太太一條都沒有
    if (prof[k1][0][0] === prof[k1][0][1]) continue;
    if (strSharedBands(prof[k1], prof[B.dad]) <= strSharedBands(prof[k1], prof[A.dad])) continue;
    if (kids.length === 2) {
      const k2 = kids[1];
      if (ex(k2, B).length || ex(k2, A).length < 2) continue;
    }
    // 讀膠用的範圍不要太窄
    const flat = (i) => Object.values(prof).flatMap((p) => p[i]);
    if (LOCI.some((_, i) => Math.max(...flat(i)) - Math.min(...flat(i)) < 4)) continue;
    return prof;
  }
  throw new Error(`${spec.id}：找不到符合條件的 STR 數據`);
}

// ---------- 情境 ----------

const AGE = { nightmarket: 7, station: 6, amusement: 5 };

/** 各情境的劇情：開場、附件證詞、結案。f = { A, B, kids, kid1, kid2, tr, lure, notice } */
const SETTINGS = {
  postnatal: {
    staff: "照護員",
    opening: (f) => [
      "十二月的寒流夜，市區一間月子中心的嬰兒室突然停電。",
      `那晚嬰兒室裡有兩個出生不到一週的男寶寶，一個是${f.A.name}的，一個是${f.B.name}的。備用電源只撐住保溫設備，值班的照護員摸黑替兩個寶寶換尿布，順手把兩條識別手環拿下來擦乾。`,
      f.notice,
      "照護員這幾天越想越不安：那晚她把兩條手環放在同一張尿布台上，不確定有沒有戴回原來的寶寶。她主動告訴了月子中心。",
      "兩家人決定請法院確認，法院把鑑定委託給我們。",
    ],
    testimony: "「那晚只有我一個人顧嬰兒室。停電後我先把兩個寶寶抱到保溫床，換尿布時把手環拿下來擦乾，放在同一張尿布台上……燈一直沒來，我真的不確定有沒有戴回原來的寶寶。我不想讓兩個家庭帶錯孩子，所以一定要說出來。」",
    place: "月子中心的走廊",
  },
  nicu: {
    staff: "護理師",
    opening: (f) => [
      "新生兒加護病房裡，兩個早產的男寶寶睡在相鄰的保溫箱。",
      `一個是${f.A.name}的，一個是${f.B.name}的。寶寶的手腕太細，識別手環一直滑掉，護理師交班時發現兩條手環都掉在保溫箱外的托盤上。`,
      f.notice,
      "交班的護理師想起那天的托盤，越想越擔心：她只能憑印象把手環戴回去。她主動向醫院通報。",
      "兩家人決定請法院確認，法院把鑑定委託給我們。",
    ],
    testimony: "「交班時我看到兩條手環都掉在托盤上，寶寶的手腕太細了。我照著保溫箱的位置把手環戴回去，可是那天下午兩個保溫箱曾經對調過位置做檢查……我不確定。我寧可說出來，也不要讓寶寶跟錯爸媽。」",
    place: "醫院的會談室",
  },
  newyear: {
    staff: "護理師",
    opening: (f) => [
      "跨年夜，醫院產房忙得不可開交，標籤印表機偏偏在這時候故障。",
      `十一點多到凌晨一點之間，兩個男寶寶先後出生，一個是${f.A.name}的，一個是${f.B.name}的。護理師只好先用手寫的標籤，貼在寶寶的包巾上；擦澡時包巾換過一次，手寫的字也被水暈開了。`,
      f.notice,
      "負責的護理師想起那晚的包巾，心裡一直不踏實。她主動告訴了醫院。",
      "兩家人決定請法院確認，法院把鑑定委託給我們。",
    ],
    testimony: "「那晚印表機壞了，我用原子筆寫標籤貼在包巾上。擦澡時包巾濕了要換，兩個寶寶的包巾放在一起……換好之後我才發現字暈開了。我一直很不安，所以一定要說出來。」",
    place: "醫院的大廳",
  },
  firedrill: {
    staff: "護理師",
    opening: (f) => [
      "半夜兩點，產後病房的火警警報突然大響。後來查明是誤報，沒有任何人受傷。",
      `可是在那十五分鐘裡，護理師們把嬰兒室裡的寶寶一個個抱到安全梯口。其中兩個男寶寶出生才兩天，一個是${f.A.name}的，一個是${f.B.name}的。混亂中，一條識別手環鬆脫了。`,
      f.notice,
      "抱寶寶疏散的護理師記得自己替一個寶寶重新扣上手環，卻想不起來是哪一個。她主動向醫院通報。",
      "兩家人決定請法院確認，法院把鑑定委託給我們。",
    ],
    testimony: "「警報響的時候，我一手抱一個寶寶往樓梯口走。到了安全的地方，我發現其中一個寶寶的手環鬆了，就重新扣上……可是兩條手環當時都在我手上。現在回想，我沒辦法確定。」",
    place: "醫院的會談室",
  },
  system: {
    staff: "資訊人員",
    opening: (f) => [
      "那個週末，醫院正好把舊的病歷系統換成新系統。",
      `換系統的當天，兩個男寶寶在同一個小時內出生，一個是${f.A.name}的，一個是${f.B.name}的。新系統印出的識別手環，床號和姓名欄位對調了，直到隔天才發現，手環也重新印過。`,
      f.notice,
      "負責換系統的資訊人員追查資料時發現：重新印手環那天，兩個寶寶的資料可能又被對調了一次。他主動向醫院通報。",
      "兩家人決定請法院確認，法院把鑑定委託給我們。",
    ],
    testimony: "「換系統那天，有一批手環的床號和姓名對調了。我們隔天重新印的時候，是照新系統的資料印的，可是那筆資料在轉移時也可能對調過……我查不出來到底對不對，只能請實驗室用證據確認。」",
    place: "醫院的會議室",
  },
  quake: {
    staff: "護理師",
    opening: (f) => [
      "凌晨的一場地震，讓醫院啟動了嬰兒室的緊急撤離。所幸只是虛驚一場，沒有任何人受傷。",
      `撤離時，護理師用推車把寶寶推到空曠的中庭。其中兩個男寶寶出生才一天，一個是${f.A.name}的，一個是${f.B.name}的。推車在門檻上震了一下，兩條手環都掉了出來。`,
      f.notice,
      "撿起手環的護理師記得自己很快戴了回去，但現在怎麼也想不起來有沒有戴對。她主動向醫院通報。",
      "兩家人決定請法院確認，法院把鑑定委託給我們。",
    ],
    testimony: "「推車過門檻時震了一下，兩條手環掉在地上。我馬上撿起來戴回去，那時候只想快點把寶寶推到中庭……現在冷靜下來，我真的不敢說有沒有戴對。」",
    place: "醫院的中庭",
  },
  nightmarket: {
    staff: "社工",
    opening: (f) => [
      `六年前的夏天，一個一歲多的男孩在夜市的人潮裡走失了。後來他被送進育幼院，大家叫他${f.kid1}。`,
      `今年，社工重新整理舊檔案，發現當年有兩個家庭都在附近走失了差不多大的兒子：${f.A.name}和${f.B.name}。兩家人看了${f.kid1}的照片，都說「好像就是我們的孩子」。`,
      f.notice,
      `${f.kid1}已經七歲了，他也想知道自己是誰家的孩子。社工請法院協助確認。`,
      "法院把鑑定委託給我們。",
    ],
    testimony: (f) => `「${f.kid1}剛到育幼院時還不太會說話，只記得一首兒歌。兩個家庭都說孩子小時候很愛這首歌，也都說孩子的眉毛跟爸爸很像……我們不能憑感覺判斷，請實驗室用證據告訴我們答案。」`,
    place: "育幼院的會客室",
  },
  station: {
    staff: "社工",
    opening: (f) => [
      `五年前的連假，一個不到一歲的男孩在火車站和家人走散，被送到寄養家庭照顧，大家叫他${f.kid1}。`,
      `社工比對了當年的報案紀錄，發現有兩個家庭在差不多的時間、差不多的地點走失了兒子：${f.A.name}和${f.B.name}。兩家人都希望${f.kid1}就是自己的孩子。`,
      f.notice,
      `寄養媽媽說，${f.kid1}一直想知道自己的生日是哪一天。社工請法院協助確認。`,
      "法院把鑑定委託給我們。",
    ],
    testimony: (f) => `「${f.kid1}在寄養家庭過得很好。兩個家庭都很誠懇，也都帶了孩子小時候的照片，可是嬰兒的照片實在看不出來是不是同一個人……這件事，一定要用證據回答。」`,
    place: "社福中心的會客室",
  },
  amusement: {
    staff: "社工",
    opening: (f) => [
      `四年前的兒童節，遊樂園裡一個一歲多的男孩和家人走散，被好心的遊客送到服務台，之後由寄養家庭照顧，大家叫他${f.kid1}。`,
      `最近社工發現，當年有兩個家庭都在那天前後報案找孩子：${f.A.name}和${f.B.name}。兩家人都說${f.kid1}的笑容跟自己的孩子一模一樣。`,
      f.notice,
      `${f.kid1}今年五歲，社工請法院協助確認他的家人。`,
      "法院把鑑定委託給我們。",
    ],
    testimony: (f) => `「兩個家庭都記得孩子走失時穿的衣服，可是當年的服務台紀錄只寫了『藍色上衣』……那天穿藍色上衣的孩子太多了。請實驗室幫${f.kid1}找到真正的家人。」`,
    place: "社福中心的會客室",
  },
};

// ---------- 推論卡 ----------

const GEN = { A: ["AA", "AO"], B: ["BB", "BO"] };

function bloodEvidence(c, d) {
  const { kids, famNames, fam, bl } = d;
  const kidsWord = kids.length === 2 ? "兩名嬰兒" : kids[0];
  const P = [
    { id: "P1-1", kind: "ok", text: "A 型可能是 AA 或 AO，B 型可能是 BB 或 BO；O 是隱性，可能被遮住" },
    { id: "P1-2", kind: "trap", misconception: "GF-02", text: "孩子的血型，一定和爸爸或媽媽其中一人相同",
      judge: ["本庭請問：一對 AO 和 BO 的夫妻，孩子可能拿到哪些組合？", "請回到證物一，把每一家父母可能的基因型都寫出來，再看他們能生出哪些血型。", "本庭提醒：父母可能把被遮住的 O 傳給孩子。孩子的血型，不一定和父母任何一人相同。"] },
    { id: "P1-3", kind: "trap", misconception: "GF-25", text: "血型相同，就表示有血緣關係",
      judge: ["本庭請問：全台灣同血型的人那麼多，彼此都有血緣嗎？", "請回到證物一，比較各家能生出哪些血型，而不是比較誰和孩子同血型。", "本庭提醒：血型相容只代表「不能排除」，不能用來證明血緣。"] },
    { id: "P1-4", kind: "trap", misconception: "GF-01", text: "A 型的人，基因型就是 AA",
      judge: ["本庭請問：A 型的人，有沒有可能帶著一個看不見的 O？", "請回到證物一，想想 A 型、B 型各可能是哪些基因型。", "本庭提醒：O 是隱性。A 型可能是 AA 或 AO，B 型可能是 BB 或 BO，只看血型分不出來。"] },
  ];
  const I = [];
  const reqText = (p) => {
    const parts = [];
    if (p.c.requirements.father) parts.push(`${fam[p.f].dad}必須是 ${p.c.requirements.father.join(" 或 ")}`);
    if (p.c.requirements.mother) parts.push(`${fam[p.f].mom}必須是 ${p.c.requirements.mother.join(" 或 ")}`);
    return `如果${p.k}是${p.f}的孩子，${parts.join("、")}`;
  };
  if (d.spec.blood === "indistinguishable") {
    I.push({ id: "I1-1", kind: "key", needsAnyOf: ["P1-1"], text: `每一家都可能生出這些血型的孩子，所以血型無法分辨${kidsWord}是哪一家的` });
  } else {
    const e = bl.excluded[0];
    I.push({ id: "I1-1", kind: "key", needsAnyOf: ["P1-1"],
      text: `${e.f}（父 ${bl.parents[e.f].dad} 型、母 ${bl.parents[e.f].mom} 型）無論是哪一種基因型，都生不出 ${bl.kidAbo[e.k]} 型的孩子，所以可以排除${e.k}是${e.f}的孩子` });
  }
  bl.withReq.slice(0, 2).forEach((p, i) => I.push({ id: `I1-${i + 2}`, kind: "support", needsAnyOf: ["P1-1"], text: reqText(p) }));
  if (I.length < 2) {
    I.push({ id: "I1-9", kind: "support", needsAnyOf: ["P1-1"], text: "血型只能拿來排除不可能的組合，不能證明孩子是哪一家的" });
  }
  // 誘答推論
  let t = 1;
  const s = bl.surprising.find((p) => !bl.excluded.some((e) => e.k === p.k && e.f === p.f));
  if (s) {
    const pa = bl.parents[s.f];
    I.push({ id: `T1-${t++}`, kind: "trap", misconception: "GF-02",
      text: `${s.f}是 ${pa.dad} 型和 ${pa.mom} 型，生不出 ${bl.kidAbo[s.k]} 型的${s.k}，所以${s.k}不是${s.f}的`,
      judge: [`本庭請問：${pa.dad} 型的${fam[s.f].dad}和 ${pa.mom} 型的${fam[s.f].mom}，身上可能各藏著什麼？`,
        `請回到證物一，把${s.f}父母可能的基因型全部列出來，再配對一次。`,
        "本庭提醒：父母可能把被遮住的 O 傳給孩子，孩子的血型不一定和父母相同。"] });
  }
  for (const k of kids) {
    const same = famNames.flatMap((f) => [[f, fam[f].dad, bl.parents[f].dad], [f, fam[f].mom, bl.parents[f].mom]])
      .find(([f, , abo]) => abo === bl.kidAbo[k] && f !== d.truth[k]);
    if (same && t <= 3) {
      I.push({ id: `T1-${t++}`, kind: "trap", misconception: "GF-25", text: `${k}和${same[1]}一樣是 ${same[2]} 型，所以${k}是${same[0]}的`,
        judge: [`本庭請問：同樣是 ${same[2]} 型的人那麼多，血型相同就有血緣嗎？`, "請回到證物一，比較各家能生出哪些血型，而不是比較誰和孩子同血型。", "本庭提醒：血型相同不代表有血緣。血型只能用來排除不可能的組合。"] });
      break;
    }
  }
  const o = kids.find((k) => bl.kidAbo[k] === "O");
  if (o && t <= 3) {
    const pf = d.truth[o];
    const parent = [["dad", fam[pf].dad], ["mom", fam[pf].mom]].find(([r]) => ["A", "B"].includes(bl.parents[pf][r]));
    if (parent) {
      const X = bl.parents[pf][parent[0]];
      I.push({ id: `T1-${t++}`, kind: "trap", misconception: "GF-01", text: `${parent[1]}是 ${X} 型，基因型就是 ${X}${X}，所以生不出 O 型的${o}`,
        judge: [`本庭請問：${X} 型的${parent[1]}，一定是 ${X}${X} 嗎？`, `請回到證物一，想想 ${X} 型可能有哪些基因型。`, `本庭提醒：${X} 型可能是 ${GEN[X].join(" 或 ")}。O 是隱性，會被遮住。`] });
    }
  }
  const sw = d.spec.blood === "indistinguishable"
    ? { default: ["本庭請問：這些孩子的血型，每一家是不是都生得出來？若都生得出來，這項證據能分辨什麼？", "請回到證物一，逐一檢查每一種「孩子配家庭」的組合是否都有可能。", "本庭提醒：只有出現不可能的組合時，血型才能排除。每一種配對都可能時，血型無法區分。"] }
    : {
      indistinguishable: [`本庭請問：${bl.excluded[0].f}的父母，真的生得出${bl.excluded[0].k}的血型嗎？`, `請回到證物一，把${bl.excluded[0].f}父母可能的基因型列出來，算算孩子可能的血型。`, "本庭提醒：只要出現不可能的組合，血型就能排除那一家。"],
      default: ["本庭請問：血型能證明誰是親生的嗎？", "請回到證物一，想想血型能說到多肯定。", "本庭提醒：血型只能排除不可能的組合，不能用來支持或確認親緣。"],
    };
  return {
    id: "E1", name: "證物一：血型", source: "blood", expectStrength: d.spec.blood === "indistinguishable" ? "indistinguishable" : "exclude",
    principles: P, inferences: I,
    judge: {
      missing: ["本庭注意到，證物一的血型報告你隻字未提。它說明了什麼，或說明不了什麼？", "請回到血型台的結果，替證物一寫一張推論卡。就算它無法區分，也要寫出來。", "本庭提醒：鑑定報告要交代每一項證物。說明「這項證據無法區分」，也是一種結論。"],
      strengthWrong: sw,
    },
  };
}

function xEvidence(c, d) {
  const { fam, spec, tr, kids } = d;
  const short = tr.info.short;
  const kid = kids[0];
  const A = d.A;
  const B = d.B;
  const P = [
    { id: "P2-1", kind: "ok", text: "父親給兒子的是 Y 染色體，兒子的 X 染色體只來自母親" },
    { id: "P2-2", kind: "ok", text: "父親的 X 一定傳給女兒；父親患病，女兒就一定是帶因者" },
    { id: "P2-3", kind: "ok", text: "帶因的母親不發病，但每個孩子各有 1/2 機率得到致病的 X" },
    { id: "P2-4", kind: "trap", misconception: "GF-08", text: "X 性聯遺傳病可以由爸爸傳給兒子",
      judge: ["本庭請問：父親傳給兒子的，是哪一條性染色體？", "請回到證物二的系譜，看看患病男性的致病基因是從父親還是母親來的。", "本庭提醒：父親給兒子的是 Y。X 性聯基因不會由父親傳給兒子。"] },
    { id: "P2-5", kind: "trap", misconception: "GF-09", text: "沒有發病的人，不會把致病基因傳給孩子",
      judge: [`本庭請問：${A.mom}的哥哥患病，他們的母親有發病嗎？那致病基因是從哪裡來的？`, `請回到證物二的${A.name}訪談，找出一位沒發病、卻一定帶有致病基因的人。`, "本庭提醒：隱性遺傳的帶因者不發病，但仍可能把致病基因傳給孩子。"] },
    { id: "P2-6", kind: "trap", misconception: "GF-14", text: "只要家族裡有人患病，孩子就可能是這一家的",
      judge: [`本庭請問：致病基因要經過哪一條路，才會到${kid}身上？`, "請回到證物二，不要只看誰有病，要看病是沿著誰傳下來的。", "本庭提醒：要追致病基因的傳遞路徑。兒子的 X 只能來自母親那一邊。"] },
    { id: "P2-7", kind: "trap", misconception: "GF-13", text: "母親是帶因者，女兒就一定也是帶因者",
      judge: ["本庭請問：帶因的母親有兩條 X，傳給孩子的是哪一條，能事先確定嗎？", `請回到證物二，比較${A.mom}的媽媽和${A.mom}：誰是「一定」，誰只是「可能」？`, "本庭提醒：帶因母親的每個孩子，各有 1/2 機率得到致病的 X，不是一定。"] },
  ];
  const I = [];
  if (spec.xlinked === "support") {
    I.push({ id: "I2-1", kind: "key", needsAnyOf: ["P2-1"], text: `${kid}的致病基因一定來自母親；${A.mom}比${B.mom}更可能帶因，所以${kid}比較可能是${A.name}的孩子` });
  } else {
    I.push({ id: "I2-1", kind: "key", needsAnyOf: ["P2-1"], text: `${kid}的致病基因一定來自母親；${A.mom}和${B.mom}帶因的機率都是 1/2，所以這項證據無法區分` });
  }
  I.push({ id: "I2-2", kind: "support", needsAnyOf: ["P2-2", "P2-3"], text: `${A.mom}的外公患病，所以${A.mom}的媽媽是必為帶因者，${A.mom}有 1/2 機率帶因` });
  if (B.template === "P2") {
    I.push({ id: "I2-3", kind: "support", needsAnyOf: ["P2-2", "P2-3"], text: `${B.mom}的外公也患病，所以${B.mom}的媽媽也是必為帶因者，${B.mom}同樣有 1/2 機率帶因` });
  } else if (B.husbandAffected) {
    I.push({ id: "I2-3", kind: "support", needsAnyOf: ["P2-1"], text: `${B.dad}的父親正常，所以${B.dad}的病來自他的媽媽，${B.dad}的媽媽是必為帶因者` });
  }
  if (kids.length === 2) {
    I.push({ id: "I2-4", kind: "support", needsAnyOf: ["P2-3"], text: `${kids[1]}沒有${short}，兩家的母親都可能生出他，這項證據無法判斷${kids[1]}` });
  }
  if (B.husbandAffected) {
    I.push({ id: "T2-1", kind: "trap", misconception: "GF-08", text: `${B.dad}有${short}，${kid}也有，所以${kid}是${B.name}的孩子`,
      judge: [`本庭請問：${B.dad}傳給兒子的，是 X 還是 Y？`, `請回到證物二的${B.name}訪談，想想${B.dad}的致病基因在哪一條染色體上。`, "本庭提醒：兒子的 X 只來自母親。父親的 X 性聯疾病不會傳給兒子。"] });
  }
  I.push({ id: "T2-2", kind: "trap", misconception: "GF-09", text: `${A.mom}沒有${tr.none === "發過病" ? "發過病" : short}，所以不可能是${kid}的母親`,
    judge: ["本庭請問：沒有發病，就一定沒有致病基因嗎？", `請回到證物二的${A.name}訪談：${A.mom}的媽媽也沒發病，她的兒子卻患病，這怎麼解釋？`, "本庭提醒：帶因者不發病，仍可能把致病基因傳給孩子。"] });
  if (spec.xlinked === "support" && B.husbandAffected) {
    I.push({ id: "T2-3", kind: "trap", misconception: "GF-14", text: `兩家都有人有${short}，所以這項證據沒有用`,
      judge: [`本庭請問：${B.dad}的病和${A.mom}外公的病，哪一個能經由母親傳到${kid}身上？`, "請回到證物二，分別畫出兩家致病基因可能的傳遞路徑。", "本庭提醒：重點不在家族有沒有病人，而在致病基因能不能沿著母親的 X 傳到孩子身上。"] });
  }
  I.push({ id: "T2-4", kind: "trap", misconception: "GF-13", text: `${A.mom}的媽媽是帶因者，所以${A.mom}一定是帶因者，${kid}一定是${A.name}的孩子`,
    judge: ["本庭請問：帶因的母親，每個孩子一定會得到致病的 X 嗎？", `請回到證物二，算一算${A.mom}帶因的機率是多少。`, `本庭提醒：${A.mom}只有 1/2 機率帶因。機率性的推論，不能用來確定。`] });
  I.push({ id: "T2-5", kind: "trap", misconception: "GF-15", text: "系譜裡的患者都是男性，所以這是 Y 染色體遺傳",
    judge: ["本庭請問：如果是 Y 染色體遺傳，患病男性的父親應該怎麼樣？", "請回到證物二，看看患病男性的父親有沒有患病。", "本庭提醒：Y 聯遺傳一定是父傳子、代代相傳。患者多為男性，正是 X 性聯隱性的特徵。"] });
  if (spec.xlinked === "support") {
    I.push({ id: "T2-6", kind: "trap", misconception: "GF-17", text: `${B.mom}娘家沒有人患病，所以${B.mom}不可能帶因，${kid}不是${B.name}的`,
      judge: [`本庭請問：${B.mom}說母親那邊的親戚「比較少聯絡」。沒聽說，等於沒有嗎？`, `請回到證物二的${B.name}訪談，看${B.mom}怎麼說母系的親戚。`, "本庭提醒：家族資訊不完整時，只能說機率低，不能說是零。這只能支持，不能排除。"] });
  }
  const sw = spec.xlinked === "support"
    ? {
      confirm: [`本庭請問：${A.mom}只有一半的機率帶因。一半的機率，能「確認」一件事嗎？`, "請回到證物二，算出兩位母親各自帶因的機率，再想想這能說到多肯定。", "本庭提醒：機率性的推論只能「支持」某一家，不能「確認」。"],
      exclude: [`本庭請問：${B.mom}帶因的機率，真的是零嗎？`, `請回到證物二的${B.name}訪談，看${B.mom}怎麼說母系的親戚。`, "本庭提醒：機率低不等於零。這項證據不能排除任何一家。"],
      indistinguishable: ["本庭請問：兩位母親帶因的機率一樣嗎？", `請回到證物二，分別算出${A.mom}、${B.mom}帶因的機率。`, "本庭提醒：兩邊機率不同時，證據就有偏向，只是還不能確定。"],
    }
    : {
      support: [`本庭請問：${A.mom}和${B.mom}帶因的機率，哪一個比較高？`, "請回到證物二，分別算出兩位母親帶因的機率。", "本庭提醒：兩邊機率一樣時，這項證據無法區分任何一家。"],
      default: ["本庭請問：兩位母親都可能帶因，這項證據能排除誰、確認誰嗎？", "請回到證物二，比較兩位母親的家族病史。", "本庭提醒：機率相同時，這項證據既不能排除，也不能支持任何一家。"],
    };
  return {
    id: "E2", name: kids.length === 2 && tr.newborn ? "證物二：系譜與檢查報告" : "證物二：系譜與檢查報告", source: "xlinked",
    expectStrength: spec.xlinked === "support" ? "support" : "indistinguishable",
    principles: P, inferences: I,
    judge: {
      missing: ["本庭注意到，證物二的系譜與檢查報告你沒有交代。孩子的病，告訴了我們什麼？", "請回到系譜台的結果，替證物二寫一張推論卡。", `本庭提醒：鑑定報告要交代每一項證物。${kid}是男孩，想想他的 X 從哪裡來。`],
      strengthWrong: sw,
    },
  };
}

function strEvidence(c, d) {
  const { kids, fam, prof, A, B, truth } = d;
  const k1 = kids[0];
  const lociNames = LOCI.map((l) => l.name);
  const exN = (k, F) => strCompare(prof[k], prof[F.mom], prof[F.dad], lociNames).excluded;
  const P = [
    { id: "P3-1", kind: "ok", text: "每個位點，孩子的兩條帶一條來自母親、一條來自父親" },
    { id: "P3-2", kind: "ok", text: "多個位點都湊不成「母親一條、父親一條」，就可以排除這對父母" },
    { id: "P3-3", kind: "trap", misconception: "GF-21", text: "和某人共有的條帶越多，越可能是他的孩子",
      judge: ["本庭請問：你比的是「像不像」，還是「每條帶從哪裡來」？", "請回到證物三的膠圖，一個位點一個位點，替孩子的每條帶找出母源與父源。", "本庭提醒：共有條帶的多寡不能判斷親子。每個位點都要湊成母親一條、父親一條。"] },
    { id: "P3-4", kind: "trap", misconception: "GF-22", text: "孩子的每條帶，只要在父母任何一人身上找得到就算吻合",
      judge: ["本庭請問：孩子在一個位點有兩條帶，它們分別該來自誰？", "請回到證物三，檢查每個位點：母親身上有沒有孩子的其中一條帶？", "本庭提醒：每個位點要一條來自母親、一條來自父親。兩條都只在父親身上，就缺了母親那一份。"] },
    { id: "P3-5", kind: "flaw", misconception: "GF-24", text: "條帶全部吻合，就是百分之百的證明",
      note: "本庭附註：條帶吻合只代表無法排除，鑑定報告通常以機率表示可信度。本案能確定，是因為另一家在多個位點都被排除。" },
  ];
  const I = [];
  kids.forEach((k, i) => {
    const T = fam[truth[k]];
    const O = truth[k] === A.name ? B : A;
    I.push({ id: `I3-${i + 1}`, kind: "key", needsAnyOf: ["P3-1", "P3-2"],
      text: `${k}三個位點都能拆成${T.mom}一條、${T.dad}一條；對${O.name}，有 ${exN(k, O).length} 個位點湊不起來，所以${k}是${T.name}的孩子` });
  });
  const [a, b] = prof[k1][0];
  I.push({ id: "I3-3", kind: "support", needsAnyOf: ["P3-1"], text: `${k1}位點 1 的 ${a} 和 ${b} 都只在${B.dad}身上，${B.mom}一條都沒有，${k1}在這個位點缺了母親那一條` });
  const shareLure = strSharedBands(prof[k1], prof[B.dad]);
  const shareTrue = strSharedBands(prof[k1], prof[A.dad]);
  I.push({ id: "T3-1", kind: "trap", misconception: "GF-21", text: `${k1}和${B.dad}共有 ${shareLure} 條帶，比${A.dad}的 ${shareTrue} 條多，所以${B.dad}是${k1}的爸爸`,
    judge: [`本庭請問：若${B.dad}是父親，${k1}另一條帶就要來自${B.mom}。每個位點都找得到嗎？`, `請回到證物三，逐一檢查位點 1、2、3：${k1}的兩條帶，能不能拆成${B.mom}一條、${B.dad}一條？`, "本庭提醒：數共有條帶不能判斷親子。每個位點都要湊成母親一條、父親一條。"] });
  I.push({ id: "T3-2", kind: "trap", misconception: "GF-22", text: `${k1}位點 1 的兩條帶都能在${B.dad}身上找到，所以這個位點和${B.name}吻合`,
    judge: [`本庭請問：兩條帶都來自${B.dad}，那${k1}來自母親的那一條在哪裡？`, `請回到證物三的位點 1，看${B.mom}的兩條帶是多少。`, "本庭提醒：一條來自母親、一條來自父親，兩邊都要找得到才算吻合。"] });
  const ex1 = exN(k1, B).map((e) => Number(e.locus.replace(/\D/g, "")));
  I.push({ id: "F3-1", kind: "flaw", misconception: "GF-23", needsAnyOf: ["P3-1", "P3-2"], text: `${k1}在位點 ${ex1.at(-1)} 和${B.name}湊不起來，光這一個位點就能排除${B.name}`,
    note: "本庭附註：單一位點不符也可能是突變造成的，實務上要多個位點不符才判定排除。" });
  return {
    id: "E3", name: "證物三：DNA 電泳", source: "str", expectStrength: "confirm",
    principles: P, inferences: I,
    judge: {
      missing: ["本庭注意到，證物三的 DNA 你沒有交代。它可能是最有力的一項，為什麼不用？", "請回到電泳台的膠圖，替證物三寫一張推論卡。", "本庭提醒：鑑定報告要交代每一項證物。DNA 比對要逐位點說明每條帶的來源。"],
      strengthWrong: { default: ["本庭請問：另一家在幾個位點湊不起來？這樣還只是「可能」嗎？", "請回到證物三，數一數另一家不符的位點有幾個。", "本庭提醒：多個位點都無法解釋時，可以排除那一家；另一家每個位點都吻合，就足以確認。"] },
    },
  };
}

// ---------- 作答情境 ----------

export function scenariosFor(c) {
  const evs = c.reasoning.evidence;
  const key = (ev) => ev.inferences.find((x) => x.kind === "key");
  const okP = (ev) => ev.principles.find((x) => x.kind === "ok").id;
  const base = () => evs.map((ev) => [key(ev).needsAnyOf[0], key(ev).id]);
  const wrongConclusion = Object.fromEntries(Object.entries(c.solution).map(([k, v]) => [k, (c.conclusionOptions?.[k] ?? Object.keys(c.families)).find((f) => f !== v)]));
  const out = [];
  const add = (group, name, cards, expect, extra = {}) => out.push({ group, name, cards, ...extra, expect });
  add("正確結案", "最小正解：每項證物一張主卡", base(), { verdict: "close", annotations: [] });
  add("正確結案", "正解＋全部輔助卡", [...base(), ...evs.flatMap((ev) => ev.inferences.filter((x) => x.kind === "support").map((x) => [x.needsAnyOf[0], x.id]))], { verdict: "close", annotations: [] });
  const e3 = evs.find((e) => e.source === "str");
  const fl = e3.inferences.find((x) => x.kind === "flaw");
  if (fl) add("瑕疵", "正解＋「單一位點就能排除」瑕疵卡", [...base(), [fl.needsAnyOf[0], fl.id]], { verdict: "close", annotations: [fl.id] });
  const flP = e3.principles.find((x) => x.kind === "flaw");
  if (flP) add("瑕疵", "電泳主卡搭「百分之百證明」瑕疵原理", base().map((k, i) => (evs[i] === e3 ? [flP.id, k[1]] : k)), { verdict: "close", annotations: [flP.id] });
  if (fl) add("瑕疵", "電泳只有瑕疵卡、沒有主卡 → 缺少確認級證據", base().map((k, i) => (evs[i] === e3 ? [fl.needsAnyOf[0], fl.id] : k)), { verdict: "reject", hole: "noConfirm" });
  evs.forEach((ev, i) => add("漏掉證物", `沒有${ev.name.replace(/：.*/, "")}的卡`, base().filter((_, j) => j !== i), { verdict: "reject", hole: `missing:${ev.id}` }));
  evs.forEach((ev, i) => {
    for (const t of ev.inferences.filter((x) => x.kind === "trap")) {
      add("推理用了誘答", `「${t.text.slice(0, 24)}…」`, base().map((k, j) => (j === i ? [okP(ev), t.id] : k)), { verdict: "reject", hole: `trap:${t.id}`, misconception: t.misconception });
    }
    for (const p of ev.principles.filter((x) => x.kind === "trap")) {
      add("原理用了誘答", `${ev.name.replace(/：.*/, "")}主卡搭「${p.text.slice(0, 16)}…」`, base().map((k, j) => (j === i ? [p.id, key(ev).id] : k)), { verdict: "reject", hole: `trap:${p.id}`, misconception: p.misconception });
    }
  });
  evs.forEach((ev) => {
    const wrong = Object.keys(c.reasoning.strengths).find((s) => s !== ev.expectStrength);
    add("強度標錯", `${ev.name.replace(/：.*/, "")}標成「${c.reasoning.strengths[wrong]}」`, base(), { verdict: "reject", hole: `strength:${ev.id}` }, { strengths: { [ev.id]: wrong } });
  });
  add("推理對但結論錯", "推論卡全對，結論選錯", base(), { verdict: "reject", hole: "wrongConclusion" }, { conclusion: wrongConclusion });
  return { note: "由 tools/generate-cases.mjs 產生。cards 每張寫 [原理, 推論]；strengths／conclusion 只寫要改的。", scenarios: out };
}

// ---------- 組成一案（A 類） ----------

export function generateA(spec) {
  const r = rng(spec.seed);
  const tr = TRAITS[spec.trait];
  const kids = spec.kids === 2 ? ["嬰兒甲", "嬰兒乙"] : [spec.kidName];
  const [sA, sB] = spec.fams;
  const mk = (s, template, husbandAffected) => ({
    s, name: `${s}家`, dad: `${s}先生`, mom: `${s}太太`, template, husbandAffected,
    ...(template === "P1" ? familyP1(s, husbandAffected) : familyP2(s, husbandAffected)),
  });
  const A = mk(sA, "P2", false);
  const B = mk(sB, spec.xlinked === "tie" ? "P2" : "P1", spec.lure === "husband");
  const fams = [A, B];
  const fam = { [A.name]: A, [B.name]: B };
  const famNames = [A.name, B.name];
  const truth = kids.length === 2 ? { [kids[0]]: A.name, [kids[1]]: B.name } : { [kids[0]]: A.name };

  // 人物
  const people = { ...A.people, ...B.people };
  kids.forEach((k, i) => { people[k] = { sex: "M", trait: i === 0 ? "affected" : "normal", traitSource: "screening" }; });
  const bl = findBlood(r, spec, famNames, truth);
  for (const f of famNames) {
    people[fam[f].dad].abo = bl.parents[f].dad;
    people[fam[f].mom].abo = bl.parents[f].mom;
  }
  for (const k of kids) people[k].abo = bl.kidAbo[k];
  const prof = findStr(r, spec, fams, truth);

  // 劇情
  const S = SETTINGS[spec.setting];
  const kid1 = kids[0];
  const age = AGE[spec.setting];
  const lureLine = spec.lure === "husband" ? (kids.length === 2 ? "所以寶寶會有，一定是我遺傳的嘛。" : `所以${kid1}也有，他一定是我兒子。`) : null;
  const noticeText = kids.length === 2
    ? (spec.trait === "g6pd" ? `兩週後，新生兒篩檢的通知寄到${B.name}：戴著${B.name}手環的寶寶是 G6PD 缺乏症，也就是大家說的蠶豆症。` : `出生第三天打維生素 K 時，戴著${B.name}手環的寶寶針孔一直滲血，檢查後確診是血友病 A。`)
      + (lureLine ? `${B.dad}說：「我自己也有${tr.info.short}，一定是我遺傳給他的。」` : `${B.name}很意外：「我們家從來沒聽說有人有這種病。」`)
    : (spec.trait === "colorblind" ? `學校的色覺檢查發現，${kid1}是紅綠色盲。` : `${kid1}跌倒後膝蓋腫了好幾天，醫院檢查發現他是血友病 A。`)
      + (lureLine ? `${B.dad}說：「我也有${tr.info.short}，${kid1}一定是我兒子。」` : "");
  const f = { A, B, kids, kid1, kid2: kids[1], tr, notice: noticeText };
  const opening = [...S.opening(f), "你是新來的鑑定員。三件證物已經送到你的實驗台。記住，審判長只接受一種報告：**每一步都站得住的推理。**"];
  const sources = ["公司健康檢查報告", "產檢紀錄", "捐血卡", "健保就醫紀錄", "過去的手術紀錄", "公司健康檢查報告"];
  const wearer = { [kids[0]]: B, [kids[1]]: A };
  const records = [
    ...famNames.flatMap((fn, i) => [
      { person: fam[fn].dad, label: fam[fn].dad, source: sources[(spec.seed + i * 2) % sources.length] },
      { person: fam[fn].mom, label: fam[fn].mom, source: sources[(spec.seed + i * 2 + 1) % sources.length] },
    ]),
    ...kids.map((k) => ({ person: k, label: kids.length === 2 ? `${k}（${wearer[k].s}字手環）` : `${k}（待鑑定）`, pending: "待驗" })),
  ];
  const notices = [notice(spec.trait, kid1, B, kids.length, age)];
  if (kids.length === 2) notices.push({ title: `新生兒篩檢結果通知（${kids[1]}）`, flag: "ok", lines: [`受檢者：${A.mom}之子（手環：${A.s}）`, "結果：各項目正常。"] });
  const lureClosing = spec.lure === "husband"
    ? (B.template === "P1" ? `${B.dad}讀完報告，想了很久：「原來${kids.length === 2 ? "那孩子" : kid1}的${tr.info.short}不是我給的……我的，其實也是我媽媽給我的。」` : `${B.dad}讀完報告才明白：爸爸不會把 X 染色體上的病傳給兒子。`)
    : null;
  const closing = kids.length === 2
    ? [`報告送出後，法院確認：識別那天弄錯了。戴著${B.name}手環的${kids[0]}，是${A.name}的孩子；${kids[1]}，是${B.name}的孩子。`,
      lureClosing,
      `換回孩子那天，兩家人在${S.place}站了很久。這些天記住的哭聲和笑臉，他們都捨不得忘記，於是約好以後一起替兩個孩子過生日。`,
      `那位${S.staff}也來了。${A.mom}對他說：「謝謝你說出來。」`,
      "鑑識能回答血緣的問題；而家人，是一起生活的人。"].filter(Boolean)
    : [`報告送出後，法院確認：${kid1}是${A.name}的孩子。`,
      lureClosing,
      `${A.name}和${kid1}在${S.place}見面時，${A.mom}一句話也說不出來。照顧${kid1}這些年的人也在場，大家約好，以後${kid1}多了一個家可以回去。`,
      `${B.name}還在找他們的孩子。${A.mom}握著${B.mom}的手說：「我們一起找。」`,
      "鑑識能回答血緣的問題；而家人，是一起生活的人。"].filter(Boolean);

  const lociNames = LOCI.map((l) => l.name);
  const c = {
    id: spec.id,
    title: spec.title,
    version: "0.1",
    note: `由 tools/generate-cases.mjs 產生（A 類：親子鑑定）。請改 tools/case-variants.mjs 或產生器後重新產生，不要直接手改。`,
    misconceptionHandbook: HANDBOOK,
    story: {
      note: "學生看得到的劇情文字；closing 只在結案後顯示。",
      subtitle: `第 ${spec.no} 案：${spec.title}`,
      narrator: { name: "主任", avatar: "🧑‍🔬" },
      opening,
      evidenceBag: [
        { id: "X1", icon: "🩸", type: "bloodRecords", title: `證物一：${kids.length === 2 ? "兩名嬰兒" : kid1}的血液檢體＋父母血型紀錄`, intro: `${kids.length === 2 ? "兩家家長同意後，重新替兩名嬰兒採血。" : `社工陪同${kid1}採血，兩對父母也提供了血型紀錄。`}`, records },
        { id: "X2", icon: "📋", type: "screeningAndInterviews", title: "證物二：檢查報告＋兩家的家族訪談紀錄", notices,
          interviewGroups: famNames.map((fn) => ({ family: fn, title: `${fn}訪談紀錄`, byline: "訪談者：本實驗室" })) },
        { id: "X3", icon: "🧬", type: "text", title: `證物三：${kids.length + 4} 份口腔黏膜拭子`, text: `${[A.dad, A.mom, B.dad, B.mom, ...kids].join("、")}，各一支。已編號、未開封。` },
        { id: "X4", icon: "🗒️", type: "quote", title: `附件：${S.staff}的陳述`, summary: `${S.staff}的書面陳述`, text: typeof S.testimony === "function" ? S.testimony(f) : S.testimony },
      ],
      benchIntro: {
        blood: "先替待鑑定的孩子驗血型。在玻片上滴抗 A 血清和抗 B 血清，看哪一格會凝集。驗完別急著下結論，先想一想：每一家各自生得出什麼血型的孩子？",
        pedigree: `把兩家的訪談紀錄讀仔細，在系譜上標出每個人。方形是男性，圓形是女性，塗黑代表有${tr.info.short}。標完之後，找出**一定**帶有致病基因、只是自己沒有表現出來的人。注意，訪談裡有些話是線索，有些話只是心情。`,
        gel: "最後是 DNA。把樣本和分子量標準點進膠裡，接上電源。先問自己：DNA 帶什麼電，該往哪一極跑？跑完後，一個位點一個位點看：孩子身上的每一條帶，都要找得到它從誰那裡來。",
        court: "三項證據，強度不一樣。有的只能排除，有的只能說『比較可能』，有的才能說『確定』。報告裡每一句話，都要經得起審判長追問。",
      },
      closing,
    },
    benches: {
      note: "由產生器產生的實驗台設定。",
      pedigree: { charts: fams.map((F) => ({ family: F.name, title: `${F.name}系譜`, ...F.chart })) },
      gel: { timeOptions: [10, 40, 90], goodTime: 40, technicianReads: [A.dad, A.mom, B.dad, B.mom] },
    },
    traitInfo: tr.info,
    babies: kids,
    families: Object.fromEntries(fams.map((F) => [F.name, { father: F.dad, mother: F.mom }])),
    solution: truth,
    people,
    evidence: {
      blood: { expect: spec.blood === "indistinguishable" ? "indistinguishable" : "exclude" },
      xlinked: {
        inheritance: "X-linked recessive",
        obligateCarriers: null,
        expect: Object.fromEntries(kids.map((k, i) => [k, i === 0 && spec.xlinked === "support" ? { favors: A.name, strength: "support" } : { favors: null, strength: "none" }])),
      },
      str: {
        expect: "confirm",
        minExclusionLoci: 2,
        traps: [{ baby: kid1, lure: B.dad, versus: A.dad, note: "只比父親共有幾條帶會選錯家；要逐位點追每條帶的母源與父源" }],
        loci: LOCI,
        profiles: prof,
      },
    },
    interviews: [...interviewsOf(A, tr, null, 0), ...interviewsOf(B, tr, lureLine, 1)],
    reasoning: null,
    judge: {
      verdicts: { reject: "退回補正", close: "准予結案" },
      closing: "本庭審理完畢：鑑定報告的每一步都站得住，准予結案。",
      noConfirm: ["本庭請問：你的證據都在說「可能」。有哪一項能說「確定」？", "請回到證物三，用 DNA 比對寫出能確認的推論。", "本庭提醒：血型只能排除，系譜只能支持。要結案，需要能排除其他可能的證據。"],
      wrongConclusion: ["本庭請問：你的結論，和你自己的推論卡一致嗎？", "你的結論和證物三互相矛盾，請逐一重看每個位點。", "本庭提醒：結論要和最有力的證據一致。請逐位點確認每條帶的來源，再下結論。"],
      principleMismatch: ["本庭請問：你寫的理由，推得出你寫的推論嗎？", "請重看這張推論卡：「因為」後面的原理，要能說明「推論」那一句。", "本庭提醒：原理要和推論接得上，不能只是一句正確但無關的話。"],
    },
    cardsDoc: "推論卡庫.md",
    docSync: [],
  };
  c.evidence.xlinked.obligateCarriers = xObligateCarriers(people, kids);
  const d = { spec, tr, kids, famNames, fam, A, B, truth, bl, prof };
  c.reasoning = {
    note: "推論卡：由產生器依本案數據組句。",
    demoTrap: B.husbandAffected ? { principle: "P2-4", inference: "T2-1" } : { principle: "P3-3", inference: "T3-1" },
    strengths: { indistinguishable: "無法區分兩家", exclude: "可以排除某一家", support: "支持某一家，但不能確定", confirm: "足以確認" },
    evidence: [bloodEvidence(c, d), xEvidence(c, d), strEvidence(c, d)],
  };
  void lociNames;
  return c;
}

// ====================================================================
// B 類：母系尋親（實驗台：血型、序列比對（粒線體 DNA）、電泳（只有父親可比對））
// 兩位可能的母親都已過世：血型看病歷，母系找外婆或阿姨比對粒線體 DNA，STR 只能和父親比。
// 設定：setting、fams、kidName、kidSex（M／F）、age、blood、relA／relB（外婆｜阿姨）、distractor（father｜cousin）、seed
// ====================================================================

const BASES = ["A", "C", "G", "T"];

function mutate(r, seq, n) {
  const pos = new Set();
  while (pos.size < n) pos.add(int(r, 0, seq.length - 1));
  return [...seq].map((b, i) => (pos.has(i) ? pick(r, BASES.filter((x) => x !== b)) : b)).join("");
}

function relId(s, rel) {
  return rel === "外婆" ? `${s}太太的媽媽` : `${s}太太的妹妹`;
}

/** 單親 STR：孩子每個位點有一條來自父親；另一家的父親至少 2 個位點完全沒有相同條帶。 */
function findStrFather(r, spec, A, B, kid) {
  const allele = (i) => int(r, DRAW[i][0], DRAW[i][1]);
  const pair = (i) => [allele(i), allele(i)].sort((a, b) => a - b);
  for (let t = 0; t < 50000; t++) {
    const prof = {};
    prof[A.dad] = LOCI.map((_, i) => pair(i));
    prof[kid] = LOCI.map((_, i) => [pick(r, prof[A.dad][i]), allele(i)].sort((a, b) => a - b));
    prof[B.dad] = LOCI.map((_, i) => pair(i));
    const shares = (p, i) => prof[kid][i].some((x) => prof[p][i].includes(x));
    const noShareB = LOCI.map((_, i) => !shares(B.dad, i));
    if (noShareB.filter(Boolean).length < 2 || noShareB.every(Boolean)) continue; // 至少一個位點有相同（陷阱用）
    // 至少一個位點：孩子只有一條和親生父親相同（GF-32 陷阱用）
    const oneOnly = LOCI.findIndex((_, i) => prof[kid][i].filter((x) => prof[A.dad][i].includes(x)).length === 1 && prof[kid][i][0] !== prof[kid][i][1]);
    if (oneOnly < 0) continue;
    const flat = (i) => Object.values(prof).flatMap((p) => p[i]);
    if (LOCI.some((_, i) => Math.max(...flat(i)) - Math.min(...flat(i)) < 4)) continue;
    return { prof, oneOnly, shareLocus: noShareB.findIndex((x) => !x), exLoci: noShareB.map((x, i) => (x ? i : -1)).filter((i) => i >= 0) };
  }
  throw new Error(`${spec.id}：找不到符合條件的單親 STR 數據`);
}

const SETTINGS_B = {
  grandma: {
    staff: "社工",
    opening: (f) => [
      `十年前，一個三歲的孩子在市場和家人走散，被送到育幼院長大，大家叫${f.pron}${f.kid}。`,
      `去年，${f.A.name}和${f.B.name}先後透過社工詢問：兩家當年都走失了差不多大的孩子，而兩位媽媽──${f.A.mom}和${f.B.mom}──都已經過世了。`,
      `兩家人都覺得${f.kid}很可能就是他們要找的孩子。可是媽媽都不在了，只能請其他親人協助比對。`,
      `${f.kid}今年 ${f.age} 歲。社工請法院協助確認。`,
      "法院把鑑定委託給我們。",
    ],
    testimony: (f) => `「兩家的親人都很急，也都說${f.kid}的眼睛像極了過世的媽媽。可是像不像，每個人看法都不一樣……請實驗室用證據回答。」`,
    place: "育幼院的會客室",
  },
  adoptee: {
    staff: "收養機構的社工",
    opening: (f) => [
      `${f.kid}在國外的養父母家長大。今年 ${f.age} 歲，${f.pron}回到台灣，想找到出生的家庭。`,
      `當年的收養文件只寫著「母親已過世」。收養機構比對舊紀錄後，找到兩個可能的家庭：${f.A.name}和${f.B.name}。兩家的媽媽都已經不在了。`,
      `兩位爸爸都願意協助，兩家的母系親人也都願意提供檢體。`,
      `${f.kid}說：「我只想知道自己從哪裡來。」收養機構請法院協助確認。`,
      "法院把鑑定委託給我們。",
    ],
    testimony: (f) => `「當年的檔案有一頁被水泡壞了，剛好就是母親的姓名那一頁。兩個家庭的時間、地點都對得上……我們不能用猜的，請實驗室幫${f.kid}找到答案。」`,
    place: "收養機構的會議室",
  },
  orphan: {
    staff: "育幼院院長",
    opening: (f) => [
      `${f.kid}在育幼院長大，今年 ${f.age} 歲。院裡的舊檔案在一次淹水中泡壞了，只剩下一張寫著「母親病逝」的紙條。`,
      `院長重新整理資料，找到兩個可能的家庭：${f.A.name}和${f.B.name}。兩家的媽媽都在多年前過世，留下的孩子也都下落不明。`,
      `兩家的爸爸和母系親人都願意協助比對。`,
      `${f.kid}說，${f.pron}想知道媽媽長什麼樣子。院長請法院協助確認。`,
      "法院把鑑定委託給我們。",
    ],
    testimony: (f) => `「${f.kid}剛來的時候還在學走路。我記得那天下著雨，送${f.pron}來的人只留下那張紙條……兩個家庭都很誠懇，請用證據告訴我們，${f.pron}真正的家在哪裡。」`,
    place: "育幼院的院長室",
  },
  aunt: {
    staff: "社工",
    opening: (f) => [
      `一場學校的親子活動上，${f.B.name}的阿姨看到${f.kid}手腕上的胎記，忍不住哭了出來：「我姊姊的孩子，也有一樣的胎記。」`,
      `${f.kid}今年 ${f.age} 歲，從小由寄養家庭照顧。社工查了紀錄，發現還有另一個家庭──${f.A.name}──當年也在附近走失了孩子。兩家的媽媽都已經過世。`,
      `胎記很多人都有，光憑胎記不能確定。兩家人都同意做鑑定。`,
      `社工請法院協助確認。`,
      "法院把鑑定委託給我們。",
    ],
    testimony: (f) => `「胎記的位置確實很像，可是我們查過，像這樣的胎記並不少見。兩個家庭都在等答案，${f.kid}也在等。拜託實驗室了。」`,
    place: "社福中心的會客室",
  },
  photo: {
    staff: "社工",
    opening: (f) => [
      `有人在網路上貼出一張十幾年前的舊照片：一個嬰兒被抱在醫院門口。轉貼的人說，照片裡的孩子就是現在 ${f.age} 歲的${f.kid}。`,
      `照片引來兩個家庭：${f.A.name}和${f.B.name}。兩家當年都失去了孩子的下落，兩位媽媽也都已經過世。`,
      `一張模糊的照片什麼也不能證明。兩家人都同意，讓實驗室用證據說話。`,
      `${f.kid}由寄養家庭照顧，社工請法院協助確認。`,
      "法院把鑑定委託給我們。",
    ],
    testimony: (f) => `「網路上已經有很多人在猜，甚至有人留言說『一看就知道是哪一家的』。可是猜錯的話，傷害的是${f.kid}和兩個家庭。請實驗室給我們確實的答案。」`,
    place: "社福中心的會客室",
  },
};

function mtEvidence(c, d) {
  const { kid, A, B, mt } = d;
  const lab = (id) => c.benches.sequence.labels[id];
  const nB = mt.diffB;
  const P = [
    { id: "P2-1", kind: "ok", text: "粒線體 DNA 由母親傳給所有子女，父親的粒線體不會傳下去" },
    { id: "P2-2", kind: "ok", text: "同一條母系的人粒線體序列相同；多個位置不同，就不是同一條母系" },
    { id: "P2-3", kind: "trap", misconception: "GF-28", text: "粒線體 DNA 和細胞核 DNA 一樣，是爸爸媽媽各給一半",
      judge: ["本庭請問：受精時，精子的粒線體留下來了嗎？", "請回到證物二，想想粒線體 DNA 是從誰那裡傳下來的。", "本庭提醒：粒線體 DNA 只由母親傳給子女。"] },
    { id: "P2-4", kind: "trap", misconception: "GF-31", text: "男性的粒線體 DNA 也會傳給他的孩子",
      judge: ["本庭請問：舅舅的孩子，粒線體 DNA 是從舅舅還是舅媽那裡來的？", "請回到證物二，看看每一份檢體屬於哪一條母系。", "本庭提醒：男性的粒線體 DNA 傳不下去。"] },
    { id: "P2-5", kind: "trap", misconception: "GF-29", text: "只有媽媽和孩子的粒線體 DNA 會一樣",
      judge: ["本庭請問：外婆、媽媽、阿姨，是不是同一條母系？", "請回到證物二，想想媽媽不在時，還能找誰代表她的母系。", "本庭提醒：同一條母系上的每個人，粒線體 DNA 都相同。"] },
    { id: "P2-6", kind: "flaw", misconception: "GF-30", text: "粒線體序列完全相同，就百分之百證明是同一家人",
      note: "本庭附註：粒線體相同只能支持同一母系；族群中不相干的人也可能序列相同。本案能確定，靠的是其他證據。" },
  ];
  const I = [
    { id: "I2-1", kind: "key", needsAnyOf: ["P2-2", "P2-1"], text: `${kid}和${lab(mt.relA)}的序列完全相同；和${lab(mt.relB)}有 ${nB} 處不同，所以可以排除${kid}是${B.name}的孩子` },
    { id: "I2-2", kind: "support", needsAnyOf: ["P2-1"], text: `${A.mom}已經過世，但${lab(mt.relA)}和她是同一條母系，粒線體 DNA 會相同` },
    { id: "I2-3", kind: "support", needsAnyOf: ["P2-2"], text: `粒線體相同，只能說明${kid}和${A.name}的母系相符，還需要其他證據來確認` },
  ];
  if (mt.distractor === "father") {
    I.push({ id: "T2-1", kind: "trap", misconception: "GF-28", text: `${kid}和${A.dad}的粒線體序列有 ${mt.diffD} 處不同，所以${A.dad}不是${kid}的爸爸`,
      judge: ["本庭請問：粒線體 DNA 是從爸爸還是媽媽那裡來的？", `請回到證物二，想想${A.dad}的粒線體是從誰那裡來的。`, "本庭提醒：粒線體 DNA 只由母親傳給子女，和父親的序列不同是正常的。"] });
  } else {
    I.push({ id: "T2-1", kind: "trap", misconception: "GF-31", text: `${kid}和${lab(mt.distractorId)}的粒線體序列有 ${mt.diffD} 處不同，所以${kid}不是${A.name}的孩子`,
      judge: ["本庭請問：表哥的粒線體 DNA，是從舅舅還是舅媽那裡來的？", `請回到證物二，看看表哥和${A.mom}是不是同一條母系。`, "本庭提醒：男性的粒線體 DNA 傳不下去，舅舅的孩子屬於舅媽的母系。"] });
  }
  I.push({ id: "T2-2", kind: "trap", misconception: "GF-29", text: `${kid}的序列和${lab(mt.relA)}完全一樣，所以${mt.relAShort}才是${kid}的媽媽`,
    judge: ["本庭請問：同一條母系上的人，粒線體序列會一樣嗎？", `請回到證物二，想想${lab(mt.relA)}、${A.mom}、${kid}是不是同一條母系。`, "本庭提醒：外婆、媽媽、阿姨和孩子都在同一條母系上，粒線體 DNA 本來就一樣。"] });
  I.push({ id: "T2-3", kind: "trap", misconception: "GF-30", text: `${kid}和${lab(mt.relA)}完全相同，所以百分之百確定${kid}是${A.name}的孩子`,
    judge: ["本庭請問：不相干的人，粒線體序列有沒有可能剛好一樣？", "請回到證物二，想想這項證據能說到多肯定。", "本庭提醒：粒線體相同只能支持同一母系，不能單獨證明親子關係。"] });
  return {
    id: "E2", name: "證物二：粒線體 DNA", source: "mtdna", expectStrength: "exclude",
    principles: P, inferences: I,
    judge: {
      missing: ["本庭注意到，證物二的粒線體 DNA 你沒有交代。它能說明什麼？", "請回到序列比對台的結果，替證物二寫一張推論卡。", `本庭提醒：鑑定報告要交代每一項證物。媽媽不在時，母系親人的粒線體可以代表她。`] ,
      strengthWrong: {
        confirm: ["本庭請問：粒線體序列相同，一定是同一家人嗎？", "請回到證物二，想想族群裡會不會有不相干的人序列也一樣。", "本庭提醒：相同只能支持同一母系；這項證據能排除另一家，但不能單獨確認。"],
        support: [`本庭請問：${B.name}的母系和${kid}有幾處不同？這樣還只是支持嗎？`, `請回到證物二，數一數${lab(mt.relB)}和${kid}不同的位置。`, "本庭提醒：多個位置不同，就能排除那一條母系。"],
        default: ["本庭請問：兩家的母系序列，和孩子的比對結果一樣嗎？", "請回到證物二，分別比對兩家的母系檢體。", "本庭提醒：一家相同、一家多處不同時，就能排除不同的那一家。"],
      },
    },
  };
}

function strFatherEvidence(c, d) {
  const { kid, A, B, sf } = d;
  const p = sf.prof;
  const k = sf.oneOnly;
  const shared = p[kid][k].find((x) => p[A.dad][k].includes(x));
  const other = p[kid][k].find((x) => x !== shared);
  const P = [
    { id: "P3-1", kind: "ok", text: "孩子在每個位點有一條帶來自父親：親生父親每個位點都至少有一條和孩子相同" },
    { id: "P3-2", kind: "ok", text: "多個位點都找不到和這位父親相同的條帶，就可以排除他" },
    { id: "P3-3", kind: "trap", misconception: "GF-32", text: "只有爸爸可以比對時，孩子的兩條帶都要在爸爸身上找得到",
      judge: ["本庭請問：孩子在一個位點有兩條帶，有幾條是爸爸給的？", "請回到證物三，檢查每個位點：孩子有沒有至少一條和這位父親相同？", "本庭提醒：只有父親可以比對時，每個位點只要求至少一條相同。"] },
    { id: "P3-4", kind: "trap", misconception: "GF-21", text: "和某位父親共有的條帶越多，越可能是他的孩子",
      judge: ["本庭請問：你比的是「像不像」，還是「每個位點有沒有父親給的那一條」？", "請回到證物三的膠圖，逐一檢查每個位點。", "本庭提醒：共有條帶的多寡不能判斷親子；要看每個位點都至少有一條相同。"] },
    { id: "P3-5", kind: "flaw", misconception: "GF-24", text: "條帶全部吻合，就是百分之百的證明",
      note: "本庭附註：只和父親比對時，吻合代表無法排除；本案能確定，是因為另一位父親在多個位點都被排除。" },
  ];
  const ex = sf.exLoci;
  const I = [
    { id: "I3-1", kind: "key", needsAnyOf: ["P3-1", "P3-2"], text: `${kid}每個位點都有一條帶和${A.dad}相同；和${B.dad}有 ${ex.length} 個位點完全沒有相同的條帶，所以${kid}是${A.name}的孩子` },
    { id: "I3-3", kind: "support", needsAnyOf: ["P3-2"], text: `${kid}位點 ${ex[0] + 1} 的 ${p[kid][ex[0]].join(" 和 ")}，${B.dad}一條都沒有` },
    { id: "T3-1", kind: "trap", misconception: "GF-32", text: `${kid}位點 ${k + 1} 只有 ${shared} 和${A.dad}相同，${other} ${A.dad}沒有，所以${A.dad}不是爸爸`,
      judge: ["本庭請問：孩子在這個位點的另一條帶，應該來自誰？", `請回到證物三的位點 ${k + 1}，想想${A.mom}不在的時候，能檢查的是哪一條。`, "本庭提醒：只有父親可以比對時，每個位點至少一條相同就符合。"] },
    { id: "T3-2", kind: "trap", misconception: "GF-21", text: `${kid}和${B.dad}在位點 ${sf.shareLocus + 1} 有一條相同，所以${B.dad}就是爸爸`,
      judge: ["本庭請問：只有一個位點有相同的條帶，其他位點呢？", `請回到證物三，逐一檢查每個位點有沒有和${B.dad}相同的條帶。`, "本庭提醒：每個位點都要至少一條相同；有多個位點完全不同，就能排除。"] },
    { id: "F3-1", kind: "flaw", misconception: "GF-23", needsAnyOf: ["P3-1", "P3-2"], text: `${kid}在位點 ${ex.at(-1) + 1} 和${B.dad}沒有相同的條帶，光這一個位點就能排除他`,
      note: "本庭附註：單一位點不符也可能是突變造成的，實務上要多個位點不符才判定排除。" },
  ];
  return {
    id: "E3", name: "證物三：DNA 電泳（父親比對）", source: "str", expectStrength: "confirm",
    principles: P, inferences: I,
    judge: {
      missing: ["本庭注意到，證物三的 DNA 你沒有交代。它可能是最有力的一項，為什麼不用？", "請回到電泳台的膠圖，替證物三寫一張推論卡。", "本庭提醒：鑑定報告要交代每一項證物。只有父親能比對時，要逐位點檢查有沒有相同的條帶。"],
      strengthWrong: { default: ["本庭請問：另一位父親在幾個位點完全沒有相同的條帶？這樣還只是「可能」嗎？", "請回到證物三，數一數每位父親和孩子完全不同的位點。", "本庭提醒：多個位點都沒有相同條帶時，可以排除那位父親；另一位每個位點都符合，就足以確認。"] },
    },
  };
}

export function generateB(spec) {
  const r = rng(spec.seed);
  const kid = spec.kidName;
  const pron = spec.kidSex === "F" ? "她" : "他";
  const [sA, sB] = spec.fams;
  const mk = (s, rel) => ({ s, name: `${s}家`, dad: `${s}先生`, mom: `${s}太太`, rel: relId(s, rel), relName: rel });
  const A = mk(sA, spec.relA);
  const B = mk(sB, spec.relB);
  const fam = { [A.name]: A, [B.name]: B };
  const famNames = [A.name, B.name];
  const truth = { [kid]: A.name };

  // 人物
  const people = {};
  for (const F of [A, B]) {
    people[F.dad] = { sex: "M" };
    people[F.mom] = { sex: "F" };
    people[F.rel] = { sex: "F" };
  }
  people[kid] = { sex: spec.kidSex };
  const bl = findBlood(r, spec, famNames, truth);
  for (const f of famNames) {
    people[fam[f].dad].abo = bl.parents[f].dad;
    people[fam[f].mom].abo = bl.parents[f].mom;
  }
  people[kid].abo = bl.kidAbo[kid];
  const cousin = `${sA}家的表哥`;
  if (spec.distractor === "cousin") people[cousin] = { sex: "M" };

  // 粒線體 DNA
  const base = Array.from({ length: 30 }, () => pick(r, BASES)).join("");
  const samples = { [kid]: base, [A.rel]: base, [B.rel]: mutate(r, base, 3) };
  const distractorId = spec.distractor === "cousin" ? cousin : A.dad;
  samples[distractorId] = mutate(r, base, spec.distractor === "cousin" ? 4 : 5);
  const refs = [A.rel, B.rel, distractorId];
  for (let i = refs.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [refs[i], refs[j]] = [refs[j], refs[i]];
  }
  const diffN = (x) => [...samples[kid]].filter((ch, i) => ch !== samples[x][i]).length;
  const labels = {
    [kid]: kid,
    [A.rel]: `${A.name}${A.relName}（${A.mom}的${A.relName === "外婆" ? "媽媽" : "妹妹"}）`,
    [B.rel]: `${B.name}${B.relName}（${B.mom}的${B.relName === "外婆" ? "媽媽" : "妹妹"}）`,
    [distractorId]: spec.distractor === "cousin" ? `${A.name}表哥（${A.mom}的哥哥的兒子）` : A.dad,
  };

  // 單親 STR
  const sf = findStrFather(r, spec, A, B, kid);

  // 劇情
  const S = SETTINGS_B[spec.setting];
  const f = { A, B, kid, pron, age: spec.age };
  const opening = [...S.opening(f), "你是新來的鑑定員。三件證物已經送到你的實驗台。記住，審判長只接受一種報告：**每一步都站得住的推理。**"];
  const closing = [
    `報告送出後，法院確認：${kid}是${A.name}的孩子。`,
    `${labels[A.rel].replace(/（.*$/, "")}握著${kid}的手，說${A.mom}一直留著${pron}小時候的照片。`,
    `${B.name}還在找他們的孩子。兩家人約好互相留意，一有消息就通知對方。`,
    `那位${S.staff}也來了。${kid}對${S.staff}說：「謝謝你們沒有放棄。」`,
    "鑑識能回答血緣的問題；而家人，是一起生活的人。",
  ];

  const c = {
    id: spec.id,
    title: spec.title,
    version: "0.1",
    note: "由 tools/generate-cases.mjs 產生（B 類：母系尋親）。請改 tools/case-variants.mjs 或產生器後重新產生，不要直接手改。",
    misconceptionHandbook: HANDBOOK,
    benchOrder: ["blood", "sequence", "gel"],
    story: {
      note: "學生看得到的劇情文字；closing 只在結案後顯示。",
      subtitle: `第 ${spec.no} 案：${spec.title}`,
      narrator: { name: "主任", avatar: "🧑‍🔬" },
      opening,
      evidenceBag: [
        { id: "X1", icon: "🩸", type: "bloodRecords", title: `證物一：${kid}的血液檢體＋父母血型紀錄`, intro: `社工陪同${kid}採血；兩位媽媽已經過世，她們的血型來自病歷。`,
          records: [
            ...famNames.flatMap((fn) => [
              { person: fam[fn].dad, label: fam[fn].dad, source: "捐血卡" },
              { person: fam[fn].mom, label: `${fam[fn].mom}（已過世）`, source: "病歷紀錄" },
            ]),
            { person: kid, label: `${kid}（待鑑定）`, pending: "待驗" },
          ] },
        { id: "X2", icon: "🧪", type: "text", title: "證物二：粒線體 DNA 檢體", text: `${refs.map((x) => labels[x]).join("、")}，以及${kid}，各一支口腔黏膜拭子。兩位媽媽都已過世，由母系親人提供檢體。` },
        { id: "X3", icon: "🧬", type: "text", title: "證物三：父親與孩子的 STR 檢體", text: `${A.dad}、${B.dad}、${kid}，各一支。已編號、未開封。` },
        { id: "X4", icon: "🗒️", type: "quote", title: `附件：${S.staff}的陳述`, summary: `${S.staff}的書面陳述`, text: S.testimony(f) },
      ],
      benchIntro: {
        blood: `先替${kid}驗血型。在玻片上滴抗 A 血清和抗 B 血清，看哪一格會凝集。兩位媽媽的血型來自病歷。驗完先想一想：每一家各自生得出什麼血型的孩子？`,
        sequence: `${kid}的媽媽可能已經不在了，但粒線體 DNA 由母親傳給所有子女：外婆、阿姨的序列，就是媽媽那一條母系的序列。逐一點出和${kid}不同的位置。注意，不是每一份檢體都屬於媽媽那一條母系。`,
        gel: "這一案只有父親可以比對。把樣本和分子量標準點進膠裡，接上電源。跑完後一個位點一個位點看：孩子有一條帶來自父親，親生父親每個位點都至少要有一條和孩子相同。",
        court: "三項證據，強度不一樣。有的只能排除，有的只能說『比較可能』，有的才能說『確定』。報告裡每一句話，都要經得起審判長追問。",
      },
      closing,
    },
    benches: {
      note: "由產生器產生的實驗台設定。",
      sequence: { source: "mtdna", region: "粒線體 DNA 高變異區（教學用簡化片段）", startPos: 16101, query: kid, references: refs, labels },
      gel: { timeOptions: [10, 40, 90], goodTime: 40, technicianReads: [A.dad, B.dad] },
    },
    babies: [kid],
    families: Object.fromEntries([A, B].map((F) => [F.name, { father: F.dad, mother: F.mom }])),
    solution: truth,
    people,
    evidence: {
      blood: { expect: spec.blood === "indistinguishable" ? "indistinguishable" : "exclude" },
      mtdna: { query: kid, samples, lineage: { [A.name]: [A.rel], [B.name]: [B.rel] }, distractors: [distractorId], minDiffExclude: 2, expect: "exclude" },
      str: { expect: "confirm", mode: "father", minExclusionLoci: 2, loci: LOCI, profiles: sf.prof },
    },
    reasoning: null,
    judge: {
      verdicts: { reject: "退回補正", close: "准予結案" },
      closing: "本庭審理完畢：鑑定報告的每一步都站得住，准予結案。",
      noConfirm: ["本庭請問：你的證據都在說「可能」或「排除」。有哪一項能說「確定」？", "請回到證物三，用父親的 DNA 比對寫出能確認的推論。", "本庭提醒：血型和粒線體都只能排除或支持。要結案，需要能確認父子關係的證據。"],
      wrongConclusion: ["本庭請問：你的結論，和你自己的推論卡一致嗎？", "你的結論和證物三互相矛盾，請逐一重看每個位點。", "本庭提醒：結論要和最有力的證據一致。請逐位點確認孩子和父親有沒有相同的條帶，再下結論。"],
      principleMismatch: ["本庭請問：你寫的理由，推得出你寫的推論嗎？", "請重看這張推論卡：「因為」後面的原理，要能說明「推論」那一句。", "本庭提醒：原理要和推論接得上，不能只是一句正確但無關的話。"],
    },
    cardsDoc: "推論卡庫.md",
    docSync: [],
  };
  const d = {
    spec, kids: [kid], famNames, fam, truth, bl, kid, A, B, sf,
    mt: { relA: A.rel, relB: B.rel, relAShort: A.relName, diffB: diffN(B.rel), distractor: spec.distractor, distractorId, diffD: diffN(distractorId) },
  };
  c.reasoning = {
    note: "推論卡：由產生器依本案數據組句。",
    demoTrap: { principle: "P2-1", inference: "T2-1" },
    strengths: { indistinguishable: "無法區分兩家", exclude: "可以排除某一家", support: "支持某一家，但不能確定", confirm: "足以確認" },
    evidence: [bloodEvidence(c, d), mtEvidence(c, d), strFatherEvidence(c, d)],
  };
  return c;
}

// ====================================================================
// C 類：動物案件（實驗台：蠅蛆發育、序列比對〔DNA 條碼〕、電泳〔個體比對〕）
// 保育類動物被盜獵：蠅蛆推算死亡時間、對照不在場證明；DNA 條碼鑑定查扣品的物種；STR 確認是不是同一隻。
// 設定：setting、suspects [嫌疑人（正解）, 另一人]、larva（exclude｜indistinguishable）、stage（2｜3 齡）、month、startDay、seed
// 數據都是教學用簡化數據。
// ====================================================================

export const LARVA_STAGES = [
  { name: "一齡幼蟲", minLen: 2, maxLen: 4, dd: 15, typicalDays: 1 },
  { name: "二齡幼蟲", minLen: 5, maxLen: 8, dd: 30, typicalDays: 2 },
  { name: "三齡幼蟲", minLen: 9, maxLen: 14, dd: 45, typicalDays: 3 },
];

const SETTINGS_C = {
  sambar: {
    anim: "水鹿", species: "台灣水鹿", place: "中央山脈的林道旁", cut: "後腿已經被切走", item: "鹿肉", claim: "山羊", claimNoun: "山羊肉", ranger: "巡山員",
    refs: [["水鹿參考", "台灣水鹿", true], ["梅花鹿參考", "梅花鹿（養殖）", false], ["山羊參考", "山羊", false]],
    awayB: "到台北的醫院陪太太待產（有住院陪病紀錄）", awayB2: "到外縣市的工地做工（有出勤紀錄）",
  },
  serow: {
    anim: "長鬃山羊", species: "長鬃山羊", place: "玉山山區的步道附近", cut: "頭和一大塊肉已經不見了", item: "羊肉", claim: "家養的山羊", claimNoun: "家養的山羊肉", ranger: "保育巡查員",
    refs: [["長鬃山羊參考", "長鬃山羊", true], ["山羊參考", "家養的山羊", false], ["綿羊參考", "綿羊", false]],
    awayB: "跟著進香團到南部（有遊覽車名單和照片）", awayB2: "到花蓮幫親戚收割（有親戚作證和照片）",
  },
  pangolin: {
    anim: "穿山甲", species: "穿山甲", place: "淺山的果園邊", cut: "鱗片和肉都被取走了", item: "肉", claim: "山豬", claimNoun: "山豬肉", ranger: "保育員",
    refs: [["穿山甲參考", "穿山甲", true], ["山豬參考", "山豬", false], ["家豬參考", "家豬", false]],
    awayB: "出國旅遊（有出入境紀錄）", awayB2: "在外地參加職訓課程（有簽到紀錄）",
  },
  bear: {
    anim: "台灣黑熊", species: "台灣黑熊", place: "大雪山的獵徑上", cut: "四隻腳掌都被切走了", item: "熊掌", claim: "豬腳", claimNoun: "滷豬腳", ranger: "巡山員",
    refs: [["黑熊參考", "台灣黑熊", true], ["家豬參考", "家豬", false], ["山豬參考", "山豬", false]],
    awayB: "在山下的醫院住院開刀（有病歷）", awayB2: "到外縣市的工地做工（有出勤紀錄）",
  },
  leopardcat: {
    anim: "石虎", species: "石虎", place: "苗栗淺山的雞舍附近", cut: "毛皮被剝走了", item: "毛皮", claim: "自己養死的貓", claimNoun: "家貓的毛皮", ranger: "保育志工",
    refs: [["石虎參考", "石虎", true], ["家貓參考", "家貓", false], ["白鼻心參考", "白鼻心", false]],
    awayB: "去外島探親（有船票和照片）", awayB2: "到外縣市幫忙婚禮（有照片和賓客作證）",
  },
};

/** 蠅蛆數據：溫度紀錄、標本、最後目擊日與嫌疑人行蹤，全部依條件搜尋。 */
function findLarva(r, spec) {
  const stage = LARVA_STAGES[spec.stage - 1];
  const N = 10;
  for (let t = 0; t < 20000; t++) {
    const means = Array.from({ length: N }, () => int(r, 13, 22));
    const nCold = int(r, 1, 2);
    for (let k = 0; k < nCold; k++) means[int(r, N - 5, N - 1)] = int(r, 6, 9);
    const days = means.map((mean, i) => ({ date: `${spec.month}月${spec.startDay + i}日`, mean }));
    const L = { baseTemp: 10, stages: LARVA_STAGES, days, specimens: [stage.maxLen], lastSeen: 0 };
    const A = larvaAnalysis(L);
    if (A.lay == null || A.lay < 3 || A.lay > N - 3) continue;
    if (!(A.naive > A.lay) || A.base0 === A.lay) continue;
    if (!days.slice(A.lay).some((d) => d.mean < 10)) continue;
    const lastSeen = A.lay - int(r, 1, 2);
    if (lastSeen < 1) continue;
    // 標本：最大的一隻在指定齡期，其他較小、分散在各齡期
    const oldest = int(r, stage.minLen + 1, stage.maxLen);
    const others = new Set();
    while (others.size < 4) {
      const sg = LARVA_STAGES[int(r, 0, spec.stage - 1)];
      const x = int(r, sg.minLen, Math.min(sg.maxLen, oldest - 1));
      if (x < oldest) others.add(x);
    }
    const specimens = [...others];
    specimens.splice(int(r, 0, specimens.length), 0, oldest);
    return { days, specimens, lastSeen, A };
  }
  throw new Error(`${spec.id}：找不到符合條件的蠅蛆數據`);
}

/** 個體 STR：查扣品和屍體完全相同；對照個體有一個位點相同、其他位點不同。 */
function findIdentityStr(r, spec) {
  const allele = (i) => int(r, DRAW[i][0], DRAW[i][1]);
  const pair = (i) => [allele(i), allele(i)].sort((a, b) => a - b);
  const same = (x, y) => x.join() === y.join();
  for (let t = 0; t < 20000; t++) {
    const carcass = LOCI.map((_, i) => pair(i));
    const keep = int(r, 0, LOCI.length - 1);
    const control = LOCI.map((_, i) => (i === keep ? [...carcass[i]] : pair(i)));
    const diff = LOCI.map((_, i) => !same(carcass[i], control[i]));
    if (diff.filter(Boolean).length !== LOCI.length - 1) continue;
    // 對照個體在不同的位點仍有一條相同的帶（「共有條帶」陷阱才有意義）
    if (!LOCI.some((_, i) => diff[i] && carcass[i].some((x) => control[i].includes(x)))) continue;
    const flat = (i) => [...carcass[i], ...control[i]];
    if (LOCI.some((_, i) => Math.max(...flat(i)) - Math.min(...flat(i)) < 3)) continue;
    return { profiles: { 屍體: carcass, 對照: control, 查扣品: carcass.map((p) => [...p]) }, keep, diffLoci: LOCI.map((_, i) => i).filter((i) => diff[i]) };
  }
  throw new Error(`${spec.id}：找不到符合條件的個體 STR 數據`);
}

/** DNA 條碼：查扣品和保育類參考序列差 1 處；和其他物種差 6 處以上。 */
function findBarcode(r, S) {
  for (let t = 0; t < 5000; t++) {
    const target = Array.from({ length: 30 }, () => pick(r, BASES)).join("");
    const query = mutate(r, target, 1);
    const seqs = { 查扣品: query, [S.refs[0][0]]: target };
    for (const [id] of S.refs.slice(1)) seqs[id] = mutate(r, target, int(r, 7, 9));
    const d = (id) => seqDiff(query, seqs[id]).length;
    if (d(S.refs[0][0]) !== 1) continue;
    if (S.refs.slice(1).some(([id]) => d(id) < 6)) continue;
    if (seqDiff(seqs[S.refs[1][0]], seqs[S.refs[2][0]]).length < 6) continue;
    return seqs;
  }
  throw new Error("找不到符合條件的 DNA 條碼");
}

function larvaEvidenceCards(c, d) {
  const { A: who, B: other, anim, L, LA, excl } = d;
  const day = (i) => L.days[i].date;
  const [ws, we] = LA.window;
  const P = [
    { id: "P1-1", kind: "ok", text: "蛆是蒼蠅產卵孵化的；最老的蛆，代表屍體至少已經死了多久" },
    { id: "P1-2", kind: "ok", text: "蛆的發育速度受溫度影響，要累加高於發育下限的溫度（積溫）來推算" },
    { id: "P1-3", kind: "trap", misconception: "GF-34", text: "蛆是從腐肉自己長出來的",
      judge: ["本庭請問：腐肉自己會生出蛆嗎？雷迪的實驗怎麼說？", "請回到證物一，想想屍體上的蛆是從哪裡來的。", "本庭提醒：蛆是蒼蠅產卵孵化的，所以蛆的年齡能用來推算時間。"] },
    { id: "P1-4", kind: "trap", misconception: "GF-33", text: "蛆越大，死亡時間就越久，和天氣無關",
      judge: ["本庭請問：一樣大的蛆，在熱天和冷天要長多久？", "請回到證物一的溫度紀錄，看看那幾天的天氣。", "本庭提醒：溫度越高發育越快，要用積溫推算，不能只看大小。"] },
    { id: "P1-5", kind: "trap", misconception: "GF-36", text: "只要溫度高於 0 °C，蛆就會發育",
      judge: ["本庭請問：低於發育下限的日子，蛆長了多少？", "請回到證物一，看看這種蒼蠅的發育下限是幾度。", "本庭提醒：積溫只累加高於發育下限的部分，低於下限算 0。"] },
  ];
  const I = [
    excl
      ? { id: "I1-1", kind: "key", needsAnyOf: ["P1-2", "P1-1"], text: `${anim}在 ${day(ws)}～${day(we)} 之間死亡；這段時間${other}都有不在場證明，所以可以排除${other}` }
      : { id: "I1-1", kind: "key", needsAnyOf: ["P1-2", "P1-1"], text: `${anim}在 ${day(ws)}～${day(we)} 之間死亡；這段時間${who}和${other}都沒有不在場證明，無法區分兩人` },
    { id: "I1-2", kind: "support", needsAnyOf: ["P1-2"], text: `最大的蛆 ${LA.oldest} mm 是${LA.stage.name}，往回累加到 ${LA.need} 度日是 ${day(we)}，所以死亡不晚於 ${day(we)}` },
    { id: "I1-3", kind: "support", needsAnyOf: ["P1-1"], text: `要用最大的 ${LA.oldest} mm 那隻推算，因為牠來自最早產卵的蒼蠅` },
    { id: "T1-1", kind: "trap", misconception: "GF-33",
      text: excl
        ? `課本說${LA.stage.name}約 ${LA.stage.typicalDays} 天，所以${anim}在 ${day(LA.naive)} 死亡；那天${other}沒有不在場證明，不能排除${other}`
        : `課本說${LA.stage.name}約 ${LA.stage.typicalDays} 天，所以${anim}在 ${day(LA.naive)} 死亡；那天${other}不在山上，可以排除${other}`,
      judge: ["本庭請問：課本的天數，是在幾度的天氣下量的？", "請回到證物一的溫度紀錄，用積溫重新推算。", "本庭提醒：那幾天比課本的條件冷，蛆長得慢，要用積溫推算。"] },
    { id: "T1-2", kind: "trap", misconception: "GF-36", text: `把每天的平均溫度直接加起來，到 ${day(LA.base0)} 就滿 ${LA.need} 度日，所以${anim}在 ${day(LA.base0)} 死亡`,
      judge: ["本庭請問：低於發育下限的溫度，也能算進積溫嗎？", `請回到證物一，每天先減掉發育下限 ${L.baseTemp} °C 再累加。`, "本庭提醒：有效積溫＝平均溫度 − 發育下限，低於下限算 0。"] },
    { id: "F1-1", kind: "flaw", misconception: "GF-35", needsAnyOf: ["P1-2"], text: `往回累加到 ${day(we)} 剛好滿 ${LA.need} 度日，所以${anim}就是在 ${day(we)} 死的`,
      note: "本庭附註：蛆的年齡只能推出最晚的死亡日；蒼蠅可能晚一點才產卵，報告應寫成一段時間範圍。" },
  ];
  return {
    id: "E1", name: "證物一：蠅蛆與死亡時間", source: "larva", expectStrength: excl ? "exclude" : "indistinguishable",
    principles: P, inferences: I,
    judge: {
      missing: ["本庭注意到，證物一的蠅蛆你沒有交代。它能說明什麼？", "請回到蠅蛆發育台的結果，替證物一寫一張推論卡。", "本庭提醒：鑑定報告要交代每一項證物。死亡時間能用來比對不在場證明。"],
      strengthWrong: excl
        ? { default: ["本庭請問：死亡時間範圍內，誰有不在場證明？", "請回到證物一，把死亡時間範圍和兩人的行蹤對照。", "本庭提醒：整段範圍都有不在場證明的人可以排除；但這不能確認誰盜獵。"] }
        : { default: ["本庭請問：死亡時間範圍內，兩人是不是都可能在場？", "請回到證物一，把死亡時間範圍和兩人的行蹤逐日對照。", "本庭提醒：兩人在那段時間都沒有不在場證明時，這項證據無法區分。"] },
    },
  };
}

function barcodeEvidenceCards(c, d) {
  const { A: who, anim, S, bc } = d;
  const sp = S.species;
  const diff = (id) => seqDiff(bc.查扣品, bc[id]).length;
  const claimRef = S.refs.find(([, name]) => name.includes(S.claim) || S.claim.includes(name))?.[0] ?? S.refs[2][0];
  const dmin = Math.min(...S.refs.slice(1).map(([id]) => diff(id)));
  const item = S.item;
  const P = [
    { id: "P2-1", kind: "ok", text: "把 DNA 條碼和已知物種的參考序列比對，最接近的就是可能的物種" },
    { id: "P2-2", kind: "ok", text: "同一物種的個體之間只差少數鹼基；不同物種的差異大得多" },
    { id: "P2-3", kind: "trap", misconception: "GF-37", text: "肉的顏色、紋路看起來像，就是同一種動物",
      judge: ["本庭請問：處理過的肉，光看外觀分得出物種嗎？", "請回到證物二，看看序列比對的結果。", "本庭提醒：外觀會因部位和處理方式改變，物種要靠 DNA 序列鑑定。"] },
    { id: "P2-4", kind: "trap", misconception: "GF-38", text: "序列只要有一個鹼基不同，就是不同物種",
      judge: ["本庭請問：同一種動物的不同個體，序列會完全一樣嗎？", "請回到證物二，比較查扣品和每個參考序列各差幾處。", "本庭提醒：只差一兩個鹼基通常是同種的不同個體；差很多才是不同物種。"] },
  ];
  const I = [
    { id: "I2-1", kind: "key", needsAnyOf: ["P2-2", "P2-1"], text: `查扣的${item}和${sp}只差 1 處、和其他物種差 ${dmin} 處以上，是${sp}，不是${who}說的${S.claim}` },
    { id: "I2-2", kind: "support", needsAnyOf: ["P2-2"], text: `查扣的${item}和${S.refs.find(([id]) => id === claimRef)[1]}的參考序列差 ${diff(claimRef)} 處，不是同一種動物` },
    { id: "I2-3", kind: "support", needsAnyOf: ["P2-1"], text: `物種相同只能說明是${sp}，還要比對 STR 才知道是不是山上那一隻` },
    { id: "T2-1", kind: "trap", misconception: "GF-38", text: `查扣的${item}和${sp}參考序列有 1 處不同，所以不是${sp}`,
      judge: ["本庭請問：同一種動物的每一隻，序列都完全一樣嗎？", "請回到證物二，比較查扣品和其他物種差了幾處。", "本庭提醒：差一兩處是同種的個體差異；要看和哪一種最接近。"] },
    { id: "T2-2", kind: "trap", misconception: "GF-39", text: `查扣的${item}是${sp}，所以一定就是山上那一頭${anim}`,
      judge: ["本庭請問：同一種動物，就一定是同一隻嗎？", "請回到證物三，看看個體比對要比什麼。", "本庭提醒：物種鑑定只說明是什麼動物；是不是同一隻，要比對 STR。"] },
    { id: "T2-3", kind: "trap", misconception: "GF-37", text: `查扣的${item}顏色和紋路像${S.claimNoun}，所以${who}說的是實話`,
      judge: ["本庭請問：處理過的肉，看外觀可靠嗎？", "請回到證物二，用序列比對的結果說話。", "本庭提醒：外觀不能鑑定物種，要和已知物種的參考序列比對。"] },
  ];
  return {
    id: "E2", name: "證物二：DNA 條碼（物種鑑定）", source: "barcode", expectStrength: "support",
    principles: P, inferences: I,
    judge: {
      missing: ["本庭注意到，證物二的 DNA 條碼你沒有交代。它說明了什麼？", "請回到序列比對台的結果，替證物二寫一張推論卡。", "本庭提醒：鑑定報告要交代每一項證物。查扣品是什麼物種，是重要的一步。"],
      strengthWrong: {
        confirm: ["本庭請問：同一種動物有很多隻，物種相同就是同一隻嗎？", "請回到證物三，看看哪一項證據能確認是同一隻。", "本庭提醒：物種相符只能支持查扣品和本案有關，不能確認就是同一隻。"],
        default: ["本庭請問：查扣品是保育類動物，和這起案件有沒有關係？", "請回到證物二，想想物種鑑定能說到多肯定。", "本庭提醒：物種相符能支持查扣品和本案有關，但不能確認就是同一隻。"],
      },
    },
  };
}

function identityEvidenceCards(c, d) {
  const { anim, idStr } = d;
  const ln = (i) => LOCI[i].name;
  const dl = idStr.diffLoci;
  const P = [
    { id: "P3-1", kind: "ok", text: "同一隻動物身上的每一份檢體，STR 每個位點都完全相同" },
    { id: "P3-2", kind: "ok", text: "不同個體會在多個位點不同；每個位點都相同，才能判定是同一隻" },
    { id: "P3-3", kind: "trap", misconception: "GF-39", text: "是同一種動物，就表示是同一隻",
      judge: ["本庭請問：同一種動物有很多隻，牠們的 STR 會一樣嗎？", "請回到證物三，比較對照個體和屍體的條帶。", "本庭提醒：物種相同不代表個體相同，要逐位點比對 STR。"] },
    { id: "P3-4", kind: "trap", misconception: "GF-21", text: "共有的條帶越多，就越可能是同一隻",
      judge: ["本庭請問：你比的是共有幾條，還是每個位點都相同？", "請回到證物三的膠圖，逐一檢查每個位點。", "本庭提醒：同一隻動物每個位點都完全相同，不是比誰共有的條帶多。"] },
    { id: "P3-5", kind: "flaw", misconception: "GF-24", text: "條帶全部吻合，就是百分之百的證明",
      note: "本庭附註：只比三個位點時，不相干的個體也有極小的機率完全相同；實務上會比更多位點。" },
  ];
  const I = [
    { id: "I3-1", kind: "key", needsAnyOf: ["P3-2", "P3-1"], text: `查扣品和屍體每個位點都完全相同，對照個體有 ${dl.length} 個位點不同，所以查扣品來自這頭${anim}` },
    { id: "I3-2", kind: "support", needsAnyOf: ["P3-2"], text: `對照個體在${dl.map(ln).join("、")}和屍體不同，可見不同的${anim} STR 不一樣` },
    { id: "T3-1", kind: "trap", misconception: "GF-21", text: `對照個體在${ln(idStr.keep)}和屍體完全相同，所以對照個體也可能是同一隻`,
      judge: ["本庭請問：只有一個位點相同，其他位點呢？", `請回到證物三，逐一檢查${LOCI.map((l) => l.name).join("、")}。`, "本庭提醒：每個位點都要完全相同才是同一隻；有多個位點不同就不是。"] },
    { id: "T3-2", kind: "trap", misconception: "GF-39", text: `查扣品和屍體都是${anim}，不用比 STR 也知道是同一隻`,
      judge: ["本庭請問：同一種動物，一定是同一隻嗎？", "請回到證物三，看看對照個體和屍體是不是同一種、STR 又一不一樣。", "本庭提醒：要確定是同一隻，要逐位點比對 STR。"] },
    { id: "F3-1", kind: "flaw", misconception: "GF-23", needsAnyOf: ["P3-2"], text: `對照個體在${ln(dl.at(-1))}和屍體不同，光這一個位點就能確定不是同一隻`,
      note: "本庭附註：單一位點不同也可能是判讀或突變造成的，實務上要多個位點不同才判定。" },
  ];
  return {
    id: "E3", name: "證物三：DNA 電泳（個體比對）", source: "str", expectStrength: "confirm",
    principles: P, inferences: I,
    judge: {
      missing: ["本庭注意到，證物三的 DNA 你沒有交代。它可能是最有力的一項，為什麼不用？", "請回到電泳台的膠圖，替證物三寫一張推論卡。", "本庭提醒：鑑定報告要交代每一項證物。個體比對要逐位點說明是否完全相同。"],
      strengthWrong: { default: ["本庭請問：查扣品和屍體每個位點都相同嗎？這樣還只是「可能」嗎？", "請回到證物三，逐一比對每個位點。", "本庭提醒：每個位點都完全相同、對照個體又明顯不同，就足以確認是同一隻。"] },
    },
  };
}

export function generateC(spec) {
  const r = rng(spec.seed);
  const S = SETTINGS_C[spec.setting];
  const [who, other] = spec.suspects;
  const excl = spec.larva === "exclude";
  const anim = S.anim;
  const lv = findLarva(r, spec);
  const LA0 = lv.A;
  const N = lv.days.length;
  const found = `${spec.month}月${spec.startDay + N}日`;
  const alibiB = excl
    ? { from: Math.max(0, lv.lastSeen - 1), to: LA0.lay, text: S.awayB }
    : { from: LA0.lay + 1, to: N - 1, text: S.awayB2 };
  const day = (i) => lv.days[i].date;
  const larva = {
    note: "教學用簡化數據，不是真實鑑定標準。",
    fly: "大頭金蠅", baseTemp: 10, stages: LARVA_STAGES, specimens: lv.specimens, days: lv.days, foundOn: found, lastSeen: lv.lastSeen,
    lastSeenNote: `${S.ranger}的自動相機在 **${day(lv.lastSeen)}** 還拍到這頭${anim}活著；屍體在 **${found}** 早上被發現。`,
    alibis: { [other]: { from: alibiB.from, to: alibiB.to } },
    expect: excl ? "exclude" : "indistinguishable",
  };
  const LA = larvaAnalysis(larva);
  const bc = findBarcode(r, S);
  const idStr = findIdentityStr(r, spec);
  const refIds = S.refs.map(([id]) => id);
  const order = [...refIds];
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const labels = { 查扣品: `${who}家查扣的${S.item}`, ...Object.fromEntries(S.refs.map(([id, name]) => [id, `${name}（參考序列）`])) };
  const qKey = "盜獵者";

  const c = {
    id: spec.id,
    title: spec.title,
    version: "0.1",
    note: "由 tools/generate-cases.mjs 產生（C 類：動物案件）。蠅蛆與序列都是教學用簡化數據。請改 tools/case-variants.mjs 或產生器後重新產生，不要直接手改。",
    misconceptionHandbook: HANDBOOK,
    benchOrder: ["larva", "sequence", "gel"],
    story: {
      note: "學生看得到的劇情文字；closing 只在結案後顯示。",
      subtitle: `第 ${spec.no} 案：${spec.title}`,
      narrator: { name: "主任", avatar: "🧑‍🔬" },
      opening: [
        `${found}早上，${S.ranger}在${S.place}發現一頭${anim}的屍體，${S.cut}。屍體上已經爬滿了蒼蠅的幼蟲。`,
        `${anim}是保育類野生動物。警方查訪附近的人，鎖定兩位嫌疑人：${who}和${other}。`,
        `警方在${who}家的冷凍庫裡查到一包${S.item}。${who}說：「那是${S.claimNoun}，市場買的。」`,
        `${other}最近也常在山區出入，但他說：「那幾天我根本不在山上。」`,
        "警方把鑑定委託給我們。",
        "你是新來的鑑定員。三件證物已經送到你的實驗台。記住，審判長只接受一種報告：**每一步都站得住的推理。**",
      ],
      evidenceBag: [
        { id: "X1", icon: "🪰", type: "text", title: "證物一：屍體上的蠅蛆與溫度紀錄", text: `從屍體上採到 ${lv.specimens.length} 隻幼蟲，已經量好體長；附近氣象站有每天的平均溫度。`,
          lines: [larva.lastSeenNote, "⚠ 本案的蠅蛆發育數據是教學用簡化數據。"] },
        { id: "X2", icon: "🥩", type: "text", title: `證物二：${who}家查扣的${S.item}`, text: `${who}說那是${S.claimNoun}。已經取下一小塊做 DNA 條碼鑑定。` },
        { id: "X3", icon: "🧬", type: "text", title: "證物三：個體比對的 STR 檢體", text: `屍體的組織、${who}家的查扣品，以及保育中心資料庫裡另一頭${anim}的檢體（對照），各一份。已編號、未開封。` },
        { id: "X4", icon: "🗒️", type: "text", title: "附件：兩位嫌疑人的行蹤", summary: "警方查證過的行蹤紀錄",
          text: "警方查證過的行蹤：",
          lines: [`**${other}**：${day(alibiB.from)}～${day(alibiB.to)}，${alibiB.text}。`, `**${who}**：說自己一直在家，沒有人能證明。`] },
      ],
      benchIntro: {
        larva: `${anim}的屍體上採到大頭金蠅的幼蟲。蛆是蒼蠅產卵孵化的，牠們的年齡可以推算死亡時間。但蛆長多快要看天氣：用溫度紀錄算積溫，不能只看大小。`,
        sequence: `${who}說查扣的${S.item}是${S.claimNoun}。把它的 DNA 條碼和幾種動物的參考序列逐一比對，點出不同的鹼基。注意：同一種動物的不同個體，也可能有一兩個鹼基不同。`,
        gel: "這一台要比對「是不是同一隻」。把樣本和標準品點進膠裡，接上電源。跑完後逐位點比較：同一隻動物的每一份檢體，每個位點都應該完全相同。",
        court: "三項證據，強度不一樣。有的只能排除，有的只能說『支持』，有的才能說『確定』。報告裡每一句話，都要經得起審判長追問。",
      },
      closing: [
        `報告送出後，警方依據鑑定結果，把${who}移送法辦。`,
        excl ? `${other}那幾天確實不在山上，嫌疑解除了。` : `${other}的嫌疑解除了。他說：「還好有實驗室，不然我也說不清楚。」`,
        `${S.ranger}說：「這頭${anim}，我們在相機裡看了好幾年。」`,
        "鑑識不只用在人身上，也能替不會說話的動物作證。",
      ],
    },
    benches: {
      note: "由產生器產生的實驗台設定。",
      sequence: { source: "barcode", region: "粒線體 COI 基因（DNA 條碼，教學用簡化片段）", startPos: 1, query: "查扣品", references: order, labels },
      gel: { timeOptions: [10, 40, 90], goodTime: 40, technicianReads: ["屍體", "對照"], studentReads: ["查扣品"] },
    },
    suspects: { [who]: { role: "查扣品的持有人" }, [other]: { role: "常在山區出入" } },
    conclusionOptions: { [qKey]: [who, other] },
    conclusionLabels: { [qKey]: `盜獵這頭${anim}的是` },
    solution: { [qKey]: who },
    people: {},
    evidence: {
      larva,
      barcode: {
        query: "查扣品", owner: who, claim: S.claim,
        samples: bc,
        references: Object.fromEntries(S.refs.map(([id, name, prot]) => [id, { species: name, protected: prot }])),
        sameSpeciesMax: 2, minSpeciesGap: 5, expect: "support",
      },
      str: { expect: "confirm", mode: "identity", reference: "屍體", items: { 查扣品: who }, controls: ["對照"], minExclusionLoci: 2, loci: LOCI, profiles: idStr.profiles },
    },
    reasoning: null,
    judge: {
      verdicts: { reject: "退回補正", close: "准予結案" },
      closing: "本庭審理完畢：鑑定報告的每一步都站得住，准予結案。",
      noConfirm: ["本庭請問：你的證據都在說「可能」或「排除」。有哪一項能說「確定」？", "請回到證物三，用個體比對寫出能確認的推論。", "本庭提醒：蠅蛆和物種鑑定都不能單獨定案。要結案，需要能確認是同一隻的證據。"],
      wrongConclusion: ["本庭請問：你的結論，和你自己的推論卡一致嗎？", "你的結論和證物三互相矛盾，請重看查扣品的推論卡。", "本庭提醒：結論要和最有力的證據一致。請想想查扣品是從誰家查到的，再下結論。"],
      principleMismatch: ["本庭請問：你寫的理由，推得出你寫的推論嗎？", "請重看這張推論卡：「因為」後面的原理，要能說明「推論」那一句。", "本庭提醒：原理要和推論接得上，不能只是一句正確但無關的話。"],
    },
    cardsDoc: "推論卡庫.md",
    docSync: [],
  };
  const d = { A: who, B: other, anim, S, L: larva, LA, excl, bc, idStr };
  c.reasoning = {
    note: "推論卡：由產生器依本案數據組句。",
    demoTrap: { principle: "P2-1", inference: "T2-2" },
    strengths: { indistinguishable: "無法區分兩位嫌疑人", exclude: "可以排除其中一人", support: "支持某一人，但不能確定", confirm: "足以確認" },
    evidence: [larvaEvidenceCards(c, d), barcodeEvidenceCards(c, d), identityEvidenceCards(c, d)],
  };
  return c;
}

// ---------- 寫檔 ----------

function verify(c) {
  const handbookText = readFileSync(resolve(root, "迷思概念手冊_遺傳與鑑識篇.md"), "utf8");
  const docs = { [HANDBOOK]: handbookText, [c.cardsDoc]: renderCards(c) };
  const res = checkCase(c, { docs });
  if (!res.ok) throw new Error(`${c.id} 沒有通過一致性檢查：\n${res.errors.map((e) => `  [${e.code}] ${e.msg}`).join("\n")}`);
  return res;
}

export function generate(spec) {
  if (spec.type === "A") return generateA(spec);
  if (spec.type === "B") return generateB(spec);
  if (spec.type === "C") return generateC(spec);
  throw new Error(`${spec.id}：還不支援類型 ${spec.type}`);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const only = process.argv[2];
  const indexPath = resolve(root, "cases/index.json");
  const index = JSON.parse(readFileSync(indexPath, "utf8"));
  const list = VARIANTS.filter((v) => !only || v.id === only);
  if (!list.length) {
    console.error(`沒有這個案件設定：${only}`);
    process.exit(1);
  }
  for (const spec of list) {
    const c = generate(spec);
    const res = verify(c);
    const dir = resolve(root, "cases", spec.id);
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, "case.json"), JSON.stringify(c, null, 2) + "\n", "utf8");
    writeFileSync(resolve(dir, "judge-scenarios.json"), JSON.stringify(scenariosFor(c), null, 2) + "\n", "utf8");
    writeFileSync(resolve(dir, c.cardsDoc), renderCards(c), "utf8");
    const entry = { id: spec.id, no: spec.no, type: spec.type, title: spec.title, dir: spec.id };
    const at = index.cases.findIndex((x) => x.id === spec.id);
    if (at >= 0) index.cases[at] = entry;
    else index.cases.push(entry);
    console.log(`✔ ${String(spec.no).padStart(2, "0")} ${spec.id}「${spec.title}」${res.warnings.length ? `（警告 ${res.warnings.length}：${res.warnings.map((w) => w.code).join("、")}）` : ""}`);
  }
  index.cases.sort((a, b) => a.no - b.no);
  writeFileSync(indexPath, JSON.stringify(index, null, 2) + "\n", "utf8");
  console.log(`已更新 cases/index.json（共 ${index.cases.length} 案）`);
}
