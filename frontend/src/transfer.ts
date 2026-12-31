import { api } from "./api";
import { refresh } from "./controller";
import { $, confirmAction, downloadJSON, showError, toast } from "./dom";
import { Board } from "./types";

interface ExportList {
  title?: string;
  items?: unknown[];
}

interface ExportBoard {
  id?: string;
  name?: string;
  lists?: ExportList[];
}

interface ExportPayload {
  version?: number;
  application?: string;
  exported_at?: string;
  boards?: ExportBoard[];
  lists?: ExportList[];
  [key: string]: unknown;
}

function filenameFor(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  const day = new Date().toISOString().slice(0, 10);
  return `astute-${slug || "board"}-${day}.json`;
}

function payloadCounts(payload: ExportPayload): { boards: number; lists: number } {
  if (Array.isArray(payload.boards) && payload.boards.length > 0) {
    return {
      boards: payload.boards.length,
      lists: payload.boards.reduce(
        (total, board) => total + (Array.isArray(board.lists) ? board.lists.length : 0),
        0
      ),
    };
  }
  return { boards: 0, lists: Array.isArray(payload.lists) ? payload.lists.length : 0 };
}

export async function exportAll(): Promise<void> {
  try {
    const data = (await api.exportData()) as ExportPayload;
    downloadJSON(data, tHTML`astute-export-${new Date().toISOString().slice(0, 10)}.json`);
    toast("Exported every board as JSON");
  } catch (error) {
    showError(error);
  }
}

export async function exportBoard(board: Board): Promise<void> {
  try {
    const data = (await api.exportData()) as ExportPayload;
    const found = data.boards?.find((entry) => entry.id === board.id);
    if (!found) {
      toast("That board could not be found in the export.", undefined, true);
      return;
    }
    const payload = {
      version: 2,
      application: data.application || "Astute Todo-List",
      exported_at: new Date().toISOString(),
      boards: [found],
      lists: found.lists ?? [],
    };
    downloadJSON(payload, filenameFor(board.name));
    toast(tHTML`Exported "${board.name}"`);
  } catch (error) {
    showError(error);
  }
}

export async function importPayload(payload: unknown): Promise<void> {
  const result = await api.importData(payload);
  await refresh();
  const labels = result.imported_labels ?? 0;
  toast(
    tHTML`Imported ${result.imported_lists} ${
      result.imported_lists === 1 ? "list" : "lists"
    }, ${result.imported_items} ${
      result.imported_items === 1 ? "card" : "cards"
    }${labels ? tHTML` and ${labels} ${labels === 1 ? "label" : "labels"}` : ""}`
  );
}

export async function importFile(file: File): Promise<void> {
  let payload: ExportPayload;
  try {
    payload = JSON.parse(await file.text()) as ExportPayload;
  } catch {
    toast("That file is not valid JSON.", undefined, true);
    return;
  }
  if (!payload || typeof payload !== "object") {
    toast("That file does not look like an Astute export.", undefined, true);
    return;
  }

  const counts = payloadCounts(payload);
  if (counts.lists === 0) {
    toast("No lists were found in that file.", undefined, true);
    return;
  }

  const ok = await confirmAction({
    title: "Import this file?",
    message: tHTML`This adds ${counts.lists} ${
      counts.lists === 1 ? "list" : "lists"
    }${
      counts.boards ? tHTML` across ${counts.boards} ${counts.boards === 1 ? "board" : "boards"}` : ""
    } to your workspace. Existing boards stay untouched.`,
    confirmLabel: "Import",
    danger: false,
  });
  if (!ok) return;

  try {
    await importPayload(payload);
  } catch (error) {
    showError(error);
  }
}

export function initTransfer(): void {
  $("#export-btn")?.addEventListener("click", () => void exportAll());

  const fileInput = $("#import-file") as HTMLInputElement | null;
  $("#import-btn")?.addEventListener("click", () => fileInput?.click());
  fileInput?.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (file) void importFile(file);
  });
}
