import { api } from "./api";
import { $, closeMenus, showError, trapFocus } from "./dom";

type TourAction = "skip" | "back" | "next";

interface TourStep {
  title: string;
  selectors: string[];
  body: (target: HTMLElement | null) => string;
}

const TOUR_ID = "onboarding-tour";

let tourOpen = false;
let stepIndex = 0;
let previousFocus: HTMLElement | null = null;
let closeTimer: number | undefined;
let keysBound = false;
let repositionBound = false;

function isVisible(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  if (el.classList.contains("hidden")) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return false;
  if (rect.bottom <= 0 || rect.right <= 0) return false;
  if (rect.top >= window.innerHeight || rect.left >= window.innerWidth) return false;
  const style = window.getComputedStyle(el);
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function firstVisible(selectors: string[], skip?: (el: HTMLElement) => boolean): HTMLElement | null {
  for (const selector of selectors) {
    const candidates = Array.from(document.querySelectorAll<HTMLElement>(selector));
    const match = candidates.find((el) => isVisible(el) && !(skip?.(el) ?? false));
    if (match) return match;
  }
  return null;
}

const STEPS: TourStep[] = [
  {
    title: "Create a board",
    selectors: ["#new-board-btn", "#bottomnav-boards", "#mobile-menu-btn"],
    body: (target) => {
      if (target?.id === "bottomnav-boards") {
        return t("Open Boards, then tap New board to start a board for a project or plan.");
      }
      if (target?.id === "mobile-menu-btn") {
        return t("Open the menu, then tap New board to start a board for a project or plan.");
      }
      return t("Tap New board in the sidebar to start a board for a project or plan.");
    },
  },
  {
    title: "Add a task",
    selectors: ["#new-card-btn", "#bottomnav-add", "#column-add-task", ".quick-add-btn"],
    body: (target) =>
      target && ["bottomnav-add", "column-add-task"].includes(target.id)
        ? t("Tap + to add a task. Give it a title and due date; you can add details later.")
        : t("Tap New Task to add a task. Give it a title and due date; you can add details later."),
  },
  {
    title: "Move or finish a task",
    selectors: ['[data-tour-step="finish-task"]', ".card-check", ".card"],
    body: () => t("Tap the circle to mark a task done, or drag the card into Done."),
  },
];

function stepTarget(step: TourStep): HTMLElement | null {
  if (step === STEPS[2]) {
    const checks = Array.from(
      document.querySelectorAll<HTMLElement>('[data-tour-step="finish-task"], .card-check')
    );
    const openCheck = checks.find((el) => isVisible(el) && el.getAttribute("aria-pressed") !== "true");
    if (openCheck) return openCheck;
    const anyCheck = checks.find((el) => isVisible(el));
    if (anyCheck) return anyCheck;
    return firstVisible([".card"]);
  }
  return firstVisible(step.selectors);
}

function ensureRoot(): HTMLElement | null {
  let root = document.getElementById(TOUR_ID);
  if (root) return root;
  root = document.createElement("div");
  root.id = TOUR_ID;
  root.className = "onboarding-tour hidden";
  root.innerHTML = `
    <div class="onboarding-tour-spotlight" aria-hidden="true"></div>
    <div class="onboarding-tour-card" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
      <div class="tour-top">
        <span class="tour-count" id="tour-count"></span>
        <button class="tour-skip" type="button" data-tour-action="skip"></button>
      </div>
      <div class="tour-dots" aria-hidden="true"></div>
      <h2 class="tour-title" id="tour-title"></h2>
      <p class="tour-body" id="tour-body"></p>
      <div class="tour-actions">
        <button class="btn btn-line tour-back" type="button" data-tour-action="back"></button>
        <button class="btn btn-primary tour-next" type="button" data-tour-action="next"></button>
      </div>
    </div>`;
  document.body.appendChild(root);

  root.addEventListener("click", (event) => {
    const button = (event.target as Element | null)?.closest<HTMLButtonElement>("[data-tour-action]");
    if (!button) return;
    const action = button.dataset.tourAction as TourAction | undefined;
    if (action === "skip") {
      closeTour();
    } else if (action === "back") {
      showStep(stepIndex - 1);
    } else if (action === "next") {
      if (stepIndex >= STEPS.length - 1) closeTour();
      else showStep(stepIndex + 1);
    }
  });
  return root;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function positionTour(root: HTMLElement, target: HTMLElement | null): void {
  const spotlight = root.querySelector<HTMLElement>(".onboarding-tour-spotlight");
  const card = root.querySelector<HTMLElement>(".onboarding-tour-card");
  if (!spotlight || !card) return;

  const margin = 12;
  const gap = 14;
  const cardWidth = card.offsetWidth;
  const cardHeight = card.offsetHeight;

  if (!target || !isVisible(target)) {
    spotlight.classList.add("hidden");
    card.style.left = `${Math.max(margin, (window.innerWidth - cardWidth) / 2)}px`;
    card.style.top = `${Math.max(margin, (window.innerHeight - cardHeight) / 2)}px`;
    return;
  }

  const rect = target.getBoundingClientRect();
  const pad = 6;
  const left = Math.max(0, rect.left - pad);
  const top = Math.max(0, rect.top - pad);
  const width = Math.min(window.innerWidth - left, rect.width + pad * 2);
  const height = Math.min(window.innerHeight - top, rect.height + pad * 2);
  spotlight.classList.remove("hidden");
  spotlight.style.left = `${left}px`;
  spotlight.style.top = `${top}px`;
  spotlight.style.width = `${width}px`;
  spotlight.style.height = `${height}px`;

  let cardLeft = rect.left + rect.width / 2 - cardWidth / 2;
  cardLeft = clamp(cardLeft, margin, window.innerWidth - cardWidth - margin);
  let cardTop = rect.bottom + gap + pad;
  if (cardTop + cardHeight > window.innerHeight - margin) {
    cardTop = rect.top - gap - pad - cardHeight;
  }
  if (cardTop < margin) {
    cardTop = clamp(rect.bottom + gap, margin, window.innerHeight - cardHeight - margin);
  }
  card.style.left = `${cardLeft}px`;
  card.style.top = `${cardTop}px`;
}

function updateReposition(): void {
  if (!tourOpen) return;
  const root = document.getElementById(TOUR_ID);
  if (!root) return;
  const step = STEPS[stepIndex];
  positionTour(root, step ? stepTarget(step) : null);
}

function renderStep(root: HTMLElement): void {
  const step = STEPS[stepIndex];
  if (!step) return;
  const target = stepTarget(step);

  const count = root.querySelector<HTMLElement>(".tour-count");
  const skip = root.querySelector<HTMLButtonElement>(".tour-skip");
  const dots = root.querySelector<HTMLElement>(".tour-dots");
  const title = root.querySelector<HTMLElement>(".tour-title");
  const body = root.querySelector<HTMLElement>(".tour-body");
  const back = root.querySelector<HTMLButtonElement>(".tour-back");
  const next = root.querySelector<HTMLButtonElement>(".tour-next");

  if (count) count.textContent = t("Step {current} of {total}", { current: stepIndex + 1, total: STEPS.length });
  if (skip) {
    skip.textContent = t("Skip tour");
    skip.classList.toggle("hidden", stepIndex === STEPS.length - 1);
  }
  if (dots) {
    dots.innerHTML = STEPS.map(
      (_, index) => `<span class="tour-dot${index === stepIndex ? " is-active" : ""}"></span>`
    ).join("");
  }
  if (title) title.textContent = t(step.title);
  if (body) body.textContent = step.body(target);
  if (back) {
    back.textContent = t("Back");
    back.classList.toggle("hidden", stepIndex === 0);
  }
  if (next) next.textContent = stepIndex === STEPS.length - 1 ? t("Done") : t("Next");

  root.dataset.step = String(stepIndex + 1);
  target?.scrollIntoView({ block: "nearest", inline: "center" });
  positionTour(root, target);
  next?.focus({ preventScroll: true });
}

function showStep(index: number): void {
  const root = document.getElementById(TOUR_ID);
  if (!root) return;
  stepIndex = Math.max(0, Math.min(STEPS.length - 1, index));
  renderStep(root);
}

function finish(onDone?: () => void): void {
  const root = ensureRoot();
  if (!root) return;
  root.classList.remove("is-open");
  window.clearTimeout(closeTimer);
  closeTimer = window.setTimeout(() => {
    if (!tourOpen) root.classList.add("hidden");
  }, 180);
  document.documentElement.classList.remove("tour-active");
  const origin = previousFocus;
  previousFocus = null;
  if (origin && document.contains(origin) && isVisible(origin)) {
    origin.focus({ preventScroll: true });
  } else {
    ($("#board-title") as HTMLElement | null)?.focus({ preventScroll: true });
  }
  onDone?.();
}

function closeTour(): void {
  if (!tourOpen) return;
  tourOpen = false;
  finish();
  void api
    .updateOnboarding({ tour_completed: true })
    .catch((error: unknown) => showError(error, "saving tour progress"));
}

function bindKeys(): void {
  if (keysBound) return;
  keysBound = true;
  document.addEventListener(
    "keydown",
    (event) => {
      if (!tourOpen) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeTour();
        return;
      }
      if (event.key === "Tab") {
        const card = document.querySelector<HTMLElement>(".onboarding-tour-card");
        if (card) trapFocus(event, card);
      }
    },
    true
  );
  if (!repositionBound) {
    repositionBound = true;
    window.addEventListener("resize", updateReposition, { passive: true });
    window.addEventListener("scroll", updateReposition, { passive: true, capture: true });
  }
}

export function isOnboardingTourOpen(): boolean {
  return tourOpen;
}

export function startOnboardingTour(): void {
  if (tourOpen) return;
  const root = ensureRoot();
  if (!root) return;
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) {
    previousFocus =
      active.closest("details")?.querySelector<HTMLElement>("summary") ?? active;
  } else {
    previousFocus = null;
  }
  closeMenus();
  tourOpen = true;
  stepIndex = 0;
  document.documentElement.classList.add("tour-active");
  bindKeys();
  window.clearTimeout(closeTimer);
  root.classList.remove("hidden");
  void root.offsetWidth;
  root.classList.add("is-open");
  renderStep(root);
  window.requestAnimationFrame(updateReposition);
}

export function initOnboarding(): void {
  bindKeys();
  document.getElementById("onboarding-tour-btn")?.addEventListener("click", () => {
    startOnboardingTour();
  });
}

export function maybeStartOnboardingTour(): void {
  const app = $("#app");
  if (app?.dataset.onboardingShowTour !== "1") return;
  window.requestAnimationFrame(() => startOnboardingTour());
}
