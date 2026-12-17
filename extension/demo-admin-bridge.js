const demoEmployees = [
  { id: "demo-employee-001", name: "Alex Morgan", email: "employee@loctiv.demo", employee_number: "DEMO-001" },
  { id: "demo-employee-002", name: "Jamie Lee", email: "employee2@loctiv.demo", employee_number: "DEMO-002" }
];
const demoDevices = [{
  id: "demo-device-inventory-001",
  name: "Lenovo ThinkPad T14",
  brand: "Lenovo",
  model: "ThinkPad T14",
  asset_id: "DEMO-LAP-001",
  serial_number: "DEMO-SERIAL-001",
  availability: "assigned"
}];
const demoAssignments = [{
  id: "demo-device-assignment-001",
  employee_id: "demo-employee-001",
  device_id: "demo-device-inventory-001",
  status: "active"
}];

function readDemoArray(key, fallback) {
  const stored = localStorage.getItem(key);
  if (!stored) return fallback.map((item) => ({ ...item }));
  const value = JSON.parse(stored);
  if (!Array.isArray(value)) throw new Error(`Local demo data is invalid: ${key}`);
  return value;
}

function requireDemoAdministrator() {
  if (sessionStorage.getItem("loctiv-demo-session") !== "administrator") {
    throw new Error("Open the local demo admin dashboard and sign in as administrator first.");
  }
}

function getDemoExtensionAccess() {
  if (sessionStorage.getItem("loctiv-demo-session") !== "administrator") return null;
  const stored = localStorage.getItem("loctiv-demo-settings");
  if (!stored) return false;
  const settings = JSON.parse(stored);
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
    throw new Error("Local demo settings are invalid.");
  }
  return settings.extension_demo_access === true;
}

function getDemoRegistrationState(email) {
  requireDemoAdministrator();
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const employees = readDemoArray("loctiv-demo-employees", demoEmployees);
  const employee = employees.find((item) => item.email?.toLowerCase() === normalizedEmail);
  if (!employee || employee.status === "inactive" || employee.is_active === false) {
    return {
      status: "account_inactive",
      employee_name: employee?.name || "",
      employee_id: employee?.employee_number || ""
    };
  }

  const assignments = readDemoArray("loctiv-demo-device-assignments", demoAssignments);
  const assignment = assignments.find((item) =>
    item.employee_id === employee.id && item.status === "active"
  );
  if (!assignment) {
    return {
      status: "no_assignment",
      employee_name: employee.name,
      employee_id: employee.employee_number
    };
  }

  const devices = readDemoArray("loctiv-demo-devices", demoDevices);
  const device = devices.find((item) => item.id === assignment.device_id);
  if (!device) throw new Error("The assigned demo laptop could not be found.");

  const requests = readDemoArray("loctiv-demo-device-registration-requests", []);
  const request = requests
    .filter((item) => item.assignment_id === assignment.id)
    .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime())[0];
  const status = request?.status === "pending_verification"
    ? "pending_verification"
    : request?.status === "active"
      ? "active"
      : request?.status === "rejected"
        ? "rejected"
        : "unregistered";

  return {
    status,
    employee_name: employee.name,
    employee_id: employee.employee_number,
    employee_record_id: employee.id,
    assignment_id: assignment.id,
    device_record_id: device.id,
    asset_id: device.asset_id,
    brand: device.brand,
    model: device.model || device.name,
    serial_number: device.serial_number,
    device_id: status === "active" ? device.device_id || "DEMO-DEVICE-001" : null,
    registration_code: request?.registration_code || null,
    request_id: request?.id || null,
    request_platform: request?.request_platform || null,
    rejection_reason: request?.rejection_reason || null,
    registration_date: device.registration_date || (request?.status === "active" ? request.created_at : null),
    last_verified_at: device.last_verified_at || request?.verified_at || null,
    can_register: ["unregistered", "rejected"].includes(status),
    demo_mode: true
  };
}

function submitDemoRegistration(payload) {
  requireDemoAdministrator();
  const state = getDemoRegistrationState(payload.email);
  if (!state.assignment_id || state.assignment_id !== payload.assignment_id
    || !["unregistered", "rejected"].includes(state.status)) {
    throw new Error("The assigned device changed or already has a registration request. Refresh the extension and try again.");
  }
  if (!/^REG-[A-F0-9]{64}$/.test(payload.registration_code || "")) {
    throw new Error("The Registration ID is invalid.");
  }

  const requests = readDemoArray("loctiv-demo-device-registration-requests", []);
  const existing = requests.find((item) =>
    item.assignment_id === state.assignment_id
      && ["pending_verification", "active"].includes(item.status)
  );
  if (existing) {
    if (existing.registration_code === payload.registration_code) return existing;
    throw new Error("A registration request is already open for this assignment.");
  }

  const now = new Date().toISOString();
  const request = {
    id: `demo-device-registration-request-${payload.registration_code.slice(4)}`,
    registration_code: payload.registration_code,
    status: "pending_verification",
    request_platform: payload.platform_info || {},
    employee_id: state.employee_record_id,
    device_record_id: state.device_record_id,
    assignment_id: state.assignment_id,
    verified_at: null,
    created_at: now,
    submitted_at: now,
    demo_mode: true
  };
  requests.push(request);
  localStorage.setItem("loctiv-demo-device-registration-requests", JSON.stringify(requests));

  const devices = readDemoArray("loctiv-demo-devices", demoDevices);
  const device = devices.find((item) => item.id === state.device_record_id);
  if (!device) throw new Error("The assigned demo laptop could not be found.");
  device.registration_code = request.registration_code;
  device.authorization_status = "pending_verification";
  device.platform_info = request.request_platform;
  device.last_verified_at = null;
  localStorage.setItem("loctiv-demo-devices", JSON.stringify(devices));
  window.postMessage({ type: "loctiv-demo-registration-updated" }, window.location.origin);
  return request;
}

function getDemoBlockingPolicy(email) {
  requireDemoAdministrator();
  const employee = readDemoArray("loctiv-demo-employees", demoEmployees)
    .find((item) => item.email?.toLowerCase() === String(email || "").trim().toLowerCase());
  if (!employee) throw new Error("This employee is not present in the local demo directory.");

  const templates = readDemoArray("loctiv-demo-website-templates", []);
  const assignments = readDemoArray("loctiv-demo-website-assignments", []);
  const activeAssignments = assignments.filter((item) =>
    item.employee_id === employee.id && item.is_active !== false
  );
  const domains = [...new Set(activeAssignments.flatMap((assignment) => {
    const template = templates.find((item) => item.id === assignment.template_id);
    return Array.isArray(template?.domains) ? template.domains : [];
  }))];
  const settings = JSON.parse(localStorage.getItem("loctiv-demo-settings") || "{}");
  return {
    domains,
    monitoring_enabled: settings.heartbeat_settings?.monitoring_enabled !== false,
    sync_enabled: settings.heartbeat_settings?.sync_enabled !== false,
    idle_threshold_minutes: Number(settings.idle_detection_threshold?.minutes) || 5,
    browser_monitoring: settings.privacy_settings?.browser_monitoring !== false,
    incognito_policy: settings.privacy_settings?.incognito_policy || "block"
  };
}

function getDemoTicketConfiguration() {
  requireDemoAdministrator();
  const priorities = readDemoArray("loctiv-demo-ticket-priorities", [
    { id: "demo-priority-low", name: "Low", display_color: "#22C55E", display_order: 1, is_active: true },
    { id: "demo-priority-medium", name: "Medium", display_color: "#3B82F6", display_order: 2, is_active: true },
    { id: "demo-priority-high", name: "High", display_color: "#F59E0B", display_order: 3, is_active: true },
    { id: "demo-priority-urgent", name: "Urgent", display_color: "#EF4444", display_order: 4, is_active: true }
  ]).filter((priority) => priority.is_active !== false);
  const categories = readDemoArray("loctiv-demo-ticket-categories", [
    { id: "demo-category-account", name: "Account and Login", is_active: true, default_priority_id: "demo-priority-medium" },
    { id: "demo-category-extension", name: "Browser Extension Issue", is_active: true, default_priority_id: "demo-priority-medium" },
    { id: "demo-category-website", name: "Website Blocking", is_active: true, default_priority_id: "demo-priority-high" },
    { id: "demo-category-hardware", name: "Hardware", is_active: true, default_priority_id: "demo-priority-low" },
    { id: "demo-category-other", name: "Other", is_active: true, default_priority_id: "demo-priority-low" }
  ]).filter((category) => category.is_active !== false);
  const defaultMap = {
    "demo-category-account": ["demo-priority-low", "demo-priority-medium", "demo-priority-high"],
    "demo-category-extension": ["demo-priority-low", "demo-priority-medium", "demo-priority-high", "demo-priority-urgent"],
    "demo-category-website": ["demo-priority-medium", "demo-priority-high", "demo-priority-urgent"],
    "demo-category-hardware": ["demo-priority-low", "demo-priority-medium", "demo-priority-high"],
    "demo-category-other": ["demo-priority-low", "demo-priority-medium"]
  };
  const storedMap = localStorage.getItem("loctiv-demo-ticket-category-priorities");
  const priorityMap = storedMap === null ? defaultMap : JSON.parse(storedMap);
  if (!priorityMap || typeof priorityMap !== "object" || Array.isArray(priorityMap)) {
    throw new Error("Local demo ticket category priorities are invalid.");
  }
  return {
    categories: categories.map((category) => ({
      ...category,
      available_priority_ids: Array.isArray(priorityMap[category.id])
        ? priorityMap[category.id].filter((priorityId) =>
          priorities.some((priority) => priority.id === priorityId)
        )
        : []
    })),
    priorities
  };
}

function getDemoSchedule(email) {
  requireDemoAdministrator();
  const employee = readDemoArray("loctiv-demo-employees", demoEmployees)
    .find((item) => item.email?.toLowerCase() === String(email || "").trim().toLowerCase());
  if (!employee) throw new Error("This employee is not present in the local demo directory.");

  const nowParts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
  const date = `${nowParts.year}-${nowParts.month}-${nowParts.day}`;
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  const assignments = readDemoArray("loctiv-demo-schedule-assignments", []);
  const assignment = assignments.find((item) => item.employee_id === employee.id && item.schedule_date === date);
  const templateId = assignment?.template_schedule_id;
  if (!templateId) return {
    schedule_name: "No schedule assigned",
    schedule: "No schedule assigned"
  };
  const defaults = [
    { id: "demo-day-shift", name: "Day Shift", status: "active" },
    { id: "demo-night-shift", name: "Night Shift", status: "active" }
  ];
  const storedTemplates = readDemoArray("loctiv-demo-schedule-templates", []);
  const template = {
    ...defaults.find((item) => item.id === templateId),
    ...storedTemplates.find((item) => item.id === templateId)
  };
  if (!template.id) return {
    schedule_name: "No schedule assigned",
    schedule: "No schedule assigned"
  };

  const savedRules = storedTemplates.find((item) => item.id === templateId)?.rules;
  const overnight = templateId === "demo-night-shift";
  const rules = Array.isArray(savedRules) ? savedRules : Array.from({ length: 7 }, (_, index) => ({
    weekday: index,
    enabled: index >= 1 && index <= 5,
    start_time: overnight ? "22:00:00" : "08:00:00",
    end_time: overnight ? "06:00:00" : "17:00:00",
    overnight
  }));
  const enabledRules = rules.filter((item) => item.enabled);
  const rule = enabledRules.find((item) => Number(item.weekday) === weekday);
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const assignedDays = enabledRules
    .map((item) => {
      const value = Number(item.weekday);
      if (Number.isInteger(value) && value >= 0 && value <= 6) return value;
      const weekdayNames = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
      const index = weekdayNames.indexOf(String(item.weekday || "").trim().slice(0, 3).toLowerCase());
      return index < 0 ? null : index;
    })
    .filter((day) => day !== null)
    .sort((left, right) => left - right)
    .map((day) => dayNames[day]);
  if (!assignedDays.length && rule) assignedDays.push(dayNames[weekday]);
  const daysText = assignedDays.length ? ` · ${assignedDays.join(", ")}` : "";
  const schedule = rule
    ? `${rule.start_time?.slice(0, 5) || "—"}–${rule.end_time?.slice(0, 5) || "—"}${rule.overnight ? " · Overnight" : ""}${daysText}`
    : "Day Off";
  return {
    schedule_name: template.name || "Schedule",
    schedule,
    schedule_start_time: rule?.start_time || null,
    schedule_end_time: rule?.end_time || null,
    schedule_days: assignedDays.join(", ")
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!["loctiv-demo-get-registration-state", "loctiv-demo-submit-registration", "loctiv-demo-get-schedule", "loctiv-demo-get-blocking-policy", "loctiv-demo-get-ticket-configuration", "loctiv-demo-get-extension-demo-access"].includes(message?.type)) return false;
  try {
    const result = message.type === "loctiv-demo-get-registration-state"
      ? getDemoRegistrationState(message.email)
      : message.type === "loctiv-demo-submit-registration"
        ? submitDemoRegistration(message)
        : message.type === "loctiv-demo-get-blocking-policy"
          ? getDemoBlockingPolicy(message.email)
          : message.type === "loctiv-demo-get-ticket-configuration"
            ? getDemoTicketConfiguration()
          : message.type === "loctiv-demo-get-extension-demo-access"
            ? getDemoExtensionAccess()
            : getDemoSchedule(message.email);
    sendResponse({ ok: true, result });
  } catch (error) {
    sendResponse({ ok: false, error: error.message || "Unable to access the local demo admin dashboard." });
  }
  return true;
});

window.addEventListener("message", (event) => {
  if (event.source !== window
    || event.origin !== window.location.origin
    || event.data?.type !== "loctiv-demo-get-work-session"
    || typeof event.data.request_id !== "string") return;
  chrome.runtime.sendMessage({ type: "get-demo-work-session" }, (response) => {
    const runtimeError = chrome.runtime.lastError;
    window.postMessage({
      type: "loctiv-demo-work-session-response",
      request_id: event.data.request_id,
      response: runtimeError
        ? { ok: false, error: runtimeError.message }
        : { ok: true, result: response }
    }, window.location.origin);
  });
});
