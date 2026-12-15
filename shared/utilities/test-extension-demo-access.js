const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..", "..");
const backgroundPath = path.join(root, "extension/background.js");
const popupHtml = fs.readFileSync(path.join(root, "extension/popup.html"), "utf8");
const popupScript = fs.readFileSync(path.join(root, "extension/popup.js"), "utf8");
const adminApplication = fs.readFileSync(path.join(root, "admin/assets/js/app.js"), "utf8");
const migration = fs.readFileSync(path.join(root, "supabase/migrations/202612150002_extension_demo_access.sql"), "utf8");
let demoAccessEnabled = true;
let liveAuthenticationRequests = 0;
const storedValues = new Map();

function createEvent() {
  return { addListener() {} };
}

const chrome = {
  storage: {
    local: {
      async get(keys) {
        if (typeof keys === "string") return { [keys]: storedValues.get(keys) };
        if (Array.isArray(keys)) return Object.fromEntries(keys.map((key) => [key, storedValues.get(key)]));
        return Object.fromEntries(storedValues);
      },
      async set(values) {
        Object.entries(values).forEach(([key, value]) => storedValues.set(key, value));
      },
      async remove(keys) {
        (Array.isArray(keys) ? keys : [keys]).forEach((key) => storedValues.delete(key));
      }
    }
  },
  runtime: {
    onInstalled: createEvent(),
    onStartup: createEvent(),
    onMessage: {
      addListener(listener) {
        this.listener = listener;
      }
    },
    getManifest: () => ({ version: "1.1.1" }),
    getURL: (file) => `chrome-extension://test/${file}`
  },
  tabs: {
    onUpdated: createEvent(),
    async query() { return []; }
  },
  alarms: { onAlarm: createEvent(), create() {}, clear() {} },
  notifications: { onClicked: createEvent(), create() {} },
  idle: { onStateChanged: createEvent(), setDetectionInterval() {} },
  declarativeNetRequest: {
    async getDynamicRules() { return []; },
    async updateDynamicRules() {}
  },
  action: { openPopup: async () => {} }
};

const fetch = async (url) => {
  const requestUrl = String(url);
  if (requestUrl.includes("/rest/v1/rpc/get_extension_demo_access")) {
    return { ok: true, json: async () => demoAccessEnabled };
  }
  if (requestUrl.includes("/auth/v1/token")) {
    liveAuthenticationRequests += 1;
    return { ok: false, json: async () => ({ message: "Unexpected Live authentication request." }) };
  }
  throw new Error(`Unexpected request: ${requestUrl}`);
};

const context = vm.createContext({
  chrome,
  fetch,
  URL,
  console,
  LOCTIV_CONFIG: {
    supabaseUrl: "https://loctiv-test.supabase.co",
    supabaseAnonKey: "test-anon-key",
    environment: "production",
    localDemoMode: false
  },
  importScripts() {}
});
const source = fs.readFileSync(backgroundPath, "utf8").replace(/^importScripts\("config\.js"\);\s*/, "");
vm.runInContext(source, context, { filename: backgroundPath });

function dispatch(message) {
  return new Promise((resolve) => chrome.runtime.onMessage.listener(message, {}, resolve));
}

async function run() {
  assert.match(popupHtml, /id="login-environment-picker"/);
  assert.match(popupHtml, /value="live"/);
  assert.match(popupHtml, /value="demo"/);
  assert.match(popupScript, /response\?\.ok === true && response\.demo_enabled === true/);
  assert.match(adminApplication, /Demo Environment Access/);
  assert.match(adminApplication, /rpc\("set_extension_demo_access"/);
  assert.match(migration, /if not public\.is_administrator\(\)/);
  assert.match(migration, /as restrictive for all to public\s+using \(key <> 'extension_demo_access'\)/);

  const available = await dispatch({ type: "get-extension-demo-availability" });
  assert.equal(available.ok, true);
  assert.equal(available.demo_enabled, true);

  const demoLogin = await dispatch({
    type: "employee-login",
    environment: "demo",
    email: "employee@loctiv.demo",
    password: "Demo@2026!"
  });
  assert.equal(demoLogin.ok, true);
  assert.equal(liveAuthenticationRequests, 0);
  assert.equal(storedValues.get("loctivEmployeeSession").demo_mode, true);

  const demoState = await dispatch({ type: "get-extension-state" });
  assert.equal(demoState.signedIn, true);
  assert.equal(demoState.registration.device_id, "DEMO-DEVICE-001");
  assert.equal(vm.runInContext('defaultDemoRegistration("employee2@loctiv.demo").status', context), "no_assignment");

  demoAccessEnabled = false;
  const disabledState = await dispatch({ type: "get-extension-state" });
  assert.equal(disabledState.signedIn, false);
  assert.equal(disabledState.registration.status, "unavailable");
  assert.equal(storedValues.has("loctivEmployeeSession"), false);

  const blockedDemoLogin = await dispatch({
    type: "employee-login",
    environment: "demo",
    email: "employee@loctiv.demo",
    password: "Demo@2026!"
  });
  assert.equal(blockedDemoLogin.ok, false);
  assert.equal(liveAuthenticationRequests, 0);

  const blockedLiveDemoAccount = await dispatch({
    type: "employee-login",
    environment: "live",
    email: "employee@loctiv.demo",
    password: "Demo@2026!"
  });
  assert.equal(blockedLiveDemoAccount.ok, false);
  assert.equal(liveAuthenticationRequests, 0);

  console.log("Extension Demo access tests passed.");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
