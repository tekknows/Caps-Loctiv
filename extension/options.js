const configForm = document.querySelector("#supabase-config-form");
const configStatus = document.querySelector("#config-status");
const supabaseUrl = document.querySelector("#supabase-url");
const supabaseAnonKey = document.querySelector("#supabase-anon-key");
const localDemoForm = document.querySelector("#local-demo-form");
const localDemoMode = document.querySelector("#local-demo-mode");
const demoModeStatus = document.querySelector("#demo-mode-status");

function hasSupabaseConfiguration(settings) {
  return Boolean(settings.loctivSupabaseUrl && settings.loctivSupabaseAnonKey);
}

chrome.storage.local.get(["loctivSupabaseUrl", "loctivSupabaseAnonKey", "loctivLocalDemoMode"]).then((settings) => {
  const effectiveConfig = hasSupabaseConfiguration(settings) ? settings : {
    loctivSupabaseUrl: globalThis.LOCTIV_CONFIG.supabaseUrl,
    loctivSupabaseAnonKey: globalThis.LOCTIV_CONFIG.supabaseAnonKey
  };
  supabaseUrl.value = effectiveConfig.loctivSupabaseUrl || "";
  supabaseAnonKey.value = effectiveConfig.loctivSupabaseAnonKey || "";
  configStatus.textContent = hasSupabaseConfiguration(settings)
    ? "Configuration saved on this browser profile."
    : "Using the built-in LOCTIV project configuration. Employees can sign in without changing these settings.";
  localDemoMode.checked = settings.loctivLocalDemoMode === true;
  localDemoMode.disabled = hasSupabaseConfiguration(settings);
  demoModeStatus.textContent = localDemoMode.disabled
    ? "Supabase is configured; live server verification takes precedence."
    : localDemoMode.checked ? "Local demo mode is enabled." : "Local demo mode is off.";
});

configForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const parsedUrl = new URL(supabaseUrl.value.trim());
  if (parsedUrl.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(parsedUrl.hostname)) {
    configStatus.textContent = "Use an HTTPS Supabase project URL.";
    return;
  }
  await chrome.storage.local.set({
    loctivSupabaseUrl: parsedUrl.href.replace(/\/+$/, ""),
    loctivSupabaseAnonKey: supabaseAnonKey.value.trim(),
    loctivLocalDemoMode: false
  });
  localDemoMode.checked = false;
  localDemoMode.disabled = true;
  demoModeStatus.textContent = "Supabase is configured; live server verification takes precedence.";
  configStatus.textContent = "Configuration saved.";
});

localDemoForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const settings = await chrome.storage.local.get(["loctivSupabaseUrl", "loctivSupabaseAnonKey"]);
  if (hasSupabaseConfiguration(settings)) {
    localDemoMode.checked = false;
    localDemoMode.disabled = true;
    await chrome.storage.local.set({ loctivLocalDemoMode: false });
    demoModeStatus.textContent = "Supabase is configured; live server verification takes precedence.";
    return;
  }
  await chrome.storage.local.set({ loctivLocalDemoMode: localDemoMode.checked });
  demoModeStatus.textContent = localDemoMode.checked ? "Local demo mode enabled." : "Local demo mode disabled.";
});