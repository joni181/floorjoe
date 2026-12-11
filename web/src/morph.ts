/**
 * Update `target` to match `html` while keeping every element that still fits.
 *
 * Kept elements hold their focus, scroll position, and running CSS animations, so live updates
 * do not flash or jump. Elements are matched by position; a different tag or `data-key` replaces
 * the element instead.
 */
export function morph(target: Element, html: string): void {
  const template = document.createElement('template');
  template.innerHTML = html;
  patchChildren(target, template.content);
}

function patchChildren(from: Node, to: Node): void {
  const current = [...from.childNodes];
  const next = [...to.childNodes];
  next.forEach((node, index) => {
    const existing = current[index];
    if (existing) patchNode(existing, node);
    else from.appendChild(node);
  });
  for (const extra of current.slice(next.length)) extra.remove();
}

function patchNode(from: ChildNode, to: ChildNode): void {
  if (from.nodeType !== to.nodeType || from.nodeName !== to.nodeName) {
    from.replaceWith(to);
    return;
  }
  if (!(from instanceof Element) || !(to instanceof Element)) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return;
  }
  if (from.getAttribute('data-key') !== to.getAttribute('data-key')) {
    from.replaceWith(to);
    return;
  }
  for (const { name } of [...from.attributes]) {
    if (!to.hasAttribute(name)) from.removeAttribute(name);
  }
  for (const { name, value } of [...to.attributes]) {
    if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  }
  // Attributes only set an input's initial value; keep the live value in step as well.
  if (from instanceof HTMLInputElement && to instanceof HTMLInputElement && from.value !== to.value) {
    from.value = to.value;
  }
  patchChildren(from, to);
}
