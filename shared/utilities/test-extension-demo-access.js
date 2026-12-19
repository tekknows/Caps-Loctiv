const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..", "..");
const backgroundPath = path.join(root, "extension/background.js");
const popupHtml = fs.readFileSync(path.join(root, "extension/popup.html"), "utf8");
const popupScript = fs.readFileSync(path.join(root, "extension/popup.js"), "utf8");
const adminApplication = fs.readFileSync(path.join(root, "admin/assets/js/app.js"), "utf8");
const adminStyles = fs.readFileSync(path.join(root, "admin/assets/css/app.css"), "utf8");
const migration = fs.readFileSync(path.join(root, "supabase/migrations/202612150002_extension_demo_access.sql"), "utf8");
const websiteDataMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180001_website_data_usage_monitoring.sql"),
  "utf8"
);
const websiteDurationMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180009_record_active_website_duration.sql"),
  "utf8"
);
const ticketIdempotencyMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180002_idempotent_employee_ticket_submissions.sql"),
  "utf8"
);
const ticketPriorityMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180003_employee_ticket_priority_choices.sql"),
  "utf8"
);
const employeeTicketCategoriesReadMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180006_employee_ticket_categories_read.sql"),
  "utf8"
);
const stableEmployeeTicketCategoriesReadMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180007_employee_ticket_categories_stable_read.sql"),
  "utf8"
);
const employeeTicketPrioritiesReadMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180008_employee_ticket_priorities_read.sql"),
  "utf8"
);
const retentionCleanupMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612190007_retention_recent_record_protection.sql"),
  "utf8"
);
const clockedInPolicyMigration = fs.readFileSync(
  path.join(root, "supabase/migrations/202612180004_clocked_in_website_policy.sql"),
  "utf8"
);
const demoAdminBridge = fs.readFileSync(path.join(root, "extension/demo-admin-bridge.js"), "utf8");
const extensionManifest = JSON.parse(fs.readFileSync(path.join(root, "extension/manifest.json"), "utf8"));
let demoAccessEnabled = true;
let localDemoAccessEnabled = true;
let localDemoBridgeAvailable = false;
let localDemoRegistrationStatus = "active";
let liveAuthenticationRequests = 0;
let liveAuthenticationEnabled = false;
let liveRegistrationState = { status: "no_assignment" };
const storedValues = new Map();
let websitePolicyTabs = [];
const reloadedTabIds = [];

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
    getManifest: () => ({ version: "1.2.6" }),
    getURL: (file) => `chrome-extension://test/${file}`
  },
  tabs: {
    onUpdated: createEvent(),
    async query(queryInfo = {}) {
      if (queryInfo.url) return localDemoBridgeAvailable ? [{ id: 1 }] : [];
      return websitePolicyTabs;
    },
    async reload(tabId) {
      reloadedTabIds.push(tabId);
    },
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
  assert.match(adminApplication, /rpcName:\s*"set_extension_demo_access"/);
  assert.match(adminApplication, /window\.LOCTIV_SUPABASE\.rpc\(setting\.rpcName,/);
  assert.match(adminApplication, /id="refresh-device-registration-requests"[\s\S]*?aria-label="Reload device registration requests"/);
  assert.match(adminApplication, /refreshButton\?\.addEventListener\("click"[\s\S]*?await loadRequests\(\)/);
  assert.match(adminStyles, /\.device-registration-requests \.device-inventory-toolbar\.assignment-secondary-toolbar\s*\{[^}]*justify-content:\s*space-between/s);
  assert.match(adminApplication, /id="analytics-blocked-sites-body"/);
  assert.doesNotMatch(adminApplication, /analytics-blocked-sites-chart/);
  assert.match(adminApplication, /const blockedAttemptsByDomain = new Map\(\)[\s\S]*?if \(!usage\.blocked\) return;[\s\S]*?blockedSitesBody\.innerHTML/);
  assert.match(adminApplication, /normalized_domain,visited_at,duration_seconds,blocked/);
  assert.match(adminStyles, /\.analytics-blocked-sites-table-wrap,\s*\.analytics-employee-usage-table-wrap\s*\{[^}]*max-height:\s*182px;[^}]*overflow:\s*auto;[^}]*scrollbar-width:\s*none/s);
  assert.match(adminStyles, /\.analytics-blocked-sites-table-wrap::-webkit-scrollbar,\s*\.analytics-employee-usage-table-wrap::-webkit-scrollbar\s*\{[^}]*display:\s*none/s);
  assert.match(adminApplication, /id="retention-run-cleanup"[^>]*>Run Cleanup Now/);
  assert.match(adminApplication, /rpc\("execute_retention", \{\}, session\)/);
  assert.match(adminApplication, /Retention settings saved\.\s*\$\{cleanup\.message\}/);
  assert.match(retentionCleanupMigration, /created_at < now\(\) - interval '2 hours'[\s\S]*?created_at < now\(\) - make_interval\(days => audit_days\)/);
  const clockOutHandler = source.match(/if \(message\.type === "clock-out"\) \{[\s\S]*?\n    \}/)?.[0] || "";
  assert.match(clockOutHandler, /await clearEmployeeWebsitePolicy\(\)/);
  const isActiveWorkSession = vm.runInContext("isActiveWorkSession", context);
  assert.equal(isActiveWorkSession({ status: "working", clock_in_at: "2026-12-19T09:00:00Z" }), true);
  assert.equal(isActiveWorkSession({ status: "working" }), false);
  assert.equal(isActiveWorkSession({ status: "working", clock_in_at: "2026-12-19T09:00:00Z", clock_out_at: "2026-12-19T17:00:00Z" }), false);
  assert.equal(isActiveWorkSession({ status: "clocked_out", clock_in_at: "2026-12-19T09:00:00Z" }), false);
  const livePolicySyncStart = source.indexOf("async function syncWebsitePolicy()");
  const livePolicySyncEnd = source.indexOf("async function localDemoAdminRequest", livePolicySyncStart);
  const livePolicySync = source.slice(livePolicySyncStart, livePolicySyncEnd);
  assert.match(livePolicySync, /get_active_work_session_for_device[\s\S]*?if \(!isActiveWorkSession\(workSession\)\) \{[\s\S]*?applyBlockedDomains\(\[\], "live"\)[\s\S]*?get_live_website_policy/);
  assert.match(source, /const shouldCaptureWebsiteUsage = sessionActivityTrackingEnabled\s*&&\s*isActiveWorkSession\(workSession\)/);
  assert.ok(
    adminApplication.includes('parsed.hostname.replace(/\\.$/, "").replace(/^www\\./i, "").toLowerCase()'),
    "Website template input should canonicalize a leading www host alias."
  );
  assert.ok(extensionManifest.permissions.includes("webRequest"));
  assert.match(source, /webRequest\.onCompleted\.addListener/);
  assert.match(source, /record_website_data_usage/);
  assert.match(source, /record_website_usage_duration/);
  assert.match(source, /loctiv-demo-get-blocking-policy[\s\S]*?demoPolicy = await localDemoAdminRequest/);
  assert.match(websiteDurationMigration, /set duration_seconds = greatest\(duration_seconds, p_duration_seconds\)/);
  assert.match(websiteDurationMigration, /public\.get_employee_browser_monitoring_enabled\(\) is not true/);
  assert.match(websiteDurationMigration, /grant execute on function public\.record_website_usage_duration/);
  assert.match(source, /get_employee_browser_monitoring_enabled/);
  assert.match(adminApplication, /website_data_usage_logs/);
  assert.match(websiteDataMigration, /create table if not exists public\.website_data_usage_logs/);
  assert.match(websiteDataMigration, /public\.has_system_permission\('analytics\.website_usage\.view'\)/);
  assert.match(websiteDataMigration, /status in \('working', 'lunch', 'overtime', 'extended'\)/);
  assert.match(websiteDataMigration, /create or replace function public\.get_employee_browser_monitoring_enabled\(\)/);
  assert.match(popupScript, /reportSubmissionStateKey/);
  assert.match(popupScript, /crypto\.subtle\.digest\([\s\S]*?SHA-256/);
  assert.match(source, /on_conflict: "employee_id,submission_id"/);
  assert.match(source, /resolution=ignore-duplicates,return=representation/);
  assert.match(source, /demoEmployeeStorageKey\(demoTicketsKey, employeeNumber\)/);
  assert.match(source, /demoEmployeeStorageKey\("loctivDemoWorkSession"/);
  assert.match(popupScript, /document\.querySelector\("#tickets-page"\)\.hidden[\s\S]*?loadTickets\(\)/);
  assert.match(ticketIdempotencyMigration, /unique index if not exists tickets_employee_submission_uidx/);
  assert.match(ticketPriorityMigration, /get_employee_ticket_category_priorities/);
  assert.match(ticketPriorityMigration, /The selected priority is not available for this ticket category/);
  assert.doesNotMatch(ticketPriorityMigration, /new\.priority_id := category_default_priority_id;\s*end if;\s*\n\s*if tg_op = 'INSERT' and public\.current_employee_id/);
  assert.match(clockedInPolicyMigration, /active_session\.clock_in_at is not null/);
  assert.match(clockedInPolicyMigration, /active_session\.clock_out_at is null/);
  assert.match(source, /employeeWebsitePolicyAlarm[\s\S]*?periodInMinutes: 0\.5/);
  assert.match(source, /priority_id: payload\.priority_id/);
  assert.match(demoAdminBridge, /loctiv-demo-get-ticket-configuration/);
  assert.match(popupScript, /available_priority_ids/);
  assert.match(popupScript, /prioritySelect\.disabled = !availablePriorities\.length/);
  assert.match(popupScript, /selectedCategoryRecord\?\.available_priority_ids\?\.includes\(item\.id\)/);
  const categoryLoader = popupScript.match(/async function loadTicketCategories\(\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(categoryLoader, /select\.disabled = true;[\s\S]*?Loading categories\.\.\./);
  assert.match(categoryLoader, /No active categories available/);
  assert.match(categoryLoader, /category\.is_active !== false/);
  assert.match(source, /async function getTicketCategories\(\)[\s\S]*?supabaseRest\("ticket_categories"[\s\S]*?is_active: "eq\.true"/);
  const localDemoTicketConfiguration = source.match(/async function getLocalDemoTicketConfiguration\(\) \{[\s\S]*?\n\}/)?.[0] || "";
  assert.match(localDemoTicketConfiguration, /localDemoAdminRequest\(\{\s*type: "loctiv-demo-get-ticket-configuration"/);
  assert.doesNotMatch(localDemoTicketConfiguration, /catch\s*\(/);
  assert.match(demoAdminBridge, /readDemoArray\("loctiv-demo-ticket-categories"/);
  assert.match(popupScript, /category_id: categorySelect\.value/);
  assert.match(source, /category_id: payload\.category_id/);
  assert.match(source, /select: "id,name,is_active,default_priority_id",\s*is_active: "eq\.true"/);
  assert.match(employeeTicketCategoriesReadMigration, /is_active\s+and public\.current_employee_id\(\) is not null/);
  assert.match(stableEmployeeTicketCategoriesReadMigration, /create or replace function public\.is_active_ticket_employee\(\)[\s\S]*?security definer[\s\S]*?employee\.status = 'active'[\s\S]*?profile\.is_active[\s\S]*?profile\.role in \('employee', 'it_staff'\)/);
  assert.match(stableEmployeeTicketCategoriesReadMigration, /is_active\s+and public\.is_active_ticket_employee\(\)/);
  assert.match(stableEmployeeTicketCategoriesReadMigration, /revoke all on function public\.is_active_ticket_employee\(\) from public, anon/);
  assert.match(stableEmployeeTicketCategoriesReadMigration, /grant execute on function public\.is_active_ticket_employee\(\) to authenticated/);
  assert.match(employeeTicketPrioritiesReadMigration, /is_active\s+and public\.is_active_ticket_employee\(\)/);
  assert.match(employeeTicketPrioritiesReadMigration, /grant select on public\.ticket_priorities to authenticated/);
  assert.match(adminApplication, /query\("ticket_categories", \{\s*select: "id,name,is_active,default_priority_id",\s*order: "name\.asc"/);
  assert.match(adminApplication, /categories = categoryRows\.filter\(\(item\) => item\.is_active\)/);
  const mapTicketPriorities = vm.runInContext("ticketCategoriesWithAvailablePriorities", context);
  const mappedCategories = mapTicketPriorities(
    [{ id: "category-a", name: "Support" }, { id: "category-b", name: "Other" }],
    [{ category_id: "category-a", priority_id: "priority-low" }, { category_id: "category-a", priority_id: "priority-high" }]
  );
  assert.deepEqual(JSON.parse(JSON.stringify(mappedCategories.map((category) => category.available_priority_ids))), [
    ["priority-low", "priority-high"],
    []
  ]);
  const getResponseBytes = vm.runInContext("getWebsiteResponseBytes", context);
  const getUsageDomain = vm.runInContext("getWebsiteDataDomain", context);
  const getBlockedDomainRegex = vm.runInContext("getBlockedDomainRegex", context);
  const matchesBlockedDomain = vm.runInContext("domainMatchesPolicy", context);
  const blockedDomainRegex = new RegExp(getBlockedDomainRegex("https://www.docs.google.com/path"));
  assert.equal(blockedDomainRegex.test("http://docs.google.com/"), true);
  assert.equal(blockedDomainRegex.test("https://docs.google.com/"), true);
  assert.equal(blockedDomainRegex.test("http://www.docs.google.com/"), true);
  assert.equal(blockedDomainRegex.test("https://www.docs.google.com/"), true);
  assert.equal(blockedDomainRegex.test("https://google.com/"), false);
  assert.equal(blockedDomainRegex.test("https://mail.docs.google.com/"), false);
  assert.equal(blockedDomainRegex.test("https://www.mail.docs.google.com/"), false);
  assert.equal(matchesBlockedDomain("docs.google.com", "docs.google.com"), true);
  assert.equal(matchesBlockedDomain("www.docs.google.com", "docs.google.com"), true);
  assert.equal(matchesBlockedDomain("google.com", "docs.google.com"), false);
  assert.equal(matchesBlockedDomain("mail.docs.google.com", "docs.google.com"), false);
  const applyBlockedDomains = vm.runInContext("applyBlockedDomains", context);
  storedValues.set("loctivLivePolicyCache", { mode: "live", domains: [] });
  websitePolicyTabs = [
    { id: 1, url: "https://docs.google.com/" },
    { id: 2, url: "http://www.docs.google.com/" },
    { id: 3, url: "https://google.com/" },
    { id: 4, url: "https://mail.docs.google.com/" }
  ];
  await applyBlockedDomains(["docs.google.com"], "live");
  assert.deepEqual(reloadedTabIds, [1, 2], "Newly blocked open tabs should reload, but parent and nested subdomains should not.");
  reloadedTabIds.length = 0;
  await applyBlockedDomains(["docs.google.com"], "live");
  assert.deepEqual(reloadedTabIds, [], "Unchanged website policies should not reload tabs.");
  await applyBlockedDomains([], "live");
  assert.deepEqual(reloadedTabIds, [1, 2], "Tabs should reload when clock-out removes their website block.");
  reloadedTabIds.length = 0;
  storedValues.set("loctivLivePolicyCache", { mode: "live", domains: ["docs.google.com"] });
  storedValues.set("loctivDemoPolicyCache", { mode: "demo", domains: ["facebook.com"] });
  await vm.runInContext("clearEmployeeWebsitePolicy()", context);
  assert.equal(storedValues.has("loctivLivePolicyCache"), false, "Clock-out should clear the cached Live website policy.");
  assert.equal(storedValues.has("loctivDemoPolicyCache"), false, "Clock-out should clear the cached Demo website policy.");
  assert.deepEqual(reloadedTabIds, [1, 2], "Clearing the employee policy should reload previously blocked tabs.");
  websitePolicyTabs = [];
  assert.equal(getResponseBytes({ responseHeaders: [{ name: "Content-Length", value: "4096" }] }), 4096);
  assert.equal(getResponseBytes({ responseHeaders: [{ name: "content-length", value: "unknown" }] }), 0);
  assert.equal(getUsageDomain({
    documentUrl: "https://work.example/dashboard",
    url: "https://cdn.example/app.js"
  }), "work.example");
  assert.equal(getUsageDomain({
    type: "main_frame",
    documentUrl: "https://previous.example",
    url: "https://work.example/dashboard"
  }), "work.example");
  assert.equal(getUsageDomain({ url: "chrome://settings" }), null);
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
  const createDemoTicket = vm.runInContext("createEmployeeTicket", context);
  const retryableDemoTicket = {
    submission_id: "22222222-2222-4222-8222-222222222222",
    category_id: "demo-category-extension",
    category: "Browser Extension Issue",
    subject: "A retryable demo report",
    description: "Testing idempotent ticket creation.",
    priority: "Medium"
  };
  const firstDemoTicket = await createDemoTicket(retryableDemoTicket);
  const retriedDemoTicket = await createDemoTicket(retryableDemoTicket);
  assert.equal(firstDemoTicket.id, retriedDemoTicket.id);
  const alexSession = storedValues.get("loctivEmployeeSession");
  storedValues.set("loctivEmployeeSession", {
    ...alexSession,
    user: { ...alexSession.user, email: "employee2@loctiv.demo" }
  });
  const jamieTickets = await vm.runInContext("getDemoTickets", context)();
  assert.equal(jamieTickets.some((ticket) => ticket.submission_id === retryableDemoTicket.submission_id), false);
  assert.ok(storedValues.has("loctivDemoEmployeeTickets:DEMO-001"));
  assert.ok(storedValues.has("loctivDemoEmployeeTickets:DEMO-002"));
  storedValues.set("loctivEmployeeSession", alexSession);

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
