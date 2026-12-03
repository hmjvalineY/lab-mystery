// 案件分配：各組輸入組別代碼後，決定拿到哪一案。不碰畫面，瀏覽器與 Node（測試、工具）共用。
//
// 優先順序：
//   1. 老師指定（網址 ?plan=…）：分配表裡有這個組別，就用指定的案子
//   2. 全班同一案（網址 ?case=caseNN）
//   3. 自動分配：用「組別代碼＋本次上課代號（round）」算出案號，在可用的案件範圍（pool）裡挑一案。
//      同一組不論換幾台手機都拿到同一案；換一個上課代號就整個重新洗牌。
//
// 網址參數：
//   plan=<代碼>   老師在教師選單排好的分配表（含上課代號與案件範圍），由 encodePlan 產生
//   case=caseNN   全班都做這一案
//   round=文字    本次上課代號（沒有 plan 時用）
//   pool=A,B 或 pool=1-10,15  自動分配的案件範圍：案件類型或案號（沒有 plan 時用）

/** 統一組別代碼的寫法：去空白、全形逗號改半形、英文字母轉大寫。 */
export function normalizeGroup(s) {
  return String(s ?? "").replace(/，/g, ",").replace(/\s+/g, "").toUpperCase();
}

/** FNV-1a 32 位元雜湊（固定、跨瀏覽器一致）。 */
export function hashString(s) {
  let x = 0x811c9dc5;
  for (const ch of s) {
    x ^= ch.codePointAt(0);
    x = Math.imul(x, 0x01000193) >>> 0;
  }
  return x >>> 0;
}

/**
 * 依 pool 篩出可分配的案件。
 * pool 可寫類型字母（A、B、C）、案號（7）或範圍（1-10），用逗號分隔；空白表示全部。
 */
export function poolCases(index, pool) {
  const all = index.cases.filter((c) => c.enabled !== false);
  const spec = String(pool ?? "").trim();
  if (!spec) return all;
  const picks = new Set();
  for (const raw of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    if (/^[A-Za-z]$/.test(raw)) all.filter((c) => c.type === raw.toUpperCase()).forEach((c) => picks.add(c.id));
    else if (/^\d+-\d+$/.test(raw)) {
      const [a, b] = raw.split("-").map(Number);
      all.filter((c) => c.no >= Math.min(a, b) && c.no <= Math.max(a, b)).forEach((c) => picks.add(c.id));
    } else if (/^\d+$/.test(raw)) all.filter((c) => c.no === Number(raw)).forEach((c) => picks.add(c.id));
  }
  const out = all.filter((c) => picks.has(c.id));
  return out.length ? out : all;
}

/** 再打散一次（murmur3 的 fmix32）：FNV 的低位元分布不均，直接取餘數會讓某些案子沒人分到。 */
function mix(x) {
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

/** 自動分配：同一組別代碼＋上課代號，永遠得到同一案。 */
export function autoCase(group, cases, round = "") {
  if (!cases.length) return null;
  return cases[mix(hashString(`${round}|${normalizeGroup(group)}`)) % cases.length].id;
}

/** 分配表 → 網址參數用的代碼（base64url 編碼的 JSON）。 */
export function encodePlan(plan) {
  const data = {
    r: plan.round || undefined,
    p: plan.pool || undefined,
    m: Object.keys(plan.map ?? {}).length ? Object.fromEntries(Object.entries(plan.map).map(([g, id]) => [normalizeGroup(g), id])) : undefined,
  };
  const json = JSON.stringify(data);
  const b64 = typeof btoa === "function" ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, "utf8").toString("base64");
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** 網址參數的代碼 → 分配表；讀不懂時回傳 null。 */
export function decodePlan(code) {
  if (!code) return null;
  try {
    const b64 = code.replace(/-/g, "+").replace(/_/g, "/");
    const json = typeof atob === "function" ? decodeURIComponent(escape(atob(b64))) : Buffer.from(b64, "base64").toString("utf8");
    const d = JSON.parse(json);
    return { round: d.r ?? "", pool: d.p ?? "", map: d.m ?? {} };
  } catch {
    return null;
  }
}

/**
 * 決定這一組拿到哪一案。
 * @param {string} group 組別代碼
 * @param {{ cases: object[] }} index 案件清單（cases/index.json）
 * @param {URLSearchParams} params 網址參數
 * @returns {{ caseId: string, source: "plan" | "url" | "auto" }}
 */
export function resolveCase(group, index, params) {
  const ids = new Set(index.cases.filter((c) => c.enabled !== false).map((c) => c.id));
  const plan = decodePlan(params.get("plan"));
  const g = normalizeGroup(group);
  if (plan?.map?.[g] && ids.has(plan.map[g])) return { caseId: plan.map[g], source: "plan" };
  const fixed = params.get("case");
  if (fixed && ids.has(fixed)) return { caseId: fixed, source: "url" };
  const round = plan ? plan.round : params.get("round") ?? "";
  const pool = poolCases(index, plan ? plan.pool : params.get("pool"));
  return { caseId: autoCase(g, pool, round), source: "auto" };
}
