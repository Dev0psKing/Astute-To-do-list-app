import { $, openModal, showError, toast } from "./dom";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

type Platform = "ios" | "android" | "other";

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installNotified = false;
let appInstalled = false;

function detectPlatform(): Platform {
  const ua = navigator.userAgent || "";
  const nav = navigator as Navigator & { platform?: string; maxTouchPoints?: number };
  const isIpad = /iPad/i.test(ua) || (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
  if (/iPhone|iPad|iPod/i.test(ua) || isIpad) return "ios";
  if (/Android/i.test(ua)) return "android";
  return "other";
}

function isStandalone(): boolean {
  const nav = navigator as Navigator & { standalone?: boolean };
  const matchesDisplay = window.matchMedia?.("(display-mode: standalone)").matches ?? false;
  return matchesDisplay || nav.standalone === true;
}

function notifyInstalled(): void {
  if (installNotified) return;
  installNotified = true;
  toast(t("Astute was installed."));
}

function syncInstallUi(): void {
  const modal = document.getElementById("install-modal");
  if (!modal) return;
  const nativeButton = document.getElementById("install-native-btn");
  const status = document.getElementById("install-status");
  const installed = appInstalled || isStandalone();

  if (status) {
    if (installed) {
      status.textContent = t("Astute is already installed on this device.");
      status.classList.remove("hidden");
    } else {
      status.textContent = "";
      status.classList.add("hidden");
    }
  }
  if (nativeButton) {
    nativeButton.classList.toggle("hidden", installed || !deferredPrompt);
  }

  const platform = detectPlatform();
  modal.querySelectorAll<HTMLElement>("[data-install-platform]").forEach((section) => {
    const current = section.dataset.installPlatform === platform;
    section.classList.toggle("is-current", current);
    section.querySelector<HTMLElement>("[data-install-badge]")?.classList.toggle("hidden", !current);
  });
  modal.dataset.platform = platform;
}

async function runInstallPrompt(): Promise<void> {
  const promptEvent = deferredPrompt;
  if (!promptEvent) return;
  deferredPrompt = null;
  installNotified = false;
  try {
    await Promise.resolve(promptEvent.prompt());
    const choice = await promptEvent.userChoice;
    if (choice.outcome === "accepted") notifyInstalled();
  } catch (error: unknown) {
    showError(error, "installing Astute");
  }
  syncInstallUi();
}

export function initInstallGuide(): void {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    syncInstallUi();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    appInstalled = true;
    installNotified = false;
    notifyInstalled();
    syncInstallUi();
  });

  $("#install-guide-btn")?.addEventListener("click", () => {
    syncInstallUi();
    openModal("install-modal");
  });
  $("#install-native-btn")?.addEventListener("click", () => {
    void runInstallPrompt();
  });
  syncInstallUi();
}
