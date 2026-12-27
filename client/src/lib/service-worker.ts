// Enregistre le service worker et garde l'application a jour sans action de l'utilisateur.
//
// Le navigateur ne verifie sw.js qu'a la navigation (au mieux toutes les 24 h pour un onglet
// reste ouvert): on force donc la verification au retour sur l'onglet, au retour du reseau et
// toutes les 30 minutes. Quand une nouvelle version prend la main, l'onglet se recharge seul,
// sauf si l'utilisateur est en train de saisir du texte (rechargement differe).

const CHECK_EVERY_MS = 30 * 60 * 1000;
const RELOAD_GUARD_KEY = "hemip:sw-reload-at";
const RELOAD_MIN_GAP_MS = 15_000;
const NON_TEXT_INPUTS = new Set(["button", "submit", "reset", "checkbox", "radio", "range", "file", "image", "color"]);

let started = false;

function isTyping() {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement)) return false;
  if (el.isContentEditable || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true;
  return el instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(el.type);
}

function reloadOnce() {
  // Garde-fou: jamais deux rechargements automatiques a moins de 15 s l'un de l'autre.
  try {
    const last = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) ?? 0);
    if (Date.now() - last < RELOAD_MIN_GAP_MS) return;
    sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // sessionStorage indisponible (navigation privee stricte): on recharge quand meme.
  }
  window.location.reload();
}

export function registerServiceWorker() {
  if (started || typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  started = true;

  // Premiere installation: pas de controleur avant, donc rien a recharger.
  const hadController = Boolean(navigator.serviceWorker.controller);
  let updateReady = false;

  const reloadWhenSafe = () => {
    if (!updateReady) return;
    if (!document.hidden && isTyping()) return;
    reloadOnce();
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) return;
    updateReady = true;
    reloadWhenSafe();
  });
  document.addEventListener("focusout", () => window.setTimeout(reloadWhenSafe, 0));

  navigator.serviceWorker.register("/sw.js").then(registration => {
    const checkForUpdate = () => { registration.update().catch(() => undefined); };
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) reloadWhenSafe();
      else checkForUpdate();
    });
    window.addEventListener("online", checkForUpdate);
    window.setInterval(checkForUpdate, CHECK_EVERY_MS);
  }).catch(() => undefined);
}
