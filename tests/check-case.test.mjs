// 案件一致性檢查的測試：原始資料要通過；故意改壞任何一處都要被抓到。
// 執行：node --test tests/

import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { checkCase, loadCase } from "../tools/check-case.mjs";
import {
  aboCompatibility,
  strLocusConsistent,
  xAncestryPrior,
  xObligateCarriers,
} from "../lib/genetics.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { c: original, docs: originalDocs } = loadCase(resolve(here, "../cases/case01/case.json"));

/** 複製一份案件，套用改壞的動作後檢查，回傳錯誤代碼。 */
function codesAfter(mutate, { mutateDocs } = {}) {
  const c = structuredClone(original);
  const docs = { ...originalDocs };
  mutate?.(c);
  mutateDocs?.(docs);
  const r = checkCase(c, { docs });
  return r.errors.map((e) => e.code);
}

// ---------- 原始資料 ----------

test("原始的第一案資料全部通過、沒有警告", () => {
  const r = checkCase(original, { docs: originalDocs });
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.warnings, []);
});

// ---------- 遺傳函式 ----------

test("ABO：A × B 可以生出 O（AO × BO）", () => {
  const r = aboCompatibility("O", "B", "A");
  assert.equal(r.compatible, true);
  assert.deepEqual(r.requirements, { mother: ["BO"], father: ["AO"] });
});

test("ABO：O × A 生不出 B", () => {
  assert.equal(aboCompatibility("B", "A", "O").compatible, false);
});

test("ABO：AB 媽媽生不出 O", () => {
  assert.equal(aboCompatibility("O", "AB", "O").compatible, false);
});

test("STR：兩條帶都只能來自父親時要判為不符", () => {
  assert.equal(strLocusConsistent([12, 15], [13, 14], [12, 15]), false);
  assert.equal(strLocusConsistent([12, 13], [13, 14], [12, 15]), true);
  assert.equal(strLocusConsistent([21, 21], [21, 21], [20, 21]), true);
});

test("X 性聯：患病外公的女兒是必為帶因者、外孫女機率 1/2", () => {
  const people = {
    外公: { sex: "M", trait: "affected" },
    媽媽: { sex: "F", trait: "normal", father: "外公" },
    爸爸: { sex: "M", trait: "normal" },
    女兒: { sex: "F", trait: "normal", father: "爸爸", mother: "媽媽" },
  };
  assert.deepEqual(xObligateCarriers(people), ["媽媽"]);
  assert.equal(xAncestryPrior("女兒", people), 0.5);
});

test("X 性聯：族譜外的祖先視為不明（null），不是 0", () => {
  const people = { 媽媽: { sex: "F", trait: "normal" } };
  assert.equal(xAncestryPrior("媽媽", people), null);
});

// ---------- 改壞資料：每一種都要被抓到 ----------

test("改壞電泳：嬰兒甲位點 1 的 16 改成 17 → 與正解家庭不符", () => {
  const codes = codesAfter((c) => (c.evidence.str.profiles["嬰兒甲"][0] = [12, 17]));
  assert.ok(codes.includes("STR_TRUE_FAMILY_EXCLUDED"));
  assert.ok(codes.includes("STR_NOT_UNIQUE"));
});

test("改壞電泳：讓嬰兒乙也和陳家吻合 → 單看 STR 無法確定嬰兒乙", () => {
  const codes = codesAfter((c) => {
    // 陳家父母同時能解釋嬰兒甲與嬰兒乙的每個位點
    c.evidence.str.profiles["陳先生"] = [[11, 16], [7, 8], [20, 22]];
    c.evidence.str.profiles["陳太太"] = [[12, 13], [10, 11], [21, 24]];
  });
  // 一家只分一個嬰兒時配對仍唯一，但嬰兒乙單看 STR 兩家都吻合，推理會淪為排除法
  assert.ok(codes.includes("STR_BABY_AMBIGUOUS"));
  assert.ok(codes.includes("STR_WEAK_EXCLUSION"));
});

test("改壞電泳：另一家只剩 1 個位點不符 → 排除力不足", () => {
  const codes = codesAfter((c) => {
    // 林太太補上嬰兒甲位點 2 的 7、位點 3 的 22，只剩位點 1 不符；嬰兒乙仍與林家吻合
    c.evidence.str.profiles["林太太"] = [[13, 14], [7, 11], [21, 22]];
  });
  assert.ok(codes.includes("STR_WEAK_EXCLUSION"));
  assert.ok(!codes.includes("STR_TRUE_FAMILY_EXCLUDED"), "嬰兒乙與林家應該仍然吻合");
});

test("改回舊資料：只數條帶會碰巧選對家 → 陷阱無效", () => {
  const codes = codesAfter((c) => {
    c.evidence.str.profiles["林先生"] = [[12, 15], [8, 10], [20, 23]];
    c.evidence.str.profiles["嬰兒乙"] = [[13, 15], [8, 11], [21, 23]];
  });
  assert.ok(codes.includes("STR_TRAP_INEFFECTIVE"));
});

test("陷阱的誘答對象設成正解家庭的人 → 陷阱無效", () => {
  const codes = codesAfter((c) => (c.evidence.str.traps[0].lure = "陳太太"));
  assert.ok(codes.includes("STR_TRAP_INEFFECTIVE"));
});

test("改壞電泳：位點片段範圍重疊", () => {
  const codes = codesAfter((c) => (c.evidence.str.loci[1].offsetBp = 140));
  assert.ok(codes.includes("STR_WINDOW_OVERLAP"));
});

test("改壞電泳：等位基因超出範圍、格式錯誤", () => {
  assert.ok(codesAfter((c) => (c.evidence.str.profiles["林先生"][0] = [12, 99])).includes("STR_OUT_OF_RANGE"));
  assert.ok(codesAfter((c) => (c.evidence.str.profiles["林先生"][0] = [12])).includes("STR_PROFILE_SHAPE"));
});

test("改壞血型：嬰兒甲改成 B 型 → 正解不可能成立", () => {
  const codes = codesAfter((c) => (c.people["嬰兒甲"].abo = "B"));
  assert.ok(codes.includes("BLOOD_SOLUTION_INCOMPATIBLE"));
  assert.ok(codes.includes("BLOOD_EXPECT_MISMATCH"));
});

test("改壞血型：陳太太改成 AB 型 → 血型變成可以排除，與預期「無法區分」不符", () => {
  const codes = codesAfter((c) => (c.people["陳太太"].abo = "AB"));
  assert.ok(codes.includes("BLOOD_EXPECT_MISMATCH"));
});

test("改壞系譜：外公改成正常 → 和訪談矛盾", () => {
  const codes = codesAfter((c) => (c.people["陳太太的外公"].trait = "normal"));
  assert.ok(codes.includes("INTERVIEW_CONTRADICTS"));
});

test("改壞系譜：外公和哥哥都改成正常 → 性聯證據不再偏向陳家", () => {
  const codes = codesAfter((c) => {
    c.people["陳太太的外公"].trait = "normal";
    c.people["陳太太的哥哥"].trait = "normal";
  });
  assert.ok(codes.includes("XLINK_EXPECT_MISMATCH"));
  assert.ok(codes.includes("OBLIGATE_MISMATCH"));
});

test("改壞系譜：林太太的爸爸改成患病 → 性聯證據變成誤導（偏向林家）", () => {
  const codes = codesAfter((c) => (c.people["林太太的爸爸"].trait = "affected"));
  assert.ok(codes.includes("XLINK_MISLEADS"));
});

test("改壞系譜：漏列必為帶因者", () => {
  const codes = codesAfter((c) => (c.evidence.xlinked.obligateCarriers = ["陳太太的媽媽"]));
  assert.ok(codes.includes("OBLIGATE_MISMATCH"));
});

test("改壞系譜：患病女性的父親正常（X 性聯隱性下不可能）", () => {
  const codes = codesAfter((c) => (c.people["林太太"].trait = "affected"));
  assert.ok(codes.includes("PEDIGREE_INCONSISTENT"));
});

test("改壞訪談：刪掉外婆那半句 → 系譜資訊缺漏", () => {
  const codes = codesAfter((c) => {
    const iv = c.interviews.find((x) => x.text.includes("外婆"));
    iv.facts = iv.facts.filter((f) => f.person !== "陳太太的外婆");
  });
  assert.ok(codes.includes("PEDIGREE_FACT_MISSING"));
});

test("改壞訪談：facts 的關鍵詞不在句子裡", () => {
  const codes = codesAfter((c) => (c.interviews[0].facts[0].mention = "不存在的詞"));
  assert.ok(codes.includes("INTERVIEW_MENTION"));
});

test("改壞正解：兩個嬰兒分給同一家", () => {
  const codes = codesAfter((c) => (c.solution["嬰兒乙"] = "陳家"));
  assert.ok(codes.includes("SOLUTION_INVALID"));
});

// ---------- 文件同步 ----------

test("規格書的電泳表和設定檔不同步 → 抓到", () => {
  const codes = codesAfter(null, {
    mutateDocs: (d) => (d["../../規格書.md"] = d["../../規格書.md"].replace("| 嬰兒甲 | 12, 16 |", "| 嬰兒甲 | 12, 17 |")),
  });
  assert.ok(codes.includes("DOC_STR_DRIFT"));
});

test("規格書寫的嬰兒血型和設定檔不同步 → 抓到", () => {
  const codes = codesAfter(null, {
    mutateDocs: (d) => (d["../../規格書.md"] = d["../../規格書.md"].replace("嬰兒乙 **A 型**", "嬰兒乙 **B 型**")),
  });
  assert.ok(codes.includes("DOC_PEOPLE_DRIFT"));
});

test("劇本的系譜正解把外婆寫成缺乏 → 抓到", () => {
  const codes = codesAfter(null, {
    mutateDocs: (d) => (d["劇本.md"] = d["劇本.md"].replace("| I | 外婆 | 女 | 正常 |", "| I | 外婆 | 女 | 缺乏 |")),
  });
  assert.ok(codes.includes("DOC_PEOPLE_DRIFT"));
});

test("劇本的系譜正解漏標必為帶因者 → 抓到", () => {
  const codes = codesAfter(null, {
    mutateDocs: (d) =>
      (d["劇本.md"] = d["劇本.md"].replace("**必為帶因者**（兒子患病，X 來自她）", "可能帶因")),
  });
  assert.ok(codes.includes("DOC_PEOPLE_DRIFT"));
});

// ---------- 推論卡庫與法官語句 ----------

const ev = (c, id) => c.reasoning.evidence.find((e) => e.id === id);
const card = (c, id) =>
  c.reasoning.evidence.flatMap((e) => [...e.principles, ...e.inferences]).find((x) => x.id === id);
// 改卡片內容後，審閱稿一定會過期；這組測試只看「卡片規則」本身的錯誤
const cardCodes = (mutate) => codesAfter(mutate).filter((x) => x !== "CARDS_DOC_STALE");

test("法官語句直接說出答案 → 抓到", () => {
  const codes = cardCodes((c) => (card(c, "T2-1").judge[1] = "請回到證物二：嬰兒甲是陳家的孩子。"));
  assert.ok(codes.includes("JUDGE_REVEALS_ANSWER"));
});

test("反問句不是問句、不是本庭口吻 → 抓到", () => {
  const codes = cardCodes((c) => (card(c, "T1-1").judge[0] = "林家可以生出 O 型。"));
  assert.ok(codes.includes("JUDGE_NOT_QUESTION"));
  assert.ok(codes.includes("JUDGE_VOICE"));
});

test("法官語句超過三句 → 抓到", () => {
  const codes = cardCodes((c) => (card(c, "T3-1").judge[2] = "本庭提醒：一。二。三。四。"));
  assert.ok(codes.includes("JUDGE_TOO_LONG"));
});

test("第二段沒有指出證物 → 抓到", () => {
  const codes = cardCodes((c) => (card(c, "T3-2").judge[1] = "請再想想看。"));
  assert.ok(codes.includes("JUDGE_NO_POINTER"));
});

test("誘答卡只有兩段語句 → 抓到", () => {
  const codes = cardCodes((c) => card(c, "P2-4").judge.pop());
  assert.ok(codes.includes("JUDGE_LEVELS"));
});

test("誘答卡少於 3 張 → 抓到", () => {
  const codes = cardCodes((c) => {
    const e = ev(c, "E1");
    e.principles = e.principles.filter((x) => x.kind !== "trap");
    e.inferences = e.inferences.filter((x) => x.id !== "T1-1" && x.id !== "T1-2");
  });
  assert.ok(codes.includes("CARDS_COUNT"));
});

test("主卡需要的原理指到誘答原理 → 抓到", () => {
  const codes = cardCodes((c) => (card(c, "I3-1").needsAnyOf = ["P3-3"]));
  assert.ok(codes.includes("CARDS_NEEDS"));
});

test("證物預期強度和證據資料算出來的不一致 → 抓到", () => {
  const codes = cardCodes((c) => (ev(c, "E2").expectStrength = "confirm"));
  assert.ok(codes.includes("CARDS_STRENGTH_MISMATCH"));
});

test("改了血型資料讓血型能排除，卡庫卻還寫無法區分 → 抓到", () => {
  const codes = cardCodes((c) => (c.people["陳太太"].abo = "AB"));
  assert.ok(codes.includes("CARDS_STRENGTH_MISMATCH"));
});

test("誘答卡沒有迷思編號 → 抓到", () => {
  const codes = cardCodes((c) => delete card(c, "T1-3").misconception);
  assert.ok(codes.includes("CARDS_MISCONCEPTION"));
});

test("瑕疵卡附註不是本庭口吻 → 抓到", () => {
  const codes = cardCodes((c) => (card(c, "F3-1").note = "單一位點不夠。"));
  assert.ok(codes.includes("CARDS_FLAW_NOTE"));
});

test("卡片編號重複 → 抓到", () => {
  const codes = cardCodes((c) => (card(c, "I1-2").id = "I1-1"));
  assert.ok(codes.includes("CARDS_DUP_ID"));
});

test("缺少某個錯誤強度的語句 → 抓到", () => {
  const codes = cardCodes((c) => delete ev(c, "E2").judge.strengthWrong.exclude);
  assert.ok(codes.includes("JUDGE_MISSING"));
});

test("改了 case.json 卻沒重新產生審閱稿 → 抓到", () => {
  const codes = codesAfter((c) => (card(c, "I1-1").text += "。"));
  assert.ok(codes.includes("CARDS_DOC_STALE"));
});

// ---------- 迷思概念手冊 ----------

const HB = "../../迷思概念手冊_遺傳與鑑識篇.md";
const hbCodes = (edit) => codesAfter(null, { mutateDocs: (d) => (d[HB] = edit(d[HB])) });

test("設定檔引用不存在的迷思編號 → 抓到", () => {
  const codes = codesAfter((c) => (c.interviews[1].misconception = "GF-99"));
  assert.ok(codes.includes("MISCONCEPTION_UNKNOWN"));
});

test("手冊條目漏了「正確概念」的粗體結尾 → 抓到", () => {
  assert.ok(hbCodes((t) => t.replace("**正確概念**\n✓ Y 聯遺傳", "**正確概念\n✓ Y 聯遺傳")).includes("HANDBOOK_FORMAT"));
});

test("手冊條目缺「本案」 → 抓到", () => {
  assert.ok(hbCodes((t) => t.replace("**本案**：電泳台的說明與讀膠。", "")).includes("HANDBOOK_FORMAT"));
});

test("改了條目類型，卻沒改條數表與分布表 → 抓到", () => {
  const codes = hbCodes((t) => t.replace("#### GF-01　C 過度類化型", "#### GF-01　A 直覺經驗型"));
  assert.ok(codes.includes("HANDBOOK_FORMAT"));
});

test("類型代碼和名稱對不上 → 抓到", () => {
  assert.ok(hbCodes((t) => t.replace("#### GF-07　D 相似概念干擾型", "#### GF-07　D 字面聯想型")).includes("HANDBOOK_FORMAT"));
});

test("刪掉一條（編號斷掉、合計不符）→ 抓到", () => {
  const codes = hbCodes((t) => t.replace(/#### GF-11[\s\S]*?(?=#### GF-12)/, ""));
  assert.ok(codes.includes("HANDBOOK_FORMAT"));
});

test("對照表引用不存在的編號 → 抓到", () => {
  assert.ok(hbCodes((t) => t.replace("| GF-23 |", "| GF-99 |")).includes("HANDBOOK_FORMAT"));
});

test("劇本的訪談原文被改了一個字 → 抓到", () => {
  const codes = codesAfter(null, {
    mutateDocs: (d) => (d["劇本.md"] = d["劇本.md"].replace("外婆就沒有。", "外婆也沒有。")),
  });
  assert.ok(codes.includes("DOC_INTERVIEW_DRIFT"));
});
