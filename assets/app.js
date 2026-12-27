// The pages work without this script. It shows times on the reader's clock, filters the log as you
// type, copies artifact paths, hides the small header while the big one covers it, and keeps an open
// page up to date.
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
  // Browsers offer the clipboard only over HTTPS or on localhost.
  if (navigator.clipboard) for (const b of root.querySelectorAll("[data-copy]")) b.hidden = false;
  const log = document.getElementById("log");
  if (log) document.getElementById("count").textContent = log.dataset.count;
}

const form = document.getElementById("filter");
const follow = document.querySelector("#follow input");
const followToo = document.querySelector(".stuck input"); // the same choice, in the small header
let latest = 0;

// What the page is: a build's page becomes a waterfall when its jobs are known, and a job's tab gets
// its log when the job starts.
const kind = (page) => ["waterfall", "filter"].find((id) => page.getElementById(id)) ?? "";

// The open tab can be outside a narrow screen.
function showTab() {
  const tabs = document.querySelector(".tabs");
  const tab = tabs?.querySelector("[aria-current]");
  if (tab) tabs.scrollLeft = tab.offsetLeft - tabs.offsetLeft - 16;
}

const bar = document.querySelector(".stuck-bar");
function cover() {
  if (!bar) return;
  const head = document.getElementById("head").getBoundingClientRect();
  bar.toggleAttribute("data-covered", head.bottom >= bar.getBoundingClientRect().bottom);
}
addEventListener("scroll", cover, { passive: true });
addEventListener("resize", cover);
cover();

// Starts the new waterfall at the sizes of the old one. The stylesheet then moves it to its own.
function slide(old, fresh) {
  const bars = (page) => new Map([...page.querySelectorAll(".track > span")].map((bar) => [bar.closest(".lane").getAttribute("href"), bar]));
  const ticks = (page) => new Map([...page.querySelectorAll(".scale:not(.now) span")].map((tick) => [tick.textContent, tick]));
  const [oldBars, newBars, oldTicks, newTicks] = [bars(old), bars(fresh), ticks(old), ticks(fresh)];
  // The clone took the same time in both, so its bar (it has no link) tells how the scale changed.
  const scale = parseFloat(oldBars.get(null).style.width) / parseFloat(newBars.get(null).style.width) || 1;
  const before = (left) => `${Math.min(parseFloat(left) * scale, 100)}%`;
  const moves = [];
  const move = (el, property, from) => moves.push([el, property, from, el.style[property]]);
  for (const [text, tick] of newTicks) move(tick, "left", oldTicks.get(text)?.style.left ?? before(tick.style.left));
  for (const [job, bar] of newBars) {
    const was = oldBars.get(job);
    move(bar, "left", was?.style.left ?? before(bar.style.left));
    move(bar, "width", was?.style.width ?? "0%");
    if (was) [...bar.children].forEach((step, i) => move(step, "flexGrow", was.children[i]?.style.flexGrow ?? "0"));
  }
  for (const [el, property, from] of moves) el.style[property] = from;
  fresh.getBoundingClientRect(); // Without a layout in between, there is nothing to move from.
  for (const [el, property, , to] of moves) el.style[property] = to;
}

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
  if (kind(next) && kind(next) !== kind(document)) return location.reload();
  dress(next);
  for (const old of document.querySelectorAll("[data-refresh]")) {
    const fresh = next.getElementById(old.id);
    if (!fresh || fresh.isEqualNode(old)) continue;
    const focused = old.contains(document.activeElement) ? document.activeElement.getAttribute("href") : null;
    const scrolled = old.querySelector(".tabs")?.scrollLeft;
    old.replaceWith(fresh);
    if (fresh.id === "waterfall") slide(old, fresh);
    if (scrolled) fresh.querySelector(".tabs").scrollLeft = scrolled;
    if (focused) fresh.querySelector(`[href="${CSS.escape(focused)}"]`)?.focus();
  }
  dress(document);
  cover();
  if (next.body.dataset.result) document.body.dataset.result = next.body.dataset.result;
  // A job can end before its build does.
  const growing = next.getElementById("follow");
  if (follow?.checked && growing) scrollTo(0, document.body.scrollHeight);
  if (!growing) for (const box of [follow, followToo]) if (box) box.parentElement.hidden = true;
  if (!("live" in next.body.dataset)) delete document.body.dataset.live;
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
  if (follow && followToo) {
    followToo.checked = follow.checked; // A reload can restore either.
    follow.addEventListener("change", () => { followToo.checked = follow.checked; });
    followToo.addEventListener("change", () => { follow.checked = followToo.checked; });
  }
  for (const box of [follow, followToo]) if (box) box.parentElement.hidden = false;
}

document.addEventListener("click", async (e) => {
  const button = e.target.closest?.("[data-copy]");
  if (!button || button.dataset.result) return;
  const label = button.getAttribute("aria-label");
  const done = await navigator.clipboard.writeText(button.dataset.copy).then(() => true, () => false);
  button.dataset.result = done ? "copied" : "refused"; // The stylesheet picks the icon.
  button.setAttribute("aria-label", done ? "Copied" : "Couldn’t copy");
  setTimeout(() => {
    button.setAttribute("aria-label", label);
    delete button.dataset.result;
  }, 2000);
});

dress(document);
showTab();
(async () => {
  for (;;) {
    await new Promise((done) => setTimeout(done, document.body.dataset.result ? 2000 : 5000));
    if (!("live" in document.body.dataset)) return;
    if (!document.hidden) await refresh();
  }
})();
