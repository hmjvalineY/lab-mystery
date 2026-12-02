// 作答紀錄：整理成一份 JSON，讓學生下載或複製後交給老師。
// 只含組別代碼與作答過程，不含姓名。格式說明見 tools/summarize-records.mjs。

export const RECORD_SCHEMA = "lab-mystery/record@1";

const RULE_LABEL = {
  missing: "漏交代證物",
  trap: "推理用了錯誤的想法",
  mismatch: "原理和推論接不上",
  strength: "證據強度標錯",
  noConfirm: "缺少能確認的證據",
  wrongConclusion: "結論錯誤",
};

export function ruleLabel(hole) {
  return RULE_LABEL[String(hole).split(":")[0]] ?? "其他";
}

/**
 * 某個漏洞的說明：在哪裡、學生當時寫的內容、審判長的「本庭提醒」（第 3 段）。
 * 不碰畫面，瀏覽器與 Node（tools/summarize-records.mjs）共用。
 */
export function holeDetail(C, hole, given) {
  const [kind, id] = String(hole).split(":");
  const evs = C.reasoning.evidence;
  const items = evs.flatMap((e) => [...e.principles, ...e.inferences].map((x) => ({ x, e })));
  const find = (cid) => items.find((t) => t.x.id === cid);
  switch (kind) {
    case "trap": {
      const t = find(id);
      return t ? { where: t.e.name, wrote: t.x.text, reminder: t.x.judge[2] } : unknownHole(hole);
    }
    case "mismatch": {
      const t = find(id);
      return t ? { where: t.e.name, wrote: t.x.text, reminder: C.judge.principleMismatch[2] } : unknownHole(hole);
    }
    case "missing": {
      const e = evs.find((x) => x.id === id);
      return e ? { where: e.name, wrote: null, reminder: e.judge.missing[2] } : unknownHole(hole);
    }
    case "strength": {
      const e = evs.find((x) => x.id === id);
      if (!e) return unknownHole(hole);
      const sw = e.judge.strengthWrong;
      return { where: e.name, wrote: given ? `強度選了「${C.reasoning.strengths[given]}」` : null, reminder: (sw[given] ?? sw.default ?? Object.values(sw)[0])[2] };
    }
    case "noConfirm":
    case "wrongConclusion":
      return { where: kind === "wrongConclusion" ? "結論" : "整份報告", wrote: null, reminder: C.judge[kind][2] };
    default:
      return unknownHole(hole);
  }
}

function unknownHole(hole) {
  return { where: "（案件資料已更改）", wrote: null, reminder: `漏洞編號 ${hole} 在目前的案件資料裡找不到。` };
}

/** 依漏洞編號整理：第一次出現的順序、次數、迷思編號、最後一次的強度選擇。 */
export function holeSummary(submissions) {
  const map = new Map();
  for (const s of submissions ?? []) {
    if (s.verdict !== "reject" || !s.hole) continue;
    const x = map.get(s.hole) ?? { hole: s.hole, count: 0, misconception: s.misconception ?? null, given: null };
    x.count++;
    if (s.given) x.given = s.given;
    map.set(s.hole, x);
  }
  return [...map.values()];
}

export function buildRecord(C, P) {
  const court = P.court ?? {};
  const subs = court.submissions ?? [];
  const holes = holeSummary(subs);
  const misconceptions = {};
  for (const s of subs) if (s.misconception) misconceptions[s.misconception] = (misconceptions[s.misconception] ?? 0) + 1;
  const pick = (b, keys) => (b ? Object.fromEntries(keys.filter((k) => k in b).map((k) => [k, b[k]])) : null);
  return {
    schema: RECORD_SCHEMA,
    caseId: C.id,
    caseVersion: C.version,
    group: P.group,
    teacherTest: !!P.teacher,
    exportedAt: new Date().toISOString(),
    startedAt: P.startedAt ?? null,
    closedAt: court.closedAt ?? null,
    minutes: P.startedAt && court.closedAt ? Math.round((court.closedAt - P.startedAt) / 60000) : null,
    evidenceOpened: P.opened ?? [],
    timeline: P.timeline ?? {},
    stageMinutes: stageMinutes(P),
    benches: {
      blood: pick(P.benches?.blood, ["done", "doneAt", "attempts", "log"]),
      pedigree: pick(P.benches?.pedigree, ["done", "doneAt", "attempts", "log"]),
      gel: pick(P.benches?.gel, ["done", "doneAt", "attempts", "skipped", "log"]),
    },
    court: {
      closed: !!court.closed,
      submissions: subs,
      finalReport: { cards: court.cards ?? [], strengths: court.strengths ?? {}, conclusion: court.conclusion ?? {} },
    },
    summary: {
      submissions: subs.length,
      rejections: subs.filter((s) => s.verdict === "reject").length,
      holes: holes.map((x) => ({ hole: x.hole, rule: ruleLabel(x.hole), count: x.count, misconception: x.misconception })),
      misconceptions,
    },
  };
}

/**
 * 各階段花了幾分鐘（小數一位）。學生可以來回切換頁面，所以這裡用「第一次進入」到「完成」來算：
 *   reading：從輸入組別代碼到第一次進入任何實驗台（看簡報、讀證物）
 *   blood／pedigree／gel：第一次進入該實驗台到完成
 *   court：第一次進入法庭到結案
 * 還沒完成的階段是 null。
 */
export function stageMinutes(P) {
  const t = P.timeline ?? {};
  const min = (a, b) => (a != null && b != null && b >= a ? Math.round((b - a) / 6000) / 10 : null);
  const benchEntries = ["bench/blood", "bench/pedigree", "bench/gel"].map((k) => t[k]).filter((x) => x != null);
  return {
    reading: min(P.startedAt, benchEntries.length ? Math.min(...benchEntries) : null),
    blood: min(t["bench/blood"], P.benches?.blood?.doneAt),
    pedigree: min(t["bench/pedigree"], P.benches?.pedigree?.doneAt),
    gel: min(t["bench/gel"], P.benches?.gel?.doneAt),
    court: min(t.court, P.court?.closedAt),
  };
}

export function recordFileName(C, P) {
  const safe = String(P.group ?? "未命名").replace(/[^0-9A-Za-z+\-]/g, "_");
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
  return `實驗室懸案_${C.id}_組別${safe}_${stamp}.json`;
}

/** 下載作答紀錄；回傳是否成功觸發下載。 */
export function downloadRecord(C, P) {
  try {
    const blob = new Blob([JSON.stringify(buildRecord(C, P), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = recordFileName(C, P);
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return true;
  } catch {
    return false;
  }
}

/** 複製作答紀錄到剪貼簿（下載不方便時的備案）。 */
export async function copyRecord(C, P) {
  const text = JSON.stringify(buildRecord(C, P));
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 舊瀏覽器或不允許剪貼簿時，用隱藏的文字框複製
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}
