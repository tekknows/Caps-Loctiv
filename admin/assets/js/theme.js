(function () {
  const storedTheme = window.LOCTIV_STORAGE_CONSENT?.isAccepted()
    ? localStorage.getItem("loctiv-theme")
    : null;
  const preferredTheme = document.documentElement.dataset.theme
    || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const theme = storedTheme === "light" || storedTheme === "dark"
    ? storedTheme
    : preferredTheme;
  document.documentElement.dataset.theme = theme;
})();
