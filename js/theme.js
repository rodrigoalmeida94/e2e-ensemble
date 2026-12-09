/* Day / night theme of the paper page.
 *
 * Loaded synchronously in <head> so <html data-theme> is set before the first paint (no flash of the
 * wrong theme). The choice is kept in localStorage; without one the page follows the system setting
 * and keeps following it if that changes. Buttons with class "theme-toggle" switch the theme, and a
 * "themechange" event on document lets the figures redraw in the new colours.
 */
(function () {
  "use strict";

  const KEY = "paper-theme";
  const BG = { light: "#ffffff", dark: "#15181b" };   // keep in sync with --bg in css/paper.css
  const system = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const preferred = () => stored() || (system && system.matches ? "dark" : "light");

  function apply(theme) {
    const root = document.documentElement;
    if (root.dataset.theme === theme) return;
    root.dataset.theme = theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", BG[theme]));
    document.querySelectorAll(".theme-toggle").forEach(label);
    document.dispatchEvent(new CustomEvent("themechange", { detail: { theme } }));
  }

  /** The button's words are on the button in index.html: data-label-day / -night (tooltip) and
   *  data-aria-day / -night (screen readers), naming the mode a click switches to. */
  function label(btn) {
    const next = document.documentElement.dataset.theme === "dark" ? "day" : "night";
    btn.setAttribute("aria-label", btn.dataset[`aria${next === "day" ? "Day" : "Night"}`] || "");
    btn.dataset.tip = btn.dataset[`label${next === "day" ? "Day" : "Night"}`] || "";
  }

  apply(preferred());
  if (system) system.addEventListener("change", () => { if (!stored()) apply(preferred()); });

  function wire() {
    document.querySelectorAll(".theme-toggle").forEach((btn) => {
      label(btn);
      btn.addEventListener("click", () => {
        const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        try { localStorage.setItem(KEY, theme); } catch { /* private mode: the choice lasts this visit */ }
        apply(theme);
      });
    });
    // the head meta tags were set before the body existed; refresh them now that every tag is parsed
    const theme = document.documentElement.dataset.theme;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", BG[theme]));
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", wire) : wire();
})();
