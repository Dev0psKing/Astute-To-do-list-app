// ---------------------------------------------------------------------------
// Resilience preferences: low-data mode, language and shared-device mode.
// ---------------------------------------------------------------------------

import { api } from "./api";
import { $, openModal, showError, toast } from "./dom";
import {
  anyFeatureOn,
  featureOn,
  setLowDataMode,
} from "./flags";
import {
  clearOfflineData,
  clearSnapshot,
  pendingOfflineUpdates,
  setSharedDevicePreference,
} from "./offline";
import { UpdatePreferencesPayload, UserPreferences } from "./types";

let currentPreferences: UserPreferences | null = null;
let preferencesBound = false;

function preferencesAllowed(): boolean {
  return anyFeatureOn("low_data", "i18n", "offline");
}

function applyLanguage(language: string): void {
  if (!language) return;
  document.documentElement.lang = language;
}

export function applyPreferences(preferences: UserPreferences): void {
  currentPreferences = preferences;
  if (featureOn("low_data")) {
    setLowDataMode(Boolean(preferences.data_saver));
  }
  setSharedDevicePreference(Boolean(preferences.shared_device));
  applyLanguage(preferences.language || "en");
}

function setPreferencesError(message: string): void {
  const region = $("#preferences-error");
  if (!region) return;
  region.textContent = message;
  region.classList.toggle("hidden", !message);
}

function renderPreferencesModal(preferences: UserPreferences): void {
  const body = $("#preferences-modal-body");
  if (!body) return;
  const languages = preferences.languages?.length
    ? preferences.languages
    : [{ code: "en", name: "English" }];
  const pending = pendingOfflineUpdates();

  body.innerHTML = tHTML`
    <p class="modal-lead">Tune Astute for slower connections, smaller devices or shared computers.</p>
    <p class="form-error hidden" id="preferences-error" role="alert" aria-live="assertive"></p>
    <form id="preferences-form" class="preferences-form">
      ${
        featureOn("low_data")
          ? tHTML`<label class="preference-row" for="pref-data-saver">
               <span class="preference-copy">
                 <strong>Low-data mode</strong>
                 <span>Slows background sync and pauses live stats and notification polling.</span>
               </span>
               <input type="checkbox" id="pref-data-saver" name="data_saver" ${
                 preferences.data_saver ? "checked" : ""
               } />
             </label>`
          : ""
      }
      ${
        featureOn("offline")
          ? tHTML`<label class="preference-row" for="pref-shared-device">
               <span class="preference-copy">
                 <strong>Shared device</strong>
                 <span>Do not keep boards or pending changes on this device after you leave.</span>
               </span>
               <input type="checkbox" id="pref-shared-device" name="shared_device" ${
                 preferences.shared_device ? "checked" : ""
               } />
             </label>`
          : ""
      }
      ${
        featureOn("i18n")
          ? tHTML`<div class="preference-row preference-select-row">
               <label class="preference-copy" for="pref-language">
                 <strong>Language</strong>
                 <span>Applies to your account and updates the interface right away.</span>
               </label>
               <select id="pref-language" name="language" class="field-control">
                 ${languages
                   .map(
                     (language) =>
                       tHTML`<option value="${language.code}" ${
                         language.code === preferences.language ? "selected" : ""
                       }>${language.name}</option>`
                   )
                   .join("")}
               </select>
             </div>`
          : ""
      }
      ${
        preferences.plan.code === "pro"
          ? tHTML`<div class="preference-row preference-select-row">
               <label class="preference-copy" for="pref-trash-retention">
                 <strong>Trash retention</strong>
                 <span>Choose how long deleted cards and lists stay recoverable.</span>
               </label>
               <select id="pref-trash-retention" name="trash_retention_days" class="field-control">
                 ${preferences.plan.pro_trash_retention_options
                   .map(
                     (days) =>
                       tHTML`<option value="${days}" ${
                         days === preferences.plan.trash_retention_days ? "selected" : ""
                       }>${t("{count} days", { count: days })}</option>`
                   )
                   .join("")}
               </select>
             </div>`
          : tHTML`<div class="preference-row">
               <span class="preference-copy">
                 <strong>Trash retention</strong>
                 <span>Standard keeps deleted cards and lists for 14 days.</span>
               </span>
               <a class="btn-text" href="/plans/">View plans</a>
             </div>`
      }
      ${
        featureOn("offline")
          ? tHTML`<div class="preference-row preference-offline-row">
               <span class="preference-copy">
                 <strong>Offline data on this device</strong>
                 <span id="offline-pending-note">${
                   pending === 1
                     ? t("{count} change is waiting to sync.", { count: pending })
                     : pending > 1
                       ? t("{count} changes are waiting to sync.", { count: pending })
                       : t("No changes are waiting to sync.")
                 }</span>
               </span>
               <button type="button" class="btn btn-line btn-sm" id="clear-offline-data-btn">Clear offline data</button>
             </div>`
          : ""
      }
      <div class="dialog-actions">
        <button type="button" class="btn btn-line" data-close-modal>Cancel</button>
        <button type="submit" class="btn btn-primary" id="preferences-save-btn">Save preferences</button>
      </div>
    </form>`;

  const form = body.querySelector<HTMLFormElement>("#preferences-form");
  form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const payload: UpdatePreferencesPayload = {};
    const dataSaver = form.querySelector<HTMLInputElement>("#pref-data-saver");
    if (dataSaver) payload.data_saver = dataSaver.checked;
    const shared = form.querySelector<HTMLInputElement>("#pref-shared-device");
    if (shared) payload.shared_device = shared.checked;
    const language = form.querySelector<HTMLSelectElement>("#pref-language");
    if (language) payload.language = language.value;
    const trashRetention = form.querySelector<HTMLSelectElement>(
      "#pref-trash-retention"
    );
    if (trashRetention) payload.trash_retention_days = Number(trashRetention.value);
    if (!Object.keys(payload).length) {
      setPreferencesError(t("Nothing to update."));
      return;
    }
    setPreferencesError("");
    const previousLanguage = currentPreferences?.language ?? document.documentElement.lang;
    const submit = form.querySelector<HTMLButtonElement>("#preferences-save-btn");
    if (submit) submit.disabled = true;
    api
      .updatePreferences(payload)
      .then(({ preferences: updated }) => {
        applyPreferences(updated);
        if (updated.language && updated.language !== previousLanguage) {
          window.location.reload();
          return;
        }
        renderPreferencesModal(updated);
        toast(t("Preferences saved"));
      })
      .catch((error: unknown) => {
        const message =
          error instanceof Error && error.message
            ? error.message
            : t("Could not save preferences.");
        const region = $("#preferences-error");
        const submitButton = $("#preferences-save-btn") as HTMLButtonElement | null;
        if (submitButton) submitButton.disabled = false;
        if (region) {
          region.textContent = message;
          region.classList.remove("hidden");
        } else {
          showError(error);
        }
      });
  });

  body
    .querySelector<HTMLButtonElement>("#clear-offline-data-btn")
    ?.addEventListener("click", () => {
      const cleared = clearOfflineData() && clearSnapshot();
      setPreferencesError("");
      renderPreferencesModal(currentPreferences ?? preferences);
      if (cleared) {
        toast(t("Offline data cleared"));
      } else {
        setPreferencesError(t("Some saved data could not be removed from this browser."));
      }
    });
}

export function openPreferencesModal(): void {
  // The account menu that triggered this must not stay open behind the modal.
  document.querySelector(".user-menu")?.removeAttribute("open");
  if (!preferencesAllowed()) return;
  const body = $("#preferences-modal-body");
  if (!body) return;
  const modal = $("#preferences-modal");
  if (!modal) return;
  const alreadyOpen = modal.classList.contains("open");
  if (!alreadyOpen) {
    body.innerHTML = tHTML`<p class="modal-lead">Loading preferences…</p>`;
    openModal("preferences-modal");
  }
  if (currentPreferences && !alreadyOpen) {
    renderPreferencesModal(currentPreferences);
  }
  api
    .getPreferences()
    .then(({ preferences }) => {
      currentPreferences = preferences;
      if (modal.classList.contains("open")) renderPreferencesModal(preferences);
    })
    .catch((error: unknown) => {
      if (!modal.classList.contains("open")) return;
      body.innerHTML = tHTML`<div class="empty-state"><strong>Could not load preferences</strong>${error instanceof Error ? error.message : t("Please try again.")}</div>`;
    });
}

export function initPreferences(): void {
  if (preferencesBound) return;
  preferencesBound = true;
  $("#preferences-btn")?.addEventListener("click", () => {
    openPreferencesModal();
  });
}

export async function loadPreferencesBeforeBootstrap(): Promise<void> {
  if (!preferencesAllowed()) return;
  try {
    const { preferences } = await api.getPreferences();
    applyPreferences(preferences);
  } catch {
    // Offline or flag disabled: continue booting with saved device switches.
  }
}
