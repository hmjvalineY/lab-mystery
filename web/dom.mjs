// 建立 DOM 的小工具（不用框架）。
// 寫法限制（給 tools/build-web.mjs 打包用）：只用具名 export，import 寫成一行 `import { a, b } from "./x.mjs";`。

/**
 * h("div", { class: "x", onclick: fn }, child1, "文字", [child2, child3])
 * props：class、style（字串）、on* 事件、aria-*／data-* 與其他屬性；值為 false／null 時略過。
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === false || v == null) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    // 略過 null／undefined／false；也略過數字 0，避免 `list.length && 元素` 在空陣列時顯示出「0」
    if (c == null || c === false || c === 0) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** 把含有 **粗體** 的文字轉成節點陣列（不解析其他語法，避免注入）。 */
export function rich(text) {
  const parts = String(text).split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) => (i % 2 === 1 ? h("strong", null, p) : p)).filter((p) => p !== "");
}

/** 清空並換上新內容。 */
export function mount(root, ...children) {
  root.replaceChildren();
  append(root, children);
}
