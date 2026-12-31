"use strict";

document.documentElement.classList.add("js");
const root = document.documentElement.dataset.root || "";
const toggle = document.getElementById("theme-toggle");
const preferred = window.matchMedia("(prefers-color-scheme: dark)");

function getTheme() {
  try {
    const saved = localStorage.getItem("logdrishti-docs-theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Storage is optional; the browser's color preference remains usable.
  }
  return preferred.matches ? "dark" : "light";
}

function setTheme(theme, persist = false) {
  document.documentElement.dataset.theme = theme;
  toggle.textContent = theme === "dark" ? "☀" : "☾";
  toggle.setAttribute("aria-label", theme === "dark" ? "Use light theme" : "Use dark theme");
  if (persist) {
    try {
      localStorage.setItem("logdrishti-docs-theme", theme);
    } catch {
      // Browser storage may be blocked.
    }
  }
}

setTheme(getTheme());
toggle.addEventListener("click", () => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark", true));

const menu = document.getElementById("menu-button");
const sidebar = document.getElementById("sidebar");
menu.addEventListener("click", () => {
  const open = sidebar.classList.toggle("open");
  menu.setAttribute("aria-expanded", String(open));
});

for (const table of document.querySelectorAll("article table")) {
  const wrap = document.createElement("div");
  wrap.className = "table-wrap";
  table.before(wrap);
  wrap.append(table);
}
for (const pre of document.querySelectorAll("article pre")) {
  const code = pre.querySelector("code");
  if (!code) continue;
  const wrap = document.createElement("div");
  wrap.className = "code-wrap";
  pre.before(wrap);
  wrap.append(pre);
  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "copy-button";
  copy.textContent = "Copy";
  copy.setAttribute("aria-label", "Copy code block");
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(code.textContent);
      copy.textContent = "Copied";
    } catch {
      copy.textContent = "Select to copy";
    }
    setTimeout(() => { copy.textContent = "Copy"; }, 1600);
  });
  wrap.prepend(copy);
}

const input = document.getElementById("doc-search");
const results = document.getElementById("search-results");
function closeSearch() {
  results.hidden = true;
  input.setAttribute("aria-expanded", "false");
}
function search() {
  const terms = input.value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  results.replaceChildren();
  if (!terms.length) return closeSearch();
  const ranked = (window.logDrishtiDocsIndex || []).map((page) => {
    const title = (page.title + " " + page.group).toLowerCase();
    const summary = page.summary.toLowerCase();
    const text = page.text.toLowerCase();
    const score = terms.reduce((total, word) => {
      if (total < 0) return total;
      const match = (title.includes(word) ? 12 : 0) + (summary.includes(word) ? 5 : 0) + (text.includes(word) ? 1 : 0);
      return match ? total + match : -1;
    }, 0);
    return { page, score };
  }).filter(({ score }) => score > 0).sort((a,b) => b.score-a.score).slice(0,8);
  for (const { page } of ranked) {
    const link = document.createElement("a");
    link.href = root + page.route;
    const title = document.createElement("strong");
    title.textContent = page.title;
    const summary = document.createElement("small");
    summary.textContent = page.summary;
    link.append(title, summary);
    results.append(link);
  }
  if (!ranked.length) {
    const empty = document.createElement("p");
    empty.textContent = "No matching documentation.";
    results.append(empty);
  }
  results.hidden = false;
  input.setAttribute("aria-expanded", "true");
}
input.addEventListener("input", search);
input.addEventListener("focus", search);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeSearch();
  if (event.key === "/" && !event.ctrlKey && !event.metaKey && !["INPUT","TEXTAREA"].includes(document.activeElement.tagName)) {
    event.preventDefault();
    input.focus();
  }
  if (event.key === "ArrowDown" && document.activeElement === input && !results.hidden) {
    const first = results.querySelector("a");
    if (first) { event.preventDefault(); first.focus(); }
  }
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".search")) closeSearch();
});
