(function () {
  const layoutPlaceholder = document.querySelector("#admin-layout-root");
  const sharedScripts = [
    "/admin/assets/js/storage-consent.js",
    "/admin/assets/js/theme.js",
    "/admin/assets/js/config.js",
    "/admin/assets/js/mode-data-service.js",
    "/admin/assets/js/supabase-client.js?v=20261216-function-reachability",
    "/admin/assets/js/activity-log.js?v=20261219-admin-audit-scope",
    "/admin/assets/js/navigation.js",
    "/admin/assets/js/app.js?v=20261228-profile-password-visibility"
  ];

  function loadScript(source) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = source;
      script.onload = resolve;
      script.onerror = () => reject(new Error(`Unable to load shared Admin script: ${source}`));
      document.body.append(script);
    });
  }

  async function initializeAdminPage() {
    if (!layoutPlaceholder) throw new Error("The shared Admin layout placeholder is missing.");
    const response = await fetch("/admin/layout.html", { credentials: "same-origin" });
    if (!response.ok) throw new Error(`Unable to load the shared Admin layout (${response.status}).`);
    const layout = await response.text();
    layoutPlaceholder.insertAdjacentHTML("beforebegin", layout);
    layoutPlaceholder.remove();
    for (const source of sharedScripts) await loadScript(source);
  }

  initializeAdminPage().catch((error) => {
    console.error("Unable to initialize the Admin page.", error);
    const message = error.message || "Unable to initialize the Admin page.";
    if (layoutPlaceholder?.isConnected) {
      layoutPlaceholder.setAttribute("role", "alert");
      layoutPlaceholder.textContent = message;
      return;
    }
    const errorNotice = document.createElement("p");
    errorNotice.className = "admin-page-loading is-error";
    errorNotice.setAttribute("role", "alert");
    errorNotice.textContent = message;
    document.querySelector(".workspace")?.prepend(errorNotice);
  });
})();
