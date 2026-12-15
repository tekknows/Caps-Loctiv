(function () {
  const consentKey = "loctiv-browser-storage-consent";
  const optionalKeys = [
    "loctiv-theme",
    "loctiv-remembered-email",
    "loctiv-sidebar-collapsed",
    "loctiv-supabase-session"
  ];
  let banner;

  function isAccepted() {
    return localStorage.getItem(consentKey) === "accepted";
  }

  function hasDecision() {
    return ["accepted", "rejected"].includes(localStorage.getItem(consentKey));
  }

  function openPreferences() {
    if (!banner) return;
    banner.hidden = false;
    const status = banner.querySelector(".storage-consent-status");
    status.hidden = true;
    status.textContent = "";
    banner.querySelector("[data-storage-accept]").focus();
  }

  function savePreference(preference) {
    try {
      if (preference === "rejected") {
        const session = localStorage.getItem("loctiv-supabase-session");
        if (session) sessionStorage.setItem("loctiv-supabase-session", session);
        optionalKeys.forEach((key) => localStorage.removeItem(key));
      }
      localStorage.setItem(consentKey, preference);
    } catch (error) {
      const status = banner.querySelector(".storage-consent-status");
      status.textContent = `Unable to save your storage choice: ${error.message}`;
      status.hidden = false;
      return;
    }
    banner.hidden = true;
    window.dispatchEvent(new CustomEvent("loctiv-storage-consent-change", {
      detail: { preference }
    }));
  }

  window.LOCTIV_STORAGE_CONSENT = Object.freeze({
    isAccepted,
    hasDecision,
    openPreferences
  });

  banner = document.createElement("section");
  banner.className = "storage-consent";
  banner.setAttribute("aria-label", "Browser storage preferences");
  banner.innerHTML = `
    <div class="storage-consent-copy">
      <strong>Browser storage</strong>
      <p>LOCTIV needs essential storage for sign-in and core features. Optional storage remembers your theme, sidebar layout, email, or sign-in across browser restarts. Choose whether to allow those preferences. <a href="/privacy.html">Read the Privacy Policy</a>.</p>
      <p class="storage-consent-status" role="status" aria-live="polite" hidden></p>
    </div>
    <div class="storage-consent-actions">
      <button type="button" data-storage-accept>Accept optional storage</button>
      <button type="button" data-storage-reject>Reject optional storage</button>
    </div>`;
  document.body.appendChild(banner);

  banner.querySelector("[data-storage-accept]").addEventListener("click", () => {
    savePreference("accepted");
  });
  banner.querySelector("[data-storage-reject]").addEventListener("click", () => {
    savePreference("rejected");
  });
  document.querySelectorAll("[data-storage-preferences]").forEach((button) => {
    button.addEventListener("click", openPreferences);
  });
  banner.hidden = hasDecision();
})();
