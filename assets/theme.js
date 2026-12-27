// Picks the theme; the colours are in style.css. This runs before the page is drawn, so a saved
// choice never flashes the other theme. Without it, the page follows the system and has no switch.
(() => {
  const KEY = "systemd-build.theme";
  const system = matchMedia("(prefers-color-scheme: dark)");
  const valid = (t) => (t === "light" || t === "dark" ? t : null);
  // Storage can be blocked. Then a choice lasts as long as the page.
  const load = () => { try { return valid(localStorage.getItem(KEY)); } catch { return null; } };
  const save = (t) => { try { localStorage.setItem(KEY, t); } catch {} };

  const root = document.documentElement;
  let chosen = load();
  const apply = () => { root.dataset.theme = chosen ?? (system.matches ? "dark" : "light"); };
  apply();

  system.addEventListener("change", apply);
  addEventListener("storage", (e) => {
    if (e.key !== KEY && e.key !== null) return;
    chosen = valid(e.newValue);
    apply();
  });
  // A page that the back button restores may have missed a change.
  addEventListener("pageshow", (e) => { if (e.persisted) { chosen = load() ?? chosen; apply(); } });
  document.addEventListener("click", (e) => {
    if (!e.target.closest?.(".theme")) return;
    chosen = root.dataset.theme === "dark" ? "light" : "dark";
    save(chosen);
    apply();
  });
})();
