// 蠅蛆積溫計算（lib/larva.mjs，教學用簡化模型）。
import { test } from "node:test";
import assert from "node:assert/strict";
import { effectiveDD, stageOf, latestLayIndex, cumulativeBack, larvaAnalysis, alibiCovers, alibiOn } from "../lib/larva.mjs";

const STAGES = [
  { name: "一齡", minLen: 2, maxLen: 4, dd: 15, typicalDays: 1 },
  { name: "二齡", minLen: 5, maxLen: 8, dd: 30, typicalDays: 2 },
  { name: "三齡", minLen: 9, maxLen: 14, dd: 45, typicalDays: 3 },
];
const day = (mean, i) => ({ date: `D${i}`, mean });

test("有效積溫：減掉發育下限，低於下限算 0（不是負的）", () => {
  assert.equal(effectiveDD(18, 10), 8);
  assert.equal(effectiveDD(10, 10), 0);
  assert.equal(effectiveDD(7, 10), 0);
});

test("依體長找齡期；不在任何範圍時回傳 null", () => {
  assert.equal(stageOf(3, STAGES).name, "一齡");
  assert.equal(stageOf(12, STAGES).name, "三齡");
  assert.equal(stageOf(20, STAGES), null);
});

test("從最後一天往回累加，第一次達到所需度日的那天就是最晚產卵日", () => {
  const days = [20, 20, 20, 15, 8, 20].map(day); // 有效：10,10,10,5,0,10
  assert.deepEqual(cumulativeBack(days, 10), [45, 35, 25, 15, 10, 10]);
  assert.equal(latestLayIndex(days, 10, 15), 3);
  assert.equal(latestLayIndex(days, 10, 45), 0);
  assert.equal(latestLayIndex(days, 10, 46), null);
});

test("整體分析：最大的蛆、死亡範圍、兩種誘答算法都和正解不同", () => {
  const L = { baseTemp: 10, stages: STAGES, days: [18, 18, 18, 18, 18, 8, 18, 18].map(day), specimens: [6, 11, 3], lastSeen: 0 };
  const A = larvaAnalysis(L);
  assert.equal(A.oldest, 11);
  assert.equal(A.oldestIndex, 1);
  assert.equal(A.stage.name, "三齡");
  assert.equal(A.need, 45);
  assert.equal(A.lay, 1); // 往回 8+8+0+8+8+8 = 40 不夠，再加一天 48
  assert.deepEqual(A.window, [0, 1]);
  assert.equal(A.naive, 5); // 課本 3 天：直接往回數
  assert.equal(A.base0, 4); // 下限當 0：18+18+8 = 44 不夠，再加 18
});

test("不在場證明：涵蓋整個範圍才能排除；逐日查詢", () => {
  assert.equal(alibiCovers({ from: 0, to: 3 }, [1, 2]), true);
  assert.equal(alibiCovers({ from: 2, to: 3 }, [1, 2]), false);
  assert.equal(alibiCovers(undefined, [1, 2]), false);
  assert.equal(alibiOn({ from: 2, to: 4 }, 4), true);
  assert.equal(alibiOn({ from: 2, to: 4 }, 5), false);
});
