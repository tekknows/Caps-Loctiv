importScripts("config.js");

const credentialKey = "loctivDeviceCredential";
const authSessionKey = "loctivEmployeeSession";
const demoTicketsKey = "loctivDemoEmployeeTickets";
const installationIdKey = "loctivExtensionInstallationId";
const demoRegistrationDraftKey = "loctivDemoRegistrationDraft";
const deviceKeyPairPromises = new Map();
const employeeHeartbeatAlarm = "loctiv-employee-heartbeat";
const employeeNotificationsAlarm = "loctiv-employee-notifications";
const livePolicyCacheKey = "loctivLivePolicyCache";
const demoPolicyCacheKey = "loctivDemoPolicyCache";
const liveBlockingRuleIds = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010];
const defaultIdleThresholdMinutes = 5;
let employeeNotificationPollPromise = null;
const localDemoEmployees = Object.freeze({
  "employee@loctiv.demo": { employee_number: "DEMO-001", name: "Alex Morgan" },
  "employee2@loctiv.demo": { employee_number: "DEMO-002", name: "Jamie Lee" }
});

function usesLocalDemoDashboardBridge() {
  return globalThis.LOCTIV_CONFIG?.environment === "development"
    && globalThis.LOCTIV_CONFIG.localDemoMode === true;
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
    .replace(/\/.*$/, "")
    .replace(/[^a-z0-9.-]/g, "")
    .replace(/^\.+|\.+$/g, "")
    .replace(/\.\./g, ".");
}

async function clearLiveAndDemoPolicyRules() {
  if (!chrome.declarativeNetRequest?.updateDynamicRules) return;
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const loctivRuleIds = existing
    .filter((rule) => rule.id >= 1000 && rule.id < 2000)
    .map((rule) => rule.id);
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: loctivRuleIds,
    addRules: []
  });
}

async function clearEmployeeSession() {
  await chrome.storage.local.remove([
    authSessionKey,
    demoRegistrationDraftKey,
    livePolicyCacheKey,
    demoPolicyCacheKey
  ]);
  await clearLiveAndDemoPolicyRules();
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
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existing
    .filter((rule) => rule.id >= 1000 && rule.id < 2000)
    .map((rule) => rule.id);
  const uniqueDomains = [...new Set(domains.map(normalizeBlockedDomain).filter(Boolean))].slice(0, 10);
  const addRules = uniqueDomains.map((domain, index) => ({
    id: liveBlockingRuleIds[index],
    priority: 1,
    action: {
      type: "block"
    },
    condition: {
      regexFilter: `^https?://(?:www\\.)?${domain.replaceAll(".", "\\\\.")}[:/]`,
      resourceTypes: ["main_frame", "sub_frame"]
    }
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules });
  await chrome.storage.local.set({
    [mode === "demo" ? demoPolicyCacheKey : livePolicyCacheKey]: {
      mode,
      domains: uniqueDomains,
      updated_at: new Date().toISOString()
    }
  });
}

async function syncWebsitePolicy() {
  const state = await getExtensionState();
  if (!state.signedIn) {
    await clearLiveAndDemoPolicyRules();
    await chrome.storage.local.remove([livePolicyCacheKey, demoPolicyCacheKey]);
    return;
  }
  if (state.registration.demo_mode) {
    await chrome.storage.local.remove(livePolicyCacheKey);
    await applyBlockedDomains([], "demo");
    return;
  }
  await chrome.storage.local.remove(demoPolicyCacheKey);
  const context = await getEmployeeSession(state);
  const credential = await getDeviceCredential(state.registration.assignment_id, true);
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
  throw new Error("Open or refresh the local demo admin dashboard, then sign in as administrator before using employee registration.");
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
  let result;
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

async function supabaseRest(table, parameters, session, method = "GET", payload = null) {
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
      Prefer: "return=representation"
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

async function pollEmployeeNotifications() {
  if (employeeNotificationPollPromise) return employeeNotificationPollPromise;
  employeeNotificationPollPromise = (async () => {
    const stored = await chrome.storage.local.get(authSessionKey);
    let session = stored[authSessionKey];
    if (!session) return { ok: true, profile_id: null, notifications: [] };
    if (session.demo_mode) {
      await ensureDemoAccess();
      return { ok: true, demo_mode: true, profile_id: null, notifications: [] };
    }
    if (session.expires_at && session.expires_at <= Math.floor(Date.now() / 1000) + 30) {
      session = await refreshEmployeeSession(session);
      await chrome.storage.local.set({ [authSessionKey]: session });
    }

    const notifications = await supabaseRest("notifications", {
      select: "id,type,title,body,payload,is_read,created_at",
      recipient_profile_id: `eq.${session.user.id}`,
      order: "created_at.desc",
      limit: "25"
    }, session);
    const profiles = await supabaseRest("profiles", {
      select: "role",
      id: `eq.${session.user.id}`,
      limit: "1"
    }, session);
    const deliveryKey = `loctiv-delivered-notifications:${session.user.id}`;
    const deliveryHistory = await chrome.storage.local.get(deliveryKey);
    const deliveredIds = Array.isArray(deliveryHistory[deliveryKey]) ? deliveryHistory[deliveryKey] : [];
    const newlyUnread = notifications.filter((notification) => {
      let payload = notification.payload || {};
      if (typeof payload === "string") {
        try {
          payload = JSON.parse(payload);
        } catch {
          payload = {};
        }
      }
      return !notification.is_read
        && payload.toast_on_delivery !== false
        && !deliveredIds.includes(String(notification.id));
    });
    for (const notification of newlyUnread.slice(0, 3)) {
      await chrome.notifications.create(`loctiv-${notification.id}`, {
        type: "basic",
        iconUrl: chrome.runtime.getURL("assets/loctiv-logo.png"),
        title: notification.title || "LOCTIV notification",
        message: String(notification.body || "You have a new LOCTIV notification.").slice(0, 240),
        priority: 1
      });
    }
    if (newlyUnread.length) {
      await chrome.storage.local.set({
        [deliveryKey]: [
          ...deliveredIds,
          ...newlyUnread.slice(0, 3).map((notification) => String(notification.id))
        ].slice(-100)
      });
    }
    return {
      ok: true,
      profile_id: session.user.id,
      role: profiles[0]?.role || null,
      notifications
    };
  })();
  try {
    return await employeeNotificationPollPromise;
  } finally {
    employeeNotificationPollPromise = null;
  }
}

async function markEmployeeNotificationRead(notificationId) {
  if (!notificationId) throw new Error("A notification is required.");
  const context = await getEmployeeSession();
  if (!context.session) return { is_read: true };
  const updated = await supabaseRest("notifications", {
    id: `eq.${notificationId}`,
    recipient_profile_id: `eq.${context.session.user.id}`
  }, context.session, "PATCH", { is_read: true });
  if (!updated?.length) throw new Error("This notification could not be marked as read.");
  return updated[0];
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
  const cleanupKey = `${demoTicketsKey}-legacy-cleanup-v3`;
  const stored = await chrome.storage.local.get([demoTicketsKey, cleanupKey]);
  if (!Array.isArray(stored[demoTicketsKey])) {
    const seededTickets = demoTicketSeed();
    await chrome.storage.local.set({ [demoTicketsKey]: seededTickets, [cleanupKey]: true });
    return seededTickets;
  }

  const legacyDemoIds = new Set([
    "demo-ticket-000005", "demo-ticket-000006",
    "demo-ticket-000007", "demo-ticket-000008"
  ]);
  let tickets = stored[demoTicketsKey]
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
  if (!stored[cleanupKey] || tickets.length !== stored[demoTicketsKey].length) {
    await chrome.storage.local.set({ [demoTicketsKey]: tickets, [cleanupKey]: true });
  }
  return tickets;
}

async function storeDemoTickets(tickets) {
  await chrome.storage.local.set({ [demoTicketsKey]: tickets });
}

async function getEmployeeDashboard(extensionState) {
  const context = await getEmployeeSession(extensionState);
  if (!context.session) {
    const tickets = await getDemoTickets();
    const demoSession = (await chrome.storage.local.get("loctivDemoWorkSession")).loctivDemoWorkSession || null;
    const assignedSchedule = {
      schedule_name: "Day Shift",
      schedule: "08:00-17:00",
      schedule_start_time: "08:00:00",
      schedule_end_time: "17:00:00",
      schedule_days: "Monday, Tuesday, Wednesday, Thursday, Friday"
    };
    const demoBlocked = (await chrome.storage.local.get("loctivDemoBlockedAttempts")).loctivDemoBlockedAttempts;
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
  const today = new Date().toISOString().slice(0, 10);
  const dayOfWeek = new Date(`${today}T00:00:00`).getDay();
  const [workSessions, usage, blocked, tickets, heartbeats, dailyAssignments, legacySchedules] = await Promise.all([
    supabaseRest("work_sessions", {
      select: "id,status,clock_in_at,clock_out_at,schedule_id,updated_at",
      employee_id: `eq.${employee.id}`,
      status: "in.(working,idle,lunch,overtime,extended,scheduled)",
      order: "clock_in_at.desc.nullslast",
      limit: "1"
    }, session),
    supabaseRest("website_usage_logs", {
      select: "id",
      employee_id: `eq.${employee.id}`,
      visited_at: `gte.${after}`,
      limit: "1000"
    }, session),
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
    }, session),
    supabaseRest("heartbeat_logs", {
      select: "received_at",
      employee_id: `eq.${employee.id}`,
      order: "received_at.desc",
      limit: "1"
    }, session).catch(() => []),
    supabaseRest("employee_daily_schedule_assignments", {
      select: "template_schedule_id,schedule_date",
      employee_id: `eq.${employee.id}`,
      schedule_date: `eq.${today}`,
      limit: "1"
    }, session).catch(() => []),
    supabaseRest("schedules", {
      select: "id,name,timezone",
      employee_id: `eq.${employee.id}`,
      status: "eq.active",
      order: "updated_at.desc",
      limit: "1"
    }, session).catch(() => [])
  ]);

  let schedule = null;
  let scheduleStartTime = null;
  let scheduleEndTime = null;
  let scheduleDays = "";
  const scheduleId = dailyAssignments[0]?.template_schedule_id || workSessions[0]?.schedule_id || legacySchedules[0]?.id;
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
    const rules = await supabaseRest("daily_schedule_rules", {
      select: "weekday,enabled,start_time,end_time,overnight",
      schedule_id: `eq.${schedule.id}`,
      limit: "7"
    }, session).catch(() => []);
    const weekdayNumber = (value) => {
      if (Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 6) return Number(value);
      const weekdayNames = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
      const weekdayText = String(value || "").trim().slice(0, 3).toLowerCase();
      const index = weekdayNames.indexOf(weekdayText);
      return index < 0 ? null : index;
    };
    const isEnabled = (item) => item.enabled === true
      || (item.enabled === undefined && Boolean(item.start_time || item.end_time));
    const enabledRules = rules.filter(isEnabled);
    const rule = enabledRules.find((item) => weekdayNumber(item.weekday) === dayOfWeek);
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

async function getTicketCategories() {
  const context = await getEmployeeSession();
  if (!context.session) return [
    { id: "demo-category-account", name: "Account and Login", description: "Sign-in, password, and employee account access.", is_active: true, default_priority_id: "demo-priority-medium" },
    { id: "demo-category-extension", name: "Browser Extension Issue", description: "Extension installation, syncing, or functionality.", is_active: true, default_priority_id: "demo-priority-medium" },
    { id: "demo-category-website", name: "Website Blocking", description: "Website access and blocking policy issues.", is_active: true, default_priority_id: "demo-priority-high" },
    { id: "demo-category-hardware", name: "Hardware", description: "Assigned laptop and peripheral issues.", is_active: true, default_priority_id: "demo-priority-low" },
    { id: "demo-category-other", name: "Other", description: "Other employee support requests.", is_active: true, default_priority_id: "demo-priority-low" }
  ];
  return supabaseRest("ticket_categories", {
    select: "id,name,default_priority_id",
    is_active: "eq.true",
    order: "name.asc"
  }, context.session);
}

async function getTicketPriorities() {
  const context = await getEmployeeSession();
  if (!context.session) {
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
    const latestTicketNumber = tickets.reduce((max, ticket) =>
      Math.max(max, Number(ticket.ticket_number) || Number(String(ticket.number || "").replace(/^TKT-/i, "")) || 0), 0);
    const ticketNumber = latestTicketNumber + 1;
    const ticket = {
      id: `demo-ticket-${String(ticketNumber).padStart(6, "0")}`,
      ticket_number: ticketNumber,
      number: `TKT-${String(ticketNumber).padStart(6, "0")}`,
      subject: payload.subject,
      description: payload.description,
      category: payload.category,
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
  const tickets = await supabaseRest("tickets", {}, context.session, "POST", [{
    employee_id: context.employee.id,
    category_id: payload.category_id,
    subject: payload.subject,
    description,
    status: "open"
  }]);
  if (!tickets[0]) throw new Error("Ticket was not created.");
  return {
    ...tickets[0],
    number: `TKT-${String(tickets[0].ticket_number).padStart(6, "0")}`,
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

async function getExtensionHomeData() {
  const state = await getExtensionState();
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
        extension_summary: "Review your managed device, work session, support tickets, and notifications.",
        extension_features: [
          "Device registration and employee assignment demo is enabled.",
          {
            title: "Notification Center",
            description: "View persistent account and system notifications, mark them as read, and receive alerts while the extension is open or in the background."
          }
        ],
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
  if (!response.ok) throw new Error(releases.message || "Unable to load extension release notes.");
  return {
    registration: state.registration,
    employee: session.user?.user_metadata?.full_name || session.user?.email || state.email,
    demo_mode: false,
    dashboard: { ...dashboard, ...deviceDetails },
    release: Array.isArray(releases) ? releases[0] || null : null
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
  if (!state.signedIn) return;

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
      chrome.idle.setDetectionInterval(24 * 60 * 60);
      return;
    }
  }
  let demoPolicy = null;
  if (state.registration.demo_mode && demoPolicy?.sync_enabled === false) {
    chrome.idle.setDetectionInterval(24 * 60 * 60);
    await chrome.storage.local.remove(demoPolicyCacheKey);
    await clearLiveAndDemoPolicyRules();
    return;
  }
  const sessionActivityTrackingEnabled = state.registration.demo_mode
    ? demoPolicy?.monitoring_enabled !== false && demoPolicy?.browser_monitoring !== false
    : await rpc(
      "get_employee_session_activity_tracking_enabled",
      {},
      activityContext.session.access_token
    );
  const sessionMinutes = state.registration.demo_mode
    ? demoPolicy?.idle_threshold_minutes || defaultIdleThresholdMinutes
    : await rpc("get_idle_detection_settings", {}, activityContext.session.access_token);
  const thresholdMinutes = Math.max(1, Math.min(60, Number(sessionMinutes) || defaultIdleThresholdMinutes));
  const thresholdSeconds = thresholdMinutes * 60;

  if (state.registration.demo_mode) {
    const stored = await chrome.storage.local.get("loctivDemoWorkSession");
    const workSession = stored.loctivDemoWorkSession;
    const shouldMonitorIdle = sessionActivityTrackingEnabled
      && Boolean(workSession && ["working", "idle"].includes(workSession.status));
    chrome.idle.setDetectionInterval(shouldMonitorIdle ? thresholdSeconds : 24 * 60 * 60);
    if (!shouldMonitorIdle) return;
    const observedState = await chrome.idle.queryState(thresholdSeconds);
    const safeActivityState = ["active", "idle", "locked"].includes(observedState) ? observedState : "unknown";
    const nextStatus = safeActivityState === "active" ? "working"
      : ["idle", "locked"].includes(safeActivityState) ? "idle" : workSession.status;
    if (nextStatus !== workSession.status) {
      await chrome.storage.local.set({
        loctivDemoWorkSession: { ...workSession, status: nextStatus, status_changed_at: new Date().toISOString() }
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
    && Boolean(workSession && ["working", "idle"].includes(workSession.status));
  chrome.idle.setDetectionInterval(shouldMonitorIdle ? thresholdSeconds : 24 * 60 * 60);
  const observedState = shouldMonitorIdle
    ? await chrome.idle.queryState(thresholdSeconds)
    : "unknown";
  const safeActivityState = ["active", "idle", "locked"].includes(observedState) ? observedState : "unknown";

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
    const cacheKey = state.registration.demo_mode ? demoPolicyCacheKey : livePolicyCacheKey;
    const cached = (await chrome.storage.local.get(cacheKey))[cacheKey];
    const domains = Array.isArray(cached?.domains) ? cached.domains : [];
    const matchedDomain = domains.find((domain) => url.hostname === domain || (domain.startsWith("*." ) && url.hostname.endsWith(domain.slice(1))));
    if (!matchedDomain) return;

    if (state.registration.demo_mode) {
      const stored = await chrome.storage.local.get(["loctivDemoBlockedAttempts", "loctivDemoWorkSession"]);
      const workSession = stored.loctivDemoWorkSession;
      if (!workSession || !["working", "idle"].includes(workSession.status)) return;
      const attempts = Number(stored.loctivDemoBlockedAttempts) || 0;
      await chrome.storage.local.set({ loctivDemoBlockedAttempts: attempts + 1 });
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
    "loctivLocalDemoMode"
  ]).catch((error) => console.error("Unable to clear legacy extension configuration.", error));
  chrome.alarms.create(employeeHeartbeatAlarm, { delayInMinutes: 0.1, periodInMinutes: 1 });
  chrome.alarms.create(employeeNotificationsAlarm, { delayInMinutes: 0.1, periodInMinutes: 1 });
  chrome.idle.setDetectionInterval(defaultIdleThresholdMinutes * 60);
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(employeeHeartbeatAlarm, { delayInMinutes: 0.1, periodInMinutes: 1 });
  chrome.alarms.create(employeeNotificationsAlarm, { delayInMinutes: 0.1, periodInMinutes: 1 });
  syncEmployeeMonitoring().catch((error) => console.error("Unable to restore employee monitoring state.", error));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === employeeHeartbeatAlarm) {
    syncEmployeeMonitoring().catch((error) => console.error("Unable to synchronize employee monitoring.", error));
  }
  if (alarm.name === employeeNotificationsAlarm) {
    pollEmployeeNotifications().catch((error) => console.error("Unable to deliver employee notifications.", error));
  }
});

chrome.notifications.onClicked.addListener(() => {
  if (chrome.action.openPopup) {
    chrome.action.openPopup().catch((error) => console.error("Unable to open the employee notification center.", error));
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
    if (message.type === "get-employee-notifications") return pollEmployeeNotifications();
    if (message.type === "mark-employee-notification-read") {
      return markEmployeeNotificationRead(message.notification_id);
    }
    if (message.type === "get-demo-work-session") {
      const state = await getExtensionState();
      if (!state.signedIn || !state.registration?.demo_mode) return { available: false };
      const { employee } = await getEmployeeSession(state);
      const workSession = (await chrome.storage.local.get("loctivDemoWorkSession")).loctivDemoWorkSession || null;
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
    if (message.type === "get-extension-home-data") return getExtensionHomeData();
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
        await chrome.storage.local.set({ loctivDemoWorkSession: workSession });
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
        const demoSession = (await chrome.storage.local.get("loctivDemoWorkSession")).loctivDemoWorkSession;
        if (!demoSession) throw new Error("No active work session was found.");
        await chrome.storage.local.remove("loctivDemoWorkSession");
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
        return { ok: true, email: session.user?.email || message.email };
      }
      if (registration?.status === "unavailable") {
        await clearEmployeeSession();
        throw new Error(registration.error || "Device verification is unavailable.");
      }
      await syncWebsitePolicy().catch((error) => console.error("Unable to synchronize website policy after sign-in.", error));
      chrome.alarms.create(employeeNotificationsAlarm, { delayInMinutes: 0.1, periodInMinutes: 1 });
      return { ok: true, email: session.user?.email || message.email };
    }
    if (message.type === "employee-sign-out") {
      await chrome.alarms.clear(employeeNotificationsAlarm);
      await clearEmployeeSession();
      return { ok: true };
    }
    throw new Error("Unsupported request");
  })().then(sendResponse).catch((error) => sendResponse({ ok: false, error: error.message || "Request failed." }));
  return true;
});
