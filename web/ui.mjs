// 各頁面共用的介面元件：頁面骨架、主任的話、回饋框、步驟標題。

import { h, rich } from "./dom.mjs";

/**
 * 頁面骨架（沿用平台播放器：固定頂部、可捲動內容、底部動作列）。
 * @param {{ title: string, sub: string, main: any, footer?: any, onSettings: Function }} o
 */
export function shell(o) {
  return h("div", { class: "st-player" },
    h("header", { class: "st-topbar" },
      h("div", { class: "st-topbar-title" },
        h("span", { class: "st-course-name" }, "實驗室懸案"),
        h("span", { class: "st-scene-pos" }, `${o.title}｜${o.sub}`),
      ),
      h("button", { type: "button", class: "rt-btn-icon", "aria-label": "設定", onclick: o.onSettings }, "⚙️"),
    ),
    h("main", { class: "st-board", id: "main" }, o.main),
    o.footer && h("footer", { class: "st-footer" }, h("div", { class: "st-footer-row" }, o.footer)),
  );
}

/** 主任（或其他角色）說的一段話。 */
export function narration(narrator, text, label) {
  return h("section", { class: "lm-narration", "aria-label": label ?? `${narrator.name}的話` },
    h("div", { class: "lm-narration-head" },
      h("span", { class: "rt-avatar", "aria-hidden": "true" }, narrator.avatar),
      h("span", { class: "lm-narration-name" }, label ?? narrator.name),
    ),
    h("div", { class: "lm-story" }, [text].flat().map((p) => h("p", null, rich(p)))),
  );
}

/** 回饋框：kind 為 correct／incorrect／partial／info。 */
export function feedback(kind, title, ...lines) {
  const cls = { correct: "is-correct", incorrect: "is-incorrect", partial: "is-partial", info: "is-review" }[kind] ?? "is-review";
  return h("div", { class: `rt-feedback ${cls}`, role: kind === "incorrect" ? "alert" : "status" },
    h("strong", null, title),
    lines.flat().filter(Boolean).map((l) => h("p", null, rich(l))),
  );
}

/** 步驟卡片的標題列：編號、名稱、完成標記。 */
export function stepHead(n, title, state) {
  const badge = state === "done" ? h("span", { class: "rt-badge ok" }, "完成")
    : state === "active" ? h("span", { class: "rt-badge warn" }, "進行中")
      : h("span", { class: "rt-badge" }, "尚未開始");
  return h("div", { class: "rt-card-head" },
    h("h2", { class: "lm-step-title" }, h("span", { class: "lm-step-no", "aria-hidden": "true" }, n), title),
    badge,
  );
}

/** 換頁後把焦點移到主標題（讓螢幕閱讀器從標題開始念），並捲到最上面。 */
export function focusHeading(root) {
  const hd = root.querySelector("main h1");
  if (hd) {
    hd.setAttribute("tabindex", "-1");
    hd.focus({ preventScroll: true });
  }
  window.scrollTo(0, 0);
}

/**
 * 重畫畫面但保留焦點與捲動位置（實驗台每點一下都會整頁重畫）。
 * 需要保留焦點的元素請給固定的 id。
 */
export function keepFocus(redraw) {
  const id = document.activeElement?.id;
  const y = window.scrollY;
  redraw();
  window.scrollTo(0, y);
  if (id) document.getElementById(id)?.focus({ preventScroll: true });
}

/** 固定亂數（同一個種子每次得到同樣的點，畫面才不會每次重畫都跳動）。 */
export function seeded(seedText) {
  let a = 0;
  for (const ch of seedText) a = (Math.imul(a ^ ch.codePointAt(0), 2654435761) >>> 0);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 底部抽屜（沿用平台 st-sheet）。回傳關閉函式。
 * @param {{ root: Element, title: string, body: any, footer?: any, onClose?: Function }} o
 */
export function openSheet(o) {
  let backdrop;
  const close = () => {
    backdrop.remove();
    o.onClose?.();
  };
  const sheet = h("div", { class: "st-sheet", role: "dialog", "aria-modal": "true", "aria-labelledby": "sheet-title" },
    h("div", { class: "st-sheet-head" },
      h("h2", { id: "sheet-title", tabindex: "-1" }, o.title),
      h("button", { type: "button", class: "rt-btn-icon", "aria-label": "關閉", "data-close-sheet": true, onclick: close }, "✕"),
    ),
    o.body,
    o.footer && h("div", { class: "lm-sheet-footer" }, o.footer),
  );
  backdrop = h("div", { class: "st-sheet-backdrop", onclick: (e) => { if (e.target === backdrop) close(); } }, sheet);
  o.root.append(backdrop);
  sheet.querySelector("#sheet-title").focus();
  return close;
}

/** 用固定種子打亂陣列（同一組每次看到同樣的順序，不同組順序不同）。 */
export function shuffled(arr, seedText) {
  const rnd = seeded(seedText);
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** 建立 SVG 元素。 */
export function s(tag, attrs, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v === false || v == null) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}
