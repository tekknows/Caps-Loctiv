globalThis.LOCTIV_CONFIG ||= Object.freeze({
  supabaseUrl: "https://yngxduewmyteuwkkjjky.supabase.co",
  supabaseAnonKey: "sb_publishable_ecoxyMKsoPM1XuossoLTTg_vt4oOiqR",
  environment: "production",
  localDemoMode: false
});

const credentialKey = "loctivDeviceCredential";
const authSessionKey = "loctivEmployeeSession";
const demoTicketsKey = "loctivDemoEmployeeTickets";
const installationIdKey = "loctivExtensionInstallationId";
const demoRegistrationDraftKey = "loctivDemoRegistrationDraft";
const deviceKeyPairPromises = new Map();
const employeeHeartbeatAlarm = "loctiv-employee-heartbeat";
const employeeWebsitePolicyAlarm = "loctiv-website-policy-sync";
const livePolicyCacheKey = "loctivLivePolicyCache";
const demoPolicyCacheKey = "loctivDemoPolicyCache";
const websiteUsageCaptureStateKey = "loctivWebsiteUsageCaptureState";
const pendingWebsiteDataUsageKey = "loctivPendingWebsiteDataUsage";
const activeWebsiteVisitKey = "loctivActiveWebsiteVisit";
const websiteVisitKeyPrefix = "loctivWebsiteVisit:";
const liveBlockingRuleIds = Array.from({ length: 999 }, (_, index) => 1001 + index);
const defaultIdleThresholdMinutes = 5;
let websiteUsageWriteQueue = Promise.resolve();
let pendingWebsiteDataUsage = null;
const localDemoEmployees = Object.freeze({
  "employee@loctiv.demo": { employee_number: "DEMO-001", name: "Alex Morgan" },
  "employee2@loctiv.demo": { employee_number: "DEMO-002", name: "Jamie Lee" }
});

function demoEmployeeStorageKey(key, employeeNumber) {
  return `${key}:${employeeNumber}`;
}

function isActiveWorkSession(workSession) {
  return Boolean(workSession
    && workSession.clock_in_at
    && !workSession.clock_out_at
    && !workSession.terminated_at
    && ["working", "idle", "lunch", "overtime", "extended"].includes(workSession.status));
}

async function getCurrentDemoEmployeeNumber() {
  const session = (await chrome.storage.local.get(authSessionKey))[authSessionKey];
  const employee = localDemoEmployees[session?.user?.email?.toLowerCase()];
  if (!session?.demo_mode || !employee) throw new Error("The Demo employee session is unavailable.");
  return employee.employee_number;
}

function usesLocalDemoDashboardBridge() {
  return globalThis.LOCTIV_CONFIG?.environment === "development"
    && globalThis.LOCTIV_CONFIG.localDemoMode === true;
}

function currentManilaDateDetails() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const previousDate = new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) - 1))
    .toISOString()
    .slice(0, 10);
  return {
    date,
    previousDate,
    weekday: weekdayNames.indexOf(parts.weekday),
    time: `${parts.hour}:${parts.minute}`
  };
}

function selectDashboardScheduleAssignment(assignments, rules, manilaDate) {
  const weekdayNumber = (value) => {
    if (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 6) return Number(value);
    const weekdayNames = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    const index = weekdayNames.indexOf(String(value || "").trim().slice(0, 3).toLowerCase());
    return index < 0 ? null : index;
  };
  const minutes = (value) => {
    const match = /^(\d{1,2}):(\d{2})/.exec(String(value || ""));
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const enabled = (rule) => rule.enabled === true
    || (rule.enabled === undefined && Boolean(rule.start_time || rule.end_time));
  const ruleFor = (assignment, weekday) => rules.find((rule) =>
    rule.schedule_id === assignment.template_schedule_id
      && weekdayNumber(rule.weekday) === weekday
      && enabled(rule)
  );
  const now = minutes(manilaDate.time);
  const today = assignments.find((assignment) => assignment.schedule_date === manilaDate.date);
  const yesterday = assignments.find((assignment) => assignment.schedule_date === manilaDate.previousDate);
  const candidates = [
    { assignment: today, rule: today && ruleFor(today, manilaDate.weekday), date: manilaDate.date },
    {
      assignment: yesterday,
      rule: yesterday && ruleFor(yesterday, (manilaDate.weekday + 6) % 7),
      date: manilaDate.previousDate
    }
  ].filter(({ assignment, rule, date }) => {
    if (!assignment?.template_schedule_id || !rule?.start_time || !rule?.end_time || now === null) return false;
    const start = minutes(rule.start_time);
    const end = minutes(rule.end_time);
    if (start === null || end === null) return false;
    if (date === manilaDate.previousDate) return rule.overnight === true && now <= end;
    return rule.overnight === true
      ? now >= start - 15
      : now >= start - 15 && now <= end;
  });
  if (candidates.length) return candidates[0];
  return today
    ? { assignment: today, rule: ruleFor(today, manilaDate.weekday) || null }
    : { assignment: null, rule: null };
}

async function isExtensionDemoEnabled() {
  if (usesLocalDemoDashboardBridge()) {
    try {
      const localSetting = await localDemoAdminRequest({
        type: "loctiv-demo-get-extension-demo-access"
      });
      if (typeof localSetting === "boolean") return localSetting;
    } catch (error) {
      if (!error.message?.startsWith("Open or refresh the local demo admin dashboard")) throw error;
    }
  }
  const enabled = await rpc("get_extension_demo_access", {});
  if (typeof enabled !== "boolean") {
    throw new Error("The extension Demo access setting is unavailable.");
  }
  return enabled;
}

function defaultDemoRegistration(email) {
  const employee = localDemoEmployees[email.toLowerCase()];
  if (!employee) throw new Error("This account is not a Demo employee account.");
  const secondEmployee = employee.employee_number === "DEMO-002";
  if (secondEmployee) {
    return {
      status: "no_assignment",
      employee_name: employee.name,
      employee_id: employee.employee_number,
      demo_mode: true
    };
  }
  const number = "001";
  return {
    status: "active",
    employee_name: employee.name,
    employee_id: employee.employee_number,
    employee_record_id: `demo-employee-${number}`,
    assignment_id: `demo-device-assignment-${number}`,
    device_record_id: `demo-device-inventory-${number}`,
    asset_id: `DEMO-LAP-${number}`,
    brand: "Lenovo",
    model: "ThinkPad X1 Carbon",
    serial_number: `DEMO-SERIAL-${number}`,
    device_id: `DEMO-DEVICE-${number}`,
    can_register: false,
    demo_mode: true
  };
}

async function getDemoRegistration(email) {
  if (usesLocalDemoDashboardBridge()) {
    return localDemoAdminRequest({
      type: "loctiv-demo-get-registration-state",
      email
    });
  }
  return defaultDemoRegistration(email);
}

function normalizeBlockedDomain(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^\*\./, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
    .replace(/[^a-z0-9.-]/g, "")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.\./g, ".");
}

function normalizePolicyDomain(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^\*\./, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
    .replace(/[^a-z0-9.-]/g, "")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.\./g, ".");
}

function getBlockedDomainRegex(domain) {
  const normalizedDomain = normalizePolicyDomain(domain);
  if (!normalizedDomain) return null;
  return `^https?://(?:www\\.)?${normalizedDomain.replaceAll(".", "\\.")}(?::\\d+)?(?:[/?#]|$)`;
}

function domainMatchesPolicy(hostname, domain) {
  const normalizedHostname = normalizePolicyDomain(hostname);
  const normalizedDomain = normalizePolicyDomain(domain);
  return Boolean(normalizedHostname && normalizedDomain && normalizedHostname === normalizedDomain);
}

async function getFocusedActiveTab() {
  if (!chrome.windows?.getLastFocused || !chrome.tabs?.query) return null;
  const focusedWindow = await chrome.windows.getLastFocused();
  if (!focusedWindow?.focused || !Number.isInteger(focusedWindow.id)) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: focusedWindow.id });
  return tab || null;
}

async function syncActiveWebsiteDuration(enabled, state, session, credential) {
  if (!enabled) {
    await chrome.storage.local.remove(activeWebsiteVisitKey);
    return;
  }
  const tab = await getFocusedActiveTab();
  const domain = tab?.url ? getWebsiteDataDomain({ type: "main_frame", url: tab.url }) : null;
  if (!tab || !Number.isInteger(tab.id) || !domain) {
    await chrome.storage.local.remove(activeWebsiteVisitKey);
    return;
  }

  const now = Date.now();
  const visitStorageKey = `${websiteVisitKeyPrefix}${tab.id}`;
  let visit = (await chrome.storage.local.get(visitStorageKey))[visitStorageKey];
  const lastSeenAt = Number(visit?.last_seen_at);
  if (!visit || visit.device_id !== state.registration.device_id || visit.domain !== domain
    || !Number.isFinite(lastSeenAt) || now - lastSeenAt > 120000) {
    const idempotencyKey = `visit-${crypto.randomUUID()}`;
    await rpc("record_usage", {
      p_device_id: state.registration.device_id,
      p_device_credential: credential,
      p_domain: domain,
      p_duration_seconds: 0,
      p_blocked: false,
      p_idempotency_key: idempotencyKey
    }, session.access_token);
    visit = {
      device_id: state.registration.device_id,
      domain,
      idempotency_key: idempotencyKey,
      duration_seconds: 0,
      last_seen_at: now
    };
  }

  const activeVisit = (await chrome.storage.local.get(activeWebsiteVisitKey))[activeWebsiteVisitKey];
  let durationSeconds = Math.max(0, Number(visit.duration_seconds) || 0);
  if (activeVisit?.device_id === state.registration.device_id
    && activeVisit.tab_id === tab.id
    && activeVisit.idempotency_key === visit.idempotency_key) {
    const elapsedSeconds = Math.min(120, Math.max(
      0,
      Math.floor((now - Number(activeVisit.last_recorded_at)) / 1000)
    ));
    if (elapsedSeconds > 0) {
      durationSeconds = Math.min(86400, durationSeconds + elapsedSeconds);
      await rpc("record_website_usage_duration", {
        p_device_id: state.registration.device_id,
        p_device_credential: credential,
        p_idempotency_key: visit.idempotency_key,
        p_duration_seconds: durationSeconds
      }, session.access_token);
    }
  }

  await chrome.storage.local.set({
    [visitStorageKey]: { ...visit, duration_seconds: durationSeconds, last_seen_at: now },
    [activeWebsiteVisitKey]: {
      device_id: state.registration.device_id,
      tab_id: tab.id,
      idempotency_key: visit.idempotency_key,
      last_recorded_at: now
    }
  });
}

function getWebsiteResponseBytes(details) {
  const contentLength = details.responseHeaders?.find((header) =>
    header.name?.toLowerCase() === "content-length"
  )?.value;
  const bytes = Number(contentLength);
  return Number.isSafeInteger(bytes) && bytes > 0 ? bytes : 0;
}

function getWebsiteDataDomain(details) {
  const candidates = details.type === "main_frame"
    ? [details.url, details.documentUrl, details.initiator]
    : [details.documentUrl, details.initiator, details.url];
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate);
      if (!["http:", "https:"].includes(url.protocol) || url.hostname.endsWith("loctiv")) continue;
      const domain = normalizeBlockedDomain(url.hostname);
      if (domain) return domain;
    } catch {
      continue;
    }
  }
  return null;
}

function serializeWebsiteUsageWrite(operation) {
  const next = websiteUsageWriteQueue.then(operation, operation);
  websiteUsageWriteQueue = next.catch((error) => {
    console.error("Unable to persist website data usage.", error);
  });
  return next;
}

async function setWebsiteUsageCaptureState(enabled, state = null) {
  const captureState = enabled && state?.registration?.device_id
    ? {
      enabled: true,
      device_id: state.registration.device_id,
      expires_at: Date.now() + 120000
    }
    : { enabled: false, expires_at: Date.now() + 120000 };
  await chrome.storage.local.set({ [websiteUsageCaptureStateKey]: captureState });
  if (!captureState.enabled) {
    pendingWebsiteDataUsage = { device_id: null, domains: {} };
    await chrome.storage.local.remove(pendingWebsiteDataUsageKey);
    await chrome.storage.local.remove(activeWebsiteVisitKey);
  }
}

async function queueWebsiteDataUsage(deviceId, domain, bytes) {
  if (!bytes) return;
  await serializeWebsiteUsageWrite(async () => {
    if (!pendingWebsiteDataUsage) {
      pendingWebsiteDataUsage = (await chrome.storage.local.get(pendingWebsiteDataUsageKey))[pendingWebsiteDataUsageKey]
        || { device_id: deviceId, domains: {} };
    }
    if (pendingWebsiteDataUsage.device_id !== deviceId) {
      pendingWebsiteDataUsage = { device_id: deviceId, domains: {} };
    }
    pendingWebsiteDataUsage.domains[domain] = Math.min(
      Number.MAX_SAFE_INTEGER,
      (Number(pendingWebsiteDataUsage.domains[domain]) || 0) + bytes
    );
    await chrome.storage.local.set({ [pendingWebsiteDataUsageKey]: pendingWebsiteDataUsage });
  });
}

async function flushPendingWebsiteDataUsage() {
  const state = await getExtensionState();
  const captureState = (await chrome.storage.local.get(websiteUsageCaptureStateKey))[websiteUsageCaptureStateKey];
  if (!state.signedIn || state.registration.demo_mode || !captureState?.enabled
    || captureState.expires_at <= Date.now() || captureState.device_id !== state.registration.device_id) return;

  await serializeWebsiteUsageWrite(async () => {
    if (!pendingWebsiteDataUsage) {
      pendingWebsiteDataUsage = (await chrome.storage.local.get(pendingWebsiteDataUsageKey))[pendingWebsiteDataUsageKey]
        || { device_id: state.registration.device_id, domains: {} };
    }
    if (pendingWebsiteDataUsage.device_id !== state.registration.device_id) {
      pendingWebsiteDataUsage = { device_id: state.registration.device_id, domains: {} };
    }
    const context = await getEmployeeSession(state);
    const credential = await getDeviceCredential(state.registration.assignment_id, true);
    for (const [domain, bytes] of Object.entries(pendingWebsiteDataUsage.domains)) {
      await rpc("record_website_data_usage", {
        p_device_id: state.registration.device_id,
        p_device_credential: credential,
        p_domain: domain,
        p_data_bytes: bytes,
        p_idempotency_key: `data-${Date.now()}-${crypto.randomUUID()}`
      }, context.session.access_token);
      delete pendingWebsiteDataUsage.domains[domain];
      await chrome.storage.local.set({ [pendingWebsiteDataUsageKey]: pendingWebsiteDataUsage });
    }
  });
}

async function reloadTabsForPolicyChanges(previousDomains, nextDomains) {
  const previous = [...new Set(previousDomains.map(normalizePolicyDomain).filter(Boolean))];
  const next = [...new Set(nextDomains.map(normalizePolicyDomain).filter(Boolean))];
  if (previous.length === next.length && previous.every((domain) => next.includes(domain))) return;

  const tabs = await chrome.tabs.query({});
  await Promise.all(tabs.filter((tab) => Number.isInteger(tab.id)).map(async (tab) => {
    let url;
    try {
      url = new URL(tab.url);
    } catch {
      return;
    }
    if (!["http:", "https:"].includes(url.protocol)) return;

    const wasBlocked = previous.some((domain) => domainMatchesPolicy(url.hostname, domain));
    const isBlocked = next.some((domain) => domainMatchesPolicy(url.hostname, domain));
    if (wasBlocked === isBlocked) return;

    try {
      await chrome.tabs.reload(tab.id);
    } catch (error) {
      console.error(`Unable to refresh tab ${tab.id} after a website policy change.`, error);
    }
  }));
}

async function clearLiveAndDemoPolicyRules() {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  const cachedPolicies = await chrome.storage.local.get([livePolicyCacheKey, demoPolicyCacheKey]);
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const loctivRuleIds = existing
    .filter((rule) => rule.id >= 1000 && rule.id < 2000)
    .map((rule) => rule.id);
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: loctivRuleIds,
    addRules: []
  });
  const previouslyBlockedDomains = [
    ...(cachedPolicies[livePolicyCacheKey]?.domains || []),
    ...(cachedPolicies[demoPolicyCacheKey]?.domains || [])
  ];
  await reloadTabsForPolicyChanges(previouslyBlockedDomains, []);
}

async function clearEmployeeWebsitePolicy() {
  await clearLiveAndDemoPolicyRules();
  await chrome.storage.local.remove([livePolicyCacheKey, demoPolicyCacheKey]);
}

async function clearEmployeeSession() {
  await setWebsiteUsageCaptureState(false);
  await clearEmployeeWebsitePolicy();
  await chrome.storage.local.remove([
    authSessionKey,
    demoRegistrationDraftKey
  ]);
}

async function clearDemoSession() {
  await clearEmployeeSession();
}

async function ensureDemoAccess() {
  let enabled;
  try {
    enabled = await isExtensionDemoEnabled();
  } catch (error) {
    await clearDemoSession();
    throw error;
  }
  if (!enabled) {
    await clearDemoSession();
    throw new Error("Demo sign-in is disabled by your administrator.");
  }
}

async function applyBlockedDomains(domains, mode) {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  const cacheKey = mode === "demo" ? demoPolicyCacheKey : livePolicyCacheKey;
  const previousPolicy = (await chrome.storage.local.get(cacheKey))[cacheKey];
  const previousDomains = previousPolicy?.mode === mode && Array.isArray(previousPolicy.domains)
    ? previousPolicy.domains
    : [];
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing
    .filter((rule) => rule.id >= 1000 && rule.id < 2000)
    .map((rule) => rule.id);
  const uniqueDomains = [...new Set(domains.map(normalizePolicyDomain).filter(Boolean))];
  if (uniqueDomains.length > liveBlockingRuleIds.length) {
    throw new Error(`The website policy contains ${uniqueDomains.length} domains; the extension supports up to ${liveBlockingRuleIds.length}.`);
  }
  const addRules = uniqueDomains.map((domain, index) => ({
    id: liveBlockingRuleIds[index],
    priority: 1,
    action: {
      type: "block"
    },
    condition: {
      regexFilter: getBlockedDomainRegex(domain),
      resourceTypes: ["main_frame", "sub_frame"]
    }
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  await chrome.storage.local.set({
    [cacheKey]: {
      mode,
      domains: uniqueDomains,
      updated_at: new Date().toISOString()
    }
  });
  await reloadTabsForPolicyChanges(previousDomains, uniqueDomains);
}

async function syncWebsitePolicy() {
  const state = await getExtensionState();
  if (!state.signedIn) {
    await clearEmployeeWebsitePolicy();
    return;
  }
  if (state.registration.demo_mode) {
    await chrome.storage.local.remove(livePolicyCacheKey);
    if (!usesLocalDemoDashboardBridge()) {
      await applyBlockedDomains([], "demo");
      return;
    }
    const context = await getEmployeeSession(state);
    const workSessionKey = demoEmployeeStorageKey("loctivDemoWorkSession", context.employee.employee_number);
    const workSession = (await chrome.storage.local.get(workSessionKey))[workSessionKey];
    if (!isActiveWorkSession(workSession)) {
      await applyBlockedDomains([], "demo");
      return;
    }
    let policy;
    try {
      policy = await localDemoAdminRequest({
        type: "loctiv-demo-get-blocking-policy",
        email: state.email
      });
    } catch (error) {
      if (!/^Open (?:or refresh )?the local demo admin dashboard/i.test(error.message || "")) throw error;
      policy = { domains: [] };
    }
    await applyBlockedDomains(policy.domains || [], "demo");
    return;
  }
  await chrome.storage.local.remove(demoPolicyCacheKey);
  const context = await getEmployeeSession(state);
  const credential = await getDeviceCredential(state.registration.assignment_id, true);
  const workSession = await rpc("get_active_work_session_for_device", {
    p_device_id: state.registration.device_id,
    p_device_credential: credential
  }, context.session.access_token);
  if (!isActiveWorkSession(workSession)) {
    await applyBlockedDomains([], "live");
    return;
  }
  const policy = await rpc("get_live_website_policy", {
    p_device_id: state.registration.device_id,
    p_device_credential: credential
  }, context.session.access_token);
  await applyBlockedDomains((policy || []).map((row) => row.normalized_domain || row.domain), "live");
}

async function localDemoAdminRequest(message) {
  const tabs = await chrome.tabs.query({
    url: ["http://localhost/*", "http://127.0.0.1/*"]
  });
  let lastError = null;
  for (const tab of tabs) {
    if (!tab.id) continue;
    try {
      const response = await chrome.tabs.sendMessage(tab.id, message);
      if (response?.ok) return response.result;
      if (response?.error) lastError = new Error(response.error);
    } catch (error) {
      if (error.message && !/receiving end does not exist|could not establish connection/i.test(error.message)) lastError = error;
    }
  }
  if (lastError) throw lastError;
  throw new Error("Open or refresh the local demo admin dashboard, then sign in as administrator before using this Demo feature.");
}

async function getConfig() {
  const { supabaseUrl, supabaseAnonKey } = globalThis.LOCTIV_CONFIG || {};
  if (!supabaseUrl || !supabaseAnonKey) {
    throw new Error("LOCTIV's deployment configuration is unavailable. Contact your administrator.");
  }
  const url = new URL(supabaseUrl);
  if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
    throw new Error("The Supabase project URL must use HTTPS.");
  }
  return { baseUrl: url.href.replace(/\/+$/, ""), anonKey: supabaseAnonKey };
}

async function rpc(name, parameters, accessToken) {
  const config = await getConfig();
  const response = await fetch(`${config.baseUrl}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${accessToken || config.anonKey}`,
      "Content-Type": "application/json",
      Accept: "application/json"
    },
    body: JSON.stringify(parameters || {})
  });
  let result = null;
  if (response.status === 204) {
    if (!response.ok) throw new Error("Supabase request failed.");
    return null;
  }
  try {
    result = await response.json();
  } catch {
    throw new Error(`Supabase returned an unreadable response (${response.status}).`);
  }
  if (!response.ok) {
    throw new Error(result.message || result.msg || result.details || "Supabase request failed.");
  }
  return result;
}

async function getDeviceCredential(assignmentId, migrateLegacy = false) {
  if (!assignmentId) throw new Error("An active assignment is required to access the device credential.");
  const assignmentCredentialKey = `${credentialKey}:${assignmentId}`;
  const current = await chrome.storage.local.get([assignmentCredentialKey, credentialKey]);
  if (current[assignmentCredentialKey]) return current[assignmentCredentialKey];
  if (migrateLegacy && current[credentialKey]) {
    await chrome.storage.local.set({ [assignmentCredentialKey]: current[credentialKey] });
    return current[credentialKey];
  }
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const binary = Array.from(bytes, (byte) => String.fromCharCode(byte)).join("");
  const credential = btoa(binary);
  await chrome.storage.local.set({ [assignmentCredentialKey]: credential });
  return credential;
}

function openDeviceKeyDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("loctiv-device-identity", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("keys");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("Unable to open the secure device identity store."));
  });
}

async function getDeviceKeyPair(assignmentId, migrateLegacy = false) {
  if (!assignmentId) throw new Error("An active assignment is required to access the device key.");
  if (!deviceKeyPairPromises.has(assignmentId)) {
    const keyPairPromise = (async () => {
      const database = await openDeviceKeyDatabase();
      const stored = await new Promise((resolve, reject) => {
        const transaction = database.transaction("keys", "readonly");
        const request = transaction.objectStore("keys").get(`assignment:${assignmentId}`);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(new Error("Unable to read the device key pair."));
      });
      if (stored) {
        database.close();
        return stored;
      }

      const legacyKeyPair = migrateLegacy ? await new Promise((resolve, reject) => {
        const transaction = database.transaction("keys", "readonly");
        const request = transaction.objectStore("keys").get("current");
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(new Error("Unable to read the existing device key pair."));
      }) : null;
      if (legacyKeyPair) {
        await new Promise((resolve, reject) => {
          const transaction = database.transaction("keys", "readwrite");
          transaction.objectStore("keys").put(legacyKeyPair, `assignment:${assignmentId}`);
          transaction.oncomplete = resolve;
          transaction.onerror = () => reject(new Error("Unable to associate the existing device key."));
          transaction.onabort = () => reject(new Error("Device key association was interrupted."));
        });
        database.close();
        return legacyKeyPair;
      }

      const keyPair = await crypto.subtle.generateKey(
        { name: "ECDSA", namedCurve: "P-256" },
        false,
        ["sign", "verify"]
      );
      await new Promise((resolve, reject) => {
        const transaction = database.transaction("keys", "readwrite");
        transaction.objectStore("keys").put(keyPair, `assignment:${assignmentId}`);
        transaction.oncomplete = resolve;
        transaction.onerror = () => reject(new Error("Unable to securely store the device private key."));
        transaction.onabort = () => reject(new Error("Device private key storage was interrupted."));
      });
      database.close();
      return keyPair;
    })().catch((error) => {
      deviceKeyPairPromises.delete(assignmentId);
      throw error;
    });
    deviceKeyPairPromises.set(assignmentId, keyPairPromise);
  }
  return deviceKeyPairPromises.get(assignmentId);
}

async function getInstallationId() {
  const stored = await chrome.storage.local.get(installationIdKey);
  let installationId = stored[installationIdKey];
  if (typeof installationId !== "string" || installationId.length < 16) {
    installationId = crypto.randomUUID();
    await chrome.storage.local.set({ [installationIdKey]: installationId });
  }
  return installationId;
}

async function getDeviceIdentity(assignmentId, migrateLegacy = false) {
  const installationId = await getInstallationId();
  const keyPair = await getDeviceKeyPair(assignmentId, migrateLegacy);
  const publicKey = await crypto.subtle.exportKey("jwk", keyPair.publicKey);
  return { installationId, keyPair, publicKey };
}

async function deviceInformation() {
  const runtime = chrome.runtime.getManifest();
  let userAgentData = navigator.userAgentData || null;
  if (userAgentData?.getHighEntropyValues) {
    try {
      userAgentData = { ...userAgentData, ...await userAgentData.getHighEntropyValues(["platformVersion", "uaFullVersion", "fullVersionList"]) };
    } catch {
      userAgentData = navigator.userAgentData;
    }
  }
  const brands = userAgentData?.fullVersionList || userAgentData?.brands || [];
  const detectedBrand = brands.find((brand) => /Microsoft Edge/i.test(brand.brand))
    || brands.find((brand) => /Google Chrome|Chromium/i.test(brand.brand));
  const userAgent = navigator.userAgent;
  const browserMatch = /(?:Edg|Edge|Firefox|Chrome)\/([\d.]+)/.exec(userAgent);
  const browser = /Edg|Edge\//.test(userAgent) || /Microsoft Edge/i.test(detectedBrand?.brand || "")
    ? "Microsoft Edge"
    : /Firefox\//.test(userAgent) ? "Firefox"
      : detectedBrand ? (/Google Chrome/i.test(detectedBrand.brand) ? "Chrome" : "Chromium")
        : "Other";
  let operatingSystem = userAgentData?.platform || navigator.platform || "";
  if (/win/i.test(operatingSystem)) operatingSystem = "Windows";
  else if (/mac/i.test(operatingSystem)) operatingSystem = "macOS";
  else if (/linux/i.test(operatingSystem)) operatingSystem = "Linux";
  else if (!operatingSystem) operatingSystem = "Other";

  return {
    browser,
    browser_version: detectedBrand?.version || browserMatch?.[1] || null,
    operating_system: operatingSystem,
    os_version: userAgentData?.platformVersion || null,
    extension_version: runtime.version
  };
}

async function getEmployeeDeviceRegistration(session) {
  const installationId = await getInstallationId();
  const state = await rpc("get_employee_device_registration_state", {
    p_installation_id: installationId
  }, session.access_token);
  const platformInfo = await deviceInformation();
  if (state.status !== "active") {
    return { ...state, platform_info: platformInfo };
  }

  const identity = await getDeviceIdentity(state.assignment_id, true);
  const credential = await getDeviceCredential(state.assignment_id, true);
  const registration = await rpc("begin_employee_device_registration", {
    p_installation_id: identity.installationId,
    p_public_key: identity.publicKey,
    p_device_credential: credential,
    p_device_info: platformInfo
  }, session.access_token);
  return { ...state, ...registration, platform_info: platformInfo };
}

async function verifyDeviceChallenge(session, installationId, assignmentId) {
  const config = await getConfig();
  const headers = {
    apikey: config.anonKey,
    Authorization: `Bearer ${session.access_token}`,
    "Content-Type": "application/json",
    Accept: "application/json"
  };
  const callEndpoint = async (payload) => {
    const response = await fetch(`${config.baseUrl}/functions/v1/device-auth`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Device verification failed.");
    return result;
  };
  const challengeResponse = await callEndpoint({ action: "challenge", installation_id: installationId });
  const challenge = challengeResponse.challenge;
  if (!challenge?.challenge_id || !challenge.nonce || !challenge.device_id
    || challenge.assignment_id !== assignmentId || challenge.installation_id !== installationId) {
    throw new Error("The server returned an invalid device challenge.");
  }
  const identity = await getDeviceIdentity(assignmentId, true);
  const proof = new TextEncoder().encode([
    "LOCTIV_DEVICE_CHALLENGE_V1",
    challenge.challenge_id,
    challenge.nonce,
    session.user.id,
    challenge.device_id,
    identity.installationId,
    challenge.assignment_id
  ].join("\n"));
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    identity.keyPair.privateKey,
    proof
  );
  const signatureBase64 = btoa(Array.from(new Uint8Array(signature), (byte) => String.fromCharCode(byte)).join(""));
  const verification = await callEndpoint({
    action: "verify",
    challenge_id: challenge.challenge_id,
    signature: signatureBase64
  });
  return verification.authorized === true ? verification : null;
}

async function authenticateEmployee(email, password) {
  const config = await getConfig();
  const response = await fetch(`${config.baseUrl}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: config.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  const session = await response.json();
  if (!response.ok) throw new Error("Invalid email or password.");
  return session;
}

function employeeRoleAccessMessage(role) {
  if (role === "administrator") {
    return "Administrator accounts cannot sign in to the employee extension. Use the LOCTIV Admin dashboard.";
  }
  return "Only employee and IT Staff accounts with an assigned laptop can use this extension.";
}

async function refreshEmployeeSession(session) {
  if (!session.refresh_token) throw new Error("Your employee session expired. Sign in again.");
  const config = await getConfig();
  const response = await fetch(`${config.baseUrl}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: config.anonKey, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: session.refresh_token })
  });
  const refreshed = await response.json();
  if (!response.ok) throw new Error("Your employee session expired. Sign in again.");
  return refreshed;
}

async function supabaseRest(table, parameters, session, method = "GET", payload = null, prefer = "return=representation") {
  const config = await getConfig();
  const url = new URL(`${config.baseUrl}/rest/v1/${encodeURIComponent(table)}`);
  Object.entries(parameters || {}).forEach(([key, value]) => url.searchParams.set(key, value));
  const response = await fetch(url.href, {
    method,
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      Prefer: prefer
    },
    body: method === "GET" || method === "DELETE" ? undefined : JSON.stringify(payload)
  });
  let result = null;
  if (response.status !== 204) {
    try {
      result = await response.json();
    } catch {
      throw new Error(`Supabase returned an unreadable ${table} response.`);
    }
  }
  if (!response.ok) throw new Error(result?.message || result?.msg || result?.details || `Unable to access ${table}.`);
  return result;
}

async function getEmployeeSession(extensionState) {
  const state = extensionState || await getExtensionState();
  if (!state.signedIn) throw new Error("Sign in with an active device assignment first.");
  if (state.registration.demo_mode) await ensureDemoAccess();
  const session = (await chrome.storage.local.get(authSessionKey))[authSessionKey];
  if (state.registration.demo_mode) {
    const employee = localDemoEmployees[session?.user?.email?.toLowerCase()] || localDemoEmployees["employee@loctiv.demo"];
    return {
      state,
      session: null,
      employee: {
        id: employee.employee_number === "DEMO-002" ? "demo-employee-002" : "demo-employee-001",
        profile_id: `demo-profile-${employee.employee_number.slice(-3)}`,
        employee_number: employee.employee_number,
        name: employee.name
      }
    };
  }
  const employees = await supabaseRest("employees", {
    select: "id,profile_id,employee_number,department,position",
    profile_id: `eq.${session.user.id}`,
    status: "eq.active",
    limit: "1"
  }, session);
  if (!employees.length) throw new Error("No active user record is linked to this account.");
  const profiles = await supabaseRest("profiles", {
    select: "full_name,role",
    id: `eq.${session.user.id}`,
    limit: "1"
  }, session);
  if (!["employee", "it_staff"].includes(profiles[0]?.role)) {
    throw new Error("Only employee and IT Staff accounts with an assigned laptop can use this browser extension.");
  }
  return {
    state,
    session,
    employee: { ...employees[0], name: profiles[0]?.full_name || session.user.email }
  };
}

async function getEmployeeSettings() {
  const state = await getExtensionState();
  if (!state.signedIn) throw new Error("Sign in with an active device assignment to view account settings.");
  const { session, employee } = await getEmployeeSession(state);
  const platform = state.registration.platform_info || await deviceInformation();
  return {
    account: {
      name: employee.name,
      employee_id: employee.employee_number,
      email: session?.user?.email || state.email || "",
      status: "Active"
    },
    device: {
      device_id: state.registration.device_id,
      asset_id: state.registration.asset_id,
      brand: state.registration.brand,
      model: state.registration.model,
      serial_number: state.registration.serial_number,
      browser: platform.browser,
      browser_version: platform.browser_version,
      operating_system: platform.operating_system,
      os_version: platform.os_version,
      extension_version: platform.extension_version,
      registration_status: "Approved",
      registration_date: state.registration.registration_date,
      last_verified_at: state.registration.last_verified_at
    }
  };
}

function demoTicketSeed() {
  return [
    {
      id: "demo-ticket-000001",
      ticket_number: 1,
      number: "TKT-000001",
      subject: "Extension is not syncing",
      description: "The extension status has not refreshed since signing in.",
      category_id: "demo-category-extension",
      category: "Browser Extension Issue",
      status: "open",
      priority_id: "demo-priority-medium",
      priority: "Medium",
      created_at: "2026-12-08T05:30:00.000Z",
      messages: []
    },
    {
      id: "demo-ticket-000002",
      ticket_number: 2,
      number: "TKT-000002",
      subject: "Unable to access work account",
      description: "Please help me verify my account access.",
      category_id: "demo-category-account",
      category: "Account and Login",
      status: "in_progress",
      priority_id: "demo-priority-high",
      priority: "High",
      created_at: "2026-12-07T08:15:00.000Z",
      messages: []
    }
  ];
}

async function getDemoTickets() {
  const employeeNumber = await getCurrentDemoEmployeeNumber();
  const ticketsKey = demoEmployeeStorageKey(demoTicketsKey, employeeNumber);
  const cleanupKey = `${ticketsKey}-cleanup-v4`;
  const legacyCleanupKey = `${demoTicketsKey}-legacy-cleanup-v3`;
  const stored = await chrome.storage.local.get([ticketsKey, cleanupKey, demoTicketsKey, legacyCleanupKey]);
  if (Array.isArray(stored[demoTicketsKey])) {
    await chrome.storage.local.remove([demoTicketsKey, legacyCleanupKey]);
  }
  if (!Array.isArray(stored[ticketsKey])) {
    const seededTickets = demoTicketSeed();
    await chrome.storage.local.set({ [ticketsKey]: seededTickets, [cleanupKey]: true });
    return seededTickets;
  }

  const legacyDemoIds = new Set([
    "demo-ticket-000005", "demo-ticket-000006",
    "demo-ticket-000007", "demo-ticket-000008"
  ]);
  let tickets = stored[ticketsKey]
    .filter((ticket) => !legacyDemoIds.has(ticket.id)
      && !/^TKT-00000[5-8]$/i.test(String(ticket.number || ""))
      && !/^MND-00000[5-8]$/i.test(String(ticket.number || "")))
    .map((ticket) => ({
      ...ticket,
      number: typeof ticket.number === "string" && ticket.number.startsWith("MND-")
        ? `TKT-${ticket.number.slice(4)}`
        : ticket.number,
      messages: Array.isArray(ticket.messages)
        ? ticket.messages.filter((message) => message.body !== ticket.description)
        : []
    }));

  for (const seed of demoTicketSeed()) {
    if (!tickets.some((ticket) => ticket.number === seed.number)) tickets.push(seed);
  }
  tickets.sort((left, right) => new Date(right.created_at) - new Date(left.created_at));
  if (!stored[cleanupKey] || tickets.length !== stored[ticketsKey].length) {
    await chrome.storage.local.set({ [ticketsKey]: tickets, [cleanupKey]: true });
  }
  return tickets;
}

async function storeDemoTickets(tickets) {
  const employeeNumber = await getCurrentDemoEmployeeNumber();
  await chrome.storage.local.set({
    [demoEmployeeStorageKey(demoTicketsKey, employeeNumber)]: tickets
  });
}

async function getEmployeeDashboard(extensionState) {
  const context = await getEmployeeSession(extensionState);
  if (!context.session) {
    const tickets = await getDemoTickets();
    const workSessionKey = demoEmployeeStorageKey("loctivDemoWorkSession", context.employee.employee_number);
    const blockedAttemptsKey = demoEmployeeStorageKey("loctivDemoBlockedAttempts", context.employee.employee_number);
    const demoSession = (await chrome.storage.local.get(workSessionKey))[workSessionKey] || null;
    const assignedSchedule = {
      schedule_name: "Day Shift",
      schedule: "08:00-17:00",
      schedule_start_time: "08:00:00",
      schedule_end_time: "17:00:00",
      schedule_days: "Monday, Tuesday, Wednesday, Thursday, Friday"
    };
    const demoBlocked = (await chrome.storage.local.get(blockedAttemptsKey))[blockedAttemptsKey];
    return {
      employee: context.employee.name,
      device_id: context.state.registration.device_id,
      device_asset_id: context.state.registration.asset_id,
      device_model: context.state.registration.model,
      schedule: assignedSchedule.schedule,
      schedule_name: assignedSchedule.schedule_name,
      schedule_start_time: assignedSchedule.schedule_start_time || null,
      schedule_end_time: assignedSchedule.schedule_end_time || null,
      schedule_days: assignedSchedule.schedule_days || "",
      work_session: demoSession,
      website_visits: 0,
      blocked_count: Number(demoBlocked) || 0,
      last_sync: null,
      open_tickets: tickets.filter((ticket) => !["resolved", "closed"].includes(ticket.status)).length
    };
  }

  const { session, employee, state } = context;
  const after = new Date(Date.now() - 7 * 86400000).toISOString();
  const manilaDate = currentManilaDateDetails();
  const today = manilaDate.date;
  const dayOfWeek = manilaDate.weekday;
  const [workSessions, usage, blocked, tickets, heartbeats, dailyAssignments, legacySchedules] = await Promise.all([
    supabaseRest("work_sessions", {
      select: "id,status,clock_in_at,clock_out_at,schedule_id,updated_at",
      employee_id: `eq.${employee.id}`,
      status: "in.(working,idle,lunch,overtime,extended,scheduled)",
      order: "clock_in_at.desc.nullslast",
      limit: "1"
    }, session).catch(() => []),
    supabaseRest("website_usage_logs", {
      select: "id",
      employee_id: `eq.${employee.id}`,
      visited_at: `gte.${after}`,
      limit: "1000"
    }, session).catch(() => []),
    supabaseRest("website_block_events", {
      select: "id",
      employee_id: `eq.${employee.id}`,
      attempted_at: `gte.${after}`,
      limit: "1000"
    }, session).catch(() => []),
    supabaseRest("tickets", {
      select: "id",
      employee_id: `eq.${employee.id}`,
      status: "in.(open,in_progress,waiting)",
      limit: "1000"
    }, session).catch(() => []),
    supabaseRest("heartbeat_logs", {
      select: "received_at",
      employee_id: `eq.${employee.id}`,
      order: "received_at.desc",
      limit: "1"
    }, session).catch(() => []),
    supabaseRest("employee_daily_schedule_assignments", {
      select: "template_schedule_id,schedule_date",
      employee_id: `eq.${employee.id}`,
      schedule_date: `gte.${manilaDate.previousDate}`,
      and: `(schedule_date.lte.${today})`,
      order: "schedule_date.desc",
      limit: "2"
    }, session).catch(() => []),
    supabaseRest("schedules", {
      select: "id,name,timezone",
      employee_id: `eq.${employee.id}`,
      status: "eq.active",
      order: "updated_at.desc",
      limit: "1"
    }, session).catch(() => [])
  ]);

  const ruleScheduleIds = [...new Set([
    ...dailyAssignments.map((assignment) => assignment.template_schedule_id),
    workSessions[0]?.schedule_id,
    legacySchedules[0]?.id
  ].filter(Boolean))];
  const scheduleRules = ruleScheduleIds.length
    ? await supabaseRest("daily_schedule_rules", {
      select: "schedule_id,weekday,enabled,start_time,end_time,overnight",
      schedule_id: `in.(${ruleScheduleIds.join(",")})`,
      limit: String(ruleScheduleIds.length * 7)
    }, session).catch(() => [])
    : [];
  const selectedAssignment = selectDashboardScheduleAssignment(dailyAssignments, scheduleRules, manilaDate);
  let schedule = null;
  let scheduleStartTime = null;
  let scheduleEndTime = null;
  let scheduleDays = "";
  const scheduleId = selectedAssignment.assignment?.template_schedule_id
    || workSessions[0]?.schedule_id
    || legacySchedules[0]?.id;
  if (scheduleId) {
    const schedules = await supabaseRest("schedules", {
      select: "id,name,timezone",
      id: `eq.${scheduleId}`,
      limit: "1"
    }, session).catch(() => []);
    schedule = schedules[0] || legacySchedules[0] || null;
  }
  let scheduleText = schedule?.name || "No schedule assigned";
  if (schedule) {
    const weekdayNumber = (value) => {
      if (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 6) return Number(value);
      const weekdayNames = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
      const weekdayText = String(value || "").trim().slice(0, 3).toLowerCase();
      const index = weekdayNames.indexOf(weekdayText);
      return index < 0 ? null : index;
    };
    const isEnabled = (item) => item.enabled === true
      || (item.enabled === undefined && Boolean(item.start_time || item.end_time));
    const rules = scheduleRules.filter((item) => item.schedule_id === schedule.id);
    const enabledRules = rules.filter(isEnabled);
    const rule = selectedAssignment.assignment?.template_schedule_id === schedule.id
      ? selectedAssignment.rule
      : enabledRules.find((item) => weekdayNumber(item.weekday) === dayOfWeek);
    const visibleDays = enabledRules
      .map((item) => weekdayNumber(item.weekday))
      .filter((weekday) => weekday !== null)
      .sort((left, right) => left - right);
    if (!visibleDays.length && rule) visibleDays.push(dayOfWeek);
    const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const daysText = visibleDays.length
      ? ` · ${visibleDays.map((weekday) => dayNames[weekday]).join(", ")}`
      : "";
    scheduleDays = visibleDays.map((weekday) => dayNames[weekday]).join(", ");
    if (rule) {
      scheduleStartTime = rule.start_time || null;
      scheduleEndTime = rule.end_time || null;
      scheduleText = `${rule.start_time?.slice(0, 5) || "—"}–${rule.end_time?.slice(0, 5) || "—"}${rule.overnight ? " · Overnight" : ""}${daysText}`;
    }
  }

  const sessionRow = workSessions[0] || null;
  const heartbeat = heartbeats[0]?.received_at || null;
  return {
    employee: employee.name || state.email,
    device_id: state.registration.device_id,
    device_asset_id: state.registration.asset_id,
    device_model: state.registration.model,
    schedule: scheduleText,
    schedule_name: schedule?.name || "Schedule",
    schedule_start_time: scheduleStartTime,
    schedule_end_time: scheduleEndTime,
    schedule_days: scheduleDays,
    work_session: sessionRow,
    device_connected: true,
    website_visits: usage.length,
    blocked_count: blocked.length,
    last_sync: heartbeat,
    open_tickets: tickets.length
  };
}

async function getEmployeeTickets() {
  const context = await getEmployeeSession();
  if (!context.session) {
    const tickets = await getDemoTickets();
    return tickets.sort((left, right) => new Date(right.created_at) - new Date(left.created_at));
  }
  const { session, employee } = context;
  const tickets = await supabaseRest("tickets", {
    select: "id,ticket_number,subject,description,status,priority,priority_id,priority_name_snapshot,category_id,category_name_snapshot,created_at,updated_at",
    employee_id: `eq.${employee.id}`,
    order: "created_at.desc"
  }, session);
  const categories = await supabaseRest("ticket_categories", { select: "id,name" }, session);
  const categoriesById = new Map(categories.map((category) => [category.id, category.name]));
  return tickets.map((ticket) => ({
    ...ticket,
    number: `TKT-${String(ticket.ticket_number).padStart(6, "0")}`,
    category: ticket.category_name_snapshot || categoriesById.get(ticket.category_id) || "Support",
    priority: ticket.priority_name_snapshot || ticket.priority
  }));
}

async function getEmployeeTicket(ticketId) {
  const context = await getEmployeeSession();
  if (!context.session) {
    const ticket = (await getDemoTickets()).find((item) => item.id === ticketId);
    if (!ticket) throw new Error("Ticket not found.");
    return ticket;
  }
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(ticketId)) throw new Error("Invalid ticket reference.");
  const { session, employee } = context;
  const tickets = await supabaseRest("tickets", {
    select: "id,ticket_number,subject,description,status,priority,priority_id,priority_name_snapshot,category_id,category_name_snapshot,created_at,updated_at,employee_id",
    id: `eq.${ticketId}`,
    employee_id: `eq.${employee.id}`,
    limit: "1"
  }, session);
  const ticket = tickets[0];
  if (!ticket) throw new Error("Ticket not found.");
  const [messages, categories, attachments] = await Promise.all([
    supabaseRest("ticket_messages", {
      select: "id,author_profile_id,body,created_at",
      ticket_id: `eq.${ticket.id}`,
      order: "created_at.asc"
    }, session),
    supabaseRest("ticket_categories", { select: "id,name" }, session),
    supabaseRest("ticket_attachments", {
      select: "id,uploaded_by,file_name,mime_type,file_size,storage_path,created_at",
      ticket_id: `eq.${ticket.id}`,
      order: "created_at.asc"
    }, session)
  ]);
  const attachmentsWithUrls = await Promise.all(attachments.map(async (attachment) => ({
    ...attachment,
    signed_url: await getTicketAttachmentSignedUrl(attachment.storage_path, session)
  })));
  return {
    ...ticket,
    number: `TKT-${String(ticket.ticket_number).padStart(6, "0")}`,
    category: ticket.category_name_snapshot || categories.find((category) => category.id === ticket.category_id)?.name || "Support",
    priority: ticket.priority_name_snapshot || ticket.priority,
    current_profile_id: session.user.id,
    messages,
    attachments: attachmentsWithUrls
  };
}

async function getTicketAttachmentSignedUrl(storagePath, session) {
  const config = await getConfig();
  const encodedPath = String(storagePath).split("/").map(encodeURIComponent).join("/");
  const response = await fetch(`${config.baseUrl}/storage/v1/object/sign/ticket-attachments/${encodedPath}`, {
    method: "POST",
    headers: {
      apikey: config.anonKey,
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ expiresIn: 300 })
  });
  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error(`Supabase returned an unreadable attachment URL response (${response.status}).`);
  }
  if (!response.ok) throw new Error(result.message || "Unable to open ticket attachment.");
  if (typeof result.signedURL !== "string" || !result.signedURL) {
    throw new Error("Supabase did not return a signed ticket attachment URL.");
  }
  if (/^https?:\/\//i.test(result.signedURL)) return result.signedURL;
  if (result.signedURL.startsWith("/object/")) {
    return `${config.baseUrl}/storage/v1${result.signedURL}`;
  }
  return new URL(result.signedURL, `${config.baseUrl}/storage/v1/`).href;
}

function ticketCategoriesWithAvailablePriorities(categories, mappings) {
  const prioritiesByCategory = new Map();
  (Array.isArray(mappings) ? mappings : []).forEach(({ category_id, priority_id }) => {
    if (!category_id || !priority_id) return;
    const priorityIds = prioritiesByCategory.get(category_id) || [];
    if (!priorityIds.includes(priority_id)) priorityIds.push(priority_id);
    prioritiesByCategory.set(category_id, priorityIds);
  });
  return categories.map((category) => ({
    ...category,
    available_priority_ids: prioritiesByCategory.get(category.id) || []
  }));
}

async function getLocalDemoTicketConfiguration() {
  if (!usesLocalDemoDashboardBridge()) return null;
  const configuration = await localDemoAdminRequest({
    type: "loctiv-demo-get-ticket-configuration"
  });
  if (!Array.isArray(configuration?.categories) || !Array.isArray(configuration?.priorities)) {
    throw new Error("The local Demo ticket configuration is invalid.");
  }
  return configuration;
}

async function getTicketCategories() {
  const context = await getEmployeeSession();
  if (!context.session) {
    const configuration = await getLocalDemoTicketConfiguration();
    if (configuration) return configuration.categories;
    const priorities = {
      low: "demo-priority-low",
      medium: "demo-priority-medium",
      high: "demo-priority-high",
      urgent: "demo-priority-urgent"
    };
    return [
      { id: "demo-category-account", name: "Account and Login", description: "Sign-in, password, and employee account access.", is_active: true, default_priority_id: priorities.medium, available_priority_ids: [priorities.low, priorities.medium, priorities.high] },
      { id: "demo-category-extension", name: "Browser Extension Issue", description: "Extension installation, syncing, or functionality.", is_active: true, default_priority_id: priorities.medium, available_priority_ids: [priorities.low, priorities.medium, priorities.high, priorities.urgent] },
      { id: "demo-category-website", name: "Website Blocking", description: "Website access and blocking policy issues.", is_active: true, default_priority_id: priorities.high, available_priority_ids: [priorities.medium, priorities.high, priorities.urgent] },
      { id: "demo-category-hardware", name: "Hardware", description: "Assigned laptop and peripheral issues.", is_active: true, default_priority_id: priorities.low, available_priority_ids: [priorities.low, priorities.medium, priorities.high] },
      { id: "demo-category-other", name: "Other", description: "Other employee support requests.", is_active: true, default_priority_id: priorities.low, available_priority_ids: [priorities.low, priorities.medium] }
    ];
  }
  const [categories, mappings] = await Promise.all([
    supabaseRest("ticket_categories", {
      select: "id,name,is_active,default_priority_id",
      is_active: "eq.true",
      order: "name.asc"
    }, context.session),
    rpc("get_employee_ticket_category_priorities", {}, context.session.access_token)
  ]);
  return ticketCategoriesWithAvailablePriorities(categories, mappings);
}

async function getTicketPriorities() {
  const context = await getEmployeeSession();
  if (!context.session) {
    const configuration = await getLocalDemoTicketConfiguration();
    if (configuration) return configuration.priorities;
    return [
      { id: "demo-priority-low", name: "Low", description: "", display_color: "#22C55E", display_order: 1, is_active: true },
      { id: "demo-priority-medium", name: "Medium", description: "", display_color: "#3B82F6", display_order: 2, is_active: true },
      { id: "demo-priority-high", name: "High", description: "", display_color: "#F59E0B", display_order: 3, is_active: true },
      { id: "demo-priority-urgent", name: "Urgent", description: "", display_color: "#EF4444", display_order: 4, is_active: true }
    ];
  }
  return supabaseRest("ticket_priorities", {
    select: "id,name,display_color,display_order",
    is_active: "eq.true",
    order: "display_order.asc,name.asc"
  }, context.session);
}

async function createEmployeeTicket(payload) {
  const context = await getEmployeeSession();
  if (!context.session) {
    const tickets = await getDemoTickets();
    const existingTicket = tickets.find((ticket) => ticket.submission_id === payload.submission_id);
    if (existingTicket) return existingTicket;
    const latestTicketNumber = tickets.reduce((max, ticket) =>
      Math.max(max, Number(ticket.ticket_number) || Number(String(ticket.number || "").replace(/^TKT-/i, "")) || 0), 0);
    const ticketNumber = latestTicketNumber + 1;
    const ticket = {
      id: `demo-ticket-${String(ticketNumber).padStart(6, "0")}`,
      ticket_number: ticketNumber,
      number: `TKT-${String(ticketNumber).padStart(6, "0")}`,
      submission_id: payload.submission_id,
      subject: payload.subject,
      description: payload.description,
      category: payload.category,
      category_id: payload.category_id,
      priority_id: payload.priority_id,
      status: "open",
      priority: payload.priority || "Medium",
      created_at: new Date().toISOString(),
      messages: []
    };
    tickets.unshift(ticket);
    await storeDemoTickets(tickets);
    return ticket;
  }
  const description = [
    payload.description,
    payload.affected ? `Affected website or application: ${payload.affected}` : "",
    payload.started ? `Issue started: ${payload.started}` : "",
    payload.steps ? `Steps already tried: ${payload.steps}` : ""
  ].filter(Boolean).join("\n\n");
  const submissionId = String(payload.submission_id || "");
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(submissionId)) {
    throw new Error("The ticket submission reference is invalid. Retry submitting the report.");
  }
  const tickets = await supabaseRest("tickets", {
    on_conflict: "employee_id,submission_id"
  }, context.session, "POST", [{
    employee_id: context.employee.id,
    category_id: payload.category_id,
    priority_id: payload.priority_id,
    submission_id: submissionId,
    subject: payload.subject,
    description,
    status: "open"
  }], "resolution=ignore-duplicates,return=representation");
  const ticket = tickets[0] || (await supabaseRest("tickets", {
    select: "id,ticket_number,employee_id,category_id,category_name_snapshot,priority,priority_id,priority_name_snapshot,status,subject,description,created_at,updated_at",
    employee_id: `eq.${context.employee.id}`,
    submission_id: `eq.${submissionId}`,
    limit: "1"
  }, context.session))[0];
  if (!ticket) throw new Error("Ticket submission was not confirmed. Retry using the same report.");
  return {
    ...ticket,
    number: `TKT-${String(ticket.ticket_number).padStart(6, "0")}`,
    category: payload.category,
    priority: payload.priority || "Medium"
  };
}

async function replyToEmployeeTicket(payload) {
  const context = await getEmployeeSession();
  if (!context.session) {
    const tickets = await getDemoTickets();
    const ticket = tickets.find((item) => item.id === payload.ticket_id);
    if (!ticket) throw new Error("Ticket not found.");
    if (["resolved", "closed"].includes(String(ticket.status || "").toLowerCase())) {
      throw new Error("This ticket is closed and cannot receive replies.");
    }
    ticket.messages ||= [];
    ticket.messages.push({ id: `demo-message-${Date.now()}`, body: payload.body, author: "You", created_at: new Date().toISOString() });
    await storeDemoTickets(tickets);
    return ticket;
  }
  const { session } = context;
  const ticket = await getEmployeeTicket(payload.ticket_id);
  if (["resolved", "closed"].includes(String(ticket.status || "").toLowerCase())) {
    throw new Error("This ticket is closed and cannot receive replies.");
  }
  await supabaseRest("ticket_messages", {}, session, "POST", [{
    ticket_id: ticket.id,
    author_profile_id: session.user.id,
    body: payload.body
  }]);
  return getEmployeeTicket(payload.ticket_id);
}

async function getExtensionState() {
  let session = (await chrome.storage.local.get(authSessionKey))[authSessionKey] || null;
  if (!session) return { registration: null, signedIn: false };
  if (session.demo_mode) {
    try {
      await ensureDemoAccess();
    } catch (error) {
      return {
        registration: { status: "unavailable", error: error.message || "Demo access could not be verified." },
        signedIn: false,
        error: error.message || "Demo access could not be verified."
      };
    }
    if (!Object.prototype.hasOwnProperty.call(localDemoEmployees, session.user?.email?.toLowerCase())) {
      await clearDemoSession();
      return {
        registration: { status: "account_inactive" },
        signedIn: false,
        email: session.user?.email || ""
      };
    }
    try {
      const registration = await getDemoRegistration(session.user.email);
      if (["no_assignment", "account_inactive", "session_revoked", "terminated", "revoked"].includes(registration.status)) {
        await clearDemoSession();
        return { registration, signedIn: false, email: session.user.email };
      }
      const storedDraft = (await chrome.storage.local.get(demoRegistrationDraftKey))[demoRegistrationDraftKey];
      if (registration.status === "unregistered" || registration.status === "rejected") {
        if (storedDraft?.assignment_id === registration.assignment_id) {
          return {
            registration: {
              ...registration,
              ...storedDraft,
              status: "generated",
              demo_mode: true
            },
            signedIn: false,
            email: session.user.email
          };
        }
        if (storedDraft) await chrome.storage.local.remove(demoRegistrationDraftKey);
      }
      return {
        registration: { ...registration, demo_mode: true },
        signedIn: registration.status === "active",
        email: session.user.email
      };
    } catch (error) {
      await clearDemoSession();
      return {
        registration: { status: "unavailable", error: error.message || "Unable to check the local demo assignment." },
        signedIn: false,
        email: session.user.email
      };
    }
  }
  try {
    if (session.expires_at && session.expires_at * 1000 <= Date.now() + 30000) {
      session = await refreshEmployeeSession(session);
      await chrome.storage.local.set({ [authSessionKey]: session });
    }
    const registration = await getEmployeeDeviceRegistration(session);
    if (["session_revoked", "account_inactive", "no_assignment", "role_ineligible", "terminated", "revoked"].includes(registration.status)) {
      await clearEmployeeSession();
      return { registration, signedIn: false, email: session.user?.email || "" };
    }
    if (registration.status !== "active") {
      return { registration, signedIn: false, email: session.user?.email || "" };
    }
    const identity = await getDeviceIdentity(registration.assignment_id, true);
    const verification = await verifyDeviceChallenge(session, identity.installationId, registration.assignment_id);
    if (!verification) {
      return {
        registration: { ...registration, status: "device_mismatch" },
        signedIn: false,
        email: session.user?.email || ""
      };
    }
    return {
      registration: { ...registration, last_verified_at: verification.verified_at || registration.last_verified_at },
      signedIn: true,
      email: session.user?.email || ""
    };
  } catch (error) {
    const message = error.message || "Device verification is unavailable.";
    const denied = /this device is not authorized|device is no longer assigned|device signature could not be verified/i.test(message);
    return {
      registration: { status: denied ? "device_mismatch" : "unavailable", error: message },
      signedIn: false,
      error: message
    };
  }
}

async function getExtensionHomeData(extensionState) {
  const state = extensionState || await getExtensionState();
  if (!state.signedIn) throw new Error("Sign in with an active device assignment to view Home.");
  const dashboard = await getEmployeeDashboard(state);
  const platform = state.registration.platform_info || await deviceInformation();
  const deviceDetails = {
    browser: platform.browser || null,
    browser_version: platform.browser_version || null,
    operating_system: platform.operating_system || null,
    os_version: platform.os_version || null,
    extension_version: platform.extension_version || chrome.runtime.getManifest().version
  };
  if (state.registration.demo_mode) {
    return {
      registration: state.registration,
      employee: dashboard.employee,
      demo_mode: true,
      dashboard: { ...dashboard, ...deviceDetails },
      release: {
        version: chrome.runtime.getManifest().version,
        extension_title: "Local demo",
        extension_summary: "Review your managed device, work session, and support tickets.",
        extension_features: ["Device registration and employee assignment demo is enabled."],
        extension_bug_fixes: [],
        extension_improvements: [
          {
            title: "Password Visibility",
            description: "Show or hide your password on the employee extension sign-in screen before submitting credentials."
          }
        ]
      }
    };
  }

  let release = null;
  try {
    const config = await getConfig();
    const session = (await chrome.storage.local.get(authSessionKey))[authSessionKey];
    const url = new URL(`${config.baseUrl}/rest/v1/extension_versions`);
    url.searchParams.set("select", "version,release_date,extension_title,extension_summary,extension_features,extension_bug_fixes,extension_improvements");
    url.searchParams.set("is_published", "eq.true");
    url.searchParams.set("order", "release_date.desc");
    url.searchParams.set("limit", "1");
    const response = await fetch(url.href, {
      headers: {
        apikey: config.anonKey,
        Authorization: `Bearer ${session.access_token}`,
        Accept: "application/json"
      }
    });
    const releases = await response.json();
    if (response.ok) release = Array.isArray(releases) ? releases[0] || null : null;
  } catch (error) {
    console.error("Unable to load extension release notes.", error);
  }
  return {
    registration: state.registration,
    employee: dashboard.employee || state.email,
    demo_mode: false,
    dashboard: { ...dashboard, ...deviceDetails },
    release
  };
}

async function storeEmployeeTicketAttachment(payload) {
  const allowedMimeTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
  const fileSize = Number(payload.file_size);
  if (!payload.ticket_id || !payload.file_name || typeof payload.file_name !== "string"
    || payload.file_name.length > 255 || /[\\/\u0000-\u001f]/.test(payload.file_name)) {
    throw new Error("Attachment details are invalid.");
  }
  if (!allowedMimeTypes.includes(payload.mime_type) || !Number.isInteger(fileSize)
    || fileSize <= 0 || fileSize > 10 * 1024 * 1024) {
    throw new Error("Attachments must be a supported image or PDF no larger than 10 MB.");
  }
  const context = await getEmployeeSession();
  if (!context.session) {
    if (typeof payload.storage_path !== "string" || !payload.storage_path.startsWith("local-demo/")) {
      throw new Error("Attachment storage path is invalid.");
    }
    const tickets = await getDemoTickets();
    const ticket = tickets.find((item) => item.id === payload.ticket_id);
    if (!ticket) throw new Error("Ticket not found.");
    ticket.attachments ||= [];
    ticket.attachments.push(payload.file_name);
    await storeDemoTickets(tickets);
    return { ok: true };
  }
  const expectedPathPrefix = `${context.session.user.id}/${payload.ticket_id}/`;
  if (typeof payload.storage_path !== "string" || !payload.storage_path.startsWith(expectedPathPrefix)
    || payload.storage_path.includes("..")) {
    throw new Error("Attachment storage path is invalid for this employee ticket.");
  }
  await getEmployeeTicket(payload.ticket_id);
  await supabaseRest("ticket_attachments", {}, context.session, "POST", [{
    ticket_id: payload.ticket_id,
    uploaded_by: context.session.user.id,
    file_name: payload.file_name,
    mime_type: payload.mime_type,
    file_size: fileSize,
    storage_path: payload.storage_path
  }]);
  return { ok: true };
}

async function getEmployeeEnrollmentContext() {
  let session = (await chrome.storage.local.get(authSessionKey))[authSessionKey] || null;
  if (!session) throw new Error("Sign in with your employee or IT Staff account first.");
  if (session.demo_mode) {
    const state = await getExtensionState();
    if (!state.signedIn && !state.registration?.assignment_id) {
      throw new Error(state.registration?.error || "Assign a laptop to this demo employee before registering a device.");
    }
    return { session, registration: state.registration };
  }
  if (session.expires_at && session.expires_at * 1000 <= Date.now() + 30000) {
    session = await refreshEmployeeSession(session);
    await chrome.storage.local.set({ [authSessionKey]: session });
  }
  const registration = await getEmployeeDeviceRegistration(session);
  if (registration.status === "no_assignment") {
    throw new Error("No device has been assigned to your account. Please contact your administrator.");
  }
  return { session, registration };
}

async function syncEmployeeMonitoring() {
  if (!chrome.idle?.queryState || !chrome.idle?.setDetectionInterval) return;
  const state = await getExtensionState();
  if (!state.signedIn) {
    await setWebsiteUsageCaptureState(false);
    return;
  }

  let demoPolicy = null;
  if (state.registration.demo_mode && usesLocalDemoDashboardBridge()) {
    demoPolicy = await localDemoAdminRequest({
      type: "loctiv-demo-get-blocking-policy",
      email: state.email
    });
  }
  if (state.registration.demo_mode && demoPolicy?.sync_enabled === false) {
    await setWebsiteUsageCaptureState(false);
    chrome.idle.setDetectionInterval(24 * 60 * 60);
    await chrome.storage.local.remove(demoPolicyCacheKey);
    await clearLiveAndDemoPolicyRules();
    return;
  }

  await syncWebsitePolicy().catch((error) => console.error("Unable to synchronize website policy.", error));

  const activityContext = state.registration.demo_mode
    ? null
    : await getEmployeeSession(state);
  if (!state.registration.demo_mode) {
    const syncEnabled = await rpc(
      "get_employee_monitoring_sync_enabled",
      {},
      activityContext.session.access_token
    );
    if (syncEnabled !== true) {
      await setWebsiteUsageCaptureState(false);
      chrome.idle.setDetectionInterval(24 * 60 * 60);
      return;
    }
  }
  const sessionActivityTrackingEnabled = state.registration.demo_mode
    ? demoPolicy?.monitoring_enabled !== false && demoPolicy?.browser_monitoring !== false
    : await rpc(
      "get_employee_session_activity_tracking_enabled",
      {},
      activityContext.session.access_token
    );
  const browserMonitoringEnabled = state.registration.demo_mode
    ? demoPolicy?.browser_monitoring !== false
    : sessionActivityTrackingEnabled && await rpc(
      "get_employee_browser_monitoring_enabled",
      {},
      activityContext.session.access_token
    );
  const sessionMinutes = state.registration.demo_mode
    ? demoPolicy?.idle_threshold_minutes || defaultIdleThresholdMinutes
    : await rpc("get_idle_detection_settings", {}, activityContext.session.access_token);
  const thresholdMinutes = Math.max(1, Math.min(60, Number(sessionMinutes) || defaultIdleThresholdMinutes));
  const thresholdSeconds = thresholdMinutes * 60;

  if (state.registration.demo_mode) {
    const { employee } = await getEmployeeSession(state);
    const workSessionKey = demoEmployeeStorageKey("loctivDemoWorkSession", employee.employee_number);
    const stored = await chrome.storage.local.get(workSessionKey);
    const workSession = stored[workSessionKey];
    const shouldMonitorIdle = sessionActivityTrackingEnabled
      && isActiveWorkSession(workSession)
      && ["working", "idle"].includes(workSession.status);
    chrome.idle.setDetectionInterval(shouldMonitorIdle ? thresholdSeconds : 24 * 60 * 60);
    await setWebsiteUsageCaptureState(false);
    if (!shouldMonitorIdle) return;
    const observedState = await chrome.idle.queryState(thresholdSeconds);
    const safeActivityState = ["active", "idle", "locked"].includes(observedState) ? observedState : "unknown";
    const nextStatus = safeActivityState === "active" ? "working"
      : ["idle", "locked"].includes(safeActivityState) ? "idle" : workSession.status;
    if (nextStatus !== workSession.status) {
      await chrome.storage.local.set({
        [workSessionKey]: { ...workSession, status: nextStatus, status_changed_at: new Date().toISOString() }
      });
    }
    return;
  }

  const { session, state: verifiedState } = activityContext;
  const credential = await getDeviceCredential(verifiedState.registration.assignment_id, true);
  const workSession = await rpc("get_active_work_session_for_device", {
    p_device_id: verifiedState.registration.device_id,
    p_device_credential: credential
  }, session.access_token);
  const shouldMonitorIdle = sessionActivityTrackingEnabled
    && isActiveWorkSession(workSession)
    && ["working", "idle"].includes(workSession.status);
  const shouldCaptureWebsiteUsage = sessionActivityTrackingEnabled
    && isActiveWorkSession(workSession)
    && ["working", "lunch", "overtime", "extended"].includes(workSession.status);
  chrome.idle.setDetectionInterval(shouldMonitorIdle ? thresholdSeconds : 24 * 60 * 60);
  const observedState = shouldMonitorIdle || shouldCaptureWebsiteUsage
    ? await chrome.idle.queryState(thresholdSeconds)
    : "unknown";
  const safeActivityState = ["active", "idle", "locked"].includes(observedState) ? observedState : "unknown";
  const captureWebsiteUsage = shouldCaptureWebsiteUsage
    && browserMonitoringEnabled === true
    && safeActivityState === "active";
  await setWebsiteUsageCaptureState(captureWebsiteUsage, verifiedState);
  await syncActiveWebsiteDuration(
    captureWebsiteUsage && safeActivityState === "active",
    verifiedState,
    session,
    credential
  ).catch((error) => console.error("Unable to record active website duration.", error));
  if (captureWebsiteUsage) {
    flushPendingWebsiteDataUsage().catch((error) => console.error("Unable to upload website data usage.", error));
  }

  await rpc("record_device_heartbeat", {
    p_device_id: verifiedState.registration.device_id,
    p_device_credential: credential,
    p_session_id: workSession?.id || null,
    p_activity_state: safeActivityState
  }, session.access_token);

  if (workSession && ["working", "idle"].includes(workSession.status) && safeActivityState !== "unknown") {
    await rpc("set_work_session_idle", {
      p_session_id: workSession.id,
      p_device_id: verifiedState.registration.device_id,
      p_device_credential: credential,
      p_is_idle: safeActivityState !== "active"
    }, session.access_token);
  }
}

if (chrome.webRequest?.onCompleted) {
  chrome.webRequest.onCompleted.addListener((details) => {
    if (details.tabId < 0 || !["http:", "https:"].some((protocol) => details.url.startsWith(protocol))) return;
    (async () => {
      const captureState = (await chrome.storage.local.get(websiteUsageCaptureStateKey))[websiteUsageCaptureStateKey];
      if (!captureState?.enabled || captureState.expires_at <= Date.now()) return;
      const domain = getWebsiteDataDomain(details);
      if (!domain) return;

      const state = await getExtensionState();
      if (!state.signedIn || state.registration.demo_mode
        || state.registration.device_id !== captureState.device_id) return;

      if (details.type === "main_frame") {
        const context = await getEmployeeSession(state);
        const credential = await getDeviceCredential(state.registration.assignment_id, true);
        const idempotencyKey = `visit-${crypto.randomUUID()}`;
        await rpc("record_usage", {
          p_device_id: state.registration.device_id,
          p_device_credential: credential,
          p_domain: domain,
          p_duration_seconds: 0,
          p_blocked: false,
          p_idempotency_key: idempotencyKey
        }, context.session.access_token);
        const visit = {
          device_id: state.registration.device_id,
          domain,
          idempotency_key: idempotencyKey,
          duration_seconds: 0,
          last_seen_at: Date.now()
        };
        await chrome.storage.local.set({ [`${websiteVisitKeyPrefix}${details.tabId}`]: visit });
        const activeTab = await getFocusedActiveTab();
        if (activeTab?.id === details.tabId) {
          await chrome.storage.local.set({
            [activeWebsiteVisitKey]: {
              device_id: state.registration.device_id,
              tab_id: details.tabId,
              idempotency_key: idempotencyKey,
              last_recorded_at: visit.last_seen_at
            }
          });
        }
      }

      await queueWebsiteDataUsage(captureState.device_id, domain, getWebsiteResponseBytes(details));
    })().catch((error) => console.error("Unable to record completed website activity.", error));
  }, { urls: ["http://*/*", "https://*/*"] }, ["responseHeaders"]);
}

if (chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((tabId) => {
    (async () => {
      await chrome.storage.local.remove(`${websiteVisitKeyPrefix}${tabId}`);
      const activeVisit = (await chrome.storage.local.get(activeWebsiteVisitKey))[activeWebsiteVisitKey];
      if (activeVisit?.tab_id === tabId) await chrome.storage.local.remove(activeWebsiteVisitKey);
    })().catch((error) => console.error("Unable to clear closed-tab website tracking state.", error));
  });
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  (async () => {
    let url;
    try {
      url = new URL(changeInfo.url);
    } catch {
      return;
    }
    if (!["http:", "https:"].includes(url.protocol) || url.hostname.endsWith("loctiv") || url.origin === `chrome-extension://${chrome.runtime.id}`) return;

    const state = await getExtensionState();
    if (!state.signedIn) return;
    if (!state.registration.demo_mode) {
      const captureState = (await chrome.storage.local.get(websiteUsageCaptureStateKey))[websiteUsageCaptureStateKey];
      if (!captureState?.enabled || captureState.expires_at <= Date.now()
        || captureState.device_id !== state.registration.device_id) return;
    }
    const cacheKey = state.registration.demo_mode ? demoPolicyCacheKey : livePolicyCacheKey;
    const cached = (await chrome.storage.local.get(cacheKey))[cacheKey];
    const domains = Array.isArray(cached?.domains) ? cached.domains : [];
    const matchedDomain = domains.find((domain) => domainMatchesPolicy(url.hostname, domain));
    if (!matchedDomain) return;

    if (state.registration.demo_mode) {
      const { employee } = await getEmployeeSession(state);
      const workSessionKey = demoEmployeeStorageKey("loctivDemoWorkSession", employee.employee_number);
      const blockedAttemptsKey = demoEmployeeStorageKey("loctivDemoBlockedAttempts", employee.employee_number);
      const stored = await chrome.storage.local.get([blockedAttemptsKey, workSessionKey]);
      const workSession = stored[workSessionKey];
      if (!isActiveWorkSession(workSession)) return;
      const attempts = Number(stored[blockedAttemptsKey]) || 0;
      await chrome.storage.local.set({ [blockedAttemptsKey]: attempts + 1 });
      return;
    }

    const context = await getEmployeeSession(state);
    const credential = await getDeviceCredential(state.registration.assignment_id, true);
    await rpc("record_usage", {
      p_device_id: state.registration.device_id,
      p_device_credential: credential,
      p_domain: matchedDomain,
      p_duration_seconds: 0,
      p_blocked: true,
      p_idempotency_key: `blocked-${Date.now()}-${crypto.randomUUID()}`
    }, context.session.access_token);
  })().catch((error) => console.error("Unable to record blocked website attempt.", error));
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.remove([
    "loctivSupabaseUrl",
    "loctivSupabaseAnonKey",
    "loctivLocalDemoMode",
    "loctivDemoWorkSession",
    "loctivDemoBlockedAttempts",
    demoTicketsKey,
    `${demoTicketsKey}-legacy-cleanup-v3`
  ]).catch((error) => console.error("Unable to clear legacy extension configuration.", error));
  chrome.alarms.create(employeeHeartbeatAlarm, { delayInMinutes: 0.1, periodInMinutes: 1 });
  chrome.alarms.create(employeeWebsitePolicyAlarm, { delayInMinutes: 0.1, periodInMinutes: 0.5 });
  chrome.alarms.clear("loctiv-employee-notifications");
  chrome.idle.setDetectionInterval(defaultIdleThresholdMinutes * 60);
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(employeeHeartbeatAlarm, { delayInMinutes: 0.1, periodInMinutes: 1 });
  chrome.alarms.create(employeeWebsitePolicyAlarm, { delayInMinutes: 0.1, periodInMinutes: 0.5 });
  syncEmployeeMonitoring().catch((error) => console.error("Unable to restore employee monitoring state.", error));
  syncWebsitePolicy().catch((error) => console.error("Unable to restore website policy.", error));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === employeeHeartbeatAlarm) {
    syncEmployeeMonitoring().catch((error) => console.error("Unable to synchronize employee monitoring.", error));
  } else if (alarm.name === employeeWebsitePolicyAlarm) {
    syncWebsitePolicy().catch((error) => console.error("Unable to synchronize website policy.", error));
  }
});

chrome.idle.onStateChanged.addListener((state) => {
  if (!["active", "idle", "locked"].includes(state)) return;
  syncEmployeeMonitoring().catch((error) => console.error("Unable to synchronize employee activity state.", error));
});

chrome.idle.setDetectionInterval(defaultIdleThresholdMinutes * 60);

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (message.type === "get-extension-demo-availability") {
      return { ok: true, demo_enabled: await isExtensionDemoEnabled() };
    }
    if (message.type === "get-extension-state") return getExtensionState();
    if (message.type === "get-demo-work-session") {
      const state = await getExtensionState();
      if (!state.signedIn || !state.registration?.demo_mode) return { available: false };
      const { employee } = await getEmployeeSession(state);
      const workSessionKey = demoEmployeeStorageKey("loctivDemoWorkSession", employee.employee_number);
      const workSession = (await chrome.storage.local.get(workSessionKey))[workSessionKey] || null;
      return { available: true, employee_id: employee.id, work_session: workSession };
    }
    if (message.type === "generate-registration-id") {
      const context = await getEmployeeEnrollmentContext();
      const registration = context.registration;
      if (!registration?.assignment_id || !["unregistered", "rejected"].includes(registration.status)
        || registration.can_register === false) {
        throw new Error("A new registration ID cannot be generated for this device state.");
      }
      if (context.session.demo_mode) {
        const draft = (await chrome.storage.local.get(demoRegistrationDraftKey))[demoRegistrationDraftKey];
        if (draft?.assignment_id === registration.assignment_id) {
          return { ok: true, registration: { ...registration, ...draft, status: "generated", demo_mode: true } };
        }
        const randomBytes = crypto.getRandomValues(new Uint8Array(32));
        const registrationCode = `REG-${Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
        const generated = {
          request_id: crypto.randomUUID(),
          registration_code: registrationCode,
          assignment_id: registration.assignment_id,
          platform_info: await deviceInformation()
        };
        await chrome.storage.local.set({ [demoRegistrationDraftKey]: generated });
        return { ok: true, registration: { ...registration, ...generated, status: "generated", demo_mode: true } };
      }
      const identity = await getDeviceIdentity(registration.assignment_id);
      const credential = await getDeviceCredential(registration.assignment_id);
      const platformInfo = await deviceInformation();
      const prepared = await rpc("prepare_employee_device_registration", {
        p_installation_id: identity.installationId,
        p_public_key: identity.publicKey,
        p_device_credential: credential,
        p_device_info: platformInfo
      }, context.session.access_token);
      return { ok: true, registration: { ...registration, ...prepared, platform_info: platformInfo } };
    }
    if (message.type === "send-registration-request") {
      const context = await getEmployeeEnrollmentContext();
      if (context.registration.status !== "generated"
        || !message.request_id
        || message.request_id !== context.registration.request_id) {
        throw new Error("Generate a current Registration ID before sending the request.");
      }
      if (context.session.demo_mode) {
        const draft = (await chrome.storage.local.get(demoRegistrationDraftKey))[demoRegistrationDraftKey];
        if (!draft || draft.request_id !== message.request_id
          || draft.assignment_id !== context.registration.assignment_id) {
          throw new Error("Generate a Registration ID for the current assignment before sending the request.");
        }
        const submitted = await localDemoAdminRequest({
          type: "loctiv-demo-submit-registration",
          email: context.session.user.email,
          assignment_id: draft.assignment_id,
          registration_code: draft.registration_code,
          platform_info: draft.platform_info
        });
        await chrome.storage.local.remove(demoRegistrationDraftKey);
        return {
          ok: true,
          registration: {
            ...context.registration,
            ...submitted,
            status: "pending_verification",
            demo_mode: true
          }
        };
      }
      const submitted = await rpc("submit_employee_device_registration", {
        p_request_id: message.request_id
      }, context.session.access_token);
      return { ok: true, registration: { ...context.registration, ...submitted } };
    }
    if (message.type === "get-employee-settings") return getEmployeeSettings();
    if (message.type === "get-extension-home-data") return getExtensionHomeData(message.state);
    if (message.type === "get-employee-tickets") return getEmployeeTickets();
    if (message.type === "get-employee-ticket") return getEmployeeTicket(message.ticket_id);
    if (message.type === "get-ticket-categories") return getTicketCategories();
    if (message.type === "get-ticket-priorities") return getTicketPriorities();
    if (message.type === "create-employee-ticket") return createEmployeeTicket(message.ticket);
    if (message.type === "reply-employee-ticket") return replyToEmployeeTicket(message.reply);
    if (message.type === "store-ticket-attachment") return storeEmployeeTicketAttachment(message.attachment);
    if (message.type === "clock-in") {
      const context = await getEmployeeSession();
      if (!context.session) {
        const workSession = { status: "working", clock_in_at: new Date().toISOString(), id: "demo-work-session" };
        const workSessionKey = demoEmployeeStorageKey("loctivDemoWorkSession", context.employee.employee_number);
        await chrome.storage.local.set({ [workSessionKey]: workSession });
        await syncEmployeeMonitoring();
        return { ok: true, work_session: workSession };
      }
      const credential = await getDeviceCredential(context.state.registration.assignment_id, true);
      const result = await rpc("clock_in", {
        p_device_id: context.state.registration.device_id,
        p_device_credential: credential
      }, context.session.access_token);
      await syncEmployeeMonitoring();
      return { ok: true, work_session_id: result };
    }
    if (message.type === "clock-out") {
      const context = await getEmployeeSession();
      if (!context.session) {
        const workSessionKey = demoEmployeeStorageKey("loctivDemoWorkSession", context.employee.employee_number);
        const demoSession = (await chrome.storage.local.get(workSessionKey))[workSessionKey];
        if (!demoSession) throw new Error("No active work session was found.");
        await chrome.storage.local.remove(workSessionKey);
        await clearEmployeeWebsitePolicy();
        await syncEmployeeMonitoring();
        return { ok: true };
      }
      if (!message.session_id) throw new Error("No active work session was found.");
      const credential = await getDeviceCredential(context.state.registration.assignment_id, true);
      await rpc("clock_out", {
        p_session_id: message.session_id,
        p_device_id: context.state.registration.device_id,
        p_device_credential: credential
      }, context.session.access_token);
      await clearEmployeeWebsitePolicy();
      await syncEmployeeMonitoring();
      return { ok: true };
    }
    if (message.type === "employee-login") {
      const email = String(message.email || "").trim().toLowerCase();
      const environment = message.environment;
      if (!["demo", "live"].includes(environment)) {
        throw new Error("Choose Demo or Live before signing in.");
      }
      let session;
      if (environment === "demo") {
        if (!await isExtensionDemoEnabled()) {
          throw new Error("Demo sign-in is disabled by your administrator.");
        }
        if (!Object.prototype.hasOwnProperty.call(localDemoEmployees, email)) {
          throw new Error("Use a Demo employee account when Demo is selected.");
        }
        if (message.password !== "Demo@2026!") throw new Error("Invalid email or password.");
        session = {
          demo_mode: true,
          user: { email }
        };
      } else {
        if (Object.prototype.hasOwnProperty.call(localDemoEmployees, email)) {
          throw new Error("Demo accounts can only sign in when Demo is selected.");
        }
        session = await authenticateEmployee(email, message.password);
      }
      await chrome.storage.local.set({ [authSessionKey]: session });
      await chrome.storage.local.remove(session.demo_mode ? livePolicyCacheKey : demoPolicyCacheKey);
      const state = await getExtensionState();
      const registration = state.registration;
      if (registration?.status === "role_ineligible") {
        await chrome.storage.local.remove(authSessionKey);
        throw new Error(employeeRoleAccessMessage(registration.role));
      }
      if (registration?.status === "account_inactive") {
        await chrome.storage.local.remove(authSessionKey);
        throw new Error("This employee account is inactive. Please contact your administrator.");
      }
      if (registration?.status === "no_assignment") {
        await clearEmployeeSession();
        throw new Error("No device has been assigned to your account. Please contact your administrator.");
      }
      if (registration?.status === "session_revoked") {
        await clearEmployeeSession();
        throw new Error("Your previous session was revoked. Sign in again.");
      }
      if (["terminated", "revoked"].includes(registration?.status)) {
        await clearEmployeeSession();
        throw new Error("This device assignment is no longer active. Please contact your administrator.");
      }
      if (registration?.status === "device_mismatch") {
        return { ok: true, email: session.user?.email || message.email, state };
      }
      if (registration?.status === "unavailable") {
        await clearEmployeeSession();
        throw new Error(registration.error || "Device verification is unavailable.");
      }
      await syncWebsitePolicy().catch((error) => console.error("Unable to synchronize website policy after sign-in.", error));
      return { ok: true, email: session.user?.email || message.email, state };
    }
    if (message.type === "employee-sign-out") {
      await clearEmployeeSession();
      return { ok: true };
    }
    throw new Error("Unsupported request");
  })().then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message || "Request failed." }));
  return true;
});
