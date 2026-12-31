import { api } from "./api";
import { requestRender, selectBoard } from "./controller";
import { $, esc } from "./dom";
import { openCard } from "./drawer";
import { state } from "./state";
import { SearchResult } from "./types";

let resultsEl: HTMLElement | null = null;
let inputEl: HTMLInputElement | null = null;
let currentResults: SearchResult[] = [];
let activeIndex = -1;
let searchSeq = 0;
let searchTimer: number | undefined;

function hideResults(): void {
  resultsEl?.classList.add("hidden");
  if (resultsEl) resultsEl.innerHTML = "";
  currentResults = [];
  activeIndex = -1;
  inputEl?.setAttribute("aria-expanded", "false");
}

function mobileSearchOpen(): boolean {
  return document.querySelector(".topbar")?.classList.contains("search-open") ?? false;
}

export function closeSearch(): void {
  const topbar = document.querySelector(".topbar");
  topbar?.classList.remove("search-open");
  $("#mobile-search-btn")?.setAttribute("aria-expanded", "false");
  const hadQuery = !!inputEl?.value || !!state.query;
  if (inputEl) {
    inputEl.value = "";
    inputEl.blur();
  }
  state.query = "";
  searchSeq += 1;
  window.clearTimeout(searchTimer);
  hideResults();
  if (hadQuery) requestRender();
}

function highlight(index: number): void {
  if (!resultsEl || !currentResults.length) return;
  activeIndex = (index + currentResults.length) % currentResults.length;
  Array.from(resultsEl.querySelectorAll<HTMLElement>(".search-result")).forEach((row, rowIndex) => {
    row.classList.toggle("is-active", rowIndex === activeIndex);
  });
}

function showResults(results: SearchResult[]): void {
  if (!resultsEl) return;
  currentResults = results;
  activeIndex = -1;

  if (!results.length) {
    resultsEl.innerHTML = '<div class="search-empty">No cards match that search.</div>';
  } else {
    resultsEl.innerHTML = results
      .map(
        (result, index) => tHTML`<button class="search-result" type="button" data-result-index="${index}">
          <span class="search-result-text ${result.item.is_done ? "is-done" : ""}">${esc(
            result.item.text
          )}</span>
          <span class="search-result-meta">${esc(result.board_name)} · ${esc(
            result.list_title
          )}${result.item.is_done ? " · done" : ""}</span>
        </button>`
      )
      .join("");
  }

  resultsEl.classList.remove("hidden");
  inputEl?.setAttribute("aria-expanded", "true");
}

async function runSearch(query: string): Promise<void> {
  const seq = ++searchSeq;
  try {
    const data = await api.search(query);
    if (seq !== searchSeq) return;
    if ((inputEl?.value || "").trim() !== query) return;
    showResults(data.results);
  } catch {
    if (seq === searchSeq) {
      currentResults = [];
      if (resultsEl) {
        resultsEl.innerHTML = '<div class="search-empty">Search is unavailable right now.</div>';
        resultsEl.classList.remove("hidden");
      }
    }
  }
}

async function openResult(result: SearchResult): Promise<void> {
  const targetId = result.item.parent_id || result.item.id;
  document.querySelector(".topbar")?.classList.remove("search-open");
  $("#mobile-search-btn")?.setAttribute("aria-expanded", "false");
  hideResults();
  if (inputEl) {
    inputEl.value = "";
    inputEl.blur();
  }
  state.query = "";
  requestRender();

  if (result.board_id !== state.activeBoardId) {
    await selectBoard(result.board_id);
  }
  state.flashItemId = targetId;
  requestRender();
  openCard(targetId);
}

export function initSearch(): void {
  inputEl = $("#search-input") as HTMLInputElement | null;
  resultsEl = $("#search-results");
  if (!inputEl || !resultsEl) return;

  inputEl.setAttribute("aria-expanded", "false");
  inputEl.setAttribute("role", "combobox");
  inputEl.setAttribute("aria-controls", "search-results");
  inputEl.setAttribute("aria-autocomplete", "list");

  inputEl.addEventListener("input", () => {
    const query = inputEl?.value || "";
    state.query = query;
    requestRender();
    window.clearTimeout(searchTimer);

    const trimmed = query.trim();
    if (!trimmed) {
      searchSeq += 1;
      hideResults();
      return;
    }
    searchTimer = window.setTimeout(() => void runSearch(trimmed), 220);
  });

  inputEl.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (mobileSearchOpen()) {
        closeSearch();
        return;
      }
      inputEl!.value = "";
      state.query = "";
      searchSeq += 1;
      hideResults();
      requestRender();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      highlight(activeIndex + 1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      highlight(activeIndex - 1);
      return;
    }
    if (event.key === "Enter") {
      if (resultsEl?.classList.contains("hidden")) return;
      const result = currentResults[activeIndex] ?? currentResults[0];
      if (result) {
        event.preventDefault();
        void openResult(result);
      }
    }
  });

  resultsEl.addEventListener("mousedown", (event) => {
    // Keep focus on the input while a result is clicked.
    if ((event.target as HTMLElement).closest(".search-result")) event.preventDefault();
  });

  resultsEl.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-result-index]");
    if (!button?.dataset.resultIndex) return;
    const result = currentResults[Number(button.dataset.resultIndex)];
    if (result) void openResult(result);
  });

  const mobileSearchBtn = $("#mobile-search-btn");
  const searchCancelBtn = $("#search-cancel-btn");
  mobileSearchBtn?.addEventListener("click", () => {
    const topbar = document.querySelector(".topbar");
    if (!topbar || !inputEl) return;
    $("#sidebar")?.classList.remove("open");
    $("#sidebar-backdrop")?.classList.remove("show");
    $("#mobile-menu-btn")?.setAttribute("aria-expanded", "false");
    topbar.classList.add("search-open");
    mobileSearchBtn.setAttribute("aria-expanded", "true");
    window.requestAnimationFrame(() => inputEl?.focus());
  });
  searchCancelBtn?.addEventListener("click", () => closeSearch());

  document.addEventListener("click", (event) => {
    const target = event.target as Node;
    if (target instanceof Element && target.closest("#mobile-search-btn, #bottomnav-search")) return;
    if ($("#search-wrap")?.contains(target)) return;
    hideResults();
    if (mobileSearchOpen()) closeSearch();
  });
}
