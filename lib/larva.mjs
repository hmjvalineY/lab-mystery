// 法醫昆蟲學（教學用簡化模型）：用最老的蛆推算「最晚的產卵日」，再配合最後目擊日得到死亡時間範圍。
// 有效積溫（度日）＝ 當日平均溫度 − 發育下限溫度（低於下限算 0）。
// 從發現前一天往回加，累積到該齡期所需的度日時，那一天就是最晚的產卵日（死亡不會晚於這一天）。
// 實驗台（web/benches/larva.mjs）與檢查程式（tools/check-case.mjs）共用。

/** 一天的有效積溫。 */
export function effectiveDD(mean, base) {
  return Math.max(0, mean - base);
}

/** 依體長找齡期。 */
export function stageOf(len, stages) {
  return stages.find((s) => len >= s.minLen && len <= s.maxLen) ?? null;
}

/** 從最後一天往回累加，第一次達到 need 的那一天（索引）；不夠就回傳 null。 */
export function latestLayIndex(days, base, need) {
  let sum = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    sum += effectiveDD(days[i].mean, base);
    if (sum >= need) return i;
  }
  return null;
}

/** 從最後一天往回的累積度日（索引 → 累積值）。 */
export function cumulativeBack(days, base) {
  const out = new Array(days.length);
  let sum = 0;
  for (let i = days.length - 1; i >= 0; i--) {
    sum += effectiveDD(days[i].mean, base);
    out[i] = sum;
  }
  return out;
}

/**
 * 整體分析。
 * @returns {{ oldest:number, oldestIndex:number, stage:object|null, need:number|null, lay:number|null,
 *   window:[number,number]|null, naive:number|null, base0:number|null }}
 */
export function larvaAnalysis(L) {
  const lens = L.specimens ?? [];
  const oldest = Math.max(...lens);
  const oldestIndex = lens.indexOf(oldest);
  const stage = stageOf(oldest, L.stages ?? []);
  const need = stage?.dd ?? null;
  const days = L.days ?? [];
  const lay = need == null ? null : latestLayIndex(days, L.baseTemp, need);
  const window = lay == null ? null : [L.lastSeen, lay];
  // 誘答用：照課本的「約幾天」直接往回數（忽略溫度）；把下限當成 0 °C
  const naive = stage ? days.length - stage.typicalDays : null;
  const base0 = need == null ? null : latestLayIndex(days, 0, need);
  return { oldest, oldestIndex, stage, need, lay, window, naive, base0 };
}

/** 某人的不在場證明是否涵蓋整個死亡時間範圍。 */
export function alibiCovers(alibi, window) {
  return !!alibi && !!window && alibi.from <= window[0] && alibi.to >= window[1];
}

/** 某人在某一天是否有不在場證明。 */
export function alibiOn(alibi, day) {
  return !!alibi && day >= alibi.from && day <= alibi.to;
}
