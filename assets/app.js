// The pages work without this script. It shows times on the reader's clock, filters the log as you
// type, and keeps an open page up to date.
const minute = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long" });
const dayYear = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "long", year: "numeric" });

function when(date, style) {
  const now = new Date();
  if (style === "ago") {
    const s = Math.max(0, Math.round((now - date) / 1000));
    return s < 60 ? `${s} s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
  }
  const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((midnight(now) - midnight(date)) / 86400000);
  const sentence = style === "sentence";
  const name = days === 0 ? (sentence ? "today" : "Today")
    : days === 1 ? (sentence ? "yesterday" : "Yesterday")
    : (date.getFullYear() === now.getFullYear() ? day : dayYear).format(date);
  return sentence ? `${name} at ${minute.format(date)}` : `${name}, ${minute.format(date)}`;
}

function dress(root) {
  for (const t of root.querySelectorAll("time")) {
    t.title = new Date(t.dateTime).toLocaleString();
    t.textContent = when(new Date(t.dateTime), t.dataset.style);
  }
  const log = document.getElementById("log");
  if (log) document.getElementById("count").textContent = log.dataset.count;
}

const form = document.getElementById("filter");
const follow = document.querySelector("#follow input");
let latest = 0;

// Fetches this page again, as the address bar has it, and swaps in the parts that changed.
async function refresh() {
  const mine = ++latest;
  let next;
  try {
    // An expired Access session answers with a redirect to its login page.
    const response = await fetch(location.href, { redirect: "manual" });
    if (response.type === "opaqueredirect") return location.reload();
    next = new DOMParser().parseFromString(await response.text(), "text/html");
  } catch {
    return; // Offline; the next refresh may work.
  }
  if (mine !== latest) return;
  dress(next);
  for (const old of document.querySelectorAll("[data-refresh]")) {
    const fresh = next.getElementById(old.id);
    if (!fresh || fresh.isEqualNode(old)) continue;
    const focused = old.contains(document.activeElement) ? document.activeElement.getAttribute("href") : null;
    old.replaceWith(fresh);
    if (focused) fresh.querySelector(`[href="${CSS.escape(focused)}"]`)?.focus();
  }
  dress(document);
  if (next.body.dataset.result) document.body.dataset.result = next.body.dataset.result;
  const live = "live" in next.body.dataset;
  if (follow?.checked && live) scrollTo(0, document.body.scrollHeight);
  if (!live) {
    delete document.body.dataset.live;
    if (follow) follow.parentElement.hidden = true;
  }
}

function show(url) {
  history.replaceState(null, "", url);
  return refresh();
}

if (form) {
  const address = () => {
    const query = new URLSearchParams();
    if (form.q.value) query.set("q", form.q.value);
    const step = new URLSearchParams(location.search).get("step");
    if (step !== null) query.set("step", step);
    if (form.near.checked) query.set("near", "on");
    return query.size ? `${form.action}?${query}` : form.action;
  };
  let wait;
  form.addEventListener("input", (e) => {
    if (e.target === follow) return;
    clearTimeout(wait);
    wait = setTimeout(() => show(address()), 150);
  });
  form.addEventListener("submit", (e) => { e.preventDefault(); show(address()); });
  document.addEventListener("click", (e) => {
    const link = e.target.closest?.(".strip a, .log a");
    if (!link || e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    if (link.closest(".log")) form.q.value = "";
    show(link.href);
  });
  if (follow) follow.parentElement.hidden = false;
}

dress(document);
(async () => {
  for (;;) {
    await new Promise((done) => setTimeout(done, form ? 2000 : 5000));
    if (!("live" in document.body.dataset)) return;
    if (!document.hidden) await refresh();
  }
})();
