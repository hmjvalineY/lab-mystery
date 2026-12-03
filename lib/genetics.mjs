// 遺傳計算函式庫：ABO 血型、STR 親子比對、X 性聯隱性帶因推算。
// 純函式、無相依套件，Node 與瀏覽器都能直接 import（之後的規則引擎與實驗台共用）。

// ---------- ABO ----------

const ABO_GENOTYPES = {
  A: ["AA", "AO"],
  B: ["BB", "BO"],
  AB: ["AB"],
  O: ["OO"],
};

export function aboGenotypes(phenotype) {
  const g = ABO_GENOTYPES[phenotype];
  if (!g) throw new Error(`未知的 ABO 血型：${phenotype}`);
  return g;
}

export function aboPhenotypeOf(genotype) {
  const s = new Set(genotype.split(""));
  if (s.has("A") && s.has("B")) return "AB";
  if (s.has("A")) return "A";
  if (s.has("B")) return "B";
  return "O";
}

/** 兩個基因型的親代可能生出的子代表現型集合。 */
export function aboChildPhenotypes(g1, g2) {
  const out = new Set();
  for (const a of g1) for (const b of g2) out.add(aboPhenotypeOf(a + b));
  return out;
}

/**
 * 子代表現型與一對親代表現型是否相容。
 * requirements：為了相容，某位親代「必須」是哪幾種基因型（比表現型本身更窄時才列出）。
 */
export function aboCompatibility(child, mother, father) {
  const okMother = new Set();
  const okFather = new Set();
  for (const gm of aboGenotypes(mother)) {
    for (const gf of aboGenotypes(father)) {
      if (aboChildPhenotypes(gm, gf).has(child)) {
        okMother.add(gm);
        okFather.add(gf);
      }
    }
  }
  const compatible = okMother.size > 0;
  const requirements = {};
  if (compatible) {
    if (okMother.size < aboGenotypes(mother).length) requirements.mother = [...okMother];
    if (okFather.size < aboGenotypes(father).length) requirements.father = [...okFather];
  }
  return { compatible, requirements };
}

// ---------- STR ----------

/** 子代在單一位點的兩條帶，能否拆成「一條來自母親、一條來自父親」。 */
export function strLocusConsistent(child, mother, father) {
  const [a, b] = child;
  return (mother.includes(a) && father.includes(b)) || (mother.includes(b) && father.includes(a));
}

/** 逐位點比對子代與一對親代，回傳無法解釋的位點。 */
export function strCompare(childProfile, motherProfile, fatherProfile, lociNames) {
  const excluded = [];
  childProfile.forEach((child, i) => {
    const m = motherProfile[i];
    const f = fatherProfile[i];
    if (strLocusConsistent(child, m, f)) return;
    const unexplained = [...new Set(child)].filter((x) => !m.includes(x) && !f.includes(x));
    excluded.push({
      locus: lociNames[i],
      child,
      unexplained,
      // 每條帶都找得到，但湊不成「母一條、父一條」（例如兩條都只可能來自父親）
      note: unexplained.length === 0 ? "條帶都找得到，但無法湊成母親一條、父親一條" : null,
    });
  });
  return { excluded };
}

/**
 * 只有父親可以比對時：每個位點，孩子至少要有一條帶和父親相同。
 * 回傳完全沒有相同條帶的位點。
 */
export function strCompareFather(childProfile, fatherProfile, lociNames) {
  const excluded = [];
  childProfile.forEach((child, i) => {
    const f = fatherProfile[i];
    if (child.some((x) => f.includes(x))) return;
    excluded.push({ locus: lociNames[i], child, unexplained: [...new Set(child)], note: null });
  });
  return { excluded };
}

/** 兩段等長序列不同的位置（從 0 起算）。 */
export function seqDiff(a, b) {
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) out.push(i);
  return out;
}

/** 子代與某人共有的條帶數（陷阱：只數相同條帶）。 */
export function strSharedBands(profileA, profileB) {
  let n = 0;
  profileA.forEach((locus, i) => {
    for (const x of new Set(locus)) if (profileB[i].includes(x)) n++;
  });
  return n;
}

export function strBandSize(locus, repeats) {
  return locus.offsetBp + locus.repeatBp * repeats;
}

// ---------- X 性聯隱性 ----------

/**
 * 依族譜往上推算女性的帶因機率（只看祖先，不看子女）。
 * 回傳：數字（0～1），或 null 代表「族譜裡沒有資料，只能用族群頻率，視為低但不是零」。
 * 男性：患病 = 1（他的 X 帶致病基因），正常 = 0。
 */
export function xAncestryPrior(id, people, memo = new Map()) {
  if (memo.has(id)) return memo.get(id);
  const p = people[id];
  if (!p) return null;
  let v;
  if (p.sex === "M") {
    v = p.trait === "affected" ? 1 : p.trait === "normal" ? 0 : null;
  } else if (p.trait === "affected") {
    v = 1;
  } else {
    // 從父親：父親的 X 一定傳給女兒
    const fromFather = p.father ? xAncestryPrior(p.father, people, memo) : null;
    // 從母親：帶因母親有 1/2 機率傳出
    const mPrior = p.mother ? xAncestryPrior(p.mother, people, memo) : null;
    const fromMother = mPrior === null ? null : mPrior * 0.5;
    if (fromFather === 1) v = 1;
    else if (fromFather === null || fromMother === null) {
      // 有一邊不明：若另一邊已知為正數，至少是那個數；否則不明
      const known = [fromFather, fromMother].filter((x) => typeof x === "number" && x > 0);
      v = known.length ? Math.max(...known) : null;
    } else v = fromFather + fromMother - fromFather * fromMother;
  }
  memo.set(id, v);
  return v;
}

/** 族譜中的子女（不含 excludeIds，例如待鑑定的嬰兒）。 */
export function childrenOf(id, people, excludeIds = []) {
  return Object.entries(people)
    .filter(([cid, c]) => !excludeIds.includes(cid) && (c.father === id || c.mother === id))
    .map(([cid]) => cid);
}

/** 必為帶因者：本身未發病的女性，且父親患病或有患病的兒子。 */
export function xObligateCarriers(people, excludeIds = []) {
  const out = [];
  for (const [id, p] of Object.entries(people)) {
    if (p.sex !== "F" || p.trait !== "normal" || excludeIds.includes(id)) continue;
    const fatherAffected = p.father && people[p.father]?.trait === "affected";
    const affectedSon = childrenOf(id, people, excludeIds).some(
      (c) => people[c].sex === "M" && people[c].trait === "affected",
    );
    if (fatherAffected || affectedSon) out.push(id);
  }
  return out;
}

/** 女性的帶因機率（祖先推算；若已是必為帶因者則為 1）。 */
export function xCarrierProbability(id, people, excludeIds = []) {
  if (xObligateCarriers(people, excludeIds).includes(id)) return 1;
  return xAncestryPrior(id, people);
}

/**
 * 族譜本身是否符合 X 性聯隱性遺傳（不需要新突變就能解釋）。
 * 回傳問題清單。
 */
export function xPedigreeProblems(people, excludeIds = []) {
  const problems = [];
  for (const [id, p] of Object.entries(people)) {
    if (excludeIds.includes(id) || !p.trait) continue;
    // 註：患病男性的母親一定「可能」帶因，因為族譜最上層的女性永遠無法證明不帶因，所以不必檢查母親。
    if (p.sex === "F" && p.trait === "affected") {
      if (p.father && people[p.father]?.trait === "normal") {
        problems.push(`${id} 是患病女性，但父親 ${p.father} 正常（X 性聯隱性下不可能）`);
      }
    }
  }
  return problems;
}

/** 用來比較兩位候選母親：數字直接比；null（不明，低）介於 0 與任何正數之間。 */
export function compareCarrierScore(a, b) {
  const rank = (x) => (x === null ? 1e-6 : x);
  return rank(a) - rank(b);
}
