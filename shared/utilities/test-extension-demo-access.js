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
let localDemoAccessEnabled = true;
let localDemoBridgeAvailable = false;
let localDemoRegistrationStatus = "active";
let liveAuthenticationRequests = 0;
let liveAuthenticationEnabled = false;
let liveRegistrationState = { status: "no_assignment" };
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
    async query() { return localDemoBridgeAvailable ? [{ id: 1 }] : []; },
    async sendMessage(_tabId, message) {
      if (message.type === "loctiv-demo-get-extension-demo-access") {
        return { ok: true, result: localDemoAccessEnabled };
      }
      if (message.type === "loctiv-demo-get-registration-state") {
        return {
          ok: true,
          result: {
            status: localDemoRegistrationStatus,
            employee_name: "Alex Morgan",
            employee_id: "DEMO-001",
            assignment_id: localDemoRegistrationStatus === "active" ? "demo-device-assignment-001" : undefined,
            device_id: localDemoRegistrationStatus === "active" ? "DEMO-DEVICE-001" : undefined,
            demo_mode: true
          }
        };
      }
      return { ok: true, result: { domains: [] } };
    }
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
  if (requestUrl.includes("/rest/v1/rpc/get_employee_device_registration_state")) {
    return { ok: true, json: async () => liveRegistrationState };
  }
  if (requestUrl.includes("/auth/v1/token")) {
    liveAuthenticationRequests += 1;
    if (!liveAuthenticationEnabled) {
      return { ok: false, json: async () => ({ message: "Unexpected Live authentication request." }) };
    }
    return {
      ok: true,
      json: async () => ({
        access_token: "test-live-access-token",
        refresh_token: "test-live-refresh-token",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: "test-live-profile", email: "unassigned@example.test" }
      })
    };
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
  navigator: { userAgent: "Chrome/120.0", platform: "Win32" },
  crypto: { randomUUID: () => "12345678-1234-1234-1234-123456789012" },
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
  assert.match(popupScript, /chrome\.storage\.onChanged\.addListener/);
  assert.match(source, /chrome\.runtime\.onMessage\.addListener[\s\S]*?\}\)\(\)\.then\(sendResponse\)[\s\S]*?return true;/);
  assert.match(popupScript, /setInterval\(\(\) => \{/);
  assert.match(popupScript, /loadHome\(\)\.catch/);
  assert.match(source, /employee: dashboard\.employee \|\| state\.email/);
  assert.match(source, /async function getExtensionHomeData\(extensionState\)[\s\S]*?const state = extensionState \|\| await getExtensionState\(\)/);
  assert.match(source, /function currentManilaDateDetails\(\)[\s\S]*?timeZone: "Asia\/Manila"[\s\S]*?hourCycle: "h23"[\s\S]*?previousDate[\s\S]*?weekday: weekdayNames\.indexOf\(parts\.weekday\)/);
  assert.match(source, /const manilaDate = currentManilaDateDetails\(\)[\s\S]*?const today = manilaDate\.date[\s\S]*?const dayOfWeek = manilaDate\.weekday/);
  assert.match(source, /schedule_date: `gte\.\$\{manilaDate\.previousDate\}`[\s\S]*?and: `\(schedule_date\.lte\.\$\{today\}\)`/);
  assert.match(source, /selectDashboardScheduleAssignment\(dailyAssignments, scheduleRules, manilaDate\)/);
  assert.match(source, /if \(response\.status === 204\)[\s\S]*?return null;/);
  assert.match(source, /get-extension-home-data"\) return getExtensionHomeData\(message\.state\)/);
  assert.match(popupScript, /async function refreshState\(stateOverride\)[\s\S]*?const state = stateOverride \|\| await sendMessage/);
  assert.match(popupScript, /await refreshState\(response\.state\)/);
  assert.match(source, /supabaseRest\("work_sessions"[\s\S]*?session\)\.catch\(\(\) => \[\]\)/);
  assert.match(source, /supabaseRest\("website_usage_logs"[\s\S]*?session\)\.catch\(\(\) => \[\]\)/);
  assert.match(source, /supabaseRest\("tickets"[\s\S]*?session\)\.catch\(\(\) => \[\]\)/);

  const selectSchedule = vm.runInContext("selectDashboardScheduleAssignment", context);
  const today = { date: "2026-12-18", previousDate: "2026-12-17", weekday: 5, time: "02:00" };
  const yesterdayOvernight = {
    template_schedule_id: "night",
    schedule_date: "2026-12-17"
  };
  const overnightRule = {
    schedule_id: "night",
    weekday: 4,
    enabled: true,
    start_time: "22:00:00",
    end_time: "06:00:00",
    overnight: true
  };
  const daytimeAssignment = {
    template_schedule_id: "day",
    schedule_date: "2026-12-18"
  };
  const daytimeRule = {
    schedule_id: "day",
    weekday: 5,
    enabled: true,
    start_time: "09:00:00",
    end_time: "17:00:00",
    overnight: false
  };
  assert.equal(
    selectSchedule([yesterdayOvernight], [overnightRule], today).assignment.template_schedule_id,
    "night"
  );
  assert.equal(
    selectSchedule([daytimeAssignment, yesterdayOvernight], [daytimeRule, overnightRule], today)
      .assignment.template_schedule_id,
    "night"
  );
  assert.equal(
    selectSchedule(
      [daytimeAssignment, yesterdayOvernight],
      [daytimeRule, overnightRule],
      { ...today, time: "10:00" }
    ).assignment.template_schedule_id,
    "day"
  );
  assert.equal(
    selectSchedule(
      [daytimeAssignment, yesterdayOvernight],
      [daytimeRule, overnightRule],
      { ...today, time: "07:00" }
    ).assignment.template_schedule_id,
    "day"
  );
  assert.equal(
    selectSchedule([yesterdayOvernight], [overnightRule], { ...today, time: "07:00" }).assignment,
    null
  );
  assert.equal(selectSchedule([], [], today).assignment, null);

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
  assert.equal(demoLogin.state.signedIn, true);
  assert.equal(demoLogin.state.registration.demo_mode, true);
  assert.equal(liveAuthenticationRequests, 0);
  assert.equal(storedValues.get("loctivEmployeeSession").demo_mode, true);

  const demoState = await dispatch({ type: "get-extension-state" });
  assert.equal(demoState.signedIn, true);
  assert.equal(demoState.registration.device_id, "DEMO-DEVICE-001");
  const demoHome = await dispatch({
    type: "get-extension-home-data",
    state: demoLogin.state
  });
  assert.equal(demoHome.demo_mode, true);
  assert.equal(demoHome.employee, "Alex Morgan");
  assert.equal(vm.runInContext('defaultDemoRegistration("employee2@loctiv.demo").status', context), "no_assignment");

  const unassignedDemoLogin = await dispatch({
    type: "employee-login",
    environment: "demo",
    email: "employee2@loctiv.demo",
    password: "Demo@2026!"
  });
  assert.equal(unassignedDemoLogin.ok, false);
  assert.match(unassignedDemoLogin.error, /No device has been assigned/);
  assert.equal(storedValues.has("loctivEmployeeSession"), false);

  context.LOCTIV_CONFIG.environment = "development";
  context.LOCTIV_CONFIG.localDemoMode = true;
  localDemoBridgeAvailable = true;
  const assignedDemoLogin = await dispatch({
    type: "employee-login",
    environment: "demo",
    email: "employee@loctiv.demo",
    password: "Demo@2026!"
  });
  assert.equal(assignedDemoLogin.ok, true);
  localDemoRegistrationStatus = "no_assignment";
  const terminatedDemoState = await dispatch({ type: "get-extension-state" });
  assert.equal(terminatedDemoState.signedIn, false);
  assert.equal(terminatedDemoState.registration.status, "no_assignment");
  assert.equal(storedValues.has("loctivEmployeeSession"), false);

  context.LOCTIV_CONFIG.environment = "production";
  context.LOCTIV_CONFIG.localDemoMode = false;
  localDemoBridgeAvailable = false;
  demoAccessEnabled = true;
  const reenabledDemoLogin = await dispatch({
    type: "employee-login",
    environment: "demo",
    email: "employee@loctiv.demo",
    password: "Demo@2026!"
  });
  assert.equal(reenabledDemoLogin.ok, true);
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

  liveAuthenticationEnabled = true;
  const unassignedLiveLogin = await dispatch({
    type: "employee-login",
    environment: "live",
    email: "unassigned@example.test",
    password: "test-password"
  });
  assert.equal(unassignedLiveLogin.ok, false);
  assert.match(unassignedLiveLogin.error, /No device has been assigned/);
  assert.equal(storedValues.has("loctivEmployeeSession"), false);

  liveRegistrationState = { status: "session_revoked" };
  storedValues.set("loctivEmployeeSession", {
    access_token: "test-live-access-token",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: "test-live-profile", email: "unassigned@example.test" }
  });
  const revokedLiveState = await dispatch({ type: "get-extension-state" });
  assert.equal(revokedLiveState.registration.status, "session_revoked");
  assert.equal(revokedLiveState.signedIn, false);
  assert.equal(storedValues.has("loctivEmployeeSession"), false);

  console.log("Extension Demo access tests passed.");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
