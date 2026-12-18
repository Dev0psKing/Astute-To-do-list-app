import { requestRender, selectBoard } from "./controller";
import { $, $$, ICONS, closeMenus, esc } from "./dom";
import { focusList } from "./boardView";
import { openCardModal, openBoardActivity, openShareModal, openTrash } from "./modals";
import { state } from "./state";
import { exportAll, exportBoard } from "./transfer";

interface Command {
  label: string;
  hint: string;
  icon: string;
  run: () => void | Promise<void>;
}

let paletteOpen = false;
let commands: Command[] = [];
let filteredCommands: Command[] = [];
let activeIndex = 0;
let lastFocused: HTMLElement | null = null;

function palette(): HTMLElement | null {
  return $("#palette-modal");
}

function input(): HTMLInputElement | null {
  return $("#palette-input") as HTMLInputElement | null;
}

function results(): HTMLElement | null {
  return $("#palette-results");
}

function buildCommands(): void {
  const board = state.board;
  const list: Command[] = [];

  list.push({
    label: "New card",
    hint: "Create",
    icon: ICONS.plus,
    run: () => {
      closePalette();
      openCardModal();
    },
  });

  if (board?.can_manage) {
    list.push({
      label: "New list",
      hint: "Create",
      icon: ICONS.list,
      run: () => {
        closePalette();
        state.newListOpen = true;
        requestRender();
      },
    });
  }

  list.push({
    label: "New board",
    hint: "Create",
    icon: ICONS.board,
    run: () => {
      closePalette();
      document.getElementById("new-board-btn")?.click();
    },
  });

  list.push({
    label: "Search cards",
    hint: "Find",
    icon: ICONS.search,
    run: () => {
      closePalette();
      const search = $("#search-input") as HTMLInputElement | null;
      search?.focus();
      search?.select();
    },
  });

  if (board) {
    (["all", "open", "done"] as const).forEach((filter) => {
      list.push({
        label: `Show ${filter} cards`,
        hint: "Filter",
        icon: ICONS.list,
        run: () => {
          closePalette();
          state.filter = filter;
          requestRender();
        },
      });
    });

    (["manual", "priority", "due"] as const).forEach((sort) => {
      list.push({
        label: `Sort by ${sort === "due" ? "due date" : sort}`,
        hint: "Sort",
        icon: ICONS.activity,
        run: () => {
          closePalette();
          state.sort = sort;
          requestRender();
        },
      });
    });

    list.push({
      label: "Board activity",
      hint: "View",
      icon: ICONS.activity,
      run: () => {
        closePalette();
        void openBoardActivity();
      },
    });

    list.push({
      label: "Share board",
      hint: "Access",
      icon: ICONS.users,
      run: () => {
        closePalette();
        openShareModal();
      },
    });

    list.push({
      label: "Export this board",
      hint: "JSON",
      icon: ICONS.download,
      run: () => {
        closePalette();
        if (state.board) void exportBoard(state.board);
      },
    });

    board.lists.forEach((entry) => {
      list.push({
        label: `Jump to ${entry.title}`,
        hint: "List",
        icon: ICONS.list,
        run: () => {
          closePalette();
          focusList(entry.id);
        },
      });
    });
  }

  state.boards.forEach((entry) => {
    if (entry.id === state.activeBoardId) return;
    list.push({
      label: `Go to ${entry.name}`,
      hint: "Board",
      icon: ICONS.board,
      run: async () => {
        closePalette();
        await selectBoard(entry.id);
      },
    });
  });

  list.push(
    {
      label: "Open trash",
      hint: "Restore",
      icon: ICONS.trash,
      run: () => {
        closePalette();
        openTrash();
      },
    },
    {
      label: "Export everything",
      hint: "JSON",
      icon: ICONS.download,
      run: () => {
        closePalette();
        void exportAll();
      },
    },
    {
      label: "Import from JSON",
      hint: "Merge",
      icon: ICONS.upload,
      run: () => {
        closePalette();
        document.getElementById("import-btn")?.click();
      },
    },
    {
      label: "Toggle theme",
      hint: "Appearance",
      icon: ICONS.sun,
      run: () => {
        closePalette();
        document.getElementById("theme-toggle")?.click();
      },
    },
    {
      label: "Security and two-factor",
      hint: "Account",
      icon: ICONS.lock,
      run: () => {
        closePalette();
        window.location.href = "/accounts/2fa/";
      },
    }
  );

  commands = list;
}

function renderCommands(query = ""): void {
  const container = results();
  const inputEl = input();
  if (!container) return;

  const term = query.trim().toLowerCase();
  filteredCommands = commands.filter((command) =>
    `${command.label} ${command.hint}`.toLowerCase().includes(term)
  );

  if (!term) {
    filteredCommands = filteredCommands.slice(0, 18);
  } else {
    filteredCommands = filteredCommands.slice(0, 24);
  }

  if (activeIndex >= filteredCommands.length) activeIndex = 0;
  if (activeIndex < 0) activeIndex = 0;

  if (!filteredCommands.length) {
    container.innerHTML = '<div class="palette-empty">No commands match that.</div>';
  } else {
    container.innerHTML = filteredCommands
      .map(
        (command, index) => `<button class="palette-item ${
          index === activeIndex ? "is-active" : ""
        }" type="button" data-command-index="${index}" id="palette-command-${index}">
          <span class="palette-item-icon">${command.icon}</span>
          <span class="palette-item-label">${esc(command.label)}</span>
          <span class="palette-item-hint">${esc(command.hint)}</span>
        </button>`
      )
      .join("");
  }

  inputEl?.setAttribute("aria-activedescendant", `palette-command-${activeIndex}`);
  container
    .querySelector<HTMLElement>(".palette-item.is-active")
    ?.scrollIntoView({ block: "nearest" });
}

function runCommand(index: number): void {
  const command = filteredCommands[index];
  if (!command) return;
  closePalette();
  void Promise.resolve(command.run());
}

export function isPaletteOpen(): boolean {
  return paletteOpen;
}

export function closePalette(): void {
  const root = palette();
  if (!root || !paletteOpen) return;
  paletteOpen = false;
  root.classList.remove("open");
  root.setAttribute("aria-hidden", "true");
  $("#palette-overlay")?.classList.remove("open");
  window.setTimeout(() => {
    if (!paletteOpen) root.classList.add("hidden");
  }, 160);
  const restoreTo =
    lastFocused && document.contains(lastFocused)
      ? lastFocused
      : ($("#search-input") as HTMLInputElement | null);
  if (restoreTo && restoreTo.getClientRects().length) {
    restoreTo.focus({ preventScroll: true });
  }
  lastFocused = null;
}

export function openPalette(): void {
  const root = palette();
  const inputEl = input();
  if (!root || !inputEl) return;
  if (paletteOpen) {
    inputEl.focus();
    inputEl.select();
    return;
  }

  paletteOpen = true;
  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  closeMenus();
  buildCommands();
  activeIndex = 0;
  inputEl.value = "";
  renderCommands("");

  root.classList.remove("hidden");
  void root.offsetWidth;
  root.classList.add("open");
  root.setAttribute("aria-hidden", "false");
  $("#palette-overlay")?.classList.add("open");

  // The palette fades in via a visibility transition, so the input is
  // still computed-hidden in the opening frame and focus() would be a
  // no-op there. Retry on subsequent frames until it is actually visible.
  const focusInput = (): boolean => {
    if (!paletteOpen || !inputEl.isConnected) return true;
    if (!root.classList.contains("open")) return true;
    const style = window.getComputedStyle(inputEl);
    if (style.visibility === "hidden" || style.display === "none") return false;
    if (!inputEl.getClientRects().length) return false;
    inputEl.focus();
    return document.activeElement === inputEl;
  };
  if (!focusInput()) {
    let attempts = 0;
    const retry = (): void => {
      if (focusInput()) return;
      attempts += 1;
      if (attempts < 20) window.requestAnimationFrame(retry);
    };
    window.requestAnimationFrame(retry);
  }
}

export function togglePalette(): void {
  if (paletteOpen) closePalette();
  else openPalette();
}

export function initPalette(): void {
  const inputEl = input();
  const container = results();
  if (!inputEl || !container) return;

  $("#palette-hint-btn")?.addEventListener("click", togglePalette);
  $("#palette-overlay")?.addEventListener("click", closePalette);

  // Capture phase: Escape must close the palette even if focus has not yet
  // reached (or has moved away from) the palette input, where another
  // control's handler could otherwise consume the key first.
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || !paletteOpen) return;
      event.preventDefault();
      event.stopPropagation();
      closePalette();
    },
    true
  );

  inputEl.addEventListener("input", () => {
    activeIndex = 0;
    renderCommands(inputEl.value);
  });

  inputEl.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      activeIndex = filteredCommands.length ? (activeIndex + 1) % filteredCommands.length : 0;
      renderCommands(inputEl.value);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      activeIndex = filteredCommands.length
        ? (activeIndex - 1 + filteredCommands.length) % filteredCommands.length
        : 0;
      renderCommands(inputEl.value);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      runCommand(activeIndex);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      closePalette();
    }
  });

  container.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-command-index]");
    if (!button?.dataset.commandIndex) return;
    runCommand(Number(button.dataset.commandIndex));
  });

  container.addEventListener("pointermove", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-command-index]");
    if (!button?.dataset.commandIndex) return;
    const index = Number(button.dataset.commandIndex);
    if (index === activeIndex) return;
    activeIndex = index;
    $$<HTMLElement>(".palette-item", container).forEach((row, rowIndex) => {
      row.classList.toggle("is-active", rowIndex === activeIndex);
    });
  });
}
