#!/usr/bin/env node
// 案件一致性檢查（工作清單 B2）
// 用法：node tools/check-case.mjs [cases/case01/case.json] [--json]
// 有錯誤時結束碼為 1。

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  aboCompatibility,
  strCompare,
  strCompareFather,
  seqDiff,
  strSharedBands,
  strBandSize,
  xObligateCarriers,
  xCarrierProbability,
  xPedigreeProblems,
  compareCarrierScore,
} from "../lib/genetics.mjs";
import { parseHandbook, collectMisconceptionRefs } from "../lib/handbook.mjs";
import { larvaAnalysis, alibiCovers, alibiOn } from "../lib/larva.mjs";
import { renderCards } from "./render-cards.mjs";

const ABO_SET = new Set(["A", "B", "AB", "O"]);

/**
 * 檢查一份案件設定。
 * @param {object} c 案件 JSON
 * @param {object} [opts]
 * @param {Record<string,string>} [opts.docs] docSync 用到的文件內容，鍵為 docSync.file；沒給就略過文件同步檢查
 */
export function checkCase(c, opts = {}) {
  const errors = [];
  const warnings = [];
  const report = []; // { section, lines: [] }
  const err = (code, msg) => errors.push({ code, msg });
  const warn = (code, msg) => warnings.push({ code, msg });
  const section = (title) => {
    const s = { title, lines: [] };
    report.push(s);
    return s.lines;
  };

  const people = c.people ?? {};
  const babies = c.babies ?? [];
  const families = c.families ?? {};
  const famNames = Object.keys(families);
  // 動物案件（C 類）：沒有家庭與嬰兒，改問「誰是嫌疑人」；家庭相關的各節照樣執行但不印出
  const animal = !!c.suspects;
  const fsec = (title) => (animal ? [] : section(title));

  // ---------- 0. 基本結構 ----------
  const s0 = section("基本結構");
  for (const b of babies) if (!people[b]) err("STRUCT_MISSING_PERSON", `嬰兒 ${b} 不在 people 裡`);
  for (const [fam, f] of Object.entries(families)) {
    for (const role of ["father", "mother"]) {
      if (!people[f[role]]) err("STRUCT_MISSING_PERSON", `${fam} 的 ${role} ${f[role]} 不在 people 裡`);
    }
    if (people[f.father]?.sex !== "M") err("STRUCT_SEX", `${fam} 的父親 ${f.father} 性別不是 M`);
    if (people[f.mother]?.sex !== "F") err("STRUCT_SEX", `${fam} 的母親 ${f.mother} 性別不是 F`);
  }
  for (const [id, p] of Object.entries(people)) {
    for (const rel of ["father", "mother"]) {
      if (p[rel] && !people[p[rel]]) err("STRUCT_MISSING_PERSON", `${id} 的 ${rel} ${p[rel]} 不在 people 裡`);
    }
    if (p.father && people[p.father]?.sex === "F") err("STRUCT_SEX", `${id} 的父親 ${p.father} 是女性`);
    if (p.mother && people[p.mother]?.sex === "M") err("STRUCT_SEX", `${id} 的母親 ${p.mother} 是男性`);
  }
  const sol = c.solution ?? {};
  const solFams = babies.map((b) => sol[b]);
  if (babies.some((b) => !famNames.includes(sol[b]))) err("SOLUTION_INVALID", "solution 有嬰兒沒有對應到已知家庭");
  if (new Set(solFams).size !== solFams.length) err("SOLUTION_INVALID", "solution 把兩名以上嬰兒分給同一家");
  if (!animal) {
    s0.push(`人物 ${Object.keys(people).length} 位、家庭 ${famNames.length} 個、待鑑定嬰兒 ${babies.length} 名`);
    s0.push(`正解：${babies.map((b) => `${b} → ${sol[b]}`).join("；")}`);
  }
  const suspectNames = Object.keys(c.suspects ?? {});
  const solKeys = Object.keys(sol);
  const culprit = animal ? sol[solKeys[0]] : null;
  if (animal) {
    if (solKeys.length !== 1) err("SOLUTION_INVALID", "動物案件的 solution 要剛好一題");
    if (!suspectNames.includes(culprit)) err("SOLUTION_INVALID", `solution 的答案 ${culprit} 不是嫌疑人`);
    const opts = c.conclusionOptions?.[solKeys[0]] ?? [];
    if (opts.join() !== suspectNames.join()) err("SOLUTION_INVALID", "conclusionOptions 要列出全部嫌疑人（順序相同）");
    if (suspectNames.length < 2) err("SOLUTION_INVALID", "至少要有兩位嫌疑人");
    s0.push(`嫌疑人 ${suspectNames.length} 位：${suspectNames.join("、")}；正解：${solKeys[0]} → ${culprit}`);
  }

  // 所有「嬰兒→家庭」的一對一配對
  const assignments = permutations(famNames, babies.length).map((fams) =>
    Object.fromEntries(babies.map((b, i) => [b, fams[i]])),
  );
  const isSolution = (a) => babies.every((b) => a[b] === sol[b]);

  // ---------- 1. 血型 ----------
  const s1 = fsec("證據一：ABO 血型");
  const bloodCompat = {}; // baby -> fam -> result
  for (const b of babies) {
    bloodCompat[b] = {};
    const bp = people[b]?.abo;
    if (!ABO_SET.has(bp)) {
      err("BLOOD_INVALID", `${b} 的血型 ${bp} 不合法`);
      continue;
    }
    for (const fam of famNames) {
      const { father, mother } = families[fam];
      const mp = people[mother]?.abo;
      const fp = people[father]?.abo;
      if (!ABO_SET.has(mp) || !ABO_SET.has(fp)) {
        err("BLOOD_INVALID", `${fam} 父母血型不合法`);
        continue;
      }
      const r = aboCompatibility(bp, mp, fp);
      bloodCompat[b][fam] = r;
      const req = [];
      if (r.requirements.mother) req.push(`${mother} 必須是 ${r.requirements.mother.join(" 或 ")}`);
      if (r.requirements.father) req.push(`${father} 必須是 ${r.requirements.father.join(" 或 ")}`);
      s1.push(
        `${b}（${bp} 型）× ${fam}（父 ${fp}、母 ${mp}）：${r.compatible ? "相容" : "不相容"}` +
          (req.length ? `；條件：${req.join("，")}` : ""),
      );
    }
  }
  const bloodOk = (a) => babies.every((b) => bloodCompat[b]?.[a[b]]?.compatible);
  if (!bloodOk(sol)) err("BLOOD_SOLUTION_INCOMPATIBLE", "正解的配對在血型上不可能成立");
  const bloodPossible = assignments.filter(bloodOk);
  // 血型只能排除、不能確認：就算排除後只剩一種配對（靠「二選一」推出來的），強度仍算「可以排除」
  const bloodResult = bloodPossible.length === assignments.length ? "indistinguishable" : "exclude";
  s1.push(`結論：可能的配對 ${bloodPossible.length}／${assignments.length} 種 → ${strengthLabel(bloodResult)}`);
  const bloodExpect = c.evidence?.blood?.expect;
  if (bloodExpect && bloodExpect !== bloodResult) {
    err("BLOOD_EXPECT_MISMATCH", `血型證據預期「${strengthLabel(bloodExpect)}」，實際算出「${strengthLabel(bloodResult)}」`);
  }

  // ---------- 2. 系譜＋X 性聯隱性性狀 ----------
  const traitName = c.traitInfo?.short ?? "性聯性狀";
  // 沒有 X 性聯證據的案件（例如母系尋親、動物案件）：照樣執行，但不印這一節
  const s2 = c.evidence?.xlinked ? section(`證據二：系譜與${traitName}（X 性聯隱性）`) : [];
  const g = c.evidence?.xlinked ?? {};
  const xStrengths = [];
  for (const prob of xPedigreeProblems(people, babies)) err("PEDIGREE_INCONSISTENT", prob);
  const obligate = xObligateCarriers(people, babies);
  s2.push(`必為帶因者（程式推算）：${obligate.join("、") || "無"}`);
  const declared = g.obligateCarriers ?? [];
  const missing = obligate.filter((x) => !declared.includes(x));
  const extra = declared.filter((x) => !obligate.includes(x));
  if (missing.length) err("OBLIGATE_MISMATCH", `設定檔漏列必為帶因者：${missing.join("、")}`);
  if (extra.length) err("OBLIGATE_MISMATCH", `設定檔多列了不是必為帶因者的人：${extra.join("、")}`);

  for (const fam of famNames) {
    const m = families[fam].mother;
    s2.push(`${fam} 母親 ${m} 的帶因機率：${probLabel(xCarrierProbability(m, people, babies))}`);
  }
  for (const b of babies) {
    const bp = people[b];
    let favors = null;
    let strength = "none";
    if (bp?.sex === "M" && bp.trait === "affected") {
      // 兒子的 X 只來自母親：比較各家母親的帶因機率
      const scores = famNames.map((fam) => ({ fam, p: xCarrierProbability(families[fam].mother, people, babies) }));
      const zero = scores.filter((s) => s.p === 0);
      scores.sort((x, y) => compareCarrierScore(y.p, x.p));
      const best = scores[0];
      const tie = scores.length > 1 && compareCarrierScore(scores[0].p, scores[1].p) === 0;
      if (!tie) {
        favors = best.fam;
        strength = zero.length === scores.length - 1 && best.p === 1 ? "confirm" : zero.length ? "exclude" : "support";
      }
      s2.push(
        `${b} 是患病男孩 → 致病基因來自母親；` +
          scores.map((s) => `${families[s.fam].mother} ${probLabel(s.p)}`).join("、") +
          ` → ${favors ? `偏向 ${favors}（${strengthLabel(strength)}）` : "無法區分"}`,
      );
      const affectedFathers = famNames.filter((fam) => people[families[fam].father]?.trait === "affected");
      for (const fam of affectedFathers) {
        s2.push(`  陷阱提醒：${families[fam].father} 患病，但父親只給兒子 Y 染色體，與 ${b} 的病無關`);
      }
    } else if (bp?.sex === "M" && bp.trait === "normal") {
      s2.push(`${b} 是未患病男孩 → 任何母親（含帶因者）都可能生出，無法區分`);
    } else {
      s2.push(`${b}：本程式目前只處理男嬰的 X 性聯推論，未評估`);
    }
    if (favors && favors !== sol[b]) {
      err("XLINK_MISLEADS", `${traitName}證據讓 ${b} 偏向 ${favors}，與正解 ${sol[b]} 相反`);
    }
    xStrengths.push(strength);
    const ex = g.expect?.[b];
    if (ex && (ex.favors !== favors || ex.strength !== strength)) {
      err(
        "XLINK_EXPECT_MISMATCH",
        `${b} 的${traitName}證據預期「${ex.favors ?? "無法區分"}／${strengthLabel(ex.strength)}」，實際算出「${favors ?? "無法區分"}／${strengthLabel(strength)}」`,
      );
    }
  }

  // ---------- 3. STR 電泳 ----------
  const s3 = section(animal ? "證據：個體比對（STR）" : "證據三：DNA 電泳（STR）");
  const str = c.evidence?.str ?? {};
  const loci = str.loci ?? [];
  const lociNames = loci.map((l) => l.name);
  const profiles = str.profiles ?? {};
  const minEx = str.minExclusionLoci ?? 2;
  if (minEx > loci.length) err("STR_MIN_EXCLUSION_IMPOSSIBLE", `minExclusionLoci=${minEx} 大於位點數 ${loci.length}`);

  // mode：parents（雙親比對，預設）｜father（只有父親可以比對：每個位點至少一條和父親相同）
  const strMode = str.mode ?? "parents";
  const needProfiles = strMode === "identity"
    ? [str.reference, ...Object.keys(str.items ?? {}), ...(str.controls ?? [])]
    : [...babies, ...famNames.flatMap((f) => (strMode === "father" ? [families[f].father] : [families[f].father, families[f].mother]))];
  let profilesOk = true;
  for (const id of needProfiles) {
    const pr = profiles[id];
    if (!pr) {
      err("STR_MISSING_PROFILE", `${id} 沒有 STR 資料`);
      profilesOk = false;
      continue;
    }
    if (pr.length !== loci.length) {
      err("STR_PROFILE_SHAPE", `${id} 的位點數 ${pr.length} ≠ ${loci.length}`);
      profilesOk = false;
      continue;
    }
    pr.forEach((al, i) => {
      if (!Array.isArray(al) || al.length !== 2 || !al.every((x) => Number.isInteger(x) && x > 0)) {
        err("STR_PROFILE_SHAPE", `${id} 在 ${lociNames[i]} 必須是兩個正整數`);
        profilesOk = false;
        return;
      }
      const [lo, hi] = loci[i].alleleRange ?? [1, 99];
      for (const x of al) {
        if (x < lo || x > hi) err("STR_OUT_OF_RANGE", `${id} 在 ${lociNames[i]} 的 ${x} 超出允許範圍 ${lo}–${hi}`);
      }
    });
  }
  // 各位點的片段大小範圍不能重疊，否則同一條膠道上分不出是哪個位點
  const windows = loci.map((l) => ({
    name: l.name,
    lo: strBandSize(l, l.alleleRange[0]),
    hi: strBandSize(l, l.alleleRange[1]),
  }));
  for (let i = 0; i < windows.length; i++) {
    for (let j = i + 1; j < windows.length; j++) {
      const a = windows[i];
      const b = windows[j];
      if (a.lo <= b.hi && b.lo <= a.hi) err("STR_WINDOW_OVERLAP", `${a.name}（${a.lo}–${a.hi} bp）與 ${b.name}（${b.lo}–${b.hi} bp）片段範圍重疊`);
    }
  }
  s3.push(`位點片段範圍：${windows.map((w) => `${w.name} ${w.lo}–${w.hi} bp`).join("、")}`);

  const strEx = {}; // baby -> fam -> excluded[]
  let strResult = null;
  if (profilesOk) {
    for (const b of babies) {
      strEx[b] = {};
      for (const fam of famNames) {
        const { father, mother } = families[fam];
        const { excluded } = strMode === "father"
          ? strCompareFather(profiles[b], profiles[father], lociNames)
          : strCompare(profiles[b], profiles[mother], profiles[father], lociNames);
        strEx[b][fam] = excluded;
        s3.push(
          `${b} × ${fam}：` +
            (excluded.length === 0
              ? (strMode === "father" ? "每個位點都有一條帶和父親相同" : "每個位點的兩條帶都能在父母身上各找到來源")
              : `${excluded.length} 個位點無法解釋（` +
                excluded
                  .map((e) => `${e.locus} ${e.child.join(",")}` + (e.unexplained.length ? ` 找不到 ${e.unexplained.join("、")}` : `：${e.note}`))
                  .join("；") +
                "）"),
        );
        if (sol[b] === fam && excluded.length > 0) {
          err("STR_TRUE_FAMILY_EXCLUDED", `${b} 與正解家庭 ${fam} 有 ${excluded.length} 個位點不符`);
        }
        if (sol[b] !== fam && excluded.length < minEx) {
          err("STR_WEAK_EXCLUSION", `${b} 與 ${fam} 只有 ${excluded.length} 個位點不符，少於要求的 ${minEx} 個`);
        }
      }
      // 每個嬰兒要「各自」只吻合一家，不能靠「一家只分一個」的排除法才得到唯一解
      const matchFams = famNames.filter((fam) => strEx[b][fam].length === 0);
      if (matchFams.length !== 1) {
        err("STR_BABY_AMBIGUOUS", `${b} 單看 STR 吻合 ${matchFams.length} 個家庭（${matchFams.join("、") || "無"}），應該恰好 1 個`);
      }
      // 陷阱：只數相同條帶
      const shared = Object.values(families)
        .flatMap((f) => [f.father, f.mother])
        .filter((id) => profiles[id])
        .map((id) => `${id} ${strSharedBands(profiles[b], profiles[id])} 條`);
      s3.push(`  ${b} 與各家長共有的條帶數（陷阱用）：${shared.join("、")}`);
    }
    // 陷阱要有殺傷力：只數「和某位父親共有幾條帶」會指向錯的家
    for (const t of str.traps ?? []) {
      const lureN = strSharedBands(profiles[t.baby], profiles[t.lure]);
      const versusN = strSharedBands(profiles[t.baby], profiles[t.versus]);
      const lureFam = famNames.find((f) => families[f].father === t.lure || families[f].mother === t.lure);
      s3.push(`陷阱：${t.baby} 與 ${t.lure} 共有 ${lureN} 條、與 ${t.versus} 共有 ${versusN} 條`);
      if (lureFam === sol[t.baby]) {
        err("STR_TRAP_INEFFECTIVE", `陷阱的誘答對象 ${t.lure} 屬於正解家庭，指不到錯的家`);
      } else if (lureN <= versusN) {
        err("STR_TRAP_INEFFECTIVE", `只數條帶時 ${t.baby} 與 ${t.lure}（${lureN} 條）沒有比與 ${t.versus}（${versusN} 條）多，陷阱不會誤導`);
      }
    }
    if (strMode === "identity") {
      // 個體比對：查扣的檢體和屍體每個位點都要完全相同；對照的另一隻要有多個位點不同
      const same = (x, y, i) => [...profiles[x][i]].sort((a, b) => a - b).join() === [...profiles[y][i]].sort((a, b) => a - b).join();
      const diffLoci = (x, y) => loci.filter((_, i) => !same(x, y, i)).map((l) => l.name);
      let ok = true;
      for (const [item, owner] of Object.entries(str.items ?? {})) {
        const d = diffLoci(item, str.reference);
        s3.push(`${item}（${owner}）× ${str.reference}：${d.length ? `${d.length} 個位點不同（${d.join("、")}）` : "每個位點都完全相同"}`);
        if (d.length) { ok = false; err("STR_IDENTITY", `${item} 和 ${str.reference} 有位點不同，不是同一隻`); }
        if (owner !== culprit) err("STR_IDENTITY", `和屍體相同的 ${item} 屬於 ${owner}，不是正解 ${culprit}`);
      }
      for (const ctl of str.controls ?? []) {
        const d = diffLoci(ctl, str.reference);
        s3.push(`對照 ${ctl} × ${str.reference}：${d.length} 個位點不同`);
        if (d.length < minEx) err("STR_WEAK_EXCLUSION", `對照 ${ctl} 和 ${str.reference} 只有 ${d.length} 個位點不同，少於 ${minEx}`);
        if (d.length === loci.length) warn("STR_TRAP_INEFFECTIVE", `對照 ${ctl} 沒有任何位點和 ${str.reference} 相同，「一個位點相同就是同一隻」的陷阱沒有著力點`);
      }
      strResult = ok && Object.keys(str.items ?? {}).length ? "confirm" : "indistinguishable";
      s3.push(`結論：${strengthLabel(strResult)}`);
    }
    const strOk = (a) => babies.every((b) => strEx[b][a[b]].length === 0);
    const strPossible = assignments.filter(strOk);
    if (strPossible.length !== 1) {
      err("STR_NOT_UNIQUE", `STR 資料下有 ${strPossible.length} 種配對完全吻合，應該恰好 1 種`);
    } else if (!isSolution(strPossible[0])) {
      err("STR_WRONG_SOLUTION", "STR 唯一吻合的配對不是正解");
    }
    if (strMode !== "identity") {
      s3.push(`結論：完全吻合的配對 ${strPossible.length} 種 → ${strPossible.length === 1 ? "確認" : "無法確認"}`);
      strResult = strPossible.length === 1 && !errors.some((e) => e.code === "STR_BABY_AMBIGUOUS") ? "confirm" : "indistinguishable";
    }
  }

  // ---------- 3b. 粒線體 DNA（母系） ----------
  let mtResult = null;
  if (c.evidence?.mtdna) {
    const s3b = section("證據：粒線體 DNA（母系比對）");
    const mt = c.evidence.mtdna;
    const samples = mt.samples ?? {};
    const len = Object.values(samples)[0]?.length ?? 0;
    for (const [id, seq] of Object.entries(samples)) {
      if (!people[id]) err("MTDNA_STRUCT", `粒線體檢體 ${id} 不在 people 裡`);
      if (!/^[ACGT]+$/.test(seq)) err("MTDNA_STRUCT", `${id} 的序列只能有 A、C、G、T`);
      if (seq.length !== len) err("MTDNA_STRUCT", `${id} 的序列長度 ${seq.length} 和其他檢體（${len}）不同`);
    }
    const query = mt.query;
    if (!samples[query]) err("MTDNA_STRUCT", `要比對的檢體 ${query} 沒有序列`);
    const minDiff = mt.minDiffExclude ?? 2;
    const verdicts = {};
    for (const fam of famNames) {
      const lineage = mt.lineage?.[fam] ?? [];
      if (!lineage.length) err("MTDNA_STRUCT", `${fam} 沒有母系親屬的檢體（lineage）`);
      const diffs = lineage.filter((id) => samples[id]).map((id) => ({ id, n: seqDiff(samples[query] ?? "", samples[id]).length }));
      s3b.push(`${query} × ${fam} 母系（${diffs.map((d) => `${d.id} 差 ${d.n} 處`).join("、")}）`);
      if (diffs.length && diffs.every((d) => d.n === 0)) verdicts[fam] = "match";
      else if (diffs.length && diffs.every((d) => d.n >= minDiff)) verdicts[fam] = "exclude";
      else {
        verdicts[fam] = "unclear";
        err("MTDNA_AMBIGUOUS", `${fam} 的母系親屬和 ${query} 有的相同、有的只差一點（${diffs.map((d) => d.n).join("、")}），無法判斷`);
      }
      // 同一家的母系親屬彼此要相同
      const seqs = new Set(lineage.map((id) => samples[id]));
      if (seqs.size > 1) err("MTDNA_STRUCT", `${fam} 的母系親屬序列彼此不同：同一條母系的粒線體 DNA 應該一樣`);
    }
    const sb = babies.length ? sol[babies[0]] : null;
    if (sb && verdicts[sb] !== "match") err("MTDNA_WRONG", `${query} 的粒線體 DNA 和正解家庭 ${sb} 的母系不同`);
    for (const fam of famNames) if (fam !== sb && verdicts[fam] === "match") err("MTDNA_WRONG", `${query} 的粒線體 DNA 也和 ${fam} 的母系相同，無法排除`);
    // 不屬於任何母系的檢體（父親、表哥）要和孩子不同，陷阱才有意義
    for (const id of mt.distractors ?? []) {
      const n = seqDiff(samples[query] ?? "", samples[id] ?? "").length;
      s3b.push(`干擾檢體 ${id}：和 ${query} 差 ${n} 處`);
      if (n < minDiff) err("MTDNA_DISTRACTOR", `干擾檢體 ${id} 和 ${query} 只差 ${n} 處，陷阱沒有意義`);
    }
    const excludedOthers = famNames.filter((f) => f !== sb).every((f) => verdicts[f] === "exclude");
    mtResult = verdicts[sb] === "match" && excludedOthers ? "exclude" : "indistinguishable";
    s3b.push(`結論：${strengthLabel(mtResult)}（相同只能支持同一母系；不同才能排除）`);
    if (mt.expect && mt.expect !== mtResult) err("MTDNA_EXPECT_MISMATCH", `粒線體證據預期「${strengthLabel(mt.expect)}」，實際算出「${strengthLabel(mtResult)}」`);
    if (c.benches?.sequence) {
      const sq = c.benches.sequence;
      if (sq.query !== query) err("BENCH_SEQUENCE", `序列比對台的 query（${sq.query}）和 evidence.mtdna.query（${query}）不同`);
      for (const r of sq.references ?? []) if (!samples[r]) err("BENCH_SEQUENCE", `序列比對台的參考檢體 ${r} 沒有序列`);
    }
  }

  // ---------- 3c. 動物案件：蠅蛆與 DNA 條碼 ----------
  let larvaResult = null;
  let barcodeResult = null;
  if (c.evidence?.larva) {
    const sl = section("證據：蠅蛆與死亡時間（教學用簡化數據）");
    const L = c.evidence.larva;
    const A = larvaAnalysis(L);
    const days = L.days ?? [];
    const dayName = (i) => days[i]?.date ?? `第 ${i} 天`;
    if (!days.length || days.some((d) => typeof d.mean !== "number" || !d.date)) err("LARVA_STRUCT", "days 每一天都要有 date 與 mean");
    if ((L.specimens ?? []).filter((x) => x === A.oldest).length !== 1) err("LARVA_STRUCT", "最大的蛆要剛好一隻，學生才挑得出來");
    if (!A.stage) err("LARVA_STRUCT", `最大的蛆 ${A.oldest} mm 不在任何齡期的範圍內`);
    for (const x of L.specimens ?? []) if (!(L.stages ?? []).some((st) => x >= st.minLen && x <= st.maxLen)) err("LARVA_STRUCT", `標本 ${x} mm 不在任何齡期的範圍內`);
    if (A.lay == null) err("LARVA_STRUCT", "溫度紀錄的天數不夠，累積不到所需的度日");
    if (!(Number.isInteger(L.lastSeen) && L.lastSeen >= 0 && A.lay != null && L.lastSeen < A.lay)) err("LARVA_STRUCT", "最後目擊日（lastSeen）要早於最晚產卵日");
    sl.push(`最大的蛆 ${A.oldest} mm → ${A.stage?.name}（需 ${A.need} 度日）；最晚產卵日 ${dayName(A.lay)}；死亡範圍 ${A.window ? `${dayName(A.window[0])}～${dayName(A.window[1])}` : "無"}`);
    sl.push(`誘答：照課本天數 → ${dayName(A.naive)}；下限當 0 °C → ${dayName(A.base0)}`);
    if (A.naive === A.lay) err("LARVA_TRAP", "照課本天數推算和正確答案同一天，「忽略溫度」的陷阱沒有意義");
    if (A.base0 === A.lay) err("LARVA_TRAP", "發育下限當成 0 °C 也得到同一天，「下限溫度」的陷阱沒有意義");
    if (!days.slice(A.lay ?? 0).some((d) => d.mean < L.baseTemp)) warn("LARVA_TRAP", "推算期間沒有任何一天低於發育下限");
    const excluded = suspectNames.filter((sname) => alibiCovers(L.alibis?.[sname], A.window));
    for (const sname of suspectNames) {
      const al = L.alibis?.[sname];
      sl.push(`${sname}：${al ? `不在場 ${dayName(al.from)}～${dayName(al.to)}` : "沒有不在場證明"} → ${excluded.includes(sname) ? "可以排除" : "不能排除"}`);
    }
    if (excluded.includes(culprit)) err("LARVA_WRONG", `正解 ${culprit} 的不在場證明涵蓋整個死亡範圍`);
    larvaResult = excluded.length === suspectNames.length - 1 && !excluded.includes(culprit) ? "exclude" : excluded.length === 0 ? "indistinguishable" : null;
    if (!larvaResult) err("LARVA_WRONG", "蠅蛆證據排除的嫌疑人不合理");
    // 誘答「照課本天數」要指向錯的強度：排除型 → 那天被排除的人在場；無法區分型 → 那天另一人不在場
    const other = suspectNames.find((x) => x !== culprit);
    const naiveHasAlibi = alibiOn(L.alibis?.[other], A.naive);
    if (larvaResult === "exclude" && naiveHasAlibi) err("LARVA_TRAP", `照課本天數推到的 ${dayName(A.naive)}，${other} 仍有不在場證明，陷阱不會誤導`);
    if (larvaResult === "indistinguishable" && !naiveHasAlibi) err("LARVA_TRAP", `照課本天數推到的 ${dayName(A.naive)}，${other} 沒有不在場證明，陷阱不會誤導`);
    sl.push(`結論：${strengthLabel(larvaResult)}`);
    if (L.expect && L.expect !== larvaResult) err("LARVA_EXPECT_MISMATCH", `蠅蛆證據預期「${strengthLabel(L.expect)}」，實際算出「${strengthLabel(larvaResult)}」`);
  }
  if (c.evidence?.barcode) {
    const sb = section("證據：DNA 條碼（物種鑑定）");
    const B = c.evidence.barcode;
    const samples = B.samples ?? {};
    const q = samples[B.query];
    if (!q) err("BARCODE_STRUCT", `要鑑定的檢體 ${B.query} 沒有序列`);
    for (const [id, seq] of Object.entries(samples)) {
      if (!/^[ACGT]+$/.test(seq)) err("BARCODE_STRUCT", `${id} 的序列只能有 A、C、G、T`);
      if (q && seq.length !== q.length) err("BARCODE_STRUCT", `${id} 的序列長度和 ${B.query} 不同`);
    }
    const refs = Object.keys(B.references ?? {});
    const diffs = refs.filter((r) => samples[r]).map((r) => ({ r, n: seqDiff(q ?? "", samples[r]).length })).sort((a, b) => a.n - b.n);
    for (const d of diffs) sb.push(`${B.query} × ${d.r}（${B.references[d.r].species}${B.references[d.r].protected ? "，保育類" : ""}）：差 ${d.n} 處`);
    const best = diffs[0];
    const maxSame = B.sameSpeciesMax ?? 2;
    const gap = B.minSpeciesGap ?? 5;
    if (!best || best.n > maxSame) err("BARCODE_AMBIGUOUS", `最接近的參考序列也差 ${best?.n} 處，超過同種的上限 ${maxSame}`);
    if (best && best.n === 0) warn("BARCODE_TRAP", "查扣檢體和參考序列完全相同，「差一個就是不同種」的陷阱沒有著力點");
    if (diffs.slice(1).some((d) => d.n < gap)) err("BARCODE_AMBIGUOUS", `其他物種的參考序列差異要至少 ${gap} 處`);
    const sp = best && B.references[best.r];
    if (!sp?.protected) err("BARCODE_WRONG", "查扣檢體最接近的物種不是保育類，案件不成立");
    if (B.claim && sp && B.claim === sp.species) err("BARCODE_WRONG", "嫌疑人宣稱的物種和鑑定結果相同，沒有矛盾");
    if (B.owner !== culprit) err("BARCODE_WRONG", `查扣檢體屬於 ${B.owner}，不是正解 ${culprit}`);
    // 物種相同只能支持，不能確認是同一隻
    barcodeResult = sp?.protected && B.owner === culprit ? "support" : "indistinguishable";
    sb.push(`結論：最接近 ${sp?.species ?? "無"} → ${strengthLabel(barcodeResult)}（物種相同不等於同一隻）`);
    if (B.expect && B.expect !== barcodeResult) err("BARCODE_EXPECT_MISMATCH", `DNA 條碼預期「${strengthLabel(B.expect)}」，實際算出「${strengthLabel(barcodeResult)}」`);
    const sq = c.benches?.sequence;
    if (sq?.source === "barcode") {
      if (sq.query !== B.query) err("BENCH_SEQUENCE", `序列比對台的 query（${sq.query}）和 evidence.barcode.query（${B.query}）不同`);
      for (const r of sq.references ?? []) if (!samples[r]) err("BENCH_SEQUENCE", `序列比對台的參考檢體 ${r} 沒有序列`);
    }
  }
  if (animal) {
    const results = { 蠅蛆: larvaResult, 條碼: barcodeResult, 個體STR: strResult };
    section("整體").push(`三項證據：${Object.entries(results).map(([k, v]) => `${k} ${strengthLabel(v)}`).join("、")}`);
    if (strResult !== "confirm") err("NOT_UNIQUE", "動物案件需要個體比對能確認");
  }

  // ---------- 4. 整體唯一解 ----------
  const s4 = fsec("整體");
  if (profilesOk) {
    const allOk = assignments.filter((a) => bloodOk(a) && babies.every((b) => strEx[b][a[b]].length === 0));
    s4.push(`三項證據合起來可能的配對：${allOk.length} 種`);
    if (allOk.length !== 1 || !isSolution(allOk[0])) err("NOT_UNIQUE", "三項證據合起來沒有得到唯一且正確的答案");
  }

  // ---------- 5. 訪談紀錄 ↔ 系譜 ----------
  const s5 = fsec("訪談紀錄與系譜");
  const ROLES = new Set(["clue", "uncertainty", "trap", "distractor"]);
  const stated = new Map(); // person -> Set(status)
  for (const [i, iv] of (c.interviews ?? []).entries()) {
    const tag = `訪談第 ${i + 1} 句（${iv.speaker}）`;
    if (!ROLES.has(iv.role)) err("INTERVIEW_ROLE", `${tag} 的 role「${iv.role}」不合法`);
    if (iv.role === "clue" && !(iv.facts ?? []).length) err("INTERVIEW_ROLE", `${tag} 標為線索卻沒有任何 facts`);
    for (const f of iv.facts ?? []) {
      const p = people[f.person];
      if (!p) {
        err("INTERVIEW_UNKNOWN_PERSON", `${tag} 提到不存在的人物 ${f.person}`);
        continue;
      }
      if (f.mention && !iv.text.includes(f.mention)) {
        err("INTERVIEW_MENTION", `${tag} 的文字裡找不到「${f.mention}」（${f.person}）`);
      }
      if (f.trait && f.trait !== p.trait) {
        err("INTERVIEW_CONTRADICTS", `${tag} 說 ${f.person} 是「${f.trait}」，系譜資料是「${p.trait}」`);
      }
      if (!stated.has(f.person)) stated.set(f.person, new Set());
      stated.get(f.person).add(f.trait);
    }
  }
  const pedigreeMembers = Object.entries(people).filter(([id, p]) => p.trait && !babies.includes(id));
  for (const [id, p] of pedigreeMembers) {
    if (p.traitSource === "screening") continue;
    if (!stated.has(id)) err("PEDIGREE_FACT_MISSING", `${id} 的${c.traitInfo?.short ?? "性狀"}狀態沒有出現在任何訪談句子裡，學生畫不出來`);
  }
  for (const id of stated.keys()) {
    if (babies.includes(id)) warn("INTERVIEW_BABY", `訪談直接提到待鑑定的 ${id}`);
  }
  s5.push(`訪談 ${(c.interviews ?? []).length} 句；系譜成員 ${pedigreeMembers.length} 位，訪談涵蓋 ${[...stated.keys()].length} 位`);
  for (const fam of famNames) {
    const n = (c.interviews ?? []).filter((iv) => iv.family === fam).length;
    if ((c.interviews ?? []).length && (n < 3 || n > 4)) warn("INTERVIEW_LENGTH", `${fam} 的訪談有 ${n} 句（規格書建議 3–4 句）`);
  }

  // ---------- 6. 文件同步 ----------
  const s6 = section("與規格書、劇本的同步");
  if (!opts.docs) {
    s6.push("（未提供文件內容，略過）");
  } else {
    for (const rule of c.docSync ?? []) {
      const text = opts.docs[rule.file];
      const where = `${rule.file}〔${rule.from}〕`;
      if (text == null) {
        err("DOC_MISSING", `找不到文件 ${rule.file}`);
        continue;
      }
      const part = sliceSection(text, rule.from, rule.to);
      if (part == null) {
        err("DOC_SECTION_MISSING", `${where} 找不到這一節`);
        continue;
      }
      let checked = 0;
      if (rule.table) {
        for (const row of parseTables(part)) {
          const name = cleanCell(row[rule.nameCol] ?? "").replace(/（.*$/, "").trim();
          const ids = resolvePeople(name, people);
          if (!ids.length) {
            warn("DOC_UNKNOWN_ROW", `${where} 表格有對不上的人物「${name}」`);
            continue;
          }
          for (const id of ids) {
            if (rule.table === "str") {
              const want = profiles[id];
              if (!want) continue;
              lociNames.forEach((ln, i) => {
                const got = (row[rule.nameCol + 1 + i] ?? "").match(/\d+/g)?.map(Number) ?? [];
                checked++;
                if (got.join(",") !== want[i].join(",")) {
                  err("DOC_STR_DRIFT", `${where} ${id} ${ln} 寫「${got.join(", ")}」，設定檔是「${want[i].join(", ")}」`);
                }
              });
            } else {
              for (const [field, col] of Object.entries(rule.columns ?? {})) {
                const cell = cleanCell(row[col] ?? "");
                const got = parseField(field, cell);
                if (got === undefined) continue; // 例如「由學生驗」「待驗」
                checked++;
                const want = field === "obligate" ? obligate.includes(id) : people[id][field];
                if (got !== want) {
                  err("DOC_PEOPLE_DRIFT", `${where} ${id} 的 ${field} 寫「${cell}」，設定檔是「${want}」`);
                }
              }
            }
          }
        }
      }
      if (rule.inline === "babyAbo") {
        for (const m of part.matchAll(/(嬰兒[甲乙丙丁])\s*\*\*(AB|A|B|O)\s*型\*\*/g)) {
          checked++;
          if (people[m[1]]?.abo !== m[2]) {
            err("DOC_PEOPLE_DRIFT", `${where} 寫 ${m[1]} 是 ${m[2]} 型，設定檔是 ${people[m[1]]?.abo} 型`);
          }
        }
      }
      if (rule.interviewsVerbatim) {
        for (const iv of c.interviews ?? []) {
          checked++;
          if (!part.includes(`「${iv.text}」`)) {
            err("DOC_INTERVIEW_DRIFT", `${where} 找不到這句訪談原文：「${iv.text}」`);
          }
        }
      }
      if (rule.storyVerbatim) {
        const plain = (s) => s.replace(/\*\*/g, "");
        const doc = plain(part);
        for (const { path, text: s } of storyStrings(c.story)) {
          checked++;
          if (!doc.includes(plain(s))) err("DOC_STORY_DRIFT", `${where} 找不到 story.${path} 的文字：「${s.slice(0, 40)}${s.length > 40 ? "…" : ""}」`);
        }
      }
      if (checked === 0) warn("DOC_NOTHING_CHECKED", `${where} 沒有比對到任何資料，規則可能失效`);
      s6.push(`${where}：比對 ${checked} 項`);
    }
  }

  // ---------- 6b. 劇情文字 ----------
  if (c.story) {
    const nBag = checkStory(c, err);
    section("劇情文字").push(
      `開場 ${c.story.opening?.length ?? 0} 段、證物袋 ${nBag} 件、結案 ${c.story.closing?.length ?? 0} 段；文字共 ${storyStrings(c.story).length} 段`,
    );
  }

  // ---------- 6c. 實驗台設定 ----------
  if (c.benches) {
    const s6c = section("實驗台設定");
    const ped = c.benches.pedigree;
    const seenNodes = new Map();
    for (const ch of ped?.charts ?? []) {
      const where = `系譜骨架「${ch.title}」`;
      const fam = families[ch.family];
      if (!fam) err("BENCH_PEDIGREE", `${where} 的家庭 ${ch.family} 不存在`);
      const pos = new Map();
      for (const n of ch.nodes ?? []) {
        if (!people[n.person]) {
          err("BENCH_PEDIGREE", `${where} 有不存在的人物 ${n.person}`);
          continue;
        }
        if (seenNodes.has(n.person)) err("BENCH_PEDIGREE", `${n.person} 在系譜骨架裡出現兩次`);
        seenNodes.set(n.person, ch.title);
        pos.set(n.person, n);
        if (!(n.x >= 15 && n.x <= ch.width - 15 && n.y >= 15 && n.y <= ch.height - 40)) {
          err("BENCH_PEDIGREE", `${where} 的 ${n.person} 座標 (${n.x}, ${n.y}) 超出畫布或太靠邊`);
        }
        if (!n.label?.length) err("BENCH_PEDIGREE", `${where} 的 ${n.person} 沒有標籤`);
      }
      const isCouple = (a, b) => (ch.couples ?? []).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
      for (const [a, b] of ch.couples ?? []) {
        if (!pos.has(a) || !pos.has(b)) err("BENCH_PEDIGREE", `${where} 的配偶線 ${a}–${b} 有人不在骨架上`);
        else if (pos.get(a).y !== pos.get(b).y) err("BENCH_PEDIGREE", `${where} 的配偶 ${a}、${b} 不在同一列`);
      }
      for (const [id, n] of pos) {
        const p = people[id];
        if (p.father && p.mother && pos.has(p.father) && pos.has(p.mother)) {
          if (!isCouple(p.father, p.mother)) err("BENCH_PEDIGREE", `${where} 的 ${id} 父母 ${p.father}、${p.mother} 沒有配偶線`);
          if (!(n.y > pos.get(p.father).y)) err("BENCH_PEDIGREE", `${where} 的 ${id} 沒有畫在父母的下一列`);
        } else if ((p.father && pos.has(p.father)) !== (p.mother && pos.has(p.mother))) {
          err("BENCH_PEDIGREE", `${where} 的 ${id} 只畫了父母其中一人`);
        }
      }
      if (fam) {
        if (!isCouple(fam.father, fam.mother)) err("BENCH_PEDIGREE", `${where} 沒有 ${fam.father}–${fam.mother} 的配偶線（待鑑定的寶寶要接在這裡）`);
        const uc = ch.unknownChild;
        if (!uc) err("BENCH_PEDIGREE", `${where} 沒有畫待鑑定寶寶的位置（unknownChild）`);
        else if (pos.has(fam.father) && !(uc.y > pos.get(fam.father).y)) err("BENCH_PEDIGREE", `${where} 的待鑑定寶寶沒有畫在父母下一列`);
      }
    }
    const members = Object.entries(people).filter(([id, p]) => p.trait && !babies.includes(id)).map(([id]) => id);
    for (const id of members) if (!seenNodes.has(id)) err("BENCH_PEDIGREE", `系譜成員 ${id} 沒有出現在任何系譜骨架上`);
    const gel = c.benches.gel;
    if (gel && !gel.timeOptions?.includes(gel.goodTime)) err("BENCH_GEL", `電泳台的正確通電時間 ${gel.goodTime} 不在選項 ${gel.timeOptions} 裡`);
    for (const id of gel?.studentReads ?? []) if (!profiles[id]) err("BENCH_GEL", `電泳台要學生判讀的 ${id} 沒有 STR 資料`);
    for (const id of gel?.technicianReads ?? []) {
      if (!profiles[id]) err("BENCH_GEL", `電泳台「技術員已判讀」的 ${id} 沒有 STR 資料`);
      if (babies.includes(id)) err("BENCH_GEL", `電泳台不能替待鑑定的 ${id} 代為判讀`);
    }
    s6c.push(`系譜骨架 ${ped?.charts?.length ?? 0} 張、成員 ${seenNodes.size}／${members.length} 位；電泳通電時間選項 ${gel?.timeOptions?.join("、")} 分鐘（正確 ${gel?.goodTime}）`);
  }

  // ---------- 7. 迷思概念手冊 ----------
  const s7 = section("迷思概念手冊");
  const refs = collectMisconceptionRefs(c);
  if (!c.misconceptionHandbook) {
    if (refs.length) err("HANDBOOK_NOT_SET", "設定檔引用了迷思編號，卻沒有設定 misconceptionHandbook");
    s7.push("（未設定）");
  } else if (!opts.docs) {
    s7.push("（未提供文件內容，略過）");
  } else {
    const text = opts.docs[c.misconceptionHandbook];
    if (text == null) err("DOC_MISSING", `找不到迷思概念手冊 ${c.misconceptionHandbook}`);
    else {
      const { entries, problems } = parseHandbook(text);
      for (const p of problems) err("HANDBOOK_FORMAT", p);
      for (const r of refs) {
        if (!entries.has(r.id)) err("MISCONCEPTION_UNKNOWN", `${r.path} 引用的 ${r.id} 不在手冊裡`);
      }
      const codes = {};
      for (const e of entries.values()) codes[e.code] = (codes[e.code] ?? 0) + 1;
      s7.push(`手冊條目 ${entries.size} 條（${Object.entries(codes).sort().map(([k, v]) => `${k}${v}`).join("、")}）`);
      s7.push(`設定檔引用 ${refs.length} 次：${[...new Set(refs.map((r) => r.id))].join("、") || "無"}`);
    }
  }

  // ---------- 8. 推論卡庫與法官語句 ----------
  const s8 = section("推論卡庫與法官語句");
  const rs = c.reasoning;
  if (!rs) {
    s8.push("（尚未建立）");
  } else {
    const STRENGTHS = Object.keys(rs.strengths ?? {});
    const STRENGTH_ORDER = ["none", "indistinguishable", "support", "exclude", "confirm"];
    const strongest = (arr) => arr.reduce((a, b) => (STRENGTH_ORDER.indexOf(b) > STRENGTH_ORDER.indexOf(a) ? b : a), "none");
    const computed = {
      blood: bloodResult,
      xlinked: (() => {
        const s = strongest(xStrengths);
        return s === "none" ? "indistinguishable" : s;
      })(),
      str: strResult,
      mtdna: mtResult,
      larva: larvaResult,
      barcode: barcodeResult,
    };
    for (const k of ["indistinguishable", "exclude", "support", "confirm"]) {
      if (!STRENGTHS.includes(k)) err("CARDS_STRENGTH", `strengths 缺少「${k}」`);
    }

    const allIds = new Set();
    const judgeLines = []; // { where, level, text }
    const addJudge = (where, lines) => {
      if (!Array.isArray(lines) || lines.length !== 3) {
        err("JUDGE_LEVELS", `${where} 的法官語句要剛好三段（反問 → 指出證物 → 正確概念）`);
        return;
      }
      lines.forEach((text, i) => judgeLines.push({ where, level: i + 1, text }));
    };

    for (const ev of rs.evidence ?? []) {
      const where = `${ev.id}（${ev.name}）`;
      if (!["blood", "xlinked", "str", "mtdna", "larva", "barcode"].includes(ev.source)) err("CARDS_SOURCE", `${where} 的 source「${ev.source}」不合法`);
      if (!STRENGTHS.includes(ev.expectStrength)) err("CARDS_STRENGTH", `${where} 的 expectStrength「${ev.expectStrength}」不合法`);
      else if (computed[ev.source] && computed[ev.source] !== ev.expectStrength) {
        err(
          "CARDS_STRENGTH_MISMATCH",
          `${where} 預期強度「${rs.strengths[ev.expectStrength]}」，但證據資料算出來是「${rs.strengths[computed[ev.source]] ?? computed[ev.source]}」`,
        );
      }

      const principles = ev.principles ?? [];
      const inferences = ev.inferences ?? [];
      const okP = new Set(principles.filter((p) => p.kind === "ok").map((p) => p.id));
      for (const item of [...principles, ...inferences]) {
        if (allIds.has(item.id)) err("CARDS_DUP_ID", `卡片編號重複：${item.id}`);
        allIds.add(item.id);
        if (!item.text?.trim()) err("CARDS_TEXT", `${item.id} 沒有文字`);
      }
      for (const p of principles) {
        if (!["ok", "trap", "flaw"].includes(p.kind)) err("CARDS_KIND", `${p.id} 的 kind「${p.kind}」不合法（原理只能是 ok／trap／flaw）`);
      }
      for (const inf of inferences) {
        if (!["key", "support", "trap", "flaw"].includes(inf.kind)) err("CARDS_KIND", `${inf.id} 的 kind「${inf.kind}」不合法（推論只能是 key／support／trap／flaw）`);
        if (["key", "support", "flaw"].includes(inf.kind)) {
          const needs = inf.needsAnyOf ?? [];
          if (!needs.length) err("CARDS_NEEDS", `${inf.id} 沒有指定能支撐它的原理（needsAnyOf）`);
          for (const n of needs) {
            if (!okP.has(n)) err("CARDS_NEEDS", `${inf.id} 的 needsAnyOf 指到 ${n}，但它不是同一項證物裡的 ok 原理`);
          }
        }
      }
      for (const item of [...principles, ...inferences]) {
        if (item.kind === "trap" || item.kind === "flaw") {
          if (!item.misconception) err("CARDS_MISCONCEPTION", `${item.id} 是 ${item.kind}，卻沒有對應的迷思編號`);
        }
        if (item.kind === "trap") addJudge(item.id, item.judge);
        if (item.kind === "flaw" && !item.note?.startsWith("本庭附註")) {
          err("CARDS_FLAW_NOTE", `${item.id} 是瑕疵卡，要有以「本庭附註」開頭的 note`);
        }
      }
      const nCorrect = inferences.filter((x) => x.kind === "key" || x.kind === "support").length;
      const nKey = inferences.filter((x) => x.kind === "key").length;
      const nTrap = [...principles, ...inferences].filter((x) => x.kind === "trap").length;
      if (nKey < 1) err("CARDS_COUNT", `${where} 沒有主卡（key）`);
      if (nCorrect < 2) err("CARDS_COUNT", `${where} 正解卡只有 ${nCorrect} 張，至少要 2 張`);
      if (nTrap < 3) err("CARDS_COUNT", `${where} 誘答卡只有 ${nTrap} 張，至少要 3 張`);

      addJudge(`${ev.id} 未表態`, ev.judge?.missing);
      const sw = ev.judge?.strengthWrong ?? {};
      const wrongStrengths = STRENGTHS.filter((s) => s !== ev.expectStrength);
      for (const s of wrongStrengths) {
        if (!sw[s] && !sw.default) err("JUDGE_MISSING", `${where} 選了「${rs.strengths[s]}」時沒有對應的法官語句（也沒有 default）`);
      }
      for (const [k, lines] of Object.entries(sw)) {
        if (k !== "default" && !wrongStrengths.includes(k)) err("JUDGE_MISSING", `${where} 的 strengthWrong 有多餘的鍵「${k}」`);
        addJudge(`${ev.id} 強度錯（${k}）`, lines);
      }
      s8.push(
        `${where}：原理 ${principles.length}（ok ${okP.size}）、推論 ${inferences.length}（主卡 ${nKey}、正解 ${nCorrect}）、誘答 ${nTrap}、瑕疵 ${[...principles, ...inferences].filter((x) => x.kind === "flaw").length}；強度「${rs.strengths[ev.expectStrength] ?? ev.expectStrength}」`,
      );
    }
    const confirmable = (rs.evidence ?? []).filter((ev) => ev.expectStrength === "confirm");
    if (!confirmable.length) err("CARDS_NO_CONFIRM", "沒有任何一項證物能「確認」，學生不可能結案");

    const jg = c.judge ?? {};
    for (const k of ["noConfirm", "wrongConclusion", "principleMismatch"]) addJudge(k, jg[k]);
    if (!jg.closing?.startsWith("本庭")) err("JUDGE_VOICE", "結案語（judge.closing）要以「本庭」開頭");

    // 每句法官語句的格式
    const sentences = (t) => t.split(/[。？！?!]/).filter((x) => x.trim()).length;
    const reveal = [];
    for (const b of babies) {
      for (const fam of famNames) {
        const short = b.slice(-1);
        reveal.push(new RegExp(`(${b}|${short})(就|應該|一定)?(是|屬於)${fam}`));
      }
    }
    if (animal) {
      for (const k of solKeys) {
        for (const o of c.conclusionOptions?.[k] ?? []) reveal.push(new RegExp(`(${k}|兇手|盜獵的人)(就|應該|一定)?是${o}`));
      }
    }
    for (const { where, level, text } of judgeLines) {
      const tag = `${where} 第 ${level} 段`;
      if (sentences(text) > 3) err("JUDGE_TOO_LONG", `${tag} 超過三句：${text}`);
      const chars = [...text].length;
      if (chars > 70) warn("JUDGE_LONG_LINE", `${tag} 有 ${chars} 字，手機上可能太長`);
      if (level === 1 && !/^本庭/.test(text)) err("JUDGE_VOICE", `${tag}（反問）要以「本庭」開頭：${text}`);
      if (level === 1 && !/[？?]/.test(text)) err("JUDGE_NOT_QUESTION", `${tag} 應該是反問句：${text}`);
      if (level === 2 && !/證物|推論卡|位點/.test(text)) err("JUDGE_NO_POINTER", `${tag} 要指出該重看哪一項證物：${text}`);
      if (level === 3 && !/^本庭提醒/.test(text)) err("JUDGE_VOICE", `${tag}（正確概念）要以「本庭提醒」開頭：${text}`);
      if (reveal.some((re) => re.test(text))) err("JUDGE_REVEALS_ANSWER", `${tag} 直接說出了嬰兒屬於哪一家：${text}`);
    }
    s8.push(`法官語句 ${judgeLines.length} 句，全部檢查格式、長度與是否洩漏答案`);

    // 審閱稿是否最新
    if (c.cardsDoc && opts.docs) {
      const doc = opts.docs[c.cardsDoc];
      const fresh = renderCards(c);
      if (doc == null) err("CARDS_DOC_STALE", `找不到 ${c.cardsDoc}，請執行 npm run cards 產生`);
      else if (doc.replace(/\r\n/g, "\n") !== fresh) err("CARDS_DOC_STALE", `${c.cardsDoc} 不是最新版，請執行 npm run cards 重新產生`);
      else s8.push(`${c.cardsDoc} 與設定檔同步`);
    }
  }

  return { ok: errors.length === 0, errors, warnings, report };
}

// ---------- 小工具 ----------

/** story 裡學生看得到的文字（略過編號、圖示、型別等欄位）。 */
const STORY_SKIP = new Set(["note", "id", "icon", "type", "person", "flag", "family", "avatar", "subtitle"]);
function storyStrings(obj, path = "") {
  const out = [];
  if (typeof obj === "string") out.push({ path, text: obj });
  else if (Array.isArray(obj)) obj.forEach((v, i) => out.push(...storyStrings(v, `${path}[${i}]`)));
  else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (STORY_SKIP.has(k)) continue;
      out.push(...storyStrings(v, path ? `${path}.${k}` : k));
    }
  }
  return out;
}

/** story 的結構：人物、家庭要存在；證物編號不重複。 */
function checkStory(c, err) {
  const st = c.story;
  if (!st) return 0;
  const ids = new Set();
  for (const x of st.evidenceBag ?? []) {
    if (ids.has(x.id)) err("STORY_STRUCT", `證物袋編號重複：${x.id}`);
    ids.add(x.id);
    for (const r of x.records ?? []) {
      if (!c.people?.[r.person]) err("STORY_STRUCT", `${x.id} 的紀錄提到不存在的人物 ${r.person}`);
      else if (!r.pending && !c.people[r.person].abo) err("STORY_STRUCT", `${x.id} 的 ${r.person} 沒有血型資料`);
    }
    for (const gp of x.interviewGroups ?? []) {
      if (!c.families?.[gp.family]) err("STORY_STRUCT", `${x.id} 的訪談分組提到不存在的家庭 ${gp.family}`);
      if (!(c.interviews ?? []).some((iv) => iv.family === gp.family)) err("STORY_STRUCT", `${gp.family} 沒有任何訪談句子`);
    }
  }
  for (const k of [...(c.benchOrder ?? ["blood", "pedigree", "gel"]), "court"]) {
    if (!st.benchIntro?.[k]) err("STORY_STRUCT", `story.benchIntro 缺少 ${k}`);
  }
  if (st.subtitle && !st.subtitle.includes(c.title)) err("STORY_STRUCT", `story.subtitle「${st.subtitle}」沒有包含案件名稱「${c.title}」`);
  if (!st.opening?.length) err("STORY_STRUCT", "story.opening 沒有內容");
  if (!st.closing?.length) err("STORY_STRUCT", "story.closing 沒有內容");
  return ids.size;
}

function permutations(items, k) {
  if (k === 0) return [[]];
  const out = [];
  items.forEach((x, i) => {
    const rest = items.filter((_, j) => j !== i);
    for (const p of permutations(rest, k - 1)) out.push([x, ...p]);
  });
  return out;
}

function strengthLabel(s) {
  return (
    { indistinguishable: "無法區分", none: "無法區分", exclude: "只能排除", support: "支持", confirm: "確認" }[s] ?? s
  );
}

function probLabel(p) {
  if (p === null) return "不明（族群頻率，低但不是零）";
  if (p === 1) return "1（必為帶因者）";
  if (p === 0) return "0";
  return `${Math.round(p * 1000) / 1000}`;
}

function sliceSection(text, from, to) {
  const s = text.indexOf(from);
  if (s < 0) return null;
  const e = to ? text.indexOf(to, s + from.length) : -1;
  return e < 0 ? text.slice(s) : text.slice(s, e);
}

/** 解析 Markdown 表格，回傳資料列（不含表頭與分隔線）。 */
function parseTables(text) {
  const rows = [];
  let block = [];
  const flush = () => {
    if (block.length >= 3 && /^\|\s*:?-{2,}/.test(block[1])) {
      for (const line of block.slice(2)) rows.push(splitRow(line));
    }
    block = [];
  };
  for (const line of text.split(/\r?\n/)) {
    if (line.trim().startsWith("|")) block.push(line.trim());
    else flush();
  }
  flush();
  return rows;
}

function splitRow(line) {
  return line.replace(/^\|/, "").replace(/\|$/, "").split("|").map((s) => s.trim());
}

function cleanCell(s) {
  return s.replace(/\*\*/g, "").trim();
}

function resolvePeople(name, people) {
  if (people[name]) return [name];
  return Object.entries(people)
    .filter(([, p]) => (p.aliases ?? []).includes(name))
    .map(([id]) => id);
}

function parseField(field, cell) {
  switch (field) {
    case "abo": {
      const m = cell.match(/^(AB|A|B|O)\s*型?(?![A-Za-z])/);
      return m ? m[1] : undefined;
    }
    case "trait":
      if (cell.includes("缺乏")) return "affected";
      if (cell.includes("正常")) return "normal";
      return undefined;
    case "sex":
      if (cell.startsWith("男")) return "M";
      if (cell.startsWith("女")) return "F";
      return undefined;
    case "obligate":
      return cell.includes("必為帶因者");
    default:
      return undefined;
  }
}

/** 讀入案件檔與 docSync 需要的文件。 */
export function loadCase(casePath) {
  const abs = resolve(casePath);
  const c = JSON.parse(readFileSync(abs, "utf8"));
  const docs = {};
  const files = [...(c.docSync ?? []).map((r) => r.file), c.misconceptionHandbook, c.cardsDoc].filter(Boolean);
  for (const file of files) {
    if (file in docs) continue;
    try {
      docs[file] = readFileSync(resolve(dirname(abs), file), "utf8");
    } catch {
      docs[file] = null;
    }
  }
  return { c, docs };
}

export function formatReport(result, title) {
  const out = [];
  out.push(`=== 案件一致性檢查：${title} ===`, "");
  for (const s of result.report) {
    out.push(`【${s.title}】`);
    for (const l of s.lines) out.push(`  ${l}`);
    out.push("");
  }
  if (result.warnings.length) {
    out.push("⚠ 警告：");
    for (const w of result.warnings) out.push(`  [${w.code}] ${w.msg}`);
    out.push("");
  }
  if (result.errors.length) {
    out.push(`✘ 錯誤 ${result.errors.length} 項：`);
    for (const e of result.errors) out.push(`  [${e.code}] ${e.msg}`);
  } else {
    out.push("✔ 全部通過：資料一致，且只有一個正解。");
  }
  return out.join("\n");
}

// ---------- 命令列 ----------

/** 案件清單（cases/index.json）的檢查：編號、案號不重複，資料夾與 id 對得上。 */
export function checkIndex(index, readCaseId) {
  const errors = [];
  const ids = new Set();
  const nos = new Set();
  for (const m of index.cases ?? []) {
    if (ids.has(m.id)) errors.push(`案件編號重複：${m.id}`);
    if (nos.has(m.no)) errors.push(`案號重複：${m.no}`);
    ids.add(m.id);
    nos.add(m.no);
    if (!index.types?.[m.type]) errors.push(`${m.id} 的類型 ${m.type} 不在 types 裡`);
    const actual = readCaseId(m);
    if (actual !== m.id) errors.push(`${m.id} 的資料夾 cases/${m.dir} 裡，case.json 的 id 是 ${actual ?? "（讀不到）"}`);
  }
  if (!(index.cases ?? []).some((m) => m.enabled !== false)) errors.push("沒有任何啟用中的案件");
  return errors;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const args = process.argv.slice(2);
  const asJson = args.includes("--json");
  const verbose = args.includes("--verbose");
  const here = dirname(fileURLToPath(import.meta.url));
  const given = args.find((a) => !a.startsWith("--"));
  if (given) {
    // 只檢查一案：印出完整報告
    const { c, docs } = loadCase(given);
    const result = checkCase(c, { docs });
    if (asJson) console.log(JSON.stringify(result, null, 2));
    else console.log(formatReport(result, `${c.id}「${c.title}」`));
    process.exit(result.ok ? 0 : 1);
  }
  // 不給路徑：檢查案件清單與清單裡的每一案；只有出錯的案件印完整報告（--verbose 全部印）
  const casesDir = resolve(here, "../cases");
  const index = JSON.parse(readFileSync(resolve(casesDir, "index.json"), "utf8"));
  const indexErrors = checkIndex(index, (m) => {
    try {
      return JSON.parse(readFileSync(resolve(casesDir, m.dir, "case.json"), "utf8")).id;
    } catch {
      return null;
    }
  });
  let bad = indexErrors.length;
  for (const e of indexErrors) console.log(`✘ [INDEX] ${e}`);
  const all = [];
  for (const m of index.cases) {
    const { c, docs } = loadCase(resolve(casesDir, m.dir, "case.json"));
    const result = checkCase(c, { docs });
    all.push({ id: c.id, result });
    if (!result.ok) bad++;
    if (asJson) continue;
    if (!result.ok || verbose) console.log(formatReport(result, `${c.id}「${c.title}」`) + "\n");
    else console.log(`✔ ${String(m.no).padStart(2, "0")} ${c.id}「${c.title}」${result.warnings.length ? `（警告 ${result.warnings.length}）` : ""}`);
  }
  if (asJson) console.log(JSON.stringify({ indexErrors, cases: all }, null, 2));
  else console.log(bad ? `\n✘ 有 ${bad} 處錯誤（共 ${index.cases.length} 案）` : `\n✔ 全部通過：${index.cases.length} 案的資料都一致，且各只有一個正解。`);
  process.exit(bad ? 1 : 0);
}
