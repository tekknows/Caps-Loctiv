(function () {
  const DEMO_SESSION_KEY = "loctiv-demo-session";

  function getMode() {
    const demoSession = sessionStorage.getItem(DEMO_SESSION_KEY);
    return demoSession === "administrator" || demoSession === "employee" ? "demo" : "live";
  }

  function isDemo() {
    return getMode() === "demo";
  }

  function isLive() {
    return getMode() === "live";
  }

  function resetDemoData() {
    const keys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith("loctiv-demo-")) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));

    for (let index = sessionStorage.length - 1; index >= 0; index -= 1) {
      const key = sessionStorage.key(index);
      if (key && key.startsWith("loctiv-demo-") && key !== DEMO_SESSION_KEY && key !== "loctiv-demo-email") {
        sessionStorage.removeItem(key);
      }
    }

    window.location.reload();
  }

  window.LOCTIV_DATA_SERVICE = Object.freeze({
    getMode,
    isDemo,
    isLive,
    resetDemoData
  });
})();
