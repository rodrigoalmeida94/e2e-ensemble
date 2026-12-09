/* Reader-facing text of the scripted parts of the page, read from index.html.
 *
 * Every label, title, note and hover text that figures.js and abstract.js draw is written in
 * index.html, in <template class="ui-text" data-scope="..."> blocks: one <span data-key="..."> per text.
 * {name} in a text is a value the script fills in (a number, a variable name); %{...} are Plotly's
 * hover codes and pass through untouched. A key missing from the page shows up as [scope.key] and a
 * console warning, so a typo in index.html is visible rather than silent.
 */
(function () {
  "use strict";

  const scopes = new Map();
  function lookup(scope, key) {
    if (!scopes.has(scope)) {
      const tpl = document.querySelector(`template.ui-text[data-scope="${scope}"]`);
      scopes.set(scope, tpl ? tpl.content : null);
    }
    const root = scopes.get(scope);
    const node = root && root.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (!node) console.warn(`page text: no <span data-key="${key}"> in <template class="ui-text" data-scope="${scope}">`);
    return node;
  }

  const VOID = new Set(["br", "hr", "img", "wbr"]);   // no closing tag (Plotly rejects </br>)
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
  /** Serialize the children of `node`; `escapeText` false leaves text as is (what Plotly expects). */
  function serialize(node, escapeText) {
    let out = "";
    node.childNodes.forEach((c) => {
      if (c.nodeType === Node.TEXT_NODE) out += escapeText ? c.data.replace(/[&<>]/g, (ch) => ESC[ch]) : c.data;
      else if (c.nodeType === Node.ELEMENT_NODE) {
        const tag = c.localName;
        const attrs = [...c.attributes].map((a) => ` ${a.name}="${a.value.replace(/[&"<>]/g, (ch) => ESC[ch])}"`).join("");
        out += VOID.has(tag) ? `<${tag}${attrs}>` : `<${tag}${attrs}>${serialize(c, escapeText)}</${tag}>`;
      }
    });
    return out;
  }
  /** Collapse the line breaks and indentation of the HTML source into single spaces. */
  const tidy = (s) => s.replace(/[ \t\n\r]+/g, " ").trim();   // not \s: keeps non-breaking spaces
  /** Fill {name} placeholders; Plotly's %{...} codes and unknown names are left alone. */
  const fill = (s, vars = {}) => s.replace(/(^|[^%])\{(\w+)\}/g, (all, pre, name) =>
    (Object.prototype.hasOwnProperty.call(vars, name) ? pre + vars[name] : all));

  function get(scope, key, vars, mode) {
    const node = lookup(scope, key);
    if (!node) return `[${scope}.${key}]`;
    const s = mode === "text" ? node.textContent : serialize(node, mode === "html");
    return fill(tidy(s), vars);
  }

  window.UIText = {
    /** HTML for innerHTML or markup strings. */
    html: (scope, key, vars) => get(scope, key, vars, "html"),
    /** Plotly strings (titles, names, hover templates): tags kept, text not escaped. */
    plotly: (scope, key, vars) => get(scope, key, vars, "plotly"),
    /** Plain text, for textContent, SVG labels and aria-label attributes. */
    text: (scope, key, vars) => get(scope, key, vars, "text"),
    /** The three readers bound to one scope: const [h, p, t] = UIText.scope("skill"). */
    scope: (scope) => [(k, v) => get(scope, k, v, "html"), (k, v) => get(scope, k, v, "plotly"),
                       (k, v) => get(scope, k, v, "text")],
  };
})();
