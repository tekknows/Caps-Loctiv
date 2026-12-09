(function () {
  const storedTheme = localStorage.getItem("loctiv-theme");
  const preferredTheme = document.documentElement.dataset.theme
    || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const theme = storedTheme === "light" || storedTheme === "dark"
    ? storedTheme
    : preferredTheme;
  document.documentElement.dataset.theme = theme;
})();
