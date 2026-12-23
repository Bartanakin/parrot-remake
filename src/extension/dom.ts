/** Builds an element with DOM calls only, so nothing from a page or a word is treated as HTML. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node: HTMLElementTagNameMap[K] = document.createElement(tag);
  Object.assign(node, props);
  node.append(...children);
  return node;
}

export function button(className: string, text: string, onClick: () => void, label?: string): HTMLButtonElement {
  const b = el("button", { type: "button", className, textContent: text });
  if (label) {
    b.title = label;
    b.setAttribute("aria-label", label);
  }
  b.addEventListener("click", onClick);
  return b;
}
