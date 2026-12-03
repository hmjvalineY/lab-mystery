// 法官規則引擎（工作清單 B3）
// 純函式、無相依套件，Node 與瀏覽器共用。判定規則見規格書 5.3。
//
// 學生送出的推理鏈（submission）：
// {
//   cards: [{ evidence: "E1", principle: "P1-1", inference: "I1-1" }, ...],
//   strengths: { E1: "indistinguishable", E2: "support", E3: "confirm" },
//   conclusion: { 嬰兒甲: "陳家", 嬰兒乙: "林家" }
// }
//
// 判定結果：
// { verdict: "close" | "reject" | "invalid", rule, hole, evidence, cardIndex, cardId,
//   misconception, level, line, annotations: [{ id, note }], closing, problems }
//
// hole 是「漏洞編號」，用來計算同一個漏洞被退回幾次、決定提示升級到第幾段：
//   missing:E1　trap:T1-1　mismatch:I2-2　strength:E2　noConfirm　wrongConclusion

export const RULES = {
  missing: 1,
  trap: 2,
  mismatch: 3,
  strength: 4,
  noConfirm: 5,
  wrongConclusion: 6,
};

/** 建立查表用的索引：卡片編號 → { item, evidence, role }。 */
export function indexCase(c) {
  const byId = new Map();
  const evidence = c.reasoning?.evidence ?? [];
  for (const ev of evidence) {
    for (const p of ev.principles ?? []) byId.set(p.id, { item: p, evidence: ev, role: "principle" });
    for (const i of ev.inferences ?? []) byId.set(i.id, { item: i, evidence: ev, role: "inference" });
  }
  return { byId, evidence };
}

/** 送出前的格式檢查（介面正常時不會發生，但規則引擎不能假設輸入一定正確）。 */
export function validateSubmission(c, sub) {
  const { byId, evidence } = indexCase(c);
  const evIds = new Set(evidence.map((e) => e.id));
  const problems = [];
  const cards = sub?.cards ?? [];
  if (!Array.isArray(cards)) problems.push("cards 必須是陣列");
  else {
    cards.forEach((card, i) => {
      const tag = `第 ${i + 1} 張卡`;
      if (!evIds.has(card.evidence)) problems.push(`${tag} 的證物 ${card.evidence} 不存在`);
      const p = byId.get(card.principle);
      const inf = byId.get(card.inference);
      if (!p || p.role !== "principle") problems.push(`${tag} 的原理 ${card.principle} 不存在`);
      else if (p.evidence.id !== card.evidence) problems.push(`${tag} 的原理 ${card.principle} 不屬於 ${card.evidence}`);
      if (!inf || inf.role !== "inference") problems.push(`${tag} 的推論 ${card.inference} 不存在`);
      else if (inf.evidence.id !== card.evidence) problems.push(`${tag} 的推論 ${card.inference} 不屬於 ${card.evidence}`);
    });
  }
  const strengthKeys = Object.keys(c.reasoning?.strengths ?? {});
  for (const [ev, s] of Object.entries(sub?.strengths ?? {})) {
    if (!evIds.has(ev)) problems.push(`強度指到不存在的證物 ${ev}`);
    if (!strengthKeys.includes(s)) problems.push(`${ev} 的強度「${s}」不存在`);
  }
  const qs = conclusionQuestions(c);
  for (const [key, ans] of Object.entries(sub?.conclusion ?? {})) {
    const q = qs.find((x) => x.key === key);
    if (!q) problems.push(`結論提到不存在的題目 ${key}`);
    else if (!q.options.includes(ans)) problems.push(`結論提到不存在的選項 ${ans}`);
  }
  return problems;
}

/**
 * 結論的題目：[{ key, label, options }]。
 * 親子案：每個待鑑定者一題、選項是各家庭；動物案件用 conclusionOptions／conclusionLabels 指定。
 */
export function conclusionQuestions(c) {
  const fams = Object.keys(c.families ?? {});
  return Object.keys(c.solution ?? {}).map((key) => ({
    key,
    label: c.conclusionLabels?.[key] ?? `${key}屬於`,
    options: c.conclusionOptions?.[key] ?? fams,
  }));
}

/**
 * 判定一份推理鏈。
 * @param {object} c 案件設定（case.json）
 * @param {object} sub 學生送出的推理鏈
 * @param {object} [opts]
 * @param {Record<string, number>} [opts.history] 每個漏洞之前被退回的次數
 * @param {boolean} [opts.escalate=true] 提示是否逐次升級（教師可關閉，關閉時永遠給第 1 段）
 */
export function judge(c, sub, opts = {}) {
  const history = opts.history ?? {};
  const escalate = opts.escalate ?? true;
  const problems = validateSubmission(c, sub);
  if (problems.length) return { verdict: "invalid", problems };

  const { byId, evidence } = indexCase(c);
  const cards = sub.cards.map((card, index) => ({
    ...card,
    index,
    p: byId.get(card.principle).item,
    inf: byId.get(card.inference).item,
  }));
  const strengths = sub.strengths ?? {};
  const jg = c.judge ?? {};

  const reject = (rule, hole, lines, extra = {}) => {
    const prev = history[hole] ?? 0;
    const level = escalate ? Math.min(prev + 1, lines.length) : 1;
    return {
      verdict: "reject",
      rule: RULES[rule],
      ruleName: rule,
      hole,
      level,
      line: lines[level - 1],
      ...extra,
    };
  };

  // 1. 每項證物都要表態：至少一張卡，而且選了強度
  for (const ev of evidence) {
    const has = cards.some((k) => k.evidence === ev.id);
    if (!has || !strengths[ev.id]) {
      return reject("missing", `missing:${ev.id}`, ev.judge.missing, { evidence: ev.id });
    }
  }

  // 2. 沒有誘答：逐張卡，先看推論、再看原理
  for (const k of cards) {
    const bad = k.inf.kind === "trap" ? k.inf : k.p.kind === "trap" ? k.p : null;
    if (bad) {
      return reject("trap", `trap:${bad.id}`, bad.judge, {
        evidence: k.evidence,
        cardIndex: k.index,
        cardId: bad.id,
        misconception: bad.misconception,
      });
    }
  }

  // 3. 原理和推論接得上
  //    正確原理：要在推論的 needsAnyOf 裡；瑕疵原理：只能搭主卡（結案時附註）
  for (const k of cards) {
    const ok =
      k.p.kind === "flaw" ? k.inf.kind === "key" : (k.inf.needsAnyOf ?? []).includes(k.p.id);
    if (!ok) {
      return reject("mismatch", `mismatch:${k.inf.id}`, jg.principleMismatch, {
        evidence: k.evidence,
        cardIndex: k.index,
        cardId: k.inf.id,
      });
    }
  }

  // 4. 每項證物的強度
  for (const ev of evidence) {
    const given = strengths[ev.id];
    if (given !== ev.expectStrength) {
      const sw = ev.judge.strengthWrong ?? {};
      return reject("strength", `strength:${ev.id}`, sw[given] ?? sw.default, {
        evidence: ev.id,
        given,
      });
    }
  }

  // 5. 至少一張「足以確認」證物的主卡
  const confirmEv = new Set(evidence.filter((e) => e.expectStrength === "confirm").map((e) => e.id));
  if (!cards.some((k) => confirmEv.has(k.evidence) && k.inf.kind === "key")) {
    return reject("noConfirm", "noConfirm", jg.noConfirm);
  }

  // 6. 結論
  const wrong = Object.keys(c.solution ?? {}).filter((k) => sub.conclusion?.[k] !== c.solution[k]);
  if (wrong.length) {
    return reject("wrongConclusion", "wrongConclusion", jg.wrongConclusion, { wrongBabies: wrong });
  }

  // 結案：收集瑕疵附註（同一張只附一次）
  const annotations = [];
  const seen = new Set();
  for (const k of cards) {
    for (const item of [k.inf, k.p]) {
      if (item.kind === "flaw" && !seen.has(item.id)) {
        seen.add(item.id);
        annotations.push({ id: item.id, note: item.note, misconception: item.misconception });
      }
    }
  }
  return { verdict: "close", annotations, closing: jg.closing };
}

/**
 * 把精簡寫法的作答情境轉成 submission（測試與教師測試模式共用）。
 * 情境寫法：
 *   cards: [["P1-1", "I1-1"], ...]（證物由推論編號推得），或 [["E1", "P2-1", "I1-1"]] 明確指定證物
 *   strengths：只寫要改的；沒寫的用正確強度。omitStrength：["E2"] 表示沒選強度
 *   conclusion：只寫要改的；沒寫的用正解
 */
export function submissionFromScenario(c, sc) {
  const { byId, evidence } = indexCase(c);
  const cards = (sc.cards ?? []).map((k) => {
    if (k.length === 3) return { evidence: k[0], principle: k[1], inference: k[2] };
    const [principle, inference] = k;
    const ev = byId.get(inference)?.evidence.id ?? byId.get(principle)?.evidence.id ?? "?";
    return { evidence: ev, principle, inference };
  });
  const strengths = Object.fromEntries(evidence.map((e) => [e.id, e.expectStrength]));
  Object.assign(strengths, sc.strengths ?? {});
  for (const e of sc.omitStrength ?? []) delete strengths[e];
  const conclusion = { ...c.solution, ...(sc.conclusion ?? {}) };
  return { cards, strengths, conclusion };
}

/** 被退回後更新漏洞次數（回傳新物件，不改原本的）。 */
export function recordRejection(history, result) {
  if (result.verdict !== "reject") return { ...history };
  return { ...history, [result.hole]: (history[result.hole] ?? 0) + 1 };
}
