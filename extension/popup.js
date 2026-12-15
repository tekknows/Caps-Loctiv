const registrationSection = document.querySelector("#registration-section");
const loginSection = document.querySelector("#login-section");
const homeSection = document.querySelector("#home-section");
const settingsSection = document.querySelector("#settings-section");
const registrationMessage = document.querySelector("#registration-message");
const registrationCode = document.querySelector("#registration-code");
let currentHomeData = null;
let currentTicket = null;
let settingsReturnState = null;
let employeeTickets = [];
let ticketTabFilter = "all";
let reportTicketCategories = [];
let reportTicketPriorities = [];
let selectedReportFiles = [];
let pendingReportTicket = null;
let reportUploadInProgress = false;
let clockInSubmitting = false;
let clockOutSubmitting = false;
let clockOutDurationTimer = null;
let employeeNotificationRefreshTimer = null;
let employeeNotificationToastTimer = null;

function sendMessage(message) {
  return new Promise((resolve) => chrome.runtime.sendMessage(message, resolve));
}

const demoEnvironmentPicker = document.querySelector("#login-environment-picker");
const demoEnvironmentOption = document.querySelector("#login-environment-demo-option");
const demoEnvironmentRadio = document.querySelector("#login-environment-demo");
const liveEnvironmentRadio = document.querySelector("#login-environment-live");
const demoLoginHint = document.querySelector("#demo-login-hint");
const demoEnvironmentMessage = document.querySelector("#demo-environment-message");

function selectedLoginEnvironment() {
  return document.querySelector('input[name="login-environment"]:checked')?.value || "live";
}

function updateLoginEnvironmentHint() {
  demoLoginHint.hidden = selectedLoginEnvironment() !== "demo";
}

async function refreshLoginEnvironmentAvailability() {
  const response = await sendMessage({ type: "get-extension-demo-availability" });
  const demoEnabled = response?.ok === true && response.demo_enabled === true;
  demoEnvironmentOption.hidden = !demoEnabled;
  demoEnvironmentPicker.hidden = !demoEnabled;
  if (!demoEnabled) liveEnvironmentRadio.checked = true;
  updateLoginEnvironmentHint();
  if (response?.ok === false || !response) {
    demoEnvironmentMessage.textContent = "Demo availability could not be verified. Live sign-in is still available.";
    demoEnvironmentMessage.hidden = false;
  } else {
    demoEnvironmentMessage.hidden = true;
  }
}

demoEnvironmentRadio.addEventListener("change", updateLoginEnvironmentHint);
liveEnvironmentRadio.addEventListener("change", updateLoginEnvironmentHint);

async function setExtensionTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const button = document.querySelector("#theme-toggle");
  const nextTheme = theme === "dark" ? "light" : "dark";
  button.setAttribute("aria-label", `Switch to ${nextTheme} theme`);
  button.title = `Switch to ${nextTheme} theme`;
  button.querySelector(".theme-moon-icon").hidden = theme === "dark";
  button.querySelector(".theme-sun-icon").hidden = theme !== "dark";
}

chrome.storage.local.get("loctivExtensionTheme").then((settings) => {
  setExtensionTheme(settings.loctivExtensionTheme === "light" ? "light" : "dark");
});

document.querySelector("#theme-toggle").addEventListener("click", async () => {
  const nextTheme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  await chrome.storage.local.set({ loctivExtensionTheme: nextTheme });
  await setExtensionTheme(nextTheme);
});

function setDeviceStatus(status) {
  const badge = document.querySelector("#device-verification-status");
  const label = document.querySelector("#device-status-label");
  const statuses = {
    active: ["is-verified", "Device Verified"],
    pending_verification: ["is-pending", "Awaiting Admin Approval"],
    generated: ["is-unverified", "Registration ID Generated"],
    unregistered: ["is-unverified", "Device Registration Required"],
    rejected: ["is-rejected", "Registration Rejected"],
    terminated: ["is-revoked", "Device Access Revoked"],
    revoked: ["is-revoked", "Device Access Revoked"],
    device_mismatch: ["is-rejected", "Device Not Authorized"],
    unavailable: ["is-unverified", "Device Status Unavailable"]
  };
  const [statusClass, statusLabel] = statuses[status] || statuses.unavailable;
  badge.className = `device-verification-status ${statusClass}`;
  label.textContent = statusLabel;
}

function employeeRoleAccessMessage(role) {
  if (role === "administrator") {
    return "Administrator accounts cannot sign in to the employee extension. Use the LOCTIV Admin dashboard.";
  }
  return "Only employee and IT Staff accounts with an assigned laptop can use this extension.";
}

function showRegistration(registration) {
  registrationSection.hidden = false;
  loginSection.hidden = true;
  homeSection.hidden = true;
  document.querySelector("#device-verification-status").hidden = false;
  registrationMessage.classList.remove("is-error");
  setDeviceStatus(registration.status || "unavailable");
  const title = document.querySelector("#registration-title");
  const intro = document.querySelector("#registration-intro");
  const generated = ["generated", "pending_verification"].includes(registration.status);
  registrationCode.textContent = generated ? registration.registration_code || "Unavailable" : "Not generated";
  registrationCode.hidden = !generated;
  document.querySelector("#registration-code-label").hidden = !generated;
  const copyButton = document.querySelector("#copy-registration-code");
  copyButton.hidden = !registration.registration_code || !generated;
  const generateButton = document.querySelector("#generate-registration-id");
  generateButton.hidden = !["unregistered", "rejected"].includes(registration.status)
    || registration.can_register === false;
  generateButton.disabled = false;
  const sendButton = document.querySelector("#send-registration-request");
  sendButton.hidden = registration.status !== "generated";
  sendButton.disabled = false;
  const platform = registration.platform_info || registration.request_platform || {};
  const details = {
    "registration-employee-name": registration.employee_name,
    "registration-employee-id": registration.employee_id,
    "registration-asset-id": registration.asset_id,
    "registration-laptop": [registration.brand, registration.model].filter(Boolean).join(" "),
    "registration-browser": platform.browser,
    "registration-browser-version": platform.browser_version,
    "registration-operating-system": platform.operating_system,
    "registration-os-version": platform.os_version,
    "registration-extension-version": platform.extension_version
  };
  Object.entries(details).forEach(([id, value]) => {
    document.getElementById(id).textContent = value || "Not provided";
  });
  if (registration.status === "pending_verification") {
    title.textContent = "Awaiting Admin Approval";
    intro.textContent = "Your registration request was sent to your administrator. Extension access will be available after approval.";
    registrationMessage.textContent = "Your device registration is awaiting administrator approval.";
  } else if (registration.status === "generated") {
    title.textContent = "Device Registration";
    intro.textContent = "Review the device information and send this registration request to your administrator for approval.";
    registrationMessage.textContent = "Registration ID generated. Send the request when you're ready.";
  } else if (registration.status === "unregistered") {
    title.textContent = "Device Registration";
    intro.textContent = "This assignment needs a new device registration before you can access the extension.";
    registrationMessage.textContent = "Generate a registration ID to begin.";
  } else if (registration.status === "rejected") {
    title.textContent = "Registration Rejected";
    intro.textContent = "Your administrator rejected this registration. You may generate a new request if permitted.";
    registrationMessage.textContent = registration.rejection_reason
      ? `Your device registration was rejected: ${registration.rejection_reason}`
      : "Your device registration was rejected. Please contact your administrator.";
    registrationMessage.classList.add("is-error");
  } else if (["terminated", "revoked"].includes(registration.status)) {
    title.textContent = "Device Access Revoked";
    intro.textContent = "This device is no longer assigned to your account.";
    registrationMessage.textContent = "This device has been deactivated. Please contact your administrator.";
    registrationMessage.classList.add("is-error");
  } else if (registration.status === "device_mismatch") {
    title.textContent = "Device Not Authorized";
    intro.textContent = "The registered installation does not match the device assigned to this account.";
    registrationMessage.textContent = "This device is not authorized for your account.";
    registrationMessage.classList.add("is-error");
  } else {
    title.textContent = "Device Verification Unavailable";
    intro.textContent = registration.error || "LOCTIV could not verify this device. Check the extension settings and try again.";
    registrationMessage.textContent = registration.error || "Device status could not be retrieved from the server.";
    registrationMessage.classList.add("is-error");
    return;
  }
}

async function refreshState() {
  const state = await sendMessage({ type: "get-extension-state" });
  if (!state || state.ok === false) {
    document.querySelector("#home-navigation").hidden = true;
    document.body.classList.remove("is-authenticated");
    document.querySelector("#profile-menu").classList.remove("is-authenticated");
    document.querySelector("#sign-out").hidden = true;
    settingsSection.hidden = true;
    loginSection.hidden = false;
    registrationSection.hidden = true;
    homeSection.hidden = true;
    document.querySelector("#device-verification-status").hidden = true;
    document.querySelector("#login-message").textContent = state?.error || "Unable to check your employee session.";
    document.querySelector("#login-message").classList.add("is-error");
    refreshLoginEnvironmentAvailability();
    return;
  }
  const registration = state.registration;
  if (!state.signedIn) {
    document.querySelector("#home-navigation").hidden = true;
    document.body.classList.remove("is-authenticated");
    document.querySelector("#profile-menu").classList.remove("is-authenticated");
    document.querySelector("#sign-out").hidden = true;
    settingsSection.hidden = true;
    homeSection.hidden = true;
    if (registration && ["unregistered", "generated", "pending_verification", "rejected", "device_mismatch"].includes(registration.status)) {
      showRegistration(registration);
      return;
    }
    registrationSection.hidden = true;
    loginSection.hidden = false;
    document.querySelector("#device-verification-status").hidden = true;
    const loginMessage = document.querySelector("#login-message");
    loginMessage.classList.remove("is-error");
    refreshLoginEnvironmentAvailability();
    const accessMessages = {
      no_assignment: "No device has been assigned to your account. Please contact your administrator.",
      account_inactive: "This account is inactive or has no active employee directory record. Please contact your administrator.",
      session_revoked: "Your previous session was revoked. Please sign in again.",
      terminated: "This device assignment is no longer active. Please contact your administrator.",
      revoked: "This device assignment is no longer active. Please contact your administrator.",
      unavailable: registration?.error || state.error || "Device verification is unavailable."
    };
    loginMessage.textContent = registration?.status === "role_ineligible"
      ? employeeRoleAccessMessage(registration.role)
      : accessMessages[registration?.status] || "";
    if (loginMessage.textContent) loginMessage.classList.add("is-error");
    return;
  }
  setDeviceStatus(registration.status);
  document.querySelector("#device-verification-status").hidden = false;
  registrationSection.hidden = true;
  loginSection.hidden = true;
  document.querySelector("#device-info-id").textContent = registration.device_id || "Not provided";
  document.querySelector("#device-info-asset").textContent = registration.asset_id || "Not provided";
  document.querySelector("#device-info-model").textContent = registration.model || "Not provided";
  if (state.signedIn) {
    loginSection.hidden = true;
    homeSection.hidden = false;
    document.querySelector("#home-navigation").hidden = false;
    document.body.classList.add("is-authenticated");
    document.querySelector("#profile-menu").classList.add("is-authenticated");
    document.querySelector("#sign-out").hidden = false;
    document.querySelector("#device-verification-status").hidden = true;
    await loadHome();
    return;
  }
  document.querySelector("#device-information").open = false;
  loginSection.hidden = false;
  homeSection.hidden = true;
  if (state.error) document.querySelector("#login-message").textContent = state.error;
}

async function loadHome() {
  const message = document.querySelector("#home-message");
  const version = document.querySelector("#release-version");
  const summary = document.querySelector("#release-summary");
  const notes = document.querySelector("#release-notes");
  const releaseDialog = document.querySelector("#extension-release-dialog");
  const releaseDialogVersion = document.querySelector("#extension-release-version");
  const releaseDialogDate = document.querySelector("#extension-release-date");
  const releaseDialogTitle = document.querySelector("#extension-release-title");
  const releaseDialogSummary = document.querySelector("#extension-release-summary");
  const releaseDialogStatus = document.querySelector("#extension-release-status");
  const releaseDialogItems = document.querySelector("#extension-release-items");
  const notificationState = await loadEmployeeNotifications();
  if (notificationState?.role && !["employee", "it_staff"].includes(notificationState.role)) {
    const roleLabel = notificationState.role === "administrator" ? "Administrator"
      : notificationState.role === "it_staff" ? "IT Staff" : "another role";
    await sendMessage({ type: "employee-sign-out" });
    document.querySelector("#home-navigation").hidden = true;
    document.querySelector("#profile-menu").classList.remove("is-authenticated");
    document.querySelector("#sign-out").hidden = true;
    homeSection.hidden = true;
    registrationSection.hidden = true;
    loginSection.hidden = false;
    const loginMessage = document.querySelector("#login-message");
    loginMessage.textContent = `Your account role changed to ${roleLabel}. Sign in to the appropriate LOCTIV application to continue.`;
    loginMessage.classList.add("is-error");
    return;
  }
  message.textContent = "Loading Home…";
  const data = await sendMessage({ type: "get-extension-home-data" });
  if (!data || data.ok === false) {
    message.textContent = data?.error || "Unable to load extension Home.";
    return;
  }

  document.querySelector("#home-employee").textContent = data.employee || "Employee";
  document.querySelector("#home-device-id").textContent = data.registration.device_id || "Unavailable";
  document.querySelector("#home-device-asset-id").textContent = data.dashboard.device_asset_id || "Not provided";
  document.querySelector("#work-session-employee").textContent = data.dashboard.employee || data.employee || "Employee";
  document.querySelector("#assigned-schedule").textContent = data.dashboard.schedule || "No schedule assigned";
  document.querySelector("#work-session-schedule-badge").textContent = data.dashboard.schedule_name || "Schedule";
  document.querySelector("#website-visits-count").textContent = String(data.dashboard.website_visits ?? 0);
  document.querySelector("#blocked-count").textContent = String(data.dashboard.blocked_count ?? 0);
  document.querySelector("#open-tickets-count").textContent = String(data.dashboard.open_tickets ?? 0);
  document.querySelector("#home-device-model").textContent = data.dashboard.device_model || "Managed company device";
  document.querySelector("#sync-status").textContent = data.dashboard.last_sync ? "Online" : "—";
  document.querySelector("#sync-time").textContent = data.dashboard.last_sync
    ? `Last update ${formatEmployeeDate(data.dashboard.last_sync)}`
    : "Last update";
  const connected = data.demo_mode || data.dashboard.device_connected;
  const deviceStatus = document.querySelector("#managed-device-status");
  deviceStatus.textContent = connected ? "Online" : "Offline";
  deviceStatus.classList.toggle("is-offline", !connected);
  const workSession = data.dashboard.work_session;
  const sessionActive = Boolean(workSession);
  const sessionStatus = document.querySelector("#work-session-state");
  const sessionLabels = {
    working: "Working",
    idle: "Idle",
    lunch: "Lunch Break",
    overtime: "Overtime",
    extended: "Extended Session",
    clocked_out: "Clocked Out"
  };
  const normalizedSessionStatus = String(workSession?.status || "").toLowerCase();
  sessionStatus.textContent = sessionActive
    ? sessionLabels[normalizedSessionStatus] || "Clocked In"
    : "Not Clocked In";
  sessionStatus.classList.toggle("is-offline", !sessionActive);
  sessionStatus.classList.toggle("is-active", sessionActive);
  sessionStatus.classList.toggle("is-session-idle", normalizedSessionStatus === "idle");
  sessionStatus.classList.toggle("is-session-lunch", normalizedSessionStatus === "lunch");
  sessionStatus.classList.toggle("is-session-overtime", normalizedSessionStatus === "overtime");
  sessionStatus.classList.toggle("is-session-extended", normalizedSessionStatus === "extended");
  document.querySelector("#clock-in-time").textContent = workSession?.clock_in_at
    ? `Clocked in ${formatEmployeeDate(workSession.clock_in_at)}`
    : "Not clocked in";
  document.querySelector("#clock-in-button").hidden = sessionActive;
  document.querySelector("#clock-out-button").hidden = !sessionActive;
  document.querySelector("#clock-out-button").dataset.sessionId = workSession?.id || "";
  currentHomeData = data;
  const release = data.release;
  const releaseVersion = release?.version || chrome.runtime.getManifest().version;
  const releaseDate = release?.release_date || "";
  const extensionUpdates = [
    ...(release?.extension_features || []).map((item) => ({ item, category: "Feature" })),
    ...(release?.extension_improvements || []).map((item) => ({ item, category: "Improvement" })),
    ...(release?.extension_bug_fixes || []).map((item) => ({ item, category: "Fix" }))
  ].map(({ item, category }) => ({
    category,
    title: typeof item === "string" ? category : item?.title || item?.name || category,
    description: typeof item === "string" ? item : item?.description || item?.summary || ""
  })).filter((item) => item.description);

  version.textContent = data.demo_mode ? "Local demo" : releaseVersion;
  version.classList.toggle("is-demo", data.demo_mode === true);
  version.disabled = false;
  version.setAttribute("aria-label", `${data.demo_mode ? "Local demo" : `Version ${releaseVersion}`}. Open extension update details.`);
  summary.textContent = release?.extension_summary || "See the latest improvements to your LOCTIV employee extension.";

  const previewNotes = extensionUpdates.slice(0, 3).map((item) => {
    const listItem = document.createElement("li");
    listItem.textContent = item.title === item.category ? item.description : `${item.title}: ${item.description}`;
    return listItem;
  });
  notes.replaceChildren(...previewNotes);

  releaseDialogVersion.textContent = `Version ${releaseVersion}`;
  releaseDialogDate.textContent = formatReleaseDate(releaseDate);
  releaseDialogDate.dateTime = releaseDate;
  releaseDialogTitle.textContent = release?.extension_title || "";
  releaseDialogSummary.textContent = release?.extension_summary || "";
  releaseDialogStatus.textContent = extensionUpdates.length ? "" : "No extension-specific release notes are available for this version.";
  releaseDialogItems.replaceChildren(...extensionUpdates.map((item, index) => {
    const listItem = document.createElement("li");
    const heading = document.createElement("div");
    const title = document.createElement("strong");
    const category = document.createElement("span");
    const description = document.createElement("p");
    listItem.className = `extension-release-item is-${item.category.toLowerCase()}`;
    heading.className = "extension-release-item-heading";
    title.textContent = item.title;
    category.className = "extension-release-category";
    category.textContent = item.category;
    if (index === 0) {
      const badge = document.createElement("span");
      badge.className = "extension-release-new";
      badge.textContent = "New";
      heading.append(title, badge, category);
    } else {
      heading.append(title, category);
    }
    description.textContent = item.description;
    listItem.append(heading, description);
    return listItem;
  }));
  releaseDialog.dataset.releaseReady = "true";
  message.textContent = "";
  if (employeeNotificationRefreshTimer) clearInterval(employeeNotificationRefreshTimer);
  employeeNotificationRefreshTimer = setInterval(() => {
    if (document.querySelector("#employee-notification-center").hidden) return;
    loadEmployeeNotifications().catch((error) => console.error("Unable to refresh employee notifications.", error));
  }, 15000);
}

async function loadEmployeeNotifications() {
  const center = document.querySelector("#employee-notification-center");
  const status = document.querySelector("#employee-notification-status");
  const list = document.querySelector("#employee-notification-list");
  const count = document.querySelector("#employee-notification-count");
  const response = await sendMessage({ type: "get-employee-notifications" });
  if (response?.demo_mode) {
    center.hidden = true;
    return response;
  }
  center.hidden = false;
  if (!response?.ok) {
    status.textContent = response?.error || "Unable to load notifications.";
    status.classList.add("is-error");
    count.textContent = "Unavailable";
    return null;
  }

  const notifications = response.notifications || [];
  status.classList.remove("is-error");
  status.textContent = "";
  count.textContent = `${notifications.filter((item) => !item.is_read).length} unread · ${notifications.length} total`;
  list.replaceChildren();
  if (!notifications.length) {
    const empty = document.createElement("li");
    empty.className = "employee-notification-empty";
    empty.textContent = "No notifications.";
    list.append(empty);
  }
  notifications.forEach((notification) => {
    const payload = typeof notification.payload === "string"
      ? (() => {
        try {
          return JSON.parse(notification.payload);
        } catch {
          return {};
        }
      })()
      : notification.payload || {};
    const item = document.createElement("li");
    const button = document.createElement("button");
    const title = document.createElement("strong");
    const body = document.createElement("span");
    const source = document.createElement("small");
    const time = document.createElement("time");
    const severity = ["success", "info", "warning", "error"].includes(notification.type)
      ? notification.type
      : payload.operation_result === "partial" ? "warning"
        : payload.operation_result === "failure" ? "error" : "info";
    item.className = `employee-notification-item is-${severity}${notification.is_read ? "" : " is-unread"}`;
    title.textContent = notification.title || "Notification";
    body.textContent = notification.body || "Notification";
    source.textContent = [
      payload.actor_name || (payload.event_source === "system" ? "System" : ""),
      payload.module || ""
    ].filter(Boolean).join(" · ");
    time.dateTime = notification.created_at || "";
    time.textContent = formatEmployeeDate(notification.created_at);
    button.append(title, body, source, time);
    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        await sendMessage({
          type: "mark-employee-notification-read",
          notification_id: notification.id
        });
        if (payload.href === "#settings") await showSettings();
        await loadEmployeeNotifications();
      } catch (error) {
        status.textContent = error.message || "Unable to open this notification.";
        status.classList.add("is-error");
        button.disabled = false;
      }
    });
    item.append(button);
    list.append(item);
  });

  const toast = document.querySelector("#employee-notification-toast");
  const newestUnread = notifications.find((item) => {
    let payload = item.payload || {};
    if (typeof payload === "string") {
      try {
        payload = JSON.parse(payload);
      } catch {
        payload = {};
      }
    }
    return !item.is_read && payload.toast_on_delivery !== false;
  });
  if (!newestUnread || !response.profile_id) return response;
  const toastKey = `loctiv-employee-toast-ids:${response.profile_id}`;
  const stored = await chrome.storage.local.get(toastKey);
  const shownIds = Array.isArray(stored[toastKey]) ? stored[toastKey] : [];
  if (shownIds.includes(String(newestUnread.id))) return response;
  await chrome.storage.local.set({
    [toastKey]: [...shownIds, String(newestUnread.id)].slice(-100)
  });
  document.querySelector("#employee-notification-toast-title").textContent = newestUnread.title || "LOCTIV notification";
  document.querySelector("#employee-notification-toast-body").textContent = newestUnread.body || "You have a new notification.";
  toast.dataset.type = newestUnread.type || "info";
  toast.hidden = false;
  if (employeeNotificationToastTimer) clearTimeout(employeeNotificationToastTimer);
  employeeNotificationToastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 5000);
  return response;
}

function formatReleaseDate(value) {
  if (!value) return "Release date unavailable";
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? "Release date unavailable" : new Intl.DateTimeFormat("en-PH", {
    year: "numeric",
    month: "long",
    day: "numeric"
  }).format(date);
}

function formatEmployeeDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : new Intl.DateTimeFormat("en-PH", {
    month: "numeric",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function formatScheduleTime(value) {
  const match = String(value || "").match(/^(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const date = new Date();
  date.setHours(Number(match[1]), Number(match[2]), 0, 0);
  return new Intl.DateTimeFormat("en-PH", { hour: "numeric", minute: "2-digit" }).format(date);
}

function getScheduledTimeRange(schedule) {
  const startValue = String(schedule?.schedule_start_time || "");
  const endValue = String(schedule?.schedule_end_time || "");
  const startMatch = startValue.match(/^(\d{1,2}):(\d{2})/);
  const endMatch = endValue.match(/^(\d{1,2}):(\d{2})/);
  const start = formatScheduleTime(startValue);
  const end = formatScheduleTime(endValue);
  if (!start || !end) return "Not available";
  const startMinutes = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const endMinutes = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  const overnight = endMinutes <= startMinutes;
  return `${start}–${end}${overnight ? " · Overnight" : ""}`;
}

function getScheduledDuration(schedule) {
  const startMatch = String(schedule?.schedule_start_time || "").match(/^(\d{1,2}):(\d{2})/);
  const endMatch = String(schedule?.schedule_end_time || "").match(/^(\d{1,2}):(\d{2})/);
  if (!startMatch || !endMatch) return "Not available";
  const startMinutes = Number(startMatch[1]) * 60 + Number(startMatch[2]);
  const endMinutes = Number(endMatch[1]) * 60 + Number(endMatch[2]);
  const durationMinutes = (endMinutes - startMinutes + 1440) % 1440;
  if (!durationMinutes) return "Not available";
  const hours = Math.floor(durationMinutes / 60);
  const minutes = durationMinutes % 60;
  return [hours ? `${hours}h` : "", minutes ? `${minutes}m` : ""].filter(Boolean).join(" ");
}

function formatWorkedDuration(clockInAt) {
  const start = new Date(clockInAt);
  if (!clockInAt || Number.isNaN(start.getTime())) return "Not available";
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - start.getTime()) / 60000));
  const hours = Math.floor(elapsedMinutes / 60);
  const minutes = elapsedMinutes % 60;
  return `${hours}h ${minutes}m`;
}

function updateClockOutDuration(clockInAt) {
  document.querySelector("#clock-out-working-duration").textContent = formatWorkedDuration(clockInAt);
}

function closeClockOutDialog() {
  if (clockOutDurationTimer) clearInterval(clockOutDurationTimer);
  clockOutDurationTimer = null;
}

function showEmployeePage(page) {
  document.querySelectorAll(".employee-page").forEach((section) => {
    section.hidden = section.id !== `${page}-page`;
  });
  document.querySelectorAll("#home-navigation [data-page]").forEach((button) => {
    button.classList.toggle("home-navigation-current", button.dataset.page === page);
  });
}

function ticketStatusLabel(value) {
  const status = String(value || "open").toLowerCase();
  return ({
    open: "New",
    in_progress: "In Progress",
    waiting: "Pending",
    resolved: "Resolved",
    closed: "Closed"
  })[status] || status.replaceAll("_", " ");
}

function renderTicketRows() {
  const list = document.querySelector("#ticket-list");
  list.replaceChildren();
  const search = document.querySelector("#ticket-search").value.trim().toLowerCase();
  const exactStatus = document.querySelector("#ticket-status-filter").value;
  const activeStatuses = ["open", "in_progress", "waiting"];
  const filteredTickets = employeeTickets.filter((ticket) => {
    const status = String(ticket.status || "open").toLowerCase();
    const matchesTab = ticketTabFilter === "all"
      || (ticketTabFilter === "open" && activeStatuses.includes(status))
      || status === ticketTabFilter;
    const matchesStatus = !exactStatus || status === exactStatus;
    const searchable = [ticket.number, ticket.subject, ticket.category, ticket.priority, status].join(" ").toLowerCase();
    return matchesTab && matchesStatus && searchable.includes(search);
  });
  if (!filteredTickets.length) {
    document.querySelector("#tickets-message").textContent = employeeTickets.length
      ? "No tickets match your filters."
      : "You don’t have any tickets yet.";
    return;
  }
  document.querySelector("#tickets-message").textContent = "";
  filteredTickets.forEach((ticket) => {
    const button = document.createElement("button");
    button.className = "ticket-list-item";
    button.type = "button";
    button.dataset.ticketId = ticket.id;
    const title = document.createElement("strong");
    title.textContent = ticket.number || "Ticket";
    const status = document.createElement("span");
    status.className = "ticket-list-status";
    if (String(ticket.status || "open").toLowerCase() === "open") {
      status.classList.add("is-open");
    }
    status.textContent = ticketStatusLabel(ticket.status);
    const subject = document.createElement("span");
    subject.className = "ticket-list-subject";
    subject.textContent = ticket.subject || "Untitled";
    const meta = document.createElement("small");
    meta.textContent = `${ticket.category || "Support"} · ${ticket.priority || "Medium"} priority · ${formatEmployeeDate(ticket.created_at)}`;
    button.append(title, status, subject, meta);
    list.append(button);
  });
}

function updateTicketCounts() {
  const statusOf = (ticket) => String(ticket.status || "open").toLowerCase();
  const counts = {
    all: employeeTickets.length,
    open: employeeTickets.filter((ticket) => ["open", "in_progress", "waiting"].includes(statusOf(ticket))).length,
    resolved: employeeTickets.filter((ticket) => statusOf(ticket) === "resolved").length,
    closed: employeeTickets.filter((ticket) => statusOf(ticket) === "closed").length
  };
  Object.entries(counts).forEach(([key, count]) => {
    document.querySelector(`#ticket-count-${key}`).textContent = String(count);
  });
}

async function loadTickets() {
  const message = document.querySelector("#tickets-message");
  message.textContent = "Loading your tickets…";
  const tickets = await sendMessage({ type: "get-employee-tickets" });
  if (!Array.isArray(tickets)) {
    message.textContent = tickets?.error || "Unable to load tickets.";
    return;
  }
  employeeTickets = tickets;
  updateTicketCounts();
  renderTicketRows();
}

async function openTicket(ticketId) {
  showEmployeePage("ticket-detail");
  document.querySelector("#ticket-detail-title").textContent = "Loading ticket…";
  const ticket = await sendMessage({ type: "get-employee-ticket", ticket_id: ticketId });
  if (!ticket || ticket.ok === false) {
    document.querySelector("#ticket-detail-title").textContent = "Ticket unavailable";
    document.querySelector("#ticket-detail-description").textContent = ticket?.error || "Unable to load this ticket.";
    return;
  }
  currentTicket = ticket;
  document.querySelector("#ticket-detail-title").textContent = `${ticket.number} · ${ticket.subject}`;
  document.querySelector("#ticket-detail-description").textContent = ticket.description || "";
  document.querySelector("#ticket-detail-meta").textContent = `${ticket.category || "Support"} · ${ticketStatusLabel(ticket.status)} · ${ticket.priority || "medium"} · ${formatEmployeeDate(ticket.created_at)}`;
  const messages = document.querySelector("#ticket-messages");
  messages.replaceChildren();
  const conversationItems = [
    ...(ticket.messages || []).map((item) => ({ ...item, type: "message" })),
    ...(ticket.attachments || []).map((item) => ({
      ...(typeof item === "string" ? { file_name: item } : item),
      type: "attachment"
    }))
  ].sort((left, right) => new Date(left.created_at || 0) - new Date(right.created_at || 0));
  conversationItems.forEach((item) => {
    if (item.type === "message") {
      const message = document.createElement("article");
      message.className = "ticket-message";
      const author = document.createElement("strong");
      author.textContent = item.author || (item.author_profile_id && item.author_profile_id === ticket.current_profile_id ? "You" : "LOCTIV team");
      const date = document.createElement("time");
      date.textContent = formatEmployeeDate(item.created_at);
      const body = document.createElement("p");
      body.textContent = item.body;
      message.append(author, date, body);
      messages.append(message);
      return;
    }
    const attachment = document.createElement("article");
    attachment.className = "ticket-message ticket-attachment-message";
    const heading = document.createElement("strong");
    heading.textContent = item.file_name || "Ticket attachment";
    attachment.append(heading);
    if (item.created_at) {
      const date = document.createElement("time");
      date.textContent = formatEmployeeDate(item.created_at);
      attachment.append(date);
    }
    if (item.signed_url) {
      const link = document.createElement("a");
      link.href = item.signed_url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.textContent = "Open attachment";
      if (item.mime_type?.startsWith("image/")) {
        const preview = document.createElement("img");
        preview.src = item.signed_url;
        preview.alt = item.file_name || "Ticket attachment preview";
        preview.loading = "lazy";
        attachment.append(preview);
      }
      attachment.append(link);
    } else {
      const label = document.createElement("span");
      label.textContent = item.file_name || "Attachment";
      attachment.append(label);
    }
    messages.append(attachment);
  });
  const closed = ["resolved", "closed"].includes(String(ticket.status || "").toLowerCase());
  document.querySelector("#ticket-reply-form").hidden = closed;
  const closedMessage = document.querySelector("#ticket-closed-message");
  closedMessage.hidden = !closed;
  closedMessage.textContent = closed
    ? `This ticket is ${ticketStatusLabel(ticket.status)}. Replies are disabled. Contact your administrator or IT staff if you need more help.`
    : "";
  showEmployeePage("ticket-detail");
}

async function loadTicketCategories() {
  const select = document.querySelector("#issue-category");
  const prioritySelect = document.querySelector("#issue-priority");
  const [categories, priorities] = await Promise.all([
    sendMessage({ type: "get-ticket-categories" }),
    sendMessage({ type: "get-ticket-priorities" })
  ]);
  select.replaceChildren(new Option("Select a category", ""));
  if (!Array.isArray(categories)) {
    document.querySelector("#report-issue-message").textContent = categories?.error || "Unable to load issue categories.";
    return;
  }
  reportTicketCategories = categories;
  categories.forEach((category) => {
    if (typeof category === "string") select.add(new Option(category, category));
    else select.add(new Option(category.name, category.id));
  });
  prioritySelect.replaceChildren(new Option("Select a priority", ""));
  if (!Array.isArray(priorities)) {
    document.querySelector("#report-issue-message").textContent = priorities?.error || "Unable to load ticket priorities.";
    return;
  }
  reportTicketPriorities = priorities;
  select.onchange = () => renderReportTicketPriorities();
  renderReportTicketPriorities();
}

function renderReportTicketPriorities() {
  const categorySelect = document.querySelector("#issue-category");
  const prioritySelect = document.querySelector("#issue-priority");
  const categoryId = categorySelect.value;
  const category = reportTicketCategories.find((item) => item && typeof item === "object" && item.id === categoryId);
  const defaultPriority = reportTicketPriorities.find((priority) =>
    priority.id === category?.default_priority_id
  );
  prioritySelect.replaceChildren(new Option(
    categoryId ? (defaultPriority ? defaultPriority.name : "No default priority available") : "Choose a category first",
    ""
  ));
  if (defaultPriority) {
    prioritySelect.replaceChildren(new Option(defaultPriority.name, defaultPriority.id, true, true));
  }
  prioritySelect.disabled = true;
}

const ticketAttachmentLimit = 5 * 1024 * 1024;
const ticketAttachmentMimeTypes = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const reportAttachmentMimeTypes = ["image/jpeg", "image/png", "application/pdf"];

function getTicketAttachmentMimeType(file) {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase();
  return ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", pdf: "application/pdf" })[extension] || "";
}

function formatAttachmentSize(bytes) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderReportAttachments() {
  const list = document.querySelector("#issue-attachment-list");
  list.replaceChildren();
  selectedReportFiles.forEach((entry, index) => {
    const item = document.createElement("li");
    item.className = "report-upload-item";
    const icon = document.createElement("span");
    icon.className = "report-upload-file-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 14.5v3A2.5 2.5 0 0 0 7.5 20h9a2.5 2.5 0 0 0 2.5-2.5v-3"></path></svg>';
    const fileInfo = document.createElement("span");
    fileInfo.className = "report-upload-file";
    const name = document.createElement("strong");
    name.textContent = entry.file.name;
    const details = document.createElement("small");
    details.textContent = `${formatAttachmentSize(entry.file.size)} · ${entry.status === "Uploaded" ? "Uploaded" : getTicketAttachmentMimeType(entry.file)}`;
    fileInfo.append(name, details);
    if (entry.error) {
      const error = document.createElement("small");
      error.className = "report-upload-file-error";
      error.textContent = entry.error;
      fileInfo.append(error);
    }

    const actions = document.createElement("div");
    actions.className = "report-upload-actions";
    const status = document.createElement("small");
    status.className = `report-upload-status${entry.error ? " is-error" : ""}${entry.status === "Uploaded" ? " is-complete" : ""}`;
    status.textContent = entry.error ? "Error" : entry.status === "Uploaded" ? "Uploaded" : entry.status;
    actions.append(status);
    if (!reportUploadInProgress && entry.status !== "Uploaded") {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "report-upload-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove ${entry.file.name}`);
      remove.addEventListener("click", () => {
        selectedReportFiles.splice(index, 1);
        renderReportAttachments();
      });
      actions.append(remove);
    }

    item.append(fileInfo, actions);
    if (entry.status === "Uploading" || entry.progress > 0) {
      const progress = document.createElement("span");
      progress.className = "report-upload-progress";
      progress.setAttribute("role", "progressbar");
      progress.setAttribute("aria-label", `Uploading ${entry.file.name}`);
      progress.setAttribute("aria-valuemin", "0");
      progress.setAttribute("aria-valuemax", "100");
      progress.setAttribute("aria-valuenow", String(entry.progress));
      const bar = document.createElement("span");
      bar.style.width = `${entry.progress}%`;
      progress.append(bar);
      item.append(progress);
    }
    item.prepend(icon);
    list.append(item);
  });
  document.querySelector("#issue-attachment-browse").disabled = reportUploadInProgress || Boolean(pendingReportTicket);
  document.querySelector("#report-issue-submit").textContent = pendingReportTicket ? "Retry Attachments" : "Submit Ticket";
  document.querySelector("#issue-attachment-dropzone").setAttribute(
    "aria-disabled",
    String(reportUploadInProgress || Boolean(pendingReportTicket))
  );
}

function addReportAttachments(files) {
  const error = document.querySelector("#issue-attachment-error");
  const accepted = [];
  const rejected = [];
  for (const file of files) {
    const mimeType = getTicketAttachmentMimeType(file);
    if (!reportAttachmentMimeTypes.includes(mimeType)) {
      rejected.push(`${file.name}: attach a PNG, JPG, JPEG, or PDF file.`);
      continue;
    }
    if (file.size <= 0 || file.size > ticketAttachmentLimit) {
      rejected.push(`${file.name}: files must be larger than 0 bytes and no larger than 5 MB.`);
      continue;
    }
    const duplicate = selectedReportFiles.some((entry) =>
      entry.file.name === file.name && entry.file.size === file.size && entry.file.lastModified === file.lastModified
    );
    if (!duplicate) accepted.push({ file, status: "Ready", progress: 0, error: "", storagePath: "", storageUploaded: false });
  }
  selectedReportFiles.push(...accepted);
  error.hidden = rejected.length === 0;
  error.textContent = rejected.join(" ");
  renderReportAttachments();
}

async function uploadTicketAttachment(file, ticketId, onProgress = () => {}, allowedMimeTypes = ticketAttachmentMimeTypes, attachmentState = null) {
  if (!file) return null;
  const mimeType = getTicketAttachmentMimeType(file);
  if (file.size <= 0 || file.size > ticketAttachmentLimit) throw new Error("Attachments must be larger than 0 bytes and no larger than 5 MB.");
  if (!allowedMimeTypes.includes(mimeType)) {
    throw new Error("Attach a JPG, PNG, or PDF file.");
  }
  const stored = await chrome.storage.local.get(["loctivEmployeeSession"]);
  const config = globalThis.LOCTIV_CONFIG;
  const session = stored.loctivEmployeeSession;
  const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "_");
  if (session?.demo_mode) {
    const saved = await sendMessage({
      type: "store-ticket-attachment",
      attachment: { ticket_id: ticketId, file_name: file.name, mime_type: mimeType, file_size: file.size, storage_path: `local-demo/${safeName}` }
    });
    if (!saved?.ok) throw new Error(saved?.error || "Unable to save the attachment.");
    return file.name;
  }
  if (!config?.supabaseUrl || !config.supabaseAnonKey || !session?.access_token) {
    throw new Error("Employee session is unavailable. Sign in again before attaching files.");
  }
  const storagePath = attachmentState?.storagePath || `${session.user.id}/${ticketId}/${Date.now()}_${crypto.randomUUID()}_${safeName}`;
  if (attachmentState?.storageUploaded) {
    const savedMetadata = await sendMessage({
      type: "store-ticket-attachment",
      attachment: { ticket_id: ticketId, file_name: file.name, mime_type: mimeType, file_size: file.size, storage_path: storagePath }
    });
    if (!savedMetadata?.ok) throw new Error(savedMetadata?.error || "Attachment uploaded but could not be linked to the ticket.");
    return file.name;
  }
  if (attachmentState) attachmentState.storagePath = storagePath;
  const encodedPath = storagePath.split("/").map(encodeURIComponent).join("/");
  const url = `${config.supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/ticket-attachments/${encodedPath}`;
  try {
    await new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open("POST", url);
      request.setRequestHeader("apikey", config.supabaseAnonKey);
      request.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
      request.setRequestHeader("Content-Type", mimeType);
      request.setRequestHeader("x-upsert", "false");
      request.upload.addEventListener("progress", (event) => {
        if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
      });
      request.addEventListener("load", () => {
        if (request.status < 200 || request.status >= 300) {
          let error = {};
          try { error = JSON.parse(request.responseText); } catch {}
          reject(new Error(error.message || "Unable to upload attachment."));
          return;
        }
        if (attachmentState) attachmentState.storageUploaded = true;
        resolve();
      });
      request.addEventListener("error", () => reject(new Error("Network error while uploading attachment.")));
      request.addEventListener("abort", () => reject(new Error("Attachment upload was cancelled.")));
      request.send(file);
    });
  } catch (error) {
    if (attachmentState) attachmentState.storagePath = "";
    throw error;
  }
  onProgress(100);
  const saved = await sendMessage({
    type: "store-ticket-attachment",
    attachment: { ticket_id: ticketId, file_name: file.name, mime_type: mimeType, file_size: file.size, storage_path: storagePath }
  });
  if (!saved?.ok) throw new Error(saved?.error || "Attachment uploaded but could not be linked to the ticket.");
  return file.name;
}

async function navigateEmployeePage(event) {
  const button = event.target.closest("[data-page]");
  if (!button) return;
  const page = button.dataset.page;
  showEmployeePage(page);
  if (page === "tickets") await loadTickets();
  if (page === "report") await loadTicketCategories();
}

document.querySelector("#home-navigation").addEventListener("click", navigateEmployeePage);
const extensionReleaseDialog = document.querySelector("#extension-release-dialog");
document.querySelector("#release-version").addEventListener("click", () => {
  if (extensionReleaseDialog.dataset.releaseReady === "true") extensionReleaseDialog.showModal();
});
extensionReleaseDialog.querySelector(".extension-release-close").addEventListener("click", () => extensionReleaseDialog.close());
extensionReleaseDialog.querySelector("[data-extension-release-close]").addEventListener("click", () => extensionReleaseDialog.close());
document.querySelector("#home-section").addEventListener("click", (event) => {
  if (event.target.closest(".stat-card-link")) navigateEmployeePage(event);
});

const extensionPasswordInput = document.querySelector("#password");
const extensionPasswordToggle = document.querySelector("#password-toggle");
extensionPasswordToggle.addEventListener("click", () => {
  const reveal = extensionPasswordInput.type === "password";
  extensionPasswordInput.type = reveal ? "text" : "password";
  extensionPasswordToggle.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
  extensionPasswordToggle.title = reveal ? "Hide password" : "Show password";
  extensionPasswordToggle.setAttribute("aria-pressed", String(reveal));
  extensionPasswordToggle.querySelector(".password-eye-slash").hidden = !reveal;
});

document.querySelector("#refresh-tickets").addEventListener("click", loadTickets);
document.querySelector("#employee-notification-refresh").addEventListener("click", () => {
  loadEmployeeNotifications().catch((error) => {
    const status = document.querySelector("#employee-notification-status");
    status.textContent = error.message || "Unable to refresh notifications.";
    status.classList.add("is-error");
  });
});
document.querySelector("#employee-notification-toast-close").addEventListener("click", () => {
  document.querySelector("#employee-notification-toast").hidden = true;
  if (employeeNotificationToastTimer) clearTimeout(employeeNotificationToastTimer);
});

document.querySelector(".ticket-filters").addEventListener("click", (event) => {
  const filter = event.target.closest("[data-ticket-filter]");
  if (!filter) return;
  ticketTabFilter = filter.dataset.ticketFilter;
  document.querySelectorAll(".ticket-filter").forEach((button) => {
    button.classList.toggle("is-selected", button === filter);
  });
  renderTicketRows();
});

document.querySelector("#ticket-search").addEventListener("input", renderTicketRows);
document.querySelector("#ticket-status-filter").addEventListener("change", renderTicketRows);

document.querySelector("#ticket-list").addEventListener("click", (event) => {
  const ticket = event.target.closest("[data-ticket-id]");
  if (ticket) openTicket(ticket.dataset.ticketId);
});

document.querySelector("#ticket-back").addEventListener("click", async () => {
  showEmployeePage("tickets");
  await loadTickets();
});

document.querySelector("#ticket-reply-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!currentTicket) return;
  if (["resolved", "closed"].includes(String(currentTicket.status || "").toLowerCase())) {
    const closedMessage = document.querySelector("#ticket-closed-message");
    closedMessage.hidden = false;
    closedMessage.textContent = `This ticket is ${currentTicket.status}. Replies are disabled. Contact your administrator or IT staff if you need more help.`;
    return;
  }
  const message = document.querySelector("#ticket-reply-message");
  const submit = document.querySelector("#ticket-reply-submit");
  const body = document.querySelector("#ticket-reply").value.trim();
  const file = document.querySelector("#ticket-reply-attachment").files[0] || null;
  if (!body) return;
  submit.disabled = true;
  message.textContent = "Sending reply…";
  const result = await sendMessage({
    type: "reply-employee-ticket",
    reply: { ticket_id: currentTicket.id, body }
  });
  if (!result || result.ok === false) {
    message.textContent = result?.error || "Unable to send reply.";
    submit.disabled = false;
    return;
  }
  try {
    if (file) await uploadTicketAttachment(file, currentTicket.id);
    document.querySelector("#ticket-reply-form").reset();
    message.textContent = "Reply sent.";
    await openTicket(currentTicket.id);
  } catch (error) {
    message.textContent = `Reply sent, but the attachment failed: ${error.message}`;
    await openTicket(currentTicket.id);
  } finally {
    submit.disabled = false;
  }
});

const reportForm = document.querySelector("#report-issue-form");
const reportAttachmentInput = document.querySelector("#issue-attachment");
const reportDropzone = document.querySelector("#issue-attachment-dropzone");
const reportAttachmentError = document.querySelector("#issue-attachment-error");

document.querySelector("#issue-attachment-browse").addEventListener("click", (event) => {
  event.stopPropagation();
  if (!reportUploadInProgress && !pendingReportTicket) reportAttachmentInput.click();
});
reportDropzone.addEventListener("click", (event) => {
  if (event.target.closest("button") || reportUploadInProgress || pendingReportTicket) return;
  reportAttachmentInput.click();
});
reportAttachmentInput.addEventListener("change", () => {
  addReportAttachments(Array.from(reportAttachmentInput.files || []));
  reportAttachmentInput.value = "";
});
for (const dragEvent of ["dragenter", "dragover"]) {
  reportDropzone.addEventListener(dragEvent, (event) => {
    event.preventDefault();
    if (!reportUploadInProgress && !pendingReportTicket) reportDropzone.classList.add("is-dragging");
  });
}
for (const dragEvent of ["dragleave", "drop"]) {
  reportDropzone.addEventListener(dragEvent, (event) => {
    event.preventDefault();
    reportDropzone.classList.remove("is-dragging");
    if (dragEvent === "drop" && !reportUploadInProgress && !pendingReportTicket) {
      addReportAttachments(Array.from(event.dataTransfer?.files || []));
    }
  });
}
reportForm.addEventListener("reset", (event) => {
  if (reportUploadInProgress || pendingReportTicket) {
    event.preventDefault();
    const message = document.querySelector("#report-issue-message");
    message.textContent =
      "This ticket has already been created. Retry or remove the remaining attachments before leaving this form.";
    message.classList.add("is-error");
    return;
  }
  selectedReportFiles = [];
  reportAttachmentError.hidden = true;
  reportAttachmentError.textContent = "";
  const message = document.querySelector("#report-issue-message");
  message.textContent = "";
  message.classList.remove("is-error");
  renderReportAttachments();
  queueMicrotask(renderReportTicketPriorities);
});

reportForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const message = document.querySelector("#report-issue-message");
  const submit = document.querySelector("#report-issue-submit");
  const categorySelect = document.querySelector("#issue-category");
  submit.disabled = true;
  reportAttachmentError.hidden = true;
  message.classList.remove("is-error");
  message.textContent = pendingReportTicket ? "Retrying ticket attachments…" : "Submitting ticket…";
  reportUploadInProgress = true;
  renderReportAttachments();
  try {
    if (!pendingReportTicket) {
      const selectedCategory = categorySelect.selectedOptions[0];
      const selectedCategoryRecord = reportTicketCategories.find((item) =>
        item && typeof item === "object" && item.id === categorySelect.value
      );
      const selectedPriority = reportTicketPriorities.find((item) =>
        item.id === selectedCategoryRecord?.default_priority_id
      );
      const ticket = {
        category_id: categorySelect.value,
        category: selectedCategory?.textContent || "Support",
        priority_id: selectedPriority?.id || "",
        priority: selectedPriority?.name || "",
        subject: document.querySelector("#issue-subject").value.trim(),
        description: document.querySelector("#issue-description").value.trim(),
        affected: document.querySelector("#issue-affected").value.trim(),
        started: document.querySelector("#issue-started").value,
        steps: document.querySelector("#issue-steps").value.trim()
      };
      if (!ticket.category_id || !ticket.priority_id || !ticket.subject || !ticket.description) {
        message.textContent = "Choose a category with a configured default priority, then complete the subject and description.";
        message.classList.add("is-error");
        reportUploadInProgress = false;
        renderReportAttachments();
        return;
      }
      const result = await sendMessage({ type: "create-employee-ticket", ticket });
      if (!result || result.ok === false || !result.id) {
        throw new Error(result?.error || "Unable to submit ticket.");
      }
      pendingReportTicket = { id: result.id, number: result.number };
    }

    const failed = [];
    for (const entry of selectedReportFiles) {
      if (entry.status === "Uploaded") continue;
      entry.status = "Uploading";
      entry.error = "";
      renderReportAttachments();
      try {
        await uploadTicketAttachment(
          entry.file,
          pendingReportTicket.id,
          (progress) => {
            entry.progress = progress;
            renderReportAttachments();
          },
          reportAttachmentMimeTypes,
          entry
        );
        entry.status = "Uploaded";
        entry.progress = 100;
      } catch (error) {
        entry.status = "Failed";
        entry.error = error.message || "Unable to upload this file.";
        failed.push(entry);
      }
      renderReportAttachments();
    }
    reportUploadInProgress = false;
    renderReportAttachments();
    if (failed.length) {
      message.textContent = `Ticket ${pendingReportTicket.number} was created, but ${failed.length} attachment${failed.length === 1 ? "" : "s"} failed. Retry to upload the remaining files.`;
      message.classList.add("is-error");
      return;
    }
    const ticketNumber = pendingReportTicket.number;
    pendingReportTicket = null;
    selectedReportFiles = [];
    form.reset();
    message.textContent = `Ticket ${ticketNumber} submitted.`;
    await loadHome();
    await loadTickets();
    showEmployeePage("tickets");
  } catch (error) {
    reportUploadInProgress = false;
    renderReportAttachments();
    message.textContent = pendingReportTicket
      ? `Ticket ${pendingReportTicket.number} was created, but attachments could not be completed: ${error.message}`
      : error.message || "Unable to submit ticket.";
    message.classList.add("is-error");
  } finally {
    submit.disabled = false;
  }
});

document.querySelector("#clock-in-button").addEventListener("click", () => {
  const dialog = document.querySelector("#clock-in-dialog");
  if (!currentHomeData?.dashboard || currentHomeData.dashboard.work_session || dialog.open) return;
  const schedule = currentHomeData.dashboard;
  document.querySelector("#clock-in-schedule-name").textContent =
    schedule.schedule_name || "Schedule";
  document.querySelector("#clock-in-schedule-time").textContent =
    getScheduledTimeRange(schedule);
  document.querySelector("#clock-in-working-days").textContent =
    schedule.schedule_days || "Not available";
  document.querySelector("#clock-in-total-duration").textContent =
    getScheduledDuration(schedule);
  document.querySelector("#clock-in-status").textContent = "Not Clocked In";
  document.querySelector("#clock-in-dialog-message").textContent = "";
  dialog.showModal();
});

document.querySelector("#clock-in-confirm").addEventListener("click", async () => {
  const button = document.querySelector("#clock-in-confirm");
  const dialog = document.querySelector("#clock-in-dialog");
  const message = document.querySelector("#home-message");
  if (clockInSubmitting || currentHomeData?.dashboard?.work_session) return;
  clockInSubmitting = true;
  button.disabled = true;
  document.querySelector("#clock-in-dialog-message").textContent = "Starting work session…";
  try {
    const result = await sendMessage({ type: "clock-in" });
    if (!result?.ok) {
      document.querySelector("#clock-in-dialog-message").textContent = result?.error || "Unable to clock in.";
      return;
    }
    dialog.close();
    message.textContent = "";
    await loadHome();
  } finally {
    clockInSubmitting = false;
    button.disabled = false;
  }
});

document.querySelector("#clock-out-button").addEventListener("click", () => {
  const session = currentHomeData?.dashboard?.work_session;
  const dialog = document.querySelector("#clock-out-dialog");
  if (!session || !session.id || dialog.open) {
    document.querySelector("#home-message").textContent = "No active work session was found.";
    return;
  }
  document.querySelector("#clock-out-schedule-name").textContent =
    currentHomeData.dashboard.schedule_name || "Schedule";
  document.querySelector("#clock-out-clock-in-time").textContent =
    formatEmployeeDate(session.clock_in_at);
  document.querySelector("#clock-out-scheduled-end").textContent =
    formatScheduleTime(currentHomeData.dashboard.schedule_end_time) || "Not available";
  document.querySelector("#clock-out-status").textContent = "Clocked In";
  document.querySelector("#clock-out-dialog-message").textContent = "";
  updateClockOutDuration(session.clock_in_at);
  closeClockOutDialog();
  clockOutDurationTimer = setInterval(() => updateClockOutDuration(session.clock_in_at), 30000);
  dialog.showModal();
});

document.querySelector("#clock-out-dialog").addEventListener("close", closeClockOutDialog);

document.querySelector("#clock-out-confirm").addEventListener("click", async () => {
  const button = document.querySelector("#clock-out-confirm");
  const dialog = document.querySelector("#clock-out-dialog");
  const message = document.querySelector("#home-message");
  const session = currentHomeData?.dashboard?.work_session;
  if (clockOutSubmitting) return;
  if (!session || !session.id) {
    document.querySelector("#clock-out-dialog-message").textContent = "No active work session was found.";
    return;
  }
  clockOutSubmitting = true;
  button.disabled = true;
  document.querySelector("#clock-out-dialog-message").textContent = "Ending work session…";
  try {
    const result = await sendMessage({ type: "clock-out", session_id: session.id });
    if (!result?.ok) {
      document.querySelector("#clock-out-dialog-message").textContent = result?.error || "Unable to clock out.";
      return;
    }
    dialog.close();
    message.textContent = "";
    await loadHome();
  } finally {
    clockOutSubmitting = false;
    button.disabled = false;
  }
});

document.querySelector("#copy-registration-code").addEventListener("click", async () => {
  if (!registrationCode.textContent || registrationCode.textContent === "Unavailable") return;
  await navigator.clipboard.writeText(registrationCode.textContent);
  registrationMessage.textContent = "Registration ID copied.";
});

document.querySelector("#generate-registration-id").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  registrationMessage.classList.remove("is-error");
  registrationMessage.textContent = "Generating a secure Registration ID…";
  const response = await sendMessage({ type: "generate-registration-id" });
  if (!response?.ok) {
    registrationMessage.textContent = response?.error || "Unable to generate a Registration ID.";
    registrationMessage.classList.add("is-error");
    button.disabled = false;
    return;
  }
  await refreshState();
});

document.querySelector("#send-registration-request").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  const state = await sendMessage({ type: "get-extension-state" });
  const requestId = state?.registration?.request_id;
  if (!requestId) {
    registrationMessage.textContent = "Generate a Registration ID before sending the request.";
    registrationMessage.classList.add("is-error");
    button.disabled = false;
    return;
  }
  registrationMessage.classList.remove("is-error");
  registrationMessage.textContent = "Sending registration request…";
  const response = await sendMessage({ type: "send-registration-request", request_id: requestId });
  if (!response?.ok) {
    registrationMessage.textContent = response?.error || "Unable to send the registration request.";
    registrationMessage.classList.add("is-error");
    button.disabled = false;
    return;
  }
  await refreshState();
});

function formatSettingsDate(value) {
  if (!value) return "Not provided";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Not provided" : date.toLocaleString();
}

async function showSettings() {
  settingsReturnState = {
    loginHidden: loginSection.hidden,
    registrationHidden: registrationSection.hidden,
    homeHidden: homeSection.hidden,
    verificationHidden: document.querySelector("#device-verification-status").hidden,
    profileMenuHidden: document.querySelector("#profile-menu").hidden
  };
  loginSection.hidden = true;
  registrationSection.hidden = true;
  homeSection.hidden = true;
  document.querySelector("#home-navigation").hidden = true;
  document.querySelector("#profile-menu").hidden = true;
  settingsSection.hidden = false;
  const message = document.querySelector("#settings-message");
  message.classList.remove("is-error");
  message.textContent = "Loading account and device information…";
  const response = await sendMessage({ type: "get-employee-settings" });
  if (!response || response.ok === false) {
    message.textContent = response?.error || "Sign in with an authorized device to view settings.";
    message.classList.add("is-error");
    return;
  }
  const values = {
    "settings-employee-name": response.account.name,
    "settings-employee-id": response.account.employee_id,
    "settings-employee-email": response.account.email,
    "settings-account-status": response.account.status,
    "settings-device-id": response.device.device_id,
    "settings-asset-id": response.device.asset_id,
    "settings-device-brand": response.device.brand,
    "settings-device-model": response.device.model,
    "settings-serial-number": response.device.serial_number,
    "settings-browser": response.device.browser,
    "settings-browser-version": response.device.browser_version,
    "settings-operating-system": response.device.operating_system,
    "settings-os-version": response.device.os_version,
    "settings-extension-version": response.device.extension_version,
    "settings-registration-status": response.device.registration_status,
    "settings-registration-date": formatSettingsDate(response.device.registration_date),
    "settings-last-verified": formatSettingsDate(response.device.last_verified_at)
  };
  Object.entries(values).forEach(([id, value]) => {
    document.getElementById(id).textContent = value || "Not provided";
  });
  message.textContent = "Account and device details are read-only.";
}

document.querySelector("#open-settings").addEventListener("click", showSettings);
document.querySelector("#profile-menu").addEventListener("click", (event) => {
  if (event.target.closest("button")) document.querySelector("#profile-menu").open = false;
});
document.querySelector("#settings-back").addEventListener("click", () => {
  settingsSection.hidden = true;
  if (!settingsReturnState) {
    document.querySelector("#profile-menu").hidden = false;
    refreshState();
    return;
  }
  loginSection.hidden = settingsReturnState.loginHidden;
  registrationSection.hidden = settingsReturnState.registrationHidden;
  homeSection.hidden = settingsReturnState.homeHidden;
  document.querySelector("#home-navigation").hidden = settingsReturnState.homeHidden;
  document.querySelector("#device-verification-status").hidden = settingsReturnState.verificationHidden;
  document.querySelector("#profile-menu").hidden = settingsReturnState.profileMenuHidden;
  settingsReturnState = null;
});
document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = document.querySelector("#login");
  const message = document.querySelector("#login-message");
  const environment = selectedLoginEnvironment();
  button.disabled = true;
  message.classList.remove("is-error");
  message.textContent = environment === "demo"
    ? "Signing in to Demo and verifying the sample assignment…"
    : "Signing in and verifying this device…";
  const response = await sendMessage({
    type: "employee-login",
    environment,
    email: document.querySelector("#email").value.trim(),
    password: document.querySelector("#password").value
  });
  if (!response?.ok) {
    message.textContent = response?.error || "Unable to sign in.";
    message.classList.add("is-error");
    button.disabled = false;
    return;
  }
  extensionPasswordInput.value = "";
  extensionPasswordInput.type = "password";
  extensionPasswordToggle.setAttribute("aria-label", "Show password");
  extensionPasswordToggle.title = "Show password";
  extensionPasswordToggle.setAttribute("aria-pressed", "false");
  extensionPasswordToggle.querySelector(".password-eye-slash").hidden = true;
  await refreshState();
  button.disabled = false;
});

document.querySelector("#sign-out").addEventListener("click", async () => {
  if (employeeNotificationRefreshTimer) clearInterval(employeeNotificationRefreshTimer);
  employeeNotificationRefreshTimer = null;
  await sendMessage({ type: "employee-sign-out" });
  await refreshState();
});

document.querySelector("#registration-sign-out").addEventListener("click", async () => {
  if (employeeNotificationRefreshTimer) clearInterval(employeeNotificationRefreshTimer);
  employeeNotificationRefreshTimer = null;
  await sendMessage({ type: "employee-sign-out" });
  await refreshState();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  const sessionChange = changes.loctivEmployeeSession;
  if (areaName !== "local" || !sessionChange?.oldValue || sessionChange.newValue !== undefined) return;
  refreshState().catch((error) => console.error("Unable to refresh after employee access was revoked.", error));
});

refreshState().catch((error) => {
  loginSection.hidden = false;
  registrationSection.hidden = true;
  document.querySelector("#login-message").textContent = error.message || "Unable to check your employee session.";
  document.querySelector("#login-message").classList.add("is-error");
});
