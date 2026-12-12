/* =====================================================================
 * xterm.js and the policy of the page (SEC-02: style-src 'self', nothing inline; the policy stays as it is). xterm.js writes its own styles in two ways the policy refuses:
 * a <style> element it fills with text (the scrollbar, the character sizes, the theme of the DOM renderer) and the attribute style="..." set with setAttribute (the cells of the DOM renderer).
 * Both only work through the CSSOM here, which the policy allows: the text of such a style element goes into a constructable stylesheet of the document (adoptedStyleSheets), and a style
 * attribute is applied as element.style.cssText. xterm.js itself stays unchanged (the vendored file). Call install() once, before xterm.js is imported.
 * Docs: docs/USER-TEST-2026-12-12.md fault 3 (eight console errors on the terminal page).
 * ===================================================================== */

let installed = false;

/**
 * A <style> element is refused by the policy as soon as it is in the page, even empty. So script that asks for one gets a <template> (inert, never drawn) that takes the text and hands it
 * to a constructable stylesheet of the document, and gives it back when the element is removed.
 */
function adopt(node) {
  const sheet = new CSSStyleSheet();
  let text = '', on = false;
  const drop = () => { if (on) { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== sheet); on = false; } };
  Object.defineProperty(node, 'textContent', {
    configurable: true,
    get: () => text,
    set(value) {
      text = String(value ?? '');
      try { sheet.replaceSync(text); } catch { /* replaceSync ignores a rule it does not know; only a broken sheet throws, and then the terminal runs without that style */ }
      if (!on) { document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; on = true; }
    },
  });
  const remove = node.remove.bind(node);
  node.remove = () => { drop(); remove(); };
  return node;
}

export function install() {
  if (installed) return;
  installed = true;
  const create = Document.prototype.createElement;
  Document.prototype.createElement = function (tag, options) {
    if (String(tag).toLowerCase() === 'style' && typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in document) return adopt(create.call(this, 'template'));
    return create.call(this, tag, options);
  };
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (String(name).toLowerCase() === 'style' && this.style) { this.style.cssText = String(value); return; }
    return setAttribute.call(this, name, value);
  };
}
