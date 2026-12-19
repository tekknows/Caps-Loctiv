(async function () {
  const appScript = document.querySelector('script[src*="/assets/js/app.js"]');
  const appAssetsUrl = appScript
    ? new URL("../images/", appScript.src)
    : new URL("./admin/assets/images/", document.baseURI);
  const successAnimationUrl = new URL("sucess2.gif", appAssetsUrl).href;
  const appAlertIconUrl = new URL("delete.png", appAssetsUrl).href;
  const actionFeedbackDuration = 3200;
  const notificationNavigationStorageKey = "loctiv-notification-navigation";
  const demoReadNotificationsKey = "loctiv-demo-read-notifications";
  const notificationToastStoragePrefix = "loctiv-notification-toasts:";
  const notificationToastRestoreKey = "loctiv-notification-toast-restore";
  const generalSettingsCacheKey = "loctiv-general-settings-cache";
  let profileEmailChangeNotice = "";
  let successAnimationTimer = null;
  const roleDisplayNames = new Map([
    ["administrator", "Administrator"],
    ["it_staff", "IT Staff"],
    ["employee", "Employee"],
    ["system", "System"]
  ]);
  const defaultSystemPreferences = {
    time_zone: "Asia/Manila",
    date_format: "DD/MM/YYYY",
    time_format: "12-hour",
    language: "en"
  };
  const defaultDashboardDefaults = {
    landing_page: "dashboard",
    rows_per_page: 10,
    date_range_days: 7
  };
  let activeSystemPreferences = { ...defaultSystemPreferences };
  let activeDashboardDefaults = { ...defaultDashboardDefaults };
  const notificationTargetRoutes = {
    employees: { route: "employees", tabs: ["directory"] },
    "registration-requests": { route: "assign-device", tabs: ["registration-requests"] },
    assignments: { route: "assign-device", tabs: ["assignments"] },
    "assignment-history": { route: "assign-device", tabs: ["history"] },
    devices: { route: "devices", tabs: ["directory"] }
  };
  const dashboardNotificationRecords = new Map();
  const recordNavigationHandlers = new Map();
  let actionFeedbackTimer = null;
  let loadingDashboardNotifications = false;
  let dashboardNotificationPollingStarted = false;
  let refreshDeviceAssignmentChoices = null;
  let refreshDeviceAssignmentTables = null;

  function applyGeneralSettingsCache(systemPreferences, dashboardDefaults) {
    activeSystemPreferences = {
      ...defaultSystemPreferences,
      ...(systemPreferences && typeof systemPreferences === "object" ? systemPreferences : {})
    };
    activeDashboardDefaults = {
      ...defaultDashboardDefaults,
      ...(dashboardDefaults && typeof dashboardDefaults === "object" ? dashboardDefaults : {})
    };
    if (!["Asia/Manila", "UTC", "America/New_York", "Europe/London"].includes(activeSystemPreferences.time_zone)) {
      activeSystemPreferences.time_zone = defaultSystemPreferences.time_zone;
    }
    if (!["MM/DD/YYYY", "DD/MM/YYYY", "YYYY-MM-DD"].includes(activeSystemPreferences.date_format)) {
      activeSystemPreferences.date_format = defaultSystemPreferences.date_format;
    }
    if (!["12-hour", "24-hour"].includes(activeSystemPreferences.time_format)) {
      activeSystemPreferences.time_format = defaultSystemPreferences.time_format;
    }
    if (activeSystemPreferences.language !== "en") activeSystemPreferences.language = "en";
    if (!["dashboard", "analytics", "schedules", "blocking", "assign-device", "employees", "devices", "tickets", "audit-trail", "settings"].includes(activeDashboardDefaults.landing_page)) {
      activeDashboardDefaults.landing_page = defaultDashboardDefaults.landing_page;
    }
    if (![10, 25, 50].includes(Number(activeDashboardDefaults.rows_per_page))) {
      activeDashboardDefaults.rows_per_page = defaultDashboardDefaults.rows_per_page;
    } else {
      activeDashboardDefaults.rows_per_page = Number(activeDashboardDefaults.rows_per_page);
    }
    if (![7, 30, 90].includes(Number(activeDashboardDefaults.date_range_days))) {
      activeDashboardDefaults.date_range_days = defaultDashboardDefaults.date_range_days;
    } else {
      activeDashboardDefaults.date_range_days = Number(activeDashboardDefaults.date_range_days);
    }
    localStorage.setItem(generalSettingsCacheKey, JSON.stringify({
      system_preferences: activeSystemPreferences,
      dashboard_defaults: activeDashboardDefaults
    }));
  }

  function formatSystemDate(value, timeZone = activeSystemPreferences.time_zone) {
    const dateOnly = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = value instanceof Date ? value : new Date(dateOnly ? `${value}T00:00:00Z` : value);
    if (Number.isNaN(date.getTime())) return "—";
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: dateOnly ? "UTC" : timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(date).map(({ type, value: part }) => [type, part]));
    if (activeSystemPreferences.date_format === "MM/DD/YYYY") return `${parts.month}/${parts.day}/${parts.year}`;
    if (activeSystemPreferences.date_format === "YYYY-MM-DD") return `${parts.year}-${parts.month}-${parts.day}`;
    return `${parts.day}/${parts.month}/${parts.year}`;
  }

  function formatSystemTime(value, { seconds = false, timeZone = activeSystemPreferences.time_zone } = {}) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "2-digit",
      minute: "2-digit",
      ...(seconds ? { second: "2-digit" } : {}),
      hourCycle: activeSystemPreferences.time_format === "12-hour" ? "h12" : "h23"
    }).format(date);
  }

  function formatSystemClockValue(value) {
    const [hour, minute] = String(value).slice(0, 5).split(":").map(Number);
    if (!Number.isInteger(hour) || !Number.isInteger(minute)) return "--:--";
    return formatSystemTime(new Date(Date.UTC(2020, 0, 1, hour, minute)), { timeZone: "UTC" });
  }

  function offsetScheduleDate(dateValue, offset) {
    const date = new Date(`${dateValue}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
  }

  function resolveScheduleDayState(assignment, rule, priorRule) {
    const enabled = Boolean(rule?.enabled);
    const overnight = enabled && Boolean(rule.overnight);
    const carryEnd = !assignment && priorRule?.enabled && priorRule.overnight
      ? priorRule.end_time
      : null;
    return {
      enabled,
      overnight,
      carryEnd,
      startTime: rule?.start_time || null,
      endTime: rule?.end_time || null
    };
  }

  function notifyScheduleSynchronized(detail = {}) {
    window.dispatchEvent(new CustomEvent("loctiv-schedule-synchronized", { detail }));
  }

  function localDateTimeToUtc(dateValue, timeZone) {
    const targetTime = Date.parse(`${dateValue}T00:00:00Z`);
    let timestamp = targetTime;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
      }).formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]));
      const displayedTime = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour),
        Number(parts.minute),
        Number(parts.second)
      );
      timestamp += targetTime - displayedTime;
    }
    return new Date(timestamp);
  }

  async function loadInitialGeneralSettingsDefaults() {
    try {
      const cached = JSON.parse(localStorage.getItem(generalSettingsCacheKey) || "null");
      if (cached) applyGeneralSettingsCache(cached.system_preferences, cached.dashboard_defaults);
    } catch (error) {
      console.error("Unable to load cached General Settings.", error);
    }

    if (isLocalAdministratorDemo()) {
      const settings = readDemoSettings();
      applyGeneralSettingsCache(settings.system_preferences, settings.dashboard_defaults);
      return;
    }
    if (!window.LOCTIV_SUPABASE?.isConfigured()) return;
    const session = await window.LOCTIV_SUPABASE.getSession();
    if (!session) return;
    const settings = await window.LOCTIV_SUPABASE.query("system_settings", {
      select: "key,value",
      key: "in.(system_preferences,dashboard_defaults)",
      order: "key.asc"
    }, session);
    const settingsByKey = new Map(settings.map((row) => [row.key, row.value]));
    applyGeneralSettingsCache(settingsByKey.get("system_preferences"), settingsByKey.get("dashboard_defaults"));
  }

  function getDemoExtensionWorkSession() {
    return new Promise((resolve, reject) => {
      const requestId = `clock-in-check-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const timeout = window.setTimeout(() => {
        window.removeEventListener("message", handleResponse);
        reject(new Error("Unable to verify the local demo employee's clock-in state. Make sure the LOCTIV extension is running and try again."));
      }, 5000);
      function handleResponse(event) {
        if (event.source !== window
          || event.origin !== window.location.origin
          || event.data?.type !== "loctiv-demo-work-session-response"
          || event.data.request_id !== requestId) return;
        window.clearTimeout(timeout);
        window.removeEventListener("message", handleResponse);
        if (!event.data.response?.ok) {
          reject(new Error(event.data.response?.error || "Unable to verify the local demo employee's clock-in state."));
          return;
        }
        resolve(event.data.response.result);
      }
      window.addEventListener("message", handleResponse);
      window.postMessage({ type: "loctiv-demo-get-work-session", request_id: requestId }, window.location.origin);
    });
  }

  function paginationPageItems(pageCount, currentPage, buttonClass) {
    let pages;
    if (pageCount <= 5) {
      pages = Array.from({ length: pageCount }, (_, index) => index + 1);
    } else if (currentPage <= 3) {
      pages = [1, 2, 3, 4, "ellipsis", pageCount];
    } else if (currentPage >= pageCount - 2) {
      pages = [1, "ellipsis", pageCount - 3, pageCount - 2, pageCount - 1, pageCount];
    } else {
      pages = [1, "ellipsis", currentPage - 1, currentPage, currentPage + 1, "ellipsis", pageCount];
    }

    return pages.map((page) => page === "ellipsis"
      ? '<span class="pagination-ellipsis" aria-hidden="true">…</span>'
      : `<button class="${buttonClass}${page === currentPage ? " is-current" : ""}" type="button" data-page-number="${page}" aria-label="Page ${page}"${page === currentPage ? ' aria-current="page"' : ""}>${page}</button>`
    ).join("");
  }

  function createTablePagination(tableBody, recordLabel, columnCount) {
    const pageSizes = [10, 25, 50];
    let rows = [];
    let emptyRow = `<tr><td class="blocked-template-empty" colspan="${columnCount}">No ${recordLabel} to display.</td></tr>`;
    let pageSize = activeDashboardDefaults.rows_per_page;
    let currentPage = 1;
    const pageSizeToolbar = document.createElement("div");
    pageSizeToolbar.className = "table-page-size-toolbar";
    pageSizeToolbar.innerHTML = `
      <div class="audit-page-size">
        <button class="button secondary-button audit-page-size-trigger" type="button" aria-label="Rows per page: ${pageSize}" aria-haspopup="menu" aria-expanded="false">
          <span>${pageSize}</span>
          <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m2 3 4 4 4-4"></path></svg>
        </button>
        <div class="audit-page-size-menu" role="menu" aria-label="Rows per page" hidden>
          ${pageSizes.map((size) => `<button type="button" role="menuitemradio" data-page-size="${size}" aria-checked="${size === pageSize}">${size}</button>`).join("")}
        </div>
      </div>
    `;
    const pagination = document.createElement("footer");
    pagination.className = `audit-pagination table-pagination${recordLabel === "employee" ? " employee-pagination" : ""}${recordLabel === "category" ? " category-pagination" : ""}`;
    pagination.setAttribute("aria-label", `${recordLabel} pagination`);
    pagination.innerHTML = `
      <div class="table-pagination-leading"></div>
      <nav class="audit-page-navigation" aria-label="${recordLabel} pages">
        <button class="button secondary-button pagination-arrow" type="button" data-page-direction="previous" aria-label="Previous page">‹</button>
        <div class="audit-page-buttons"></div>
        <button class="button secondary-button pagination-arrow" type="button" data-page-direction="next" aria-label="Next page">›</button>
      </nav>
    `;
    const tableWrap = tableBody.closest(".schedule-template-table-wrap, .blocked-template-table-wrap, .audit-table-wrap, .employee-directory-table-wrap, .device-registration-table-wrap, .ticket-operations-table-wrap, .ticket-config-category-table-wrap, .role-assignment-table-wrap");
    const paginationLeading = pagination.querySelector(".table-pagination-leading");
    paginationLeading.append(pageSizeToolbar);
    paginationLeading.insertAdjacentHTML("beforeend", '<span class="audit-pagination-summary" aria-live="polite"></span>');
    tableWrap.insertAdjacentElement("afterend", pagination);

    const summary = paginationLeading.querySelector(".audit-pagination-summary");
    const pageSizeTrigger = pageSizeToolbar.querySelector(".audit-page-size-trigger");
    const pageSizeMenu = pageSizeToolbar.querySelector(".audit-page-size-menu");
    const pageSizeOptions = [...pageSizeMenu.querySelectorAll("[data-page-size]")];
    const pageButtons = pagination.querySelector(".audit-page-buttons");
    const previousButton = pagination.querySelector('[data-page-direction="previous"]');
    const nextButton = pagination.querySelector('[data-page-direction="next"]');

    const render = () => {
      const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
      currentPage = Math.min(currentPage, pageCount);
      const firstIndex = (currentPage - 1) * pageSize;
      const visibleRows = rows.slice(firstIndex, firstIndex + pageSize);
      tableBody.innerHTML = visibleRows.length ? visibleRows.join("") : emptyRow;
      const first = rows.length ? firstIndex + 1 : 0;
      const last = Math.min(firstIndex + visibleRows.length, rows.length);
      const pluralRecordLabel = recordLabel === "category" ? "categories" : `${recordLabel}s`;
      summary.textContent = `Showing ${first}–${last} of ${rows.length} ${rows.length === 1 ? recordLabel : pluralRecordLabel}`;
      pageButtons.innerHTML = paginationPageItems(pageCount, currentPage, "audit-page-number");
      previousButton.disabled = currentPage <= 1;
      nextButton.disabled = currentPage >= pageCount;
    };

    const setRows = (nextRows, nextEmptyRow) => {
      rows = nextRows;
      if (nextEmptyRow) emptyRow = nextEmptyRow;
      currentPage = 1;
      render();
    };

    pageSizeToolbar.addEventListener("click", (event) => {
      const pageOption = event.target.closest("[data-page-size]");
      if (pageOption) {
        const selectedPageSize = Number(pageOption.dataset.pageSize);
        if (!pageSizes.includes(selectedPageSize)) return;
        pageSize = selectedPageSize;
        pageSizeTrigger.querySelector("span").textContent = String(pageSize);
        pageSizeTrigger.setAttribute("aria-label", `Rows per page: ${pageSize}`);
        pageSizeOptions.forEach((option) => {
          option.setAttribute("aria-checked", String(option === pageOption));
        });
        pageSizeMenu.hidden = true;
        pageSizeTrigger.setAttribute("aria-expanded", "false");
        pageSizeTrigger.focus();
        currentPage = 1;
        render();
        return;
      }
      if (event.target.closest(".audit-page-size-trigger")) {
        const isExpanded = pageSizeTrigger.getAttribute("aria-expanded") === "true";
        pageSizeMenu.hidden = isExpanded;
        pageSizeTrigger.setAttribute("aria-expanded", String(!isExpanded));
      }
    });

    pagination.addEventListener("click", (event) => {
      if (event.target.closest('[data-page-direction="previous"]')) {
        currentPage = Math.max(1, currentPage - 1);
        render();
        return;
      }
      if (event.target.closest('[data-page-direction="next"]')) {
        currentPage = Math.min(Math.ceil(rows.length / pageSize), currentPage + 1);
        render();
        return;
      }
      const pageButton = event.target.closest("[data-page-number]");
      if (pageButton) {
        const selectedPage = Number(pageButton.dataset.pageNumber);
        if (Number.isInteger(selectedPage)) {
          currentPage = selectedPage;
          render();
        }
      }
    });

    document.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest(".table-page-size-toolbar .audit-page-size")) return;
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
    });
    pageSizeTrigger.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
    });

    const revealRecord = (recordId) => {
      const rowIndex = rows.findIndex((html) => {
        const template = document.createElement("template");
        template.innerHTML = html;
        const row = template.content.querySelector("tr");
        return row?.dataset.recordId === String(recordId) || row?.dataset.recordAlias === String(recordId);
      });
      if (rowIndex < 0) return false;
      currentPage = Math.floor(rowIndex / pageSize) + 1;
      render();
      const row = [...tableBody.querySelectorAll("tr[data-record-id]")]
        .find((item) => item.dataset.recordId === String(recordId) || item.dataset.recordAlias === String(recordId));
      if (!row) return false;
      highlightNotificationRecord(row);
      return true;
    };

    return { setRows, revealRecord };
  }

  function showNotificationNavigationMessage(message) {
    const status = document.querySelector("#smart-notification-status");
    if (!status) return;
    status.textContent = message;
    status.hidden = false;
    window.clearTimeout(status.hideTimer);
    status.hideTimer = window.setTimeout(() => {
      status.hidden = true;
      status.textContent = "";
    }, 8000);
  }

  function highlightNotificationRecord(row) {
    row.classList.remove("notification-record-highlight");
    void row.offsetWidth;
    row.classList.add("notification-record-highlight");
    row.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => row.classList.remove("notification-record-highlight"), 4600);
  }

  function readPendingNotificationNavigation() {
    try {
      const target = JSON.parse(sessionStorage.getItem(notificationNavigationStorageKey) || "null");
      if (target === null) return null;
      const routeDefinition = target && notificationTargetRoutes[target.module];
      const validRecordId = typeof target.recordId === "string" || typeof target.recordId === "number";
      if (
        !routeDefinition
        || target.route !== routeDefinition.route
        || !routeDefinition.tabs.includes(target.tab)
        || !validRecordId
        || String(target.recordId).trim() === ""
      ) {
        sessionStorage.removeItem(notificationNavigationStorageKey);
        throw new Error("The notification navigation request is invalid.");
      }
      return { ...target, recordId: String(target.recordId) };
    } catch (error) {
      if (sessionStorage.getItem(notificationNavigationStorageKey)) {
        sessionStorage.removeItem(notificationNavigationStorageKey);
      }
      throw new Error("The notification navigation request could not be read.", { cause: error });
    }
  }

  function completeNotificationNavigation(moduleKey, revealRecord) {
    let target;
    try {
      target = readPendingNotificationNavigation();
    } catch (error) {
      showNotificationNavigationMessage(error.message);
      return;
    }
    if (!target || target.module !== moduleKey) return;
    sessionStorage.removeItem(notificationNavigationStorageKey);
    if (revealRecord(target.recordId)) return;
    showNotificationNavigationMessage("We couldn’t find that record. It may have been removed or you may not have access to it.");
  }

  function registerRecordNavigationHandler(moduleKey, handler) {
    recordNavigationHandlers.set(moduleKey, handler);
    completeNotificationNavigation(moduleKey, handler);
  }

  function showActionFeedback(message, result) {
    const messageText = String(message);
    const feedbackResults = {
      success: {
        title: "Success!",
        icon: '<path d="m5 12 4.5 4.5L19 7"/>'
      },
      warning: {
        title: "Warning",
        icon: '<path d="M12 8v5m0 3h.01"/><path d="M10.3 3.9 2.8 17a2 2 0 0 0 1.7 3h15a2 2 0 0 0 1.7-3l-7.5-13.1a2 2 0 0 0-3.4 0Z"/>'
      },
      error: {
        title: "Error",
        icon: '<path d="m7 7 10 10M17 7 7 17"/><circle cx="12" cy="12" r="9"/>'
      },
      info: {
        title: "Info",
        icon: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>'
      }
    };
    const inferredResult = /\bwarning\b|\bpartial(?:ly)?\b|\battention\b/i.test(messageText)
      ? "warning"
      : /\berror\b|\bfailed\b|\bfailure\b|\bunable to\b|\binvalid\b/i.test(messageText)
        ? "error"
        : /\binfo(?:rmation)?\b|\bno matching\b|\bno .+ available\b/i.test(messageText)
          ? "info"
          : "success";
    const resultType = Object.prototype.hasOwnProperty.call(feedbackResults, result)
      ? result
      : inferredResult;
    if (resultType === "success") {
      showEmployeeCreationSuccess();
    }
    const feedbackResult = feedbackResults[resultType];
    let feedback = document.querySelector("#app-action-feedback");
    if (!feedback) {
      feedback = document.createElement("div");
      feedback.id = "app-action-feedback";
      feedback.className = "app-action-feedback";
      feedback.setAttribute("role", "status");
      feedback.setAttribute("aria-live", "polite");
      feedback.addEventListener("click", (event) => {
        if (!(event.target instanceof Element) || !event.target.closest(".app-action-feedback-close")) return;
        window.clearTimeout(actionFeedbackTimer);
        feedback.classList.remove("is-visible");
      });
      document.body.appendChild(feedback);
    }
    feedback.classList.remove("is-visible");
    feedback.dataset.result = resultType;
    feedback.setAttribute("role", resultType === "error" ? "alert" : "status");
    feedback.innerHTML = `
      <span class="app-action-feedback-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">${feedbackResult.icon}</svg>
      </span>
      <span class="app-action-feedback-copy">
        <strong class="app-action-feedback-title">${feedbackResult.title}</strong>
        <span class="app-action-feedback-message"></span>
      </span>
      <button class="app-action-feedback-close" type="button" aria-label="Dismiss notification">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
      <span class="app-action-feedback-duration" aria-hidden="true"></span>
    `;
    feedback.querySelector(".app-action-feedback-message").textContent = messageText;
    feedback.style.setProperty("--app-action-feedback-duration", `${actionFeedbackDuration}ms`);
    void feedback.offsetWidth;
    feedback.classList.add("is-visible");
    window.clearTimeout(actionFeedbackTimer);
    actionFeedbackTimer = window.setTimeout(() => feedback.classList.remove("is-visible"), actionFeedbackDuration);
  }

  function showEmployeeCreationSuccess() {
    let successDialog = document.querySelector("#app-success-dialog");
    if (!successDialog) {
      successDialog = document.createElement("dialog");
      successDialog.id = "app-success-dialog";
      successDialog.className = "app-success-dialog";
      successDialog.setAttribute("role", "status");
      successDialog.setAttribute("aria-label", "Success");
      successDialog.innerHTML = `<img src="${escapeHtml(successAnimationUrl)}" alt="" aria-hidden="true">`;
      document.body.appendChild(successDialog);
    }
    if (!successDialog.open) successDialog.showModal();
    window.clearTimeout(successAnimationTimer);
    successAnimationTimer = window.setTimeout(() => {
      if (successDialog.open) successDialog.close();
    }, 2000);
  }

  function showAppAlert(message) {
    let dialog = document.querySelector("#app-alert-dialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "app-alert-dialog";
      dialog.className = "app-alert-dialog";
      dialog.setAttribute("aria-labelledby", "app-alert-title");
      dialog.innerHTML = `
        <img class="app-alert-icon" src="${escapeHtml(appAlertIconUrl)}" alt="" aria-hidden="true">
        <h2 id="app-alert-title">Alert</h2>
        <p id="app-alert-message"></p>
        <form method="dialog">
          <button class="button primary-button" type="submit">OK</button>
        </form>
      `;
      document.body.appendChild(dialog);
    }
    dialog.querySelector("#app-alert-message").textContent = String(message || "Something went wrong.");
    if (!dialog.open) dialog.showModal();
  }

  function profileUpdateErrorMessage(error) {
    const message = String(error?.message || "");
    const cooldown = message.match(/only request this after\s+(\d+)\s+seconds?/i);
    if (cooldown) {
      return `For your account security, please wait ${cooldown[1]} seconds before trying again.`;
    }
    return message || "Unable to update your profile.";
  }

  function showAdministratorPromotionModal(profile) {
    let dialog = document.querySelector("#administrator-promotion-dialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "administrator-promotion-dialog";
      dialog.className = "app-alert-dialog administrator-promotion-dialog";
      dialog.setAttribute("aria-labelledby", "administrator-promotion-title");
      dialog.innerHTML = `
        <button class="administrator-promotion-close" type="button" aria-label="Close">×</button>
        <h2 id="administrator-promotion-title">Confirm Administrator Promotion</h2>
        <dl class="administrator-promotion-details">
          <div><dt>Employee Name</dt><dd data-promotion-name></dd></div>
          <div><dt>Employee Email</dt><dd data-promotion-email></dd></div>
          <div><dt>Current Role</dt><dd data-promotion-current></dd></div>
          <div><dt>New Role</dt><dd>Administrator</dd></div>
        </dl>
        <p class="administrator-promotion-helper">To authorize this promotion, enter your current Administrator account password.</p>
        <p class="administrator-promotion-warning">This action grants full administrative privileges to the selected employee.</p>
        <label class="administrator-promotion-password">
          <span>Password</span>
          <span class="administrator-promotion-password-field">
            <input id="administrator-promotion-password" type="password" autocomplete="current-password">
            <button type="button" data-promotion-password-toggle aria-label="Show password">Show</button>
          </span>
        </label>
        <p id="administrator-promotion-error" class="administrator-promotion-error" role="alert" aria-live="polite"></p>
        <form method="dialog" class="administrator-promotion-actions">
          <button class="button secondary-button" type="submit" value="cancel">Cancel</button>
          <button id="administrator-promotion-confirm" class="button module-primary" type="submit" value="confirm">Confirm Promotion</button>
        </form>
      `;
      document.body.appendChild(dialog);
      dialog.querySelector(".administrator-promotion-close").addEventListener("click", () => dialog.close("cancel"));
      const passwordInput = dialog.querySelector("#administrator-promotion-password");
      const toggle = dialog.querySelector("[data-promotion-password-toggle]");
      toggle.addEventListener("click", () => {
        const reveal = passwordInput.type === "password";
        passwordInput.type = reveal ? "text" : "password";
        toggle.textContent = reveal ? "Hide" : "Show";
        toggle.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
      });
      dialog.querySelector("#administrator-promotion-confirm").addEventListener("click", (event) => {
        if (!passwordInput.value) {
          event.preventDefault();
          dialog.querySelector("#administrator-promotion-error").textContent = "Invalid password. Please try again.";
        }
      });
    }

    dialog.querySelector("[data-promotion-name]").textContent = profile.name || "Unnamed employee";
    dialog.querySelector("[data-promotion-email]").textContent = profile.email || "";
    dialog.querySelector("[data-promotion-current]").textContent =
      profile.role === "it_staff" ? "IT Staff" : profile.role === "administrator" ? "Administrator" : "Employee";
    const passwordInput = dialog.querySelector("#administrator-promotion-password");
    const error = dialog.querySelector("#administrator-promotion-error");
    passwordInput.value = "";
    passwordInput.type = "password";
    dialog.querySelector("[data-promotion-password-toggle]").textContent = "Show";
    error.textContent = "";
    dialog.returnValue = "";

    return new Promise((resolve) => {
      const finish = () => {
        dialog.removeEventListener("close", finish);
        resolve({
          confirmed: dialog.returnValue === "confirm",
          password: dialog.returnValue === "confirm" ? passwordInput.value : ""
        });
      };
      dialog.addEventListener("close", finish);
      if (!dialog.open) dialog.showModal();
      passwordInput.focus();
    });
  }

  function showAppConfirm(message, confirmLabel = "Confirm") {
    let dialog = document.querySelector("#app-confirm-dialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "app-confirm-dialog";
      dialog.className = "app-alert-dialog app-confirm-dialog";
      dialog.setAttribute("aria-labelledby", "app-confirm-title");
      dialog.innerHTML = `
        <button class="app-confirm-close" type="button" aria-label="Close">×</button>
        <div class="app-confirm-icon" aria-hidden="true">
          <img class="app-confirm-trash" src="./assets/images/delete.png" alt="">
          <span>!</span>
        </div>
        <h2 id="app-confirm-title">Confirm Deletion</h2>
        <p id="app-confirm-message"></p>
        <form method="dialog">
          <button class="button secondary-button" type="submit" value="cancel">Cancel</button>
          <button id="app-confirm-action" class="button danger-button" type="submit" value="confirm">
            <img src="./assets/images/delete.png" alt="">
            <span>Confirm</span>
          </button>
        </form>
      `;
      document.body.appendChild(dialog);
      dialog.querySelector(".app-confirm-close").addEventListener("click", () => {
        dialog.close("cancel");
      });
    }

    const icon = dialog.querySelector(".app-confirm-icon");
    if (icon) {
      icon.innerHTML = `
        <img class="app-confirm-trash" src="./assets/images/delete.png" alt="">
        <span aria-hidden="true">!</span>
      `;
    }

    const action = dialog.querySelector("#app-confirm-action");
    if (action) {
      action.innerHTML = `
        <img src="./assets/images/delete.png" alt="">
        <span>${confirmLabel}</span>
      `;
    }

    dialog.querySelector("#app-confirm-message").textContent = String(message);
    dialog.querySelector("#app-confirm-action span").textContent = confirmLabel;
    dialog.querySelector("#app-confirm-title").textContent =
      confirmLabel.toLowerCase() === "delete" ? "Confirm Deletion" : "Confirm action";
    dialog.returnValue = "";

    return new Promise((resolve) => {
      const finish = () => {
        dialog.removeEventListener("close", finish);
        resolve(dialog.returnValue === "confirm");
      };
      dialog.addEventListener("close", finish);
      dialog.showModal();
    });
  }

  function confirmDelete(message) {
    return showAppConfirm(message, "Delete");
  }

  const demoEmployeeAccount = {
    id: "demo-employee-001",
    name: "Alex Morgan",
    email: "employee@loctiv.demo",
    employee_number: "DEMO-001",
    department: "Operations",
    position: "Operations Coordinator"
  };
  const demoDevice = {
    id: "demo-device-inventory-001",
    name: "Lenovo ThinkPad T14",
    brand: "Lenovo",
    model: "ThinkPad T14",
    device_type: "laptop",
    asset_id: "DEMO-LAP-001",
    serial_number: "DEMO-SERIAL-001",
    specifications: "Intel Core i5 · 16 GB RAM · 512 GB SSD",
    device_id: "DEMO-DEVICE-001",
    availability: "assigned"
  };
  const demoDeviceAssignment = {
    id: "demo-device-assignment-001",
    employee_id: demoEmployeeAccount.id,
    device_id: demoDevice.id,
    status: "active",
    assigned_at: "2026-12-01T09:00:00.000Z"
  };
  let demoScheduleEmployees = [
    demoEmployeeAccount,
    {
      id: "demo-employee-002",
      name: "Jamie Lee",
      employee_number: "DEMO-002",
      department: "Operations"
    },
    {
      id: "demo-employee-003",
      name: "Taylor Kim",
      employee_number: "DEMO-003",
      department: "Support"
    },
    {
      id: "demo-employee-004",
      name: "Jordan Reyes",
      employee_number: "DEMO-004",
      department: "IT"
    },
    { id: "demo-employee-005", name: "Morgan Chen", employee_number: "DEMO-005", department: "Operations" },
    { id: "demo-employee-006", name: "Casey Santos", employee_number: "DEMO-006", department: "Support" },
    { id: "demo-employee-007", name: "Riley Patel", employee_number: "DEMO-007", department: "IT" },
    { id: "demo-employee-008", name: "Avery Garcia", employee_number: "DEMO-008", department: "Operations" },
    { id: "demo-employee-009", name: "Quinn Rivera", employee_number: "DEMO-009", department: "Support" },
    { id: "demo-employee-010", name: "Drew Wilson", employee_number: "DEMO-010", department: "IT" },
    { id: "demo-employee-011", name: "Skyler Cruz", employee_number: "DEMO-011", department: "Operations" },
    { id: "demo-employee-012", name: "Reese Tan", employee_number: "DEMO-012", department: "Support" },
    { id: "demo-employee-013", name: "Emerson Flores", employee_number: "DEMO-013", department: "IT" },
    { id: "demo-employee-014", name: "Parker Lim", employee_number: "DEMO-014", department: "Operations" },
    { id: "demo-employee-015", name: "Finley Ramos", employee_number: "DEMO-015", department: "Support" },
    { id: "demo-employee-016", name: "Rowan Castillo", employee_number: "DEMO-016", department: "IT" },
    { id: "demo-employee-017", name: "Sage Mendoza", employee_number: "DEMO-017", department: "Operations" },
    { id: "demo-employee-018", name: "Dakota Flores", employee_number: "DEMO-018", department: "Support" },
    { id: "demo-employee-019", name: "Cameron Bautista", employee_number: "DEMO-019", department: "IT" },
    { id: "demo-employee-020", name: "Harper Dela Cruz", employee_number: "DEMO-020", department: "Operations" }
  ];
  const demoScheduleTemplates = [
    { id: "demo-day-shift", name: "Day Shift", status: "active" },
    { id: "demo-night-shift", name: "Night Shift", status: "active" }
  ];
  const demoScheduleTemplatesKey = "loctiv-demo-schedule-templates";
  const demoScheduleAssignmentsKey = "loctiv-demo-schedule-assignments";
  const demoWebsiteTemplatesKey = "loctiv-demo-website-templates";
  const demoWebsiteAssignmentsKey = "loctiv-demo-website-assignments";
  const demoEmployeesKey = "loctiv-demo-employees";
  const demoDevicesKey = "loctiv-demo-devices";
  const demoDeviceAssignmentsKey = "loctiv-demo-device-assignments";
  const demoDeviceRegistrationRequestsKey = "loctiv-demo-device-registration-requests";
  const demoSettingsKey = "loctiv-demo-settings";
  const demoEmployeePermissionOverridesKey = "loctiv-demo-employee-permission-overrides";

  function isLocalAdministratorDemo() {
    return ["administrator", "it_staff"].includes(sessionStorage.getItem("loctiv-demo-session"));
  }

  function initializeDemoWebsiteData() {
    if (!isLocalAdministratorDemo()) return;

    if (!localStorage.getItem(demoWebsiteTemplatesKey)) {
      localStorage.setItem(demoWebsiteTemplatesKey, JSON.stringify([
        {
          id: "demo-template-social",
          name: "Social Media",
          description: "Block social media websites during scheduled shifts.",
          is_active: true,
          domains: ["facebook.com", "instagram.com", "tiktok.com", "x.com"]
        },
        {
          id: "demo-template-entertainment",
          name: "Entertainment",
          description: "Block entertainment websites during scheduled shifts.",
          is_active: true,
          domains: ["youtube.com", "twitch.tv", "netflix.com"]
        }
      ]));
    }

    if (!localStorage.getItem(demoWebsiteAssignmentsKey)) {
      const now = new Date().toISOString();
      localStorage.setItem(demoWebsiteAssignmentsKey, JSON.stringify([
        {
          id: "demo-website-assignment-001",
          employee_id: demoEmployeeAccount.id,
          template_id: "demo-template-social",
          schedule_id: "demo-day-shift",
          is_active: true,
          starts_at: now,
          created_at: now,
          updated_at: now
        }
      ]));
    }
  }

  function initializeAllDemoData() {
    if (!isLocalAdministratorDemo()) return;

    if (!localStorage.getItem(demoEmployeesKey)) {
      writeDemoEmployees(readDemoEmployees());
    }
    if (!localStorage.getItem(demoDevicesKey)) {
      writeDemoDevices([
        { ...demoDevice },
        { id: "demo-device-inventory-002", name: "Dell Latitude 7450", brand: "Dell", model: "Latitude 7450", device_type: "laptop", asset_id: "DEMO-LAP-002", serial_number: "DEMO-SERIAL-002", specifications: "Intel Core i7 · 32 GB RAM · 1 TB SSD", device_id: "DEMO-DEVICE-002", availability: "assigned" },
        { id: "demo-device-inventory-003", name: "HP EliteBook 840", brand: "HP", model: "EliteBook 840", device_type: "laptop", asset_id: "DEMO-LAP-003", serial_number: "DEMO-SERIAL-003", specifications: "Intel Core i5 · 16 GB RAM · 512 GB SSD", device_id: "DEMO-DEVICE-003", availability: "assigned" },
        { id: "demo-device-inventory-004", name: "Lenovo ThinkPad X1", brand: "Lenovo", model: "ThinkPad X1 Carbon", device_type: "laptop", asset_id: "DEMO-LAP-004", serial_number: "DEMO-SERIAL-004", specifications: "Intel Core i7 · 32 GB RAM · 1 TB SSD", device_id: "DEMO-DEVICE-004", availability: "available" },
        { id: "demo-device-inventory-005", name: "Apple MacBook Pro", brand: "Apple", model: "MacBook Pro 14", device_type: "laptop", asset_id: "DEMO-LAP-005", serial_number: "DEMO-SERIAL-005", specifications: "Apple M3 · 18 GB RAM · 512 GB SSD", device_id: "DEMO-DEVICE-005", availability: "available" }
      ]);
    }
    if (!localStorage.getItem(demoDeviceAssignmentsKey)) {
      const devices = readDemoDevices();
      const employees = readDemoEmployees();
      writeDemoDeviceAssignments([0, 1, 2].map((index) => ({
        id: `demo-device-assignment-${index + 1}`,
        employee_id: employees[index]?.id || demoEmployeeAccount.id,
        device_id: devices[index]?.id || demoDevice.id,
        status: "active",
        assigned_at: `2026-12-${String(index + 1).padStart(2, "0")}T09:00:00.000Z`
      })));
    }

    if (!localStorage.getItem(demoScheduleAssignmentsKey)) {
      const employees = readDemoEmployees();
      const today = new Date();
      const assignments = [];
      for (let offset = -30; offset <= 30; offset += 1) {
        const date = new Date(today);
        date.setUTCDate(date.getUTCDate() + offset);
        const dateValue = date.toISOString().slice(0, 10);
        employees.slice(0, 12).forEach((employee, index) => {
          assignments.push({
            employee_id: employee.id,
            schedule_date: dateValue,
            template_schedule_id: (index + offset) % 7 === 6 ? null : ((index + offset) % 5 === 0 ? "demo-night-shift" : "demo-day-shift")
          });
        });
      }
      localStorage.setItem(demoScheduleAssignmentsKey, JSON.stringify(assignments));
    }

    if (!localStorage.getItem(demoSettingsKey)) {
      writeDemoSettings({
        idle_detection_threshold: { minutes: 5 },
        schedule_night_policy: { window_start: "22:00", window_end: "06:00", auto_detect_overnight: true },
        overtime_settings: { maximum_hours: 2, auto_detect: true },
        heartbeat_settings: { timeout_minutes: 2, monitoring_enabled: true, sync_enabled: true },
        privacy_settings: { incognito_policy: "block", browser_monitoring: true },
        notification_settings: { tickets: true, device_verification: true, employee_status: true, overtime: true, system_alerts: true },
        ticket_retention: { days: 0 },
        assignment_history_retention: { days: 0 },
        device_registration_request_retention: { days: 0 },
        device_assignment_retention: { days: 0 },
        audit_trail_retention: { days: 0 },
        extension_demo_access: false
      });
    }

    if (!sessionStorage.getItem("loctiv-demo-admin-tickets")) {
      sessionStorage.setItem("loctiv-demo-admin-tickets", JSON.stringify(demoAdminTicketSeed()));
    }

    if (!localStorage.getItem("loctiv-demo-ticket-categories")) {
      localStorage.setItem("loctiv-demo-ticket-categories", JSON.stringify([
        { id: "demo-category-account", name: "Account and Login", description: "Sign-in, password, and employee account access.", is_active: true, default_priority_id: "demo-priority-medium" },
        { id: "demo-category-extension", name: "Browser Extension Issue", description: "Extension installation, syncing, or functionality.", is_active: true, default_priority_id: "demo-priority-medium" },
        { id: "demo-category-website", name: "Website Blocking", description: "Website access and blocking policy issues.", is_active: true, default_priority_id: "demo-priority-high" },
        { id: "demo-category-hardware", name: "Hardware", description: "Assigned laptop and peripheral issues.", is_active: true, default_priority_id: "demo-priority-low" },
        { id: "demo-category-other", name: "Other", description: "Other employee support requests.", is_active: true, default_priority_id: "demo-priority-low" }
      ]));
    }
    if (!localStorage.getItem("loctiv-demo-ticket-priorities")) {
      localStorage.setItem("loctiv-demo-ticket-priorities", JSON.stringify([
        { id: "demo-priority-low", name: "Low", color: "#22C55E", is_active: true },
        { id: "demo-priority-medium", name: "Medium", color: "#3B82F6", is_active: true },
        { id: "demo-priority-high", name: "High", color: "#F59E0B", is_active: true }
      ]));
    }

    if (!localStorage.getItem("loctiv-demo-audit-records")) {
      localStorage.setItem("loctiv-demo-audit-records", JSON.stringify([
        { id: "DEMO-AUDIT-0001", actor_profile_id: "demo-admin-001", actor_name: "System Administrator", actor_role: "administrator", action: "LOGIN", module: "Authentication", description: "Signed in to the local demo", status: "success", created_at: new Date().toISOString() },
        { id: "DEMO-AUDIT-0002", actor_profile_id: "demo-admin-001", actor_name: "System Administrator", actor_role: "administrator", action: "ASSIGN", module: "Website Blocking", description: "Assigned website blocking to Alex Morgan", status: "success", created_at: new Date(Date.now() - 30 * 60 * 1000).toISOString() },
        { id: "DEMO-AUDIT-0003", actor_profile_id: "demo-admin-001", actor_name: "System Administrator", actor_role: "administrator", action: "UPDATE", module: "Shift Schedule", description: "Updated the Day Shift schedule", status: "success", created_at: new Date(Date.now() - 90 * 60 * 1000).toISOString() },
        { id: "DEMO-AUDIT-0004", actor_profile_id: "demo-admin-001", actor_name: "System Administrator", actor_role: "administrator", action: "APPROVE", module: "Device Registration", description: "Approved Alex Morgan laptop registration", status: "success", created_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString() }
      ]));
    }

    if (!localStorage.getItem(demoEmployeePermissionOverridesKey)) {
      localStorage.setItem(demoEmployeePermissionOverridesKey, JSON.stringify({}));
    }
    if (!localStorage.getItem("loctiv-demo-role-assignments")) {
      localStorage.setItem("loctiv-demo-role-assignments", JSON.stringify({
        "demo-employee-001": ["employee"]
      }));
    }

    initializeDemoWebsiteData();
  }

  function readDemoSettings() {
    const stored = localStorage.getItem(demoSettingsKey);
    if (!stored) {
      return {
        idle_detection_threshold: { minutes: 5 },
        schedule_night_policy: { ...defaultScheduleNightPolicy },
        overtime_settings: { maximum_hours: 2, auto_detect: true },
        heartbeat_settings: { timeout_minutes: 2, monitoring_enabled: true, sync_enabled: true },
        privacy_settings: { incognito_policy: "block", browser_monitoring: true },
        own_profile_edit_access: true,
        notification_settings: {
          tickets: true,
          device_verification: true,
          employee_status: true,
          overtime: true,
          system_alerts: true
        },
        ticket_retention: { days: 0 },
        assignment_history_retention: { days: 0 },
        device_registration_request_retention: { days: 0 },
        device_assignment_retention: { days: 0 },
        audit_trail_retention: { days: 0 }
      };
    }
    try {
      const settings = JSON.parse(stored);
      if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
        throw new Error("invalid demo settings");
      }
      return settings;
    } catch (error) {
      throw new Error("Local demo settings are invalid. Clear this browser's demo settings data and try again.");
    }
  }

  function writeDemoSettings(settings) {
    localStorage.setItem(demoSettingsKey, JSON.stringify(settings));
  }

  function readDemoDevices() {
    const stored = localStorage.getItem(demoDevicesKey);
    if (!stored) return [{ ...demoDevice }];
    const devices = JSON.parse(stored);
    if (!Array.isArray(devices)) throw new Error("Local demo device inventory is invalid.");
    return devices;
  }

  function writeDemoDevices(devices) {
    localStorage.setItem(demoDevicesKey, JSON.stringify(devices));
  }

  function readDemoDeviceAssignments() {
    const stored = localStorage.getItem(demoDeviceAssignmentsKey);
    if (!stored) return [{ ...demoDeviceAssignment }];
    const assignments = JSON.parse(stored);
    if (!Array.isArray(assignments)) throw new Error("Local demo device assignments are invalid.");
    return assignments;
  }

  function writeDemoDeviceAssignments(assignments) {
    localStorage.setItem(demoDeviceAssignmentsKey, JSON.stringify(assignments));
  }

  function writeDemoDeviceRegistrationRequests(requests) {
    localStorage.setItem(demoDeviceRegistrationRequestsKey, JSON.stringify(requests));
  }

  function readDemoDeviceRegistrationRequests() {
    const stored = localStorage.getItem(demoDeviceRegistrationRequestsKey);
    if (stored) {
      const requests = JSON.parse(stored);
      if (!Array.isArray(requests)) throw new Error("Local demo registration requests are invalid.");
      return requests;
    }
    writeDemoDeviceRegistrationRequests([]);
    return [];
  }

  function endDemoDeviceRegistration(requests, device, employeeId, status = "terminated", reason = null, assignmentId = null) {
    const now = new Date().toISOString();
    requests.forEach((request) => {
      if (request.device_record_id === device.id
        && request.employee_id === employeeId
        && (!assignmentId || !request.assignment_id || request.assignment_id === assignmentId)
        && ["active", "generated", "pending_verification"].includes(request.status)) {
        request.status = status;
        request.resolved_at = now;
        if (reason) request.rejection_reason = reason;
      }
    });
    device.authorization_status = status === "rejected" ? "rejected" : "revoked";
    device.device_credential_hash = null;
    device.installation_id = null;
    device.public_key = null;
    device.platform_info = null;
    device.registration_date = null;
    device.last_verified_at = null;
  }

  function getDemoEmployeeRegistration(employee) {
    const assignment = readDemoDeviceAssignments().find((item) =>
      item.employee_id === employee.id && item.status === "active"
    );
    if (!assignment) return { status: "no_assignment" };
    const devices = readDemoDevices();
    const device = devices.find((item) => item.id === assignment.device_id);
    if (!device) throw new Error("The assigned demo laptop could not be found.");

    const requests = readDemoDeviceRegistrationRequests();
    const latestRequest = requests
      .filter((request) => request.employee_id === employee.id
        && request.device_record_id === device.id
        && request.assignment_id === assignment.id)
      .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime())[0];
    if (latestRequest && ["pending_verification", "active", "rejected"].includes(latestRequest.status)) {
      return latestRequest;
    }
    return {
      status: "unregistered",
      employee_id: employee.id,
      device_record_id: device.id,
      assignment_id: assignment.id
    };
  }

  function readDemoEmployees() {
    const stored = localStorage.getItem(demoEmployeesKey);
    if (!stored) {
      return demoScheduleEmployees.map((employee, index) => ({
        ...employee,
        email: employee.email || `employee${index + 1}@loctiv.demo`,
        position: employee.position || ({
          Operations: "Operations Specialist",
          Support: "Support Specialist",
          IT: "IT Specialist"
        }[employee.department] || "Employee")
      }));
    }
    const employees = JSON.parse(stored);
    if (!Array.isArray(employees)) throw new Error("Local demo employees are invalid.");
    return employees;
  }

  function readDemoRoleAssignments() {
    try {
      const stored = JSON.parse(localStorage.getItem("loctiv-demo-role-assignments") || "{}");
      return stored && typeof stored === "object" ? stored : {};
    } catch {
      return {};
    }
  }

  function demoEmployeeRole(employee, index) {
    const roleAssignment = readDemoRoleAssignments()[employee.profile_id || employee.id];
    const assignedRole = Array.isArray(roleAssignment) ? roleAssignment[0] : roleAssignment;
    if (["administrator", "it_staff", "employee"].includes(assignedRole)) return assignedRole;
    if (["administrator", "it_staff", "employee"].includes(employee.role)) return employee.role;
    return index === 1 ? "it_staff" : "employee";
  }

  function writeDemoEmployees(employees) {
    demoScheduleEmployees = employees;
    const employeeDemoAccount = employees.find((employee) => employee.id === demoEmployeeAccount.id);
    if (employeeDemoAccount) {
      Object.assign(demoEmployeeAccount, employeeDemoAccount);
    }
    localStorage.setItem(demoEmployeesKey, JSON.stringify(employees));
  }

  async function recordDemoAction(action, description, module, details) {
    if (window.LOCTIV_SUPABASE.isConfigured()
      || sessionStorage.getItem("loctiv-demo-session") !== "administrator") return;
    await window.LOCTIV_ACTIVITY_LOG.recordAction(action, description, module, details);
  }

  async function recordDeleteFailure(module, recordId, recordName, error, deletionType = "permanent") {
    try {
      await window.LOCTIV_ACTIVITY_LOG.recordDeleteFailure(
        module,
        { record_id: recordId, record_name: recordName },
        deletionType,
        error?.message || String(error)
      );
    } catch (auditError) {
      console.error("Unable to record the failed deletion in the Audit Trail.", auditError);
    }
  }

  function readDemoWebsiteTemplates() {
    const stored = localStorage.getItem(demoWebsiteTemplatesKey);
    if (!stored) {
      return [];
    }
    const templates = JSON.parse(stored);
    if (!Array.isArray(templates)) {
      throw new Error("Local demo website templates are invalid. Clear this browser's demo template data and try again.");
    }
    return templates;
  }

  function readDemoScheduleTemplates() {
    const stored = localStorage.getItem(demoScheduleTemplatesKey);
    if (!stored) return [];
    const templates = JSON.parse(stored);
    if (!Array.isArray(templates)) {
      throw new Error("Local demo template data is invalid. Clear this browser's demo template data and try again.");
    }
    return templates;
  }

  function getDemoScheduleTemplates() {
    const storedTemplates = readDemoScheduleTemplates();
    return demoScheduleTemplates.map((template) => ({
      ...template,
      ...(storedTemplates.find((stored) => stored.id === template.id) || {})
    }));
  }

  function getWorkingDays(rules) {
    const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    return [1, 2, 3, 4, 5, 6, 0]
      .filter((weekday) => rules.some((rule) => Number(rule.weekday) === weekday && rule.enabled))
      .map((weekday) => weekdayNames[weekday]);
  }

  function getDemoTemplateRules(templateId) {
    const savedTemplate = readDemoScheduleTemplates().find((template) => template.id === templateId);
    if (savedTemplate?.rules) return savedTemplate.rules;
    const overnight = templateId === "demo-night-shift";
    return Array.from({ length: 7 }, (_, weekday) => ({
      schedule_id: templateId,
      weekday,
      enabled: weekday >= 1 && weekday <= 5,
      start_time: overnight ? "22:00:00" : "08:00:00",
      end_time: overnight ? "06:00:00" : "17:00:00",
      overnight,
      lunch_start: overnight ? "01:00:00" : "12:00:00",
      lunch_end: overnight ? "02:00:00" : "13:00:00"
    }));
  }

  function saveDemoScheduleTemplate(template, rules) {
    const storedTemplates = readDemoScheduleTemplates();
    const previousTemplate = storedTemplates.find((item) => item.id === template.id) || null;
    const savedTemplate = {
      id: template.id,
      name: template.name,
      status: template.status,
      rules
    };
    const existingIndex = storedTemplates.findIndex((item) => item.id === template.id);
    if (existingIndex < 0) storedTemplates.push(savedTemplate);
    else storedTemplates[existingIndex] = savedTemplate;
    localStorage.setItem(demoScheduleTemplatesKey, JSON.stringify(storedTemplates));
    return { previousTemplate, savedTemplate };
  }

  function readDemoScheduleAssignments() {
    const stored = localStorage.getItem(demoScheduleAssignmentsKey);
    if (!stored) return [];
    const assignments = JSON.parse(stored);
    if (!Array.isArray(assignments)) {
      throw new Error("Local demo schedule data is invalid. Clear this browser's demo schedule data and try again.");
    }
    return assignments;
  }

  async function saveDemoScheduleAssignments(newAssignments) {
    const assignments = readDemoScheduleAssignments();
    const byKey = new Map(assignments.map((assignment) => [
      `${assignment.employee_id}:${assignment.schedule_date}`,
      assignment
    ]));
    const previousAssignments = newAssignments
      .map((assignment) => byKey.get(`${assignment.employee_id}:${assignment.schedule_date}`))
      .filter(Boolean);
    newAssignments.forEach((assignment) => {
      byKey.set(`${assignment.employee_id}:${assignment.schedule_date}`, assignment);
    });
    localStorage.setItem(demoScheduleAssignmentsKey, JSON.stringify([...byKey.values()]));
    const currentManilaDate = getCurrentManilaDate();
    const currentAssignments = newAssignments.filter((assignment) =>
      assignment.schedule_date === currentManilaDate
    );
    if (currentAssignments.length) {
      const websiteAssignments = JSON.parse(localStorage.getItem(demoWebsiteAssignmentsKey) || "[]");
      if (Array.isArray(websiteAssignments)) {
        const scheduleByEmployee = new Map(currentAssignments.map((assignment) => [
          assignment.employee_id,
          assignment.template_schedule_id
        ]));
        localStorage.setItem(demoWebsiteAssignmentsKey, JSON.stringify(
          websiteAssignments.map((assignment) =>
            scheduleByEmployee.has(assignment.employee_id) && assignment.is_active !== false
              ? { ...assignment, schedule_id: scheduleByEmployee.get(assignment.employee_id) || null }
              : assignment
          )
        ));
      }
    }
    const isNewAssignment = newAssignments.some((assignment) =>
      !previousAssignments.some((previous) =>
        previous.employee_id === assignment.employee_id && previous.schedule_date === assignment.schedule_date
      )
    );
    const action = isNewAssignment ? "ASSIGN" : "UPDATE";
    await recordDemoAction(
      action,
      `${action === "ASSIGN" ? "Assigned" : "Updated"} ${newAssignments.length} employee schedule assignment${newAssignments.length === 1 ? "" : "s"}`,
      "Shift Schedule",
      {
        record_id: newAssignments.length === 1 ? newAssignments[0].employee_id : null,
        old_values: { existing_assignments: previousAssignments.length },
        new_values: {
          assignment_count: newAssignments.length,
          start_date: newAssignments[0]?.schedule_date || null,
          end_date: newAssignments[newAssignments.length - 1]?.schedule_date || null
        }
      }
    );
  }

  function defaultDemoTemplateForDate(dateValue) {
    const weekday = new Date(`${dateValue}T00:00:00Z`).getUTCDay();
    return weekday === 5 ? "demo-night-shift" : "demo-day-shift";
  }

  function renderEmployeeDemoPortal() {
    const employeeEmail = sessionStorage.getItem("loctiv-demo-email");
    const employee = readDemoEmployees().find((item) => item.email?.toLowerCase() === employeeEmail?.toLowerCase())
      || demoEmployeeAccount;
    const initials = employee.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
    let deviceRegistration;
    try {
      deviceRegistration = getDemoEmployeeRegistration(employee);
    } catch (error) {
      deviceRegistration = { status: "unavailable", error: error.message || "Unable to start device registration." };
    }
    const registrationMessage = deviceRegistration.status === "pending_verification"
      ? "Share this registration code with your administrator for laptop verification."
      : deviceRegistration.status === "active"
        ? "Your demo laptop registration is approved."
        : deviceRegistration.status === "rejected"
          ? "Your demo device registration was rejected. Please contact your administrator."
          : deviceRegistration.status === "unregistered"
            ? "Open the LOCTIV browser extension to generate and submit your Registration ID."
          : deviceRegistration.status === "no_assignment"
            ? "No laptop has been assigned to your demo employee account."
            : deviceRegistration.error || "Device registration is unavailable.";
    document.body.classList.add("employee-demo-page");
    document.title = "LOCTIV | Employee Schedule";
    const view = document.querySelector("#view");
    view.innerHTML = `
      <section class="employee-demo-view">
        <header class="employee-demo-header">
          <div>
            <span class="page-eyebrow">Employee workspace</span>
            <span class="account-mode-badge">DEMO MODE</span>
            <h1>My Shift Schedule</h1>
            <p class="muted">View your assigned shifts for the selected 7-day range.</p>
          </div>
          <button id="employee-demo-signout" class="button secondary-button" type="button">Sign out</button>
        </header>
        <section class="employee-demo-profile panel">
          <span class="employee-demo-avatar" aria-hidden="true">${escapeHtml(initials)}</span>
          <div><strong>${escapeHtml(employee.name)}</strong><span>${escapeHtml(employee.department)} · ${escapeHtml(employee.employee_number)}</span></div>
          <span class="schedule-template-status is-active">Employee</span>
        </section>
        <section class="employee-demo-profile panel">
          <div>
            <strong>Device registration</strong>
            <span>${escapeHtml(registrationMessage)}</span>
            ${deviceRegistration.registration_code && deviceRegistration.status === "pending_verification"
              ? `<code>${escapeHtml(deviceRegistration.registration_code)}</code>`
              : ""}
          </div>
          <span class="schedule-template-status ${deviceRegistration.status === "active" ? "is-active" : ""}">${escapeHtml(deviceRegistration.status === "pending_verification" ? "Awaiting approval" : deviceRegistration.status === "active" ? "Approved" : deviceRegistration.status === "rejected" ? "Rejected" : deviceRegistration.status === "unregistered" ? "Not registered" : deviceRegistration.status === "no_assignment" ? "No assignment" : "Unavailable")}</span>
        </section>
        <div class="schedule-week-toolbar employee-demo-toolbar">
          <button id="employee-demo-prev" class="button secondary-button" type="button">← Previous 7 days</button>
          <label class="filter-field"><span>Range date</span><input id="employee-demo-week-start" type="date"></label>
          <strong id="employee-demo-week-range" class="schedule-week-range"></strong>
          <button id="employee-demo-next" class="button secondary-button" type="button">Next 7 days →</button>
        </div>
        <p id="employee-demo-message" class="schedule-templates-message" aria-live="polite"></p>
        <div id="employee-demo-grid" class="schedule-week-table-wrap"></div>
      </section>
    `;

    const startInput = document.querySelector("#employee-demo-week-start");
    const rangeLabel = document.querySelector("#employee-demo-week-range");
    const grid = document.querySelector("#employee-demo-grid");
    const message = document.querySelector("#employee-demo-message");
    const toDate = (dateValue, offset) => {
      const date = new Date(`${dateValue}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() + offset);
      return date.toISOString().slice(0, 10);
    };
    const dateDetails = (dateValue) => {
      const date = new Date(`${dateValue}T00:00:00Z`);
      return {
        weekday: date.getUTCDay(),
        day: new Intl.DateTimeFormat("en-PH", { timeZone: "UTC", weekday: "long" }).format(date),
        shortDate: formatSystemDate(dateValue),
        fullDate: `${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(date)}, ${formatSystemDate(dateValue)}`
      };
    };
    const localDate = () => {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone: activeSystemPreferences.time_zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
      return `${parts.year}-${parts.month}-${parts.day}`;
    };
    const renderSchedule = () => {
      if (!startInput.value) return;
      try {
        const assignments = readDemoScheduleAssignments();
        const dateValues = Array.from({ length: 7 }, (_, index) => toDate(startInput.value, index));
        const endDate = dateValues[dateValues.length - 1];
        rangeLabel.textContent = `${dateDetails(dateValues[0]).fullDate} – ${dateDetails(endDate).fullDate}`;
        const headers = dateValues.map((dateValue) => {
          const date = dateDetails(dateValue);
          return `<th scope="col"><span>${escapeHtml(date.day)}</span><time>${escapeHtml(date.shortDate)}</time></th>`;
        }).join("");
        const cells = dateValues.map((dateValue) => {
          const date = dateDetails(dateValue);
          const assignment = assignments.find((item) =>
            item.employee_id === employee.id && item.schedule_date === dateValue
          );
          const templateId = assignment
            ? assignment.template_schedule_id
            : defaultDemoTemplateForDate(dateValue);
          const template = getDemoScheduleTemplates().find((item) => item.id === templateId);
          const enabled = template && (template.id === "demo-night-shift"
            ? date.weekday >= 1 && date.weekday <= 5
            : date.weekday >= 1 && date.weekday <= 5);
          const overnight = Boolean(enabled && template.id === "demo-night-shift");
          const priorDateValue = toDate(dateValue, -1);
          const priorAssignment = assignments.find((item) =>
            item.employee_id === employee.id && item.schedule_date === priorDateValue
          );
          const priorTemplateId = priorAssignment
            ? priorAssignment.template_schedule_id
            : defaultDemoTemplateForDate(priorDateValue);
          const priorTemplate = getDemoScheduleTemplates().find((item) => item.id === priorTemplateId);
          const priorWeekday = new Date(`${priorDateValue}T00:00:00Z`).getUTCDay();
          const overnightCarry = !enabled && priorTemplate?.id === "demo-night-shift"
            && priorWeekday >= 1 && priorWeekday <= 5;
          const shiftText = !template ? "No shift assigned"
            : enabled ? (overnight ? "Night shift" : "Day shift")
              : overnightCarry ? "Overnight" : "Day off";
          const hours = !template ? "—"
            : enabled ? (overnight ? "10:00 PM–06:00 AM (+1 day)" : "08:00 AM–05:00 PM")
              : overnightCarry ? "Until 06:00 AM" : "—";
          const shiftClass = overnight || overnightCarry ? "is-night" : enabled ? "is-day" : "is-off";
          return `<td><div class="schedule-matrix-cell is-readonly ${shiftClass}${dateValue === localDate() ? " is-today" : ""}"><strong>${escapeHtml(hours)}</strong><span>${escapeHtml(shiftText)}</span></div></td>`;
        }).join("");
        grid.innerHTML = `
          <table class="schedule-week-table employee-demo-table">
            <thead><tr><th scope="col">Employee</th><th scope="col">Role</th>${headers}</tr></thead>
            <tbody><tr><th scope="row"><strong>${escapeHtml(employee.name)}</strong><small>${escapeHtml(employee.employee_number)}</small></th><td class="schedule-employee-role">Employee</td>${cells}</tr></tbody>
          </table>
        `;
        message.textContent = "Your schedule is a local demo and may be changed by an administrator.";
      } catch (error) {
        grid.innerHTML = "";
        message.textContent = error.message || "Unable to load your local demo schedule.";
        message.classList.add("is-error");
      }
    };

    startInput.value = localDate();
    startInput.addEventListener("change", renderSchedule);
    document.querySelector("#employee-demo-prev").addEventListener("click", () => {
      startInput.value = toDate(startInput.value, -7);
      renderSchedule();
    });
    document.querySelector("#employee-demo-next").addEventListener("click", () => {
      startInput.value = toDate(startInput.value, 7);
      renderSchedule();
    });
    document.querySelector("#employee-demo-signout").addEventListener("click", () => {
      sessionStorage.removeItem("loctiv-demo-session");
      sessionStorage.removeItem("loctiv-demo-email");
      window.location.href = "/login.html";
    });
    renderSchedule();
  }

  let demoSession = sessionStorage.getItem("loctiv-demo-session");
  const accountModeBadge = document.querySelector("#account-mode-badge");
  if (accountModeBadge) {
    const demoMode = ["administrator", "it_staff", "employee"].includes(demoSession);
    accountModeBadge.hidden = !demoMode;
    accountModeBadge.textContent = "DEMO MODE";
  }
  if (["administrator", "it_staff", "employee"].includes(demoSession)) {
    initializeAllDemoData();
  }
  const liveModeConfigured = window.LOCTIV_SUPABASE?.isConfigured() === true;
  const supabaseConfigured = liveModeConfigured && !demoSession;
  let authenticatedPermissions = null;
  let ownProfileEditAccessEnabled = false;
  let ownProfileEditAccessLoadError = "";
  if (["administrator", "it_staff", "employee"].includes(demoSession)) {
    window.LOCTIV_SUPABASE?.clearSession();
  }
  let supabaseSession = window.LOCTIV_SUPABASE?.storedSession();
  let authenticatedProfile = null;
  if (!supabaseConfigured && supabaseSession) {
    window.LOCTIV_SUPABASE.clearSession();
    supabaseSession = null;
  }
  if (supabaseConfigured && supabaseSession) {
    try {
      supabaseSession = await window.LOCTIV_SUPABASE.getSession();
      if (!supabaseSession) throw new Error("Sign in again to continue.");
      const identity = await window.LOCTIV_SUPABASE.getCurrentProfile(supabaseSession);
      authenticatedProfile = identity?.profile || null;
      const profile = authenticatedProfile;
      if (!profile
        || profile.id !== identity.user.id
        || !["administrator", "it_staff"].includes(profile.role)) {
        window.LOCTIV_SUPABASE.clearSession();
        window.location.replace("/login.html");
        return;
      }
      if (profile.role === "administrator") {
        try {
          const enabled = await window.LOCTIV_SUPABASE.rpc(
            "get_own_profile_edit_access",
            {},
            supabaseSession
          );
          if (typeof enabled !== "boolean") {
            throw new Error("The Own Profile access setting is unavailable.");
          }
          ownProfileEditAccessEnabled = enabled;
        } catch (error) {
          ownProfileEditAccessEnabled = false;
          ownProfileEditAccessLoadError = "Unable to verify global Own Profile access. Refresh or contact an administrator.";
          console.error("Unable to load global Own Profile access.", error);
        }
      }
      if (profile.role !== "administrator") {
        authenticatedPermissions = new Set(await window.LOCTIV_SUPABASE.rpc(
          "get_my_system_permissions",
          {},
          supabaseSession
        ));
      }
    } catch (error) {
      console.error("Unable to verify the authenticated administrator profile.", error);
      if (authenticatedProfile?.role === "it_staff") {
        sessionStorage.setItem(
          "loctiv-login-guard-message",
          "IT Staff sign-in succeeded, but the backend permissions check failed. Ask an administrator to apply migration 202612150003, then sign in again."
        );
        window.LOCTIV_SUPABASE.clearSession();
      }
      window.location.replace("/login.html");
      return;
    }
  }
  if (demoSession === "employee") {
    renderEmployeeDemoPortal();
    return;
  }
  if (
    (supabaseConfigured && !supabaseSession)
    || (!demoSession && !supabaseSession)
  ) {
    window.location.replace("/login.html");
    return;
  }

  const navigation = [
    ["dashboard", "Dashboard", '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></svg>'],
    ["analytics", "Analytics", '<svg viewBox="0 0 24 24"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>'],
    ["schedules", "Schedules", '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18M8 14h3M8 18h6"/></svg>'],
    ["blocking", "Website Blocking", '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18M5.5 5.5l13 13"/></svg>'],
    ["assign-device", "Assign Employee", '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4M9 9h6M12 6v6"/></svg>'],
    ["employees", "Employees", '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2M16 4a4 4 0 0 1 0 8M18 14a6 6 0 0 1 4 5v2"/></svg>'],
    ["devices", "Devices", '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></svg>'],
    ["tickets", "Tickets", '<svg viewBox="0 0 24 24"><path d="M3 6h18v12H3z"/><path d="M8 10h8M8 14h5"/></svg>'],
    ["audit-trail", "Audit Trail", '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/><path d="M8 8h8M8 12h8M8 16h4"/></svg>'],
    ["settings", "Settings", '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2H12v-.2a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L7.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 6 14H5.8v-2H6a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L7.2 9 9 7.2l.1.1A1.7 1.7 0 0 0 11 7.6a1.7 1.7 0 0 0 1-1.6v-.2h2V6a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L18.8 9l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v2H20a1.7 1.7 0 0 0-.6 1Z"/></svg>'],
  ];

  const routePermissionKeys = {
    dashboard: ["dashboard.view", "dashboard.notifications.view", "dashboard.activities.view"],
    analytics: ["analytics.view", "analytics.employee_usage.view", "analytics.website_usage.view", "analytics.device_stats.view", "analytics.export"],
    schedules: ["schedules.view", "schedules.create", "schedules.edit", "schedules.delete"],
    blocking: ["blocking.view", "blocking.create", "blocking.edit", "blocking.delete", "blocking.assign"],
    "assign-device": ["assignments.view", "assignments.create", "assignments.edit", "assignments.terminate", "assignment_history.view", "devices.approve", "devices.reject"],
    employees: ["employees.view", "employees.create", "employees.edit", "employees.delete", "employees.export"],
    devices: ["devices.view", "devices.register", "devices.edit", "devices.approve", "devices.reject", "devices.delete", "devices.archive", "devices.unarchive", "devices.delete_permanently"],
    tickets: ["tickets.view", "tickets.create", "tickets.edit", "tickets.assign", "tickets.respond", "tickets.status", "tickets.resolve", "tickets.close", "tickets.delete", "tickets.categories.view", "tickets.categories.create", "tickets.categories.edit", "tickets.priorities.view", "tickets.priorities.create", "tickets.priorities.edit"],
    "audit-trail": ["audit.view", "audit.filter", "audit.export"],
    settings: ["settings.view", "settings.general.edit", "settings.preferences.manage", "settings.theme.edit", "settings.retention.manage", "settings.credentials.manage"]
  };
  const hasSystemPermission = (permissionKey) =>
    !authenticatedPermissions || authenticatedPermissions.has(permissionKey);
  const canAccessRoute = (routeKey) =>
    routeKey === "profile"
    || !authenticatedPermissions
    || (routePermissionKeys[routeKey] || []).some(hasSystemPermission);
  const canEditOwnProfile = () => {
    if (isLocalAdministratorDemo()) {
      return readDemoSettings().own_profile_edit_access !== false;
    }
    if (authenticatedPermissions) {
      return hasSystemPermission("employees.profile.edit");
    }
    return ownProfileEditAccessEnabled;
  };
  const activeNavigation = navigation.filter(([key]) => canAccessRoute(key));
  const moduleTabPermissionKeys = {
    schedules: {
      "shift-schedule": ["schedules.view", "schedules.create", "schedules.edit", "schedules.delete"],
      templates: ["schedules.view", "schedules.create", "schedules.edit", "schedules.delete"],
      create: ["schedules.create", "schedules.edit"],
      history: ["schedules.view"]
    },
    blocking: {
      assign: ["blocking.view", "blocking.assign"],
      templates: ["blocking.view", "blocking.create", "blocking.edit", "blocking.delete"]
    },
    "assign-device": {
      assignments: ["assignments.view", "assignments.create", "assignments.edit", "assignments.terminate"],
      history: ["assignment_history.view"],
      "registration-requests": ["devices.approve", "devices.reject"]
    },
    employees: {
      directory: ["employees.view", "employees.create", "employees.edit", "employees.delete", "employees.export"]
    },
    devices: {
      directory: ["devices.view", "devices.register", "devices.edit", "devices.delete", "devices.archive", "devices.unarchive", "devices.delete_permanently"]
    },
    tickets: {
      open: ["tickets.view", "tickets.create", "tickets.edit", "tickets.respond", "tickets.status", "tickets.resolve", "tickets.close"],
      all: ["tickets.view"],
      categories: ["tickets.categories.view", "tickets.categories.create", "tickets.categories.edit", "tickets.categories.deactivate"],
      priorities: ["tickets.priorities.view", "tickets.priorities.create", "tickets.priorities.edit", "tickets.priorities.deactivate", "tickets.priorities.delete"]
    },
    analytics: {
      usage: ["analytics.website_usage.view", "analytics.view"]
    },
    settings: {
      general: ["settings.view", "settings.general.edit"],
      "account-security": ["settings.pages.account_security.access", "settings.credentials.manage"],
      "schedule-policy": ["settings.general.edit"],
      roles: [],
      notifications: ["settings.general.edit"],
      appearance: ["settings.theme.edit"],
      privacy: ["settings.general.edit"],
      retention: ["settings.retention.manage"],
      overtime: ["settings.general.edit"]
    }
  };
  const canAccessModuleTab = (moduleKey, tabKey) => {
    if (!authenticatedPermissions) return true;
    if (moduleKey === "settings" && tabKey === "roles") {
      return authenticatedProfile?.role === "administrator";
    }
    return (moduleTabPermissionKeys[moduleKey]?.[tabKey] || []).some(hasSystemPermission);
  };
  const visibleModuleTabs = (moduleKey, tabs) =>
    tabs.filter(([tabKey]) => canAccessModuleTab(moduleKey, tabKey));

  const nav = document.querySelector("#main-navigation");
  nav.innerHTML = activeNavigation.map(([key, label, icon]) =>
    `<a class="nav-link" href="#${key}" data-view="${key}"><span class="nav-icon">${icon}</span><span>${label}</span></a>`
  ).join("");

  const updateLogDialog = document.querySelector("#update-log-dialog");
  const versionLink = document.querySelector("#version-link");
  const updateLogVersion = updateLogDialog.querySelector("#update-log-version");
  const updateLogReleaseDate = updateLogDialog.querySelector("#update-log-release-date span");
  const updateLogReleaseTitle = updateLogDialog.querySelector("#update-log-release-title");
  const updateLogHistoryList = updateLogDialog.querySelector("[data-update-log-history-list]");
  const sessionDismissCheckbox = updateLogDialog.querySelector("[data-update-log-session-dismiss]");
  const dismissedReleaseKey = "loctiv-update-log-dismissed-version";
  const hideReleaseThisSessionKey = "loctiv-update-log-hidden-session";
  const releaseDismissalVersion = () => latestRelease?.announcement_id || latestRelease?.version || "unpublished";
  let publishedReleases = [];
  let latestRelease = null;
  let extensionConnectionStatus = "Checking connection";
  const demoReleases = [{
    version: "1.2.0",
    announcement_id: "1.2.0-ticket-permission-notifications",
    release_date: "2026-12-15",
    title: "Clearer updates and actionable notifications",
    features: [
      {
        title: "Ticket Update Alerts",
        description: "Notify assigned IT Staff and the administrator when a ticket changes.",
        icon: "feature"
      },
      {
        title: "Permission Change Alerts",
        description: "Give affected IT Staff an informational notification when their system permissions change.",
        icon: "settings"
      },
      {
        title: "Dashboard Toast Delivery",
        description: "Show new notification toasts while the dashboard is active, and refresh promptly when it becomes visible.",
        icon: "feature"
      }
    ],
    bug_fixes: [
      {
        title: "IT Staff Sign-In",
        description: "Fixed permission evaluation errors that could interrupt access after sign-in.",
        icon: "fix"
      }
    ],
    improvements: [
      {
        title: "Update History",
        description: "Published the 1.2.0 release notes in the dashboard update log.",
        icon: "dashboard"
      }
    ]
  }, {
    version: "1.1.0",
    announcement_id: "1.1.0-general-settings-preferences",
    release_date: "2026-12-09",
    title: "A clearer, more efficient admin workspace",
    features: [
      {
        title: "System Preferences",
        description: "Choose the system time zone, date format, and time format for supported admin screens.",
        icon: "settings"
      },
      {
        title: "Dashboard Defaults",
        description: "Set the default landing page, table page size, and dashboard website-usage date range.",
        icon: "dashboard"
      },
      {
        title: "One General Settings Save",
        description: "Review unsaved changes and save General Settings together, including the idle threshold and Auto Sync.",
        icon: "settings"
      },
      {
        title: "Work Session Controls",
        description: "Configure Session Activity Tracking for assigned devices and regular Activity Status Updates.",
        icon: "settings"
      },
      {
        title: "Role Assignments",
        description: "Browse user assignments with rows-per-page and pagination controls.",
        icon: "assignments"
      },
      {
        title: "Employee Search",
        description: "Search employee names directly inside searchable dropdown menus.",
        icon: "search"
      }
    ],
    bug_fixes: [],
    improvements: [
      {
        title: "Settings Appearance",
        description: "Settings cards now use the same theme palette and work consistently in dark and light mode.",
        icon: "settings"
      },
      {
        title: "Dashboard Layout",
        description: "Improved spacing in the Website Usage Trend card.",
        icon: "dashboard"
      }
    ]
  }];

  const releaseDateLabel = (releaseDate) => {
    if (!releaseDate) return "Release date unavailable";
    const date = new Date(`${releaseDate}T00:00:00Z`);
    return Number.isNaN(date.getTime()) ? "Release date unavailable" : formatSystemDate(date, "UTC");
  };

  const renderGeneralSystemInformation = () => {
    const applicationName = document.querySelector("#general-system-name");
    const version = document.querySelector("#general-system-version");
    const environment = document.querySelector("#general-system-environment");
    const lastUpdate = document.querySelector("#general-system-last-update");
    if (!applicationName || !version || !environment || !lastUpdate) return;

    applicationName.textContent = document.title.replace(/\s*\|\s*Dashboard\s*$/i, " Admin").trim() || "Unavailable";
    version.textContent = latestRelease?.version || "Unavailable";
    environment.textContent = isLocalAdministratorDemo()
      ? "Local demo"
      : window.LOCTIV_SUPABASE?.isConfigured()
        ? "Configured deployment"
        : "Unavailable";
    lastUpdate.textContent = latestRelease?.release_date
      ? releaseDateLabel(latestRelease.release_date)
      : "Unavailable";
    if (lastUpdate instanceof HTMLTimeElement) {
      lastUpdate.dateTime = latestRelease?.release_date || "";
    }
  };

  const extensionManagementValues = () => {
    const config = window.LOCTIV_CONFIG || {};
    const environment = config.environment || (["localhost", "127.0.0.1"].includes(window.location.hostname) ? "Development" : "Production");
    const currentVersion = config.extensionVersion || "Unavailable";
    const latestVersion = latestRelease?.version || "Unavailable";
    const hasLatestVersion = Boolean(latestRelease?.version);
    const updateStatus = !hasLatestVersion
      ? "No published version"
      : currentVersion === "Unavailable"
        ? "Current version unavailable"
        : new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare(currentVersion, latestVersion) >= 0
          ? "Up to date"
          : "Update available";
    const latestReleaseCreatedAt = latestRelease?.created_at ? new Date(latestRelease.created_at) : null;
    const lastConfiguration = latestReleaseCreatedAt && !Number.isNaN(latestReleaseCreatedAt.getTime())
      ? `Latest release record created ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(latestReleaseCreatedAt)}. Technical configuration is supplied by the deployment build.`
      : "Technical configuration is supplied by the deployment build and is not editable in Admin Settings.";
    return {
      name: config.extensionName || "LOCTIV",
      currentVersion,
      environment,
      connectionStatus: extensionConnectionStatus,
      latestVersion,
      updateStatus,
      lastConfiguration
    };
  };

  const renderExtensionManagement = () => {
    const values = extensionManagementValues();
    const fields = {
      "extension-management-name": values.name,
      "extension-management-version": values.currentVersion,
      "extension-management-environment": values.environment,
      "extension-management-connection": values.connectionStatus,
      "extension-management-latest-version": values.latestVersion,
      "extension-management-update-status": values.updateStatus,
      "extension-management-last-configuration": values.lastConfiguration
    };
    for (const [id, value] of Object.entries(fields)) {
      const element = document.getElementById(id);
      if (element) element.textContent = value;
    }
  };

  function extensionManagementView() {
    const values = extensionManagementValues();
    return `
      <section class="general-settings-section general-settings-system-info" aria-labelledby="extension-management-heading">
        <header class="general-settings-section-heading">
          <div><h2 id="extension-management-heading">Extension Management</h2><p class="muted">Read-only deployment and update information. Technical credentials are managed by the deployment environment.</p></div>
        </header>
        <dl class="general-system-info-list">
          <div><dt>Extension Name</dt><dd id="extension-management-name">${escapeHtml(values.name)}</dd></div>
          <div><dt>Current Version</dt><dd id="extension-management-version">${escapeHtml(values.currentVersion)}</dd></div>
          <div><dt>Current Deployment Environment</dt><dd id="extension-management-environment">${escapeHtml(values.environment)}</dd></div>
          <div><dt>Extension Connection Status</dt><dd id="extension-management-connection" role="status">${escapeHtml(values.connectionStatus)}</dd></div>
          <div><dt>Latest Extension Version</dt><dd id="extension-management-latest-version">${escapeHtml(values.latestVersion)}</dd></div>
          <div><dt>Extension Update Status</dt><dd id="extension-management-update-status">${escapeHtml(values.updateStatus)}</dd></div>
          <div><dt>Last Configuration/Deployment Information</dt><dd id="extension-management-last-configuration">${escapeHtml(values.lastConfiguration)}</dd></div>
        </dl>
      </section>
    `;
  }

  const releaseItems = (release) => [
    ...(Array.isArray(release.features) ? release.features.map((item) => ({ item, category: "Feature" })) : []),
    ...(Array.isArray(release.improvements) ? release.improvements.map((item) => ({ item, category: "Improvement" })) : []),
    ...(Array.isArray(release.bug_fixes) ? release.bug_fixes.map((item) => ({ item, category: "Fix" })) : [])
  ].map(({ item, category }) => ({
    title: typeof item === "string" ? category : item?.title || item?.name || category,
    description: typeof item === "string" ? item : item?.description || item?.summary || "",
    category,
    icon: item?.icon || category.toLowerCase()
  })).filter((item) => item.description);

  const releaseIcon = (icon) => {
    const icons = {
      feature: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
      improvement: '<path d="M4 16.5 9 11l3 3 7-8"/><path d="M14 6h5v5"/>',
      fix: '<path d="M8 8 4 4m12 4 4-4M7 12H3m14 0h4M8 16l-4 4m12-4 4 4"/><circle cx="12" cy="12" r="5"/>',
      settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-2.5v-.2a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 6.4 14h-.2v-2h.2a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1 1.8-1.8.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.6v-.2h2.5V6a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v2h-.2a1.7 1.7 0 0 0-1.6 1Z"/>',
      assignments: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 10h8M8 14h5m5-12v5m-2.5-2.5h5"/>',
      search: '<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5M8 10.8h5.6m-2.8-2.8v5.6"/>',
      dashboard: '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/>'
    };
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[icon] || icons.improvement}</svg>`;
  };

  const renderReleaseItems = (release, target, isLatest) => {
    const items = releaseItems(release);
    target.innerHTML = items.map((item, index) => `
      <li class="update-log-card">
        <span class="update-log-card-icon is-${escapeHtml(item.category.toLowerCase())}">${releaseIcon(item.icon)}</span>
        <span class="update-log-card-copy">
          <span class="update-log-card-heading">
            <strong>${escapeHtml(item.title)}</strong>
            ${isLatest && index === 0 ? '<span class="update-log-new-badge">New</span>' : ""}
          </span>
          <span>${escapeHtml(item.description)}</span>
        </span>
      </li>
    `).join("");
    return items.length;
  };

  const renderUpdateHistory = () => {
    updateLogHistoryList.innerHTML = publishedReleases.length ? publishedReleases.map((release) => {
      const items = releaseItems(release);
      return `
        <article class="update-log-history-release">
          <header><strong>Version ${escapeHtml(release.version)}</strong><time datetime="${escapeHtml(release.release_date || "")}">${escapeHtml(releaseDateLabel(release.release_date))}</time></header>
          <p>${escapeHtml(release.title || `${release.version} release`)}</p>
          ${items.length ? `<ul>${items.map((item) => `<li><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.description)}</span></li>`).join("")}</ul>` : '<p class="update-log-history-empty">No release details provided.</p>'}
        </article>
      `;
    }).join("") : '<p class="update-log-history-empty">No published update history is available.</p>';
  };

  const loadPublishedReleases = async () => {
    if (isLocalAdministratorDemo() || !window.LOCTIV_SUPABASE?.isConfigured()) {
      publishedReleases = demoReleases;
      latestRelease = publishedReleases[0];
      extensionConnectionStatus = isLocalAdministratorDemo() ? "Development demo" : "Unavailable";
      updateLogVersion.textContent = `Version ${latestRelease.version}`;
      updateLogReleaseDate.textContent = releaseDateLabel(latestRelease.release_date);
      updateLogReleaseTitle.textContent = latestRelease.title;
      renderUpdateHistory();
      renderGeneralSystemInformation();
      versionLink.querySelector(".version-long").textContent = `Version ${latestRelease.version}`;
      versionLink.querySelector(".version-short").textContent = `v${latestRelease.version}`;
      versionLink.setAttribute("aria-label", `Version ${latestRelease.version}. View update log`);
      renderExtensionManagement();
      return;
    }
    const session = await window.LOCTIV_SUPABASE.getSession();
    if (!session) throw new Error("Sign in as an administrator to view release announcements.");
    publishedReleases = await window.LOCTIV_SUPABASE.query("extension_versions", {
      select: "version,release_date,title,features,bug_fixes,improvements,created_at",
      is_published: "eq.true",
      order: "release_date.desc",
      limit: "100"
    }, session);
    extensionConnectionStatus = "Connected";
    latestRelease = publishedReleases[0] || null;
    renderGeneralSystemInformation();
    renderExtensionManagement();
    if (!latestRelease) {
      updateLogVersion.textContent = "No published version";
      updateLogReleaseDate.textContent = "Release date unavailable";
      updateLogReleaseTitle.textContent = "";
    } else {
      updateLogVersion.textContent = `Version ${latestRelease.version}`;
      updateLogReleaseDate.textContent = releaseDateLabel(latestRelease.release_date);
      updateLogReleaseTitle.textContent = latestRelease.title || "";
    }
    renderUpdateHistory();
    const versionNumber = latestRelease?.version || "1.2.0";
    versionLink.querySelector(".version-long").textContent = `Version ${versionNumber}`;
    versionLink.querySelector(".version-short").textContent = `v${versionNumber}`;
    versionLink.setAttribute("aria-label", `Version ${versionNumber}. View update log`);
  };

  const loadPublishedReleasesSafely = () => loadPublishedReleases().catch((error) => {
    extensionConnectionStatus = "Unavailable";
    renderGeneralSystemInformation();
    renderExtensionManagement();
    updateLogHistoryList.innerHTML = `<p class="update-log-history-empty is-error">${escapeHtml(error.message || "Unable to load update history.")}</p>`;
    console.error("Unable to load published release notes.", error);
  });
  let releaseDataPromise = loadPublishedReleasesSafely();

  const openUpdateLog = async () => {
    sessionDismissCheckbox.checked = sessionStorage.getItem(hideReleaseThisSessionKey) === "true";
    if (!updateLogDialog.open) updateLogDialog.showModal();
    try {
      await releaseDataPromise;
    } catch (error) {
      console.error("Unable to load release announcements.", error);
    }
  };

  versionLink.addEventListener("click", () => { void openUpdateLog(); });
  updateLogDialog.querySelector(".update-log-close").addEventListener("click", () => updateLogDialog.close());
  updateLogDialog.querySelector("[data-update-log-dismiss]").addEventListener("click", () => {
    localStorage.setItem(dismissedReleaseKey, releaseDismissalVersion());
    updateLogDialog.close();
  });
  sessionDismissCheckbox.addEventListener("change", () => {
    if (sessionDismissCheckbox.checked) sessionStorage.setItem(hideReleaseThisSessionKey, "true");
    else sessionStorage.removeItem(hideReleaseThisSessionKey);
  });
  updateLogDialog.addEventListener("click", (event) => {
    if (event.target === updateLogDialog) updateLogDialog.close();
  });
  const shouldPromptAfterLogin = sessionStorage.getItem("loctiv-show-update-log") === "true";
  if (shouldPromptAfterLogin) document.documentElement.classList.add("update-log-pending");
  void (async () => {
    if (!shouldPromptAfterLogin) return;
    sessionStorage.removeItem("loctiv-show-update-log");
    try {
      let eligibleRole = demoSession === "administrator";
      if (!eligibleRole && supabaseSession && window.LOCTIV_SUPABASE?.isConfigured()) {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in again to view administrator updates.");
        const profiles = await window.LOCTIV_SUPABASE.query("profiles", {
          select: "role",
          id: `eq.${session.user.id}`,
          limit: "1"
        }, session);
        eligibleRole = profiles.length > 0
          && ["administrator", "it_staff"].includes(profiles[0].role);
      }
      if (!eligibleRole) return;
      await releaseDataPromise;
      if (localStorage.getItem(dismissedReleaseKey) !== releaseDismissalVersion()
        && sessionStorage.getItem(hideReleaseThisSessionKey) !== "true") {
        await openUpdateLog();
      }
    } catch (error) {
      console.error("Unable to open the login update announcement.", error);
    } finally {
      document.documentElement.classList.remove("update-log-pending");
    }
  })();

  document.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const clickedMenu = target?.closest(".schedule-template-actions, .assignment-actions, .device-inventory-actions");
    document.querySelectorAll(".schedule-template-actions[open], .assignment-actions[open], .device-inventory-actions[open]").forEach((menu) => {
      if (menu !== clickedMenu) {
        menu.open = false;
        resetActionMenuPosition(menu);
      }
    });
  });

  function resetActionMenuPosition(details) {
    const menu = details.querySelector(".device-inventory-action-menu, .schedule-template-menu");
    if (!menu) return;
    menu.style.position = "";
    menu.style.left = "";
    menu.style.right = "";
    menu.style.top = "";
    menu.style.bottom = "";
  }

  document.addEventListener("toggle", (event) => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement)
      || !details.matches(".assignment-actions, .device-inventory-actions, .employee-directory-actions")) return;
    const menu = details.querySelector(details.matches(".employee-directory-actions")
      ? ".schedule-template-menu"
      : ".device-inventory-action-menu");
    if (!menu) return;
    if (!details.open) {
      resetActionMenuPosition(details);
      return;
    }
    requestAnimationFrame(() => {
      if (!details.open || !details.isConnected) return;
      const summaryRect = details.querySelector("summary").getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const left = Math.max(8, Math.min(summaryRect.right - menuRect.width, window.innerWidth - menuRect.width - 8));
      const belowTop = summaryRect.bottom + 5;
      menu.style.position = "fixed";
      menu.style.left = `${left}px`;
      menu.style.right = "auto";
      if (belowTop + menuRect.height <= window.innerHeight - 8) {
        menu.style.top = `${belowTop}px`;
        menu.style.bottom = "auto";
      } else {
        menu.style.top = "auto";
        menu.style.bottom = `${Math.max(8, window.innerHeight - summaryRect.top + 5)}px`;
      }
    });
  }, true);

  document.addEventListener("scroll", () => {
    document.querySelectorAll(".assignment-actions[open], .device-inventory-actions[open], .employee-directory-actions[open]").forEach((menu) => {
      menu.open = false;
      resetActionMenuPosition(menu);
    });
  }, true);
  window.addEventListener("resize", () => {
    document.querySelectorAll(".employee-directory-actions[open]").forEach((menu) => {
      menu.open = false;
      resetActionMenuPosition(menu);
    });
  });

  function escapeHtml(value) {
    const node = document.createElement("div");
    node.textContent = String(value);
    return node.innerHTML;
  }

  function addEmployeeSelectSearch(select) {
    if (!select || select.dataset.searchableEmployee === "true") return;
    select.dataset.searchableEmployee = "true";
    const picker = document.createElement("div");
    picker.className = "employee-select-picker";
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "employee-select-trigger";
    trigger.setAttribute("aria-haspopup", "listbox");
    trigger.setAttribute("aria-expanded", "false");
    const menu = document.createElement("div");
    menu.className = "employee-select-menu";
    menu.hidden = true;
    const search = document.createElement("input");
    search.type = "search";
    search.className = "employee-select-search";
    search.placeholder = "Search employees…";
    search.setAttribute("aria-label", "Search employees");
    search.autocomplete = "off";
    search.spellcheck = false;
    const options = document.createElement("div");
    options.className = "employee-select-options";
    options.setAttribute("role", "listbox");
    const empty = document.createElement("small");
    empty.className = "employee-select-search-empty";
    empty.textContent = "No employees match your search.";
    empty.hidden = true;
    menu.append(search, options, empty);
    select.before(picker);
    picker.append(trigger, menu, select);
    select.classList.add("employee-select-native");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");

    const closeMenu = () => {
      menu.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
    };
    const syncSelection = () => {
      const selectedOption = select.selectedOptions[0];
      trigger.textContent = selectedOption?.textContent || "Select employee";
      options.querySelectorAll("[role='option']").forEach((option) => {
        option.setAttribute("aria-selected", String(option.dataset.value === select.value));
      });
    };
    const renderOptions = () => {
      options.replaceChildren();
      [...select.options].forEach((option) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "employee-select-option";
        item.setAttribute("role", "option");
        item.dataset.value = option.value;
        item.textContent = option.textContent;
        item.disabled = option.disabled;
        item.setAttribute("aria-selected", String(option.selected));
        options.append(item);
      });
      syncSelection();
    };
    const syncDisabled = () => {
      trigger.disabled = select.disabled;
      picker.classList.toggle("is-disabled", select.disabled);
    };
    renderOptions();
    syncDisabled();
    trigger.addEventListener("click", () => {
      const opening = menu.hidden;
      menu.hidden = !opening;
      trigger.setAttribute("aria-expanded", String(opening));
      if (opening) {
        search.value = "";
        renderOptions();
        search.focus();
      }
    });
    search.addEventListener("input", () => {
      const query = search.value.trim().toLocaleLowerCase();
      let matches = 0;
      options.querySelectorAll("[role='option']").forEach((item) => {
        const isMatch = !query || item.textContent.toLocaleLowerCase().includes(query);
        item.hidden = !isMatch;
        if (isMatch) matches += 1;
      });
      empty.hidden = !query || matches > 0;
    });
    options.addEventListener("click", (event) => {
      const item = event.target.closest("[role='option']");
      if (!item || item.disabled) return;
      select.value = item.dataset.value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      syncSelection();
      closeMenu();
      trigger.focus();
    });
    select.addEventListener("change", syncSelection);
    select.addEventListener("invalid", (event) => {
      event.preventDefault();
      menu.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      search.focus();
    });
    picker.addEventListener("keydown", (event) => {
      if (event.key !== "Escape" || menu.hidden) return;
      closeMenu();
      trigger.focus();
    });
    document.addEventListener("click", (event) => {
      if (!picker.contains(event.target)) closeMenu();
    });
    const observer = new MutationObserver(() => {
      renderOptions();
      syncDisabled();
    });
    observer.observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    select.form?.addEventListener("reset", () => window.setTimeout(syncSelection));
  }

  function titleFor(key) {
    if (key === "profile") return "My Profile";
    return navigation.find(([candidate]) => candidate === key)?.[1] || "Dashboard";
  }

  function subtitleFor(key) {
    if (key === "dashboard") return isLocalAdministratorDemo()
      ? "Demo operational overview"
      : "Live operational overview";
    if (key === "profile") return "Manage your account and appearance";
    if (key === "audit-trail") return "Review administrative and security activity";
    if (moduleTabs[key]) return `Manage LOCTIV ${titleFor(key).toLowerCase()}`;
    return "Configure LOCTIV system settings";
  }

  function pageHeaderView(key) {
    const icon = navigation.find(([candidate]) => candidate === key)?.[2]
      || '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/></svg>';
    return `
      <section class="page-header">
        <span class="module-header-icon" aria-hidden="true">${icon}</span>
        <div>
          <span class="page-eyebrow">Operations Dashboard</span>
          <h1>${escapeHtml(titleFor(key))}</h1>
          <p class="muted">${escapeHtml(subtitleFor(key))}</p>
        </div>
        ${!moduleTabs[key] && key !== "dashboard" && key !== "audit-trail" && key !== "profile" && key !== "devices" && key !== "settings" ? `<button id="export-logs" class="button export-logs-button" type="button" aria-label="Export ${escapeHtml(titleFor(key))} records" title="Export ${escapeHtml(titleFor(key))} records"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg>Export Logs</button>` : ""}
      </section>
    `;
  }

  const moduleTabs = {
    analytics: [
      ["usage", "Website Usage", ["Date from", "Date to"], "Usage records"]
    ],
    schedules: [
      ["shift-schedule", "Shift Schedule", ["Schedule"], "Weekly shift charts"],
      ["templates", "Schedule Templates", ["Schedule name"], "Reusable schedule templates"],
      ["create", "Create Schedule", ["Schedule name", "Shift"], "Create a schedule template"],
      ["history", "Schedule History / Logs", ["Date range", "Employee"], "Previous assignments and schedule changes"]
    ],
    blocking: [
      ["assign", "Website Schedule", ["Employee", "Template"], "Website schedules"],
      ["templates", "Blocked Templates", ["Template name"], "Website templates"]
    ],
    "assign-device": [
      ["assignments", "Active Assignments", ["Search", "Status"], "Active assignments"],
      ["history", "Assignment History", ["Date range"], "Assignment history"],
      ["registration-requests", "Device Registration Requests", ["Registration code", "Status"], "Device registration requests"]
    ],
    employees: [
      ["directory", "Employees", ["Search employees"], "Employee records"]
    ],
    devices: [
      ["directory", "Device Inventory", ["Search devices", "Availability"], "Company device inventory"]
    ],
    tickets: [
      ["open", "Open Tickets", [], "Open tickets"],
      ["all", "Ticket Records", [], "Ticket records"],
      ["categories", "Categories", [], "Manage ticket categories"],
      ["priorities", "Priority", [], "Manage ticket priorities"]
    ],
    settings: [
      ["general", "General", ["Company name", "Time zone", "Auto sync"], "General settings"],
      ["account-security", "Account Security", ["Email", "Password"], "Administrator account security"],
      ["schedule-policy", "Schedule Policy", ["Night-shift policy"], "Night-shift policy settings"],
      ["roles", "Roles & Access", ["Role", "Permission"], "Role permissions"],
      ["notifications", "Notifications", ["Ticket", "Device", "Employee", "Overtime", "Alerts"], "Notification preferences"],
      ["appearance", "Appearance", ["Theme mode"], "Brand appearance"],
      ["privacy", "Privacy & Data", ["Browser monitoring", "Incognito policy"], "Privacy settings"],
      ["retention", "Retention", ["Ticket retention", "Assignment retention"], "Retention settings"],
      ["overtime", "Overtime", ["Overtime threshold", "Extended threshold"], "Overtime settings"]
    ]
  };

  function ticketOperationsView(scope) {
    const showOpen = scope === "open";
    return `
      <section class="ticket-operations" data-ticket-scope="${scope}">
        <header class="panel-heading ticket-operations-heading">
          <div><h2>${showOpen ? "Open Tickets" : "Ticket Records"}</h2><p class="muted">${showOpen ? "Review and manage active employee concerns." : "Search ticket history and manage current tickets."}</p></div>
        </header>
        <form class="ticket-operations-filters">
          <label class="filter-field"><span class="sr-only">Search</span><span class="ticket-search-input-wrap"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg><input type="search" data-ticket-search placeholder="Ticket, subject, or employee"></span></label>
          <label class="filter-field"><span class="sr-only">Status</span><select data-ticket-status><option value="">All statuses</option><option value="open">New</option><option value="in_progress">In Progress</option><option value="waiting">Pending</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label>
          <label class="filter-field"><span class="sr-only">Category</span><select data-ticket-category-filter><option value="">All categories</option></select></label>
          <label class="filter-field"><span class="sr-only">Priority</span><select data-ticket-priority-filter><option value="">All priorities</option></select></label>
          <details class="ticket-date-range-field">
            <summary><span class="ticket-date-range-label sr-only">Date Range</span><span class="ticket-date-range-trigger"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="16" rx="2"></rect><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17"></path></svg><span data-ticket-date-range-label>Select date range</span></span></summary>
            <div class="ticket-date-range-popover">
              <div class="ticket-date-range-inputs">
                <label class="filter-field"><span>Start Date (From)</span><input type="date" data-ticket-date-from></label>
                <label class="filter-field"><span>End Date (To)</span><input type="date" data-ticket-date-to></label>
              </div>
              <p class="ticket-date-range-error" data-ticket-date-error role="alert" hidden>Start date cannot be later than end date.</p>
              <button class="button secondary-button ticket-date-range-clear" type="button" data-ticket-date-clear>Clear date range</button>
            </div>
          </details>
        </form>
        <p class="ticket-operations-message" data-ticket-message aria-live="polite">Loading tickets…</p>
        <div class="ticket-operations-table-wrap"><table class="ticket-operations-table">
          <thead><tr><th>Ticket ID</th><th>Subject</th><th>Employee</th><th>Category</th><th>Priority</th><th>Status</th><th>Assigned To</th><th>Date</th><th>Actions</th></tr></thead>
          <tbody data-ticket-rows><tr><td colspan="9">Loading tickets…</td></tr></tbody>
        </table></div>
        <dialog class="ticket-action-category-dialog" data-ticket-category-dialog aria-label="Change ticket category">
          <form data-ticket-category-form>
            <header><div><h2>Change Category</h2><p class="muted" data-ticket-category-subtitle></p></div><button class="schedule-dialog-close" type="button" data-ticket-category-cancel aria-label="Close">×</button></header>
            <label class="filter-field"><span>Category</span><select name="category_id" data-ticket-category-select required></select></label>
            <p class="ticket-action-category-message" data-ticket-category-message aria-live="polite"></p>
            <footer><button class="button secondary-button" type="button" data-ticket-category-cancel>Cancel</button><button class="button module-primary" type="submit" data-ticket-category-save disabled>Save Changes</button></footer>
          </form>
        </dialog>
      </section>
    `;
  }

  function ticketDetailsPageView() {
    return `
      <section class="ticket-details-page" data-ticket-detail-page hidden aria-labelledby="ticket-detail-heading">
        <button class="button secondary-button ticket-back-button" type="button" data-ticket-back>← Back to Tickets</button>
        <header class="ticket-detail-header">
          <div class="ticket-detail-heading-copy">
            <p class="ticket-detail-id" data-ticket-detail-id></p>
            <h1 id="ticket-detail-heading" data-ticket-detail-subject>Loading ticket…</h1>
            <p class="ticket-detail-submitted">Submitted by <strong data-ticket-detail-employee></strong><span> · </span><time data-ticket-detail-created></time></p>
          </div>
          <div class="ticket-detail-badges">
            <span class="ticket-config-status ticket-status-pill" data-ticket-detail-status></span>
            <span class="ticket-priority-badge" data-ticket-detail-priority></span>
          </div>
        </header>
        <div class="ticket-detail-layout">
          <aside class="ticket-information-column">
            <section class="panel ticket-detail-card">
              <h2>Employee Information</h2>
              <dl class="ticket-detail-fields">
                <div><dt>Employee Name</dt><dd data-ticket-info-employee></dd></div>
                <div><dt>Employee ID</dt><dd data-ticket-info-employee-id></dd></div>
                <div><dt>Assigned Laptop</dt><dd data-ticket-info-laptop></dd></div>
                <div><dt>Device Registration Status</dt><dd data-ticket-info-device-status></dd></div>
              </dl>
            </section>
            <section class="panel ticket-detail-card">
              <h2>Ticket Information</h2>
              <dl class="ticket-detail-fields">
                <div><dt>Ticket ID</dt><dd data-ticket-info-number></dd></div>
                <div><dt>Subject</dt><dd data-ticket-info-subject></dd></div>
                <div class="ticket-detail-description-row"><dt>Description</dt><dd data-ticket-info-description></dd></div>
                <div><dt>Category</dt><dd data-ticket-info-category></dd></div>
                <div><dt>Priority</dt><dd data-ticket-info-priority></dd></div>
                <div><dt>Assigned To</dt><dd data-ticket-info-assigned></dd></div>
                <div><dt>Date Created</dt><dd data-ticket-info-created></dd></div>
                <div><dt>Last Updated</dt><dd data-ticket-info-updated></dd></div>
              </dl>
            </section>
            <section class="panel ticket-detail-card">
              <h2>Ticket Management</h2>
              <form data-ticket-management-form>
                <label class="filter-field"><span>Status</span><select name="status" data-ticket-management-status><option value="open">New</option><option value="in_progress">In Progress</option><option value="waiting">Pending</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label>
                <label class="filter-field"><span>Priority</span><select name="priority_id" data-ticket-management-priority></select></label>
                <label class="filter-field"><span>Assigned IT Staff</span><output class="ticket-management-assignee" data-ticket-management-assignee>Unassigned</output></label>
                <p class="ticket-detail-management-message" data-ticket-management-message aria-live="polite"></p>
                <button class="button module-primary" type="submit" data-ticket-management-save>Update Ticket</button>
              </form>
            </section>
          </aside>
          <section class="panel ticket-conversation-page" aria-label="Ticket conversation">
            <header class="ticket-conversation-page-heading">
              <div><h2>Conversation</h2><p class="muted">Messages between the employee and LOCTIV support.</p></div>
              <span class="ticket-conversation-refresh-state" data-ticket-refresh-state>Updates automatically</span>
            </header>
            <div class="ticket-conversation-timeline" data-ticket-detail-conversation aria-live="polite">Loading conversation…</div>
            <form class="ticket-reply-composer" data-ticket-reply-form>
              <label class="sr-only" for="ticket-reply-input">Write a reply</label>
              <textarea id="ticket-reply-input" name="body" maxlength="4000" rows="3" placeholder="Write a reply…"></textarea>
              <div class="ticket-reply-composer-footer">
                <div class="ticket-reply-attachment-control">
                  <label class="button secondary-button" for="ticket-reply-attachment">Attach File</label>
                  <input id="ticket-reply-attachment" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" data-ticket-attachment>
                  <span data-ticket-attachment-name>No file selected</span>
                </div>
                <button class="button module-primary" type="submit" data-ticket-reply-submit disabled>Send Reply</button>
              </div>
              <p class="ticket-reply-message" data-ticket-reply-message aria-live="polite"></p>
            </form>
          </section>
        </div>
      </section>
    `;
  }

  const ticketConfigurationPermissionDefinitions = [
    { key: "tickets.categories.view", label: "View Categories", description: "View ticket category settings." },
    { key: "tickets.categories.create", label: "Create Category", description: "Add ticket categories." },
    { key: "tickets.categories.edit", label: "Edit Category", description: "Update category names and descriptions." },
    { key: "tickets.categories.deactivate", label: "Deactivate Category", description: "Deactivate categories while retaining ticket history." },
    { key: "tickets.priorities.view", label: "View Priorities", description: "View ticket priority settings." },
    { key: "tickets.priorities.create", label: "Create Priority", description: "Add ticket priorities." },
    { key: "tickets.priorities.edit", label: "Edit Priority", description: "Update priority details, colors, and display order." },
    { key: "tickets.priorities.deactivate", label: "Deactivate Priority", description: "Deactivate priorities while retaining ticket history." },
    { key: "tickets.priorities.delete", label: "Delete Priority", description: "Delete unused priorities that are not referenced by tickets or categories." }
  ];

  function ticketConfigurationPermissionSettingsView() {
    return `
      <section class="ticket-permission-settings" aria-labelledby="ticket-permission-heading">
        <header class="panel-heading"><div><h2 id="ticket-permission-heading">Ticket Configuration Permissions</h2><p class="muted">Administrators always have full access. Configure these permissions for IT Staff.</p></div></header>
        <label class="filter-field ticket-permission-role"><span>Role</span><select id="ticket-config-permission-role"><option value="it_staff">IT Staff</option></select></label>
        <div class="laptop-permission-list">
          ${ticketConfigurationPermissionDefinitions.map(({ key, label, description }) => `
            <label class="laptop-permission-row">
              <span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(description)}</small></span>
              <span class="shift-switch"><input type="checkbox" data-ticket-config-permission="${escapeHtml(key)}" disabled><span></span></span>
            </label>
          `).join("")}
        </div>
        <p id="ticket-config-permission-message" class="schedule-templates-message" aria-live="polite">Loading ticket configuration permissions…</p>
      </section>
    `;
  }

  function ticketConfigurationView() {
    return `
      <section class="ticket-configuration" aria-label="Ticket categories and priorities">
        <article class="ticket-config-card" data-ticket-config-section="categories" hidden>
          <header class="panel-heading">
            <div><h2>Ticket Categories</h2><p class="muted">Manage categories available on new tickets. Deactivation preserves existing ticket history.</p></div>
            <button class="button module-primary" type="button" data-category-open-create hidden>Create Category</button>
          </header>
          <dialog class="ticket-category-create-dialog" data-category-dialog aria-labelledby="ticket-category-dialog-title">
            <form class="ticket-category-form" data-category-form novalidate>
              <header class="ticket-category-form-header">
                <div><h2 id="ticket-category-dialog-title">Create Category</h2><p>Organize employee support requests and choose which priorities are available.</p></div>
                <button class="schedule-dialog-close" type="button" data-category-dialog-close aria-label="Close">×</button>
              </header>
              <input type="hidden" name="id">
              <section class="ticket-category-form-section" aria-labelledby="ticket-category-details-heading">
                <div class="ticket-category-section-heading"><h3 id="ticket-category-details-heading">Category Details</h3><p>Name, description, and availability.</p></div>
                <div class="ticket-category-details-fields">
                  <label class="filter-field"><span>Category Name</span><input name="name" maxlength="80" placeholder="e.g. Account and Login" required></label>
                  <label class="filter-field"><span>Status</span><select name="is_active"><option value="true">Active</option><option value="false">Inactive</option></select></label>
                  <label class="filter-field ticket-category-description-field"><span>Description <small>Optional</small></span><textarea name="description" rows="2" maxlength="500" placeholder="Briefly describe the requests in this category"></textarea></label>
                </div>
              </section>
              <section class="ticket-category-form-section ticket-category-priority-section" aria-labelledby="ticket-category-priority-heading">
                <div class="ticket-category-section-heading"><h3 id="ticket-category-priority-heading">Priority Configuration</h3><p>Choose the default and other priorities employees can select.</p></div>
                <label class="filter-field ticket-category-default-field"><span>Default Priority</span><select name="default_priority_id" data-category-default-priority required></select></label>
                <fieldset class="ticket-category-priority-picker" data-category-priorities aria-describedby="category-priority-help">
                  <legend>Available Priorities</legend>
                  <div class="ticket-category-priority-options" data-category-priority-options></div>
                  <small id="category-priority-help">The default priority must also be selected. Existing ticket priorities will not change.</small>
                </fieldset>
              </section>
              <p class="ticket-category-form-message" data-category-form-message aria-live="assertive" role="alert" hidden><img src="./assets/images/remove.png" alt="" aria-hidden="true"><span data-error-text></span></p>
              <footer class="ticket-category-dialog-actions">
                <button class="button secondary-button" type="button" data-category-cancel>Cancel</button>
                <button class="button module-primary" type="submit" data-category-save>Create Category</button>
              </footer>
            </form>
          </dialog>
          <p class="ticket-config-message" data-category-message aria-live="polite">Loading categories…</p>
          <div class="ticket-config-table-wrap ticket-config-category-table-wrap"><table class="ticket-config-table ticket-category-table"><thead><tr><th>Category</th><th>Description</th><th>Default Priority</th><th>Available Priorities</th><th>Status</th><th>Actions</th></tr></thead><tbody data-category-rows></tbody></table></div>
        </article>
        <article class="ticket-config-card" data-ticket-config-section="priorities" hidden>
          <header class="panel-heading ticket-priority-heading">
            <div><h2>Priority Types</h2><p class="muted">Configure ticket priority labels, display colors, and ordering.</p></div>
            <button class="button module-primary ticket-priority-add-button" type="button" data-priority-open-create><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add Priority</button>
          </header>
          <dialog class="ticket-category-create-dialog ticket-priority-dialog" data-priority-dialog aria-labelledby="ticket-priority-dialog-title">
          <form class="ticket-config-create-form ticket-priority-create-form" data-priority-form>
            <header><h2 id="ticket-priority-dialog-title">Add Priority</h2><button class="schedule-dialog-close" type="button" data-priority-dialog-close aria-label="Close">×</button></header>
            <input type="hidden" name="id">
            <label class="filter-field"><span>Priority Name</span><input name="name" maxlength="40" required></label>
            <label class="filter-field"><span>Description (optional)</span><input name="description" maxlength="500"></label>
            <label class="filter-field"><span>Display Color</span><span class="ticket-priority-color-control"><input name="display_color" type="color" value="#3B82F6" required><output data-priority-color-value>#3B82F6</output></span></label>
            <label class="filter-field"><span>Display Order</span><input name="display_order" type="number" min="1" max="999" step="1" value="1" required></label>
            <label class="filter-field"><span>Status</span><select name="is_active"><option value="true">Active</option><option value="false">Inactive</option></select></label>
            <p class="ticket-priority-form-message" data-priority-form-message aria-live="assertive" role="alert" hidden><img src="./assets/images/remove.png" alt="" aria-hidden="true"><span data-error-text></span></p>
            <footer class="ticket-priority-dialog-actions">
              <button class="button secondary-button" type="button" data-priority-cancel>Cancel</button>
              <button class="button module-primary" type="submit" data-priority-save>Add Priority</button>
            </footer>
          </form>
          </dialog>
          <p class="ticket-config-message" data-priority-message aria-live="polite">Loading priorities…</p>
          <div class="ticket-config-table-wrap"><table class="ticket-config-table ticket-priority-table"><thead><tr><th>Priority</th><th>Description</th><th>Color</th><th>Order</th><th>Status</th><th>Actions</th></tr></thead><tbody data-priority-rows></tbody></table></div>
        </article>
        <p class="ticket-config-access-message" data-ticket-config-access-message hidden></p>
      </section>
    `;
  }

  const auditLocationRoutes = {
    Authentication: ["audit-trail"],
    "Employee Management": ["employees", "directory"],
    "Device Management": ["devices", "directory"],
    Laptops: ["devices", "directory"],
    "Device Assignment": ["assign-device", "assignments"],
    "Device Registration": ["assign-device", "registration-requests"],
    "Device Registration Requests": ["assign-device", "registration-requests"],
    "Shift Schedule": ["schedules", "shift-schedule"],
    "Schedule Templates": ["schedules", "templates"],
    "Website Blocking": ["blocking", "assign"],
    "Website Blocking Templates": ["blocking", "templates"],
    "Website Verification": ["assign-device", "registration-requests"],
    "Employee Requests": ["employees", "directory"],
    "Ticket Management": ["tickets", "all"],
    "System Settings": ["settings", "general"]
  };

  function getAuditLocation(moduleName, details) {
    let routeAndTab = auditLocationRoutes[moduleName];
    const navigationModule = navigation.find(([, label]) => label === moduleName);
    if (!routeAndTab && navigationModule) {
      const route = navigationModule[0];
      const detailTab = details?.location_tab || details?.tab;
      const tabId = moduleTabs[route]?.find(([id, label]) => label === detailTab || id === detailTab)?.[0];
      const currentTab = route === location.hash.slice(1)
        ? document.querySelector(".module-tab.active")?.dataset.tab
        : null;
      routeAndTab = [route, tabId || currentTab];
    }
    if (moduleName === "Report Exports") {
      const currentRoute = String(location.hash.slice(1) || "");
      const requestedRoute = details?.module;
      const route = navigation.some(([key]) => key === requestedRoute)
        ? requestedRoute
        : navigation.some(([key]) => key === currentRoute) ? currentRoute : "audit-trail";
      const activeTab = route === currentRoute
        ? document.querySelector(".module-tab.active")?.dataset.tab
        : null;
      routeAndTab = [route, activeTab || moduleTabs[route]?.[0]?.[0]];
    }
    if (moduleName === "System Settings" && details?.tab) {
      const settingsTab = moduleTabs.settings.find(([, label]) => label === details.tab);
      if (settingsTab) routeAndTab = ["settings", settingsTab[0]];
    }
    if (!routeAndTab) {
      const currentRoute = String(location.hash.slice(1) || "");
      routeAndTab = navigation.some(([key]) => key === currentRoute)
        ? [currentRoute, document.querySelector(".module-tab.active")?.dataset.tab]
        : ["audit-trail"];
    }
    const [route, tabId] = routeAndTab;
    const module = navigation.find(([key]) => key === route)?.[1] || "Audit Trail";
    const tab = moduleTabs[route]?.find(([id]) => id === tabId)?.[1] || null;
    return { module, tab };
  }

  window.LOCTIV_GET_AUDIT_LOCATION = getAuditLocation;

  function removeInternalExportIds(records) {
    return records.map((record) => Object.fromEntries(
      Object.entries(record).filter(([field]) =>
        field !== "id" && (!field.endsWith("_id") || field === "device_id")
      )
    ));
  }

  const demoAnalyticsEmployees = [
    { id: "demo-analytics-employee-001", name: "Alex Morgan", status: "Working" },
    { id: "demo-analytics-employee-002", name: "Jamie Lee", status: "Lunch Break" },
    { id: "demo-analytics-employee-003", name: "Taylor Kim", status: "Clocked Out" },
    { id: "demo-analytics-employee-004", name: "Jordan Reyes", status: "Off Duty" }
  ];

  function createDemoAnalyticsUsageRows(endDate) {
    const domains = ["docs.google.com", "youtube.com", "slack.com", "github.com", "figma.com", "notion.so"];
    const rows = [];
    for (let daysAgo = 0; daysAgo < 30; daysAgo += 1) {
      const date = new Date(endDate);
      date.setUTCDate(date.getUTCDate() - daysAgo);
      demoAnalyticsEmployees.forEach((employee, employeeIndex) => {
        const visits = 2 + ((daysAgo + employeeIndex) % 3);
        for (let visit = 0; visit < visits; visit += 1) {
          const domainIndex = (daysAgo * 2 + employeeIndex + visit) % domains.length;
          const manilaTime = new Date(Date.UTC(
            date.getUTCFullYear(),
            date.getUTCMonth(),
            date.getUTCDate(),
            9 + ((employeeIndex * 2 + visit * 3) % 9),
            (daysAgo * 7 + visit * 13) % 60
          ));
          rows.push({
            employee_id: employee.id,
            domain: domains[domainIndex],
            visited_at: new Date(manilaTime.getTime() - 8 * 60 * 60 * 1000).toISOString(),
            duration_seconds: 90 + ((daysAgo * 43 + employeeIndex * 67 + visit * 121) % 1100),
            data_bytes: 42000 + ((daysAgo * 15031 + employeeIndex * 29117 + visit * 41803) % 1300000),
            blocked: visit === 0 && (daysAgo + employeeIndex) % 7 === 0
          });
        }
      });
    }
    return rows;
  }

  async function collectModuleExportRecords(key) {
    if (key === "analytics" && !window.LOCTIV_SUPABASE.isConfigured()) {
      const dateParts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "numeric",
        day: "numeric"
      }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
      const endDate = new Date(Date.UTC(
        Number(dateParts.year),
        Number(dateParts.month) - 1,
        Number(dateParts.day)
      ));
      const employeesById = new Map(demoAnalyticsEmployees.map((employee) => [employee.id, employee]));
      return createDemoAnalyticsUsageRows(endDate).map((usage) => ({
        employee_name: employeesById.get(usage.employee_id)?.name || "Unknown employee",
        domain: usage.domain,
        visited_at: usage.visited_at,
        duration_seconds: usage.duration_seconds,
        data_bytes: usage.data_bytes,
        blocked: usage.blocked
      }));
    }

    if (key === "employees") {
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        return readDemoEmployees().map((employee) => ({
          employee_number: employee.employee_number || "",
          full_name: employee.name || "",
          email: employee.email || "",
          department: employee.department || "",
          position: employee.position || "",
          status: employee.status || "active"
        }));
      }
      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error("Sign in with a Supabase administrator account to export employee records.");
      const employees = await window.LOCTIV_SUPABASE.query("employees", {
        select: "id,profile_id,employee_number,department,position,status,created_at",
        order: "employee_number.asc"
      }, session);
      const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
      const profiles = profileIds.length
        ? await window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,full_name,email",
          id: `in.(${profileIds.join(",")})`
        }, session)
        : [];
      const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
      return employees.map((employee) => ({
        employee_number: employee.employee_number || "",
        full_name: profilesById.get(employee.profile_id)?.full_name || "",
        email: profilesById.get(employee.profile_id)?.email || "",
        department: employee.department || "",
        position: employee.position || "",
        status: employee.status || "",
        created_at: employee.created_at || ""
      }));
    }

    if (key === "schedules") {
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        const templates = getDemoScheduleTemplates();
        const employeesById = new Map(readDemoEmployees().map((employee) => [employee.id, employee]));
        const templatesById = new Map(templates.map((template) => [template.id, template]));
        const templateRecords = templates.flatMap((template) =>
          getDemoTemplateRules(template.id).map((rule) => ({
            record_type: "Schedule template rule",
            schedule_name: template.name,
            schedule_status: template.status || "active",
            employee_number: "",
            employee_name: "",
            schedule_date: "",
            weekday: rule.weekday,
            enabled: rule.enabled,
            start_time: rule.start_time || "",
            end_time: rule.end_time || "",
            overnight: rule.overnight,
            lunch_start: rule.lunch_start || "",
            lunch_end: rule.lunch_end || "",
            remark: ""
          }))
        );
        const assignmentRecords = readDemoScheduleAssignments().map((assignment) => {
          const employee = employeesById.get(assignment.employee_id);
          const template = templatesById.get(assignment.template_schedule_id);
          return {
            record_type: "Employee schedule assignment",
            schedule_name: template?.name || "",
            schedule_status: template?.status || "",
            employee_number: employee?.employee_number || "",
            employee_name: employee?.name || "",
            schedule_date: assignment.schedule_date || "",
            weekday: "",
            enabled: "",
            start_time: "",
            end_time: "",
            overnight: "",
            lunch_start: "",
            lunch_end: "",
            remark: assignment.remark || ""
          };
        });
        return [...templateRecords, ...assignmentRecords];
      }
      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error("Sign in with a Supabase administrator account to export schedule records.");
      const [schedules, assignments] = await Promise.all([
        window.LOCTIV_SUPABASE.query("schedules", {
          select: "id,name,employee_id,status,timezone,grace_minutes,overtime_threshold_minutes,created_at,updated_at",
          order: "name.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("employee_daily_schedule_assignments", {
          select: "employee_id,schedule_date,template_schedule_id,remark,updated_at",
          order: "schedule_date.asc"
        }, session)
      ]);
      const scheduleIds = [...new Set(schedules.map((schedule) => schedule.id))];
      const employeeIds = [...new Set([
        ...schedules.map((schedule) => schedule.employee_id),
        ...assignments.map((assignment) => assignment.employee_id)
      ].filter(Boolean))];
      const [rules, employees] = await Promise.all([
        scheduleIds.length
          ? window.LOCTIV_SUPABASE.query("daily_schedule_rules", {
            select: "schedule_id,weekday,enabled,start_time,end_time,overnight,lunch_start,lunch_end",
            schedule_id: `in.(${scheduleIds.join(",")})`,
            order: "weekday.asc"
          }, session)
          : [],
        employeeIds.length
          ? window.LOCTIV_SUPABASE.query("employees", {
            select: "id,employee_number,profile_id",
            id: `in.(${employeeIds.join(",")})`
          }, session)
          : []
      ]);
      const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
      const profiles = profileIds.length
        ? await window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,full_name,email",
          id: `in.(${profileIds.join(",")})`
        }, session)
        : [];
      const schedulesById = new Map(schedules.map((schedule) => [schedule.id, schedule]));
      const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
      const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
      return [
        ...rules.map((rule) => {
          const schedule = schedulesById.get(rule.schedule_id);
          return {
            record_type: "Schedule template rule",
            schedule_name: schedule?.name || "",
            schedule_status: schedule?.status || "",
            employee_number: "",
            employee_name: "",
            schedule_date: "",
            weekday: rule.weekday,
            enabled: rule.enabled,
            start_time: rule.start_time || "",
            end_time: rule.end_time || "",
            overnight: rule.overnight,
            lunch_start: rule.lunch_start || "",
            lunch_end: rule.lunch_end || "",
            remark: ""
          };
        }),
        ...assignments.map((assignment) => {
          const employee = employeesById.get(assignment.employee_id);
          const profile = profilesById.get(employee?.profile_id);
          const schedule = schedulesById.get(assignment.template_schedule_id);
          return {
            record_type: "Employee schedule assignment",
            schedule_name: schedule?.name || "",
            schedule_status: schedule?.status || "",
            employee_number: employee?.employee_number || "",
            employee_name: profile?.full_name || profile?.email || "",
            schedule_date: assignment.schedule_date,
            weekday: "",
            enabled: "",
            start_time: "",
            end_time: "",
            overnight: "",
            lunch_start: "",
            lunch_end: "",
            remark: assignment.remark || ""
          };
        })
      ];
    }

    if (key === "devices" && !window.LOCTIV_SUPABASE.isConfigured()) {
      return readDemoDevices().filter((device) => !device.archived_at).map((device) => ({
        asset_id: device.asset_id || "",
        device_type: device.device_type || "laptop",
        brand: device.brand || "",
        model: device.model || "",
        specifications: device.specifications || "",
        serial_number: device.serial_number || "",
        availability: device.availability || "available",
        device_id: device.device_id || ""
      }));
    }

    if (!window.LOCTIV_SUPABASE.isConfigured()) return [];
    const session = await window.LOCTIV_SUPABASE.getSession();
    if (!session) throw new Error(`Sign in with a Supabase administrator account to export ${titleFor(key).toLowerCase()} records.`);

    if (key === "analytics") {
      const usage = await window.LOCTIV_SUPABASE.query("website_usage_logs", {
        select: "id,employee_id,device_id,domain,normalized_domain,visited_at,duration_seconds,blocked",
        order: "visited_at.desc"
      }, session);
      return usage;
    }

    if (key === "assign-device") {
      const [assignments, employees, devices] = await Promise.all([
        window.LOCTIV_SUPABASE.query("employee_device_assignments", {
          select: "id,employee_id,device_id,status,assigned_at,ended_at,assigned_by",
          order: "assigned_at.desc"
        }, session),
        window.LOCTIV_SUPABASE.query("employees", {
          select: "id,profile_id,employee_number",
          order: "employee_number.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("devices", {
          select: "id,name,model,serial_number,device_id",
          order: "name.asc"
        }, session)
      ]);
      const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
      const profiles = profileIds.length
        ? await window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,full_name,email",
          id: `in.(${profileIds.join(",")})`
        }, session)
        : [];
      const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
      const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
      const devicesById = new Map(devices.map((device) => [device.id, device]));
      return assignments.map((assignment) => {
        const employee = employeesById.get(assignment.employee_id);
        const device = devicesById.get(assignment.device_id);
        const profile = profilesById.get(employee?.profile_id);
        return {
          assignment_id: assignment.id,
          employee_number: employee?.employee_number || "",
          employee_name: profile?.full_name || profile?.email || "",
          device_name: device?.name || "",
          device_model: device?.model || "",
          serial_number: device?.serial_number || "",
          device_id: device?.device_id || "",
          status: assignment.status,
          assigned_at: assignment.assigned_at,
          ended_at: assignment.ended_at || ""
        };
      });
    }

    if (key === "devices") {
      const [devices, approvals] = await Promise.all([
        window.LOCTIV_SUPABASE.query("devices", {
          select: "id,name,model,device_type,serial_number,device_id,authorization_status,online_status,last_heartbeat_at,verified_at,created_at",
          archived_at: "is.null",
          order: "created_at.desc"
        }, session),
        window.LOCTIV_SUPABASE.query("device_approval_requests", {
          select: "id,device_id,status,created_at,resolved_at",
          order: "created_at.desc"
        }, session)
      ]);
      return [
        ...devices.map((device) => ({ record_type: "Device", ...device })),
        ...approvals.map((approval) => ({ record_type: "Device approval request", ...approval }))
      ];
    }

    if (key === "tickets") {
      const [tickets, categories, employees] = await Promise.all([
        window.LOCTIV_SUPABASE.query("tickets", {
          select: "id,employee_id,category_id,category_name_snapshot,subject,description,priority,priority_id,priority_name_snapshot,status,assigned_to,created_at,updated_at",
          order: "created_at.desc"
        }, session),
        window.LOCTIV_SUPABASE.query("ticket_categories", {
          select: "id,name,is_active,default_priority_id",
          order: "name.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("employees", {
          select: "id,profile_id,employee_number",
          order: "employee_number.asc"
        }, session)
      ]);
      const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
      const profiles = profileIds.length
        ? await window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,full_name,email",
          id: `in.(${profileIds.join(",")})`
        }, session)
        : [];
      const categoriesById = new Map(categories.map((category) => [category.id, category]));
      const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
      const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
      return tickets.map((ticket) => {
        const employee = employeesById.get(ticket.employee_id);
        const profile = profilesById.get(employee?.profile_id);
        return {
          ...ticket,
          employee_number: employee?.employee_number || "",
          employee_name: profile?.full_name || profile?.email || "",
          category: ticket.category_name_snapshot || categoriesById.get(ticket.category_id)?.name || "",
          priority_name: ticket.priority_name_snapshot || ticket.priority
        };
      });
    }

    if (key === "settings") {
      const [settings, permissions] = await Promise.all([
        window.LOCTIV_SUPABASE.query("system_settings", {
          select: "key,value,updated_at",
          order: "key.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("role_permissions", {
          select: "role,permission",
          order: "role.asc"
        }, session)
      ]);
      return [
        ...settings.map((setting) => ({ record_type: "System setting", ...setting })),
        ...permissions.map((permission) => ({ record_type: "Role permission", ...permission }))
      ];
    }

    return [];
  }

  function employeeWorkSessionStatus(workSession) {
    if (!workSession) return "Off Duty";
    if (workSession.clock_out_at || ["clocked_out", "terminated"].includes(String(workSession.status).toLowerCase())) {
      return "Clocked Out";
    }
    return ({
      working: "Working",
      idle: "Idle",
      lunch: "Lunch Break",
      overtime: "Overtime",
      extended: "Extended Session"
    })[String(workSession.status || "").toLowerCase()] || "Off Duty";
  }

  async function loadEmployeeMonitoringStatusRows() {
    const session = await window.LOCTIV_SUPABASE.getSession();
    if (!session) throw new Error("Sign in with a Supabase administrator account to load employee statuses.");
    await window.LOCTIV_SUPABASE.rpc("reconcile_stale_device_connections", {}, session);
    const [employees, sessions, assignments] = await Promise.all([
      window.LOCTIV_SUPABASE.query("employees", {
        select: "id,profile_id,employee_number"
      }, session),
      window.LOCTIV_SUPABASE.query("work_sessions", {
        select: "employee_id,status,clock_in_at,clock_out_at,updated_at,created_at",
        order: "updated_at.desc"
      }, session),
      window.LOCTIV_SUPABASE.query("employee_device_assignments", {
        select: "employee_id,device_id,status",
        status: "eq.active"
      }, session)
    ]);
    const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
    const activeDeviceIds = [...new Set(assignments.map((assignment) => assignment.device_id).filter(Boolean))];
    const [profiles, devices, heartbeats] = await Promise.all([
      profileIds.length ? window.LOCTIV_SUPABASE.query("profiles", {
        select: "id,full_name,email",
        id: `in.(${profileIds.join(",")})`
      }, session) : [],
      activeDeviceIds.length ? window.LOCTIV_SUPABASE.query("devices", {
        select: "id,authorization_status,last_heartbeat_at",
        id: `in.(${activeDeviceIds.join(",")})`
      }, session) : [],
      activeDeviceIds.length ? window.LOCTIV_SUPABASE.query("heartbeat_logs", {
        select: "device_id,received_at",
        device_id: `in.(${activeDeviceIds.join(",")})`,
        received_at: `gte.${new Date(Date.now() - 2 * 60 * 1000).toISOString()}`,
        order: "received_at.desc"
      }, session) : []
    ]);
    const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
    const devicesById = new Map(devices.map((device) => [device.id, device]));
    const latestHeartbeatByDevice = new Map();
    heartbeats.forEach((heartbeat) => {
      if (!latestHeartbeatByDevice.has(heartbeat.device_id)) {
        latestHeartbeatByDevice.set(heartbeat.device_id, heartbeat.received_at);
      }
    });
    const latestStatusByEmployee = new Map();
    [...sessions].sort((left, right) =>
      Date.parse(right.updated_at || right.clock_in_at || right.created_at || "")
        - Date.parse(left.updated_at || left.clock_in_at || left.created_at || "")
    ).forEach((workSession) => {
      if (!latestStatusByEmployee.has(workSession.employee_id)) {
        latestStatusByEmployee.set(workSession.employee_id, workSession);
      }
    });
    const assignmentByEmployee = new Map(assignments.map((assignment) => [assignment.employee_id, assignment]));
    const now = Date.now();
    const employeeName = (employee) => {
      const profile = profilesById.get(employee.profile_id);
      return profile?.full_name || profile?.email || employee.employee_number || "Unnamed employee";
    };
    const workSessionRows = employees.map((employee) => ({
      employee_id: employee.id,
      employee_name: employeeName(employee),
      status: employeeWorkSessionStatus(latestStatusByEmployee.get(employee.id))
    }));
    const connectionRows = employees.map((employee) => {
      const assignment = assignmentByEmployee.get(employee.id);
      const device = assignment ? devicesById.get(assignment.device_id) : null;
      const heartbeatAt = latestHeartbeatByDevice.get(device?.id) || device?.last_heartbeat_at;
      const heartbeatTime = Date.parse(heartbeatAt || "");
      const registered = Boolean(assignment && device?.authorization_status === "approved");
      const connected = registered && Number.isFinite(heartbeatTime) && now - heartbeatTime <= 2 * 60 * 1000;
      return {
        employee_id: employee.id,
        employee_name: employeeName(employee),
        status: !registered ? "Unregistered" : connected ? "Connected" : "Disconnected"
      };
    });
    return { workSessionRows, connectionRows };
  }

  function initializeEmployeeDirectory() {
    const body = document.querySelector("#employee-directory-body");
    const addButton = document.querySelector("#employee-add-button");
    const dialog = document.querySelector("#employee-edit-dialog");
    if (!body || !addButton || !dialog) return;

    const searchInput = document.querySelector("#employee-search");
    const departmentFilter = document.querySelector("#employee-department-filter");
    const positionFilter = document.querySelector("#employee-position-filter");
    const connectionFilter = document.querySelector("#employee-connection-filter");
    const workSessionFilter = document.querySelector("#employee-work-session-filter");
    const numberInput = dialog.querySelector("#employee-edit-number");
    const nameInput = dialog.querySelector("#employee-edit-name");
    const emailInput = dialog.querySelector("#employee-edit-email");
    const departmentInputDialog = dialog.querySelector("#employee-edit-department");
    const positionInput = dialog.querySelector("#employee-edit-position");
    const phoneInput = dialog.querySelector("#employee-edit-phone");
    const passwordInput = dialog.querySelector("#employee-edit-password");
    const employeeConfirmPasswordInput = dialog.querySelector("#employee-edit-confirm-password");
    const passwordFields = dialog.querySelector("#employee-edit-password-fields");
    const generatePasswordButton = dialog.querySelector("#employee-edit-password-generate");
    const passwordToggle = dialog.querySelector("#employee-edit-password-toggle");
    const confirmPasswordToggle = dialog.querySelector("#employee-edit-confirm-toggle");
    const idInput = dialog.querySelector("#employee-edit-id");
    const form = dialog.querySelector("#employee-edit-form");
    const isLiveSupabase = window.LOCTIV_SUPABASE?.isConfigured() === true;
    let employees = isLiveSupabase ? [] : readDemoEmployees().map((employee, index) => ({
      ...employee,
      role: demoEmployeeRole(employee, index)
    }));
    let reservedEmployeeNumbers = new Set();
    const canCreateEmployees = hasSystemPermission("employees.create");
    const canEditEmployees = hasSystemPermission("employees.edit");
    const canDeleteEmployees = hasSystemPermission("employees.delete");
    const employeeDirectoryActorRole = authenticatedProfile?.role
      || (isLocalAdministratorDemo() ? sessionStorage.getItem("loctiv-demo-session") : null);
    const isEmployeeDirectorySelf = (employee) =>
      Boolean(
        authenticatedProfile?.id && employee?.profile_id === authenticatedProfile.id
        || !isLiveSupabase
          && sessionStorage.getItem("loctiv-demo-email")?.toLowerCase() === employee?.email?.toLowerCase()
      );
    const canEditEmployeeRecord = (employee) => {
      if (employeeDirectoryActorRole === "administrator") {
        if (isEmployeeDirectorySelf(employee)) {
          return employee?.role === "administrator" && canEditOwnProfile();
        }
        if (!canEditEmployees) return false;
        if (employee?.role === "administrator") return false;
        return ["employee", "it_staff"].includes(employee?.role);
      }
      if (employeeDirectoryActorRole === "it_staff" && isEmployeeDirectorySelf(employee)) {
        return canEditOwnProfile();
      }
      if (!canEditEmployees) return false;
      return employeeDirectoryActorRole === "it_staff"
        && employee?.role === "employee";
    };
    const employeeEditDenialMessage = (employee) => {
      if (isEmployeeDirectorySelf(employee)
        && employeeDirectoryActorRole === "administrator"
        && employee?.role === "administrator"
        && !canEditOwnProfile()) {
        return "Own Profile editing is disabled. Enable it in Roles & Access before editing your own record.";
      }
      if (employeeDirectoryActorRole === "administrator" && employee?.role === "administrator") {
        return "Co-Administrator accounts cannot be edited. Only the primary Administrator account can manage this account.";
      }
      if (isEmployeeDirectorySelf(employee) && employeeDirectoryActorRole === "it_staff") {
        return canEditOwnProfile()
          ? "Edit your own information from My Profile."
          : "Own Profile editing is disabled. Ask an administrator to enable it in Roles & Access.";
      }
      if (employeeDirectoryActorRole === "it_staff"
        && employee?.role !== "employee"
        && !isEmployeeDirectorySelf(employee)) {
        return "IT Staff accounts with Edit permission can edit Employee accounts only.";
      }
      return isEmployeeDirectorySelf(employee)
        ? "Edit your own information from My Profile."
        : "Your role or Employee Edit permission does not allow editing this account.";
    };
    const canResetEmployeePasswords = authenticatedProfile?.role === "administrator";
    const canUpdateEmployeeLoginEmail = (employee) => isLiveSupabase
      && canEditEmployees
      && employee?.role !== "administrator"
      && (authenticatedProfile?.role === "administrator"
        || authenticatedProfile?.role === "it_staff" && employee?.role === "employee");
    addButton.hidden = !canCreateEmployees;
    if (isLiveSupabase) {
      addButton.disabled = !canCreateEmployees;
    }
    const employeePagination = createTablePagination(body, "employee", 6);
    let employeeStatuses = new Map();
    const workSessionStatuses = ["Working", "Idle", "Lunch Break", "Overtime", "Extended Session", "Clocked Out", "Off Duty"];
    const connectionStatuses = ["Unregistered", "Connected", "Disconnected"];
    const workSessionKey = (status) => String(status || "").toLowerCase().replaceAll("_", "-");
    const renderStatusBadge = (status, type) =>
      `<span class="employee-status-badge is-${type}-${workSessionKey(status)}">${escapeHtml(status)}</span>`;

    const loadEmployeeStatuses = async () => {
      const nextStatuses = new Map();
      const setStatus = (employeeId, connection, workSession) => {
        nextStatuses.set(employeeId, { connection, workSession });
      };

      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        const assignments = readDemoDeviceAssignments().filter((assignment) => assignment.status === "active");
        const devicesById = new Map(readDemoDevices().map((device) => [device.id, device]));
        const requests = readDemoDeviceRegistrationRequests();
        const heartbeatCutoff = Date.now() - 2 * 60 * 1000;
        const employeeIds = new Set(employees.map((employee) => employee.id));
        assignments.filter((assignment) => employeeIds.has(assignment.employee_id)).forEach((assignment) => {
          const device = devicesById.get(assignment.device_id);
          const request = requests
            .filter((item) => item.assignment_id === assignment.id && item.device_record_id === assignment.device_id)
            .sort((left, right) => Date.parse(right.created_at || "") - Date.parse(left.created_at || ""))[0];
          const registered = request?.status === "active" || device?.authorization_status === "approved";
          const lastHeartbeat = Date.parse(device?.last_heartbeat_at || request?.last_heartbeat_at || "");
          const connected = registered && Number.isFinite(lastHeartbeat) && lastHeartbeat >= heartbeatCutoff;
          setStatus(assignment.employee_id, registered ? connected ? "Connected" : "Disconnected" : "Unregistered", "Off Duty");
        });
        employees.forEach((employee) => {
          if (!nextStatuses.has(employee.id)) setStatus(employee.id, "Unregistered", "Off Duty");
        });
        employeeStatuses = nextStatuses;
        return;
      }

      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error("Sign in with an administrator account to view employee statuses.");
      await window.LOCTIV_SUPABASE.rpc("reconcile_stale_device_connections", {}, session);
      const [employeeRows, assignments, sessions] = await Promise.all([
        window.LOCTIV_SUPABASE.query("employees", {
          select: "id,employee_number",
          order: "employee_number.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("employee_device_assignments", {
          select: "id,employee_id,device_id,status",
          status: "eq.active"
        }, session),
        window.LOCTIV_SUPABASE.query("work_sessions", {
          select: "id,employee_id,status,clock_in_at,clock_out_at,updated_at,created_at",
          order: "updated_at.desc"
        }, session)
      ]);
      const employeeKeyById = new Map();
      employeeRows.forEach((employee) => {
        employeeKeyById.set(employee.id, employee.employee_number || employee.id);
      });
      employees.forEach((employee) => {
        employeeKeyById.set(employee.id, employee.employee_number || employee.id);
      });

      const activeDeviceIds = [...new Set(assignments.map((assignment) => assignment.device_id).filter(Boolean))];
      const [devices, heartbeats] = activeDeviceIds.length ? await Promise.all([
        window.LOCTIV_SUPABASE.query("devices", {
          select: "id,authorization_status,last_heartbeat_at",
          id: `in.(${activeDeviceIds.join(",")})`
        }, session),
        window.LOCTIV_SUPABASE.query("heartbeat_logs", {
          select: "employee_id,device_id,received_at",
          device_id: `in.(${activeDeviceIds.join(",")})`,
          received_at: `gte.${new Date(Date.now() - 2 * 60 * 1000).toISOString()}`,
          order: "received_at.desc"
        }, session)
      ]) : [[], []];
      const devicesById = new Map(devices.map((device) => [device.id, device]));
      const recentHeartbeatByDevice = new Map();
      heartbeats.forEach((heartbeat) => {
        if (!recentHeartbeatByDevice.has(heartbeat.device_id)) {
          recentHeartbeatByDevice.set(heartbeat.device_id, heartbeat.received_at);
        }
      });
      const assignmentByEmployee = new Map(assignments.map((assignment) => [assignment.employee_id, assignment]));
      const latestSessionByEmployee = new Map();
      [...sessions].sort((left, right) =>
        Date.parse(right.updated_at || right.clock_in_at || right.created_at || "")
          - Date.parse(left.updated_at || left.clock_in_at || left.created_at || "")
      ).forEach((workSession) => {
        if (!latestSessionByEmployee.has(workSession.employee_id)) {
          latestSessionByEmployee.set(workSession.employee_id, workSession);
        }
      });
      const now = Date.now();
      employees.forEach((employee) => {
        const liveEmployee = employeeRows.find((item) =>
          item.id === employee.id || item.employee_number && item.employee_number === employee.employee_number
        );
        const employeeId = liveEmployee?.id || employee.id;
        const assignment = assignmentByEmployee.get(employeeId);
        const device = assignment ? devicesById.get(assignment.device_id) : null;
        const registrationComplete = Boolean(assignment && device?.authorization_status === "approved");
        const heartbeatAt = recentHeartbeatByDevice.get(device?.id) || device?.last_heartbeat_at;
        const heartbeatTime = Date.parse(heartbeatAt || "");
        const connected = registrationComplete && Number.isFinite(heartbeatTime) && now - heartbeatTime <= 2 * 60 * 1000;
        const workSession = latestSessionByEmployee.get(employeeId);
        setStatus(employee.id,
          registrationComplete ? connected ? "Connected" : "Disconnected" : "Unregistered",
          employeeWorkSessionStatus(workSession));
      });
      employeeStatuses = nextStatuses;
    };

    const nextEmployeeNumber = () => {
      const prefix = isLiveSupabase ? "EMP" : "DEMO";
      const employeeNumberPattern = new RegExp(`^${prefix}-(\\d+)$`, "i");
      const allEmployeeNumbers = [
        ...reservedEmployeeNumbers,
        ...employees.map((employee) => employee.employee_number)
      ].map((employeeNumber) => String(employeeNumber || "").trim());
      const currentMax = allEmployeeNumbers.reduce((max, employeeNumber) => {
        const match = employeeNumberPattern.exec(employeeNumber);
        return match ? Math.max(max, Number(match[1])) : max;
      }, 0);
      let next = currentMax + 1;
      let candidate = `${prefix}-${String(next).padStart(3, "0")}`;
      const existingNumbers = new Set(allEmployeeNumbers.map((employeeNumber) => employeeNumber.toLowerCase()));
      while (existingNumbers.has(candidate.toLowerCase())) {
        next += 1;
        candidate = `${prefix}-${String(next).padStart(3, "0")}`;
      }
      return candidate;
    };

    const render = () => {
      const selectedDepartment = departmentFilter.value;
      const departments = [...new Set(employees.map((employee) => String(employee.department || "").trim()).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" }));
      const selectedPosition = positionFilter.value;
      const positions = [...new Set(employees.map((employee) => String(employee.position || "").trim()).filter(Boolean))]
        .sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" }));
      departmentFilter.innerHTML = `<option value="">All departments</option>${departments.map((department) =>
        `<option value="${escapeHtml(department)}">${escapeHtml(department)}</option>`
      ).join("")}`;
      if (departments.includes(selectedDepartment)) departmentFilter.value = selectedDepartment;
      positionFilter.innerHTML = `<option value="">All positions</option>${positions.map((position) =>
        `<option value="${escapeHtml(position)}">${escapeHtml(position)}</option>`
      ).join("")}`;
      if (positions.includes(selectedPosition)) positionFilter.value = selectedPosition;
      const selectedConnection = connectionFilter.value;
      connectionFilter.innerHTML = `<option value="">All connections</option>${connectionStatuses.map((status) =>
        `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`
      ).join("")}`;
      if (connectionStatuses.includes(selectedConnection)) connectionFilter.value = selectedConnection;
      const selectedWorkSession = workSessionFilter.value;
      workSessionFilter.innerHTML = `<option value="">All work sessions</option>${workSessionStatuses.map((status) =>
        `<option value="${escapeHtml(status)}">${escapeHtml(status)}</option>`
      ).join("")}`;
      if (workSessionStatuses.includes(selectedWorkSession)) workSessionFilter.value = selectedWorkSession;
      const query = searchInput.value.trim().toLowerCase();
      const department = departmentFilter.value.trim().toLowerCase();
      const position = positionFilter.value.trim().toLowerCase();
      const connection = connectionFilter.value;
      const workSession = workSessionFilter.value;
      const filtered = employees.filter((employee) =>
        (!query || [employee.employee_number, employee.name, employee.email, employee.phone, employee.department, employee.position].some((value) =>
          String(value || "").toLowerCase().includes(query)
        ))
        && (!department || String(employee.department || "").toLowerCase().includes(department))
        && (!position || String(employee.position || "").toLowerCase().includes(position))
        && (!connection || employeeStatuses.get(employee.id)?.connection === connection)
        && (!workSession || employeeStatuses.get(employee.id)?.workSession === workSession)
      );

      const employeeRows = filtered.map((employee) => `
        <tr data-record-id="${escapeHtml(employee.id)}">
          <td>${escapeHtml(employee.employee_number)}</td>
          <td><strong>${escapeHtml(employee.name)}</strong></td>
          <td>${escapeHtml(employee.email)}</td>
          <td>${escapeHtml(employee.phone || "—")}</td>
          <td>${escapeHtml(employee.department)}</td>
          <td>${escapeHtml(employee.position)}</td>
          <td>${renderStatusBadge(employeeStatuses.get(employee.id)?.connection || "Unregistered", "connection")}</td>
          <td>${renderStatusBadge(employeeStatuses.get(employee.id)?.workSession || "Off Duty", "session")}</td>
          <td>
            <details class="schedule-template-actions employee-directory-actions"${canEditEmployees || canResetEmployeePasswords || canDeleteEmployees ? "" : " hidden"}>
              <summary aria-label="Actions for ${escapeHtml(employee.name)}" title="Employee actions">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"></path><path d="m19.4 13.5 1.1.85-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.45.84l-.2 1.4h-2.2l-.2-1.4a7.8 7.8 0 0 1-1.45-.84l-1.3.5-1.1-1.9 1.1-.85a7.4 7.4 0 0 1 0-1.68l-1.1-.85 1.1-1.9 1.3.5a7.8 7.8 0 0 1 1.45-.84l.2-1.4h2.2l.2 1.4a7.8 7.8 0 0 1 1.45.84l1.3-.5 1.1 1.9-1.1.85a7.4 7.4 0 0 1 0 1.68Z" transform="translate(-1.5 -1.5)"></path></svg>
              </summary>
              <div class="schedule-template-menu">
                <button class="schedule-template-menu-item employee-edit-action" type="button" data-employee-id="${escapeHtml(employee.id)}">Edit</button>
                ${canResetEmployeePasswords ? `<button class="schedule-template-menu-item employee-reset-action" type="button" data-employee-id="${escapeHtml(employee.id)}">Reset Password</button>` : ""}
                ${canDeleteEmployees ? `<button class="schedule-template-menu-item is-danger employee-delete-action" type="button" data-employee-id="${escapeHtml(employee.id)}">Delete</button>` : ""}
              </div>
            </details>
          </td>
        </tr>
      `);
      employeePagination.setRows(
        employeeRows,
        '<tr><td class="employee-directory-empty" colspan="9"><strong>No employee records to display</strong><span>Adjust your search or add an employee.</span></td></tr>'
      );
      registerRecordNavigationHandler("employees", (recordId) => {
        searchInput.value = "";
        departmentFilter.value = "";
        positionFilter.value = "";
        connectionFilter.value = "";
        workSessionFilter.value = "";
        render();
        return employeePagination.revealRecord(recordId);
      });
    };

    const openEditor = (employee = null) => {
      if (employee && !canEditEmployeeRecord(employee)) {
        showAppAlert(employeeEditDenialMessage(employee));
        return;
      }
      const canUpdateLoginEmail = canUpdateEmployeeLoginEmail(employee);
      idInput.value = employee?.id || "";
      numberInput.value = employee?.employee_number || nextEmployeeNumber();
      nameInput.value = employee?.name || "";
      emailInput.value = employee?.email || "";
      departmentInputDialog.value = employee?.department || "";
      positionInput.value = employee?.position || "";
      phoneInput.value = employee?.phone || "";
      emailInput.readOnly = Boolean(employee && isLiveSupabase && !canUpdateLoginEmail);
      emailInput.title = emailInput.readOnly
        ? "Your role or permissions do not allow changing this account's login email."
        : canUpdateLoginEmail
          ? "Changing this email also changes the account's Supabase login."
          : "";
      [nameInput, departmentInputDialog, positionInput, phoneInput].forEach((input) => {
        input.readOnly = false;
      });
      passwordFields.hidden = Boolean(employee);
      passwordInput.required = !employee;
      employeeConfirmPasswordInput.required = !employee;
      passwordInput.value = "";
      employeeConfirmPasswordInput.value = "";
      passwordInput.type = "password";
      employeeConfirmPasswordInput.type = "password";
      passwordToggle.setAttribute("aria-pressed", "false");
      passwordToggle.setAttribute("aria-label", "Show password");
      passwordToggle.title = "Show password";
      confirmPasswordToggle.setAttribute("aria-pressed", "false");
      confirmPasswordToggle.setAttribute("aria-label", "Show confirm password");
      confirmPasswordToggle.title = "Show confirm password";
      dialog.querySelector("#employee-edit-title").textContent = employee ? "Edit Employee" : "Add Employee";
      dialog.showModal();
    };

    const togglePasswordVisibility = (input, button) => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      button.setAttribute("aria-pressed", String(show));
      const label = `${show ? "Hide" : "Show"} ${input === passwordInput ? "password" : "confirm password"}`;
      button.setAttribute("aria-label", label);
      button.title = label;
    };
    generatePasswordButton.addEventListener("click", () => {
      if (!window.crypto?.getRandomValues) {
        showAppAlert("Secure password generation is unavailable in this browser.");
        return;
      }
      const characterGroups = [
        "ABCDEFGHJKLMNPQRSTUVWXYZ",
        "abcdefghijkmnopqrstuvwxyz",
        "23456789",
        "!@#$%&*?-_"
      ];
      const randomCharacter = (characters) => {
        const values = new Uint32Array(1);
        window.crypto.getRandomValues(values);
        return characters[values[0] % characters.length];
      };
      const characters = characterGroups.map(randomCharacter);
      const allCharacters = characterGroups.join("");
      while (characters.length < 16) characters.push(randomCharacter(allCharacters));
      for (let index = characters.length - 1; index > 0; index -= 1) {
        const swapIndex = randomCharacterIndex(index + 1);
        [characters[index], characters[swapIndex]] = [characters[swapIndex], characters[index]];
      }
      const generatedPassword = characters.join("");
      passwordInput.value = generatedPassword;
      employeeConfirmPasswordInput.value = generatedPassword;
    });
    const randomCharacterIndex = (length) => {
      const values = new Uint32Array(1);
      window.crypto.getRandomValues(values);
      return values[0] % length;
    };
    passwordToggle.addEventListener("click", () => togglePasswordVisibility(passwordInput, passwordToggle));
    confirmPasswordToggle.addEventListener("click", () => togglePasswordVisibility(employeeConfirmPasswordInput, confirmPasswordToggle));
    addButton.addEventListener("click", () => openEditor());
    searchInput.addEventListener("input", render);
    departmentFilter.addEventListener("change", render);
    positionFilter.addEventListener("change", render);
    connectionFilter.addEventListener("change", render);
    workSessionFilter.addEventListener("change", render);

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const id = idInput.value;
      const existingDirectoryEmployee = id ? employees.find((item) => item.id === id) : null;
      if (id && !canEditEmployeeRecord(existingDirectoryEmployee)) {
        showAppAlert(employeeEditDenialMessage(existingDirectoryEmployee));
        return;
      }
      const employee = {
        id: id || `demo-employee-${String(Date.now())}`,
        employee_number: id
          ? employees.find((item) => item.id === id)?.employee_number || ""
          : numberInput.value,
        name: nameInput.value.trim(),
        email: emailInput.value.trim(),
        phone: phoneInput.value.trim(),
        department: departmentInputDialog.value.trim(),
        position: positionInput.value.trim(),
        role: existingDirectoryEmployee?.role || "employee",
        profile_id: existingDirectoryEmployee?.profile_id
      };
      if (!id) {
        const password = passwordInput.value;
        const confirmPassword = employeeConfirmPasswordInput.value;
        if (password.length < 8) {
          showAppAlert("The password must be at least 8 characters.");
          passwordInput.focus();
          return;
        }
        if (password !== confirmPassword) {
          showAppAlert("The passwords do not match.");
          employeeConfirmPasswordInput.focus();
          return;
        }
      }
      const duplicateEmail = employees.some((item) =>
        item.id !== id && item.email.toLowerCase() === employee.email.toLowerCase()
      );
      if (duplicateEmail) {
        emailInput.setCustomValidity("This email address is already in use.");
        emailInput.reportValidity();
        emailInput.addEventListener("input", () => emailInput.setCustomValidity(""), { once: true });
        return;
      }
      if (isLiveSupabase) {
        const saveButton = form.querySelector('[type="submit"]');
        saveButton.disabled = true;
        try {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in again with an administrator account to add an employee.");
          if (id) {
            const existingEmployee = existingDirectoryEmployee;
            if (!existingEmployee?.profile_id) throw new Error("This employee is missing its linked Supabase profile.");
            const emailChanged = employee.email.toLowerCase() !== String(existingEmployee.email || "").toLowerCase();
            const updated = await window.LOCTIV_SUPABASE.rpc("update_employee_details", {
              p_employee_id: id,
              p_employee_number: employee.employee_number,
              p_department: employee.department,
              p_position: employee.position,
              p_full_name: employee.name,
              p_phone: employee.phone
            }, session);
            if (!updated?.employee?.id) throw new Error("Supabase did not confirm the employee update.");
            let updatedEmail = existingEmployee.email;
            let emailWarning = "";
            if (emailChanged) {
              try {
                const emailResult = await window.LOCTIV_SUPABASE.invokeFunction("update-account-email", {
                  profile_id: existingEmployee.profile_id,
                  email: employee.email
                }, session);
                if (!emailResult?.email) throw new Error("Supabase did not confirm the login email update.");
                updatedEmail = emailResult.email;
                emailWarning = emailResult.warning || "";
              } catch (error) {
                throw new Error(`Employee details were saved, but the login email could not be updated: ${error.message}`);
              }
            }
            employees = employees.map((item) => item.id === id ? {
              ...item,
              employee_number: updated.employee.employee_number,
              name: employee.name,
              email: updatedEmail,
              phone: employee.phone,
              department: updated.employee.department,
              position: updated.employee.position,
              status: updated.employee.status
            } : item);
            reservedEmployeeNumbers.delete(existingEmployee.employee_number);
            reservedEmployeeNumbers.add(updated.employee.employee_number);
            dialog.close();
            render();
            if (emailWarning) showAppAlert(emailWarning);
            else showActionFeedback("Live employee updated.");
            return;
          }
          const result = await window.LOCTIV_SUPABASE.invokeFunction("create-employee", {
            name: employee.name,
            email: employee.email,
            employee_number: employee.employee_number,
            department: employee.department,
            position: employee.position,
            phone: employee.phone,
            password: passwordInput.value
          }, session);
          const created = result.employee;
          const profile = result.profile;
          if (!created?.id || !profile?.id) throw new Error("Supabase did not confirm the employee account.");
          reservedEmployeeNumbers.add(created.employee_number);
          employees = [...employees, {
            id: created.id,
            profile_id: profile.id,
            employee_number: created.employee_number,
            name: employee.name,
            email: employee.email,
            phone: employee.phone,
            department: created.department,
            position: created.position,
            status: created.status
          }];
          dialog.close();
          render();
          showEmployeeCreationSuccess();
          loadEmployeeStatuses().then(render).catch((error) => {
            console.error("Unable to refresh employee connection and work-session statuses.", error);
          });
        } catch (error) {
          showAppAlert(error.message || "Unable to add this employee to Supabase.");
        } finally {
          saveButton.disabled = false;
        }
        return;
      }
      employees = id ? employees.map((item) => item.id === id ? employee : item)
        : [...employees, employee];
      if (!id && window.crypto?.subtle) {
        const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
        const keyMaterial = await window.crypto.subtle.importKey(
          "raw",
          new TextEncoder().encode(passwordInput.value),
          "PBKDF2",
          false,
          ["deriveBits"]
        );
        const derivedBits = await window.crypto.subtle.deriveBits({
          name: "PBKDF2",
          hash: "SHA-256",
          salt: saltBytes,
          iterations: 210000
        }, keyMaterial, 256);
        const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
        let hashes = {};
        try {
          hashes = JSON.parse(localStorage.getItem("loctiv-demo-employee-password-hashes") || "{}");
        } catch {
          hashes = {};
        }
        hashes[employee.email.toLowerCase()] = {
          algorithm: "PBKDF2",
          iterations: 210000,
          salt: toHex(saltBytes),
          hash: toHex(new Uint8Array(derivedBits))
        };
        localStorage.setItem("loctiv-demo-employee-password-hashes", JSON.stringify(hashes));
      }
      writeDemoEmployees(employees);
      render();
      dialog.close();
      if (!id) showEmployeeCreationSuccess();
      else showActionFeedback("Live employee updated.");
      await recordDemoAction(id ? "UPDATE" : "CREATE", `${id ? "Updated" : "Added"} employee ${employee.name}`, "Employees", { record_id: employee.id });
    });

    dialog.querySelectorAll('[data-employee-edit-cancel]').forEach((button) => {
      button.addEventListener("click", () => dialog.close());
    });

    const resetDialog = document.querySelector("#employee-reset-password-dialog");
    const resetForm = document.querySelector("#employee-reset-password-form");
    const resetPasswordInput = document.querySelector("#employee-new-password");
    const confirmPasswordInput = document.querySelector("#employee-confirm-password");
    const resetMessage = document.querySelector("#employee-reset-password-message");
    const passwordVisibility = document.querySelector("#employee-password-visibility");
    const passwordGenerate = document.querySelector("#employee-password-generate");
    let resetEmployee = null;

    const closeResetDialog = () => {
      resetDialog.close();
    };

    resetDialog.addEventListener("close", () => {
      resetForm.reset();
      resetMessage.textContent = "";
      resetMessage.classList.remove("is-error", "is-success");
      resetPasswordInput.type = "password";
      confirmPasswordInput.type = "password";
      passwordVisibility.setAttribute("aria-pressed", "false");
      passwordVisibility.setAttribute("aria-label", "Show passwords");
      passwordVisibility.title = "Show passwords";
      resetEmployee = null;
    });

    document.querySelectorAll("[data-reset-dialog-close]").forEach((button) => {
      button.addEventListener("click", closeResetDialog);
    });

    passwordVisibility.addEventListener("click", () => {
      const show = resetPasswordInput.type === "password";
      resetPasswordInput.type = show ? "text" : "password";
      confirmPasswordInput.type = show ? "text" : "password";
      passwordVisibility.setAttribute("aria-pressed", String(show));
      passwordVisibility.setAttribute("aria-label", show ? "Hide passwords" : "Show passwords");
      passwordVisibility.title = show ? "Hide passwords" : "Show passwords";
    });

    passwordGenerate.addEventListener("click", () => {
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
      const randomBytes = window.crypto.getRandomValues(new Uint8Array(16));
      const generatedPassword = Array.from(randomBytes, (byte) => alphabet[byte % alphabet.length]).join("");
      resetPasswordInput.value = generatedPassword;
      confirmPasswordInput.value = generatedPassword;
      resetPasswordInput.type = "text";
      confirmPasswordInput.type = "text";
      passwordVisibility.setAttribute("aria-pressed", "true");
      passwordVisibility.setAttribute("aria-label", "Hide passwords");
      passwordVisibility.title = "Hide passwords";
      resetMessage.textContent = "Generated a password. Copy it before saving so you can share it with the employee.";
      resetMessage.classList.remove("is-error", "is-success");
      resetPasswordInput.focus();
    });

    resetForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const newPassword = resetPasswordInput.value;
      if (newPassword.length < 8) {
        resetMessage.textContent = "Use at least 8 characters for the new password.";
        resetMessage.classList.add("is-error");
        resetPasswordInput.focus();
        return;
      }
      if (newPassword !== confirmPasswordInput.value) {
        resetMessage.textContent = "The passwords do not match.";
        resetMessage.classList.add("is-error");
        confirmPasswordInput.focus();
        return;
      }
      if (!resetEmployee) {
        resetMessage.textContent = "Choose an employee before resetting a password.";
        resetMessage.classList.add("is-error");
        return;
      }
      if (!window.crypto?.subtle) {
        resetMessage.textContent = "Secure password reset is unavailable in this browser.";
        resetMessage.classList.add("is-error");
        return;
      }

      const saveButton = document.querySelector("#employee-reset-password-submit");
      saveButton.disabled = true;
      resetMessage.textContent = "Updating password…";
      resetMessage.classList.remove("is-error");
      try {
        if (isLiveSupabase) {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in again to reset this live employee password.");
          if (!resetEmployee.profile_id) throw new Error("This employee is missing its linked Supabase profile.");
          await window.LOCTIV_SUPABASE.invokeFunction("create-employee", {
            action: "reset_password",
            profile_id: resetEmployee.profile_id,
            password: newPassword
          }, session);
          closeResetDialog();
          showActionFeedback("Live employee password reset.");
          return;
        }
        const iterations = 210000;
        const salt = window.crypto.getRandomValues(new Uint8Array(16));
        const keyMaterial = await window.crypto.subtle.importKey(
          "raw",
          new TextEncoder().encode(newPassword),
          "PBKDF2",
          false,
          ["deriveBits"]
        );
        const derivedBits = await window.crypto.subtle.deriveBits({
          name: "PBKDF2",
          hash: "SHA-256",
          salt,
          iterations
        }, keyMaterial, 256);
        const toHex = (value) => Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, "0")).join("");
        const hashes = JSON.parse(localStorage.getItem("loctiv-demo-employee-password-hashes") || "{}");
        hashes[resetEmployee.email.toLowerCase()] = {
          algorithm: "PBKDF2",
          iterations,
          salt: toHex(salt),
          hash: toHex(derivedBits)
        };
        localStorage.setItem("loctiv-demo-employee-password-hashes", JSON.stringify(hashes));
        await recordDemoAction("UPDATE", `Reset password for ${resetEmployee.name}`, "Employees", { record_id: resetEmployee.id });
        closeResetDialog();
        showActionFeedback("Live employee password reset.");
      } catch (error) {
        resetMessage.textContent = error.message || "Unable to reset the employee password.";
        resetMessage.classList.add("is-error");
      } finally {
        saveButton.disabled = false;
      }
    });

    body.addEventListener("click", async (event) => {
      const editButton = event.target.closest(".employee-edit-action");
      const resetButton = event.target.closest(".employee-reset-action");
      const deleteButton = event.target.closest(".employee-delete-action");
      if (editButton) {
        editButton.closest("details").open = false;
        const employee = employees.find((item) => item.id === editButton.dataset.employeeId);
        if (employee) openEditor(employee);
      }
      if (resetButton) {
        resetButton.closest("details").open = false;
        resetEmployee = employees.find((item) => item.id === resetButton.dataset.employeeId);
        if (!resetEmployee) return;
        document.querySelector("#employee-reset-password-name").textContent = `${resetEmployee.name} · ${resetEmployee.email}`;
        resetMessage.textContent = "";
        resetMessage.classList.remove("is-error", "is-success");
        resetDialog.showModal();
        resetPasswordInput.focus();
      }
      if (deleteButton) {
        deleteButton.closest("details").open = false;
        const employee = employees.find((item) => item.id === deleteButton.dataset.employeeId);
        if (!employee) return;
        if (isLiveSupabase) {
          if (await confirmDelete(`Permanently delete ${employee.name} (${employee.employee_number})? This removes their account and employee-linked assignments, tickets, sessions, and activity data. Audit history is retained for accountability. This action cannot be undone.`)) {
            deleteButton.disabled = true;
            try {
              const session = await window.LOCTIV_SUPABASE.getSession();
              if (!session) throw new Error("Sign in again to permanently delete this employee.");
              if (!employee.profile_id) throw new Error("This employee is missing its linked Supabase profile.");
              const result = await window.LOCTIV_SUPABASE.invokeFunction("delete-user", {
                profile_id: employee.profile_id
              }, session);
              employees = employees.filter((item) => item.id !== employee.id);
              render();
              showActionFeedback(
                result.audit_warning || `Employee ${employee.employee_number} permanently deleted.`,
                result.audit_warning ? "warning" : "success"
              );
            } catch (error) {
              showActionFeedback(error.message || "Unable to permanently delete this employee.", "error");
              await loadLiveEmployeeDirectory();
            } finally {
              if (deleteButton.isConnected) deleteButton.disabled = false;
            }
          }
          return;
        }
        if (await confirmDelete(`Permanently delete ${employee.name} (${employee.employee_number}) from the local employee directory? This action cannot be undone.`)) {
          employees = employees.filter((item) => item.id !== employee.id);
          writeDemoEmployees(employees);
          render();
          showActionFeedback(`Employee ${employee.employee_number} permanently deleted.`);
          await recordDemoAction("DELETE", `Deleted employee ${employee.name}`, "Employees", {
            record_id: employee.id,
            old_values: employee,
            new_values: { deletion_type: "permanent", operation_result: "success" }
          });
        }
      }
    });

    document.addEventListener("click", (event) => {
      if (event.target.closest(".employee-directory-actions")) return;
      body.querySelectorAll(".employee-directory-actions[open]").forEach((menu) => {
        menu.open = false;
      });
    });

    const loadLiveEmployeeDirectory = async () => {
      employeePagination.setRows([], '<tr><td class="employee-directory-empty" colspan="9"><strong>Loading live employees…</strong></td></tr>');
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in with an administrator account to view employees.");
        const employeeRecords = await window.LOCTIV_SUPABASE.query("employees", {
          select: "id,profile_id,employee_number,department,position,status",
          order: "employee_number.asc"
        }, session);
        reservedEmployeeNumbers = new Set(employeeRecords
          .map((employee) => String(employee.employee_number || "").trim())
          .filter(Boolean));
        const activeEmployeeRecords = employeeRecords.filter((employee) => employee.status !== "inactive");
        const profileIds = [...new Set(activeEmployeeRecords.map((employee) => employee.profile_id).filter(Boolean))];
        const profiles = profileIds.length ? await window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,email,full_name,phone,role",
          id: `in.(${profileIds.join(",")})`
        }, session) : [];
        const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
        employees = activeEmployeeRecords.map((employee) => {
          const profile = profilesById.get(employee.profile_id);
          return {
            id: employee.id,
            profile_id: employee.profile_id,
            employee_number: employee.employee_number || "",
            name: profile?.full_name || profile?.email || employee.employee_number || "",
            email: profile?.email || "",
            role: profile?.role || "employee",
            phone: profile?.phone || "",
            department: employee.department || "",
            position: employee.position || "",
            status: employee.status || "active"
          };
        });
        render();
        addButton.disabled = !canCreateEmployees;
        loadEmployeeStatuses().then(render).catch((error) => {
          console.error("Unable to load employee connection and work-session statuses.", error);
        });
      } catch (error) {
        console.error("Unable to load live employee records.", error);
        employeePagination.setRows([], '<tr><td class="employee-directory-empty" colspan="9"><strong>Unable to load live employees</strong><span>Check Supabase permissions and try again.</span></td></tr>');
      }
    };

    if (isLiveSupabase) {
      loadLiveEmployeeDirectory();
    } else {
      render();
      loadEmployeeStatuses().then(render).catch((error) => {
        console.error("Unable to load employee connection and work-session statuses.", error);
      });
    }
  }

  function laptopInventoryView() {
    return `
      <div class="device-registration-admin">
        <div class="panel-heading device-inventory-heading">
          <div><h2>Device Inventory</h2><p class="muted">View and manage the company laptop inventory.</p></div>
          <div class="device-inventory-heading-actions">
            <button id="export-logs" class="button secondary-button export-logs-button device-inventory-export" type="button" aria-label="Export Device Inventory records" title="Export Device Inventory records"${authenticatedPermissions && !hasSystemPermission("devices.view") ? " hidden" : ""}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg>Export Logs</button>
            <button id="add-device-button" class="button module-primary device-inventory-add" type="button"${authenticatedPermissions && !hasSystemPermission("devices.register") ? " hidden" : ""}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add Device</button>
          </div>
        </div>
        <div class="device-inventory-toolbar">
          <label class="device-inventory-search" aria-label="Search devices">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg>
            <input id="device-inventory-search" type="search" placeholder="Search by Asset ID, Brand, Model, or Serial Number...">
          </label>
          <div class="device-inventory-filter-group">
            <label class="device-inventory-filter"><select id="device-inventory-type" aria-label="Filter devices by type"><option value="">All device types</option><option value="laptop">Laptop</option><option value="desktop">Desktop</option></select></label>
            <label class="device-inventory-filter"><select id="device-inventory-availability" aria-label="Filter devices by status"><option value="">All device statuses</option><option value="available">Available</option><option value="assigned">Assigned</option><option value="maintenance">Maintenance</option><option value="archived">Archived</option></select></label>
          </div>
        </div>
        <p id="laptop-inventory-message" class="device-registration-message" aria-live="polite">Loading laptop inventory…</p>
        <div class="device-registration-table-wrap device-inventory-table-wrap"><table class="device-registration-table device-inventory-table">
          <thead><tr><th>Asset ID</th><th>Type</th><th>Brand / Model</th><th>Specifications</th><th>Serial Number</th><th>Availability</th><th>Assigned User</th><th>Device ID</th><th>Actions</th></tr></thead>
          <tbody id="laptop-inventory-body"></tbody>
        </table></div>
        <dialog id="laptop-register-dialog" class="device-registration-dialog" aria-labelledby="laptop-register-title">
          <header><div class="device-dialog-heading"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="1.5"></rect><path d="M2 20h20"></path></svg><span><h2 id="laptop-register-title">Add Device</h2><p class="muted">Register a company-owned laptop or PC.</p></span></div><button class="schedule-dialog-close" type="button" data-laptop-dialog-close aria-label="Close">×</button></header>
          ${laptopRegisterView()}
        </dialog>
        <dialog id="device-inventory-view-dialog" class="device-registration-dialog" aria-labelledby="device-inventory-view-title">
          <header><div><h2 id="device-inventory-view-title">Device details</h2><p class="muted" id="device-inventory-view-summary"></p></div><button class="schedule-dialog-close" type="button" data-device-view-close aria-label="Close">×</button></header>
          <dl id="device-inventory-view-details" class="device-registration-detail-grid"></dl>
        </dialog>
      </div>
    `;
  }

  function laptopRegisterView() {
    return `
      <form id="laptop-register-form" class="laptop-register-form">
        <p id="laptop-register-message" class="device-registration-message" aria-live="polite"></p>
        <section class="device-form-section" aria-labelledby="device-form-information-title">
          <header class="device-form-section-heading"><div><h3 id="device-form-information-title">Device Information</h3><p>Enter the device details below.</p></div></header>
          <div class="device-form-grid">
            <fieldset class="filter-field device-type-field"><legend>Device Type <i class="required-field-indicator" aria-hidden="true">*</i></legend><div class="device-type-options">
              <label class="device-type-option"><input type="radio" name="device_type" value="laptop" required checked><span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="12" rx="1.5"></rect><path d="M2 19h20"></path></svg>Laptop</span></label>
              <label class="device-type-option"><input type="radio" name="device_type" value="desktop" required><span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="1.5"></rect><path d="M12 17v3m-4 0h8"></path></svg>PC</span></label>
            </div></fieldset>
            <label class="filter-field"><span>Brand <i class="required-field-indicator" aria-hidden="true">*</i></span><input name="brand" maxlength="100" placeholder="Select brand" required></label>
            <label class="filter-field"><span>Model <i class="required-field-indicator" aria-hidden="true">*</i></span><input name="model" maxlength="150" placeholder="e.g. ThinkPad E14" required></label>
            <label class="filter-field"><span>Serial Number <i class="required-field-indicator" aria-hidden="true">*</i></span><input name="serial_number" maxlength="150" placeholder="e.g. SN12345678" required></label>
            <label class="filter-field"><span>Asset Tag <i class="required-field-indicator" aria-hidden="true">*</i></span><input name="asset_id" maxlength="64" placeholder="e.g. LAP-001" required></label>
            <label class="filter-field laptop-register-specifications"><span>Specifications (Optional)</span><textarea name="specifications" rows="3" maxlength="500" placeholder="Processor, memory, storage, etc."></textarea><small class="device-form-character-count" aria-live="polite">0 / 500</small></label>
            <label class="filter-field device-form-permanent-id"><span>Permanent Device ID</span><input id="laptop-register-device-id" type="text" readonly placeholder="Assigned after device registration approval"></label>
          </div>
        </section>
        <footer><button class="button secondary-button" type="button" data-laptop-dialog-close>Cancel</button><button id="laptop-register-submit" class="button module-primary" type="submit">Save Device</button></footer>
      </form>
    `;
  }

  function deviceRegistrationRequestsView() {
    return `
      <div class="device-registration-admin device-registration-requests">
        <div class="panel-heading"><div><h2>Device Registration Requests</h2><p class="muted">Verify each request and approve it using the employee and laptop already bound to that request.</p></div></div>
        <div class="device-inventory-toolbar assignment-filter-toolbar assignment-secondary-toolbar">
          <div class="active-assignment-search-controls">
            <label class="device-inventory-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg><span class="sr-only">Search registration requests</span><input id="registration-request-search" type="search" placeholder="Search employee, registration ID, or device"></label>
            <button id="refresh-device-registration-requests" class="button secondary-button assignment-reload" type="button" aria-label="Reload device registration requests" title="Reload device registration requests"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4.5 16a8 8 0 0 0 13.2 2L20 16M4 17v-5h5m10.5-4A8 8 0 0 0 6.3 6L4 8"/></svg></button>
          </div>
          <label class="device-inventory-filter"><span class="sr-only">Filter registration requests by status</span><select id="registration-request-status"><option value="">All Statuses</option><option value="pending_verification">Pending Verification</option><option value="active">Active</option><option value="rejected">Rejected</option><option value="terminated">Terminated</option></select></label>
        </div>
        <p id="device-registration-requests-message" class="device-registration-message" aria-live="polite">Loading registration requests…</p>
        <div class="device-registration-table-wrap"><table class="device-registration-table">
          <thead><tr><th>User</th><th>Registration Code</th><th>Device Information</th><th>Date Submitted</th><th>Request Status</th><th>Actions</th></tr></thead>
          <tbody id="device-registration-requests-body"></tbody>
        </table></div>
        <dialog id="device-registration-detail-dialog" class="device-registration-dialog" aria-labelledby="device-registration-dialog-title">
          <form id="device-registration-resolution-form">
            <header><div><h2 id="device-registration-dialog-title">Registration request</h2></div><button class="schedule-dialog-close" type="button" data-registration-close aria-label="Close">×</button></header>
            <dl id="device-registration-dialog-details" class="device-registration-detail-grid"></dl>
            <label class="filter-field"><span>Rejection reason</span><textarea id="device-registration-reason" rows="2" maxlength="500" placeholder="Optional"></textarea></label>
            <p id="device-registration-dialog-message" class="device-registration-message" aria-live="polite"></p>
            <footer><button class="button secondary-button" type="button" data-registration-close>Cancel</button><button id="device-registration-verify" class="button device-registration-verify-button" type="button">Verify Device</button><button id="device-registration-reject" class="button danger-button device-registration-reject-button" type="button">Reject Request</button><button id="device-registration-approve" class="button module-primary" type="submit">Approve and Assign</button></footer>
          </form>
        </dialog>
      </div>
    `;
  }

  function deviceAssignmentsView(history = false) {
    const bodyId = history ? "device-assignment-history-body" : "active-device-assignments-body";
    const messageId = history ? "device-assignment-history-message" : "active-device-assignments-message";
    const searchId = history ? "assignment-history-search" : "active-assignment-search";
    const statusId = history ? "assignment-history-status" : "active-assignment-status";
    const statusFilter = `<label class="device-inventory-filter"><span class="sr-only">Filter assignments by status</span><select id="${statusId}"><option value="">All statuses</option>${history ? '<option value="active">Active</option><option value="ended">Terminated</option>' : '<option value="active">Active</option>'}</select></label>`;
    const platformFilter = `<label class="device-inventory-filter"><span class="sr-only">Filter by browser platform</span><select id="${history ? "assignment-history-platform" : "active-assignment-platform"}"><option value="">All browsers</option><option value="chrome">Chrome</option><option value="edge">Microsoft Edge</option></select></label>`;
    const dateRangeFilter = '<label class="device-inventory-filter"><span class="sr-only">Filter assignments by date range</span><select id="assignment-history-date-range"><option value="">Any date</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option></select></label>';
    return `
      <div class="device-registration-admin">
        <div class="panel-heading"><div><h2>${history ? "Assignment History" : "Active Laptop Assignments"}</h2><p class="muted">${history ? "Past and current user-to-laptop relationships." : "Terminate an assignment to revoke device access and return the laptop to inventory."}</p></div>${history ? "" : '<button id="open-device-assignment-dialog" class="button module-primary" type="button">Assign Laptop</button>'}</div>
        <div class="device-inventory-toolbar assignment-filter-toolbar${history ? " assignment-secondary-toolbar assignment-history-toolbar" : " active-assignment-toolbar"}">
          ${history ? "" : '<div class="active-assignment-search-controls">'}
          <label class="device-inventory-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg><span class="sr-only">Search assignments</span><input id="${searchId}" type="search" placeholder="Search user, laptop, or asset ID"></label>
          ${history ? "" : '<button id="refresh-active-assignments" class="button secondary-button assignment-reload" type="button" aria-label="Reload active assignments" title="Reload active assignments"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4.5 16a8 8 0 0 0 13.2 2L20 16M4 17v-5h5m10.5-4A8 8 0 0 0 6.3 6L4 8"/></svg></button></div>'}
          ${history ? `<div class="assignment-history-filters">${statusFilter}${platformFilter}${dateRangeFilter}</div>` : `<div class="active-assignment-filters">${statusFilter}${platformFilter}</div>`}
        </div>
        <p id="${messageId}" class="device-registration-message" aria-live="polite">Loading assignments…</p>
        <div class="device-registration-table-wrap device-assignment-table-wrap"><table class="device-registration-table device-assignment-table ${history ? "device-assignment-history-table" : "device-assignment-active-table"}">
          <thead><tr><th>User</th><th>Laptop</th><th>Asset ID</th><th>Device ID</th><th>Installed Platform</th><th>Assigned</th><th>Status</th>${history ? "" : "<th>Actions</th>"}</tr></thead>
          <tbody id="${bodyId}"></tbody>
        </table></div>
        ${history ? "" : `<dialog id="device-assignment-create-dialog" class="device-registration-dialog device-assignment-create-dialog" aria-labelledby="device-assignment-dialog-title">
          <div class="device-assignment-dialog-content">
            <header><div><h2 id="device-assignment-dialog-title">Assign Laptop</h2><p class="muted">Choose an available laptop and an active Employee or IT Staff account with no current assignment.</p></div><button class="schedule-dialog-close" type="button" data-assignment-dialog-close aria-label="Close">×</button></header>
            ${deviceAssignmentFormView()}
          </div>
        </dialog>`}
      </div>
    `;
  }

  function deviceAssignmentFormView() {
    return `
      <div class="device-assignment-form-content">
        <p id="demo-device-assignment-message" class="device-registration-message" aria-live="polite">Loading device inventory…</p>
        <form id="demo-device-assignment-form" class="laptop-register-form">
          <div class="filter-field device-assignment-employee-field">
            <span id="demo-assignment-employee-label">Employee or IT Staff</span>
            <select id="demo-assignment-employee" class="sr-only" tabindex="-1" aria-hidden="true"><option value="">Choose account</option></select>
            <div class="device-assignment-employee-picker">
              <button id="demo-assignment-employee-trigger" class="device-assignment-employee-trigger" type="button" role="combobox" aria-labelledby="demo-assignment-employee-label demo-assignment-employee-value" aria-controls="demo-assignment-employee-options" aria-haspopup="listbox" aria-expanded="false">
                <span id="demo-assignment-employee-value">Choose account</span>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
              </button>
              <div class="device-assignment-employee-options" role="dialog" aria-label="Choose account" hidden>
                <input id="demo-assignment-employee-search" class="device-assignment-employee-search" type="search" placeholder="Search accounts…" aria-label="Search accounts" autocomplete="off">
                <div id="demo-assignment-employee-options" class="device-assignment-employee-option-list" role="listbox" aria-labelledby="demo-assignment-employee-label"></div>
                <p class="device-assignment-employee-empty" hidden>No employees match your search.</p>
              </div>
            </div>
          </div>
          <label class="filter-field"><span>Available laptop</span><select id="demo-assignment-device" required><option value="">Choose laptop</option></select></label>
          <footer><button class="button secondary-button" type="button" data-assignment-dialog-close>Cancel</button><button id="demo-assignment-submit" class="button module-primary" type="submit">Assign Laptop</button></footer>
        </form>
      </div>
    `;
  }

  function tabView(key) {
    if (!moduleTabs[key]) return configurationView(key);
    const tabs = visibleModuleTabs(key, moduleTabs[key]);
    if (key === "analytics") return analyticsView();
    const savedTicketTab = key === "tickets" ? sessionStorage.getItem("loctiv-ticket-scope") : null;
    const activeTab = Math.max(0, tabs.findIndex(([id]) => id === savedTicketTab));
    const tabButtons = tabs.map(([id, label], index) =>
      `<button class="module-tab${index === activeTab ? " active" : ""}" type="button" data-tab="${id}" role="tab" aria-selected="${index === activeTab}">${escapeHtml(label)}</button>`
    ).join("");

    const tabPanels = tabs.map(([id, label, fields, description], index) => {
      const ticketConfigurationTab = key === "tickets" && (id === "categories" || id === "priorities");
      const isActivePanel = ticketConfigurationTab
        ? (savedTicketTab === "categories" || savedTicketTab === "priorities") && id === "categories"
        : index === activeTab;
      return `
      <section class="module-panel${isActivePanel ? " active" : ""}${key === "settings" ? " settings-module-panel" : ""}${key === "schedules" && id === "create" ? " shift-create-panel" : ""}${key === "schedules" && id === "templates" ? " schedule-templates-panel" : ""}" data-tab-panel="${id}" role="tabpanel">
        ${key === "schedules" && id === "templates" ? scheduleTemplatesView() : ""}
        ${key === "schedules" && id === "shift-schedule" ? scheduleChartView() : ""}
        ${key === "schedules" && id === "history" ? scheduleHistoryView() : ""}
        ${key === "schedules" && id === "create" ? shiftScheduleView() : ""}
        ${key === "blocking" && id === "assign" ? websiteScheduleView() : ""}
        ${key === "blocking" && id === "templates" ? blockedTemplatesView() : ""}
        ${key === "settings" && id === "general" ? idleDetectionSettingsView() : ""}
        ${key === "settings" && id === "account-security" ? profileView() : ""}
        ${key === "settings" && id === "retention" ? retentionSettingsView() : ""}
        ${key === "settings" && id === "schedule-policy" ? scheduleSettingsView() : ""}
        ${key === "settings" && id === "roles" ? roleAccessOverviewView() : ""}
        ${key === "settings" && id === "notifications" ? notificationSettingsView() : ""}
        ${key === "settings" && id === "appearance" ? appearanceSettingsView() : ""}
        ${key === "settings" && id === "privacy" ? privacySettingsView() : ""}
        ${key === "settings" && id === "overtime" ? overtimeSettingsView() : ""}
        ${key === "tickets" && (id === "open" || id === "all") ? ticketOperationsView(id) : ""}
        ${key === "tickets" && id === "categories" ? ticketConfigurationView() : ""}
        ${key === "assign-device" && id === "registration-requests" ? deviceRegistrationRequestsView() : ""}
        ${key === "assign-device" && id === "assignments" ? deviceAssignmentsView() : ""}
        ${key === "assign-device" && id === "history" ? deviceAssignmentsView(true) : ""}
        ${key === "devices" && id === "directory" ? laptopInventoryView() : ""}
        ${key === "devices" && id === "register" ? laptopRegisterView() : ""}
        ${key === "employees" && id === "directory" ? `
        <div class="panel-heading">
          <div>
            <h2>Employees</h2>
            <p class="muted">Employee records</p>
          </div>
          <div class="employee-directory-heading-actions">
            <button id="export-logs" class="button secondary-button export-logs-button" type="button" aria-label="Export employee records" title="Export employee records"${authenticatedPermissions && !hasSystemPermission("employees.export") ? " hidden" : ""}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg>Export Logs</button>
            <button id="employee-add-button" class="button module-primary" type="button"${authenticatedPermissions && !hasSystemPermission("employees.create") ? " hidden" : ""}><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add Employee</button>
          </div>
        </div>
        <div class="module-toolbar employee-directory-toolbar">
          <label class="employee-directory-search" aria-label="Search employees"><span class="employee-search-input"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg><input id="employee-search" type="search" aria-label="Search employees" placeholder="Search by name, email, phone, department, or position"></span></label>
          <div class="employee-directory-filters">
            <label class="employee-directory-filter" aria-label="Filter employees by department"><span class="employee-filter-select"><select id="employee-department-filter" aria-label="Filter employees by department"><option value="">All departments</option></select></span></label>
            <label class="employee-directory-filter" aria-label="Filter employees by position"><span class="employee-filter-select"><select id="employee-position-filter" aria-label="Filter employees by position"><option value="">All positions</option></select></span></label>
            <label class="employee-directory-filter" aria-label="Filter employees by connection status"><span class="employee-filter-select"><select id="employee-connection-filter" aria-label="Filter employees by connection status"><option value="">All connections</option></select></span></label>
            <label class="employee-directory-filter" aria-label="Filter employees by work session status"><span class="employee-filter-select"><select id="employee-work-session-filter" aria-label="Filter employees by work session status"><option value="">All work sessions</option></select></span></label>
          </div>
        </div>
        <div class="employee-directory-table-wrap">
          <table class="employee-directory-table">
            <thead>
              <tr>
                <th scope="col">Employee ID</th>
                <th scope="col">Full Name</th>
                <th scope="col">Email Address</th>
                <th scope="col">Phone</th>
                <th scope="col">Department</th>
                <th scope="col">Position</th>
                <th scope="col">Connection</th>
                <th scope="col">Work Session</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody id="employee-directory-body"></tbody>
          </table>
        </div>
        <dialog id="employee-edit-dialog" class="employee-edit-dialog" aria-labelledby="employee-edit-title">
          <form id="employee-edit-form">
            <header><div class="employee-edit-heading"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2"></path><circle cx="9.5" cy="7" r="4"></circle><path d="M19 8v6m-3-3h6"></path></svg><div><h2 id="employee-edit-title">Add Employee</h2><p>Create a new employee account in LOCTIV.</p></div></div><button class="schedule-dialog-close" type="button" data-employee-edit-cancel aria-label="Close">×</button></header>
            <input id="employee-edit-id" type="hidden">
            <section class="employee-form-section" aria-labelledby="employee-personal-title"><h3 id="employee-personal-title"><span class="employee-form-section-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"></circle><path d="M4 21a8 8 0 0 1 16 0"></path></svg></span>Personal Information</h3>
              <div class="employee-form-grid">
                <label id="employee-edit-number-field" class="filter-field"><span>Employee ID</span><input id="employee-edit-number" type="text" readonly></label>
                <label class="filter-field"><span>Phone Number <small>(Optional)</small></span><input id="employee-edit-phone" type="tel" autocomplete="tel" placeholder="+63 9XX XXX XXXX"></label>
                <label class="filter-field employee-form-wide"><span>Full Name <i class="required-field-indicator" aria-hidden="true">*</i></span><input id="employee-edit-name" type="text" placeholder="Enter full name" required></label>
                <label class="filter-field employee-form-wide"><span>Email Address <i class="required-field-indicator" aria-hidden="true">*</i></span><input id="employee-edit-email" type="email" placeholder="employee@loctiv.com" required></label>
              </div>
            </section>
            <section id="employee-edit-password-fields" class="employee-form-section employee-edit-password-fields" aria-labelledby="employee-credentials-title"><h3 id="employee-credentials-title"><span class="employee-form-section-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"></path><path d="m9 12 2 2 4-4"></path></svg></span>Account Credentials</h3>
              <div class="employee-password-method"><span><strong>Set Password Manually</strong><small>Create a password for the employee</small></span></div>
              <div class="employee-password-fields-grid">
                <label class="filter-field"><span>Password <i class="required-field-indicator" aria-hidden="true">*</i></span><div class="employee-password-field"><input id="employee-edit-password" type="password" minlength="8" autocomplete="new-password" required><button id="employee-edit-password-generate" class="employee-password-generate" type="button" aria-label="Generate password" title="Generate password"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="m19 16 .8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z"/></svg></button><button id="employee-edit-password-toggle" class="employee-password-toggle" type="button" aria-label="Show password" title="Show password" aria-pressed="false"><svg class="employee-password-eye-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg><svg class="employee-password-eye-closed" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18M10.6 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a15 15 0 0 1-3.2 4.1M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10 10 0 0 0 4-.8"/></svg></button></div></label>
                <label class="filter-field"><span>Confirm Password <i class="required-field-indicator" aria-hidden="true">*</i></span><div class="employee-password-field"><input id="employee-edit-confirm-password" type="password" minlength="8" autocomplete="new-password" required><button id="employee-edit-confirm-toggle" class="employee-password-toggle" type="button" aria-label="Show confirm password" title="Show confirm password" aria-pressed="false"><svg class="employee-password-eye-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg><svg class="employee-password-eye-closed" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18M10.6 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a15 15 0 0 1-3.2 4.1M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10 10 0 0 0 4-.8"/></svg></button></div></label>
              </div>
            </section>
            <section class="employee-form-section" aria-labelledby="employee-employment-title"><h3 id="employee-employment-title"><span class="employee-form-section-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="14" rx="2"></rect><path d="M8 7V4h8v3M3 12h18m-11 0v2h4v-2"></path></svg></span>Employment Information</h3>
              <div class="employee-form-grid"><label class="filter-field"><span>Department <i class="required-field-indicator" aria-hidden="true">*</i></span><input id="employee-edit-department" type="text" placeholder="Select department" required></label><label class="filter-field"><span>Position <i class="required-field-indicator" aria-hidden="true">*</i></span><input id="employee-edit-position" type="text" placeholder="Select position" required></label></div>
            </section>
            <footer><button class="button secondary-button" type="button" data-employee-edit-cancel>Cancel</button><button id="employee-edit-save" class="button module-primary" type="submit">Save</button></footer>
          </form>
        </dialog>
        <dialog id="employee-reset-password-dialog" class="employee-reset-password-dialog" aria-labelledby="employee-reset-password-title">
          <form id="employee-reset-password-form">
            <header>
              <div>
                <span class="employee-reset-password-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"></path></svg>
                </span>
                <h2 id="employee-reset-password-title">Reset employee password</h2>
              </div>
              <button class="schedule-dialog-close" type="button" data-reset-dialog-close aria-label="Close">×</button>
            </header>
            <p class="employee-reset-password-description">Set a new password for <strong id="employee-reset-password-name"></strong>. Share it with the employee securely.</p>
            <div class="employee-reset-password-fields">
              <label class="filter-field" for="employee-new-password">
                <span>New password <i aria-hidden="true">*</i></span>
                <input id="employee-new-password" type="password" minlength="8" autocomplete="new-password" required>
              </label>
              <label class="filter-field" for="employee-confirm-password">
                <span>Confirm password <i aria-hidden="true">*</i></span>
                <input id="employee-confirm-password" type="password" minlength="8" autocomplete="new-password" required>
              </label>
            </div>
            <p id="employee-reset-password-message" class="employee-reset-password-message" aria-live="polite"></p>
            <div class="employee-reset-password-tools">
              <button id="employee-password-generate" class="button secondary-button employee-password-generate" type="button" aria-label="Generate password" title="Generate password">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"></path><path d="M5.6 9a7 7 0 0 1 11.6-2L20 12M4 12l2.8 5a7 7 0 0 0 11.6-2"></path></svg>
                <span class="sr-only">Generate password</span>
              </button>
              <button id="employee-password-visibility" class="button secondary-button employee-password-visibility" type="button" aria-label="Show passwords" aria-pressed="false" title="Show passwords">
                <svg class="password-eye-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>
                <svg class="password-eye-closed" viewBox="0 0 24 24" aria-hidden="true"><path d="m3 3 18 18M10.6 5.2A10.8 10.8 0 0 1 12 5c6.4 0 10 7 10 7a15 15 0 0 1-3.2 4.1M6.2 6.2C3.5 8 2 12 2 12s3.6 7 10 7a10 10 0 0 0 4-.8"></path></svg>
              </button>
            </div>
            <footer>
              <button class="button secondary-button" type="button" data-reset-dialog-close>Cancel</button>
              <button id="employee-reset-password-submit" class="button module-primary" type="submit">
                <span>Reset password</span>
              </button>
            </footer>
          </form>
        </dialog>
        ` : ""}
        ${key !== "schedules" && key !== "employees" && !(key === "settings" && ["general", "account-security", "schedule-policy", "roles", "notifications", "appearance", "privacy", "retention", "overtime"].includes(id)) && !(key === "tickets" && ["open", "all", "categories", "priorities"].includes(id)) && !(key === "blocking" && (id === "templates" || id === "assign")) && !(key === "assign-device" && ["registration-requests", "assign", "assignments", "history"].includes(id)) && !(key === "devices" && (id === "directory" || id === "register")) ? `
        <div class="panel-heading">
          <div>
            <h2>${escapeHtml(label)}</h2>
            <p class="muted">${escapeHtml(description)}</p>
          </div>
        </div>
        <div class="module-toolbar">
          ${fields.map((field) => {
            if (field === "Status" || field === "Theme mode" || field === "Priority" || field === "Role") {
              return `<label class="filter-field"><span>${escapeHtml(field)}</span><select><option>All</option><option>Active</option><option>Approved</option></select></label>`;
            }
            if (field === "Date from" || field === "Date to" || field === "Date range") {
              return `<label class="filter-field"><span>${escapeHtml(field)}</span><input type="date"></label>`;
            }
            return `<label class="filter-field"><span>${escapeHtml(field)}</span><input type="text" placeholder="${escapeHtml(field)}"></label>`;
          }).join("")}
          <button class="button module-primary" type="button">${key === "settings" ? "Save" : "Apply"}</button>
        </div>
        <div class="configuration-state">
          <div>
            <strong>No ${escapeHtml(description.toLowerCase())} to display</strong>
            <p>Backend connection is required for live LOCTIV records.</p>
          </div>
        </div>
        ` : ""}
      </section>
    `;
    }).join("");

    return `
      ${key === "analytics" ? '<p class="muted log-export-note">Exports demo activity captured in this browser. Supabase audit-log export becomes available after backend connection.</p>' : ""}
      <div class="module-tabs-row${key === "employees" || key === "devices" ? " is-single-page-module" : ""}">
        <section class="module-tabs" role="tablist">${tabButtons}</section>
        ${key !== "employees" && key !== "schedules" && key !== "devices" && key !== "settings" ? `<button id="export-logs" class="button export-logs-button${key === "blocking" || key === "assign-device" ? " secondary-button" : ""}" type="button" aria-label="Export ${escapeHtml(titleFor(key))} records" title="Export ${escapeHtml(titleFor(key))} records"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg>Export Logs</button>` : ""}
      </div>
      ${tabPanels}
      ${key === "tickets" ? `
        <dialog class="ticket-edit-dialog" data-ticket-dialog>
          <form data-ticket-form>
            <header><div><h2 data-ticket-dialog-title>Ticket Details</h2><p class="muted" data-ticket-dialog-subtitle>Review or update an employee support ticket.</p></div><button class="schedule-dialog-close" type="button" data-ticket-close aria-label="Close">×</button></header>
            <input type="hidden" name="id">
            <label class="filter-field" data-ticket-employee-field><span>Employee</span><select name="employee_id" required><option value="">Select employee</option></select></label>
            <label class="filter-field"><span>Subject</span><input name="subject" maxlength="160" required></label>
            <label class="filter-field"><span>Description</span><textarea name="description" rows="5" required></textarea></label>
            <div class="ticket-edit-fields">
              <label class="filter-field"><span>Category</span><select name="category_id" required><option value="">Select category</option></select></label>
              <label class="filter-field"><span>Priority</span><select name="priority_id" required><option value="">Select priority</option></select></label>
            </div>
            <div class="ticket-edit-fields" data-ticket-management-fields>
              <label class="filter-field"><span>Status</span><select name="status"><option value="open">New</option><option value="in_progress">In Progress</option><option value="waiting">Pending</option><option value="resolved">Resolved</option><option value="closed">Closed</option></select></label>
              <label class="filter-field"><span>Assigned To</span><select name="assigned_to"><option value="">Unassigned</option></select></label>
            </div>
            <section class="ticket-conversation" data-ticket-conversation-section hidden aria-label="Ticket conversation">
              <h3>Conversation</h3><div class="ticket-conversation-messages" data-ticket-conversation aria-live="polite"></div>
              <label class="filter-field" data-ticket-reply-field><span>Reply to employee</span><textarea data-ticket-reply rows="3" maxlength="4000" placeholder="Write a reply…"></textarea></label>
              <p class="ticket-reply-message" data-ticket-reply-message aria-live="polite"></p>
              <button class="button module-primary" type="button" data-ticket-reply-send>Send Reply</button>
            </section>
            <p class="ticket-edit-message" data-ticket-form-message aria-live="polite"></p>
            <footer><button class="button secondary-button" type="button" data-ticket-close>Cancel</button><button class="button module-primary" type="submit" data-ticket-save>Save Ticket</button></footer>
          </form>
        </dialog>
      ` : ""}
    `;
  }

  function scheduleTemplateActions(scheduleId) {
    return `
      <details class="schedule-template-actions">
        <summary aria-label="Template settings" title="Template settings">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
            <path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"></path>
            <path d="m19.4 13.5 1.1.85-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.45.84l-.2 1.4h-2.2l-.2-1.4a7.8 7.8 0 0 1-1.45-.84l-1.3.5-1.1-1.9 1.1-.85a7.4 7.4 0 0 1 0-1.68l-1.1-.85 1.1-1.9 1.3.5a7.8 7.8 0 0 1 1.45-.84l.2-1.4h2.2l.2 1.4a7.8 7.8 0 0 1 1.45.84l1.3-.5 1.1 1.9-1.1.85a7.4 7.4 0 0 1 0 1.68Z" transform="translate(-1.5 -1.5)"></path>
          </svg>
        </summary>
        <div class="schedule-template-menu">
          <button class="schedule-template-menu-item" type="button" role="menuitem" data-schedule-id="${escapeHtml(scheduleId)}">Edit</button>
        </div>
      </details>
    `;
  }

  function scheduleTemplatesView() {
    return `
      <div class="schedule-templates-view">
        <header class="panel-heading">
          <div><h2>Schedule Templates</h2><p class="muted">Reusable weekly shifts created by the administrator.</p></div>
          <button id="add-schedule-template" class="button module-primary" type="button"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Create Schedule</button>
        </header>
        <p id="schedule-templates-message" class="schedule-templates-message" aria-live="polite">Connect Supabase to load saved schedule templates.</p>
        <div class="schedule-template-table-wrap">
          <table class="schedule-template-table">
            <thead><tr><th>Template</th><th>Working days</th><th>Shift hours</th><th>Actions</th></tr></thead>
            <tbody id="schedule-templates-body"></tbody>
          </table>
        </div>
      </div>
    `;
  }

  function blockedTemplatesView() {
    return `
      <div class="blocked-templates-view">
        <header class="panel-heading">
          <div>
            <h2>Blocked Website Templates</h2>
            <p class="muted">Create reusable lists of websites to block.</p>
          </div>
        </header>
        <form id="blocked-template-form" class="blocked-template-form" novalidate>
          <div class="blocked-template-form-heading">
            <h3>Create Website Template</h3>
            <p>Group website domains into reusable blocking templates.</p>
          </div>
          <p id="blocked-template-message" class="blocked-template-message form-feedback-banner" aria-live="polite"></p>
          <label class="filter-field">
            <span>Template name</span>
            <input id="blocked-template-name" type="text" maxlength="80" placeholder="e.g. Social media" required>
          </label>
          <label class="filter-field">
            <span>Website domains</span>
            <div class="blocked-template-domain-picker" id="blocked-template-domain-picker">
              <div id="blocked-template-domain-chips" class="blocked-template-domain-chips" role="list" aria-label="Selected website domains" aria-live="polite"></div>
              <input id="blocked-template-domain-entry" type="text" autocomplete="off" aria-label="Add website domain" placeholder="Type a domain and press Enter to add">
            </div>
            <textarea id="blocked-template-domains" hidden></textarea>
            <small>Enter one domain at a time. Press Enter or use a comma to add it. Only listed domains are blocked.</small>
            <small class="blocked-template-examples">Examples: youtube.com, facebook.com, tiktok.com</small>
          </label>
          <div class="blocked-template-form-actions">
            <div class="blocked-template-buttons">
              <button id="blocked-template-cancel" class="button secondary-button" type="button" hidden>Cancel edit</button>
              <button id="blocked-template-save" class="button module-primary" type="submit"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Save Template</button>
            </div>
          </div>
        </form>
        <div class="blocked-template-table-wrap">
          <table class="blocked-template-table">
            <thead><tr><th>Template name</th><th>Websites</th><th>Actions</th></tr></thead>
            <tbody id="blocked-templates-body"></tbody>
          </table>
        </div>
        <p id="blocked-templates-status" class="blocked-templates-status" aria-live="polite"></p>
        <dialog id="blocked-template-view-dialog" class="blocked-template-view-dialog" aria-labelledby="blocked-template-view-title">
          <header>
            <div>
              <span class="blocked-template-view-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"></path><circle cx="12" cy="12" r="3"></circle></svg>
              </span>
              <div><h2 id="blocked-template-view-title">Website template</h2><p id="blocked-template-view-summary" class="muted"></p></div>
            </div>
            <button id="blocked-template-view-close" class="schedule-dialog-close" type="button" aria-label="Close">×</button>
          </header>
          <section aria-labelledby="blocked-template-view-websites-title">
            <h3 id="blocked-template-view-websites-title">Websites in this template</h3>
            <ul id="blocked-template-view-domains" class="blocked-template-view-domains"></ul>
          </section>
          <footer><button class="button module-primary" type="button" data-blocked-template-view-close>Done</button></footer>
        </dialog>
      </div>
    `;
  }

  function websiteScheduleView() {
    return `
      <section class="website-schedule-panel">
        <header class="panel-heading">
          <div>
            <h2>Active schedules</h2>
            <p class="muted">Assign a blocked website template to an employee.</p>
          </div>
          <button id="website-assign-open" class="button module-primary" type="button">Website Assign</button>
        </header>
        <div class="website-assignment-filters">
          <label class="website-assignment-search" aria-label="Search employees or templates">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg>
            <input id="website-assignment-search" type="search" placeholder="Search employees or templates...">
          </label>
          <div class="website-assignment-month-nav" aria-label="Monthly Filter">
            <button id="website-assignment-month-prev" class="website-assignment-month-arrow" type="button" aria-label="Previous month">‹</button>
            <button id="website-assignment-month-picker" class="website-assignment-month-picker" type="button" aria-label="Choose website schedule month">
              <span><strong id="website-assignment-month-title"></strong><small id="website-assignment-month-range"></small></span>
            </button>
            <input id="website-assignment-month-input" class="website-assignment-month-input" type="month" aria-label="Choose website schedule month" tabindex="-1">
            <button id="website-assignment-month-next" class="website-assignment-month-arrow" type="button" aria-label="Next month">›</button>
          </div>
          <label class="website-assignment-filter" aria-label="Filter by schedule type">
            <select id="website-assignment-type-filter">
              <option value="">All Schedule Types</option>
              <option value="fixed-shift">Fixed Shift</option>
              <option value="rotating-shift">Rotating Shift</option>
              <option value="custom-schedule">Custom</option>
            </select>
          </label>
          <label class="website-assignment-filter" aria-label="Filter by website template">
            <select id="website-assignment-template-filter"><option value="">All Templates</option></select>
          </label>
          <label class="website-assignment-filter" aria-label="Assignment Status">
            <select id="website-assignment-status-filter">
              <option value="all" selected>All Statuses</option>
              <option value="active">Active</option>
              <option value="upcoming">Upcoming</option>
              <option value="expired">Expired</option>
            </select>
          </label>
        </div>
        <div class="blocked-template-table-wrap website-assignment-table-wrap">
          <table class="blocked-template-table website-assignment-table">
            <thead><tr><th>Employee</th><th>Website template</th><th>Schedule type</th><th>Shift details</th><th>Effective Period</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody id="website-assignments-body"><tr><td class="blocked-template-empty" colspan="7">Loading active schedules…</td></tr></tbody>
          </table>
        </div>
        <p id="website-assignments-status" class="blocked-templates-status" aria-live="polite"></p>
        <dialog id="website-assignment-view-dialog" class="blocked-template-view-dialog website-assignment-view-dialog">
          <header>
            <div>
              <h2 id="website-assignment-view-title">Website Assignment</h2>
              <p id="website-assignment-view-employee" class="muted"></p>
            </div>
            <button id="website-assignment-view-close" class="schedule-dialog-close" type="button" aria-label="Close">×</button>
          </header>
          <section id="website-assignment-view-content" class="website-assignment-view-content"></section>
          <footer><button class="button module-primary" type="button" data-website-assignment-view-close>Done</button></footer>
        </dialog>
        <dialog id="website-assign-dialog" class="schedule-day-dialog website-assign-dialog">
          <form>
            <header><h2 id="website-assign-title">Website Assign</h2><button id="website-assign-close" class="schedule-dialog-close" type="button" aria-label="Close">×</button></header>
            <p id="website-assign-description" class="muted">Choose an employee and a blocked website template. Scheduled dates and shifts come from the employee’s existing schedule.</p>
            <p id="website-assign-message" class="schedule-bulk-message form-feedback-banner" aria-live="polite"></p>
            <section id="website-assign-current-context" class="website-assign-current-context" aria-label="Current website assignment" hidden>
              <div class="website-assign-context-field">
                <strong>Employee</strong>
                <span id="website-assign-context-employee" class="website-assign-context-value"></span>
              </div>
              <div class="website-assign-context-field">
                <strong>Current Website Template</strong>
                <span class="website-assign-context-value">
                  <span id="website-assign-context-template"></span>
                  <span class="website-assign-current-badge">Current</span>
                </span>
              </div>
            </section>
            <label id="website-assign-employee-field" class="filter-field">
              <span>Employee</span>
              <span class="website-template-select-control">
                <select id="website-assign-employee" aria-hidden="true" tabindex="-1" required hidden><option value="">Choose an employee</option></select>
                <button id="website-assign-employee-trigger" class="website-template-select-trigger" type="button" aria-haspopup="listbox" aria-expanded="false">
                  <span id="website-assign-employee-value">Choose an employee</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
                </button>
                <span id="website-assign-employee-options" class="website-template-select-options website-assign-employee-options" role="listbox" aria-label="Employees" hidden>
                  <input id="website-assign-employee-search" class="website-template-select-search" type="search" placeholder="Search employees…" aria-label="Search employees">
                </span>
              </span>
            </label>
            <label id="website-assign-template-field" class="filter-field">
              <span id="website-assign-template-label">Website template</span>
              <span class="website-template-select-control">
                <select id="website-assign-template" aria-hidden="true" tabindex="-1" required hidden><option value="">Choose a template</option></select>
                <button id="website-assign-template-trigger" class="website-template-select-trigger" type="button" aria-haspopup="listbox" aria-expanded="false">
                  <span id="website-assign-template-value">Choose a template</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
                </button>
                <span id="website-assign-template-options" class="website-template-select-options" role="listbox" aria-labelledby="website-assign-template-label" hidden></span>
              </span>
            </label>
            <p id="website-assign-template-empty" class="website-assign-template-empty" hidden>No other website templates available.</p>
            <section id="website-assign-template-preview" class="website-assign-template-preview" aria-live="polite" hidden>
              <h3>Template preview</h3>
              <p id="website-assign-preview-description" class="muted"></p>
              <div class="website-assign-preview-websites">
                <strong>Blocked websites</strong>
                <ul id="website-assign-preview-domains"></ul>
              </div>
            </section>
            <section id="website-assign-review" class="website-assign-review" aria-labelledby="website-assign-review-title" hidden>
              <div class="website-assign-review-heading">
                <span class="website-assign-review-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M12 3.75 19 6.5v5.1c0 4.1-2.85 7.2-7 8.65-4.15-1.45-7-4.55-7-8.65V6.5l7-2.75Z"></path><path d="m9 12 2 2 4-4"></path></svg>
                </span>
                <div>
                  <h3 id="website-assign-review-title">Review assignment change</h3>
                  <p>Confirm the employee and replacement template before saving.</p>
                </div>
              </div>
              <div class="website-assign-review-employee">
                <span>EMPLOYEE</span>
                <strong id="website-assign-review-employee"></strong>
              </div>
              <div class="website-assign-review-change">
                <div class="website-assign-review-template is-current">
                  <span class="website-assign-review-label">CURRENT TEMPLATE</span>
                  <strong id="website-assign-review-current"></strong>
                </div>
                <span class="website-assign-review-arrow" aria-hidden="true">
                  <svg viewBox="0 0 24 24"><path d="M5 12h14m-6-6 6 6-6 6"></path></svg>
                </span>
                <div class="website-assign-review-template is-new">
                  <span class="website-assign-review-label">NEW TEMPLATE</span>
                  <strong id="website-assign-review-new"></strong>
                </div>
              </div>
              <p class="website-assign-review-note">Only the website assignment will change.</p>
            </section>
            <footer>
              <button id="website-assign-cancel" class="button secondary-button" type="button">Cancel</button>
              <span class="website-assign-footer-actions">
                <button id="website-assign-back" class="button secondary-button" type="button" hidden>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5m7 7-7-7 7-7"></path></svg>
                  <span>Back</span>
                </button>
                <button id="website-assign-continue" class="button module-primary" type="button" hidden disabled>Continue</button>
                <button id="website-assign-save" class="button module-primary" type="button" disabled>
                  <svg class="website-assign-save-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"></path></svg>
                  <span id="website-assign-save-label">Assign</span>
                </button>
              </span>
            </footer>
          </form>
        </dialog>
      </section>
    `;
  }

  function scheduleChartView() {
    return `
      <div class="schedule-chart-view">
        <header class="panel-heading">
          <div><h2>Employee Shift Schedule</h2><p class="muted">Review each employee’s shifts and change the template for any date.</p></div>
          <div class="schedule-header-actions">
            <div class="schedule-range-nav" aria-label="Schedule date range">
              <button id="schedule-week-prev" class="schedule-range-arrow" type="button" aria-label="Previous 7 days" title="Previous 7 days">‹</button>
              <button id="schedule-week-range-picker" class="schedule-week-range-button" type="button" aria-label="Choose the start date for this 7-day range">
                <span id="schedule-week-range" class="schedule-week-range" aria-live="polite"></span>
              </button>
              <input id="schedule-week-start" class="schedule-range-date-input" type="date" aria-label="Choose range start date" tabindex="-1">
              <button id="schedule-week-next" class="schedule-range-arrow" type="button" aria-label="Next 7 days" title="Next 7 days">›</button>
            </div>
            <button id="export-logs" class="button secondary-button export-logs-button" type="button" data-export-scope="shift-schedule" aria-label="Export Shift Schedule records" title="Export Shift Schedule records"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg>Export Logs</button>
            <button id="schedule-add-open" class="button module-primary" type="button"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Add Schedule</button>
          </div>
        </header>
        <div class="schedule-week-toolbar">
          <div class="schedule-week-toolbar-left">
            <div class="schedule-shift-legend" aria-label="Shift types">
              <span><i class="is-day"></i>Day shift</span><span><i class="is-night"></i>Night shift</span><span><i class="is-off"></i>Day off</span><span><i class="is-unassigned"></i>No shift</span>
            </div>
          </div>
          <label class="filter-field schedule-employee-search"><span>Search employee</span><span class="schedule-search-input"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg><input id="schedule-employee-search" type="search" placeholder="Name or employee number"></span></label>
        </div>
        <p id="schedule-chart-message" class="schedule-templates-message form-feedback-banner" aria-live="polite">Loading employee schedules…</p>
        <div id="schedule-chart-list" class="schedule-chart-list">${scheduleChartEmptyView()}</div>
        <dialog id="schedule-add-dialog" class="schedule-day-dialog schedule-add-dialog">
          <form method="dialog">
            <header><h2>Add Schedule</h2><button id="schedule-add-close" class="schedule-dialog-close" type="button" aria-label="Close">×</button></header>
            <p class="muted">Assign employees a schedule for a date range.</p>
            <p id="schedule-bulk-message" class="schedule-bulk-message form-feedback-banner" aria-live="polite"></p>
            <section class="schedule-add-employees" aria-labelledby="schedule-add-employees-label">
              <span id="schedule-add-employees-label" class="schedule-add-field-label">Employees</span>
              <div class="schedule-add-employee-box">
                <button id="schedule-bulk-employee-toggle" class="schedule-add-employee-toggle" type="button" aria-expanded="false" aria-controls="schedule-bulk-employee-picker">
                  <span>Select employee(s)</span><span class="schedule-add-employee-chevron" aria-hidden="true"></span>
                </button>
                <div id="schedule-add-selected-employees" class="schedule-add-selected-employees" aria-label="Selected employees"></div>
                <div id="schedule-bulk-employee-picker" class="schedule-add-employee-picker" hidden>
                  <input id="schedule-bulk-employee-search" class="schedule-add-employee-search" type="search" placeholder="Search employees" aria-label="Search employees">
                  <div id="schedule-bulk-employees" class="schedule-add-employee-list" role="group" aria-label="Select multiple employees"></div>
                </div>
              </div>
            </section>
            <label class="filter-field"><span>Schedule</span><select id="schedule-bulk-template" required><option value="">Choose a schedule</option></select></label>
            <div class="schedule-add-date-range">
              <label class="filter-field"><span>Start date</span><input id="schedule-add-start" type="date" min="0001-01-01" required></label>
              <label class="filter-field"><span>End date</span><input id="schedule-add-end" type="date" min="0001-01-01" required></label>
            </div>
            <label class="filter-field schedule-remark-field"><span>Remark <small>(optional)</small></span><textarea id="schedule-bulk-remark" maxlength="500" rows="3" placeholder="Reason for assigning this template"></textarea></label>
            <footer>
              <button id="schedule-add-cancel" class="button secondary-button" type="button">Cancel</button>
              <button id="schedule-bulk-apply" class="button module-primary" type="button">Save</button>
            </footer>
          </form>
        </dialog>
        <dialog id="schedule-export-dialog" class="schedule-day-dialog schedule-add-dialog" aria-labelledby="schedule-export-title">
          <form id="schedule-export-form">
            <header><h2 id="schedule-export-title">Export Shift Schedule</h2><button id="schedule-export-close" class="schedule-dialog-close" type="button" aria-label="Close">×</button></header>
            <p class="muted">Choose one or more employees and a date range for the Excel report.</p>
            <label class="filter-field"><span id="schedule-export-employee-label">Employee</span>
              <span class="website-template-select-control schedule-export-employee-picker">
                <select id="schedule-export-employee" multiple aria-hidden="true" tabindex="-1" hidden></select>
                <button id="schedule-export-employee-trigger" class="website-template-select-trigger" type="button" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="schedule-export-employee-label schedule-export-employee-value">
                  <span id="schedule-export-employee-value">Select employee(s)</span>
                  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4"></path></svg>
                </button>
                <span id="schedule-export-employee-selected" class="schedule-export-employee-selected" aria-live="polite"></span>
                <div id="schedule-export-employee-options" class="website-template-select-options schedule-export-employee-options" hidden>
                  <input id="schedule-export-employee-search" class="schedule-export-employee-search" type="search" placeholder="Search employees" aria-label="Search employees">
                  <div id="schedule-export-employee-option-list" class="schedule-export-employee-option-list" role="listbox" aria-multiselectable="true" aria-labelledby="schedule-export-employee-label"></div>
                  <span id="schedule-export-employee-empty" class="schedule-export-employee-empty" hidden>No employees match your search.</span>
                </div>
              </span>
            </label>
            <p id="schedule-export-employee-message" class="form-feedback-banner" aria-live="polite" hidden></p>
            <div class="schedule-add-date-range">
              <label class="filter-field"><span>Start date</span><input id="schedule-export-start" type="date" required></label>
              <label class="filter-field"><span>End date</span><input id="schedule-export-end" type="date" required></label>
            </div>
            <footer>
              <button id="schedule-export-cancel" class="button secondary-button" type="button">Cancel</button>
              <button class="button module-primary" type="submit">Export</button>
            </footer>
          </form>
        </dialog>
        <dialog id="schedule-day-dialog" class="schedule-day-dialog">
          <form method="dialog">
            <header><h2 id="schedule-day-dialog-title">Change daily schedule</h2><button class="schedule-dialog-close" type="submit" value="cancel" aria-label="Close">×</button></header>
            <p id="schedule-day-dialog-date" class="muted"></p>
            <p id="schedule-day-message" class="schedule-day-message form-feedback-banner" aria-live="polite"></p>
            <label class="filter-field"><span>Schedule template</span><select id="schedule-day-template"></select></label>
            <p id="schedule-day-preview" class="schedule-day-preview"></p>
            <label class="filter-field schedule-remark-field"><span>Remark <small>(optional)</small></span><textarea id="schedule-day-remark" maxlength="500" rows="3" placeholder="Reason for changing this day's template"></textarea></label>
            <footer>
              <button class="button secondary-button" type="submit" value="cancel">Cancel</button>
              <button id="schedule-day-save" class="button module-primary" type="button">Save day</button>
            </footer>
          </form>
        </dialog>
      </div>
    `;
  }

  function scheduleChartEmptyView() {
    return `
      <div class="schedule-chart-empty-state">
        <strong>No employee schedules to display</strong>
        <span>Connect Supabase and add employees and schedule templates to view the 7-day schedule.</span>
      </div>
    `;
  }

  function scheduleHistoryView() {
    return `
      <section class="schedule-history-view">
        <header class="panel-heading">
          <div><h2>Schedule History / Logs</h2><p class="muted">View previous assignments, schedule changes, and export historical records.</p></div>
          <button id="schedule-history-export" class="button secondary-button" type="button">Export History</button>
        </header>
        <form id="schedule-history-filters" class="schedule-history-filters">
          <label class="filter-field"><span>Employee</span><select id="schedule-history-employee"><option value="">All employees</option></select></label>
          <label class="filter-field"><span>From</span><input id="schedule-history-date-from" type="date"></label>
          <label class="filter-field"><span>To</span><input id="schedule-history-date-to" type="date"></label>
        </form>
        <p id="schedule-history-status" class="audit-status-message" aria-live="polite">Loading schedule history…</p>
        <div class="audit-table-wrap">
          <table class="audit-table schedule-history-table">
            <thead><tr><th>Date &amp; Time</th><th>Employee / Template</th><th>Schedule Date / Day</th><th>Previous Schedule / Rule</th><th>New Schedule / Rule</th><th>Change</th><th>Changed By</th><th>Remark</th></tr></thead>
            <tbody id="schedule-history-body"><tr><td colspan="8">Loading schedule history…</td></tr></tbody>
          </table>
        </div>
        <footer class="audit-pagination schedule-history-pagination">
          <div class="audit-pagination-leading schedule-history-pagination-leading">
            <div class="audit-page-size schedule-history-page-size">
              <button id="schedule-history-page-size-trigger" class="button secondary-button audit-page-size-trigger" type="button" aria-label="Rows per page: ${activeDashboardDefaults.rows_per_page}" aria-haspopup="menu" aria-expanded="false">
                <span id="schedule-history-page-size-label">${activeDashboardDefaults.rows_per_page}</span>
                <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m2 3 4 4 4-4"></path></svg>
              </button>
              <div id="schedule-history-page-size-menu" class="audit-page-size-menu" role="menu" aria-label="Rows per page" hidden>
                ${[10, 25, 50].map((size) => `<button type="button" role="menuitemradio" data-page-size="${size}" aria-checked="${size === activeDashboardDefaults.rows_per_page}">${size}</button>`).join("")}
              </div>
            </div>
            <span id="schedule-history-pagination-summary" class="audit-pagination-summary" aria-live="polite"></span>
          </div>
          <nav class="audit-page-navigation schedule-history-page-navigation" aria-label="Schedule history pages">
            <button id="schedule-history-prev" class="button secondary-button pagination-arrow" type="button" aria-label="Previous page">‹</button>
            <div id="schedule-history-page-buttons" class="audit-page-buttons" aria-label="Schedule history pages"></div>
            <button id="schedule-history-next" class="button secondary-button pagination-arrow" type="button" aria-label="Next page">›</button>
          </nav>
        </footer>
      </section>
    `;
  }

  function idleDetectionSettingsView() {
    return `
      <div class="general-settings-sections">
        <section class="general-settings-section general-settings-work" aria-labelledby="general-work-heading">
          <header class="general-settings-section-heading">
            <div><h2 id="general-work-heading">Work Session &amp; Activity</h2><p class="muted">Configure employee session and activity monitoring behavior.</p></div>
          </header>
          <div class="general-work-content">
            <label class="filter-field general-work-threshold" for="idle-threshold-minutes"><span>Idle Detection Threshold</span><span class="idle-threshold-input"><input id="idle-threshold-minutes" type="number" min="1" max="60" step="1" value="5" required><span>minutes</span></span><small>Mark sessions Idle after no keyboard or mouse activity. Allowed range: 1–60 minutes.</small></label>
            <div class="general-work-toggles">
              <div class="general-work-toggle">
                <div><strong>Session Activity Tracking</strong><small>Monitor employee activity on assigned devices.</small></div>
                <label class="shift-switch" aria-label="Session Activity Tracking"><input id="general-session-tracking" type="checkbox" checked><span></span></label>
              </div>
              <div class="general-work-toggle">
                <div><strong>Activity Status Updates</strong><small>Sync activity status at regular intervals.</small></div>
                <label class="shift-switch" aria-label="Activity Status Updates"><input id="general-auto-sync" type="checkbox" checked><span></span></label>
              </div>
              <p id="general-auto-sync-note" class="muted">Connected extensions apply changes on their next heartbeat, usually within one minute.</p>
            </div>
          </div>
        </section>
        <section class="general-settings-section" aria-labelledby="general-preferences-heading">
          <header class="general-settings-section-heading">
            <div><h2 id="general-preferences-heading">System Preferences</h2><p class="muted">Application-wide language and date/time preferences.</p></div>
          </header>
          <div class="general-settings-controls">
            <label class="filter-field" for="general-time-zone"><span>System Time Zone</span><select id="general-time-zone">
              <option value="Asia/Manila">Asia/Manila</option><option value="UTC">UTC</option><option value="America/New_York">America/New_York</option><option value="Europe/London">Europe/London</option>
            </select><small>Used for displayed system dates and times.</small></label>
            <label class="filter-field" for="general-date-format"><span>Date Format</span><select id="general-date-format">
              <option value="DD/MM/YYYY">DD/MM/YYYY</option><option value="MM/DD/YYYY">MM/DD/YYYY</option><option value="YYYY-MM-DD">YYYY-MM-DD</option>
            </select><small>Choose how dates are displayed.</small></label>
            <label class="filter-field" for="general-time-format"><span>Time Format</span><select id="general-time-format">
              <option value="12-hour">12-hour</option><option value="24-hour">24-hour</option>
            </select><small>Choose how times are displayed.</small></label>
            <label class="filter-field" for="general-language"><span>Default Language</span><select id="general-language">
              <option value="en">English</option>
            </select><small>English is currently the available language.</small></label>
          </div>
        </section>
        <section class="general-settings-section" aria-labelledby="general-dashboard-heading">
          <header class="general-settings-section-heading">
            <div><h2 id="general-dashboard-heading">Dashboard Defaults</h2><p class="muted">Default dashboard and table behavior for the system.</p></div>
          </header>
          <div class="general-settings-controls general-dashboard-controls">
            <label class="filter-field" for="general-landing-page"><span>Default Landing Page</span><select id="general-landing-page">
              ${activeNavigation.map(([key, label]) => `<option value="${escapeHtml(key)}">${escapeHtml(label)}</option>`).join("")}
            </select><small>Used when opening Admin without a selected page.</small></label>
            <label class="filter-field" for="general-rows-per-page"><span>Default Rows Per Page</span><select id="general-rows-per-page">
              <option value="10">10</option><option value="25">25</option><option value="50">50</option>
            </select><small>Initial page size for supported tables.</small></label>
            <label class="filter-field" for="general-dashboard-date-range"><span>Default Dashboard Date Range</span><select id="general-dashboard-date-range">
              <option value="7">Last 7 Days</option><option value="30">Last 30 Days</option><option value="90">Last 90 Days</option>
            </select><small>Controls the dashboard website-usage chart.</small></label>
          </div>
        </section>
        <section class="general-settings-section general-settings-system-info" aria-labelledby="general-system-heading">
          <header class="general-settings-section-heading">
            <div><h2 id="general-system-heading">System Information</h2><p class="muted">Read-only information about this LOCTIV installation.</p></div>
          </header>
          <dl class="general-system-info-list">
            <div><dt>Application Name</dt><dd id="general-system-name">Loading…</dd></div>
            <div><dt>Current System Version</dt><dd id="general-system-version">Loading…</dd></div>
            <div><dt>Environment</dt><dd id="general-system-environment">Loading…</dd></div>
            <div><dt>Last System Update</dt><dd><time id="general-system-last-update">Loading…</time></dd></div>
          </dl>
        </section>
        ${extensionManagementView()}
      </div>
      <footer class="general-settings-footer">
        <p id="general-settings-save-message" class="schedule-templates-message" role="status" aria-live="polite">Loading saved settings…</p>
        <div class="general-settings-footer-actions">
          <button id="demo-data-reset" class="button secondary-button" type="button" ${isLocalAdministratorDemo() ? "" : "hidden"}>Reset Demo Data</button>
          <button id="general-settings-save" class="button module-primary" type="button" disabled><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7"/></svg>Save Changes</button>
        </div>
      </footer>
    `;
  }

  function notificationSettingsView() {
    return `
      <section class="idle-detection-settings" aria-labelledby="notification-settings-heading">
        <header class="panel-heading"><div><h2 id="notification-settings-heading">Notification Preferences</h2><p class="muted">Choose which administrator notifications appear in the dashboard.</p></div></header>
        <div class="idle-detection-fields">
          ${[
            ["ticket", "Ticket notifications", "New replies, assignments, and ticket status changes"],
            ["device-verification", "Device verification notifications", "Registration requests and verification results"],
            ["employee-status", "Employee status notifications", "Clock-in, clock-out, idle, and connection changes"],
            ["overtime", "Overtime notifications", "Overtime and extended work session alerts"],
            ["system-alerts", "System alerts", "Security and system health notifications"]
          ].map(([id, label, description]) => `
            <div class="schedule-policy-toggle">
              <div><strong>${escapeHtml(label)}</strong><small>${escapeHtml(description)}</small></div>
              <label class="shift-switch" aria-label="${escapeHtml(label)}"><input id="notification-${id}" type="checkbox" checked><span></span></label>
            </div>
          `).join("")}
        </div>
        <footer class="schedule-policy-footer">
          <p id="notification-settings-message" class="schedule-templates-message" aria-live="polite">Load notification preferences.</p>
          <button id="notification-settings-save" class="button module-primary" type="button">Save Preferences</button>
        </footer>
      </section>
    `;
  }

  function appearanceSettingsView() {
    return `
      <section class="idle-detection-settings" aria-labelledby="appearance-settings-heading">
        <header class="panel-heading"><div><h2 id="appearance-settings-heading">Appearance</h2><p class="muted">Choose the dashboard color mode.</p></div></header>
        <div class="idle-detection-fields">
          <label class="filter-field"><span>Interface theme</span><select id="appearance-theme">
            <option value="light">Light Mode</option>
            <option value="dark">Dark Mode</option>
            <option value="system">System Default</option>
          </select></label>
        </div>
        <footer class="schedule-policy-footer">
          <p id="appearance-settings-message" class="schedule-templates-message" aria-live="polite">Choose an appearance preference.</p>
          <button id="appearance-settings-save" class="button module-primary" type="button">Save Appearance</button>
        </footer>
      </section>
    `;
  }

  function privacySettingsView() {
    return `
      <section class="idle-detection-settings" aria-labelledby="privacy-settings-heading">
        <header class="panel-heading"><div><h2 id="privacy-settings-heading">Privacy &amp; Browser</h2><p class="muted">Configure browser and privacy monitoring policies.</p></div></header>
        <div class="idle-detection-fields">
          <label class="filter-field"><span>Global Incognito Mode policy</span><select id="privacy-incognito-policy">
            <option value="allow">Allow Incognito</option>
            <option value="warn">Warn when detected</option>
            <option value="block">Block Incognito</option>
          </select></label>
          <div class="schedule-policy-toggle">
            <div><strong>Browser monitoring</strong><small>Monitor and report browser activity for configured devices.</small></div>
            <label class="shift-switch" aria-label="Browser monitoring"><input id="privacy-browser-monitoring" type="checkbox" checked><span></span></label>
          </div>
        </div>
        <footer class="schedule-policy-footer">
          <p id="privacy-settings-message" class="schedule-templates-message" aria-live="polite">Load privacy settings.</p>
          <button id="privacy-settings-save" class="button module-primary" type="button">Save Privacy Settings</button>
        </footer>
      </section>
    `;
  }

  function overtimeSettingsView() {
    return `
      <section class="idle-detection-settings" aria-labelledby="overtime-settings-heading">
        <header class="panel-heading"><div><h2 id="overtime-settings-heading">Work Session &amp; Overtime</h2><p class="muted">Configure overtime limits and automatic work session behavior.</p></div></header>
        <div class="idle-detection-fields">
          <label class="filter-field" for="maximum-overtime-hours"><span>Maximum Overtime Duration</span><span class="idle-threshold-input"><input id="maximum-overtime-hours" type="number" min="1" max="24" step="1" value="2" required><span>hours</span></span></label>
          <div class="schedule-policy-toggle">
            <div><strong>Automatic status detection</strong><small>Automatically detect overtime and idle work session states.</small></div>
            <label class="shift-switch" aria-label="Automatic status detection"><input id="overtime-auto-detect" type="checkbox" checked><span></span></label>
          </div>
          <label class="filter-field" for="heartbeat-timeout-minutes"><span>Heartbeat Timeout</span><span class="idle-threshold-input"><input id="heartbeat-timeout-minutes" type="number" min="1" max="30" step="1" value="2" required><span>minutes</span></span></label>
          <div class="schedule-policy-toggle">
            <div><strong>Device connection monitoring</strong><small>Track connected and disconnected employee devices.</small></div>
            <label class="shift-switch" aria-label="Device connection monitoring"><input id="heartbeat-monitoring-enabled" type="checkbox" checked><span></span></label>
          </div>
        </div>
        <footer class="schedule-policy-footer">
          <p id="overtime-settings-message" class="schedule-templates-message" aria-live="polite">Load work session settings.</p>
          <button id="overtime-settings-save" class="button module-primary" type="button">Save Work Session Settings</button>
        </footer>
      </section>
    `;
  }

  function retentionSettingsView() {
    return `
      <section class="idle-detection-settings" aria-labelledby="data-retention-heading">
        <header class="panel-heading">
          <div><h2 id="data-retention-heading">Data Management / Data Retention</h2><p class="muted">Configure independent automatic cleanup periods.</p></div>
        </header>
        <div class="idle-detection-fields">
          <label class="filter-field" for="ticket-retention-days"><span>Closed / Resolved Ticket Retention</span><input id="ticket-retention-days" type="number" min="0" max="2000000" step="1" value="0" required><small id="ticket-retention-status" class="muted">Disabled</small></label>
          <p class="muted">Enter how many days to keep closed or resolved tickets. Tickets created or updated within the last 2 hours are protected. Eligible tickets older than this are deleted during scheduled cleanup (every 30 minutes). For example, 30 keeps them for 30 days. Set to 0 to disable automatic cleanup.</p>

          <label class="filter-field" for="assignment-history-retention-days"><span>Assignment History Retention</span><input id="assignment-history-retention-days" type="number" min="0" max="2000000" step="1" value="0" required><small id="assignment-history-retention-status" class="muted">Disabled</small></label>
          <p class="muted">Enter how many days to keep ended, terminated, or rejected assignments. Assignments created or updated within the last 2 hours are protected. Eligible records are deleted during scheduled cleanup (every 30 minutes). For example, 30 keeps them for 30 days. Set to 0 to disable automatic cleanup.</p>

          <label class="filter-field" for="device-registration-retention-days"><span>Device Registration Request Retention</span><input id="device-registration-retention-days" type="number" min="0" max="2000000" step="1" value="0" required><small id="device-registration-retention-status" class="muted">Disabled</small></label>
          <p class="muted">Enter how many days to keep resolved device registration requests. Pending and active requests are not removed; requests created or resolved within the last 2 hours are protected. Older resolved records are deleted during scheduled cleanup (every 30 minutes). Set to 0 to disable automatic cleanup.</p>

          <label class="filter-field" for="audit-trail-retention-days"><span>Audit Trail Retention</span><input id="audit-trail-retention-days" type="number" min="0" max="2000000" step="1" value="0" required><small id="audit-trail-retention-status" class="muted">Disabled</small></label>
          <p class="muted">Enter how many days to keep audit trail records, including automatic cleanup entries. Records created within the last 2 hours are protected. Saving runs cleanup immediately; scheduled cleanup also runs every 30 minutes. Set to 0 to disable automatic cleanup.</p>
        </div>
        <footer class="schedule-policy-footer">
          <p id="retention-message" class="schedule-templates-message" aria-live="polite">Load current retention settings from Supabase.</p>
          <div class="retention-actions">
            <button id="retention-run-cleanup" class="button secondary-button" type="button">Run Cleanup Now</button>
            <button id="retention-save" class="button module-primary" type="button">Save Retention Settings</button>
          </div>
        </footer>
      </section>
    `;
  }

  function scheduleSettingsView() {
    return `
      <div class="schedule-policy-settings">
        <header class="panel-heading">
          <div><h2>Night-shift policy</h2><p class="muted">Set the night-shift time window and how overnight shifts are detected.</p></div>
        </header>
        <div class="schedule-policy-fields">
          <label class="filter-field"><span>Night window starts</span><input id="night-policy-start" type="time" value="22:00"></label>
          <label class="filter-field"><span>Night window ends</span><input id="night-policy-end" type="time" value="06:00"></label>
          <div class="schedule-policy-toggle">
            <div><strong>Automatically detect overnight shifts</strong><small>Mark shifts as overnight when the end time is earlier than the start time.</small></div>
            <label class="shift-switch" aria-label="Automatically detect overnight shifts"><input id="night-policy-auto-detect" type="checkbox" checked><span></span></label>
          </div>
        </div>
        <footer class="schedule-policy-footer">
          <p id="night-policy-message" class="schedule-templates-message" aria-live="polite">Connect Supabase to load and save shared schedule settings.</p>
          <button id="night-policy-save" class="button module-primary" type="button">Save Policy</button>
        </footer>
      </div>
    `;
  }

  const laptopLifecyclePermissionDefinitions = [
    { key: "devices.archive", label: "Archive Laptop", description: "Archive an available laptop with history." },
    { key: "devices.unarchive", label: "Unarchive Laptop", description: "Restore an archived laptop to Available." },
    { key: "devices.delete_permanently", label: "Permanently Delete Laptop", description: "Permanently delete a laptop when it has no history or dependencies." }
  ];

  function laptopLifecyclePermissionSettingsView() {
    return `
      <section class="laptop-permission-settings" aria-labelledby="laptop-permission-heading">
        <header class="panel-heading">
          <div><h2 id="laptop-permission-heading">Laptop Management</h2><p class="muted">Administrators always have full access. Configure these permissions for IT Staff.</p></div>
        </header>
        <label class="filter-field laptop-permission-role"><span>Role</span><select id="laptop-permission-role"><option value="it_staff">IT Staff</option></select></label>
        <div class="laptop-permission-list">
          ${laptopLifecyclePermissionDefinitions.map(({ key, label, description }) => `
            <label class="laptop-permission-row">
              <span><strong>${escapeHtml(label)}</strong><small>${escapeHtml(description)}</small></span>
              <span class="shift-switch"><input type="checkbox" data-laptop-permission="${escapeHtml(key)}" disabled><span></span></span>
            </label>
          `).join("")}
        </div>
        <p id="laptop-permission-message" class="schedule-templates-message" aria-live="polite">Loading laptop permissions…</p>
      </section>
    `;
  }

  const individualPermissionModules = [
    ["dashboard", "Dashboard", "Overview and notification access", [
      ["dashboard.view", "View Dashboard Data"], ["dashboard.notifications.view", "View Notifications"], ["dashboard.activities.view", "View Recent Activities"]
    ]],
    ["analytics", "Analytics", "Reports and usage insights", [
      ["analytics.view", "View Analytics"], ["analytics.employee_usage.view", "View Employee Usage"], ["analytics.website_usage.view", "View Website Usage"],
      ["analytics.device_stats.view", "View Device Statistics"], ["analytics.export", "Export Analytics"]
    ]],
    ["schedule", "Schedule", "Work schedule management", [
      ["schedules.view", "View Schedules"], ["schedules.create", "Create Schedules"], ["schedules.edit", "Edit Schedules"], ["schedules.delete", "Delete Schedules"]
    ]],
    ["blocking", "Website Blocking Schedule", "Blocking templates and schedules", [
      ["blocking.view", "View Website Blocking Schedules"], ["blocking.create", "Create Blocking Schedules"], ["blocking.edit", "Edit Blocking Schedules"],
      ["blocking.delete", "Delete Blocking Schedules"], ["blocking.assign", "Assign Blocking Schedules"]
    ]],
    ["employees", "Employee", "Employee directory access", [
      ["employees.view", "View Employees"], ["employees.create", "Add Employees"], ["employees.edit", "Edit Employee Information"],
      ["employees.delete", "Delete Employees"], ["employees.export", "Export Employee Records"]
    ]],
    ["devices", "Device", "Laptop inventory and verification", [
      ["devices.view", "View Devices"], ["devices.register", "Register Devices"], ["devices.edit", "Edit Device Information"],
      ["devices.approve", "Approve Device Verification"], ["devices.reject", "Reject Device Verification"], ["devices.delete", "Delete Devices"],
      ["devices.archive", "Archive Laptop"], ["devices.unarchive", "Unarchive Laptop"], ["devices.delete_permanently", "Permanently Delete Laptop"]
    ]],
    ["assign_device", "Assign Employee", "Assignments and assignment history", [
      ["assignments.view", "View Assignments"], ["assignments.create", "Create Assignments"], ["assignments.edit", "Edit Assignments"],
      ["assignments.terminate", "Terminate Assignments"], ["assignment_history.view", "View Assignment History"]
    ]],
    ["tickets", "Ticket", "Ticket operations and responses", [
      ["tickets.view", "View Tickets"], ["tickets.create", "Create Tickets"], ["tickets.edit", "Edit Tickets"], ["tickets.assign", "Assign Tickets"],
      ["tickets.respond", "Respond to Tickets"], ["tickets.status", "Change Ticket Status"], ["tickets.resolve", "Resolve Tickets"],
      ["tickets.close", "Close Tickets"], ["tickets.delete", "Delete Tickets"]
    ]],
    ["settings", "Settings", "System configuration access", [
      ["settings.view", "View Settings"], ["settings.general.edit", "Change General Settings"], ["settings.preferences.manage", "Manage System Preferences"],
      ["settings.theme.edit", "Change Theme"], ["settings.retention.manage", "Manage Retention and Cleanup Settings"]
    ]],
    ["audit", "Audit Trail", "Audit records and exports", [
      ["audit.view", "View Audit Logs"], ["audit.filter", "Search and Filter Audit Logs"], ["audit.export", "Export Audit Logs"]
    ]]
  ];

  const individualPermissionPages = {
    dashboard: [
      ["overview", "Overview", ["dashboard.view"]],
      ["notifications", "Notifications", ["dashboard.notifications.view"]],
      ["recent_activities", "Recent Activities", ["dashboard.activities.view"]]
    ],
    analytics: [
      ["overview", "Overview", ["analytics.view"]],
      ["employee_usage", "Employee Usage", ["analytics.employee_usage.view"]],
      ["website_usage", "Website Usage", ["analytics.website_usage.view"]],
      ["device_statistics", "Device Statistics", ["analytics.device_stats.view"]],
      ["reports", "Reports", ["analytics.export"]]
    ],
    schedule: [
      ["shift_schedules", "Shift Schedule", ["schedules.view", "schedules.create", "schedules.edit", "schedules.delete"]],
      ["templates", "Schedule Templates", []],
      ["create", "Create Schedule", []],
      ["history", "Schedule History / Logs", []]
    ],
    blocking: [
      ["blocking_schedules", "Website Schedule", ["blocking.view", "blocking.create", "blocking.edit", "blocking.delete", "blocking.assign"]],
      ["templates", "Blocked Templates", []]
    ],
    employees: [
      ["employee_directory", "Employees", ["employees.view", "employees.create", "employees.edit", "employees.delete", "employees.export"]]
    ],
    devices: [
      ["laptop_inventory", "Device Inventory", ["devices.view", "devices.register", "devices.edit", "devices.delete", "devices.archive", "devices.unarchive", "devices.delete_permanently"]],
      ["device_verification", "Device Verification", ["devices.approve", "devices.reject"]]
    ],
    assign_device: [
      ["active_assignments", "Active Assignments", ["assignments.view", "assignments.create", "assignments.edit", "assignments.terminate"]],
      ["assignment_history", "Assignment History", ["assignment_history.view"]],
      ["registration_requests", "Device Registration Requests", []]
    ],
    tickets: [
      ["ticket_management", "Open Tickets", ["tickets.view", "tickets.create", "tickets.edit", "tickets.assign", "tickets.respond", "tickets.status", "tickets.resolve", "tickets.close", "tickets.delete"]],
      ["all", "Ticket Records", []],
      ["categories", "Categories", []],
      ["priorities", "Priority", []]
    ],
    settings: [
      ["general", "General", ["settings.view", "settings.general.edit"]],
      ["preferences", "System Preferences", ["settings.preferences.manage"]],
      ["schedule_policy", "Schedule Policy", []],
      ["notifications", "Notifications", []],
      ["theme", "Appearance", ["settings.theme.edit"]],
      ["privacy", "Privacy & Data", []],
      ["retention", "Retention", ["settings.retention.manage"]],
      ["overtime", "Overtime", []]
    ],
    audit: [
      ["audit_trail", "Audit Trail", ["audit.view", "audit.filter", "audit.export"]]
    ]
  };

  const permissionStateMarkup = (permissionKey, label, level) => `
    <div class="employee-permission-row employee-hierarchy-control" data-permission-row="${permissionKey}" data-permission-level="${level}">
      <span>${escapeHtml(label)}</span>
      <div class="employee-permission-states" role="radiogroup" aria-label="${escapeHtml(label)} state">
        <label class="employee-state inherited"><input type="radio" name="${permissionKey}" value="inherited" checked><span>Inherited</span></label>
        <label class="employee-state allowed"><input type="radio" name="${permissionKey}" value="allowed"><span>Allowed</span></label>
        <label class="employee-state denied"><input type="radio" name="${permissionKey}" value="denied"><span>Denied</span></label>
      </div>
    </div>
  `;

  function individualEmployeePermissionsView() {
    const moduleCards = individualPermissionModules.map(([moduleKey, name, description, permissions], index) => `
      <details class="employee-module-card" data-employee-module="${moduleKey}" ${index === 0 ? "open" : ""}>
        <summary>
          <span class="employee-module-name"><strong>${escapeHtml(name)}</strong><small>${escapeHtml(description)}</small></span>
          <span class="employee-module-count">${1 + permissions.length + individualPermissionPages[moduleKey].length} permissions</span>
          <span class="employee-module-status is-inherited" data-module-status="${moduleKey}" title="All permissions follow the default IT Staff role configuration.">Inherited</span>
          <span class="employee-module-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div class="employee-module-body">
          <div class="employee-module-actions">
            <button type="button" class="button secondary-button" data-module-action="select" data-module="${moduleKey}">Select All</button>
            <button type="button" class="button secondary-button" data-module-action="clear" data-module="${moduleKey}">Clear All</button>
            <button type="button" class="button secondary-button" data-module-action="reset" data-module="${moduleKey}">Reset Module</button>
          </div>
          <p class="employee-permission-restriction-note" data-module-restriction="${moduleKey}" hidden>
            This module is restricted. Allow module access to edit page and action permissions.
          </p>
          <div class="employee-permission-hierarchy">
            ${permissionStateMarkup(`${moduleKey}.access`, "Module Access", "module")}
            ${individualPermissionPages[moduleKey].map(([pageKey, pageName, pagePermissionKeys]) => {
              const pagePermissions = permissions.filter(([permissionKey]) => pagePermissionKeys.includes(permissionKey));
              return `
                <section class="employee-permission-page" data-permission-page="${moduleKey}.${pageKey}">
                  <header class="employee-permission-page-heading">
                    <h3>${escapeHtml(pageName)}</h3>
                    <span>Page / tab visibility</span>
                  </header>
                  ${permissionStateMarkup(`${moduleKey}.pages.${pageKey}.access`, `${pageName} Page Access`, "page")}
                  ${pagePermissions.length ? `
                    <h4 class="employee-permission-action-heading">Action Permissions</h4>
                    <div class="employee-permission-list">
                      ${pagePermissions.map(([permissionKey, label]) => permissionStateMarkup(permissionKey, label, "action")).join("")}
                    </div>
                  ` : ""}
                </section>
              `;
            }).join("")}
          </div>
        </div>
      </details>
    `).join("");

    return `
      <article class="role-access-card individual-permissions-card" aria-labelledby="individual-permissions-heading">
        <header class="panel-heading">
          <div><h2 id="individual-permissions-heading">Individual Employee Assignment</h2><p class="muted">Set individual permission overrides for active IT Staff accounts.</p></div>
        </header>
        <div class="individual-permissions-layout">
          <aside class="employee-selection-panel">
            <div class="employee-selection-heading"><h2>IT Staff</h2><span data-employee-count>0</span></div>
            <label class="employee-directory-search"><span class="employee-search-input">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg>
              <input id="employee-permission-search" type="search" placeholder="Search IT Staff by name, ID, or email">
            </span></label>
            <div id="employee-permission-list" class="employee-permission-list-panel" aria-live="polite"></div>
          </aside>
          <section class="employee-permission-config">
            <header class="employee-permission-header">
              <div><span class="muted">Selected IT Staff member</span><h2 id="selected-employee-name">Select an IT Staff member</h2><p id="selected-employee-details" class="muted">Choose an active IT Staff member to manage permissions.</p></div>
              <span id="selected-employee-role" class="role-access-status" hidden></span>
            </header>
            <div id="employee-permission-modules" class="employee-permission-modules">            ${moduleCards}
            </div>
            <footer class="employee-permission-footer">
              <div class="employee-permission-footer-status">
                <span id="employee-permission-dirty-status" class="employee-permission-dirty-status" aria-live="polite">No unsaved changes</span>
                <p id="employee-permission-message" class="schedule-templates-message" aria-live="polite">No employee selected.</p>
              </div>
              <div>
                <button id="employee-permission-reset-all" class="button secondary-button" type="button" disabled>Reset to Role Defaults</button>
                <button id="employee-permission-cancel" class="button secondary-button" type="button" disabled>Discard Changes</button>
                <button id="employee-permission-save" class="button module-primary" type="button" disabled>Save Changes</button>
              </div>
            </footer>
          </section>
        </div>
      </article>
    `;
  }

  function globalAccessSettingsView() {
    return `
      <article class="role-access-card global-access-settings-card" aria-labelledby="global-access-settings-heading">
        <header class="panel-heading">
          <div><h2 id="global-access-settings-heading">Global Access Settings</h2><p class="muted">These settings apply system-wide and are saved separately from individual employee permissions.</p></div>
        </header>
        <div class="global-access-settings-list">
          <details class="employee-module-card extension-demo-access-module" open>
            <summary>
              <span class="employee-module-name"><strong id="extension-demo-access-heading">Demo Access</strong><small>Global</small></span>
              <span class="employee-module-count">1 setting</span>
              <span class="employee-module-status">System-wide</span>
              <span class="employee-module-chevron" aria-hidden="true">⌄</span>
            </summary>
            <div class="employee-module-body">
              <p class="muted extension-demo-access-description">Controls Demo sign-in for every extension user, independently of employee overrides.</p>
              <label class="laptop-permission-row">
                <span><strong>Demo Environment Access</strong><small>Demo uses local sample accounts and data. Live sign-in remains connected to production.</small></span>
                <select id="extension-demo-access-select" class="role-assignment-select" aria-label="Demo Environment Access" disabled>
                  <option value="enabled">Enable</option>
                  <option value="disabled">Disable</option>
                </select>
              </label>
              <p id="extension-demo-access-message" class="role-access-message" role="status" aria-live="polite">Loading extension demo access…</p>
            </div>
          </details>
          <details class="employee-module-card employee-profile-global-card">
            <summary>
              <span class="employee-module-name"><strong>Own Profile</strong><small>Personal account details</small></span>
              <span class="employee-module-count">1 permission</span>
              <span class="employee-module-status">System-wide</span>
              <span class="employee-module-chevron" aria-hidden="true">⌄</span>
            </summary>
            <div class="employee-module-body">
              <p class="muted employee-profile-global-description">Controls profile editing for every active IT Staff member and Administrator. This setting is global and cannot be changed per employee.</p>
              <label class="laptop-permission-row">
                <span><strong>Edit Own Profile</strong><small>Applies to active IT Staff members and Administrators.</small></span>
                <select id="own-profile-access-select" class="role-assignment-select" aria-label="Own Profile editing access" disabled>
                  <option value="enabled">Enable</option>
                  <option value="disabled">Disable</option>
                </select>
              </label>
              <p id="own-profile-access-message" class="role-access-message" role="status" aria-live="polite">Loading Own Profile access…</p>
            </div>
          </details>
        </div>
        <footer class="global-access-settings-footer">
          <p id="global-access-settings-status" class="role-access-message" aria-live="polite">No unsaved global changes.</p>
          <div>
            <button id="global-access-settings-cancel" class="button secondary-button" type="button" disabled>Discard Changes</button>
            <button id="global-access-settings-save" class="button module-primary" type="button" disabled>Save Global Settings</button>
          </div>
        </footer>
      </article>
    `;
  }

  function roleAccessOverviewView() {
    return `
      <section class="role-access-workspace" aria-label="Role and employee access management">
        <div class="role-access-inner-tabs" role="tablist" aria-label="Role access tabs">
          <button class="role-access-tab active" type="button" role="tab" aria-selected="true" data-role-access-tab="role-permissions">Role Permissions</button>
          <button class="role-access-tab" type="button" role="tab" aria-selected="false" data-role-access-tab="employee-permissions">Individual Employee Assignment</button>
        </div>
        <section class="role-access-tab-panel active" data-role-access-panel="role-permissions" role="tabpanel">
          ${globalAccessSettingsView()}
          <div class="role-access-overview" aria-labelledby="role-access-overview-heading">
            <article class="role-access-card">
              <header class="panel-heading">
                <div><h2 id="role-access-overview-heading">Roles</h2><p class="muted">Review access granted to each account role.</p></div>
              </header>
              <div class="role-access-table-wrap">
                <table class="role-access-table">
                  <thead><tr><th>Role</th><th>Granted permissions</th><th>Members</th><th>Actions</th></tr></thead>
                  <tbody data-role-access-rows><tr><td colspan="4">Loading roles…</td></tr></tbody>
                </table>
              </div>
              <p class="role-access-message" data-role-access-message aria-live="polite">Loading role access…</p>
            </article>
            <article class="role-access-card">
              <header class="panel-heading role-assignment-heading">
                <div><h2>User role assignments</h2><p class="muted">Current role assignments and account status.</p></div>
              </header>
              <label class="role-assignment-search" aria-label="Search user role assignments">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg>
                <input id="role-assignment-search" type="search" placeholder="Search name, email, or role" autocomplete="off">
              </label>
              <div class="role-access-table-wrap role-assignment-table-wrap">
                <table class="role-access-table role-assignment-table">
                  <thead><tr><th>User</th><th>Email</th><th>Assigned role</th><th>Status</th><th>Actions</th></tr></thead>
                  <tbody data-role-assignment-rows><tr><td colspan="5">Loading assignments…</td></tr></tbody>
                </table>
              </div>
              <p class="role-assignment-message" data-role-assignment-message aria-live="polite">Loading user assignments…</p>
            </article>
          </div>
        </section>
        <section class="role-access-tab-panel" data-role-access-panel="employee-permissions" role="tabpanel" hidden>
          ${individualEmployeePermissionsView()}
        </section>
      </section>
    `;
  }

  const defaultScheduleNightPolicy = {
    window_start: "22:00",
    window_end: "06:00",
    auto_detect_overnight: true
  };

  function setMonitoringSyncStatus(text, state) {
    const status = document.querySelector("#monitoring-sync-status");
    if (!status) return;
    status.setAttribute("aria-label", text);
    status.classList.toggle("is-active", state === "active");
    status.classList.toggle("is-paused", state === "paused");
    status.classList.toggle("is-pending", state === "pending");
    status.classList.toggle("is-error", state === "error");
    status.querySelector("span:last-child").textContent = text;
  }

  function bindGeneralSettings() {
    renderGeneralSystemInformation();
    const thresholdInput = document.querySelector("#idle-threshold-minutes");
    const syncToggle = document.querySelector("#general-auto-sync");
    const trackingToggle = document.querySelector("#general-session-tracking");
    const preferenceControls = {
      time_zone: document.querySelector("#general-time-zone"),
      date_format: document.querySelector("#general-date-format"),
      time_format: document.querySelector("#general-time-format"),
      language: document.querySelector("#general-language")
    };
    const dashboardControls = {
      landing_page: document.querySelector("#general-landing-page"),
      rows_per_page: document.querySelector("#general-rows-per-page"),
      date_range_days: document.querySelector("#general-dashboard-date-range")
    };
    const saveButton = document.querySelector("#general-settings-save");
    const resetDemoButton = document.querySelector("#demo-data-reset");
    const message = document.querySelector("#general-settings-save-message");
    if (!thresholdInput || !syncToggle || !trackingToggle || !saveButton || !message
      || Object.values(preferenceControls).some((control) => !control)
      || Object.values(dashboardControls).some((control) => !control)) return;

    let savedValues = null;
    let loadedHeartbeatSettings = {};
    const readControls = (controls) => Object.fromEntries(
      Object.entries(controls).map(([key, control]) => [key, key === "rows_per_page" || key === "date_range_days" ? Number(control.value) : control.value])
    );
    const currentValues = () => ({
      idleMinutes: thresholdInput.value,
      syncEnabled: syncToggle.checked,
      trackingEnabled: trackingToggle.checked,
      systemPreferences: readControls(preferenceControls),
      dashboardDefaults: readControls(dashboardControls)
    });
    const sameValue = (left, right) => JSON.stringify(left) === JSON.stringify(right);
    const setMessage = (text, isError = false, isSuccess = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
      message.classList.toggle("is-success", isSuccess);
    };
    const hasUnsavedChanges = () => {
      if (savedValues === null) return false;
      const current = currentValues();
      return current.idleMinutes !== savedValues.idleMinutes
        || (!syncToggle.disabled && current.syncEnabled !== savedValues.syncEnabled)
      || (!trackingToggle.disabled && current.trackingEnabled !== savedValues.trackingEnabled)
        || !sameValue(current.systemPreferences, savedValues.systemPreferences)
        || !sameValue(current.dashboardDefaults, savedValues.dashboardDefaults);
    };
    const updateDirtyState = () => {
      const dirty = hasUnsavedChanges();
      saveButton.disabled = !dirty;
      setMessage(dirty ? "Unsaved changes" : "Settings are up to date.");
    };
    window.removeEventListener("beforeunload", window.loctivGeneralSettingsBeforeUnload);
    window.removeEventListener("hashchange", window.loctivGeneralSettingsHashChange);
    window.loctivGeneralSettingsBeforeUnload = (event) => {
      if (!hasUnsavedChanges()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    let currentSettingsHash = location.hash;
    window.loctivGeneralSettingsHashChange = () => {
      if (!hasUnsavedChanges()) {
        currentSettingsHash = location.hash;
        return;
      }
      if (window.confirm("You have unsaved General Settings changes. Leave without saving?")) {
        window.removeEventListener("hashchange", window.loctivGeneralSettingsHashChange);
        window.removeEventListener("beforeunload", window.loctivGeneralSettingsBeforeUnload);
        return;
      }
      const url = new URL(location.href);
      url.hash = currentSettingsHash;
      history.replaceState(null, "", url.href);
      render();
    };
    if (resetDemoButton) {
      resetDemoButton.addEventListener("click", async () => {
        if (!isLocalAdministratorDemo()) return;
        if (!await showAppConfirm("Reset all demo records and settings to their original sample data?", "Reset")) return;
        window.LOCTIV_DATA_SERVICE.resetDemoData();
      });
    }

    window.addEventListener("beforeunload", window.loctivGeneralSettingsBeforeUnload);
    window.addEventListener("hashchange", window.loctivGeneralSettingsHashChange);
    const load = async () => {
      try {
        let idleMinutes;
        let systemPreferences = { ...defaultSystemPreferences };
        let dashboardDefaults = { ...defaultDashboardDefaults };
        if (isLocalAdministratorDemo()) {
          const settings = readDemoSettings();
          idleMinutes = Number(settings.idle_detection_threshold?.minutes);
          systemPreferences = settings.system_preferences || systemPreferences;
          dashboardDefaults = settings.dashboard_defaults || dashboardDefaults;
          syncToggle.checked = true;
          syncToggle.disabled = true;
          trackingToggle.checked = true;
          trackingToggle.disabled = true;
          document.querySelector("#general-auto-sync-note").textContent =
            "Local demo monitoring is simulated; these controls require a configured deployment.";
        } else {
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            throw new Error("Connect Supabase to load and save General Settings.");
          }
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in as an administrator to manage General Settings.");
          const [threshold, settingRows] = await Promise.all([
            window.LOCTIV_SUPABASE.rpc("get_idle_detection_settings", {}, session),
            window.LOCTIV_SUPABASE.query("system_settings", {
              select: "key,value",
              key: "in.(heartbeat_settings,system_preferences,dashboard_defaults)",
              order: "key.asc"
            }, session)
          ]);
          const settingsByKey = new Map(settingRows.map((row) => [row.key, row.value]));
          idleMinutes = Number(threshold);
          loadedHeartbeatSettings = settingsByKey.get("heartbeat_settings") || {};
          syncToggle.checked = loadedHeartbeatSettings.sync_enabled ?? true;
          trackingToggle.checked = loadedHeartbeatSettings.monitoring_enabled ?? true;
          systemPreferences = settingsByKey.get("system_preferences") || systemPreferences;
          dashboardDefaults = settingsByKey.get("dashboard_defaults") || dashboardDefaults;
        }
        applyGeneralSettingsCache(systemPreferences, dashboardDefaults);
        thresholdInput.value = String(Number.isInteger(idleMinutes) && idleMinutes >= 1 && idleMinutes <= 60 ? idleMinutes : 5);
        Object.entries(preferenceControls).forEach(([key, control]) => {
          control.value = activeSystemPreferences[key];
        });
        Object.entries(dashboardControls).forEach(([key, control]) => {
          control.value = String(activeDashboardDefaults[key]);
        });
        savedValues = currentValues();
        saveButton.disabled = true;
        setMessage("Settings loaded.");
      } catch (error) {
        setMessage(error.message || "Unable to load General Settings.", true);
      }
    };

    thresholdInput.addEventListener("input", () => {
      thresholdInput.setCustomValidity("");
      updateDirtyState();
    });
    syncToggle.addEventListener("change", updateDirtyState);
    trackingToggle.addEventListener("change", updateDirtyState);
    [...Object.values(preferenceControls), ...Object.values(dashboardControls)].forEach((control) => {
      control.addEventListener("change", updateDirtyState);
    });
    saveButton.addEventListener("click", async () => {
      const minutes = Number(thresholdInput.value);
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60) {
        thresholdInput.setCustomValidity("Enter a whole number from 1 to 60 minutes.");
        thresholdInput.reportValidity();
        setMessage("Enter a whole number from 1 to 60 minutes.", true);
        return;
      }
      thresholdInput.setCustomValidity("");
      saveButton.disabled = true;
      setMessage("Saving General Settings…");
      try {
        const values = currentValues();
        if (isLocalAdministratorDemo()) {
          const settings = readDemoSettings();
          if (values.idleMinutes !== savedValues?.idleMinutes) {
            settings.idle_detection_threshold = { minutes };
          }
          settings.system_preferences = values.systemPreferences;
          settings.dashboard_defaults = values.dashboardDefaults;
          writeDemoSettings(settings);
          applyGeneralSettingsCache(values.systemPreferences, values.dashboardDefaults);
          savedValues = values;
          setMessage("General Settings saved.", false, true);
          showActionFeedback("General Settings saved.");
          return;
        }
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to save General Settings.");
        const updates = [];
        if (values.idleMinutes !== savedValues?.idleMinutes) {
          updates.push({
            key: "idle_detection_threshold",
            value: { minutes },
            updated_by: session.user.id
          });
        }
        if (!syncToggle.disabled && (
          values.syncEnabled !== savedValues?.syncEnabled
          || values.trackingEnabled !== savedValues?.trackingEnabled
        )) {
          updates.push({
            key: "heartbeat_settings",
            value: {
              ...loadedHeartbeatSettings,
              sync_enabled: values.syncEnabled,
              monitoring_enabled: values.trackingEnabled
            },
            updated_by: session.user.id
          });
        }
        if (!sameValue(values.systemPreferences, savedValues?.systemPreferences)) {
          updates.push({
            key: "system_preferences",
            value: values.systemPreferences,
            updated_by: session.user.id
          });
        }
        if (!sameValue(values.dashboardDefaults, savedValues?.dashboardDefaults)) {
          updates.push({
            key: "dashboard_defaults",
            value: values.dashboardDefaults,
            updated_by: session.user.id
          });
        }
        if (!updates.length) {
          saveButton.disabled = true;
          setMessage("Settings are up to date.");
          return;
        }
        const saved = await window.LOCTIV_SUPABASE.upsert("system_settings", updates, "key", session);
        if (saved.length !== updates.length) throw new Error("Supabase did not confirm all changed General Settings.");
        loadedHeartbeatSettings = {
          ...loadedHeartbeatSettings,
          ...(values.syncEnabled !== savedValues?.syncEnabled ? { sync_enabled: values.syncEnabled } : {}),
          ...(values.trackingEnabled !== savedValues?.trackingEnabled
            ? { monitoring_enabled: values.trackingEnabled }
            : {})
        };
        applyGeneralSettingsCache(values.systemPreferences, values.dashboardDefaults);
        savedValues = values;
        setMessage("General Settings saved.", false, true);
        showActionFeedback("General Settings saved.");
        await refreshMonitoringSyncStatus();
      } catch (error) {
        saveButton.disabled = false;
        setMessage(error.message || "Unable to save General Settings.", true);
      }
    });
    load();
  }

  async function refreshMonitoringSyncStatus() {
    if (!document.querySelector("#monitoring-sync-status")) return;
    try {
      if (isLocalAdministratorDemo()) {
        setMonitoringSyncStatus("Auto Sync: Simulated demo", "pending");
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        setMonitoringSyncStatus("Auto Sync: Unavailable", "error");
        return;
      }
      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error("Administrator session is unavailable.");
      const [settings, heartbeats] = await Promise.all([
        window.LOCTIV_SUPABASE.query("system_settings", {
          select: "value",
          key: "eq.heartbeat_settings",
          limit: "1"
        }, session),
        window.LOCTIV_SUPABASE.query("heartbeat_logs", {
          select: "received_at",
          order: "received_at.desc",
          limit: "1"
        }, session)
      ]);
      const enabled = settings[0]?.value?.sync_enabled ?? true;
      if (!enabled) {
        setMonitoringSyncStatus("Auto Sync: Paused", "paused");
        return;
      }
      const lastHeartbeat = heartbeats[0]?.received_at;
      const isRecent = lastHeartbeat
        && Number.isFinite(Date.parse(lastHeartbeat))
        && Date.now() - Date.parse(lastHeartbeat) <= 120000;
      setMonitoringSyncStatus(
        isRecent ? "Auto Sync: Syncing…" : "Auto Sync: Waiting for device sync",
        isRecent ? "active" : "pending"
      );
    } catch (error) {
      setMonitoringSyncStatus("Auto Sync: Status unavailable", "error");
      console.error("Unable to refresh monitoring sync status.", error);
    }
  }

  function bindRetentionSettings() {
    const ticketInput = document.querySelector("#ticket-retention-days");
    const assignmentInput = document.querySelector("#assignment-history-retention-days");
    const registrationInput = document.querySelector("#device-registration-retention-days");
    const auditInput = document.querySelector("#audit-trail-retention-days");
    const ticketStatus = document.querySelector("#ticket-retention-status");
    const assignmentStatus = document.querySelector("#assignment-history-retention-status");
    const registrationStatus = document.querySelector("#device-registration-retention-status");
    const auditStatus = document.querySelector("#audit-trail-retention-status");
    const message = document.querySelector("#retention-message");
    const saveButton = document.querySelector("#retention-save");
    const cleanupButton = document.querySelector("#retention-run-cleanup");
    if (!ticketInput || !assignmentInput || !registrationInput || !auditInput || !saveButton || !cleanupButton) return;

    const setMessage = (text, isError = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
      message.classList.toggle("is-success", !isError && /(saved|loaded|cleanup completed)/i.test(text));
    };
    const parseRetentionDays = (input) => {
      const rawValue = input.value.trim();
      const days = Number(rawValue);
      return rawValue && Number.isSafeInteger(days) && days >= 0 && days <= 2000000
        ? days
        : null;
    };
    const executeCleanup = async (session) => {
      const result = await window.LOCTIV_SUPABASE.rpc("execute_retention", {}, session);
      if (!result || typeof result !== "object") {
        throw new Error("The retention cleanup returned an invalid response.");
      }
      if (result.status === "failure") {
        throw new Error(result.error || "Retention cleanup failed.");
      }
      const auditRemoved = Math.max(0, Number(result.audit_logs) || 0);
      const totalRemoved = ["tickets", "assignment_history", "device_registration_requests", "audit_logs"]
        .reduce((total, category) => total + Math.max(0, Number(result[category]) || 0), 0);
      const status = result.status === "partial" ? "warning" : "success";
      const messageText = result.status === "partial"
        ? `Retention cleanup partially completed. ${auditRemoved} expired audit records were deleted; some records could not be removed.`
        : `Retention cleanup completed. ${auditRemoved} expired audit records deleted (${totalRemoved} total); records inside the configured retention period were preserved.`;
      return { message: messageText, status };
    };
    const setStatus = (input, status) => {
      const days = parseRetentionDays(input);
      status.textContent = days === null
        ? "Enter a whole number from 0 to 2000000"
        : days > 0
          ? `Enabled - ${days} day${days === 1 ? "" : "s"}`
          : "Disabled";
    };
    const updateStatuses = () => {
      setStatus(ticketInput, ticketStatus);
      setStatus(assignmentInput, assignmentStatus);
      setStatus(registrationInput, registrationStatus);
      setStatus(auditInput, auditStatus);
    };
    [ticketInput, assignmentInput, registrationInput, auditInput].forEach((input) => {
      input.addEventListener("input", () => {
        input.setCustomValidity("");
        updateStatuses();
      });
    });

    const load = async () => {
      if (isLocalAdministratorDemo()) {
        cleanupButton.hidden = true;
        try {
          const settings = readDemoSettings();
          ticketInput.value = String(Math.max(0, Number(settings.ticket_retention?.days) || 0));
          const assignmentDays = settings.assignment_history_retention?.days;
          assignmentInput.value = String(Math.max(0,
            Number(assignmentDays === undefined
              ? settings.device_assignment_retention?.days
              : assignmentDays) || 0));
          registrationInput.value = String(Math.max(0, Number(settings.device_registration_request_retention?.days) || 0));
          auditInput.value = String(Math.max(0, Number(settings.audit_trail_retention?.days) || 0));
          updateStatuses();
          setMessage("Retention settings loaded.");
        } catch (error) {
          setMessage(error.message || "Unable to load retention settings.", true);
        }
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        setMessage("Connect Supabase to load retention settings.", true);
        return;
      }
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to manage retention.");
        const settings = await window.LOCTIV_SUPABASE.query("system_settings", {
          select: "key,value",
          key: "in.(ticket_retention,assignment_history_retention,device_assignment_retention,device_registration_request_retention,audit_trail_retention)",
          order: "key.asc"
        }, session);
        const byKey = new Map(settings.map((setting) => [setting.key, setting.value]));
        ticketInput.value = String(Math.max(0, Number(byKey.get("ticket_retention")?.days) || 0));
        const assignmentSetting = byKey.has("assignment_history_retention")
          ? byKey.get("assignment_history_retention")
          : byKey.get("device_assignment_retention");
        assignmentInput.value = String(Math.max(0, Number(assignmentSetting?.days) || 0));
        registrationInput.value = String(Math.max(0, Number(byKey.get("device_registration_request_retention")?.days) || 0));
        auditInput.value = String(Math.max(0, Number(byKey.get("audit_trail_retention")?.days) || 0));
        updateStatuses();
        setMessage("Retention settings loaded.");
      } catch (error) {
        setMessage(error.message || "Unable to load retention settings.", true);
      }
    };

    saveButton.addEventListener("click", async () => {
      const inputs = [
        ["Closed / Resolved Ticket Retention", ticketInput],
        ["Assignment History Retention", assignmentInput],
        ["Device Registration Request Retention", registrationInput],
        ["Audit Trail Retention", auditInput]
      ];
      for (const [label, input] of inputs) {
        if (parseRetentionDays(input) === null) {
          input.setCustomValidity(`${label} must be a whole number from 0 to 2000000.`);
          input.reportValidity();
          setMessage(`${label} must be a whole number from 0 to 2000000.`, true);
          return;
        }
        input.setCustomValidity("");
      }
      if (isLocalAdministratorDemo()) {
        saveButton.disabled = true;
        setMessage("Saving retention settings…");
        try {
          const settings = readDemoSettings();
          settings.ticket_retention = { days: Number(ticketInput.value) };
          settings.assignment_history_retention = { days: Number(assignmentInput.value) };
          settings.device_registration_request_retention = { days: Number(registrationInput.value) };
          settings.device_assignment_retention = { days: Number(assignmentInput.value) };
          settings.audit_trail_retention = { days: Number(auditInput.value) };
          writeDemoSettings(settings);
          updateStatuses();
          setMessage("Retention settings saved.");
          showActionFeedback("Retention settings saved.");
        } catch (error) {
          setMessage(error.message || "Unable to save retention settings.", true);
        } finally {
          saveButton.disabled = false;
        }
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        setMessage("Connect Supabase to save retention settings.", true);
        return;
      }
      saveButton.disabled = true;
      cleanupButton.disabled = true;
      setMessage("Saving retention settings…");
      let settingsSaved = false;
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to manage retention.");
        const saved = await window.LOCTIV_SUPABASE.upsert("system_settings", [
          { key: "ticket_retention", value: { days: Number(ticketInput.value) }, updated_by: session.user.id },
          { key: "assignment_history_retention", value: { days: Number(assignmentInput.value) }, updated_by: session.user.id },
          { key: "device_assignment_retention", value: { days: Number(assignmentInput.value) }, updated_by: session.user.id },
          { key: "device_registration_request_retention", value: { days: Number(registrationInput.value) }, updated_by: session.user.id },
          { key: "audit_trail_retention", value: { days: Number(auditInput.value) }, updated_by: session.user.id }
        ], "key", session);
        if (!saved.length) throw new Error("Supabase did not return the saved retention settings.");
        settingsSaved = true;
        updateStatuses();
        const cleanup = await executeCleanup(session);
        const successMessage = `Retention settings saved. ${cleanup.message}`;
        setMessage(successMessage, cleanup.status === "warning");
        showActionFeedback(successMessage, cleanup.status);
      } catch (error) {
        const errorMessage = error.message || "Unable to save retention settings.";
        const messageText = settingsSaved
          ? `Retention settings were saved, but cleanup did not complete: ${errorMessage}`
          : errorMessage;
        setMessage(messageText, true);
        showActionFeedback(messageText, "error");
      } finally {
        saveButton.disabled = false;
        cleanupButton.disabled = false;
      }
    });

    cleanupButton.addEventListener("click", async () => {
      cleanupButton.disabled = true;
      saveButton.disabled = true;
      setMessage("Running retention cleanup…");
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to run retention cleanup.");
        const cleanup = await executeCleanup(session);
        setMessage(cleanup.message, cleanup.status === "warning");
        showActionFeedback(cleanup.message, cleanup.status);
      } catch (error) {
        const messageText = error.message || "Unable to run retention cleanup.";
        setMessage(messageText, true);
        showActionFeedback(messageText, "error");
      } finally {
        cleanupButton.disabled = false;
        saveButton.disabled = false;
      }
    });

    updateStatuses();
    load();
  }

  function bindNotificationSettings() {
    const saveButton = document.querySelector("#notification-settings-save");
    if (!saveButton) return;
    const message = document.querySelector("#notification-settings-message");
    const ids = {
      tickets: "notification-ticket",
      device_verification: "notification-device-verification",
      employee_status: "notification-employee-status",
      overtime: "notification-overtime",
      system_alerts: "notification-system-alerts"
    };
    const load = () => {
      let value = {};
      if (isLocalAdministratorDemo()) value = readDemoSettings().notification_settings || {};
      else if (window.LOCTIV_SUPABASE.isConfigured()) {
        window.LOCTIV_SUPABASE.getSession().then(async (session) => {
          if (!session) return;
          try {
            const rows = await window.LOCTIV_SUPABASE.query("system_settings", {
              select: "value",
              key: "eq.notification_settings",
              limit: "1"
            }, session);
            value = rows[0]?.value || {};
            Object.entries(ids).forEach(([key, id]) => {
              const input = document.getElementById(id);
              if (input) input.checked = value[key] ?? true;
            });
            message.textContent = "Notification preferences loaded.";
          } catch (error) {
            message.textContent = error.message || "Unable to load notification preferences.";
          }
        });
      }
      Object.entries(ids).forEach(([key, id]) => {
        const input = document.getElementById(id);
        if (input) input.checked = value[key] ?? true;
      });
      message.textContent = "Notification preferences loaded.";
    };
    saveButton.addEventListener("click", async () => {
      const value = Object.fromEntries(Object.entries(ids).map(([key, id]) => [key, document.getElementById(id)?.checked ?? true]));
      if (isLocalAdministratorDemo()) {
        const settings = readDemoSettings();
        settings.notification_settings = value;
        writeDemoSettings(settings);
        message.textContent = "Notification preferences saved.";
        showActionFeedback("Notification preferences saved.");
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        message.textContent = "Connect Supabase to save notification preferences.";
        message.classList.add("is-error");
        return;
      }
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to save notification preferences.");
        await window.LOCTIV_SUPABASE.upsert("system_settings", [{
          key: "notification_settings",
          value,
          updated_by: session.user.id
        }], "key", session);
        message.textContent = "Notification preferences saved.";
        showActionFeedback("Notification preferences saved.");
      } catch (error) {
        message.textContent = error.message || "Unable to save notification preferences.";
        message.classList.add("is-error");
      }
    });
    load();
  }

  function bindAppearanceSettings() {
    const select = document.querySelector("#appearance-theme");
    const saveButton = document.querySelector("#appearance-settings-save");
    if (!select || !saveButton) return;
    const message = document.querySelector("#appearance-settings-message");
    const saved = window.LOCTIV_STORAGE_CONSENT?.isAccepted()
      ? localStorage.getItem("loctiv-theme")
      : null;
    select.value = saved === "light" || saved === "dark" ? saved : "system";
    saveButton.addEventListener("click", async () => {
      let theme = select.value;
      if (theme === "system") {
        theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
        if (window.LOCTIV_STORAGE_CONSENT?.isAccepted()) localStorage.removeItem("loctiv-theme");
      } else {
        if (window.LOCTIV_STORAGE_CONSENT?.isAccepted()) localStorage.setItem("loctiv-theme", theme);
      }
      document.documentElement.dataset.theme = theme;
      const themeControl = document.querySelector("#theme-toggle");
      if (themeControl) themeControl.click = undefined;
      message.textContent = "Appearance preference saved.";
      showActionFeedback("Appearance preference saved.");
    });
  }

  function bindPrivacySettings() {
    const saveButton = document.querySelector("#privacy-settings-save");
    if (!saveButton) return;
    const message = document.querySelector("#privacy-settings-message");
    const policy = document.querySelector("#privacy-incognito-policy");
    const browserMonitoring = document.querySelector("#privacy-browser-monitoring");
    if (isLocalAdministratorDemo()) {
      const value = readDemoSettings().privacy_settings || {};
      policy.value = value.incognito_policy || "block";
      browserMonitoring.checked = value.browser_monitoring ?? true;
    } else if (window.LOCTIV_SUPABASE.isConfigured()) {
      window.LOCTIV_SUPABASE.getSession().then(async (session) => {
        if (!session) return;
        try {
          const rows = await window.LOCTIV_SUPABASE.query("system_settings", {
            select: "value",
            key: "eq.privacy_settings",
            limit: "1"
          }, session);
          const value = rows[0]?.value || {};
          policy.value = value.incognito_policy || "block";
          browserMonitoring.checked = value.browser_monitoring ?? true;
          message.textContent = "Privacy settings loaded.";
        } catch (error) {
          message.textContent = error.message || "Unable to load privacy settings.";
          message.classList.add("is-error");
        }
      });
    }
    saveButton.addEventListener("click", async () => {
      const value = { incognito_policy: policy.value, browser_monitoring: browserMonitoring.checked };
      if (isLocalAdministratorDemo()) {
        const settings = readDemoSettings();
        settings.privacy_settings = value;
        writeDemoSettings(settings);
        message.textContent = "Privacy settings saved.";
        showActionFeedback("Privacy settings saved.");
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        message.textContent = "Connect Supabase to save privacy settings.";
        return;
      }
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        await window.LOCTIV_SUPABASE.upsert("system_settings", [{
          key: "privacy_settings",
          value,
          updated_by: session.user.id
        }], "key", session);
        message.textContent = "Privacy settings saved.";
        showActionFeedback("Privacy settings saved.");
      } catch (error) {
        message.textContent = error.message || "Unable to save privacy settings.";
        message.classList.add("is-error");
      }
    });
  }

  function bindOvertimeSettings() {
    const saveButton = document.querySelector("#overtime-settings-save");
    if (!saveButton) return;
    const maximum = document.querySelector("#maximum-overtime-hours");
    const autoDetect = document.querySelector("#overtime-auto-detect");
    const heartbeat = document.querySelector("#heartbeat-timeout-minutes");
    const monitoring = document.querySelector("#heartbeat-monitoring-enabled");
    const message = document.querySelector("#overtime-settings-message");
    const load = () => {
      if (isLocalAdministratorDemo()) {
        const settings = readDemoSettings();
        maximum.value = String(settings.overtime_settings?.maximum_hours || 2);
        autoDetect.checked = settings.overtime_settings?.auto_detect ?? true;
        heartbeat.value = String(settings.heartbeat_settings?.timeout_minutes || 2);
        monitoring.checked = settings.heartbeat_settings?.monitoring_enabled ?? true;
      } else if (window.LOCTIV_SUPABASE.isConfigured()) {
        window.LOCTIV_SUPABASE.getSession().then(async (session) => {
          if (!session) return;
          try {
            const rows = await window.LOCTIV_SUPABASE.query("system_settings", {
              select: "key,value",
              key: "in.(overtime_settings,heartbeat_settings)",
              order: "key.asc"
            }, session);
            const byKey = new Map(rows.map((row) => [row.key, row.value]));
            maximum.value = String(byKey.get("overtime_settings")?.maximum_hours || 2);
            autoDetect.checked = byKey.get("overtime_settings")?.auto_detect ?? true;
            heartbeat.value = String(byKey.get("heartbeat_settings")?.timeout_minutes || 2);
            monitoring.checked = byKey.get("heartbeat_settings")?.monitoring_enabled ?? true;
            message.textContent = "Work session settings loaded.";
          } catch (error) {
            message.textContent = error.message || "Unable to load work session settings.";
            message.classList.add("is-error");
          }
        });
      }
      message.textContent = "Work session settings loaded.";
    };
    saveButton.addEventListener("click", async () => {
      const overtimeHours = Number(maximum.value);
      const heartbeatMinutes = Number(heartbeat.value);
      if (!Number.isInteger(overtimeHours) || overtimeHours < 1 || overtimeHours > 24
        || !Number.isInteger(heartbeatMinutes) || heartbeatMinutes < 1 || heartbeatMinutes > 30) {
        message.textContent = "Enter valid overtime and heartbeat durations.";
        message.classList.add("is-error");
        return;
      }
      const overtimeValue = { maximum_hours: overtimeHours, auto_detect: autoDetect.checked };
      if (isLocalAdministratorDemo()) {
        const settings = readDemoSettings();
        settings.overtime_settings = overtimeValue;
        settings.heartbeat_settings = {
          ...settings.heartbeat_settings,
          timeout_minutes: heartbeatMinutes,
          monitoring_enabled: monitoring.checked,
          sync_enabled: settings.heartbeat_settings?.sync_enabled ?? true
        };
        writeDemoSettings(settings);
        message.textContent = "Work session settings saved.";
        showActionFeedback("Work session settings saved.");
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        message.textContent = "Connect Supabase to save work session settings.";
        return;
      }
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to manage work session settings.");
        const existingHeartbeatSettings = await window.LOCTIV_SUPABASE.query("system_settings", {
          select: "value",
          key: "eq.heartbeat_settings",
          limit: "1"
        }, session);
        const heartbeatValue = {
          ...(existingHeartbeatSettings[0]?.value || {}),
          timeout_minutes: heartbeatMinutes,
          monitoring_enabled: monitoring.checked,
          sync_enabled: existingHeartbeatSettings[0]?.value?.sync_enabled ?? true
        };
        await window.LOCTIV_SUPABASE.upsert("system_settings", [
          { key: "overtime_settings", value: overtimeValue, updated_by: session.user.id },
          { key: "heartbeat_settings", value: heartbeatValue, updated_by: session.user.id }
        ], "key", session);
        message.textContent = "Work session settings saved.";
        showActionFeedback("Work session settings saved.");
      } catch (error) {
        message.textContent = error.message || "Unable to save work session settings.";
        message.classList.add("is-error");
      }
    });
    load();
  }

  async function loadScheduleNightPolicy() {
    if (isLocalAdministratorDemo()) {
      const value = readDemoSettings().schedule_night_policy || defaultScheduleNightPolicy;
      return {
        window_start: value.window_start || defaultScheduleNightPolicy.window_start,
        window_end: value.window_end || defaultScheduleNightPolicy.window_end,
        auto_detect_overnight: value.auto_detect_overnight ?? defaultScheduleNightPolicy.auto_detect_overnight
      };
    }
    const session = await window.LOCTIV_SUPABASE.getSession();
    if (!session) throw new Error("Sign in with a Supabase administrator account to load schedule settings.");
    const settings = await window.LOCTIV_SUPABASE.query("system_settings", {
      select: "key,value",
      key: "eq.schedule_night_policy",
      limit: "1"
    }, session);
    const value = settings[0]?.value || {};
    return {
      window_start: value.window_start || defaultScheduleNightPolicy.window_start,
      window_end: value.window_end || defaultScheduleNightPolicy.window_end,
      auto_detect_overnight: value.auto_detect_overnight ?? defaultScheduleNightPolicy.auto_detect_overnight
    };
  }

  async function saveScheduleNightPolicy(policy) {
    if (isLocalAdministratorDemo()) {
      const settings = readDemoSettings();
      settings.schedule_night_policy = policy;
      writeDemoSettings(settings);
      return;
    }
    const session = await window.LOCTIV_SUPABASE.getSession();
    if (!session) throw new Error("Sign in with a Supabase administrator account to save schedule settings.");
    const saved = await window.LOCTIV_SUPABASE.upsert("system_settings", [{
      key: "schedule_night_policy",
      value: policy,
      updated_by: session.user.id
    }], "key", session);
    if (!saved.length) throw new Error("Supabase did not return the saved night-shift policy.");
  }

  function bindSchedulePolicySettings() {
    const startInput = document.querySelector("#night-policy-start");
    const endInput = document.querySelector("#night-policy-end");
    const autoDetectInput = document.querySelector("#night-policy-auto-detect");
    const message = document.querySelector("#night-policy-message");
    const saveButton = document.querySelector("#night-policy-save");
    const setMessage = (text, isError = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
      message.classList.toggle("is-success", !isError && /(saved|updated|loaded|success)/i.test(text));
    };

    const load = async () => {
      if (!window.LOCTIV_SUPABASE.isConfigured() && !isLocalAdministratorDemo()) {
        setMessage("Connect Supabase to load and save shared schedule settings.");
        return;
      }
      setMessage("Loading schedule settings…");
      try {
        const policy = await loadScheduleNightPolicy();
        startInput.value = policy.window_start;
        endInput.value = policy.window_end;
        autoDetectInput.checked = policy.auto_detect_overnight;
        setMessage("Saved night-shift policy loaded.");
      } catch (error) {
        setMessage(error.message || "Unable to load schedule settings.", true);
      }
    };

    saveButton.addEventListener("click", async () => {
      const policy = {
        window_start: startInput.value,
        window_end: endInput.value,
        auto_detect_overnight: autoDetectInput.checked
      };
      if (!policy.window_start || !policy.window_end || policy.window_start === policy.window_end) {
        setMessage("Choose different start and end times for the night window.", true);
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured() && !isLocalAdministratorDemo()) {
        setMessage("Connect Supabase to save shared schedule settings.", true);
        return;
      }
      saveButton.disabled = true;
      setMessage("Saving night-shift policy…");
      try {
        await saveScheduleNightPolicy(policy);
        setMessage("Night-shift policy saved successfully.");
        showActionFeedback("Night-shift policy saved.");
      } catch (error) {
        setMessage(error.message || "Unable to save schedule settings.", true);
      } finally {
        saveButton.disabled = false;
      }
    });
    load();
  }

  function shiftScheduleView() {
    const weekdays = [
      ["Monday", 1],
      ["Tuesday", 2],
      ["Wednesday", 3],
      ["Thursday", 4],
      ["Friday", 5],
      ["Saturday", 6],
      ["Sunday", 0]
    ];
    const rows = weekdays.map(([day, weekday], index) => `
      <div class="shift-day-row" data-weekday="${weekday}">
        <span class="shift-day-pill">${day.slice(0, 3)}</span>
        <strong class="shift-day-name">${day}</strong>
        <label class="shift-switch" aria-label="Enable ${day}">
          <input class="shift-enabled" type="checkbox">
          <span></span>
        </label>
        <span class="shift-type-badge">Day Shift</span>
        <label class="shift-time-field"><span>Start</span><input class="shift-start" type="time"></label>
        <label class="shift-time-field"><span>End</span><input class="shift-end" type="time"></label>
        <div class="shift-option"><span>Overnight Shift</span><label class="shift-switch" aria-label="Overnight shift ${day}"><input class="shift-overnight" type="checkbox"><span></span></label></div>
        <div class="shift-option shift-lunch-option"><span>Lunch Break</span><label class="shift-switch" aria-label="Lunch break ${day}"><input class="shift-lunch-enabled" type="checkbox"><span></span></label></div>
        <label class="shift-time-field shift-lunch-field"><span>Break starts</span><input class="shift-lunch-start" type="time"${weekday >= 5 ? " disabled" : ""}></label>
        <label class="shift-time-field shift-lunch-field"><span>Break ends</span><input class="shift-lunch-end" type="time"${weekday >= 5 ? " disabled" : ""}></label>
        <button class="shift-copy-previous" type="button" title="${index === 0 ? "Monday has no previous day in this week" : `Copy ${weekdays[index - 1][0]} schedule to ${day}`}" aria-label="${index === 0 ? "No previous day schedule to copy" : `Copy ${weekdays[index - 1][0]} schedule to ${day}`}"${index === 0 ? " disabled" : ""}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>
        </button>
      </div>
    `).join("");
    return `
      <div class="shift-schedule-editor">
        <header class="shift-schedule-heading">
          <div class="shift-schedule-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18M8 14h3M8 18h6"/></svg></div>
          <div><h2>Create Shift Schedule</h2><p>Build a reusable weekly template with custom hours and night shifts.</p></div>
          <span class="shift-schedule-tag"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/></svg> Weekly Schedule</span>
        </header>
        <p id="shift-schedule-message" class="shift-schedule-message form-feedback-banner" aria-live="polite">Connect Supabase to load and save schedule templates.</p>
        <input id="shift-schedule-id" type="hidden">
        <div class="shift-schedule-fields">
          <label class="filter-field shift-name-field"><span>Schedule name</span><input id="shift-schedule-name" type="text" maxlength="80" placeholder="Enter template name" required></label>
          <input id="shift-schedule-active" type="checkbox" checked hidden>
          <div class="shift-presets" aria-label="Quick shift presets">
            <span class="shift-presets-label">Quick preset</span>
            <button id="shift-apply-day" class="shift-preset-button" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg><span><strong>Day Shift</strong><small>${formatSystemClockValue("08:00")} – ${formatSystemClockValue("17:00")}</small></span></button>
            <button id="shift-apply-night" class="shift-preset-button" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.9 13A9 9 0 0 1 11 3.1 9 9 0 1 0 20.9 13Z"/><path d="M17 3v4m-2-2h4"/></svg><span><strong>Night Shift</strong><small>${formatSystemClockValue("22:00")} – ${formatSystemClockValue("06:00")}</small></span></button>
          </div>
        </div>
        <section class="shift-weekly-template" aria-labelledby="shift-weekly-title">
          <header><div class="shift-weekly-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/></svg></div><div><h3 id="shift-weekly-title">Weekly Shift Configuration</h3><p>Configure working hours for each day of the week.</p></div></header>
          <div class="shift-weekday-list">${rows}</div>
        </section>
        <footer class="shift-schedule-footer">
          <div id="shift-night-notice" class="shift-night-notice" hidden>
            <span class="shift-notice-info" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 11v5m0-8h.01"/></svg></span>
            <span><strong id="shift-night-title">Night Shift Template Applied</strong><small id="shift-night-summary"></small></span>
            <svg class="shift-notice-moon" viewBox="0 0 32 32" aria-hidden="true"><path d="M23 22A12 12 0 0 1 10 5 13 13 0 1 0 27 20a12 12 0 0 1-4 2Z"/><path d="m24 3 1.2 3.8L29 8l-3.8 1.2L24 13l-1.2-3.8L19 8l3.8-1.2L24 3Z"/></svg>
          </div>
          <div class="shift-schedule-actions">
            <button id="shift-schedule-reset" class="button secondary-button" type="button">Reset</button>
            <button id="shift-schedule-clear" class="button secondary-button" type="button">Clear</button>
            <button id="shift-schedule-save" class="button module-primary" type="button">Save Schedule</button>
          </div>
        </footer>
      </div>
    `;
  }

  function analyticsView() {
    return `
      <p id="analytics-data-note" class="muted log-export-note">Connect Supabase to load live analytics.</p>
      <section id="analytics-panel-usage" class="module-panel active analytics-panel">
        <div class="analytics-date-toolbar">
          <label class="filter-field"><span>Start date</span><input id="analytics-date-from" type="date"></label>
          <label class="filter-field"><span>End date</span><input id="analytics-date-to" type="date"></label>
          <button id="analytics-apply-range" class="button module-primary" type="button">Apply date range</button>
          <button id="export-logs" class="button secondary-button export-logs-button" type="button" aria-label="Export analytics records" title="Export analytics records"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg>Export Logs</button>
        </div>
        <div class="analytics-summary-cards">
          <article class="analytics-summary-card"><span>Time spent</span><strong id="analytics-total-time">—</strong><small id="analytics-total-time-note">Awaiting data</small></article>
          <article class="analytics-summary-card"><span>Data usage</span><strong id="analytics-total-data">—</strong><small id="analytics-total-data-note">Awaiting data</small></article>
          <article class="analytics-summary-card"><span>Unique websites</span><strong id="analytics-unique-sites">—</strong><small id="analytics-unique-sites-note">Awaiting data</small></article>
        </div>
        <article class="analytics-card analytics-time-chart-card" aria-labelledby="website-time-title">
          <header class="analytics-card-heading analytics-time-chart-heading">
            <div><h2 id="website-time-title">Website Time Spent</h2><p>Website time grouped daily using Philippine time (Asia/Manila).</p></div>
            <label class="analytics-group-control"><span>Group by</span><select id="analytics-group-by"><option>Daily</option><option>Weekly</option><option>Monthly</option></select></label>
          </header>
          <p id="website-time-empty" class="analytics-empty analytics-time-empty">No usage records for this date range.</p>
          <div id="website-time-chart" class="website-time-chart" role="img" aria-label="Website time data unavailable until Supabase is connected"></div>
        </article>
        <div class="analytics-grid">
          <article class="analytics-card analytics-employee-card" aria-labelledby="analytics-employee-title">
            <header class="analytics-card-heading">
              <div><h2 id="analytics-employee-title">Website Usage by Employee</h2><p id="analytics-employee-description">Compare employee visit totals for the selected date range.</p></div>
              <label class="analytics-employee-filter"><span>Employee</span><select id="analytics-employee-select"><option value="">All employees</option></select></label>
            </header>
            <div id="analytics-employee-chart" class="analytics-horizontal-chart" role="img" aria-label="Employee website usage chart">
              <span id="analytics-employee-chart-empty" class="analytics-chart-empty">Connect Supabase to load employee usage.</span>
              <div class="analytics-chart-grid" aria-hidden="true">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
            </div>
          </article>
          <article class="analytics-card" aria-labelledby="websites-title">
            <header class="analytics-card-heading">
              <div><h2 id="websites-title">Most Visited Websites</h2><p>Visit counts for the selected date range.</p></div>
            </header>
            <div id="analytics-most-visited" class="analytics-horizontal-chart" role="img" aria-label="Most visited websites chart">
              <span class="analytics-chart-empty">No website visit data available.</span>
              <div class="analytics-chart-grid" aria-hidden="true">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
            </div>
          </article>
          <article class="analytics-card" aria-labelledby="time-title">
            <header class="analytics-card-heading">
              <div><h2 id="time-title">Website Time Consumption</h2><p>Time spent per website in the selected date range.</p></div>
            </header>
            <div id="analytics-time-consumption" class="analytics-horizontal-chart" role="img" aria-label="Website time consumption chart">
              <span class="analytics-chart-empty">No website time data available.</span>
              <div class="analytics-chart-grid" aria-hidden="true">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
            </div>
          </article>
          <article class="analytics-card" aria-labelledby="data-usage-title">
            <header class="analytics-card-heading">
              <div><h2 id="data-usage-title">Data Usage by Website</h2><p>Estimated received bytes from browser response headers; some responses do not report a size.</p></div>
            </header>
            <div id="analytics-data-consumption" class="analytics-horizontal-chart" role="img" aria-label="Website data usage chart">
              <span class="analytics-chart-empty">No website data usage available.</span>
              <div class="analytics-chart-grid" aria-hidden="true">
                <span></span><span></span><span></span><span></span><span></span>
              </div>
            </div>
          </article>
          <article class="analytics-card analytics-status-card" aria-labelledby="analytics-status-title">
            <header class="analytics-card-heading">
              <div><h2 id="analytics-status-title">Employee Work Session</h2><p>Current status is independent of device connectivity.</p></div>
            </header>
            <div class="analytics-status-content">
              <div id="analytics-employee-status-chart" class="employee-status-chart" role="img" aria-label="Employee status data unavailable until Supabase is connected">
                <div class="employee-status-chart-center"><strong>—</strong><span>employees</span></div>
              </div>
              <ul id="analytics-employee-status-legend" class="employee-status-legend" aria-label="Employee statuses">
                <li><span class="status-swatch status-working"></span><span>Working</span><span>—</span></li>
                <li><span class="status-swatch status-idle"></span><span>Idle</span><span>—</span></li>
                <li><span class="status-swatch status-lunch-break"></span><span>Lunch Break</span><span>—</span></li>
                <li><span class="status-swatch status-overtime"></span><span>Overtime</span><span>—</span></li>
                <li><span class="status-swatch status-extended-session"></span><span>Extended Session</span><span>—</span></li>
                <li><span class="status-swatch status-clocked-out"></span><span>Clocked Out</span><span>—</span></li>
                <li><span class="status-swatch status-off-duty"></span><span>Off Duty</span><span>—</span></li>
              </ul>
            </div>
            <p id="analytics-employee-status-note" class="analytics-note">Connect Supabase to load live employee statuses.</p>
            <div class="analytics-session-time-summary" aria-label="Working and idle time totals">
              <div><span>Working time</span><strong id="analytics-working-time">—</strong></div>
              <div><span>Idle time</span><strong id="analytics-idle-time">—</strong></div>
            </div>
          </article>
          <article class="analytics-card analytics-status-card" aria-labelledby="analytics-connection-title">
            <header class="analytics-card-heading">
              <div><h2 id="analytics-connection-title">Employee Connection</h2><p>Device communication based on the latest two-minute heartbeat window.</p></div>
            </header>
            <div class="analytics-status-content">
              <div id="analytics-employee-connection-chart" class="employee-status-chart" role="img" aria-label="Employee connection data unavailable until Supabase is connected">
                <div class="employee-status-chart-center"><strong>—</strong><span>employees</span></div>
              </div>
              <ul id="analytics-employee-connection-legend" class="employee-status-legend" aria-label="Employee connection statuses">
                <li><span class="status-swatch status-connected"></span><span>Connected</span><span>—</span></li>
                <li><span class="status-swatch status-disconnected"></span><span>Disconnected</span><span>—</span></li>
                <li><span class="status-swatch status-unregistered"></span><span>Unregistered</span><span>—</span></li>
              </ul>
            </div>
            <p id="analytics-employee-connection-note" class="analytics-note">Connect Supabase to load live connection statuses.</p>
          </article>
          <article class="analytics-card" aria-labelledby="attempts-title">
            <header class="analytics-card-heading">
              <div><h2 id="attempts-title">Blocked vs. Allowed Website Attempts</h2><p>Allowed visits are based on recorded website usage.</p></div>
            </header>
            <div class="attempts-content">
              <div id="analytics-attempts-donut" class="attempts-donut" role="img" aria-label="Website attempt data unavailable">
                <div class="attempts-donut-center"><strong id="analytics-attempts-total">—</strong><span>website<br>attempts</span></div>
              </div>
              <ul class="analytics-legend" id="analytics-attempts-legend">
                <li><span class="legend-dot legend-allowed"></span><span>Allowed visits tracked</span><strong>—</strong></li>
                <li><span class="legend-dot legend-blocked"></span><span>Blocked attempts</span><strong>—</strong></li>
              </ul>
            </div>
            <p id="analytics-attempts-note" class="analytics-note">Connect Supabase to load website attempts.</p>
          </article>
          <article class="analytics-card analytics-blocked-sites-card" aria-labelledby="analytics-blocked-sites-title">
            <header class="analytics-card-heading">
              <div><h2 id="analytics-blocked-sites-title">Blocked Websites &amp; Attempts</h2><p>Blocked sites employees tried to open in the selected date range.</p></div>
            </header>
            <p id="analytics-blocked-sites-note" class="analytics-note">Connect Supabase to load blocked website attempts.</p>
            <div class="analytics-blocked-sites-table-wrap" tabindex="0" aria-label="Scrollable blocked websites and attempts table">
              <table class="analytics-blocked-sites-table">
                <thead><tr><th scope="col">Blocked website</th><th scope="col">Attempts</th></tr></thead>
                <tbody id="analytics-blocked-sites-body"><tr><td colspan="2" class="analytics-table-empty">No blocked website attempts for this date range.</td></tr></tbody>
              </table>
            </div>
          </article>
        </div>
      </section>
    `;
  }

  function initializeLaptopLifecyclePermissions() {
    const roleSelect = document.querySelector("#laptop-permission-role");
    const message = document.querySelector("#laptop-permission-message");
    const controls = [...document.querySelectorAll("[data-laptop-permission]")];
    if (!roleSelect || !message || !controls.length) return;

    const setMessage = (text, isError = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
      message.classList.toggle("is-success", !isError && /(loaded|saved)/i.test(text));
    };
    const loadRole = async () => {
      controls.forEach((control) => { control.disabled = true; });
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        setMessage("Connect Supabase to manage role permissions.");
        return;
      }
      setMessage("Loading role permissions…");
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to manage role permissions.");
        const currentPermissions = await window.LOCTIV_SUPABASE.rpc("get_my_laptop_lifecycle_permissions", {}, session);
        if (currentPermissions?.can_configure !== true) {
          roleSelect.disabled = true;
          setMessage("Only administrators can change role permissions.", true);
          return;
        }
        const permissions = await window.LOCTIV_SUPABASE.query("role_permissions", {
          select: "permission",
          role: `eq.${roleSelect.value}`
        }, session);
        const granted = new Set(permissions.map((item) => item.permission));
        controls.forEach((control) => {
          control.checked = granted.has(control.dataset.laptopPermission);
          control.disabled = false;
        });
        setMessage(`${roleSelect.options[roleSelect.selectedIndex].text} permissions loaded.`);
      } catch (error) {
        setMessage(error.message || "Unable to load laptop permissions.", true);
      }
    };

    roleSelect.addEventListener("change", loadRole);
    controls.forEach((control) => {
      control.addEventListener("change", async () => {
        const previousValue = !control.checked;
        control.disabled = true;
        setMessage("Saving laptop permission…");
        try {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in as an administrator to manage role permissions.");
          await window.LOCTIV_SUPABASE.rpc("set_laptop_lifecycle_permission", {
            p_role: roleSelect.value,
            p_permission: control.dataset.laptopPermission,
            p_enabled: control.checked
          }, session);
          setMessage(`${control.closest(".laptop-permission-row").querySelector("strong").textContent} permission saved.`);
        } catch (error) {
          control.checked = previousValue;
          setMessage(error.message || "Unable to save laptop permission.", true);
        } finally {
          control.disabled = false;
        }
      });
    });
    loadRole();
  }

  const globalAccessSettingDefinitions = [
    {
      selectId: "extension-demo-access-select",
      messageId: "extension-demo-access-message",
      settingKey: "extension_demo_access",
      rpcName: "set_extension_demo_access",
      label: "Demo Access"
    },
    {
      selectId: "own-profile-access-select",
      messageId: "own-profile-access-message",
      settingKey: "own_profile_edit_access",
      rpcName: "set_own_profile_edit_access",
      label: "Own Profile"
    }
  ];

  function getPendingGlobalAccessSettings() {
    return globalAccessSettingDefinitions.map((definition) => ({
      ...definition,
      select: document.getElementById(definition.selectId),
      message: document.getElementById(definition.messageId)
    })).filter(({ select }) => (
      select
      && (
        select.dataset.savedValue
          ? select.value !== select.dataset.savedValue
          : select.dataset.userSelected === "true" && select.value !== ""
      )
    ));
  }

  function updateEmployeePermissionFooter() {
    const saveButton = document.getElementById("employee-permission-save");
    const cancelButton = document.getElementById("employee-permission-cancel");
    const dirtyStatus = document.getElementById("employee-permission-dirty-status");
    if (!saveButton || !cancelButton || !dirtyStatus) return;

    const employeeDirty = saveButton.dataset.employeeDirty === "true";
    const employeeChanges = Number(saveButton.dataset.employeeChangeCount || 0);
    const busy = saveButton.dataset.saving === "true" || saveButton.dataset.loading === "true";
    dirtyStatus.textContent = employeeDirty
      ? `Unsaved changes · ${employeeChanges} permission${employeeChanges === 1 ? "" : "s"} modified`
      : "No unsaved changes";
    dirtyStatus.classList.toggle("has-changes", employeeDirty);
    saveButton.disabled = !employeeDirty || busy;
    cancelButton.disabled = !employeeDirty || busy;
  }

  function updateGlobalAccessSettingsFooter() {
    const saveButton = document.getElementById("global-access-settings-save");
    const cancelButton = document.getElementById("global-access-settings-cancel");
    const status = document.getElementById("global-access-settings-status");
    if (!saveButton || !cancelButton || !status) return;

    const pending = getPendingGlobalAccessSettings();
    const busy = saveButton.dataset.saving === "true";
    status.textContent = pending.length
      ? `Unsaved global changes · ${pending.map(({ label }) => label).join(" and ")}`
      : "No unsaved global changes.";
    status.classList.toggle("has-changes", pending.length > 0);
    saveButton.disabled = !pending.length || busy;
    cancelButton.disabled = !pending.length || busy;
  }

  function setGlobalAccessSettingMessage(setting, text, isError = false) {
    if (!setting.message) return;
    setting.message.textContent = text;
    setting.message.classList.toggle("is-error", isError);
  }

  function formatGlobalAccessRpcError(rpcName, error, fallback) {
    const detail = error?.message || fallback;
    if (
      ["get_own_profile_edit_access", "set_own_profile_edit_access"].includes(rpcName)
      && /could not find the function/i.test(detail)
      && /schema cache/i.test(detail)
    ) {
      return `${detail} Apply migration 202612190009_restore_global_own_profile_access.sql to the live database, then retry.`;
    }
    return detail;
  }

  function canManageOwnProfileAccess() {
    return isLocalAdministratorDemo()
      ? sessionStorage.getItem("loctiv-demo-session") === "administrator"
      : authenticatedProfile?.role === "administrator";
  }

  function canManageGlobalAccessSettings() {
    return canManageOwnProfileAccess();
  }

  function withTimeout(promise, message, timeoutMs = 12000) {
    let timeoutId;
    const timeout = new Promise((resolve, reject) => {
      timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
    });
    return Promise.race([promise, timeout]).finally(() => window.clearTimeout(timeoutId));
  }

  async function savePendingGlobalAccessSettings() {
    const pending = getPendingGlobalAccessSettings();
    const errors = [];
    const eligible = [];
    pending.forEach((setting) => {
      if (!canManageGlobalAccessSettings()) {
        setting.select.value = setting.select.dataset.savedValue;
        setGlobalAccessSettingMessage(setting, "Only an administrator can change global access settings.", true);
        errors.push(`${setting.label} requires administrator access.`);
      } else {
        eligible.push(setting);
      }
    });

    const previousDisabledState = new Map(eligible.map((setting) => [setting.select, setting.select.disabled]));
    const saveButton = document.getElementById("global-access-settings-save");
    if (saveButton) saveButton.dataset.saving = "true";
    eligible.forEach((setting) => {
      setting.select.disabled = true;
    });
    const markSaved = (setting, enabled) => {
      setting.select.dataset.savedValue = setting.select.value;
      setting.select.dataset.userSelected = "false";
      setting.select.dataset.loadError = "false";
      setting.select.dataset.saveVersion = String(Number(setting.select.dataset.saveVersion || 0) + 1);
      if (setting.settingKey === "own_profile_edit_access") {
        ownProfileEditAccessEnabled = enabled;
        ownProfileEditAccessLoadError = "";
      }
      setGlobalAccessSettingMessage(
        setting,
        setting.settingKey === "extension_demo_access"
          ? `Demo sign-in ${enabled ? "enabled" : "disabled"} for all extension users.`
          : `Own Profile editing ${enabled ? "enabled" : "disabled"} for all active IT Staff and Administrators.`
      );
    };

    try {
      if (eligible.length && isLocalAdministratorDemo()) {
        const settings = readDemoSettings();
        eligible.forEach((setting) => {
          settings[setting.settingKey] = setting.select.value === "enabled";
        });
        writeDemoSettings(settings);
        eligible.forEach((setting) => markSaved(setting, setting.select.value === "enabled"));
      } else if (eligible.length) {
        const session = await withTimeout(
          window.LOCTIV_SUPABASE.getSession(),
          "Loading the current session timed out. Check your connection and try again."
        );
        if (!session) throw new Error("Sign in as an administrator to save global access settings.");
        for (const setting of eligible) {
          const enabled = setting.select.value === "enabled";
          try {
            const savedValue = await withTimeout(
              window.LOCTIV_SUPABASE.rpc(setting.rpcName, { p_enabled: enabled }, session),
              `Saving ${setting.label} timed out. Check your connection and try again.`
            );
            if (savedValue !== enabled) throw new Error(`${setting.label} was not saved.`);
            markSaved(setting, enabled);
          } catch (error) {
            const detail = formatGlobalAccessRpcError(
              setting.rpcName,
              error,
              `${setting.label} could not be saved.`
            );
            setGlobalAccessSettingMessage(setting, detail, true);
            errors.push(`${setting.label}: ${detail}`);
          }
        }
      }
    } catch (error) {
      eligible.forEach((setting) => {
        const detail = formatGlobalAccessRpcError(
          setting.rpcName,
          error,
          "Unable to save global access settings."
        );
        setGlobalAccessSettingMessage(setting, detail, true);
        errors.push(`${setting.label}: ${detail}`);
      });
    } finally {
      eligible.forEach((setting) => {
        setting.select.disabled = previousDisabledState.get(setting.select);
      });
      if (saveButton) saveButton.dataset.saving = "false";
      updateGlobalAccessSettingsFooter();
    }
    return errors;
  }

  function initializeIndividualEmployeePermissions() {
    const root = document.querySelector(".individual-permissions-layout");
    if (!root) return;
    if (root.dataset.initialized === "true") return;
    root.dataset.initialized = "true";
    const searchInput = root.querySelector("#employee-permission-search");
    const employeeList = root.querySelector("#employee-permission-list");
    const employeeCount = root.querySelector("[data-employee-count]");
    const selectedName = root.querySelector("#selected-employee-name");
    const selectedDetails = root.querySelector("#selected-employee-details");
    const selectedRole = root.querySelector("#selected-employee-role");
    const message = root.querySelector("#employee-permission-message");
    const dirtyStatus = root.querySelector("#employee-permission-dirty-status");
    const saveButton = root.querySelector("#employee-permission-save");
    const cancelButton = root.querySelector("#employee-permission-cancel");
    const resetAllButton = root.querySelector("#employee-permission-reset-all");
    let employees = [];
    let selectedEmployee = null;
    let overrides = new Map();
    let originalOverrides = new Map();
    let rolePermissionKeys = new Set();
    let employeeRole = "employee";
    let dirty = false;
    let loadingPermissions = false;
    let savingPermissions = false;
    let confirmingEmployeeSwitch = false;

    const setMessage = (text, isError = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
      message.classList.toggle("is-success", !isError && /(saved|loaded|reset)/i.test(text));
    };

    const readDemoOverrides = () => {
      const stored = JSON.parse(localStorage.getItem(demoEmployeePermissionOverridesKey) || "{}");
      return stored && typeof stored === "object" ? stored : {};
    };

    const readDemoRoleAssignments = () => {
      const stored = JSON.parse(localStorage.getItem("loctiv-demo-role-assignments") || "{}");
      return stored && typeof stored === "object" ? stored : {};
    };

    const roleAllowsAction = (permissionKey) => {
      if (employeeRole === "administrator") return true;
      if (rolePermissionKeys.has("admin.full")) return true;
      if (rolePermissionKeys.has(permissionKey)) return true;
      if (employeeRole === "it_staff" && rolePermissionKeys.has("admin.view")
        && permissionKey === "dashboard.view") return true;
      if (employeeRole === "it_staff") {
        if (permissionKey.startsWith("devices.")
          && !["devices.archive", "devices.unarchive", "devices.delete_permanently"].includes(permissionKey)) {
          return rolePermissionKeys.has("devices.manage");
        }
        return permissionKey.startsWith("tickets.")
          && rolePermissionKeys.has("tickets.manage");
      }
      return false;
    };

    const permissionModule = (permissionKey) => individualPermissionModules.find(([moduleKey, , , permissions]) =>
      permissionKey === `${moduleKey}.access`
      || permissionKey.startsWith(`${moduleKey}.pages.`)
      || permissions.some(([key]) => key === permissionKey));

    const permissionPage = (moduleKey, permissionKey) => individualPermissionPages[moduleKey]?.find(([pageKey, , keys]) =>
      permissionKey === `${moduleKey}.pages.${pageKey}.access` || keys.includes(permissionKey));

    const roleAllows = (permissionKey) => {
      if (permissionKey.endsWith(".access")) {
        const module = permissionModule(permissionKey);
        if (!module) return false;
        const [moduleKey, , , permissions] = module;
        if (permissionKey === `${moduleKey}.access`) {
          return permissions.some(([key]) => roleAllowsAction(key));
        }
        const page = permissionPage(moduleKey, permissionKey);
        if (!page) return false;
        const pageActions = page[2];
        return pageActions.length
          ? pageActions.some((key) => roleAllowsAction(key))
          : permissions.some(([key]) => key.endsWith(".view") && roleAllowsAction(key));
      }
      return roleAllowsAction(permissionKey);
    };

    const effectiveState = (permissionKey) => {
      const module = permissionModule(permissionKey);
      if (!module) return roleAllows(permissionKey) ? "allowed" : "denied";
      const [moduleKey] = module;
      const isModuleAccess = permissionKey === `${moduleKey}.access`;
      if (!isModuleAccess && overrides.get(`${moduleKey}.access`) === "denied") return "denied";
      const page = permissionPage(moduleKey, permissionKey);
      const isPageAccess = permissionKey.startsWith(`${moduleKey}.pages.`) && permissionKey.endsWith(".access");
      if (!isPageAccess && page && overrides.get(`${moduleKey}.pages.${page[0]}.access`) === "denied") return "denied";
      const override = overrides.get(permissionKey);
      if (override) return override;
      return roleAllows(permissionKey) ? "allowed" : "denied";
    };

    const changedPermissionCount = () => {
      const keys = new Set([...originalOverrides.keys(), ...overrides.keys()]);
      return [...keys].filter((key) => originalOverrides.get(key) !== overrides.get(key)).length;
    };

    const updateModuleStatuses = () => {
      individualPermissionModules.forEach(([moduleKey, , , permissions]) => {
        const hierarchyKeys = [
          `${moduleKey}.access`,
          ...individualPermissionPages[moduleKey].map(([pageKey]) => `${moduleKey}.pages.${pageKey}.access`)
        ];
        const status = root.querySelector(`[data-module-status="${moduleKey}"]`);
        if (!status) return;
        const overrideCount = [...hierarchyKeys, ...permissions.map(([permissionKey]) => permissionKey)]
          .filter((permissionKey) => overrides.has(permissionKey)).length;
        const restricted = Boolean(selectedEmployee && effectiveState(`${moduleKey}.access`) === "denied");
        status.textContent = restricted ? "Restricted" : overrideCount ? "Customized" : "Inherited";
        status.title = restricted
          ? "Module access is denied by the individual override or inherited role settings; child permissions are inactive."
          : overrideCount
            ? `${overrideCount} individual permission override${overrideCount === 1 ? "" : "s"} configured.`
            : selectedEmployee
              ? "All permissions follow the default IT Staff role configuration."
              : "Select an IT Staff member to view inherited permissions.";
        status.className = `employee-module-status${restricted ? " is-restricted" : overrideCount ? " is-custom" : " is-inherited"}`;
      });
    };

    const renderPermissionStates = () => {
      root.querySelectorAll("[data-permission-row]").forEach((row) => {
        const permissionKey = row.dataset.permissionRow;
        const moduleKey = row.closest("[data-employee-module]")?.dataset.employeeModule;
        const level = row.dataset.permissionLevel;
        const pageKey = row.closest("[data-permission-page]")?.dataset.permissionPage.split(".").slice(1).join(".");
        const moduleDenied = selectedEmployee && moduleKey && permissionKey !== `${moduleKey}.access`
          && effectiveState(`${moduleKey}.access`) === "denied";
        const pageDenied = selectedEmployee && level === "action" && moduleKey && pageKey
          && effectiveState(`${moduleKey}.pages.${pageKey}.access`) === "denied";
        const disabled = !selectedEmployee || loadingPermissions || savingPermissions || Boolean(moduleDenied || pageDenied);
        row.classList.toggle("is-disabled-by-parent", disabled);
        row.querySelectorAll('input[type="radio"]').forEach((input) => {
          input.disabled = disabled;
          input.checked = input.value === (overrides.get(permissionKey) || "inherited");
        });
      });
      individualPermissionModules.forEach(([moduleKey]) => {
        const moduleDenied = Boolean(selectedEmployee && effectiveState(`${moduleKey}.access`) === "denied");
        const restrictionNote = root.querySelector(`[data-module-restriction="${moduleKey}"]`);
        if (restrictionNote) restrictionNote.hidden = !moduleDenied;
        root.querySelectorAll(`[data-permission-page^="${moduleKey}."]`).forEach((page) => {
          const pageKey = page.dataset.permissionPage.split(".").slice(1).join(".");
          const pageDenied = moduleDenied || Boolean(selectedEmployee && effectiveState(`${moduleKey}.pages.${pageKey}.access`) === "denied");
          page.classList.toggle("is-disabled-by-parent", moduleDenied);
          page.classList.toggle("is-page-restricted", !moduleDenied && pageDenied);
          let note = page.querySelector(".employee-permission-page-note");
          if (pageDenied && !moduleDenied && !note) {
            note = document.createElement("p");
            note.className = "employee-permission-page-note";
            note.textContent = "This page is restricted. Allow page access to edit its actions.";
            page.insertBefore(note, page.querySelector(".employee-permission-action-heading"));
          } else if ((!pageDenied || moduleDenied) && note) {
            note.remove();
          }
        });
        const moduleCard = root.querySelector(`[data-employee-module="${moduleKey}"]`);
        const clearButton = moduleCard?.querySelector('[data-module-action="clear"]');
        const selectButton = moduleCard?.querySelector('[data-module-action="select"]');
        if (clearButton) clearButton.disabled = !selectedEmployee || loadingPermissions || savingPermissions;
        if (selectButton) selectButton.disabled = !selectedEmployee || loadingPermissions || savingPermissions;
        const resetButton = moduleCard?.querySelector('[data-module-action="reset"]');
        if (resetButton) resetButton.disabled = !selectedEmployee || loadingPermissions || savingPermissions;
      });
      dirty = changedPermissionCount() > 0;
      const changedCount = changedPermissionCount();
      saveButton.dataset.employeeDirty = String(dirty);
      saveButton.dataset.employeeChangeCount = String(changedCount);
      saveButton.dataset.loading = String(loadingPermissions);
      saveButton.dataset.saving = String(savingPermissions);
      updateEmployeePermissionFooter();
      resetAllButton.disabled = !selectedEmployee || loadingPermissions || savingPermissions;
      updateModuleStatuses();
      const overrideCount = overrides.size;
      if (selectedEmployee) {
        selectedEmployee.override_count = overrideCount;
        root.querySelectorAll(".employee-permission-item").forEach((item) => {
          item.classList.toggle("has-overrides", Number(item.dataset.employeeId === selectedEmployee.id && overrideCount));
        });
      }
    };

    const loadEmployeePermissions = async (employee) => {
      if (selectedEmployee?.id === employee.id || loadingPermissions || savingPermissions || confirmingEmployeeSwitch) return;
      if (dirty) {
        confirmingEmployeeSwitch = true;
        const discardChanges = await showAppConfirm(
          `Discard ${changedPermissionCount()} unsaved permission change${changedPermissionCount() === 1 ? "" : "s"} and switch IT Staff member?`,
          "Discard"
        );
        confirmingEmployeeSwitch = false;
        if (!discardChanges) return;
      }
      loadingPermissions = true;
      renderPermissionStates();
      setMessage("Loading individual permissions…");
      try {
        const nextOverrides = new Map();
        if (isLocalAdministratorDemo()) {
          const saved = readDemoOverrides()[employee.id] || {};
          Object.entries(saved).forEach(([permissionKey, state]) => {
            if (permissionKey !== "employees.profile.edit"
              && (state === "allowed" || state === "denied")) {
              nextOverrides.set(permissionKey, state);
            }
          });
        } else if (window.LOCTIV_SUPABASE.isConfigured()) {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in as an administrator to load individual permissions.");
          const rows = await window.LOCTIV_SUPABASE.query("employee_permission_overrides", {
            select: "permission_key,override_state,module_key",
            employee_id: `eq.${employee.id}`,
            order: "permission_key.asc"
          }, session);
          rows.forEach((row) => {
            if (row.permission_key !== "employees.profile.edit") {
              nextOverrides.set(row.permission_key, row.override_state);
            }
          });
        } else {
          throw new Error("Connect Supabase to load individual permissions.");
        }
        selectedEmployee = employee;
        employeeRole = employee.role || "employee";
        rolePermissionKeys = new Set(employee.rolePermissions || []);
        overrides = nextOverrides;
        originalOverrides = new Map(nextOverrides);
        selectedName.textContent = employee.name || employee.full_name || employee.email || "Employee";
        selectedDetails.textContent = `${employee.employee_number || "No employee ID"} · ${employee.email || ""}`;
        selectedRole.hidden = false;
        selectedRole.textContent = "IT Staff";
        employeeList.querySelectorAll(".employee-permission-item").forEach((item) => {
          item.classList.toggle("selected", item.dataset.employeeId === employee.id);
          item.classList.toggle("has-overrides", item.dataset.overrideCount !== "0");
        });
        setMessage(nextOverrides.size ? "Individual overrides loaded." : "Inherited from role defaults.");
      } catch (error) {
        setMessage(error.message || "Unable to load individual overrides.", true);
      } finally {
        loadingPermissions = false;
        renderPermissionStates();
      }
    };

    const renderEmployeeList = () => {
      const query = searchInput.value.trim().toLowerCase();
      const demoOverrides = isLocalAdministratorDemo() ? readDemoOverrides() : {};
      const visible = employees.filter((employee) =>
        employee.status !== "inactive" && employee.role === "it_staff" && (
          !query
          || String(employee.name || employee.full_name || "").toLowerCase().includes(query)
          || String(employee.employee_number || "").toLowerCase().includes(query)
          || String(employee.email || "").toLowerCase().includes(query)
        )
      );
      employeeCount.textContent = String(visible.length);
      employeeList.innerHTML = visible.length ? visible.map((employee) => {
        const count = isLocalAdministratorDemo()
          ? Object.keys(demoOverrides[employee.id] || {}).filter((key) => key !== "employees.profile.edit").length
          : (employee.override_count || 0);
        return `
          <button type="button" class="employee-permission-item${selectedEmployee?.id === employee.id ? " selected" : ""}${count ? " has-overrides" : ""}"
            data-employee-id="${escapeHtml(employee.id)}" data-override-count="${count}">
            <span class="employee-permission-avatar">${escapeHtml(initials(employee.name || employee.full_name || employee.email || "Employee"))}</span>
            <span class="employee-permission-item-copy">
              <strong>${escapeHtml(employee.name || employee.full_name || employee.email || "Employee")}</strong>
              <small>${escapeHtml(employee.employee_number || "No employee ID")} · ${escapeHtml(employee.email || "")}</small>
              <small>${escapeHtml(employee.role === "it_staff" ? "IT Staff" : employee.role === "administrator" ? "Administrator" : "Employee")}</small>
            </span>
            ${count ? '<span class="employee-override-badge">Override</span>' : ""}
          </button>
        `;
      }).join("") : '<p class="employee-permission-empty">No active IT Staff accounts found.</p>';
      employeeList.querySelectorAll(".employee-permission-item").forEach((item) => {
        item.addEventListener("click", () => {
          const employee = employees.find((candidate) => candidate.id === item.dataset.employeeId);
          if (employee) loadEmployeePermissions(employee);
        });
      });
    };

    const loadEmployees = async () => {
      employeeList.innerHTML = '<p class="employee-permission-empty">Loading employees…</p>';
      if (isLocalAdministratorDemo()) {
        const roleAssignments = readDemoRoleAssignments();
        employees = readDemoEmployees().filter((employee) => employee.status !== "inactive").map((employee, index) => ({
          ...employee,
          role: roleAssignments[employee.profile_id || employee.id] || employee.role || (index === 1 ? "it_staff" : "employee"),
          rolePermissions: []
        }));
        renderEmployeeList();
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        employeeList.innerHTML = '<p class="employee-permission-empty">Connect Supabase to load employees.</p>';
        return;
      }
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to manage individual permissions.");
        const [employeeRows, profileRows, permissionRows, overrideRows] = await Promise.all([
          window.LOCTIV_SUPABASE.query("employees", {
            select: "id,profile_id,employee_number,department,position,status",
            status: "eq.active",
            order: "employee_number.asc",
            limit: "500"
          }, session),
          window.LOCTIV_SUPABASE.query("profiles", {
            select: "id,email,full_name,role,is_active",
            order: "full_name.asc",
            limit: "500"
          }, session),
          window.LOCTIV_SUPABASE.query("role_permissions", {
            select: "role,permission",
            order: "role.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("employee_permission_overrides", {
            select: "employee_id",
            order: "employee_id.asc"
          }, session)
        ]);
        const profileById = new Map(profileRows.map((profile) => [profile.id, profile]));
        const counts = new Map();
        overrideRows.forEach((row) => counts.set(row.employee_id, (counts.get(row.employee_id) || 0) + 1));
        const rolePermissions = new Map();
        permissionRows.forEach((row) => {
          rolePermissions.set(row.role, [...(rolePermissions.get(row.role) || []), row.permission]);
        });
        employees = employeeRows.map((employee) => {
          const profile = profileById.get(employee.profile_id);
          return {
            ...employee,
            name: profile?.full_name || profile?.email || employee.employee_number,
            email: profile?.email || "",
            role: profile?.role || "employee",
            is_active: profile?.is_active === true,
            rolePermissions: rolePermissions.get(profile?.role || "employee") || [],
            override_count: counts.get(employee.id) || 0
          };
        }).filter((employee) => employee.status === "active" && employee.role === "it_staff" && employee.is_active);
        renderEmployeeList();
      } catch (error) {
        employeeList.innerHTML = '<p class="employee-permission-empty">Unable to load employees.</p>';
        setMessage(error.message || "Unable to load employees.", true);
      }
    };

    root.querySelectorAll("[data-permission-row]").forEach((row) => {
      row.querySelectorAll('input[type="radio"]').forEach((input) => {
        input.addEventListener("change", () => {
          if (!selectedEmployee) return;
          const permissionKey = row.dataset.permissionRow;
          if (input.value === "inherited") overrides.delete(permissionKey);
          else overrides.set(permissionKey, input.value);
          renderPermissionStates();
          setMessage(dirty ? "Unsaved permission changes." : "Changes match the saved configuration.");
        });
      });
    });

    root.querySelectorAll(".employee-module-card").forEach((card) => {
      card.addEventListener("toggle", () => {
        if (!card.open) return;
        root.querySelectorAll(".employee-module-card").forEach((other) => {
          if (other !== card) other.open = false;
        });
      });
    });

    root.querySelectorAll("[data-module-action]").forEach((button) => {
      button.addEventListener("click", () => {
        if (!selectedEmployee) return;
        const module = individualPermissionModules.find(([key]) => key === button.dataset.module);
        if (!module) return;
        const action = button.dataset.moduleAction;
        const moduleKey = module[0];
        const permissionKeys = [
          `${moduleKey}.access`,
          ...individualPermissionPages[moduleKey].map(([pageKey]) => `${moduleKey}.pages.${pageKey}.access`),
          ...module[3].map(([permissionKey]) => permissionKey)
        ];
        permissionKeys.forEach((permissionKey) => {
          if (action === "reset") overrides.delete(permissionKey);
          else overrides.set(permissionKey, action === "select" ? "allowed" : "denied");
        });
        dirty = true;
        renderPermissionStates();
        setMessage(action === "reset" ? "Module reset to role inheritance." : "Unsaved module changes.");
      });
    });

    resetAllButton.addEventListener("click", async () => {
      if (!selectedEmployee) return;
      if (!await showAppConfirm("Remove all individual permission overrides for this employee?")) return;
      overrides = new Map();
      dirty = true;
      renderPermissionStates();
      setMessage("All overrides reset to role defaults.");
    });

    cancelButton.addEventListener("click", () => {
      overrides = new Map(originalOverrides);
      renderPermissionStates();
      setMessage("Unsaved changes discarded.");
    });

    saveButton.addEventListener("click", async () => {
      const modifiedCount = changedPermissionCount();
      if (!modifiedCount) return;
      if (modifiedCount && !selectedEmployee) return;
      const confirmationDetails = `${modifiedCount} permission change${modifiedCount === 1 ? "" : "s"} for ${selectedEmployee.name || selectedEmployee.full_name || selectedEmployee.email}`;
      if (!await showAppConfirm(`Save ${confirmationDetails}?`, "Save Changes")) return;
      const payload = [...overrides].map(([permissionKey, overrideState]) => {
        const module = permissionModule(permissionKey);
        const moduleKey = module?.[0] || "settings";
        return { module_key: moduleKey, permission_key: permissionKey, override_state: overrideState };
      });
      savingPermissions = true;
      renderPermissionStates();
      setMessage("Saving changes…");
      const errors = [];
      try {
        try {
          if (isLocalAdministratorDemo()) {
            const saved = readDemoOverrides();
            if (payload.length) {
              saved[selectedEmployee.id] = Object.fromEntries(payload.map((item) => [item.permission_key, item.override_state]));
            } else {
              delete saved[selectedEmployee.id];
            }
            localStorage.setItem(demoEmployeePermissionOverridesKey, JSON.stringify(saved));
          } else {
            const session = await window.LOCTIV_SUPABASE.getSession();
            if (!session) throw new Error("Sign in as an administrator to save permissions.");
            await window.LOCTIV_SUPABASE.rpc("set_employee_permission_overrides", {
              p_employee_id: selectedEmployee.id,
              p_overrides: payload
            }, session);
          }
          originalOverrides = new Map(overrides);
          renderEmployeeList();
        } catch (error) {
          errors.push(`Individual permissions: ${error.message || "Unable to save individual permissions."}`);
        }
        if (errors.length) {
          setMessage(`Changes could not be saved: ${errors.join(" ")}`, true);
        } else {
          setMessage("Individual permissions saved.");
          showActionFeedback("Individual employee permissions have been successfully updated.");
        }
      } finally {
        savingPermissions = false;
        renderPermissionStates();
      }
    });

    searchInput.addEventListener("input", renderEmployeeList);
    window.addEventListener("beforeunload", (event) => {
      if (!dirty && !getPendingGlobalAccessSettings().length) return;
      event.preventDefault();
      event.returnValue = "";
    });
    renderPermissionStates();
    loadEmployees();
  }

  function initializeRoleAccessOverview() {
    const roleRows = document.querySelector("[data-role-access-rows]");
    const assignmentRows = document.querySelector("[data-role-assignment-rows]");
    const roleMessage = document.querySelector("[data-role-access-message]");
    const assignmentMessage = document.querySelector("[data-role-assignment-message]");
    const extensionDemoAccessSelect = document.querySelector("#extension-demo-access-select");
    const extensionDemoAccessMessage = document.querySelector("#extension-demo-access-message");
    const ownProfileAccessSelect = document.querySelector("#own-profile-access-select");
    const ownProfileAccessMessage = document.querySelector("#own-profile-access-message");
    const globalAccessSaveButton = document.querySelector("#global-access-settings-save");
    const globalAccessCancelButton = document.querySelector("#global-access-settings-cancel");
    if (!roleRows || !assignmentRows || !roleMessage || !assignmentMessage
      || !extensionDemoAccessSelect || !extensionDemoAccessMessage
      || !ownProfileAccessSelect || !ownProfileAccessMessage
      || !globalAccessSaveButton || !globalAccessCancelButton) return;
    extensionDemoAccessSelect.selectedIndex = -1;
    ownProfileAccessSelect.selectedIndex = -1;
    const assignmentPagination = createTablePagination(assignmentRows, "user assignment", 5);
    const roleAssignmentSearch = document.querySelector("#role-assignment-search");

    const roleNames = {
      administrator: "Administrator",
      it_staff: "IT Staff",
      employee: "Employee"
    };
    const setMessage = (element, text, isError = false) => {
      element.textContent = text;
      element.classList.toggle("is-error", isError);
    };
    const showAccessLoadFailure = (select) => {
      if (select.dataset.userSelected !== "true") select.selectedIndex = -1;
    };
    const loadGlobalAccessValue = (label, rpcName) => withTimeout((async () => {
      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error(`Sign in as an administrator to manage ${label}.`);
      const enabled = await window.LOCTIV_SUPABASE.rpc(rpcName, {}, session);
      if (typeof enabled !== "boolean") throw new Error(`The ${label} setting is unavailable.`);
      return enabled;
    })(), `Loading ${label} timed out. Check your connection and try again.`);
    const setOwnProfileAccessState = (enabled) => {
      const value = enabled ? "enabled" : "disabled";
      ownProfileEditAccessEnabled = enabled;
      ownProfileEditAccessLoadError = "";
      ownProfileAccessSelect.dataset.savedValue = value;
      ownProfileAccessSelect.dataset.loadError = "false";
      if (ownProfileAccessSelect.dataset.userSelected !== "true") {
        ownProfileAccessSelect.value = value;
      } else if (ownProfileAccessSelect.value === value) {
        ownProfileAccessSelect.dataset.userSelected = "false";
      }
      ownProfileAccessSelect.disabled = !canManageGlobalAccessSettings();
      const currentValue = ownProfileAccessSelect.value;
      setMessage(ownProfileAccessMessage, !canManageGlobalAccessSettings()
        ? "Only an administrator can change this global setting."
        : currentValue !== value
          ? "Unsaved change. Use Save Global Settings to apply it."
          : enabled
            ? "Own Profile editing is enabled for all active IT Staff and Administrators."
            : "Own Profile editing is disabled for all active IT Staff and Administrators.");
      updateGlobalAccessSettingsFooter();
    };
    const setExtensionDemoAccessState = (enabled) => {
      const value = enabled ? "enabled" : "disabled";
      extensionDemoAccessSelect.dataset.savedValue = value;
      extensionDemoAccessSelect.dataset.loadError = "false";
      if (extensionDemoAccessSelect.dataset.userSelected !== "true") {
        extensionDemoAccessSelect.value = value;
      } else if (extensionDemoAccessSelect.value === value) {
        extensionDemoAccessSelect.dataset.userSelected = "false";
      }
      extensionDemoAccessSelect.disabled = !canManageGlobalAccessSettings();
      const currentValue = extensionDemoAccessSelect.value;
      setMessage(extensionDemoAccessMessage, !canManageGlobalAccessSettings()
        ? "Only an administrator can change this global setting."
        : currentValue !== value
          ? "Unsaved change. Use Save Global Settings to apply it."
          : enabled
            ? "Demo sign-in is available to all extension users."
            : "Demo sign-in is disabled for all extension users.");
      updateGlobalAccessSettingsFooter();
    };
    const loadExtensionDemoAccess = async () => {
      const saveVersion = Number(extensionDemoAccessSelect.dataset.saveVersion || 0);
      extensionDemoAccessSelect.disabled = true;
      try {
        if (isLocalAdministratorDemo()) {
          setExtensionDemoAccessState(readDemoSettings().extension_demo_access === true);
          return;
        }
        const enabled = await loadGlobalAccessValue("Demo Access", "get_extension_demo_access");
        if (saveVersion !== Number(extensionDemoAccessSelect.dataset.saveVersion || 0)) return;
        setExtensionDemoAccessState(enabled);
      } catch (error) {
        if (saveVersion !== Number(extensionDemoAccessSelect.dataset.saveVersion || 0)) return;
        extensionDemoAccessSelect.dataset.loadError = "true";
        showAccessLoadFailure(extensionDemoAccessSelect);
        const canManage = canManageGlobalAccessSettings();
        extensionDemoAccessSelect.disabled = !canManage;
        const detail = error.message || "Unable to load extension Demo access.";
        setMessage(
          extensionDemoAccessMessage,
          !canManage
            ? `${detail} Only an administrator can change this global setting.`
            : extensionDemoAccessSelect.dataset.userSelected === "true"
              ? `${detail} Your selection is ready to save.`
              : `${detail} Choose a value and use Save Global Settings to retry.`,
          true
        );
        updateGlobalAccessSettingsFooter();
      }
    };
    const loadOwnProfileAccess = async () => {
      const saveVersion = Number(ownProfileAccessSelect.dataset.saveVersion || 0);
      ownProfileAccessSelect.disabled = true;
      try {
        if (isLocalAdministratorDemo()) {
          setOwnProfileAccessState(readDemoSettings().own_profile_edit_access !== false);
          return;
        }
        const enabled = await loadGlobalAccessValue("Own Profile", "get_own_profile_edit_access");
        if (saveVersion !== Number(ownProfileAccessSelect.dataset.saveVersion || 0)) return;
        setOwnProfileAccessState(enabled);
      } catch (error) {
        if (saveVersion !== Number(ownProfileAccessSelect.dataset.saveVersion || 0)) return;
        ownProfileEditAccessEnabled = false;
        ownProfileEditAccessLoadError = "Unable to verify global Own Profile access. Refresh or contact an administrator.";
        ownProfileAccessSelect.dataset.loadError = "true";
        showAccessLoadFailure(ownProfileAccessSelect);
        const canManage = canManageGlobalAccessSettings();
        ownProfileAccessSelect.disabled = !canManage;
        const detail = formatGlobalAccessRpcError(
          "get_own_profile_edit_access",
          error,
          "Unable to load Own Profile access."
        );
        setMessage(
          ownProfileAccessMessage,
          !canManage
            ? `${detail} Only an administrator can change this global setting.`
            : ownProfileAccessSelect.dataset.userSelected === "true"
              ? `${detail} Your selection is ready to save.`
              : `${detail} Choose a value and use Save Global Settings to retry.`,
          true
        );
        updateGlobalAccessSettingsFooter();
      }
    };
    extensionDemoAccessSelect.addEventListener("change", () => {
      extensionDemoAccessSelect.dataset.userSelected = "true";
      if (extensionDemoAccessSelect.value === extensionDemoAccessSelect.dataset.savedValue) {
        setMessage(extensionDemoAccessMessage, extensionDemoAccessSelect.value === "enabled"
          ? "Demo sign-in is available to all extension users."
          : "Demo sign-in is disabled for all extension users.");
      } else {
        setMessage(extensionDemoAccessMessage, "Unsaved change. Use Save Global Settings to apply it.");
      }
      updateGlobalAccessSettingsFooter();
    });
    ownProfileAccessSelect.addEventListener("change", () => {
      ownProfileAccessSelect.dataset.userSelected = "true";
      if (ownProfileAccessSelect.value === ownProfileAccessSelect.dataset.savedValue) {
        setMessage(ownProfileAccessMessage, ownProfileAccessSelect.value === "enabled"
          ? "Own Profile editing is enabled for all active IT Staff and Administrators."
          : "Own Profile editing is disabled for all active IT Staff and Administrators.");
      } else {
        setMessage(ownProfileAccessMessage, "Unsaved change. Use Save Global Settings to apply it.");
      }
      updateGlobalAccessSettingsFooter();
    });
    globalAccessCancelButton.addEventListener("click", () => {
      globalAccessSettingDefinitions.forEach((definition) => {
        const select = document.getElementById(definition.selectId);
        const message = document.getElementById(definition.messageId);
        if (!select || !message) return;
        if (!select.dataset.savedValue) {
          select.value = "";
          select.dataset.userSelected = "false";
          setGlobalAccessSettingMessage(
            { select, message },
            select.dataset.loadError === "true"
              ? `Unable to load current ${definition.label}. Choose a value and use Save Global Settings to retry.`
              : "Choose a value"
          );
          return;
        }
        select.value = select.dataset.savedValue;
        select.dataset.userSelected = "false";
        const enabled = select.value === "enabled";
        setGlobalAccessSettingMessage(
          { select, message },
          definition.settingKey === "extension_demo_access"
            ? `Demo sign-in is ${enabled ? "available" : "disabled"} for all extension users.`
            : `Own Profile editing is ${enabled ? "enabled" : "disabled"} for all active IT Staff and Administrators.`
        );
      });
      updateGlobalAccessSettingsFooter();
    });
    globalAccessSaveButton.addEventListener("click", async () => {
      const pending = getPendingGlobalAccessSettings();
      if (!pending.length) return;
      const descriptions = pending.map(({ settingKey, label }) => (
        settingKey === "extension_demo_access"
          ? `${label} for all extension users`
          : `${label} for all active IT Staff and Administrators`
      ));
      if (!await showAppConfirm(`Save ${descriptions.join(" and ")}?`, "Save Global Settings")) return;
      const errors = await savePendingGlobalAccessSettings();
      if (errors.length) return;
      showActionFeedback("Global access settings have been successfully updated.");
    });
    loadExtensionDemoAccess();
    loadOwnProfileAccess();
    const demoRoleAssignmentsKey = "loctiv-demo-role-assignments";
    const demoPromotionAttemptsKey = "loctiv-demo-admin-promotion-attempts";
    let roleAssignmentProfiles = [];

    const isProtectedRoleAssignmentProfile = (profile) => (
      profile?.id === "f1459adc-f78c-48d3-9df7-0685933ca31d"
      || String(profile?.email || "").trim().toLowerCase() === "admin@loctiv.com"
      || String(profile?.full_name || "").trim().toLowerCase() === "tiano2"
    );

    const saveRoleAssignment = async (profile, newRole) => {
      if (profile.role === newRole) return;
      if (isProtectedRoleAssignmentProfile(profile)) {
        showActionFeedback("The Tiano2 / admin@loctiv.com account role is protected.", "error");
        return;
      }
      if (newRole === "administrator" && profile.role !== "administrator") {
        const confirmation = await showAdministratorPromotionModal(profile);
        if (!confirmation.confirmed) return;
        if (!confirmation.password) {
          showActionFeedback("Invalid password. Please try again.", "error");
          return;
        }

        if (isLocalAdministratorDemo()) {
          const now = Date.now();
          let attempts = [];
          try {
            attempts = JSON.parse(localStorage.getItem(demoPromotionAttemptsKey) || "[]");
            if (!Array.isArray(attempts)) attempts = [];
          } catch {
            attempts = [];
          }
          attempts = attempts.filter((timestamp) => now - Number(timestamp) < 15 * 60 * 1000);
          if (attempts.length >= 5) {
            showActionFeedback("Too many failed attempts. Try again later.", "error");
            return;
          }
          try {
            const matches = await verifyDemoAdminPassword(confirmation.password);
            if (!matches) {
              attempts.push(now);
              localStorage.setItem(demoPromotionAttemptsKey, JSON.stringify(attempts));
              showActionFeedback("Invalid password. Please try again.", "error");
              return;
            }
          } catch (error) {
            showActionFeedback(error.message || "Invalid password. Please try again.", "error");
            return;
          }
          let roleAssignments = {};
          try {
            roleAssignments = JSON.parse(localStorage.getItem(demoRoleAssignmentsKey) || "{}");
            if (!roleAssignments || typeof roleAssignments !== "object") roleAssignments = {};
          } catch {
            roleAssignments = {};
          }
          roleAssignments[profile.id] = "administrator";
          localStorage.setItem(demoRoleAssignmentsKey, JSON.stringify(roleAssignments));
          localStorage.removeItem(demoPromotionAttemptsKey);
          await recordDemoAction("UPDATE", `Promoted ${profile.name || profile.email} to Administrator`, "Roles & Access", {
            employee_id: profile.id,
            previous_role: profile.role,
            new_role: "administrator",
            authorization_result: "success"
          });
          showActionFeedback("User role has been successfully changed to Administrator.");
          loadOverview();
          return;
        }

        try {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in as an administrator to manage role assignments.");
          const result = await window.LOCTIV_SUPABASE.invokeFunction("role-promotion", {
            profile_id: profile.id,
            new_role: "administrator",
            password: confirmation.password
          }, session);
          showActionFeedback(
            result?.notification_warning || "User role has been successfully changed to Administrator.",
            result?.notification_warning ? "warning" : undefined
          );
          loadOverview();
        } catch (error) {
          const message = /invalid password/i.test(error.message || "")
            ? "Invalid password. Please try again."
            : /unauthorized|authorized/i.test(error.message || "")
              ? "Role changes require administrator access. Sign in with an administrator account to continue."
              : error.message || "Authentication failure. The role was preserved.";
          showActionFeedback(message, "error");
        }
        return;
      }

      if (isLocalAdministratorDemo()) {
        let roleAssignments = {};
        try {
          roleAssignments = JSON.parse(localStorage.getItem(demoRoleAssignmentsKey) || "{}");
          if (!roleAssignments || typeof roleAssignments !== "object") roleAssignments = {};
        } catch {
          roleAssignments = {};
        }
        roleAssignments[profile.id] = newRole;
        localStorage.setItem(demoRoleAssignmentsKey, JSON.stringify(roleAssignments));
        await recordDemoAction("UPDATE", `Changed ${profile.name || profile.email} role to ${roleNames[newRole]}`, "Roles & Access", {
          employee_id: profile.id,
          previous_role: profile.role,
          new_role: newRole,
          authorization_result: "authorized"
        });
        showActionFeedback(`User role has been successfully changed to ${roleNames[newRole]}.`);
        loadOverview();
        return;
      }

      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to manage role assignments.");
        const result = await window.LOCTIV_SUPABASE.invokeFunction("role-promotion", {
          profile_id: profile.id,
          new_role: newRole
        }, session);
        showActionFeedback(
          result?.notification_warning || `User role has been successfully changed to ${roleNames[newRole]}.`,
          result?.notification_warning ? "warning" : undefined
        );
        loadOverview();
      } catch (error) {
        showActionFeedback(error.message || "Server error. The existing role was preserved.", "error");
      }
    };

    assignmentRows.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-role-save]");
      if (!button || !assignmentRows.contains(button)) return;
      const profile = roleAssignmentProfiles.find((item) => item.id === button.dataset.roleSave);
      const select = button.closest("tr")?.querySelector("[data-role-profile-id]");
      if (!profile || !select) return;
      button.disabled = true;
      try {
        await saveRoleAssignment(profile, select.value);
      } finally {
        button.disabled = false;
      }
    });

    const renderRoleAssignmentProfiles = (profiles, sessionUserId = "") => {
      if (!assignmentPagination) return;
      const query = String(roleAssignmentSearch?.value || "").trim().toLowerCase();
      const filteredProfiles = profiles.filter((profile) => {
        const roleLabel = roleNames[profile.role] || profile.role || "";
        return !query || [profile.full_name, profile.email, profile.role, roleLabel]
          .some((value) => String(value || "").toLowerCase().includes(query));
      });

      assignmentPagination.setRows(filteredProfiles.map((profile) => {
        const protectedProfile = isProtectedRoleAssignmentProfile(profile);
        const currentAccount = profile.id === sessionUserId;
        return `
          <tr>
            <td><strong>${escapeHtml(profile.full_name || "Unnamed user")}</strong></td>
            <td>${escapeHtml(profile.email)}</td>
            <td>${currentAccount || protectedProfile || !roleAssignmentManage
              ? `<span class="role-access-badge">${escapeHtml(roleNames[profile.role] || profile.role)}</span>`
              : `<select class="role-assignment-select" data-role-profile-id="${escapeHtml(profile.id)}" aria-label="Assigned role for ${escapeHtml(profile.full_name || profile.email)}">
                  <option value="employee"${profile.role === "employee" ? " selected" : ""}>Employee</option>
                  <option value="it_staff"${profile.role === "it_staff" ? " selected" : ""}>IT Staff</option>
                  <option value="administrator"${profile.role === "administrator" ? " selected" : ""}>Administrator</option>
                </select>`}</td>
            <td><span class="role-access-status${profile.is_active ? " is-active" : ""}">${profile.is_active ? "Active" : "Inactive"}</span></td>
            <td>${currentAccount
              ? '<span class="role-access-readonly">Current account</span>'
              : protectedProfile
                ? '<span class="role-access-readonly">Protected account</span>'
                : !roleAssignmentManage
                  ? '<span class="role-access-readonly">No permission</span>'
                  : `<button class="button secondary-button role-assignment-save" type="button" data-role-save="${escapeHtml(profile.id)}">Save Changes</button>`}</td>
          </tr>
        `;
      }), `<tr><td colspan="5" class="role-access-empty">${query ? "No matching user assignments found." : "No user assignments found."}</td></tr>`);
    };

    roleAssignmentSearch?.addEventListener("input", () => {
      renderRoleAssignmentProfiles(roleAssignmentProfiles, roleAssignmentProfilesSessionId);
    });

    let roleAssignmentManage = false;
    let roleAssignmentProfilesSessionId = "";

    const loadOverview = async () => {
      if (!window.LOCTIV_SUPABASE.isConfigured() || isLocalAdministratorDemo()) {
        if (!isLocalAdministratorDemo()) {
          setMessage(roleMessage, "Connect Supabase or use the local administrator demo to load role access.", true);
          setMessage(assignmentMessage, "Connect Supabase or use the local administrator demo to load user assignments.", true);
          roleRows.innerHTML = '<tr><td colspan="4" class="role-access-empty">Role data is unavailable.</td></tr>';
          roleAssignmentProfiles = [];
          assignmentPagination.setRows([], '<tr><td colspan="5" class="role-access-empty">User assignments are unavailable.</td></tr>');
          return;
        }

        const demoEmployees = readDemoEmployees()
          .filter((employee) => employee.status !== "inactive");
        const demoProfiles = [
          {
            id: "demo-admin-001",
            full_name: "System Administrator",
            email: "sys@admin.com",
            role: "administrator",
            is_active: true
          },
          ...demoEmployees.map((employee, index) => ({
            id: employee.profile_id || employee.id,
            full_name: employee.name || employee.full_name || employee.email,
            email: employee.email || `employee${index + 1}@loctiv.demo`,
            role: index === 1 ? "it_staff" : "employee",
            is_active: true
          }))
        ];
        let demoRoleAssignments = {};
        try {
          demoRoleAssignments = JSON.parse(localStorage.getItem(demoRoleAssignmentsKey) || "{}");
          if (!demoRoleAssignments || typeof demoRoleAssignments !== "object") demoRoleAssignments = {};
        } catch {
          demoRoleAssignments = {};
        }
        demoProfiles.forEach((profile) => {
          if (demoRoleAssignments[profile.id]) profile.role = demoRoleAssignments[profile.id];
        });
        const demoPermissionNames = {
          administrator: ["admin.full", "Manage all system modules", "Manage role permissions"],
          it_staff: ["admin.view", "devices.manage", "tickets.manage", "Manage assigned operational modules"],
          employee: ["employee.own", "View own profile", "View own work session"]
        };
        const membersByRole = new Map();
        demoProfiles.forEach((profile) => {
          membersByRole.set(profile.role, (membersByRole.get(profile.role) || 0) + 1);
        });
        roleRows.innerHTML = Object.entries(roleNames).map(([role, label]) => {
          const grants = demoPermissionNames[role];
          const grantSummary = `${grants.slice(0, 3).map(escapeHtml).join(", ")}${grants.length > 3 ? ` +${grants.length - 3} more` : ""}`;
          return `<tr>
            <td><strong>${escapeHtml(label)}</strong></td>
            <td><span class="role-access-grants" title="${escapeHtml(grants.join(", "))}">${grantSummary}</span></td>
            <td>${membersByRole.get(role) || 0}</td>
            <td>${role === "administrator" ? '<span class="role-access-readonly">Full access</span>' : '<span class="role-access-readonly">Role managed</span>'}</td>
          </tr>`;
        }).join("");
        roleAssignmentProfiles = demoProfiles;
        roleAssignmentManage = true;
        roleAssignmentProfilesSessionId = "demo-admin-001";
        assignmentPagination.setRows(demoProfiles.map((profile) => {
          const protectedProfile = isProtectedRoleAssignmentProfile(profile);
          const currentAccount = profile.role === "administrator" && profile.id === "demo-admin-001";
          return `
            <tr>
              <td><strong>${escapeHtml(profile.full_name || "Unnamed user")}</strong></td>
              <td>${escapeHtml(profile.email)}</td>
              <td>${protectedProfile || currentAccount
                ? `<span class="role-access-badge">${escapeHtml(roleNames[profile.role] || profile.role)}</span>`
                : `<select class="role-assignment-select" data-role-profile-id="${escapeHtml(profile.id)}" aria-label="Assigned role for ${escapeHtml(profile.full_name || profile.email)}">
                    <option value="employee"${profile.role === "employee" ? " selected" : ""}>Employee</option>
                    <option value="it_staff"${profile.role === "it_staff" ? " selected" : ""}>IT Staff</option>
                    <option value="administrator"${profile.role === "administrator" ? " selected" : ""}>Administrator</option>
                  </select>`}</td>
              <td><span class="role-access-status is-active">Active</span></td>
              <td>${protectedProfile
                ? '<span class="role-access-readonly">Protected account</span>'
                : currentAccount
                  ? '<span class="role-access-readonly">Current account</span>'
                  : `<button class="button secondary-button role-assignment-save" type="button" data-role-save="${escapeHtml(profile.id)}">Save Changes</button>`}</td>
            </tr>
          `;
        }), '<tr><td colspan="5" class="role-access-empty">No user assignments found.</td></tr>');
        setMessage(roleMessage, `${Object.values(demoPermissionNames).reduce((total, grants) => total + grants.length, 0)} permission grants across ${Object.keys(roleNames).length} roles.`);
        setMessage(assignmentMessage, "");
        return;
      }

      try {
        const session = await withTimeout(
          window.LOCTIV_SUPABASE.getSession(),
          "Loading the current session timed out. Check your connection and try again."
        );
        if (!session) throw new Error("Sign in as an administrator to view role assignments.");
        const [permissions, profiles] = await withTimeout(Promise.all([
          window.LOCTIV_SUPABASE.query("role_permissions", {
            select: "role,permission",
            order: "role.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("profiles", {
            select: "id,email,full_name,role,is_active",
            is_active: "eq.true",
            order: "full_name.asc",
            limit: "500"
          }, session)
        ]), "Loading Roles & Access timed out. Check your connection and try again.");
        const membersByRole = new Map();
        profiles.forEach((profile) => {
          membersByRole.set(profile.role, (membersByRole.get(profile.role) || 0) + 1);
        });
        roleAssignmentManage = authenticatedProfile?.role === "administrator";
        roleAssignmentProfilesSessionId = session.user.id;
        roleRows.innerHTML = Object.entries(roleNames).map(([role, label]) => {
          const grants = permissions.filter((item) => item.role === role).map((item) => item.permission);
          const grantSummary = grants.length
            ? `${grants.slice(0, 3).map(escapeHtml).join(", ")}${grants.length > 3 ? ` +${grants.length - 3} more` : ""}`
            : "No permissions configured";
          const canConfigure = roleAssignmentManage && role === "it_staff";
          const accessLabel = role === "administrator"
            ? '<span class="role-access-readonly">Full access</span>'
            : '<span class="role-access-readonly">Account managed</span>';
          return `<tr>
            <td><strong>${escapeHtml(label)}</strong></td>
            <td><span class="role-access-grants" title="${escapeHtml(grants.join(", "))}">${grantSummary}</span></td>
            <td>${membersByRole.get(role) || 0}</td>
            <td>${role === "administrator" ? accessLabel : canConfigure ? `<button class="button secondary-button role-access-configure" type="button" data-configure-role="${escapeHtml(role)}">Configure</button>` : accessLabel}</td>
          </tr>`;
        }).join("");
        roleAssignmentProfiles = profiles;
        renderRoleAssignmentProfiles(profiles, session.user.id);
        setMessage(roleMessage, `${permissions.length} permission grants across ${Object.keys(roleNames).length} roles.`);
        setMessage(assignmentMessage, "");
      } catch (error) {
        const message = error.message || "Unable to load role access.";
        roleRows.innerHTML = '<tr><td colspan="4" class="role-access-empty">Unable to load role access.</td></tr>';
        roleAssignmentProfiles = [];
        assignmentPagination.setRows([], '<tr><td colspan="5" class="role-access-empty">Unable to load user assignments.</td></tr>');
        setMessage(roleMessage, message, true);
        setMessage(assignmentMessage, message, true);
      }
    };

    document.querySelectorAll("[data-configure-role]").forEach((button) => {
      button.addEventListener("click", () => {
        const role = button.dataset.configureRole;
        ["#laptop-permission-role", "#ticket-config-permission-role"].forEach((selector) => {
          const select = document.querySelector(selector);
          if (!select) return;
          select.value = role;
          select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        document.querySelector("#laptop-permission-role")?.focus();
      });
    });
    loadOverview();
  }

  function initializeTicketConfigurationPermissions() {
    const roleSelect = document.querySelector("#ticket-config-permission-role");
    const message = document.querySelector("#ticket-config-permission-message");
    const controls = [...document.querySelectorAll("[data-ticket-config-permission]")];
    if (!roleSelect || !message || !controls.length) return;

    const setMessage = (text, isError = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", isError);
      message.classList.toggle("is-success", !isError && /(loaded|saved)/i.test(text));
    };
    const loadRole = async () => {
      controls.forEach((control) => { control.disabled = true; });
      roleSelect.disabled = true;
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to manage ticket permissions.");
        const current = await window.LOCTIV_SUPABASE.rpc("get_my_ticket_configuration_permissions", {}, session);
        if (current?.can_configure !== true) {
          setMessage("Only administrators can change ticket configuration permissions.", true);
          return;
        }
        const rows = await window.LOCTIV_SUPABASE.query("role_permissions", {
          select: "permission",
          role: `eq.${roleSelect.value}`
        }, session);
        const granted = new Set(rows.map((item) => item.permission));
        controls.forEach((control) => {
          control.checked = granted.has(control.dataset.ticketConfigPermission);
          control.disabled = false;
        });
        roleSelect.disabled = false;
        setMessage(`${roleSelect.options[roleSelect.selectedIndex].text} ticket permissions loaded.`);
      } catch (error) {
        setMessage(error.message || "Unable to load ticket permissions.", true);
      }
    };
    roleSelect.addEventListener("change", loadRole);
    controls.forEach((control) => control.addEventListener("change", async () => {
      const previous = !control.checked;
      control.disabled = true;
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in as an administrator to manage ticket permissions.");
        await window.LOCTIV_SUPABASE.rpc("set_ticket_configuration_permission", {
          p_role: roleSelect.value,
          p_permission: control.dataset.ticketConfigPermission,
          p_enabled: control.checked
        }, session);
        setMessage(`${control.closest(".laptop-permission-row").querySelector("strong").textContent} permission saved.`);
      } catch (error) {
        control.checked = previous;
        setMessage(error.message || "Unable to save ticket permission.", true);
      } finally {
        control.disabled = false;
      }
    }));
    loadRole();
  }

  function initializeTicketConfiguration() {
    const root = document.querySelector(".ticket-configuration");
    if (!root) return;
    const sections = Object.fromEntries([...root.querySelectorAll("[data-ticket-config-section]")]
      .map((section) => [section.dataset.ticketConfigSection, section]));
    const categoryForm = root.querySelector("[data-category-form]");
    const categoryDialog = root.querySelector("[data-category-dialog]");
    const categoryDialogTitle = root.querySelector("#ticket-category-dialog-title");
    const categoryFormMessage = root.querySelector("[data-category-form-message]");
    const openCategoryCreate = root.querySelector("[data-category-open-create]");
    const priorityForm = root.querySelector("[data-priority-form]");
    const priorityDialog = root.querySelector("[data-priority-dialog]");
    const priorityDialogTitle = root.querySelector("#ticket-priority-dialog-title");
    const priorityFormMessage = root.querySelector("[data-priority-form-message]");
    const openPriorityCreate = root.querySelector("[data-priority-open-create]");
    const categoryRows = root.querySelector("[data-category-rows]");
    const priorityRows = root.querySelector("[data-priority-rows]");
    const categoryMessage = root.querySelector("[data-category-message]");
    const priorityMessage = root.querySelector("[data-priority-message]");
    const accessMessage = root.querySelector("[data-ticket-config-access-message]");
    const configTabs = [...document.querySelectorAll(
      '.module-tab[data-tab="categories"], .module-tab[data-tab="priorities"]'
    )];
    const categoryPriorityOptions = root.querySelector("[data-category-priority-options]");
    const categoryPriorityPicker = root.querySelector("[data-category-priorities]");
    const categoryDefaultPriority = root.querySelector("[data-category-default-priority]");
    let permissions;
    const savedConfigScope = sessionStorage.getItem("loctiv-ticket-scope");
    let activeConfigTab = savedConfigScope === "priorities"
      ? "priorities"
      : "categories";
    let categories = [];
    let priorities = [];
    let categoryPriorityMap = new Map();
    const categoryTable = createTablePagination(categoryRows, "category", 6);
    const syncConfigTabs = () => {
      const currentScope = sessionStorage.getItem("loctiv-ticket-scope");
      const isConfigScope = currentScope === "categories" || currentScope === "priorities";
      if (isConfigScope) activeConfigTab = currentScope;
      const categoryView = permissions?.categories?.view === true;
      const priorityView = permissions?.priorities?.view === true;
      if (activeConfigTab === "categories" && !categoryView && priorityView) activeConfigTab = "priorities";
      if (activeConfigTab === "priorities" && !priorityView && categoryView) activeConfigTab = "categories";
      configTabs.forEach((tab) => {
        const selected = tab.dataset.tab === activeConfigTab;
        const allowed = tab.dataset.tab === "categories" ? categoryView : priorityView;
        tab.hidden = !allowed;
        tab.classList.toggle("active", isConfigScope && selected && allowed);
        tab.setAttribute("aria-selected", String(isConfigScope && selected && allowed));
      });
      Object.entries(sections).forEach(([sectionName, section]) => {
        const allowed = sectionName === "categories" ? categoryView : priorityView;
        section.hidden = !allowed || sectionName !== activeConfigTab;
      });
      const hasViewPermission = categoryView || priorityView;
      if (hasViewPermission && isConfigScope) {
        sessionStorage.setItem("loctiv-ticket-scope", activeConfigTab);
        document.querySelectorAll('.module-panel[data-tab-panel="categories"], .module-panel[data-tab-panel="priorities"]')
          .forEach((panel) => panel.classList.toggle("active", panel.dataset.tabPanel === "categories"));
        configTabs.forEach((tab) => {
          const selected = tab.dataset.tab === activeConfigTab && !tab.hidden;
          tab.classList.toggle("active", selected);
          tab.setAttribute("aria-selected", String(selected));
        });
      }
      accessMessage.hidden = hasViewPermission;
      if (!hasViewPermission) {
        accessMessage.textContent = "You do not have permission to view ticket category or priority settings.";
      }
      return hasViewPermission;
    };
    const demoPrioritySeeds = [
      { id: "demo-priority-low", name: "Low", description: "", display_color: "#22C55E", display_order: 1, is_active: true },
      { id: "demo-priority-medium", name: "Medium", description: "", display_color: "#3B82F6", display_order: 2, is_active: true },
      { id: "demo-priority-high", name: "High", description: "", display_color: "#F59E0B", display_order: 3, is_active: true },
      { id: "demo-priority-urgent", name: "Urgent", description: "", display_color: "#EF4444", display_order: 4, is_active: true }
    ];
    const demoCategorySeeds = [
      { id: "demo-category-account", name: "Account and Login", description: "Sign-in, password, and employee account access.", is_active: true, default_priority_id: "demo-priority-medium" },
      { id: "demo-category-extension", name: "Browser Extension Issue", description: "Extension installation, syncing, or functionality.", is_active: true, default_priority_id: "demo-priority-medium" },
      { id: "demo-category-website", name: "Website Blocking", description: "Website access and blocking policy issues.", is_active: true, default_priority_id: "demo-priority-high" },
      { id: "demo-category-hardware", name: "Hardware", description: "Assigned laptop and peripheral issues.", is_active: true, default_priority_id: "demo-priority-low" },
      { id: "demo-category-other", name: "Other", description: "Other employee support requests.", is_active: true, default_priority_id: "demo-priority-low" }
    ];
    const readDemoTicketConfig = (key, seed) => {
      const saved = localStorage.getItem(key);
      if (saved === null) return seed.map((item) => ({ ...item }));
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) throw new Error(`Local demo ticket configuration is invalid: ${key}`);
      if (key === "loctiv-demo-ticket-priorities") {
        return parsed.map((item, index) => ({
          ...item,
          display_color: item.display_color || item.color || ["#22C55E", "#3B82F6", "#F59E0B", "#EF4444"][index] || "#64748B",
          display_order: Number(item.display_order ?? item.order ?? index + 1),
          is_active: item.is_active !== false
        }));
      }
      return parsed;
    };
    const saveDemoTicketConfig = () => {
      localStorage.setItem("loctiv-demo-ticket-categories", JSON.stringify(categories));
      localStorage.setItem("loctiv-demo-ticket-priorities", JSON.stringify(priorities));
      localStorage.setItem("loctiv-demo-ticket-category-priorities", JSON.stringify(
        Object.fromEntries(categoryPriorityMap)
      ));
    };

    const setMessage = (element, text, isError = false) => {
      element.textContent = text;
      element.classList.toggle("is-error", isError);
      element.classList.toggle("is-success", !isError && /(loaded|saved|created|updated|deactivated)/i.test(text));
    };
    const syncCategoryPriorityChips = () => {
      const defaultId = categoryDefaultPriority.value;
      categoryPriorityOptions.querySelectorAll("[data-category-priority-option]").forEach((checkbox) => {
        const chip = checkbox.closest(".ticket-category-priority-chip");
        chip?.classList.toggle("is-selected", checkbox.checked);
        chip?.classList.toggle("is-default", checkbox.value === defaultId);
        const defaultTag = chip?.querySelector("[data-category-default-tag]");
        if (defaultTag) defaultTag.hidden = checkbox.value !== defaultId;
      });
    };
    const setFormError = (element, text) => {
      element.querySelector("[data-error-text]").textContent = text;
      element.classList.toggle("is-error", Boolean(text));
      element.hidden = !text;
    };
    const setCategoryFormError = (text) => setFormError(categoryFormMessage, text);
    const setPriorityFormError = (text) => setFormError(priorityFormMessage, text);
    const nextAvailablePriorityOrder = () => {
      const usedOrders = new Set(priorities.map((priority) => Number(priority.display_order)));
      for (let order = 1; order <= 999; order += 1) {
        if (!usedOrders.has(order)) return order;
      }
      return "";
    };
    const renderRows = () => {
      categoryTable.setRows(categories.map((item) => {
        const defaultPriority = priorities.find((priority) => priority.id === item.default_priority_id);
        const assignedPriorities = (categoryPriorityMap.get(item.id) || [])
          .map((priorityId) => priorities.find((priority) => priority.id === priorityId))
          .filter(Boolean);
        return `
          <tr data-record-id="${escapeHtml(item.id)}">
            <td><span class="ticket-category-name">${escapeHtml(item.name)}</span></td>
            <td>${escapeHtml(item.description || "—")}</td>
            <td>${defaultPriority
              ? `<span class="ticket-priority-badge" style="--priority-color:${escapeHtml(defaultPriority.display_color || "#64748B")}">${escapeHtml(defaultPriority.name)}</span>`
              : '<span class="ticket-priority-badge is-unavailable">Unavailable</span>'}</td>
            <td><span class="ticket-category-priority-badges">${assignedPriorities.length
              ? assignedPriorities.map((priority) => `<span class="ticket-priority-badge" style="--priority-color:${escapeHtml(priority.display_color || "#64748B")}">${escapeHtml(priority.name)}</span>`).join("")
              : '<span class="ticket-config-empty">No active priorities</span>'}</span></td>
            <td><span class="ticket-config-status ticket-category-status${item.is_active ? " is-active" : ""}"><i aria-hidden="true"></i>${item.is_active ? "Active" : "Inactive"}</span></td>
            <td class="ticket-config-actions ticket-category-actions-cell">
              <details class="device-inventory-actions ticket-category-actions">
                <summary aria-label="Actions for ${escapeHtml(item.name)}" title="Actions">
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"></path><path d="m19.4 13.5 1.1.85-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.45.84l-.2 1.4h-2.2l-.2-1.4a7.8 7.8 0 0 1-1.45-.84l-1.3.5-1.1-1.9 1.1-.85a7.4 7.4 0 0 1 0-1.68l-1.1-.85 1.1-1.9 1.3.5a7.8 7.8 0 0 1 1.45-.84l.2-1.4h2.2l.2 1.4a7.8 7.8 0 0 1 1.45.84l1.3-.5 1.1 1.9-1.1.85a7.4 7.4 0 0 1 0 1.68Z" transform="translate(-1.5 -1.5)"></path></svg>
                </summary>
                <div class="device-inventory-action-menu" role="group" aria-label="Actions for ${escapeHtml(item.name)}">
                  ${permissions.categories.edit ? `<button type="button" data-edit-category="${escapeHtml(item.id)}"><span>Edit</span></button>` : ""}
                  ${item.is_active && permissions.categories.deactivate ? `<button type="button" data-deactivate-category="${escapeHtml(item.id)}"><span>Deactivate</span></button>` : ""}
                </div>
              </details>
            </td>
          </tr>
        `;
      }), '<tr><td colspan="6" class="ticket-config-empty">No categories found.</td></tr>');
      priorityRows.innerHTML = priorities.length ? priorities.map((item) => `
        <tr>
          <td><span class="ticket-priority-name">${escapeHtml(item.name)}</span></td>
          <td>${escapeHtml(item.description || "—")}</td>
          <td><span class="ticket-priority-color"><i style="--priority-color:${escapeHtml(item.display_color || "#64748B")}"></i><span>${escapeHtml(String(item.display_color || "#64748B").toUpperCase())}</span></span></td>
          <td>${escapeHtml(item.display_order)}</td>
          <td><span class="ticket-config-status ticket-priority-status${item.is_active ? " is-active" : ""}">${item.is_active ? "Active" : "Inactive"}</span></td>
          <td class="ticket-config-actions ticket-priority-actions">
            <details class="device-inventory-actions ticket-priority-actions-menu">
              <summary aria-label="Actions for ${escapeHtml(item.name)}" title="Actions">
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"></path><path d="m19.4 13.5 1.1.85-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.45.84l-.2 1.4h-2.2l-.2-1.4a7.8 7.8 0 0 1-1.45-.84l-1.3.5-1.1-1.9 1.1-.85a7.4 7.4 0 0 1 0-1.68l-1.1-.85 1.1-1.9 1.3.5a7.8 7.8 0 0 1 1.45-.84l.2-1.4h2.2l.2 1.4a7.8 7.8 0 0 1 1.45.84l1.3-.5 1.1 1.9-1.1.85a7.4 7.4 0 0 1 0 1.68Z" transform="translate(-1.5 -1.5)"></path></svg>
              </summary>
              <div class="device-inventory-action-menu" role="group" aria-label="Actions for ${escapeHtml(item.name)}">
                ${permissions.priorities.edit ? `<button type="button" data-edit-priority="${escapeHtml(item.id)}"><span>Edit</span></button>` : ""}
                ${item.is_active && permissions.priorities.deactivate ? `<button class="is-danger" type="button" data-deactivate-priority="${escapeHtml(item.id)}"><span>Deactivate</span></button>` : ""}
                ${permissions.priorities.delete ? `<button class="is-danger" type="button" data-delete-priority="${escapeHtml(item.id)}"><span>Delete</span></button>` : ""}
              </div>
            </details>
          </td>
        </tr>
      `).join("") : `<tr><td colspan="6" class="ticket-config-empty">${permissions.priorities.create ? "No priorities configured yet. Add a priority to get started." : "No priorities configured."}</td></tr>`;
    };
    const refresh = async () => {
      categoryRows.innerHTML = '<tr><td colspan="6">Loading categories…</td></tr>';
      priorityRows.innerHTML = '<tr><td colspan="6">Loading priorities…</td></tr>';
      try {
        const isDemo = isLocalAdministratorDemo();
        if (isDemo) {
          priorities = readDemoTicketConfig("loctiv-demo-ticket-priorities", demoPrioritySeeds);
          categories = readDemoTicketConfig("loctiv-demo-ticket-categories", demoCategorySeeds);
          const savedMap = localStorage.getItem("loctiv-demo-ticket-category-priorities");
          const priorityMap = savedMap === null
            ? {
              "demo-category-account": ["demo-priority-low", "demo-priority-medium", "demo-priority-high"],
              "demo-category-extension": ["demo-priority-low", "demo-priority-medium", "demo-priority-high", "demo-priority-urgent"],
              "demo-category-website": ["demo-priority-medium", "demo-priority-high", "demo-priority-urgent"],
              "demo-category-hardware": ["demo-priority-low", "demo-priority-medium", "demo-priority-high"],
              "demo-category-other": ["demo-priority-low", "demo-priority-medium"]
            }
            : JSON.parse(savedMap);
          if (!priorityMap || typeof priorityMap !== "object" || Array.isArray(priorityMap)) {
            throw new Error("Local demo ticket category priorities are invalid.");
          }
          categoryPriorityMap = new Map(Object.entries(priorityMap));
          permissions = {
            categories: { view: true, create: true, edit: true, deactivate: true },
            priorities: { view: true, create: true, edit: true, deactivate: true }
          };
          saveDemoTicketConfig();
        } else {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in to load ticket configuration.");
          permissions = await window.LOCTIV_SUPABASE.rpc("get_my_ticket_configuration_permissions", {}, session);
          const categoryView = permissions?.categories?.view === true;
          const priorityView = permissions?.priorities?.view === true;
          if (!syncConfigTabs()) return;
          const [categoryData, priorityData, categoryPriorityRows] = await Promise.all([
            categoryView ? window.LOCTIV_SUPABASE.query("ticket_categories", {
              select: "id,name,description,is_active,default_priority_id,created_at,updated_at",
              order: "name.asc"
            }, session) : Promise.resolve([]),
            window.LOCTIV_SUPABASE.query("ticket_priorities", {
              select: "id,name,description,display_color,display_order,is_active,created_at,updated_at",
              order: "display_order.asc,name.asc"
            }, session),
            categoryView ? window.LOCTIV_SUPABASE.query("ticket_category_priorities", {
              select: "category_id,priority_id"
            }, session) : Promise.resolve([])
          ]);
          categories = categoryData;
          priorities = priorityData;
          categoryPriorityMap = new Map();
          categoryPriorityRows.forEach(({ category_id, priority_id }) => {
            categoryPriorityMap.set(category_id, [...(categoryPriorityMap.get(category_id) || []), priority_id]);
          });
        }
        const categoryView = permissions?.categories?.view === true;
        const priorityView = permissions?.priorities?.view === true;
        if (!syncConfigTabs()) return;
        categoryPriorityOptions.replaceChildren();
        categoryDefaultPriority.replaceChildren(new Option("Select a default priority", ""));
        priorities.filter((priority) => priority.is_active).forEach((priority) => {
          categoryDefaultPriority.add(new Option(priority.name, priority.id));
        });
        priorities.filter((priority) => priority.is_active).forEach((priority) => {
          const label = document.createElement("label");
          label.className = "ticket-category-priority-chip";
          label.style.setProperty("--priority-color", priority.display_color || "#64748B");
          const checkbox = document.createElement("input");
          checkbox.type = "checkbox";
          checkbox.name = "priority_ids";
          checkbox.value = priority.id;
          checkbox.dataset.categoryPriorityOption = "";
          checkbox.checked = true;
          const name = document.createElement("span");
          name.textContent = priority.name;
          const defaultTag = document.createElement("small");
          defaultTag.textContent = "Default";
          defaultTag.dataset.categoryDefaultTag = "";
          defaultTag.hidden = true;
          label.append(checkbox, name, defaultTag);
          categoryPriorityOptions.append(label);
        });
        syncCategoryPriorityChips();
        renderRows();
        setMessage(categoryMessage, categoryView ? "Categories loaded." : "");
        setMessage(priorityMessage, priorityView ? "Priorities loaded." : "");
        categoryForm.querySelector("[data-category-save]").hidden = !(permissions.categories.create || permissions.categories.edit);
        openCategoryCreate.hidden = !permissions.categories.create;
        categoryForm.querySelectorAll("input:not([type=hidden]), select").forEach((input) => { input.disabled = !(permissions.categories.create || permissions.categories.edit); });
        categoryForm.elements.namedItem("is_active").querySelector('option[value="false"]').disabled = !permissions.categories.deactivate;
        categoryPriorityPicker.disabled = (!(permissions.categories.create || permissions.categories.edit)
          || !permissions.priorities.view);
        categoryDefaultPriority.disabled = !((permissions.categories.create || permissions.categories.edit)
          && permissions.priorities.view);
        categoryPriorityPicker.title = categoryPriorityPicker.disabled
          ? "Category create/edit and priority view permissions are required to change these assignments."
          : "";
        priorityForm.querySelector("[data-priority-save]").hidden = !permissions.priorities.create;
        priorityForm.querySelectorAll("input:not([type=hidden]), select").forEach((input) => { input.disabled = !permissions.priorities.create; });
        priorityForm.elements.namedItem("is_active").querySelector('option[value="false"]').disabled = !permissions.priorities.deactivate;
        openPriorityCreate.hidden = !permissions.priorities.create;
        if (!priorityForm.elements.namedItem("id").value && !priorityForm.elements.namedItem("name").value) {
          priorityForm.elements.namedItem("display_order").value = String(nextAvailablePriorityOrder());
        }
        syncPriorityColorValue();
      } catch (error) {
        setMessage(categoryMessage, error.message || "Unable to load ticket configuration.", true);
        setMessage(priorityMessage, error.message || "Unable to load ticket configuration.", true);
      }
    };
    const resetCategory = () => {
      categoryForm.reset();
      setCategoryFormError("");
      categoryForm.elements.namedItem("id").value = "";
      categoryForm.querySelector("[data-category-save]").textContent = "Create Category";
      categoryDialogTitle.textContent = "Create Category";
      const defaultPriority = priorities.find((priority) => priority.is_active && priority.name.toLowerCase() === "medium")
        || priorities.find((priority) => priority.is_active);
      categoryDefaultPriority.value = defaultPriority?.id || "";
      categoryForm.querySelector("[data-category-save]").hidden = !permissions?.categories?.create;
      categoryForm.querySelectorAll("input:not([type=hidden]), select").forEach((control) => {
        control.disabled = !(permissions?.categories?.create || permissions?.categories?.edit);
      });
      categoryPriorityOptions.querySelectorAll("[data-category-priority-option]").forEach((checkbox) => {
        checkbox.checked = true;
        checkbox.disabled = !(permissions?.categories?.create || permissions?.categories?.edit)
          || !permissions?.priorities?.view;
      });
      categoryDefaultPriority.disabled = !(permissions?.categories?.create || permissions?.categories?.edit)
        || !permissions?.priorities?.view;
      syncCategoryPriorityChips();
    };
    const resetPriority = () => {
      priorityForm.reset();
      setPriorityFormError("");
      priorityForm.elements.namedItem("id").value = "";
      priorityForm.elements.namedItem("display_color").value = "#3B82F6";
      priorityForm.elements.namedItem("display_order").value = String(nextAvailablePriorityOrder());
      priorityForm.querySelector("[data-priority-save]").textContent = "Add Priority";
      priorityDialogTitle.textContent = "Add Priority";
      priorityForm.querySelector("[data-priority-save]").hidden = !permissions?.priorities?.create;
      priorityForm.querySelectorAll("input:not([type=hidden]), select").forEach((control) => {
        control.disabled = !permissions?.priorities?.create;
      });
      syncPriorityColorValue();
    };
    const syncPriorityColorValue = () => {
      const colorInput = priorityForm.elements.namedItem("display_color");
      const colorValue = priorityForm.querySelector("[data-priority-color-value]");
      colorValue.value = colorInput.value.toUpperCase();
      colorValue.textContent = colorInput.value.toUpperCase();
      colorValue.style.setProperty("--priority-color", colorInput.value);
    };

    configTabs.forEach((tab) => tab.addEventListener("click", () => {
      activeConfigTab = tab.dataset.tab;
      sessionStorage.setItem("loctiv-ticket-scope", activeConfigTab);
      syncConfigTabs();
    }));

    openCategoryCreate.addEventListener("click", () => {
      resetCategory();
      categoryDialog.showModal();
      categoryForm.elements.namedItem("name").focus();
    });
    openPriorityCreate.addEventListener("click", () => {
      resetPriority();
      priorityDialog.showModal();
      priorityForm.elements.namedItem("name").focus();
    });
    priorityDialog.querySelector("[data-priority-dialog-close]").addEventListener("click", () => {
      priorityDialog.close();
      resetPriority();
    });
    priorityDialog.addEventListener("close", resetPriority);
    categoryDialog.querySelector("[data-category-dialog-close]").addEventListener("click", () => {
      categoryDialog.close();
      resetCategory();
    });
    categoryDialog.addEventListener("close", resetCategory);
    categoryForm.querySelector("[data-category-cancel]").addEventListener("click", () => {
      categoryDialog.close();
      resetCategory();
    });
    categoryDefaultPriority.addEventListener("change", () => {
      const selectedDefault = [...categoryPriorityOptions.querySelectorAll("[data-category-priority-option]")]
        .find((checkbox) => checkbox.value === categoryDefaultPriority.value);
      if (selectedDefault) selectedDefault.checked = true;
      setCategoryFormError("");
      syncCategoryPriorityChips();
    });
    categoryPriorityOptions.addEventListener("change", (event) => {
      const checkbox = event.target.closest("[data-category-priority-option]");
      if (!checkbox) return;
      if (!checkbox.checked && checkbox.value === categoryDefaultPriority.value) {
        setCategoryFormError("Choose a different default priority before removing this one.");
      } else {
        setCategoryFormError("");
      }
      syncCategoryPriorityChips();
    });

    categoryForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(categoryForm));
      const save = categoryForm.querySelector("[data-category-save]");
      setCategoryFormError("");
      save.disabled = true;
      try {
        const categoryName = values.name.trim();
        const currentCategory = categories.find((category) => category.id === values.id);
        if (!categoryName) throw new Error("Enter a category name.");
        if (categoryName.length > 80) throw new Error("Category name cannot exceed 80 characters.");
        if (categories.some((category) =>
          category.id !== values.id && category.name.trim().toLowerCase() === categoryName.toLowerCase()
        )) throw new Error("A category with this name already exists.");
        const selectedPriorityIds = [...categoryPriorityOptions.querySelectorAll(
          "input[name='priority_ids']:checked"
        )].map((checkbox) => checkbox.value);
        const defaultPriorityId = categoryDefaultPriority.value;
        if (!priorities.some((priority) => priority.id === defaultPriorityId && priority.is_active)) {
          throw new Error("Select an active default priority.");
        }
        if (!selectedPriorityIds.includes(defaultPriorityId)) {
          throw new Error("Select the default priority under Available Priorities, or choose another default.");
        }
        if (selectedPriorityIds.some((priorityId) =>
          !priorities.some((priority) => priority.id === priorityId && priority.is_active)
        )) {
          throw new Error("Only active priorities can be assigned to a category.");
        }
        if ((permissions?.categories?.create || permissions?.categories?.edit)
          && permissions?.priorities?.view && !selectedPriorityIds.length) {
          throw new Error("Select at least one active priority for this category.");
        }
        if (isLocalAdministratorDemo()) {
          const existing = values.id ? currentCategory : null;
          if (values.id && !existing) throw new Error("Demo ticket category not found.");
          const savedCategory = {
            ...(existing || { id: `demo-category-${crypto.randomUUID()}` }),
            name: categoryName,
            description: values.description.trim(),
            is_active: values.is_active !== "false",
            default_priority_id: defaultPriorityId
          };
          categories = existing
            ? categories.map((category) => category.id === existing.id ? savedCategory : category)
            : [...categories, savedCategory];
          categoryPriorityMap.set(savedCategory.id, selectedPriorityIds);
          saveDemoTicketConfig();
          await refresh();
          categoryDialog.close();
          resetCategory();
          setMessage(categoryMessage, values.id ? "Category and default priority updated." : "Category created.");
          return;
        }
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in to save ticket categories.");
        const categoryResult = await window.LOCTIV_SUPABASE.rpc("save_ticket_category_with_default", {
          p_category_id: values.id || null,
          p_name: categoryName,
          p_description: values.description.trim() || null,
          p_is_active: values.is_active !== "false",
          p_default_priority_id: defaultPriorityId
        }, session);
        const savedCategory = Array.isArray(categoryResult) ? categoryResult[0] : categoryResult;
        if ((permissions?.categories?.create || permissions?.categories?.edit)
          && permissions?.priorities?.view) {
          try {
            await window.LOCTIV_SUPABASE.rpc("save_ticket_category_priorities", {
              p_category_id: savedCategory.id,
              p_priority_ids: selectedPriorityIds
            }, session);
          } catch (error) {
            categoryForm.elements.namedItem("id").value = savedCategory.id;
            categoryForm.querySelector("[data-category-save]").textContent = "Save Category";
            throw new Error(`Category was saved, but its priority assignments were not: ${error.message}`);
          }
        }
        await refresh();
        categoryDialog.close();
        resetCategory();
        setMessage(categoryMessage, values.id ? "Category and default priority updated." : "Category created.");
      } catch (error) {
        setCategoryFormError(error.message || "Unable to save category.");
      } finally {
        save.disabled = false;
      }
    });
    priorityForm.elements.namedItem("display_color").addEventListener("input", syncPriorityColorValue);
    priorityForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const values = Object.fromEntries(new FormData(priorityForm));
      const save = priorityForm.querySelector("[data-priority-save]");
      setPriorityFormError("");
      const priorityName = values.name.trim();
      const priorityOrder = Number(values.display_order);
      const priorityId = values.id || "";
      const currentPriority = priorities.find((priority) => priority.id === priorityId);
      const isActive = priorityForm.elements.namedItem("is_active").disabled
        ? currentPriority?.is_active ?? true
        : values.is_active !== "false";
      if (!priorityName || priorityName.length > 40) {
        setPriorityFormError("Priority name must be between 1 and 40 characters.");
        return;
      }
      if (!Number.isInteger(priorityOrder) || priorityOrder < 1 || priorityOrder > 999) {
        setPriorityFormError("Display order must be a whole number between 1 and 999.");
        return;
      }
      if (priorities.some((priority) => priority.id !== priorityId
        && priority.name.trim().toLowerCase() === priorityName.toLowerCase())) {
        setPriorityFormError("A priority with this name already exists.");
        return;
      }
      if (priorities.some((priority) => priority.id !== priorityId
        && Number(priority.display_order) === priorityOrder)) {
        setPriorityFormError("This display order is already used by another priority.");
        return;
      }
      if (currentPriority?.is_active && !isActive
        && priorities.filter((priority) => priority.is_active).length <= 1) {
        setPriorityFormError("At least one priority must remain active.");
        return;
      }
      save.disabled = true;
      try {
        if (isLocalAdministratorDemo()) {
          const savedPriority = {
            ...(currentPriority || { id: `demo-priority-${crypto.randomUUID()}` }),
            name: priorityName,
            description: values.description.trim(),
            display_color: values.display_color,
            display_order: priorityOrder,
            is_active: isActive
          };
          priorities = currentPriority
            ? priorities.map((priority) => priority.id === currentPriority.id ? savedPriority : priority)
            : [...priorities, savedPriority];
          saveDemoTicketConfig();
          priorityDialog.close();
          await refresh();
          setMessage(priorityMessage, priorityId ? "Priority updated." : "Priority created.");
          showActionFeedback(priorityId ? "Priority updated." : "Priority added.");
          return;
        }
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in to save ticket priorities.");
        await window.LOCTIV_SUPABASE.rpc("save_ticket_priority", {
          p_priority_id: priorityId || null,
          p_name: priorityName,
          p_description: values.description.trim() || null,
          p_display_color: values.display_color,
          p_display_order: priorityOrder,
          p_is_active: isActive
        }, session);
        priorityDialog.close();
        await refresh();
        resetPriority();
        setMessage(priorityMessage, priorityId ? "Priority updated." : "Priority created.");
        showActionFeedback(priorityId ? "Priority updated." : "Priority added.");
      } catch (error) {
        setPriorityFormError(error.message || "Unable to save priority.");
      } finally {
        save.disabled = false;
      }
    });
    priorityForm.querySelector("[data-priority-cancel]").addEventListener("click", () => {
      priorityDialog.close();
      resetPriority();
    });
    root.addEventListener("click", async (event) => {
      const editCategory = event.target.closest("[data-edit-category]");
      if (editCategory) {
        editCategory.closest(".device-inventory-actions").open = false;
        const item = categories.find((category) => category.id === editCategory.dataset.editCategory);
        if (!item) return;
        categoryForm.elements.namedItem("id").value = item.id;
        categoryForm.elements.namedItem("name").value = item.name;
        categoryForm.elements.namedItem("description").value = item.description || "";
        categoryForm.elements.namedItem("is_active").value = String(item.is_active);
        categoryDefaultPriority.value = item.default_priority_id || "";
        const assignedPriorities = new Set(categoryPriorityMap.get(item.id) || []);
        categoryPriorityOptions.querySelectorAll("input[name='priority_ids']").forEach((checkbox) => {
          checkbox.checked = assignedPriorities.has(checkbox.value)
            || checkbox.value === item.default_priority_id;
        });
        setCategoryFormError("");
        syncCategoryPriorityChips();
        categoryForm.querySelector("[data-category-save]").textContent = "Save Category";
        categoryDialogTitle.textContent = "Edit Category";
        categoryForm.querySelector("[data-category-save]").hidden = !permissions.categories.edit;
        categoryForm.querySelectorAll("input:not([type=hidden]), select").forEach((control) => { control.disabled = !permissions.categories.edit; });
        categoryDialog.showModal();
        categoryForm.elements.namedItem("name").focus();
        return;
      }
      const editPriority = event.target.closest("[data-edit-priority]");
      if (editPriority) {
        editPriority.closest(".device-inventory-actions").open = false;
        const item = priorities.find((priority) => priority.id === editPriority.dataset.editPriority);
        if (!item) return;
        priorityForm.elements.namedItem("id").value = item.id;
        priorityForm.elements.namedItem("name").value = item.name;
        priorityForm.elements.namedItem("description").value = item.description || "";
        priorityForm.elements.namedItem("display_color").value = item.display_color;
        priorityForm.elements.namedItem("display_order").value = String(item.display_order);
        priorityForm.elements.namedItem("is_active").value = String(item.is_active);
        priorityForm.querySelector("[data-priority-save]").textContent = "Save Priority";
        priorityDialogTitle.textContent = "Edit Priority";
        priorityForm.querySelector("[data-priority-save]").hidden = !permissions.priorities.edit;
        priorityForm.querySelectorAll("input:not([type=hidden]), select").forEach((control) => { control.disabled = !permissions.priorities.edit; });
        priorityForm.elements.namedItem("is_active").disabled = !permissions.priorities.deactivate;
        syncPriorityColorValue();
        priorityDialog.showModal();
        priorityForm.elements.namedItem("name").focus();
        return;
      }
      const deletePriority = event.target.closest("[data-delete-priority]");
      if (deletePriority) {
        deletePriority.closest(".device-inventory-actions").open = false;
        const item = priorities.find((priority) => priority.id === deletePriority.dataset.deletePriority);
        if (!item || !await showAppConfirm(
          `Delete priority “${item.name}”? This is only allowed when no tickets or categories reference it.`,
          "Delete"
        )) return;
        deletePriority.disabled = true;
        let deletionCompleted = false;
        try {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in to delete ticket priorities.");
          await window.LOCTIV_SUPABASE.rpc("delete_ticket_priority", {
            p_priority_id: item.id
          }, session);
          deletionCompleted = true;
          await refresh();
          setMessage(priorityMessage, "Priority deleted.");
          showActionFeedback("Priority deleted.");
        } catch (error) {
          if (!deletionCompleted) await recordDeleteFailure("Ticket Management", item.id, item.name, error);
          setMessage(priorityMessage, error.message || "Unable to delete ticket priority.", true);
        } finally {
          deletePriority.disabled = false;
        }
        return;
      }
      const deactivateCategory = event.target.closest("[data-deactivate-category]");
      const deactivatePriority = event.target.closest("[data-deactivate-priority]");
      if (!deactivateCategory && !deactivatePriority) return;
      if (deactivateCategory) deactivateCategory.closest(".device-inventory-actions").open = false;
      if (deactivatePriority) deactivatePriority.closest(".device-inventory-actions").open = false;
      const kind = deactivateCategory ? "category" : "priority";
      const id = (deactivateCategory || deactivatePriority).dataset[`deactivate${kind[0].toUpperCase()}${kind.slice(1)}`];
      const item = (kind === "category" ? categories : priorities).find((entry) => entry.id === id);
      if (isLocalAdministratorDemo() && kind === "priority" && item?.is_active
        && priorities.filter((priority) => priority.is_active).length <= 1) {
        setMessage(priorityMessage, "At least one priority must remain active.", true);
        return;
      }
      if (!item || !await showAppConfirm(`Deactivate ${kind} “${item.name}”? Existing tickets will keep their saved ${kind}.`, "Deactivate")) return;
      try {
        if (isLocalAdministratorDemo()) {
          if (kind === "category") {
            categories = categories.map((category) =>
              category.id === id ? { ...category, is_active: false } : category
            );
          } else {
            priorities = priorities.map((priority) =>
              priority.id === id ? { ...priority, is_active: false } : priority
            );
          }
          saveDemoTicketConfig();
          setMessage(kind === "category" ? categoryMessage : priorityMessage, `${kind === "category" ? "Category" : "Priority"} deactivated.`);
          await refresh();
          if (kind === "priority") showActionFeedback("Priority deactivated.");
          return;
        }
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error(`Sign in to deactivate this ${kind}.`);
        await window.LOCTIV_SUPABASE.rpc(`deactivate_ticket_${kind}`, {
          [`p_${kind}_id`]: id
        }, session);
        await refresh();
        setMessage(kind === "category" ? categoryMessage : priorityMessage, `${kind === "category" ? "Category" : "Priority"} deactivated.`);
        if (kind === "priority") showActionFeedback("Priority deactivated.");
      } catch (error) {
        setMessage(kind === "category" ? categoryMessage : priorityMessage, error.message || `Unable to deactivate ${kind}.`, true);
      }
    });
    refresh();
  }

  function initializeTicketOperations(root) {
    if (!root) return;
    const scope = root.dataset.ticketScope;
    const body = root.querySelector("[data-ticket-rows]");
    const message = root.querySelector("[data-ticket-message]");
    const pagination = createTablePagination(body, "ticket", 9);
    const categoryDialog = root.querySelector("[data-ticket-category-dialog]");
    const categoryForm = root.querySelector("[data-ticket-category-form]");
    const categorySelect = root.querySelector("[data-ticket-category-select]");
    const categoryMessage = root.querySelector("[data-ticket-category-message]");
    const categorySaveButton = categoryForm.querySelector("[data-ticket-category-save]");
    const form = document.querySelector("[data-ticket-form]");
    const dialog = document.querySelector("[data-ticket-dialog]");
    const categoryFilter = root.querySelector("[data-ticket-category-filter]");
    const priorityFilter = root.querySelector("[data-ticket-priority-filter]");
    const dateFromFilter = root.querySelector("[data-ticket-date-from]");
    const dateToFilter = root.querySelector("[data-ticket-date-to]");
    const dateRangeLabel = root.querySelector("[data-ticket-date-range-label]");
    const dateRangeError = root.querySelector("[data-ticket-date-error]");
    const dateRangePicker = root.querySelector(".ticket-date-range-field");
    let rows = [];
    let categories = [];
    let priorities = [];
    let categoryPriorityMap = new Map();
    let employees = [];
    let profiles = [];
    let canManage = false;
    let activeTicket = null;
    const pendingTicketActions = new Set();
    const element = (name) => form.elements.namedItem(name);
    const setMessage = (text, error = false) => {
      message.textContent = text;
      message.classList.toggle("is-error", error);
    };
    const setFormMessage = (text, error = false) => {
      form.querySelector("[data-ticket-form-message]").textContent = text;
      form.querySelector("[data-ticket-form-message]").classList.toggle("is-error", error);
    };
    const populateOptions = (select, items, placeholder, selectedId) => {
      select.replaceChildren(new Option(placeholder, ""));
      items.forEach((item) => select.add(new Option(item.name, item.id)));
      if (selectedId && !items.some((item) => item.id === selectedId)) {
        const savedLabel = select.name === "category_id"
          ? element("category_id").dataset.savedLabel
          : select.name === "priority_id" ? element("priority_id").dataset.savedLabel : null;
        select.add(new Option(savedLabel || "Inactive option (unchanged)", selectedId));
      }
      if (selectedId) select.value = selectedId;
    };
    const populateCategoryPriorities = (select, categoryId, selectedId) => {
      const priorityIds = categoryPriorityMap.get(categoryId) || [];
      const available = priorities.filter((item) => priorityIds.includes(item.id));
      populateOptions(select, available, "Select priority", selectedId);
      select.disabled = !available.length;
      return available;
    };
    const refreshFilterOptions = () => {
      const selectedCategory = categoryFilter.value;
      const selectedPriority = priorityFilter.value;
      populateOptions(categoryFilter, categories, "All categories");
      populateOptions(priorityFilter, priorities, "All priorities");
      if (categories.some((item) => item.id === selectedCategory)) categoryFilter.value = selectedCategory;
      if (priorities.some((item) => item.id === selectedPriority)) priorityFilter.value = selectedPriority;
    };
    const filteredRows = () => {
      const query = root.querySelector("[data-ticket-search]").value.trim().toLowerCase();
      const status = root.querySelector("[data-ticket-status]").value;
      const categoryId = categoryFilter.value;
      const priorityId = priorityFilter.value;
      const from = dateFromFilter.value;
      const to = dateToFilter.value;
      if (from && to && from > to) return [];
      return rows.filter((item) => {
        if (scope === "open" && ["resolved", "closed"].includes(item.status)) return false;
        if (status && item.status !== status) return false;
        if (categoryId && item.category_id !== categoryId) return false;
        if (priorityId && item.priority_id !== priorityId) return false;
        const date = String(item.created_at || "").slice(0, 10);
        if (from && date < from) return false;
        if (to && date > to) return false;
        if (query && ![
          item.ticket_number, item.subject, item.employee_name, item.employee_number,
          item.category, item.priority
        ].some((value) => String(value || "").toLowerCase().includes(query))) return false;
        return true;
      });
    };
    const renderRows = () => {
      const filtered = filteredRows();
      pagination.setRows(filtered.map((item) => {
        const closed = ["resolved", "closed"].includes(String(item.status).toLowerCase());
        const actionItems = canManage
          ? `<button type="button" role="menuitem" data-ticket-action="change-category" data-ticket-id="${escapeHtml(item.id)}">Change Category</button>
             <button type="button" role="menuitem" data-ticket-action="${closed ? "reopen" : "close"}" data-ticket-id="${escapeHtml(item.id)}">${closed ? "Reopen Ticket" : "Close Ticket"}</button>`
          : "";
        return `
        <tr>
          <td><a class="ticket-id-link" href="#tickets?ticketId=${encodeURIComponent(item.id)}" data-ticket-view="${escapeHtml(item.id)}">${escapeHtml(item.ticket_number)}</a></td>
          <td>${escapeHtml(item.subject)}</td>
          <td>${escapeHtml(item.employee_name)}</td>
          <td>${escapeHtml(item.category || "—")}</td>
          <td><span class="ticket-priority-badge" style="--priority-color:${escapeHtml(item.priority_color || "#64748B")}">${escapeHtml(item.priority || "—")}</span></td>
          <td><span class="ticket-config-status ticket-status-pill is-${escapeHtml(String(item.status || "open").replaceAll("_", "-"))}">${escapeHtml(item.status === "open" ? "New" : item.status === "waiting" ? "Pending" : String(item.status || "").replaceAll("_", " "))}</span></td>
          <td>${escapeHtml(item.assigned_name || "Unassigned")}</td>
          <td>${escapeHtml(formatAuditDate(item.created_at))}</td>
          <td class="ticket-actions-cell">${canManage ? `
            <div class="ticket-actions-menu-wrap">
              <button class="ticket-actions-trigger" type="button" aria-label="Manage Ticket" title="Manage Ticket" aria-haspopup="menu" aria-expanded="false" data-ticket-menu-trigger="${escapeHtml(item.id)}">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"></path><path d="m19.4 13.5 1.1.85-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.45.84l-.2 1.4h-2.2l-.2-1.4a7.8 7.8 0 0 1-1.45-.84l-1.3.5-1.1-1.9 1.1-.85a7.4 7.4 0 0 1 0-1.68l-1.1-.85 1.1-1.9 1.3.5a7.8 7.8 0 0 1 1.45-.84l.2-1.4h2.2l.2 1.4a7.8 7.8 0 0 1 1.45.84l1.3-.5 1.1 1.9-1.1.85a7.4 7.4 0 0 1 0 1.68Z" transform="translate(-1.5 -1.5)"></path></svg>
              </button>
              <div class="ticket-actions-menu" role="menu" aria-label="Manage ticket" hidden>${actionItems}</div>
            </div>` : "—"}</td>
        </tr>
      `;
      }), '<tr><td colspan="9" class="ticket-config-empty">No tickets match the selected filters.</td></tr>');
    };
    const updateDateRangeDisplay = () => {
      const from = dateFromFilter.value;
      const to = dateToFilter.value;
      const invalid = Boolean(from && to && from > to);
      dateRangeError.hidden = !invalid;
      dateFromFilter.setCustomValidity(invalid ? "Start date cannot be later than end date." : "");
      dateToFilter.setCustomValidity(invalid ? "End date cannot be earlier than start date." : "");
      const formatDate = (value) => new Intl.DateTimeFormat("en-US", {
        month: "short", day: "2-digit", year: "numeric"
      }).format(new Date(`${value}T00:00:00`));
      dateRangeLabel.textContent = from && to
        ? `${formatDate(from)} – ${formatDate(to)}`
        : from ? `From ${formatDate(from)}`
          : to ? `Through ${formatDate(to)}`
            : "Select date range";
    };
    const fillForm = (ticket = null) => {
      form.reset();
      activeTicket = ticket;
      element("id").value = ticket?.id || "";
      element("subject").value = ticket?.subject || "";
      element("description").value = ticket?.description || "";
      element("status").value = ticket?.status || "open";
      element("employee_id").required = !ticket;
      form.querySelector("[data-ticket-employee-field]").hidden = Boolean(ticket);
      form.querySelector("[data-ticket-management-fields]").hidden = !ticket;
      form.querySelector("[data-ticket-dialog-title]").textContent = "Ticket Details";
      form.querySelector("[data-ticket-dialog-subtitle]").textContent = ticket
        ? `${ticket.ticket_number} · ${ticket.employee_name}`
        : "Review or update an employee support ticket.";
      form.querySelector("[data-ticket-save]").hidden = !canManage;
      const conversationSection = form.querySelector("[data-ticket-conversation-section]");
      conversationSection.hidden = !ticket;
      form.querySelector("[data-ticket-reply-field]").hidden = !canManage || ["resolved", "closed"].includes(ticket?.status);
      form.querySelector("[data-ticket-reply-send]").hidden = !canManage || ["resolved", "closed"].includes(ticket?.status);
      form.querySelector("[data-ticket-reply]").disabled = !canManage || ["resolved", "closed"].includes(ticket?.status);
      form.querySelector("[data-ticket-reply-message]").textContent = "";
      form.querySelector("[data-ticket-conversation]").textContent = ticket ? "Loading conversation…" : "";
      form.querySelectorAll("input,textarea,select").forEach((control) => {
        control.disabled = !canManage;
      });
      form.querySelectorAll("[data-ticket-close]").forEach((button) => { button.disabled = false; });
      populateOptions(element("employee_id"), employees, "Select employee");
      addEmployeeSelectSearch(element("employee_id"));
      if (ticket) {
        element("category_id").dataset.savedLabel = ticket.category || "Inactive category";
        element("priority_id").dataset.savedLabel = ticket.priority || "Inactive priority";
      }
      populateOptions(element("category_id"), categories, "Select category", ticket?.category_id);
      populateCategoryPriorities(element("priority_id"), element("category_id").value, ticket?.priority_id);
      const assignableProfiles = profiles.filter((profile) => ["administrator", "it_staff"].includes(profile.role));
      populateOptions(element("assigned_to"), assignableProfiles.map((profile) => ({
        id: profile.id, name: profile.full_name || profile.email
      })), "Unassigned", ticket?.assigned_to);
      addEmployeeSelectSearch(element("assigned_to"));
      setFormMessage("");
      form.querySelector("[data-ticket-save]").textContent = ticket ? "Save Changes" : "Create Ticket";
    };
    const openForm = (ticket = null) => {
      fillForm(ticket);
      dialog.showModal();
      if (ticket) loadConversation(ticket);
    };
    const renderConversation = (messages, ticket) => {
      const container = form.querySelector("[data-ticket-conversation]");
      container.replaceChildren();
      if (!messages.length) {
        container.textContent = "No replies yet.";
        return;
      }
      messages.forEach((item) => {
        const profile = profiles.find((candidate) => candidate.id === item.author_profile_id);
        const article = document.createElement("article");
        article.className = "ticket-conversation-message";
        const header = document.createElement("header");
        const author = document.createElement("strong");
        author.textContent = item.author
          || profile?.full_name
          || profile?.email
          || (item.author_profile_id ? "LOCTIV team" : ticket.employee_name || "Employee");
        const date = document.createElement("time");
        date.textContent = formatAuditDate(item.created_at);
        const body = document.createElement("p");
        body.textContent = item.body;
        header.append(author, date);
        article.append(header, body);
        container.append(article);
      });
    };
    const loadConversation = async (ticket) => {
      try {
        const messages = ticket.messages || (window.LOCTIV_SUPABASE.isConfigured()
          ? await window.LOCTIV_SUPABASE.query("ticket_messages", {
            select: "id,ticket_id,author_profile_id,body,created_at",
            ticket_id: `eq.${ticket.id}`,
            order: "created_at.asc"
          })
          : []);
        if (activeTicket?.id !== ticket.id) return;
        renderConversation(messages, ticket);
      } catch (error) {
        if (activeTicket?.id !== ticket.id) return;
        form.querySelector("[data-ticket-conversation]").textContent =
          error.message || "Unable to load ticket replies.";
      }
    };
    const load = async () => {
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        const categoryOptions = [
          { id: "demo-category-account", name: "Account and Login" },
          { id: "demo-category-extension", name: "Browser Extension Issue" }
        ];
        const priorityOptions = [
          { id: "demo-priority-medium", name: "Medium", display_color: "#3B82F6" },
          { id: "demo-priority-high", name: "High", display_color: "#F59E0B" }
        ];
        categories = categoryOptions;
        priorities = priorityOptions;
        categoryPriorityMap = new Map([
          ["demo-category-account", ["demo-priority-medium", "demo-priority-high"]],
          ["demo-category-extension", ["demo-priority-medium", "demo-priority-high"]]
        ]);
        canManage = isLocalAdministratorDemo();
        const storedDemoTickets = sessionStorage.getItem("loctiv-demo-admin-tickets");
        rows = storedDemoTickets === null ? demoAdminTicketSeed() : JSON.parse(storedDemoTickets);
        if (!Array.isArray(rows)) throw new Error("Local demo ticket data is invalid.");
        sessionStorage.setItem("loctiv-demo-admin-tickets", JSON.stringify(rows));
        refreshFilterOptions();
        categoryFilter.value = categories.some((item) => item.id === savedState.category) ? savedState.category : "";
        priorityFilter.value = priorities.some((item) => item.id === savedState.priority) ? savedState.priority : "";
        renderRows();
        setMessage("Showing illustrative demo tickets. Connect Supabase to load live records.");
        return;
      }
      setMessage("Loading tickets…");
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in with an administrator account to manage tickets.");
        const [access, tickets, categoryRows, priorityRows, categoryPriorityRows, employeeRows, profileRows] = await Promise.all([
          window.LOCTIV_SUPABASE.rpc("get_my_ticket_configuration_permissions", {}, session),
          window.LOCTIV_SUPABASE.query("tickets", {
            select: "id,ticket_number,employee_id,category_id,category_name_snapshot,subject,description,priority,priority_id,priority_name_snapshot,status,assigned_to,created_at,updated_at",
            order: "created_at.desc"
          }, session),
          window.LOCTIV_SUPABASE.query("ticket_categories", {
            select: "id,name,is_active,default_priority_id",
            order: "name.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("ticket_priorities", {
            select: "id,name,display_color,is_active,display_order",
            is_active: "eq.true",
            order: "display_order.asc,name.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("ticket_category_priorities", {
            select: "category_id,priority_id"
          }, session),
          window.LOCTIV_SUPABASE.query("employees", {
            select: "id,profile_id,employee_number",
            status: "eq.active",
            order: "employee_number.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("profiles", {
            select: "id,full_name,email,role",
            order: "full_name.asc"
          }, session)
        ]);
        canManage = access?.can_manage_tickets === true;
        categories = categoryRows.filter((item) => item.is_active);
        priorities = priorityRows.filter((item) => item.is_active);
        categoryPriorityMap = new Map();
        categoryPriorityRows.forEach(({ category_id, priority_id }) => {
          categoryPriorityMap.set(category_id, [...(categoryPriorityMap.get(category_id) || []), priority_id]);
        });
        employees = employeeRows.map((employee) => {
          const profile = profileRows.find((item) => item.id === employee.profile_id);
          return {
            id: employee.id,
            name: `${profile?.full_name || profile?.email || employee.employee_number} · ${employee.employee_number}`
          };
        });
        profiles = profileRows;
        const categoriesById = new Map(categoryRows.map((item) => [item.id, item]));
        const prioritiesById = new Map(priorityRows.map((item) => [item.id, item]));
        const employeesById = new Map(employees.map((item, index) => [employeeRows[index].id, {
          ...item, employee_number: employeeRows[index].employee_number
        }]));
        rows = tickets.map((ticket) => {
          const employee = employeesById.get(ticket.employee_id);
          const assigned = profileRows.find((profile) => profile.id === ticket.assigned_to);
          const priority = prioritiesById.get(ticket.priority_id);
          const category = categoriesById.get(ticket.category_id);
          return {
            ...ticket,
            ticket_number: String(ticket.ticket_number).startsWith("TKT-")
              ? String(ticket.ticket_number)
              : `TKT-${String(ticket.ticket_number).padStart(6, "0")}`,
            employee_name: employee?.name.split(" · ")[0] || "Employee",
            employee_number: employee?.employee_number || "",
            category: ticket.category_name_snapshot || category?.name || "Category unavailable",
            priority: ticket.priority_name_snapshot || priority?.name || ticket.priority,
            priority_color: priority?.display_color || "#64748B",
            assigned_name: assigned?.full_name || assigned?.email || ""
          };
        });
        refreshFilterOptions();
        categoryFilter.value = categories.some((item) => item.id === savedState.category) ? savedState.category : "";
        priorityFilter.value = priorities.some((item) => item.id === savedState.priority) ? savedState.priority : "";
        renderRows();
        setMessage(`${rows.length} ticket${rows.length === 1 ? "" : "s"} loaded.`);
      } catch (error) {
        setMessage(error.message || "Unable to load tickets.", true);
        body.innerHTML = `<tr><td colspan="9">${escapeHtml(error.message || "Unable to load tickets.")}</td></tr>`;
      }
    };

    const filterControls = [...root.querySelectorAll("[data-ticket-search], [data-ticket-status], [data-ticket-category-filter], [data-ticket-priority-filter], [data-ticket-date-from], [data-ticket-date-to]")];
    window.addEventListener("loctiv-ticket-updated", (event) => {
      if (event.detail?.source !== root) load();
    });
    const stateKey = `loctiv-ticket-filters-${scope}`;
    const saveFilterState = () => {
      sessionStorage.setItem("loctiv-ticket-scope", scope);
      sessionStorage.setItem(stateKey, JSON.stringify(Object.fromEntries(filterControls.map((control) => [control.dataset.ticketSearch !== undefined ? "search" : control.dataset.ticketStatus !== undefined ? "status" : control.dataset.ticketCategoryFilter !== undefined ? "category" : control.dataset.ticketPriorityFilter !== undefined ? "priority" : control.dataset.ticketDateFrom !== undefined ? "from" : "to", control.value]))));
    };
    const savedState = JSON.parse(sessionStorage.getItem(stateKey) || "{}");
    element("category_id").addEventListener("change", () => {
      populateCategoryPriorities(element("priority_id"), element("category_id").value);
    });
    categorySelect.addEventListener("change", () => {
      const ticket = rows.find((item) => item.id === categoryDialog.dataset.ticketId);
      const selectedCategory = categories.find((item) => item.id === categorySelect.value);
      const availableIds = categoryPriorityMap.get(categorySelect.value) || [];
      const available = priorities.filter((item) => availableIds.includes(item.id));
      const currentPriorityAvailable = available.some((item) => item.id === ticket?.priority_id);
      categorySaveButton.disabled = !ticket || ticket.category_id === categorySelect.value || available.length === 0;
      categoryMessage.classList.remove("is-error");
      categoryMessage.textContent = !selectedCategory
        ? "Select an active category."
        : !available.length
          ? "This category has no active priorities. Assign at least one in Ticket Categories."
          : currentPriorityAvailable
            ? ""
            : `This ticket's current priority is unavailable for ${selectedCategory.name}; its priority will change to ${available[0].name}.`;
    });
    filterControls.forEach((control) => {
      const stateName = control.dataset.ticketSearch !== undefined ? "search" : control.dataset.ticketStatus !== undefined ? "status" : control.dataset.ticketCategoryFilter !== undefined ? "category" : control.dataset.ticketPriorityFilter !== undefined ? "priority" : control.dataset.ticketDateFrom !== undefined ? "from" : "to";
      if (savedState[stateName] !== undefined) control.value = savedState[stateName];
      control.addEventListener(control.type === "search" ? "input" : "change", () => {
        updateDateRangeDisplay();
        saveFilterState();
        renderRows();
      });
    });
    updateDateRangeDisplay();
    root.querySelector("[data-ticket-date-clear]").addEventListener("click", () => {
      dateFromFilter.value = "";
      dateToFilter.value = "";
      updateDateRangeDisplay();
      saveFilterState();
      renderRows();
      dateRangePicker.open = false;
    });
    root.querySelector(".ticket-operations-filters").addEventListener("submit", (event) => {
      event.preventDefault();
    });
    body.addEventListener("click", async (event) => {
      const trigger = event.target.closest("[data-ticket-menu-trigger]");
      if (trigger) {
        event.preventDefault();
        event.stopPropagation();
        const menu = trigger.parentElement.querySelector("[role='menu']");
        const shouldOpen = menu.hidden;
        root.querySelectorAll(".ticket-actions-menu").forEach((item) => { item.hidden = true; });
        root.querySelectorAll("[data-ticket-menu-trigger]").forEach((item) => item.setAttribute("aria-expanded", "false"));
        menu.hidden = !shouldOpen;
        trigger.setAttribute("aria-expanded", String(shouldOpen));
        if (shouldOpen) {
          const bounds = trigger.getBoundingClientRect();
          const menuHeight = menu.offsetHeight;
          const menuWidth = menu.offsetWidth;
          const top = bounds.bottom + menuHeight + 8 > window.innerHeight
            ? Math.max(8, bounds.top - menuHeight - 4)
            : bounds.bottom + 4;
          menu.style.top = `${top}px`;
          menu.style.left = `${Math.max(8, Math.min(window.innerWidth - menuWidth - 8, bounds.right - menuWidth))}px`;
        }
        return;
      }

      const actionButton = event.target.closest("[data-ticket-action]");
      if (actionButton) {
        event.preventDefault();
        const ticket = rows.find((item) => item.id === actionButton.dataset.ticketId);
        const action = actionButton.dataset.ticketAction;
        root.querySelectorAll(".ticket-actions-menu").forEach((item) => { item.hidden = true; });
        root.querySelectorAll("[data-ticket-menu-trigger]").forEach((item) => item.setAttribute("aria-expanded", "false"));
        if (!canManage || !ticket) {
          setMessage("You do not have permission to manage this ticket.", true);
          return;
        }
        if (pendingTicketActions.has(ticket.id)) return;
        if (action === "change-category") {
          const categoryOptions = categories.map((item) => new Option(item.name, item.id));
          if (ticket.category_id && !categories.some((item) => item.id === ticket.category_id)) {
            categoryOptions.unshift(new Option(`${ticket.category || "Inactive category"} (current)`, ticket.category_id));
          }
          categorySelect.replaceChildren(...categoryOptions);
          if (!categories.length) {
            setMessage("There are no active ticket categories to assign.", true);
            return;
          }
          categorySelect.value = ticket.category_id && categoryOptions.some((item) => item.value === ticket.category_id)
            ? ticket.category_id
            : categories[0].id;
          root.querySelector("[data-ticket-category-subtitle]").textContent =
            `Ticket ID: ${ticket.ticket_number} · ${ticket.subject}`;
          categoryMessage.textContent = "";
          categoryMessage.classList.remove("is-error");
          categoryDialog.dataset.ticketId = ticket.id;
          categorySaveButton.disabled = true;
          categorySelect.dispatchEvent(new Event("change"));
          categoryDialog.showModal();
          return;
        }
        if (!["close", "reopen"].includes(action)) return;
        const nextStatus = action === "close" ? "closed" : "open";
        pendingTicketActions.add(ticket.id);
        try {
          const confirmed = await showAppConfirm(
            action === "close"
              ? `Close ${ticket.ticket_number}? Its conversation and history will be preserved.`
              : `Reopen ${ticket.ticket_number} as New? Its conversation and history will be preserved.`,
            action === "close" ? "Close Ticket" : "Reopen Ticket"
          );
          if (!confirmed) return;
          await updateTicketAction(ticket, action, { status: nextStatus });
        } finally {
          pendingTicketActions.delete(ticket.id);
        }
        return;
      }

      const link = event.target.closest("[data-ticket-view]");
      if (!link) return;
      saveFilterState();
    });
    document.addEventListener("click", (event) => {
      if (root.contains(event.target)) return;
      root.querySelectorAll(".ticket-actions-menu").forEach((item) => { item.hidden = true; });
      root.querySelectorAll("[data-ticket-menu-trigger]").forEach((item) => item.setAttribute("aria-expanded", "false"));
    });
    root.querySelectorAll("[data-ticket-category-cancel]").forEach((button) => {
      button.addEventListener("click", () => categoryDialog.close());
    });
    categoryForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const ticket = rows.find((item) => item.id === categoryDialog.dataset.ticketId);
      const category = categories.find((item) => item.id === categorySelect.value);
      if (!canManage || !ticket || !category) {
        categoryMessage.textContent = "Select an active category for this ticket.";
        categoryMessage.classList.add("is-error");
        return;
      }
      if (ticket.category_id === category.id) {
        categorySaveButton.disabled = true;
        return;
      }
      const availablePriorityIds = categoryPriorityMap.get(category.id) || [];
      const nextPriority = availablePriorityIds.includes(ticket.priority_id)
        ? priorities.find((item) => item.id === ticket.priority_id)
        : priorities.find((item) => item.id === category.default_priority_id)
          || priorities.find((item) => availablePriorityIds.includes(item.id));
      if (!nextPriority) {
        categoryMessage.textContent = "This category has no active priorities. Assign at least one in Ticket Categories.";
        categoryMessage.classList.add("is-error");
        return;
      }
      if (pendingTicketActions.has(ticket.id)) return;
      pendingTicketActions.add(ticket.id);
      categorySaveButton.disabled = true;
      categoryMessage.textContent = "Updating category…";
      categoryMessage.classList.remove("is-error");
      const updated = await updateTicketAction(ticket, "change-category", {
        category_id: category.id,
        category_name_snapshot: category.name,
        priority_id: nextPriority.id,
        priority_name_snapshot: nextPriority.name
      });
      if (updated) {
        categoryDialog.close();
      } else {
        categoryMessage.textContent = message.textContent || "Unable to update the ticket category.";
        categoryMessage.classList.add("is-error");
        categorySaveButton.disabled = false;
      }
      pendingTicketActions.delete(ticket.id);
    });
    async function updateTicketAction(ticket, action, changes) {
      const oldValues = action === "change-category"
        ? { category_id: ticket.category_id, category: ticket.category, priority_id: ticket.priority_id, priority: ticket.priority }
        : { status: ticket.status };
      const newValues = action === "change-category"
        ? { category_id: changes.category_id, category: changes.category_name_snapshot, priority_id: changes.priority_id, priority: changes.priority_name_snapshot }
        : { status: changes.status };
      const description = action === "change-category"
        ? `Changed category for ticket ${ticket.ticket_number} to ${changes.category_name_snapshot}`
        : action === "close"
          ? `Closed ticket ${ticket.ticket_number}`
          : `Reopened ticket ${ticket.ticket_number} as New`;
      try {
        if (window.LOCTIV_SUPABASE.isConfigured()) {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in with an authorized account to manage tickets.");
          const saved = await window.LOCTIV_SUPABASE.update(
            "tickets",
            { id: `eq.${ticket.id}`, employee_id: `eq.${ticket.employee_id}` },
            changes,
            session
          );
          if (!saved.length) throw new Error("The ticket was not updated. Check your permissions and try again.");
        } else {
          const next = { ...ticket, ...changes };
          if (action === "change-category") {
            next.category = changes.category_name_snapshot;
          }
          rows = rows.map((item) => item.id === ticket.id ? next : item);
          sessionStorage.setItem("loctiv-demo-admin-tickets", JSON.stringify(rows));
        }

        rows = rows.map((item) => item.id === ticket.id
          ? {
            ...item,
            ...changes,
            ...(action === "change-category" ? {
              category: changes.category_name_snapshot,
              priority: changes.priority_name_snapshot
            } : {})
          }
          : item);
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          sessionStorage.setItem("loctiv-demo-admin-tickets", JSON.stringify(rows));
        }
        renderRows();
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          try {
            await recordDemoAction("UPDATE", description, "Ticket Management", {
              record_id: ticket.id,
              old_values: oldValues,
              new_values: newValues
            });
          } catch (error) {
            setMessage(`Ticket updated, but audit logging failed: ${error.message || "Unknown audit error."}`, true);
            return false;
          }
        }
        setMessage(`${description}.`);
        if (window.LOCTIV_SUPABASE.isConfigured()) await load();
        if (action === "reopen") {
          showActionFeedback(`Ticket ${ticket.ticket_number} reopened as New.`);
        }
        window.dispatchEvent(new CustomEvent("loctiv-ticket-updated", { detail: { source: root } }));
        return true;
      } catch (error) {
        setMessage(error.message || `Unable to ${action.replace("-", " ")}.`, true);
        return false;
      }
    }
    root.parentElement.querySelectorAll("[data-ticket-close]").forEach((button) => button.addEventListener("click", () => dialog.close()));
    form.querySelector("[data-ticket-reply-send]").addEventListener("click", async () => {
      const replyInput = form.querySelector("[data-ticket-reply]");
      const replyMessage = form.querySelector("[data-ticket-reply-message]");
      const submit = form.querySelector("[data-ticket-reply-send]");
      const bodyText = replyInput.value.trim();
      if (!canManage || !activeTicket || !bodyText) {
        if (!bodyText) replyMessage.textContent = "Write a reply before sending.";
        return;
      }
      if (["resolved", "closed"].includes(activeTicket.status)) {
        replyMessage.textContent = "This ticket is closed and cannot receive replies.";
        return;
      }
      submit.disabled = true;
      replyMessage.textContent = "Sending reply…";
      replyMessage.classList.remove("is-error");
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in to reply to this ticket.");
        await window.LOCTIV_SUPABASE.insert("ticket_messages", [{
          ticket_id: activeTicket.id,
          author_profile_id: session.user.id,
          body: bodyText
        }], session);
        replyInput.value = "";
        replyMessage.textContent = "Reply sent.";
        const messages = await window.LOCTIV_SUPABASE.query("ticket_messages", {
          select: "id,ticket_id,author_profile_id,body,created_at",
          ticket_id: `eq.${activeTicket.id}`,
          order: "created_at.asc"
        }, session);
        renderConversation(messages, activeTicket);
      } catch (error) {
        replyMessage.textContent = error.message || "Unable to send reply.";
        replyMessage.classList.add("is-error");
      } finally {
        submit.disabled = false;
      }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!canManage) return;
      const values = Object.fromEntries(new FormData(form));
      const save = form.querySelector("[data-ticket-save]");
      save.disabled = true;
      setFormMessage("Saving ticket…");
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in to save this ticket.");
        const payload = {
          subject: values.subject.trim(),
          description: values.description.trim(),
          category_id: values.category_id,
          priority_id: values.priority_id,
          status: values.id ? values.status : "open",
          ...(values.id ? { assigned_to: values.assigned_to || null } : { employee_id: values.employee_id })
        };
        const saved = values.id
          ? await window.LOCTIV_SUPABASE.update("tickets", { id: `eq.${values.id}` }, payload, session)
          : await window.LOCTIV_SUPABASE.insert("tickets", [payload], session);
        if (!saved.length) throw new Error("Supabase did not confirm the ticket update.");
        dialog.close();
        await load();
      } catch (error) {
        setFormMessage(error.message || "Unable to save ticket.", true);
      } finally {
        save.disabled = false;
      }
    });
    load();
  }

  function demoAdminTicketSeed() {
    return [
      {
        id: "demo-ticket-000001",
        ticket_number: "TKT-000001",
        subject: "Extension is not syncing",
        employee_name: "Alex Morgan",
        employee_number: "DEMO-001",
        category_id: "demo-category-extension",
        category: "Browser Extension Issue",
        priority_id: "demo-priority-medium",
        priority: "Medium",
        priority_color: "#3B82F6",
        status: "open",
        assigned_name: "Unassigned",
        created_at: "2026-12-08T05:30:00.000Z",
        description: "The extension status has not refreshed since signing in.",
        messages: []
      },
      {
        id: "demo-ticket-000002",
        ticket_number: "TKT-000002",
        subject: "Unable to access work account",
        employee_name: "Jamie Lee",
        employee_number: "DEMO-002",
        category_id: "demo-category-account",
        category: "Account and Login",
        priority_id: "demo-priority-high",
        priority: "High",
        priority_color: "#F59E0B",
        status: "in_progress",
        assigned_name: "Taylor Kim",
        created_at: "2026-12-07T08:15:00.000Z",
        description: "Please help me verify my account access.",
        messages: []
      }
    ];
  }

  async function initializeTicketDetails(ticketId) {
    const page = document.querySelector("[data-ticket-detail-page]");
    if (!page) return;
    page.hidden = false;
    page.querySelector("[data-ticket-back]").addEventListener("click", () => {
      location.hash = "tickets";
    });
    const setText = (selector, value) => {
      page.querySelector(selector).textContent = value || "—";
    };
    const timeline = page.querySelector("[data-ticket-detail-conversation]");
    const managementMessage = page.querySelector("[data-ticket-management-message]");
    const replyMessage = page.querySelector("[data-ticket-reply-message]");
    const replyForm = page.querySelector("[data-ticket-reply-form]");
    const replyInput = page.querySelector("#ticket-reply-input");
    const attachmentInput = page.querySelector("[data-ticket-attachment]");
    const replySubmit = page.querySelector("[data-ticket-reply-submit]");
    const attachmentName = page.querySelector("[data-ticket-attachment-name]");
    const managementForm = page.querySelector("[data-ticket-management-form]");
    let activeTicket = null;
    let profiles = [];
    let canManage = false;
    let isSending = false;
    let conversationLoading = false;
    let lastTimelineCount = 0;
    let pendingAttachment = null;
    const signedUrlCache = new Map();
    const formatMessageTime = (value) => {
      const date = new Date(value);
      return Number.isNaN(date.getTime())
        ? "Date unavailable"
        : `${formatSystemDate(date)} ${formatSystemTime(date)}`;
    };
    const recordTicketOpened = async (ticket, openedStatus, actorId) => {
      const ticketNumber = `TKT-${String(ticket.ticket_number).replace(/^TKT-/i, "").padStart(6, "0")}`;
      const actor = profiles.find((profile) => profile.id === actorId);
      await window.LOCTIV_ACTIVITY_LOG.recordAction(
        "UPDATE",
        `Opened ticket ${ticketNumber}`,
        "Ticket Management",
        {
          record_id: ticket.id,
          old_values: { status: openedStatus },
          new_values: { status: ticket.status, opened_by: actor?.full_name || actor?.email || null }
        }
      );
    };
    const updateReplyAvailability = () => {
      const closed = ["resolved", "closed"].includes(String(activeTicket?.status || "").toLowerCase());
      replyForm.hidden = !canManage || closed;
      if (closed) {
        replyMessage.textContent = `This ticket is ${activeTicket.status}. Replies are disabled.`;
        replyMessage.classList.remove("is-error");
      }
      replySubmit.disabled = isSending || (!replyInput.value.trim() && !attachmentInput.files.length);
    };
    const renderTicketHeader = (ticket, employee, categoryName, priorityName, priorityColor) => {
      const ticketNumber = String(ticket.ticket_number).startsWith("TKT-")
        ? String(ticket.ticket_number)
        : `TKT-${String(ticket.ticket_number).padStart(6, "0")}`;
      setText("[data-ticket-detail-id]", ticketNumber);
      setText("[data-ticket-detail-subject]", ticket.subject);
      setText("[data-ticket-detail-employee]", employee.name);
      setText("[data-ticket-detail-created]", formatAuditDate(ticket.created_at));
      setText("[data-ticket-detail-status]", ticket.status === "open"
        ? "New"
        : ticket.status === "waiting" ? "Pending" : String(ticket.status || "open").replaceAll("_", " "));
      setText("[data-ticket-detail-priority]", priorityName);
      setText("[data-ticket-info-employee]", employee.name);
      setText("[data-ticket-info-employee-id]", employee.employee_number);
      setText("[data-ticket-info-number]", ticketNumber);
      setText("[data-ticket-info-subject]", ticket.subject);
      setText("[data-ticket-info-description]", ticket.description);
      setText("[data-ticket-info-category]", categoryName);
      setText("[data-ticket-info-priority]", priorityName);
      setText("[data-ticket-info-assigned]", ticket.assignedName || ticket.assigned_name || "Unassigned");
      setText("[data-ticket-info-created]", formatAuditDate(ticket.created_at));
      setText("[data-ticket-info-updated]", formatAuditDate(ticket.updated_at));
      const statusBadge = page.querySelector("[data-ticket-detail-status]");
      statusBadge.className = `ticket-config-status ticket-status-pill is-${String(ticket.status || "open").replaceAll("_", "-")}`;
      const priorityBadge = page.querySelector("[data-ticket-detail-priority]");
      priorityBadge.style.setProperty("--priority-color", priorityColor || "#64748B");
      page.querySelector("[data-ticket-management-status]").value = ticket.status || "open";
      const priorities = ticket.priorityOptions || [];
      const prioritySelect = page.querySelector("[data-ticket-management-priority]");
      prioritySelect.replaceChildren();
      priorities.forEach((priority) => prioritySelect.add(new Option(priority.name, priority.id)));
      if (ticket.priority_id && !priorities.some((priority) => priority.id === ticket.priority_id)) {
        prioritySelect.add(new Option(priorityName || "Current priority", ticket.priority_id));
      }
      prioritySelect.value = ticket.priority_id || "";
      page.querySelector("[data-ticket-management-assignee]").textContent =
        ticket.assignedName || ticket.assigned_name || "Unassigned";
      page.querySelectorAll("[data-ticket-management-status], [data-ticket-management-priority], [data-ticket-management-save]")
        .forEach((control) => { control.disabled = !canManage; });
      updateReplyAvailability();
    };
    const refreshConversation = async (session, employee, scrollLatest = false) => {
      if (conversationLoading || !activeTicket) return;
      conversationLoading = true;
      const wasNearBottom = timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 120;
      try {
        const [messageRows, attachmentRows] = await Promise.all([
          window.LOCTIV_SUPABASE.query("ticket_messages", {
            select: "id,ticket_id,author_profile_id,body,created_at",
            ticket_id: `eq.${activeTicket.id}`,
            order: "created_at.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("ticket_attachments", {
            select: "id,ticket_id,uploaded_by,file_name,mime_type,file_size,storage_path,created_at",
            ticket_id: `eq.${activeTicket.id}`,
            order: "created_at.asc"
          }, session)
        ]);
        const items = [
          { type: "original", body: activeTicket.description, author_profile_id: employee.profile_id, created_at: activeTicket.created_at },
          ...messageRows.map((item) => ({ ...item, type: "message" })),
          ...attachmentRows.map((item) => ({ ...item, author_profile_id: item.uploaded_by, type: "attachment" }))
        ].sort((left, right) => new Date(left.created_at) - new Date(right.created_at)
          || ({ original: 0, message: 1, attachment: 2 }[left.type] - { original: 0, message: 1, attachment: 2 }[right.type]));
        timeline.replaceChildren();
        if (!items.length) {
          timeline.textContent = "No conversation activity yet.";
          return;
        }
        for (const item of items) {
          const sender = profiles.find((profile) => profile.id === item.author_profile_id);
          const isStaff = ["administrator", "it_staff"].includes(sender?.role);
          const senderName = item.type === "original"
            ? employee.name
            : sender?.full_name || sender?.email || (isStaff ? "LOCTIV Support" : "Employee");
          const article = document.createElement("article");
          article.className = `ticket-chat-message ${isStaff ? "is-staff" : "is-employee"}`;
          const header = document.createElement("header");
          const senderLabel = document.createElement("strong");
          senderLabel.textContent = item.type === "original" ? `${senderName} · Employee report` : senderName;
          const roleLabel = document.createElement("span");
          roleLabel.textContent = isStaff ? "Admin / IT Staff" : "Employee";
          const time = document.createElement("time");
          time.dateTime = item.created_at || "";
          time.textContent = formatMessageTime(item.created_at);
          header.append(senderLabel, roleLabel, time);
          article.append(header);
          if (item.type !== "attachment") {
            const body = document.createElement("p");
            body.className = "ticket-chat-body";
            body.textContent = item.body || "";
            article.append(body);
          } else {
            const attachment = document.createElement("div");
            attachment.className = "ticket-chat-attachment";
            const cacheEntry = signedUrlCache.get(item.id);
            let signedUrl = cacheEntry?.url;
            if (!signedUrl || Date.now() - cacheEntry.createdAt > 240000) {
              signedUrl = await window.LOCTIV_SUPABASE.createStorageSignedUrl("ticket-attachments", item.storage_path, session);
              signedUrlCache.set(item.id, { url: signedUrl, createdAt: Date.now() });
            }
            const link = document.createElement("a");
            link.href = signedUrl;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = `Download ${item.file_name}`;
            attachment.append(link);
            if (item.mime_type?.startsWith("image/")) {
              const image = document.createElement("img");
              image.src = signedUrl;
              image.alt = item.file_name;
              image.loading = "lazy";
              attachment.prepend(image);
            }
            article.append(attachment);
          }
          timeline.append(article);
        }
        if (scrollLatest || items.length > lastTimelineCount && wasNearBottom) {
          timeline.scrollTop = timeline.scrollHeight;
        }
        lastTimelineCount = items.length;
      } finally {
        conversationLoading = false;
      }
    };
    const loadTicket = async () => {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ticketId);
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        const storedDemoTickets = sessionStorage.getItem("loctiv-demo-admin-tickets");
        const demoTickets = storedDemoTickets === null
          ? demoAdminTicketSeed()
          : JSON.parse(storedDemoTickets);
        if (!Array.isArray(demoTickets)) throw new Error("Local demo ticket data is invalid.");
        const demoTicket = demoTickets.find((ticket) => ticket.id === ticketId)
          || demoAdminTicketSeed().find((ticket) => ticket.id === ticketId);
        if (!demoTicket) throw new Error("Connect Supabase to load this ticket record.");
        const openedStatus = demoTicket.status;
        if (isLocalAdministratorDemo() && demoTicket.status === "open") {
          demoTicket.status = "in_progress";
          const savedDemoTickets = demoTickets.filter((ticket) => ticket.id !== demoTicket.id);
          savedDemoTickets.push(demoTicket);
          sessionStorage.setItem("loctiv-demo-admin-tickets", JSON.stringify(savedDemoTickets));
        }
        sessionStorage.setItem("loctiv-demo-admin-tickets", JSON.stringify(demoTickets));
        activeTicket = demoTicket;
        const demoProfile = JSON.parse(localStorage.getItem("loctiv-profile") || "{}");
        profiles = [{
          id: "demo-it-staff-001",
          full_name: demoProfile.name || "System Admin",
          role: "administrator"
        }];
        canManage = isLocalAdministratorDemo();
        ticket.priorityOptions = [
          { id: "demo-priority-low", name: "Low", display_color: "#22C55E" },
          { id: "demo-priority-medium", name: "Medium", display_color: "#3B82F6" },
          { id: "demo-priority-high", name: "High", display_color: "#F59E0B" },
          { id: "demo-priority-urgent", name: "Urgent", display_color: "#EF4444" }
        ];
        if (canManage) {
          try {
            await recordTicketOpened(demoTicket, openedStatus, profiles[0].id);
          } catch (error) {
            managementMessage.textContent = error.message || "Unable to record who opened this ticket.";
            managementMessage.classList.add("is-error");
          }
        }
        const employee = { name: demoTicket.employee_name, employee_number: demoTicket.employee_number, profile_id: "" };
        renderTicketHeader({ ...demoTicket, ticket_number: String(demoTicket.ticket_number).replace(/^TKT-/i, "") }, employee, demoTicket.category, demoTicket.priority, demoTicket.priority_color);
        setText("[data-ticket-info-laptop]", "Not available in demo records");
        setText("[data-ticket-info-device-status]", "Not available in demo records");
        timeline.replaceChildren();
        const demoMessages = [
          { type: "original", body: demoTicket.description, author: demoTicket.employee_name, created_at: demoTicket.created_at },
          ...(demoTicket.messages || [])
            .filter((item) => item.body !== demoTicket.description)
            .map((item) => ({ ...item, type: "message" }))
        ];
        demoMessages.forEach((item) => {
          const article = document.createElement("article");
          const staffMessage = ["administrator", "it_staff"].includes(item.author_role);
          article.className = `ticket-chat-message ${staffMessage ? "is-staff" : "is-employee"}`;
          const title = document.createElement("strong");
          title.textContent = item.author || demoTicket.employee_name;
          const role = document.createElement("span");
          role.textContent = staffMessage ? "Admin / IT Staff" : "Employee";
          const body = document.createElement("p");
          body.className = "ticket-chat-body";
          body.textContent = item.body || "";
          const time = document.createElement("time");
          time.textContent = formatMessageTime(item.created_at);
          article.append(title, role, time, body);
          timeline.append(article);
        });
        return null;
      }
      if (!isUuid) throw new Error("The ticket reference is invalid.");
      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error("Sign in with an authorized administrator account to view tickets.");
      const [access, tickets, categoryRows, priorityRows, categoryPriorityRows, employeeRows, profileRows] = await Promise.all([
        window.LOCTIV_SUPABASE.rpc("get_my_ticket_configuration_permissions", {}, session),
        window.LOCTIV_SUPABASE.query("tickets", {
          select: "id,ticket_number,employee_id,category_id,category_name_snapshot,subject,description,priority,priority_id,priority_name_snapshot,status,assigned_to,created_at,updated_at",
          id: `eq.${ticketId}`,
          limit: "1"
        }, session),
        window.LOCTIV_SUPABASE.query("ticket_categories", {
          select: "id,name,is_active,default_priority_id",
          order: "name.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("ticket_priorities", {
          select: "id,name,display_color,is_active,display_order",
          order: "display_order.asc,name.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("ticket_category_priorities", {
          select: "category_id,priority_id"
        }, session),
        window.LOCTIV_SUPABASE.query("employees", {
          select: "id,profile_id,employee_number",
          order: "employee_number.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,full_name,email,role",
          order: "full_name.asc"
        }, session)
      ]);
      const ticket = tickets[0];
      if (!ticket) throw new Error("Ticket not found or you do not have permission to view it.");
      const openedStatus = ticket.status;
      const employeeRecord = employeeRows.find((item) => item.id === ticket.employee_id);
      if (!employeeRecord) throw new Error("The ticket requester record is unavailable.");
      const employeeProfile = profileRows.find((item) => item.id === employeeRecord.profile_id);
      const employee = {
        ...employeeRecord,
        name: employeeProfile?.full_name || employeeProfile?.email || employeeRecord.employee_number
      };
      profiles = profileRows;
      canManage = access?.can_manage_tickets === true;
      const categoryPriorityIds = categoryPriorityRows
        .filter((item) => item.category_id === ticket.category_id)
        .map((item) => item.priority_id);
      ticket.priorityOptions = priorityRows.filter((item) =>
        item.is_active && categoryPriorityIds.includes(item.id)
      );
      ticket.priorityName = ticket.priority_name_snapshot
        || priorityRows.find((item) => item.id === ticket.priority_id)?.name
        || ticket.priority;
      ticket.assignedName = profileRows.find((item) => item.id === ticket.assigned_to)?.full_name
        || profileRows.find((item) => item.id === ticket.assigned_to)?.email
        || "";
      if (canManage && ticket.status === "open") {
        try {
          const movedToProgress = await window.LOCTIV_SUPABASE.update("tickets", {
            id: `eq.${ticket.id}`,
            employee_id: `eq.${ticket.employee_id}`,
            status: "eq.open"
          }, { status: "in_progress" }, session);
          if (movedToProgress.length) Object.assign(ticket, movedToProgress[0]);
          else {
            const latest = await window.LOCTIV_SUPABASE.query("tickets", {
              select: "status,updated_at",
              id: `eq.${ticket.id}`,
              limit: "1"
            }, session);
            if (latest[0]) Object.assign(ticket, latest[0]);
          }
        } catch (error) {
          managementMessage.textContent = error.message || "Unable to move the ticket to In Progress.";
          managementMessage.classList.add("is-error");
        }
      }
      if (canManage) {
        try {
          await recordTicketOpened(ticket, openedStatus, session.user.id);
        } catch (error) {
          managementMessage.textContent = error.message || "Unable to record who opened this ticket.";
          managementMessage.classList.add("is-error");
        }
      }
      activeTicket = ticket;
      const categoryName = ticket.category_name_snapshot
        || categoryRows.find((category) => category.id === ticket.category_id)?.name
        || "Category unavailable";
      const priorityOption = priorityRows.find((item) => item.id === ticket.priority_id);
      renderTicketHeader(ticket, employee, categoryName, ticket.priorityName, priorityOption?.display_color);
      const assignments = await window.LOCTIV_SUPABASE.query("employee_device_assignments", {
        select: "device_id,status",
        employee_id: `eq.${employeeRecord.id}`,
        status: "eq.active",
        limit: "1"
      }, session);
      let laptop = null;
      if (assignments[0]) {
        const devices = await window.LOCTIV_SUPABASE.query("devices", {
          select: "id,name,device_id,asset_id,authorization_status",
          id: `eq.${assignments[0].device_id}`,
          limit: "1"
        }, session);
        laptop = devices[0] || null;
      }
      setText("[data-ticket-info-laptop]", laptop?.name || laptop?.device_id || laptop?.asset_id || "No laptop assigned");
      setText("[data-ticket-info-device-status]", laptop?.authorization_status?.replaceAll("_", " ") || "Not registered");
      await refreshConversation(session, employee, true);
      return { session, employee };
    };

    replyInput.addEventListener("input", updateReplyAvailability);
    attachmentInput.addEventListener("change", () => {
      attachmentName.textContent = attachmentInput.files[0]?.name || "No file selected";
      updateReplyAvailability();
    });
    replyInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        replyForm.requestSubmit();
      }
    });
    managementForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!canManage || !activeTicket) return;
      const submit = page.querySelector("[data-ticket-management-save]");
      if (submit.disabled) return;
      const previousEmployeeId = activeTicket.employee_id;
      const values = new FormData(managementForm);
      const isReopening = ["resolved", "closed"].includes(String(activeTicket.status).toLowerCase())
        && values.get("status") === "open";
      submit.disabled = true;
      managementMessage.textContent = "Updating ticket…";
      managementMessage.classList.remove("is-error");
      try {
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          const nextPriority = activeTicket.priorityOptions.find((item) => item.id === values.get("priority_id"));
          if (!nextPriority) throw new Error("Choose a valid ticket priority.");
          const oldValues = { status: activeTicket.status, priority_id: activeTicket.priority_id };
          const updatedTicket = {
            ...activeTicket,
            status: String(values.get("status")),
            priority_id: nextPriority.id,
            priority: nextPriority.name,
            priority_color: nextPriority.display_color
          };
          const storedTickets = sessionStorage.getItem("loctiv-demo-admin-tickets");
          const demoTickets = storedTickets ? JSON.parse(storedTickets) : demoAdminTicketSeed();
          const nextTickets = demoTickets.map((ticket) => ticket.id === updatedTicket.id ? updatedTicket : ticket);
          sessionStorage.setItem("loctiv-demo-admin-tickets", JSON.stringify(nextTickets));
          activeTicket = updatedTicket;
          renderTicketHeader(activeTicket, {
            name: page.querySelector("[data-ticket-info-employee]").textContent,
            employee_number: page.querySelector("[data-ticket-info-employee-id]").textContent
          }, page.querySelector("[data-ticket-info-category]").textContent, nextPriority.name, nextPriority.display_color);
          await window.LOCTIV_ACTIVITY_LOG.recordAction(
            "UPDATE",
            `Updated ticket ${activeTicket.ticket_number}`,
            "Ticket Management",
            {
              record_id: activeTicket.id,
              old_values: oldValues,
              new_values: { status: updatedTicket.status, priority_id: updatedTicket.priority_id }
            }
          );
          managementMessage.textContent = "Ticket updated.";
          if (isReopening) showActionFeedback(`Ticket ${activeTicket.ticket_number} reopened as New.`);
          updateReplyAvailability();
          return;
        }
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in again before updating this ticket.");
        const updated = await window.LOCTIV_SUPABASE.update("tickets", {
          id: `eq.${activeTicket.id}`,
          employee_id: `eq.${previousEmployeeId}`
        }, {
          status: values.get("status"),
          priority_id: values.get("priority_id")
        }, session);
        if (!updated.length || updated[0].employee_id !== previousEmployeeId) {
          throw new Error("The ticket was not updated. The original requester was left unchanged.");
        }
        activeTicket = { ...activeTicket, ...updated[0] };
        activeTicket.priorityName = activeTicket.priorityOptions.find((item) => item.id === activeTicket.priority_id)?.name
          || activeTicket.priority_name_snapshot || activeTicket.priority;
        activeTicket.assignedName = profiles.find((item) => item.id === activeTicket.assigned_to)?.full_name
          || profiles.find((item) => item.id === activeTicket.assigned_to)?.email
          || "";
        renderTicketHeader(activeTicket, {
          name: page.querySelector("[data-ticket-info-employee]").textContent,
          employee_number: page.querySelector("[data-ticket-info-employee-id]").textContent
        }, page.querySelector("[data-ticket-info-category]").textContent, activeTicket.priorityName,
        activeTicket.priorityOptions.find((item) => item.id === activeTicket.priority_id)?.display_color);
        managementMessage.textContent = "Ticket updated.";
        if (isReopening) showActionFeedback(`Ticket ${activeTicket.ticket_number} reopened as New.`);
        window.dispatchEvent(new CustomEvent("loctiv-ticket-updated", { detail: { source: page } }));
        updateReplyAvailability();
      } catch (error) {
        managementMessage.textContent = error.message || "Unable to update ticket.";
        managementMessage.classList.add("is-error");
      } finally {
        submit.disabled = !canManage;
      }
    });
    replyForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!canManage || isSending || !activeTicket) return;
      if (["resolved", "closed"].includes(String(activeTicket.status).toLowerCase())) {
        replyMessage.textContent = "This ticket is resolved or closed and cannot receive replies.";
        replyMessage.classList.add("is-error");
        return;
      }
      const bodyText = replyInput.value.trim();
      const file = attachmentInput.files[0] || null;
      if (!bodyText && !file) return;
      if (file && (file.size > 10 * 1024 * 1024
        || !["image/jpeg", "image/png", "image/webp", "application/pdf"].includes(file.type))) {
        replyMessage.textContent = "Attach a JPG, PNG, WebP, or PDF file up to 10 MB.";
        replyMessage.classList.add("is-error");
        return;
      }
      isSending = true;
      replySubmit.disabled = true;
      replySubmit.textContent = "Sending…";
      replyMessage.textContent = "Sending reply…";
      replyMessage.classList.remove("is-error");
      let replyWasSaved = false;
      try {
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          if (file) throw new Error("File attachments are unavailable in local demo mode.");
          const responder = profiles[0];
          if (!responder) throw new Error("The demo IT staff account is unavailable.");
          const previousAssignee = activeTicket.assigned_name || "Unassigned";
          const previousAssigneeId = activeTicket.assigned_to || null;
          const reply = {
            author: responder.full_name,
            author_role: responder.role,
            body: bodyText,
            created_at: new Date().toISOString()
          };
          const updatedTicket = {
            ...activeTicket,
            assigned_to: responder.id,
            assigned_name: responder.full_name,
            messages: [...(activeTicket.messages || []), reply]
          };
          const demoTickets = JSON.parse(sessionStorage.getItem("loctiv-demo-admin-tickets") || "null")
            || demoAdminTicketSeed();
          sessionStorage.setItem("loctiv-demo-admin-tickets", JSON.stringify(
            demoTickets.map((ticket) => ticket.id === updatedTicket.id ? updatedTicket : ticket)
          ));
          replyWasSaved = true;
          activeTicket = updatedTicket;
          setText("[data-ticket-info-assigned]", responder.full_name);
          page.querySelector("[data-ticket-management-assignee]").textContent = responder.full_name;
          const article = document.createElement("article");
          article.className = "ticket-chat-message is-staff";
          const heading = document.createElement("strong");
          heading.textContent = responder.full_name;
          const role = document.createElement("span");
          role.textContent = "Admin / IT Staff";
          const time = document.createElement("time");
          time.dateTime = reply.created_at;
          time.textContent = formatMessageTime(reply.created_at);
          const body = document.createElement("p");
          body.className = "ticket-chat-body";
          body.textContent = reply.body;
          article.append(heading, role, time, body);
          timeline.append(article);
          timeline.scrollTop = timeline.scrollHeight;
          replyInput.value = "";
          replyMessage.textContent = "Reply sent.";
          await window.LOCTIV_ACTIVITY_LOG.recordAction(
            "UPDATE",
            `Replied to ticket ${activeTicket.ticket_number}`,
            "Ticket Management",
            {
              record_id: activeTicket.id,
              old_values: { assigned_to: previousAssigneeId, assigned_name: previousAssignee },
              new_values: { assigned_to: responder.id, assigned_name: responder.full_name, reply_author: responder.full_name }
            }
          );
          return;
        }
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in again before replying.");
        let uploadedAttachment = null;
        if (file) {
          const isSamePendingFile = pendingAttachment
            && pendingAttachment.fileName === file.name
            && pendingAttachment.fileSize === file.size
            && pendingAttachment.lastModified === file.lastModified;
          if (!isSamePendingFile) {
            const safeName = file.name.replace(/[^A-Za-z0-9._-]/g, "_") || "attachment";
            const storagePath = `${session.user.id}/${activeTicket.id}/${Date.now()}_${safeName}`;
            await window.LOCTIV_SUPABASE.uploadStorageObject("ticket-attachments", storagePath, file, session);
            const savedAttachments = await window.LOCTIV_SUPABASE.insert("ticket_attachments", [{
              ticket_id: activeTicket.id,
              uploaded_by: session.user.id,
              file_name: file.name,
              mime_type: file.type,
              file_size: file.size,
              storage_path: storagePath
            }], session);
            if (!savedAttachments.length) throw new Error("The attachment uploaded but was not linked to the ticket.");
            pendingAttachment = {
              fileName: file.name,
              fileSize: file.size,
              lastModified: file.lastModified,
              attachment: savedAttachments[0]
            };
          }
          uploadedAttachment = pendingAttachment?.attachment || null;
        }
        if (bodyText) {
          const messages = await window.LOCTIV_SUPABASE.insert("ticket_messages", [{
            ticket_id: activeTicket.id,
            author_profile_id: session.user.id,
            body: bodyText
          }], session);
          if (!messages.length) throw new Error("The reply was not saved.");
          replyWasSaved = true;
          replyInput.value = "";
        }
        if (activeTicket.assigned_to !== session.user.id) {
          const reassigned = await window.LOCTIV_SUPABASE.update("tickets", {
            id: `eq.${activeTicket.id}`,
            employee_id: `eq.${activeTicket.employee_id}`
          }, { assigned_to: session.user.id }, session);
          if (!reassigned.length) {
            throw new Error("The reply was sent, but the ticket could not be assigned to the replying IT staff member.");
          }
          Object.assign(activeTicket, reassigned[0]);
          const responder = profiles.find((profile) => profile.id === session.user.id);
          activeTicket.assignedName = responder?.full_name || responder?.email || "";
          setText("[data-ticket-info-assigned]", activeTicket.assignedName);
          page.querySelector("[data-ticket-management-assignee]").textContent = activeTicket.assignedName || "Unassigned";
        }
        pendingAttachment = null;
        attachmentInput.value = "";
        attachmentName.textContent = "No file selected";
        replyMessage.textContent = "Reply sent.";
        await refreshConversation(session, {
          profile_id: profiles.find((profile) => profile.id === session.user.id)?.id,
          name: profiles.find((profile) => profile.id === session.user.id)?.full_name || "Employee"
        }, true);
        if (uploadedAttachment && !bodyText) replyMessage.textContent = "Attachment sent.";
      } catch (error) {
        replyMessage.textContent = replyWasSaved
          ? `Reply sent, but follow-up processing failed: ${error.message || "Unknown error."}`
          : (error.message || "Unable to send reply.");
        replyMessage.classList.add("is-error");
        if (replyInput.value.trim()) {
          replyInput.value = "";
          attachmentInput.value = "";
          attachmentName.textContent = "No file selected";
        }
      } finally {
        isSending = false;
        replySubmit.textContent = "Send Reply";
        updateReplyAvailability();
      }
    });

    try {
      const loaded = await loadTicket();
      if (!loaded) return;
      window.loctivTicketRefreshInterval = window.setInterval(() => {
        refreshConversation(loaded.session, loaded.employee).catch((error) => {
          timeline.textContent = error.message || "Unable to refresh the conversation.";
        });
      }, 10000);
    } catch (error) {
      setText("[data-ticket-detail-id]", "Ticket unavailable");
      setText("[data-ticket-detail-subject]", error.message || "Unable to load ticket details.");
      timeline.textContent = error.message || "Unable to load conversation.";
    }
  }

  function configurationView(key) {
    return `
      <section class="panel"><div class="configuration-state"><div><strong>Backend connection required</strong><p>Configure Supabase to load real records.</p></div></div></section>
    `;
  }

  function dashboardView() {
    const summaryCards = [
      ["employees", "Employees", '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2m1-13a4 4 0 0 1 3 6m0 2a6 6 0 0 1 2 4v1"/></svg>'],
      ["laptops", "Laptops", '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="12" rx="2"/><path d="M2 20h20l-2-4H4z"/></svg>'],
      ["assigned", "Assigned laptops", '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4m-1-12 2 2 4-4"/></svg>'],
      ["available", "Available laptops", '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="12" rx="2"/><path d="M2 20h20l-2-4H4zm7-10 2 2 5-5"/></svg>'],
      ["policies", "Blocking policies", '<svg viewBox="0 0 24 24"><path d="M12 3 20 6v5c0 5-3.4 8.3-8 10-4.6-1.7-8-5-8-10V6z"/><path d="m8 12 2.5 2.5L16 9"/></svg>']
    ];
    return `
      <section class="metric-grid dashboard-summary-grid" aria-label="Operations summary">
        <section class="panel philippines-clock metric-clock" aria-label="System date and time">
          <div class="clock-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg>
          </div>
          <div class="metric-clock-copy">
            <p>System date and time</p>
            <time id="philippines-clock-time" class="clock-time" aria-live="off">--:--:-- --</time>
            <time id="philippines-clock-date" class="clock-date">Loading local date…</time>
            <span class="clock-timezone">${escapeHtml(activeSystemPreferences.time_zone)}</span>
          </div>
        </section>
          ${summaryCards.map(([key, label, icon]) => `
            <article class="metric-card">
              <div class="metric-card-heading">
                <span class="metric-icon" aria-hidden="true">${icon}</span>
                <span>${escapeHtml(label)}</span>
              </div>
              <span class="skeleton skeleton-number" data-dashboard-metric="${key}" role="img" aria-label="${escapeHtml(label)} count unavailable until Supabase is connected"></span>
              <svg class="metric-wave" viewBox="0 0 240 72" preserveAspectRatio="none" aria-hidden="true" focusable="false">
                <path class="metric-wave-back" d="M0 54 C28 44 43 53 68 45 C96 36 111 53 143 37 C177 20 197 27 240 8 V72 H0 Z"></path>
                <path class="metric-wave-front" d="M0 65 C30 56 48 36 77 48 C106 61 131 43 158 31 C187 18 208 20 240 14 V72 H0 Z"></path>
              </svg>
            </article>
          `).join("")}
      </section>
      <p id="dashboard-demo-data-note" class="dashboard-data-note" hidden>Dashboard values below are illustrative local demo data, not live records.</p>
      <p id="dashboard-metrics-status" class="dashboard-data-note" role="status" aria-live="polite" hidden></p>
      <section class="dashboard-grid">
        <article class="panel employee-status-widget" aria-labelledby="employee-status-title">
          <div class="employee-status-heading">
            <h2 id="employee-status-title">Employee Work Session Status</h2>
            <p class="muted">Work session status is independent of device connectivity.</p>
          </div>
          <div class="employee-status-content">
            <div id="dashboard-employee-status-chart" class="employee-status-chart skeleton-chart" role="img" aria-label="Employee status chart unavailable until Supabase is connected">
              <div class="employee-status-chart-center">
                <span class="skeleton skeleton-label" aria-hidden="true"></span>
                <span>employees</span>
              </div>
            </div>
            <ul id="dashboard-employee-status-legend" class="employee-status-legend" aria-label="Employee statuses">
              <li><span class="status-swatch status-working"></span><span>Working</span><span class="skeleton skeleton-legend-value" data-dashboard-status-count="working" role="img" aria-label="Unavailable"></span></li>
              <li><span class="status-swatch status-idle"></span><span>Idle</span><span class="skeleton skeleton-legend-value" data-dashboard-status-count="idle" role="img" aria-label="Unavailable"></span></li>
              <li><span class="status-swatch status-lunch-break"></span><span>Lunch Break</span><span class="skeleton skeleton-legend-value" data-dashboard-status-count="lunch" role="img" aria-label="Unavailable"></span></li>
              <li><span class="status-swatch status-overtime"></span><span>Overtime</span><span class="skeleton skeleton-legend-value" data-dashboard-status-count="overtime" role="img" aria-label="Unavailable"></span></li>
              <li><span class="status-swatch status-extended-session"></span><span>Extended Session</span><span class="skeleton skeleton-legend-value" data-dashboard-status-count="extended" role="img" aria-label="Unavailable"></span></li>
              <li><span class="status-swatch status-clocked-out"></span><span>Clocked Out</span><span class="skeleton skeleton-legend-value" data-dashboard-status-count="clocked-out" role="img" aria-label="Unavailable"></span></li>
              <li><span class="status-swatch status-off-duty"></span><span>Off Duty</span><span class="skeleton skeleton-legend-value" data-dashboard-status-count="off-duty" role="img" aria-label="Unavailable"></span></li>
            </ul>
          </div>
          <p class="employee-status-unavailable dashboard-data-note">Connect Supabase to load live employee statuses.</p>
        </article>
        <article class="panel employee-status-widget" aria-labelledby="employee-connection-title">
          <div class="employee-status-heading">
            <h2 id="employee-connection-title">Employee Connection Status</h2>
            <p class="muted">Device communication is independent of work-session status.</p>
          </div>
          <div class="employee-status-content">
            <div id="dashboard-employee-connection-chart" class="employee-status-chart skeleton-chart" role="img" aria-label="Employee connection chart unavailable until Supabase is connected">
              <div class="employee-status-chart-center">
                <span class="skeleton skeleton-label" aria-hidden="true"></span>
                <span>employees</span>
              </div>
            </div>
            <ul id="dashboard-employee-connection-legend" class="employee-status-legend" aria-label="Employee connection statuses">
              <li><span class="status-swatch status-connected"></span><span>Connected</span><span class="skeleton skeleton-legend-value" data-dashboard-connection-count="connected" role="img" aria-label="Unavailable"></span></li>
              <li><span class="status-swatch status-disconnected"></span><span>Disconnected</span><span class="skeleton skeleton-legend-value" data-dashboard-connection-count="disconnected" role="img" aria-label="Unavailable"></span></li>
              <li><span class="status-swatch status-unregistered"></span><span>Unregistered</span><span class="skeleton skeleton-legend-value" data-dashboard-connection-count="unregistered" role="img" aria-label="Unavailable"></span></li>
            </ul>
          </div>
          <p class="employee-connection-unavailable dashboard-data-note">Connect Supabase to load live device connection statuses.</p>
        </article>
        <article class="panel ticket-overview" aria-labelledby="ticket-overview-title">
          <div class="dashboard-panel-heading">
            <h2 id="ticket-overview-title">Ticket Overview</h2>
            <span class="dashboard-panel-badge">By status</span>
          </div>
          <div class="ticket-overview-content">
            <div class="ticket-total" aria-label="Total tickets unavailable until Supabase is connected">
              <span class="skeleton skeleton-number ticket-total-skeleton" data-dashboard-ticket-total aria-hidden="true"></span>
              <span>Total tickets</span>
            </div>
            <ul class="ticket-status-list" aria-label="Ticket counts by status">
              ${[
                ["New", "open"],
                ["In Progress", "in-progress"],
                ["Waiting for Employee", "waiting-employee"],
                ["Waiting for IT", "waiting-it"],
                ["Resolved", "resolved"],
                ["Closed", "closed"]
              ].map(([label, status]) => `
                <li class="ticket-status-item ticket-status-${status}" data-dashboard-ticket="${status}" aria-label="${label} count unavailable">
                  <div class="ticket-status-heading">
                    <span class="ticket-status-label">${escapeHtml(label)}</span>
                    <span class="skeleton skeleton-legend-value" data-dashboard-ticket-count aria-hidden="true"></span>
                  </div>
                  <span class="ticket-status-track" aria-hidden="true"><span class="skeleton ticket-status-placeholder" data-dashboard-ticket-bar></span></span>
                </li>
              `).join("")}
            </ul>
          </div>
          <p class="dashboard-data-note" data-dashboard-ticket-note>Connect Supabase to load ticket totals and statuses.</p>
        </article>
        <article class="panel notification-overview-panel" aria-labelledby="notification-overview-title">
          <div class="dashboard-panel-heading">
            <h2 id="notification-overview-title">Notification Overview</h2>
            <span id="dashboard-notification-count" class="dashboard-panel-badge">Loading</span>
          </div>
          <p id="dashboard-notification-status" class="dashboard-data-note" aria-live="polite" hidden></p>
          <ul id="dashboard-notification-list" class="dashboard-notification-list" aria-label="Recent notifications"></ul>
        </article>
        <article class="panel website-usage-widget" aria-labelledby="website-usage-title">
          <div class="dashboard-panel-heading">
            <h2 id="website-usage-title">Website Usage Trend</h2>
            <span id="dashboard-usage-range" class="dashboard-panel-badge">Last ${activeDashboardDefaults.date_range_days} days</span>
          </div>
          <div id="dashboard-website-time-chart" class="website-time-chart dashboard-website-time-chart" role="img" aria-label="Website time spent over the last ${activeDashboardDefaults.date_range_days} days">
          </div>
          <p id="dashboard-website-usage-note" class="dashboard-data-note">Loading website time spent…</p>
        </article>
        <article class="panel recent-activities-panel">
          <div class="dashboard-panel-heading">
            <h2>Recent Activities</h2>
            <a href="#audit-trail" class="view-all-activities">View All Activities</a>
          </div>
          <p id="dashboard-activities-status" class="dashboard-data-note" aria-live="polite">Loading recent activity…</p>
          <ol id="dashboard-recent-activities" class="recent-activities-list" aria-label="Latest administrative activities"></ol>
        </article>
      </section>
    `;
  }

  function loadDashboardDemoData() {
    if (!isLocalAdministratorDemo()) return;

    const employees = readDemoEmployees();
    const devices = readDemoDevices().filter((device) => !device.archived_at);
    const activeAssignments = readDemoDeviceAssignments().filter((assignment) =>
      assignment.status === "active" && devices.some((device) => device.id === assignment.device_id)
    );
    const assignedDeviceIds = new Set(activeAssignments.map((assignment) => assignment.device_id));
    const availableDevices = devices.filter((device) =>
      device.availability === "available" && !assignedDeviceIds.has(device.id)
    );
    const activePolicyCount = readDemoWebsiteTemplates().length;
    const metrics = {
      employees: employees.length,
      laptops: devices.length,
      assigned: assignedDeviceIds.size,
      available: availableDevices.length,
      policies: activePolicyCount
    };
    Object.entries(metrics).forEach(([key, value]) => {
      const element = document.querySelector(`[data-dashboard-metric="${key}"]`);
      element.classList.remove("skeleton", "skeleton-number");
      element.classList.add("dashboard-demo-value");
      element.textContent = String(value);
      element.setAttribute("aria-label", `${value} demo ${key}`);
    });

    const statusDistribution = [
      { key: "working", share: 5, color: "#22c55e" },
      { key: "idle", share: 2, color: "#f59e0b" },
      { key: "lunch", share: 2, color: "#3b82f6" },
      { key: "overtime", share: 1, color: "#9072c5" },
      { key: "extended", share: 1, color: "#f97316" },
      { key: "clocked-out", share: 5, color: "#9296d1" },
      { key: "off-duty", share: 4, color: "#64748b" }
    ];
    const statusCounts = statusDistribution.map((item) => ({
      ...item,
      count: Math.floor(employees.length * item.share / 20)
    }));
    let unallocatedStatuses = employees.length - statusCounts.reduce((total, item) => total + item.count, 0);
    for (let index = 0; unallocatedStatuses > 0; index += 1, unallocatedStatuses -= 1) {
      statusCounts[index % statusCounts.length].count += 1;
    }
    const employeeTotal = employees.length;
    const employeeChart = document.querySelector("#dashboard-employee-status-chart");
    let statusDegrees = 0;
    employeeChart.style.background = employeeTotal
      ? `conic-gradient(${statusCounts.map((item) => {
        const start = statusDegrees;
        statusDegrees += item.count / employeeTotal * 360;
        return `${item.color} ${start}deg ${statusDegrees}deg`;
      }).join(", ")})`
      : "conic-gradient(var(--border) 0deg 360deg)";
    employeeChart.classList.remove("skeleton-chart");
    employeeChart.setAttribute("aria-label", `Demo employee status distribution for ${employeeTotal} employees`);
    const employeeTotalElement = employeeChart.querySelector(".skeleton-label");
    employeeTotalElement.classList.remove("skeleton", "skeleton-label");
    employeeTotalElement.classList.add("dashboard-demo-total");
    employeeTotalElement.textContent = String(employeeTotal);
    statusCounts.forEach(({ key, count }) => {
      const element = document.querySelector(`[data-dashboard-status-count="${key}"]`);
      element.classList.remove("skeleton", "skeleton-legend-value");
      element.classList.add("dashboard-demo-count");
      element.textContent = String(count);
      element.removeAttribute("role");
      element.removeAttribute("aria-label");
    });
    document.querySelector(".employee-status-unavailable").textContent =
      "Illustrative demo statuses — not live employee activity.";

    const connectionDistribution = [
      { key: "connected", share: 10, color: "#22c55e" },
      { key: "disconnected", share: 6, color: "#ef4444" },
      { key: "unregistered", share: 4, color: "#64748b" }
    ];
    const connectionCounts = connectionDistribution.map((item) => ({
      ...item,
      count: Math.floor(employees.length * item.share / 20)
    }));
    let unallocatedConnections = employees.length - connectionCounts.reduce((total, item) => total + item.count, 0);
    for (let index = 0; unallocatedConnections > 0; index += 1, unallocatedConnections -= 1) {
      connectionCounts[index % connectionCounts.length].count += 1;
    }
    const connectionChart = document.querySelector("#dashboard-employee-connection-chart");
    let connectionDegrees = 0;
    connectionChart.style.background = employeeTotal
      ? `conic-gradient(${connectionCounts.map((item) => {
        const start = connectionDegrees;
        connectionDegrees += item.count / employeeTotal * 360;
        return `${item.color} ${start}deg ${connectionDegrees}deg`;
      }).join(", ")})`
      : "conic-gradient(var(--border) 0deg 360deg)";
    connectionChart.classList.remove("skeleton-chart");
    connectionChart.setAttribute("aria-label", `Demo employee connection distribution for ${employeeTotal} employees`);
    const connectionTotalElement = connectionChart.querySelector(".skeleton-label");
    connectionTotalElement.classList.remove("skeleton", "skeleton-label");
    connectionTotalElement.classList.add("dashboard-demo-total");
    connectionTotalElement.textContent = String(employeeTotal);
    connectionCounts.forEach(({ key, count }) => {
      const element = document.querySelector(`[data-dashboard-connection-count="${key}"]`);
      element.classList.remove("skeleton", "skeleton-legend-value");
      element.classList.add("dashboard-demo-count");
      element.textContent = String(count);
      element.removeAttribute("role");
      element.removeAttribute("aria-label");
    });
    document.querySelector(".employee-connection-unavailable").textContent =
      "Illustrative demo statuses — not live device connectivity.";

    const tickets = [
      { key: "open", count: 4 },
      { key: "in-progress", count: 3 },
      { key: "waiting-employee", count: 2 },
      { key: "waiting-it", count: 1 },
      { key: "resolved", count: 8 },
      { key: "closed", count: 5 }
    ];
    const ticketTotal = tickets.reduce((total, item) => total + item.count, 0);
    const ticketTotalElement = document.querySelector("[data-dashboard-ticket-total]");
    ticketTotalElement.classList.remove("skeleton", "skeleton-number", "ticket-total-skeleton");
    ticketTotalElement.classList.add("dashboard-demo-total");
    ticketTotalElement.textContent = String(ticketTotal);
    tickets.forEach(({ key, count }) => {
      const row = document.querySelector(`[data-dashboard-ticket="${key}"]`);
      const countElement = row.querySelector("[data-dashboard-ticket-count]");
      countElement.classList.remove("skeleton", "skeleton-legend-value");
      countElement.classList.add("dashboard-demo-count");
      countElement.textContent = String(count);
      const bar = row.querySelector("[data-dashboard-ticket-bar]");
      bar.classList.remove("skeleton", "ticket-status-placeholder");
      bar.style.width = `${count / Math.max(...tickets.map((ticket) => ticket.count)) * 100}%`;
      bar.style.background = "var(--ticket-status-color)";
    });
    document.querySelector("[data-dashboard-ticket-note]").textContent =
      "Illustrative demo ticket counts — not live support records.";
    document.querySelector(".dashboard-summary-grid").setAttribute(
      "aria-label",
      "Operations summary with illustrative demo data"
    );
    const demoNote = document.querySelector("#dashboard-demo-data-note");
    demoNote.hidden = false;
  }

  async function loadDashboardLiveMetrics() {
    if (!window.LOCTIV_SUPABASE.isConfigured() || isLocalAdministratorDemo()) return;

    const status = document.querySelector("#dashboard-metrics-status");
    try {
      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error("Sign in with an administrator account to load live dashboard metrics.");
      const [employees, devices, assignments, policies] = await Promise.all([
        window.LOCTIV_SUPABASE.query("employees", { select: "id" }, session),
        window.LOCTIV_SUPABASE.query("devices", { select: "id,availability,archived_at" }, session),
        window.LOCTIV_SUPABASE.query("employee_device_assignments", { select: "device_id,status", status: "eq.active" }, session),
        window.LOCTIV_SUPABASE.query("website_templates", { select: "id" }, session)
      ]);
      const activeDevices = devices.filter((device) => !device.archived_at);
      const activeDeviceIds = new Set(activeDevices.map((device) => device.id));
      const assignedDeviceIds = new Set(assignments
        .filter((assignment) => activeDeviceIds.has(assignment.device_id))
        .map((assignment) => assignment.device_id));
      const metrics = {
        employees: employees.length,
        laptops: activeDevices.length,
        assigned: assignedDeviceIds.size,
        available: activeDevices.filter((device) => device.availability === "available" && !assignedDeviceIds.has(device.id)).length,
        policies: policies.length
      };
      Object.entries(metrics).forEach(([key, value]) => {
        const element = document.querySelector(`[data-dashboard-metric="${key}"]`);
        element.classList.remove("skeleton", "skeleton-number");
        element.classList.add("dashboard-live-value");
        element.textContent = String(value);
        element.setAttribute("aria-label", `${value} live ${key}`);
        element.removeAttribute("role");
      });
      document.querySelector(".dashboard-summary-grid").setAttribute("aria-label", "Live operations summary");
      status.hidden = true;
    } catch (error) {
      document.querySelectorAll("[data-dashboard-metric]").forEach((element) => {
        element.classList.remove("skeleton", "skeleton-number");
        element.classList.add("dashboard-metric-unavailable");
        element.textContent = "—";
        element.setAttribute("aria-label", "Live metric unavailable");
      });
      status.textContent = error.message || "Unable to load live dashboard metrics.";
      status.hidden = false;
    }
  }

  async function loadDashboardMonitoringStatuses() {
    if (!window.LOCTIV_SUPABASE.isConfigured() || isLocalAdministratorDemo()) return;

    const renderDistribution = (chartSelector, legendSelector, rows, labels, colors, description) => {
      const chart = document.querySelector(chartSelector);
      const legend = document.querySelector(legendSelector);
      if (!chart || !legend) return;
      const counts = Object.fromEntries(labels.map((label) => [
        label, rows.filter((row) => row.status === label).length
      ]));
      const total = rows.length;
      let angle = 0;
      const segments = labels.filter((label) => counts[label] > 0).map((label) => {
        const nextAngle = angle + counts[label] / total * 360;
        const segment = `${colors[label]} ${angle}deg ${nextAngle}deg`;
        angle = nextAngle;
        return segment;
      });
      chart.style.background = segments.length
        ? `conic-gradient(${segments.join(", ")})`
        : "conic-gradient(var(--border) 0deg 360deg)";
      chart.classList.remove("skeleton-chart");
      chart.setAttribute("aria-label", `${description}. ${labels.map((label) => `${label}: ${counts[label]}`).join(", ")}`);
      chart.querySelector(".employee-status-chart-center").innerHTML =
        `<strong>${total}</strong><span>employees</span>`;
      legend.innerHTML = labels.map((label) => `
        <li><span class="status-swatch status-${label.toLowerCase().replaceAll(" ", "-")}"></span><span>${label}</span><strong>${counts[label]}</strong></li>
      `).join("");
    };

    const workSessionLabels = ["Working", "Idle", "Lunch Break", "Overtime", "Extended Session", "Clocked Out", "Off Duty"];
    const workSessionColors = {
      "Working": "#22c55e",
      "Idle": "#f59e0b",
      "Lunch Break": "#3b82f6",
      "Overtime": "#a855f7",
      "Extended Session": "#f97316",
      "Clocked Out": "#9296d1",
      "Off Duty": "#64748b"
    };
    const connectionLabels = ["Connected", "Disconnected", "Unregistered"];
    const connectionColors = { Connected: "#22c55e", Disconnected: "#ef4444", Unregistered: "#64748b" };
    const workSessionNote = document.querySelector(".employee-status-unavailable");
    const connectionNote = document.querySelector(".employee-connection-unavailable");
    try {
      const { workSessionRows, connectionRows } = await loadEmployeeMonitoringStatusRows();
      renderDistribution(
        "#dashboard-employee-status-chart",
        "#dashboard-employee-status-legend",
        workSessionRows,
        workSessionLabels,
        workSessionColors,
        "Employee work-session status"
      );
      renderDistribution(
        "#dashboard-employee-connection-chart",
        "#dashboard-employee-connection-legend",
        connectionRows,
        connectionLabels,
        connectionColors,
        "Employee connection status"
      );
      workSessionNote.textContent = workSessionRows.length
        ? "Live work-session statuses from the latest employee session records."
        : "No employee records are available.";
      connectionNote.textContent = connectionRows.length
        ? "Connected means an approved device has sent a heartbeat within two minutes."
        : "No employee records are available.";
    } catch (error) {
      workSessionNote.textContent = error.message || "Unable to load employee work-session statuses.";
      connectionNote.textContent = error.message || "Unable to load employee connection statuses.";
      workSessionNote.classList.add("is-error");
      connectionNote.classList.add("is-error");
    }
  }

  function auditTrailView() {
    const modules = navigation.filter(([key]) => key !== "dashboard");
    const actions = [
      "CREATE", "UPDATE", "DELETE", "ASSIGN", "UNASSIGN", "APPROVE", "REJECT",
      "ACTIVATE", "DEACTIVATE", "LOGIN", "LOGOUT", "EXPORT", "REVOKE",
      "ARCHIVE", "UNARCHIVE", "BULK_DELETE", "RETENTION CLEANUP"
    ];
    return `
      <section class="audit-trail-view panel">
        <div class="audit-trail-heading">
          <div><h2>Audit Trail</h2><p class="muted">Search and review append-only administrative and security events.</p></div>
          <div class="audit-export-actions">
            <button id="audit-export-xlsx" class="button secondary-button export-logs-button" type="button" aria-label="Export filtered audit logs" title="Export filtered audit logs"><svg class="button-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v3h14v-3"/></svg>Export Logs</button>
          </div>
        </div>
        <form id="audit-filters" class="audit-filters">
          <label class="filter-field audit-search-field"><span>Search user or activity</span><span class="audit-search-input-wrap"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.5 4.5"></path></svg><input id="audit-search" type="search" placeholder="Name, employee number, description, or record ID"></span></label>
          <label class="filter-field"><span>Module</span><select id="audit-module"><option value="">All Modules</option>${modules.map(([, label]) => `<option value="${escapeHtml(label)}">${escapeHtml(label)}</option>`).join("")}</select></label>
          <label class="filter-field"><span>Tab</span><select id="audit-tab" disabled><option value="">All Tabs</option></select></label>
          <label class="filter-field"><span>Action</span><select id="audit-action"><option value="">All actions</option>${actions.map((action) => `<option value="${action}">${action === "BULK_DELETE" ? "BULK DELETE" : action}</option>`).join("")}</select></label>
          <label class="filter-field"><span>Role</span><select id="audit-role"><option value="">All roles</option><option value="administrator">Administrator</option><option value="it_staff">IT Staff</option><option value="employee">Employee</option><option value="system">System</option></select></label>
          <label class="filter-field"><span>Status</span><select id="audit-status"><option value="">All statuses</option><option value="success">Success</option><option value="partial">Partial</option><option value="failure">Failed</option></select></label>
          <label class="filter-field"><span>From</span><input id="audit-date-from" type="date"></label>
          <label class="filter-field"><span>To</span><input id="audit-date-to" type="date"></label>
          <label class="filter-field"><span>Sort</span><select id="audit-sort"><option value="newest">Newest first</option><option value="oldest">Oldest first</option></select></label>
        </form>
        <div class="audit-results-summary">
          <p id="audit-status-message" class="audit-status-message" aria-live="polite">Loading audit records…</p>
        </div>
        <div class="audit-table-wrap">
          <table class="audit-table">
            <thead><tr><th>Audit ID</th><th>Date &amp; Time</th><th>User</th><th>Role</th><th>Module</th><th>Action</th><th>Description</th><th>Status</th><th>Details</th></tr></thead>
            <tbody id="audit-table-body"><tr><td colspan="9">Loading audit records…</td></tr></tbody>
          </table>
        </div>
        <footer class="audit-pagination">
          <div class="audit-pagination-leading">
            <div class="audit-page-size">
              <button id="audit-page-size-trigger" class="button secondary-button audit-page-size-trigger" type="button" aria-label="Records per page: ${activeDashboardDefaults.rows_per_page}" aria-haspopup="menu" aria-expanded="false">
                <span id="audit-page-size-label">${activeDashboardDefaults.rows_per_page}</span>
                <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m2 3 4 4 4-4"></path></svg>
              </button>
              <div id="audit-page-size-menu" class="audit-page-size-menu" role="menu" aria-label="Records per page" hidden>
                ${[10, 25, 50].map((size) => `<button type="button" role="menuitemradio" data-page-size="${size}" aria-checked="${size === activeDashboardDefaults.rows_per_page}">${size}</button>`).join("")}
              </div>
            </div>
            <span id="audit-pagination-summary" class="audit-pagination-summary" aria-live="polite"></span>
          </div>
          <div class="audit-page-navigation">
            <button id="audit-page-prev" class="button secondary-button pagination-arrow" type="button" aria-label="Previous page">‹</button>
            <div id="audit-page-buttons" class="audit-page-buttons" aria-label="Audit trail pages"></div>
            <button id="audit-page-next" class="button secondary-button pagination-arrow" type="button" aria-label="Next page">›</button>
          </div>
        </footer>
        <dialog id="audit-detail-dialog" class="audit-detail-dialog" aria-labelledby="audit-detail-title">
          <header><div><h2 id="audit-detail-title">Audit record details</h2><p id="audit-detail-subtitle" class="muted"></p></div><button id="audit-detail-close" class="schedule-dialog-close" type="button" aria-label="Close details">×</button></header>
          <div id="audit-detail-content" class="audit-detail-content"></div>
        </dialog>
      </section>
    `;
  }

  function formatAuditDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    return `${formatSystemDate(date)} ${formatSystemTime(date, { seconds: true })}`;
  }

  function safeAuditJson(value) {
    if (value == null || typeof value !== "object") return {};
    return value;
  }

  function auditDetailField(label, value) {
    return `<div class="audit-detail-field"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || "—")}</dd></div>`;
  }

  async function loadDashboardRecentActivities() {
    const list = document.querySelector("#dashboard-recent-activities");
    const message = document.querySelector("#dashboard-activities-status");
    if (!list || !message) return;
    if (!window.LOCTIV_SUPABASE.isConfigured() && sessionStorage.getItem("loctiv-demo-session") !== "administrator") {
      message.textContent = "Sign in to view audit activity.";
      return;
    }

    try {
      const result = await window.LOCTIV_ACTIVITY_LOG.searchRecords({
        p_limit: 8,
        p_offset: 0,
        p_sort: "newest"
      });
      message.classList.remove("is-error");
      const records = result.records || [];
      list.innerHTML = records.map((item) => `
        <li class="recent-activity-item">
          <span class="audit-status-dot ${item.status === "success" ? "is-success" : item.status === "partial" ? "is-partial" : "is-failure"}" aria-hidden="true"></span>
          <div class="recent-activity-copy">
            <strong>${escapeHtml(item.description || item.action)}</strong>
            <span>${escapeHtml(item.actor_name || "System")} · ${escapeHtml(item.module || "System Settings")}</span>
          </div>
          <time datetime="${escapeHtml(item.created_at || "")}">${escapeHtml(formatAuditDate(item.created_at))}</time>
          <span class="audit-status-badge ${item.status === "success" ? "is-success" : item.status === "partial" ? "is-partial" : "is-failure"}">${escapeHtml(item.status || "unknown")}</span>
        </li>
      `).join("");
      message.textContent = records.length ? `${records.length} latest activities` : "No activity has been recorded yet.";
    } catch (error) {
      message.textContent = error.message || "Unable to load recent activity.";
      message.classList.add("is-error");
    }
  }

  const demoDismissedNotificationsKey = "loctiv-demo-dismissed-notifications";

  function getDemoDashboardNotifications() {
    const now = Date.now();
    const pendingRequest = readDemoDeviceRegistrationRequests().find((request) => request.status === "pending_verification");
    const firstEmployee = readDemoEmployees()[0];
    const notifications = [
      {
        id: "demo-notification-device-verification",
        type: "Device verification",
        title: "Device verification requested",
        body: "A new laptop is waiting for approval.",
        created_at: new Date(now - 12 * 60 * 1000).toISOString(),
        is_read: false,
        payload: { request_id: pendingRequest?.id }
      },
      {
        id: "demo-notification-employee-request",
        type: "Employee request",
        title: "Employee request received",
        body: "A schedule change request is ready for review.",
        created_at: new Date(now - 48 * 60 * 1000).toISOString(),
        is_read: false,
        payload: { employee_id: firstEmployee?.id }
      },
      {
        id: "demo-notification-schedule-update",
        type: "Schedule update",
        title: "Shift schedule updated",
        body: "A schedule assignment was changed.",
        created_at: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
        is_read: true,
        href: "#schedules"
      }
    ];
    let dismissedIds;
    try {
      dismissedIds = JSON.parse(localStorage.getItem(demoDismissedNotificationsKey) || "[]");
    } catch (error) {
      throw new Error("Local demo notification history is invalid.", { cause: error });
    }
    if (!Array.isArray(dismissedIds)) throw new Error("Local demo notification history is invalid.");
    let readIds;
    try {
      readIds = JSON.parse(localStorage.getItem(demoReadNotificationsKey) || "[]");
    } catch (error) {
      throw new Error("Local demo notification read history is invalid.", { cause: error });
    }
    if (!Array.isArray(readIds)) throw new Error("Local demo notification read history is invalid.");
    notifications.forEach((notification) => {
      notification.is_read = notification.is_read || readIds.includes(notification.id);
    });
    return notifications.filter((notification) => !dismissedIds.includes(notification.id));
  }

  function notificationPayload(notification) {
    if (notification?.payload && typeof notification.payload === "object" && !Array.isArray(notification.payload)) {
      return notification.payload;
    }
    if (typeof notification?.payload === "string") {
      try {
        const payload = JSON.parse(notification.payload);
        return payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
      } catch {
        return {};
      }
    }
    return {};
  }

  function notificationSeverity(notification) {
    const type = String(notification?.type || "").toLowerCase();
    if (["success", "info", "warning", "error"].includes(type)) return type;
    const result = String(notificationPayload(notification).operation_result || "").toLowerCase();
    if (result === "partial") return "warning";
    if (result === "failure" || result === "failed") return "error";
    return "info";
  }

  function notificationHref(notification) {
    const target = notificationTarget(notification);
    if (target) return `#${target.route}`;
    const href = String(notificationPayload(notification).href || "");
    return /^#(?:dashboard|analytics|schedules|blocking|employees|devices|assign-device|tickets|audit-trail|settings|profile)$/.test(href)
      ? href
      : "#";
  }

  function notificationTarget(notification) {
    const payload = notificationPayload(notification);
    const descriptor = `${notification.type || ""} ${payload.notification_category || ""} ${notification.title || ""}`.toLowerCase();
    const requestId = payload.request_id || payload.device_approval_request_id;
    const assignmentId = payload.assignment_id || payload.employee_device_assignment_id;
    const employeeId = payload.employee_id || payload.employee_record_id;
    const deviceRecordId = payload.device_record_id || payload.device_id;
    const entityType = String(payload.entity_type || payload.record_type || "").toLowerCase();
    const entityId = payload.entity_id || payload.record_id;

    if (requestId || entityType.includes("registration") || descriptor.includes("registration request")) {
      return { module: "registration-requests", route: "assign-device", tab: "registration-requests", recordId: requestId || entityId };
    }
    if (assignmentId || entityType.includes("assignment") || descriptor.includes("assignment") || descriptor.includes("access revoked")) {
      const historical = /terminat|revok|ended|history/.test(descriptor);
      return {
        module: historical ? "assignment-history" : "assignments",
        route: "assign-device",
        tab: historical ? "history" : "assignments",
        recordId: assignmentId || entityId
      };
    }
    if (employeeId || entityType.includes("employee")) {
      return { module: "employees", route: "employees", tab: "directory", recordId: employeeId || entityId };
    }
    if (deviceRecordId || entityType.includes("device")) {
      return { module: "devices", route: "devices", tab: "directory", recordId: deviceRecordId || entityId };
    }
    if (entityId) {
      if (descriptor.includes("ticket")) return { module: "tickets", route: "tickets", tab: "open", recordId: entityId };
      if (descriptor.includes("schedule") || descriptor.includes("shift")) return { module: "schedules", route: "schedules", tab: "shift-schedule", recordId: entityId };
    }
    return null;
  }

  function renderNotificationList(list, notifications) {
    if (!list) return;
    list.innerHTML = notifications.length ? notifications.map((notification) => `
      <li class="dashboard-notification-item is-${notificationSeverity(notification)}${notification.is_read ? " is-read" : ""}">
        ${notification.is_read ? "" : '<span class="dashboard-notification-indicator" aria-hidden="true"></span>'}
        <a class="dashboard-notification-link" href="${notificationHref(notification)}" data-notification-id="${escapeHtml(notification.id)}">
          <div class="dashboard-notification-copy">
            <strong>${escapeHtml(notification.title || "Notification")}</strong>
            <span>${escapeHtml(notification.body || notification.type || "Notification")}</span>
            <small>${escapeHtml([
              notificationPayload(notification).actor_name
                || (notificationPayload(notification).event_source === "system" ? "System" : ""),
              notificationPayload(notification).module || ""
            ].filter(Boolean).join(" · "))}</small>
          </div>
          <time datetime="${escapeHtml(notification.created_at || "")}">${escapeHtml(`${formatSystemDate(notification.created_at)} ${formatSystemTime(notification.created_at)}`)}</time>
        </a>
        <button class="notification-dismiss" type="button" data-notification-id="${escapeHtml(notification.id)}" aria-label="Remove ${escapeHtml(notification.title || "notification")}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      </li>
    `).join("") : '<li class="notification-list-empty">No notifications.</li>';
  }

  async function loadDashboardNotifications() {
    if (loadingDashboardNotifications) return;
    const list = document.querySelector("#dashboard-notification-list");
    const message = document.querySelector("#dashboard-notification-status");
    const count = document.querySelector("#dashboard-notification-count");
    const panelList = document.querySelector("#notification-panel-list");
    const panelMessage = document.querySelector("#notification-status");
    if (!list && !panelList) return;
    loadingDashboardNotifications = true;

    const renderNotifications = (notifications) => {
      dashboardNotificationRecords.clear();
      if (message) {
        message.classList.remove("is-error");
        message.textContent = "";
        message.hidden = true;
      }
      if (panelMessage) {
        panelMessage.classList.remove("is-error");
        panelMessage.textContent = "";
        panelMessage.hidden = true;
      }
      notifications.forEach((notification) => dashboardNotificationRecords.set(String(notification.id), notification));
      renderNotificationList(list, notifications);
      renderNotificationList(panelList, notifications);
      if (count) count.textContent = `${notifications.length} ${notifications.length === 1 ? "notification" : "notifications"}`;
      setUnreadNotificationCount(notifications.filter((notification) => !notification.is_read).length);
    };

    try {
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        const demoNotifications = getDemoDashboardNotifications();
        renderNotifications(demoNotifications);
        return;
      }

      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) {
        if (count) count.textContent = "0 notifications";
        setUnreadNotificationCount(0);
        renderNotifications([]);
        return;
      }
      const notifications = await window.LOCTIV_SUPABASE.query("notifications", {
        select: "id,type,title,body,payload,is_read,created_at",
        recipient_profile_id: `eq.${session.user.id}`,
        order: "created_at.desc",
        limit: "50"
      }, session);
      renderNotifications(notifications);
      let shownIds;
      const toastKey = `${notificationToastStoragePrefix}${session.user.id}`;
      try {
        shownIds = JSON.parse(localStorage.getItem(toastKey) || "[]");
      } catch (error) {
        throw new Error("Saved notification delivery history is invalid.", { cause: error });
      }
      if (!Array.isArray(shownIds)) throw new Error("Saved notification delivery history is invalid.");
      const pendingToast = notifications.find((notification) =>
        !notification.is_read
        && notificationPayload(notification).toast_on_delivery !== false
        && !shownIds.includes(String(notification.id))
      );
      if (pendingToast) {
        shownIds.push(String(pendingToast.id));
        localStorage.setItem(toastKey, JSON.stringify(shownIds.slice(-100)));
        const payload = notificationPayload(pendingToast);
        if (String(payload.affected_profile_id || "") === session.user.id
          && payload.module !== "Ticket Management") {
          const currentProfiles = await window.LOCTIV_SUPABASE.query("profiles", {
            select: "role,is_active",
            id: `eq.${session.user.id}`,
            limit: "1"
          }, session);
          const currentProfile = currentProfiles[0];
          if (!currentProfile?.is_active
            || !["administrator", "it_staff"].includes(currentProfile.role)) {
            window.LOCTIV_SUPABASE.clearSession();
            location.replace("/login.html");
            return;
          }
          try {
            sessionStorage.setItem(notificationToastRestoreKey, JSON.stringify({
              message: pendingToast.body || pendingToast.title || "You have a new notification.",
              severity: notificationSeverity(pendingToast)
            }));
          } catch (error) {
            console.error("Unable to preserve the permission-change notification across access refresh.", error);
          }
          location.reload();
          return;
        }
        showActionFeedback(
          pendingToast.body || pendingToast.title || "You have a new notification.",
          notificationSeverity(pendingToast)
        );
      }
    } catch (error) {
      const errorMessage = error.message || "Unable to load notifications.";
      if (count) count.textContent = "Unavailable";
      if (message) {
        message.textContent = errorMessage;
        message.hidden = false;
        message.classList.add("is-error");
      }
      if (panelMessage) {
        panelMessage.textContent = errorMessage;
        panelMessage.hidden = false;
        panelMessage.classList.add("is-error");
      }
    } finally {
      loadingDashboardNotifications = false;
    }
  }

  function initializeAuditTrail() {
    const form = document.querySelector("#audit-filters");
    const tableBody = document.querySelector("#audit-table-body");
    const statusMessage = document.querySelector("#audit-status-message");
    const paginationSummary = document.querySelector("#audit-pagination-summary");
    const previousButton = document.querySelector("#audit-page-prev");
    const nextButton = document.querySelector("#audit-page-next");
    const pageButtons = document.querySelector("#audit-page-buttons");
    const pageSizeTrigger = document.querySelector("#audit-page-size-trigger");
    const pageSizeLabel = document.querySelector("#audit-page-size-label");
    const pageSizeMenu = document.querySelector("#audit-page-size-menu");
    const pageSizeOptions = [...pageSizeMenu.querySelectorAll("[data-page-size]")];
    const detailDialog = document.querySelector("#audit-detail-dialog");
    const detailContent = document.querySelector("#audit-detail-content");
    let pageSize = activeDashboardDefaults.rows_per_page;
    let offset = 0;
    let total = 0;
    let currentRecords = [];
    let searchTimer;
    let pageRequestId = 0;
    let pageLoading = false;
    let activeBulkRecords = [];
    let activeBulkRecord = null;
    let activeBulkOperation = null;
    let bulkRecordsPage = 0;
    let bulkRecordsSearch = "";
    let activeAuditDetailType = "";

    const controls = {
      search: document.querySelector("#audit-search"),
      module: document.querySelector("#audit-module"),
      tab: document.querySelector("#audit-tab"),
      action: document.querySelector("#audit-action"),
      role: document.querySelector("#audit-role"),
      status: document.querySelector("#audit-status"),
      dateFrom: document.querySelector("#audit-date-from"),
      dateTo: document.querySelector("#audit-date-to"),
      sort: document.querySelector("#audit-sort")
    };
    const filters = () => ({
      p_search: controls.search.value.trim() || null,
      p_module: controls.module.value || null,
      p_tab: controls.tab.value || null,
      p_action: controls.action.value || null,
      p_role: controls.role.value || null,
      p_status: controls.status.value || null,
      p_date_from: controls.dateFrom.value || null,
      p_date_to: controls.dateTo.value || null,
      p_sort: controls.sort.value,
      p_limit: pageSize,
      p_offset: offset
    });

    const updateAuditPagination = () => {
      const currentPage = Math.floor(offset / pageSize) + 1;
      const pageCount = Math.max(1, Math.ceil(total / pageSize));
      const first = total ? offset + 1 : 0;
      const last = Math.min(offset + currentRecords.length, total);
      paginationSummary.textContent = `Showing ${first}–${last} of ${total.toLocaleString()} audit records`;
      pageButtons.innerHTML = paginationPageItems(pageCount, currentPage, "audit-page-number");
      previousButton.disabled = pageLoading || currentPage <= 1;
      nextButton.disabled = pageLoading || currentPage >= pageCount;
      pageButtons.querySelectorAll("button").forEach((button) => {
        button.disabled = pageLoading;
      });
    };

    const renderAuditRows = (records) => {
      currentRecords = records;
      if (!records.length) {
        currentRecords = [];
        tableBody.innerHTML = '<tr><td colspan="9" class="audit-empty-cell">No audit records match the selected filters.</td></tr>';
        return;
      }
      tableBody.innerHTML = records.map((item) => `
        <tr>
          <td>${escapeHtml(item.id)}</td>
          <td><time datetime="${escapeHtml(item.created_at || "")}">${escapeHtml(formatAuditDate(item.created_at))}</time></td>
          <td>${escapeHtml(item.actor_name || "System")}</td>
          <td>${escapeHtml(roleDisplayNames.get(item.actor_role) || item.actor_role || "System")}</td>
          <td class="audit-module-cell"><span>${escapeHtml(item.module || "—")}</span>${item.location_tab ? `<span class="audit-module-tab">${escapeHtml(item.location_tab)}</span>` : ""}</td>
          <td><span class="audit-action-badge">${escapeHtml(item.action === "BULK_DELETE" ? "BULK DELETE" : item.action || "—")}</span></td>
          <td class="audit-description-cell">${escapeHtml(item.description || "—")}</td>
          <td><span class="audit-status-badge ${item.status === "success" ? "is-success" : item.status === "partial" ? "is-partial" : "is-failure"}">${escapeHtml(item.status || "unknown")}</span></td>
          <td><button class="audit-view-record" type="button" data-audit-id="${escapeHtml(item.id)}">View</button></td>
        </tr>
      `).join("");
    };

    const loadPage = async () => {
      const requestId = ++pageRequestId;
      pageLoading = true;
      updateAuditPagination();
      pageSizeTrigger.disabled = true;
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
      statusMessage.classList.remove("is-error");
      if (!window.LOCTIV_SUPABASE.isConfigured() && sessionStorage.getItem("loctiv-demo-session") !== "administrator") {
        total = 0;
        renderAuditRows([]);
        statusMessage.textContent = "Sign in with an administrator account to view audit records.";
        pageLoading = false;
        updateAuditPagination();
        pageSizeTrigger.disabled = false;
        return;
      }
      statusMessage.textContent = "";
      try {
        window.LOCTIV_ACTIVITY_LOG.ensureDemoRetentionAuditSamples();
        const result = await window.LOCTIV_ACTIVITY_LOG.searchRecords(filters());
        if (requestId !== pageRequestId) return;
        total = Number(result.total) || 0;
        if (offset >= total && offset > 0) {
          offset = Math.max(0, Math.ceil(total / pageSize) - 1) * pageSize;
          pageLoading = false;
          await loadPage();
          return;
        }
        const records = result.records || [];
        renderAuditRows(records);
        statusMessage.textContent = "";
        updateAuditPagination();
      } catch (error) {
        if (requestId !== pageRequestId) return;
        renderAuditRows([]);
        total = 0;
        statusMessage.textContent = error.message || "Unable to load audit records.";
        statusMessage.classList.add("is-error");
      } finally {
        if (requestId === pageRequestId) {
          pageLoading = false;
          updateAuditPagination();
          pageSizeTrigger.disabled = false;
        }
      }
    };

    const openRecord = (record) => {
      const oldValues = safeAuditJson(record.old_values);
      const newValues = safeAuditJson(record.new_values);
      const bulkOperation = newValues.bulk_operation;
      const retentionOperation = newValues.retention_cleanup;
      const remark = record.metadata?.remark || newValues.remark || oldValues.remark || "";
      document.querySelector("#audit-detail-title").textContent = bulkOperation
        ? "Bulk deletion details"
        : retentionOperation || record.action === "RETENTION CLEANUP" ? "Retention cleanup details" : "Audit record details";
      document.querySelector("#audit-detail-subtitle").textContent =
        `${record.action || "Activity"} · ${record.module || "System"} · ${formatAuditDate(record.created_at)}`;
      if (bulkOperation && Array.isArray(bulkOperation.affected_records)) {
        activeAuditDetailType = "bulk";
        activeBulkRecords = bulkOperation.affected_records;
        activeBulkRecord = record;
        activeBulkOperation = bulkOperation;
        bulkRecordsPage = 0;
        bulkRecordsSearch = "";
        renderBulkAuditDetails(record, bulkOperation);
        detailDialog.showModal();
        return;
      }
      if (record.action === "RETENTION CLEANUP") {
        activeAuditDetailType = "retention";
        activeBulkRecords = Array.isArray(retentionOperation?.affected_records)
          ? retentionOperation.affected_records
          : [];
        activeBulkRecord = record;
        activeBulkOperation = retentionOperation || {};
        bulkRecordsPage = 0;
        bulkRecordsSearch = "";
        renderRetentionAuditDetails(record, newValues);
        detailDialog.showModal();
        return;
      }
      activeAuditDetailType = "";
      activeBulkRecords = [];
      activeBulkRecord = null;
      activeBulkOperation = null;
      const fields = [
        ["Audit ID", record.id],
        ["User ID", record.actor_profile_id],
        ["User Name", record.actor_name],
        ["User Role", roleDisplayNames.get(record.actor_role) || record.actor_role],
        ["Action", record.action],
        ["Module", record.module],
        ["Tab", record.location_tab],
        ["Affected Record ID", record.record_id],
        ["Description", record.description],
        ["Date and Time", formatAuditDate(record.created_at)],
        ["IP Address", record.ip_address],
        ["Operation Status", record.status],
        ["Deletion Type", record.metadata?.deletion_type || newValues.deletion_type],
        ["Operation Result", record.metadata?.operation_result || newValues.operation_result],
        ["Failure Reason", newValues.failure_reason],
        ["Remark", remark]
      ];
      detailContent.innerHTML = `
        <dl class="audit-detail-grid">${fields.map(([label, value]) => auditDetailField(label, String(value || ""))).join("")}</dl>
        <section class="audit-value-comparison">
          <article><h3>Before</h3><pre>${escapeHtml(JSON.stringify(oldValues, null, 2))}</pre></article>
          <article><h3>After</h3><pre>${escapeHtml(JSON.stringify(newValues, null, 2))}</pre></article>
        </section>
      `;
      detailDialog.showModal();
    };

    const renderRetentionAuditDetails = (record, values) => {
      const operation = values.retention_cleanup || {};
      const legacyAggregate = !operation.category && Array.isArray(operation.categories);
      const categoryLabel = operation.category_label
        || record.metadata?.retention_category_label
        || (legacyAggregate ? "Legacy combined cleanup" : "Retention cleanup");
      const successful = operation.successful_deletions
        ?? record.metadata?.successful_deletions
        ?? values.total_deleted
        ?? "Not reported";
      const descriptionFailureCount = /^The system deleted [\d,]+ records, but ([\d,]+) records could not be deleted\.$/
        .exec(String(record.description || ""))?.[1]?.replace(/,/g, "");
      const failedValue = operation.failed_deletions ?? record.metadata?.failed_deletions
        ?? values.failed ?? values.failed_deletions
        ?? (descriptionFailureCount === undefined ? null : Number(descriptionFailureCount));
      const failed = failedValue === undefined || failedValue === null ? null : Number(failedValue);
      const failureReason = operation.failure_reason || record.metadata?.failure_reason || "";
      const totalRecords = activeBulkRecords.length;
      const fields = [
        ["Performed By", record.actor_name || "System"],
        ["Role", roleDisplayNames.get(record.actor_role) || record.actor_role || "System"],
        ["Module", record.module],
        ["Retention Category", categoryLabel],
        ["Action Type", "RETENTION CLEANUP"],
        ["Date and Time", formatAuditDate(record.created_at)],
        ["Successful Deletions", successful],
        ["Failed Deletions", failed === null ? "Not reported" : failed],
        ["Deleted Records Listed", totalRecords],
        ["Failure Reason", failureReason || "—"],
        ["Operation Status", record.status]
      ];
      detailContent.innerHTML = `
        <dl class="audit-detail-grid">${fields.map(([label, value]) => auditDetailField(label, String(value ?? ""))).join("")}</dl>
        <section class="audit-bulk-records" aria-labelledby="audit-retention-records-heading">
          <div class="audit-bulk-records-heading"><h3 id="audit-retention-records-heading">Deleted Records</h3><span>${totalRecords.toLocaleString()} records</span></div>
          ${totalRecords ? `
            <label class="filter-field"><span>Search deleted records</span><input type="search" data-bulk-record-search value="${escapeHtml(bulkRecordsSearch)}" placeholder="Record ID, name, employee, or result"></label>
            <div class="audit-bulk-record-table-wrap"><table class="audit-bulk-record-table">
              <thead><tr><th>Record ID</th><th>Name / Identifier</th><th>User / Employee</th><th>Module / Device</th><th>Result</th><th>Failure Reason</th></tr></thead>
              <tbody>${renderRetentionRecordRows()}</tbody>
            </table></div>
            <div class="audit-bulk-record-pagination"><span data-retention-record-page-label></span><div><button type="button" class="button secondary-button" data-bulk-record-page="-1">Previous</button><button type="button" class="button secondary-button" data-bulk-record-page="1">Next</button></div></div>
          ` : '<p class="muted">No records were deleted in this category.</p>'}
        </section>
        ${legacyAggregate ? '<p class="muted">This is a historical combined cleanup event. New cleanup runs are recorded as one audit event per category.</p>' : ""}
      `;
      updateRetentionRecordPagination();
    };

    const renderRetentionRecordRows = () => {
      const search = bulkRecordsSearch.trim().toLowerCase();
      const filtered = activeBulkRecords.filter((item) => [
        item.record_id, item.record_name, item.employee_id, item.employee_name,
        item.employee_number, item.device_id, item.device_name, item.device_identifier,
        item.module, item.action, item.result, item.failure_reason
      ].some((value) => String(value || "").toLowerCase().includes(search)));
      const pageSize = 25;
      const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
      bulkRecordsPage = Math.min(bulkRecordsPage, pageCount - 1);
      const pageRecords = filtered.slice(bulkRecordsPage * pageSize, (bulkRecordsPage + 1) * pageSize);
      return pageRecords.length ? pageRecords.map((item) => `
        <tr class="${item.result === "success" ? "is-success" : "is-failure"}">
          <td>${escapeHtml(item.record_id || "—")}</td>
          <td>${escapeHtml(item.record_name || item.record_id || "—")}</td>
          <td>${escapeHtml(item.employee_name || item.employee_number || item.employee_id || item.actor_name || "—")}</td>
          <td>${escapeHtml([item.module, item.device_name || item.device_identifier || item.device_id].filter(Boolean).join(" · ") || "—")}</td>
          <td><span class="audit-status-badge ${item.result === "success" ? "is-success" : "is-failure"}">${item.result === "success" ? "Success" : "Failed"}</span></td>
          <td>${escapeHtml(item.failure_reason || "—")}</td>
        </tr>
      `).join("") : '<tr><td colspan="6" class="audit-empty-cell">No deleted records match this search.</td></tr>';
    };

    const updateRetentionRecordPagination = () => {
      const tbody = detailContent.querySelector(".audit-bulk-record-table tbody");
      if (!tbody) return;
      tbody.innerHTML = renderRetentionRecordRows();
      const search = bulkRecordsSearch.trim().toLowerCase();
      const filteredCount = activeBulkRecords.filter((item) => [
        item.record_id, item.record_name, item.employee_id, item.employee_name,
        item.employee_number, item.device_id, item.device_name, item.device_identifier,
        item.module, item.action, item.result, item.failure_reason
      ].some((value) => String(value || "").toLowerCase().includes(search))).length;
      const pageCount = Math.max(1, Math.ceil(filteredCount / 25));
      detailContent.querySelector("[data-retention-record-page-label]").textContent =
        `Page ${bulkRecordsPage + 1} of ${pageCount} · ${filteredCount.toLocaleString()} of ${activeBulkRecords.length.toLocaleString()} records`;
      detailContent.querySelector('[data-bulk-record-page="-1"]').disabled = bulkRecordsPage === 0;
      detailContent.querySelector('[data-bulk-record-page="1"]').disabled = bulkRecordsPage >= pageCount - 1;
    };

    const renderBulkAuditDetails = (record, operation) => {
      const search = bulkRecordsSearch.trim().toLowerCase();
      const filtered = activeBulkRecords.filter((item) => !search || [
        item.record_id, item.record_name, item.result, item.failure_reason, item.deletion_type
      ].some((value) => String(value || "").toLowerCase().includes(search)));
      const pageSize = 25;
      const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
      bulkRecordsPage = Math.min(bulkRecordsPage, pageCount - 1);
      const pageRecords = filtered.slice(bulkRecordsPage * pageSize, (bulkRecordsPage + 1) * pageSize);
      const fields = [
        ["Performed By", record.actor_name],
        ["Role", roleDisplayNames.get(record.actor_role) || record.actor_role],
        ["Module", record.module],
        ["Action Type", "BULK DELETE"],
        ["Date and Time", formatAuditDate(record.created_at)],
        ["Total Selected", operation.total_selected],
        ["Successful Deletions", operation.successful_deletions],
        ["Failed Deletions", operation.failed_deletions],
        ["Operation Status", record.status]
      ];
      detailContent.innerHTML = `
        <dl class="audit-detail-grid">${fields.map(([label, value]) => auditDetailField(label, String(value ?? ""))).join("")}</dl>
        <section class="audit-bulk-records" aria-labelledby="audit-bulk-records-heading">
          <div class="audit-bulk-records-heading"><h3 id="audit-bulk-records-heading">Affected Records</h3><span>${filtered.length.toLocaleString()} of ${activeBulkRecords.length.toLocaleString()} records</span></div>
          <label class="filter-field"><span>Search affected records</span><input type="search" data-bulk-record-search value="${escapeHtml(bulkRecordsSearch)}" placeholder="Record ID, name, result, or failure reason"></label>
          <div class="audit-bulk-record-table-wrap"><table class="audit-bulk-record-table">
            <thead><tr><th>Record ID</th><th>Name / Identifier</th><th>Deletion Type</th><th>Result</th><th>Failure Reason</th></tr></thead>
            <tbody>${pageRecords.length ? pageRecords.map((item) => `
              <tr class="${item.result === "success" ? "is-success" : "is-failure"}">
                <td>${escapeHtml(item.record_id || "—")}</td>
                <td>${escapeHtml(item.record_name || item.record_id || "—")}</td>
                <td>${escapeHtml(item.deletion_type || "permanent")}</td>
                <td><span class="audit-status-badge ${item.result === "success" ? "is-success" : "is-failure"}">${item.result === "success" ? "Success" : "Failed"}</span></td>
                <td>${escapeHtml(item.failure_reason || "—")}</td>
              </tr>
            `).join("") : '<tr><td colspan="5" class="audit-empty-cell">No affected records match this search.</td></tr>'}</tbody>
          </table></div>
          <div class="audit-bulk-record-pagination"><span>Page ${bulkRecordsPage + 1} of ${pageCount}</span><div><button type="button" class="button secondary-button" data-bulk-record-page="-1" ${bulkRecordsPage === 0 ? "disabled" : ""}>Previous</button><button type="button" class="button secondary-button" data-bulk-record-page="1" ${bulkRecordsPage >= pageCount - 1 ? "disabled" : ""}>Next</button></div></div>
        </section>
      `;
    };

    const exportFilteredRecords = async () => {
      const exportButton = document.querySelector("#audit-export-xlsx");
      exportButton.disabled = true;
      statusMessage.classList.remove("is-error");
      statusMessage.textContent = "Preparing filtered export…";
      try {
        const exportRows = [];
        let exportOffset = 0;
        let exportTotal = 0;
        do {
          const result = await window.LOCTIV_ACTIVITY_LOG.searchRecords({
            ...filters(),
            p_limit: 100,
            p_offset: exportOffset
          });
          exportTotal = Number(result.total) || 0;
          exportRows.push(...(result.records || []));
          exportOffset += 100;
        } while (exportOffset < exportTotal);
        const columns = [
          ["id", "Audit ID"],
          ["actor_profile_id", "User ID"],
          ["module", "Module"],
          ["location_tab", "Tab"],
          ["action", "Action"],
          ["description", "Description"],
          ["created_at", "Timestamp"],
          ["status", "Status"]
        ];
        if (!exportRows.length) {
          statusMessage.textContent = "No matching audit records to export.";
          return;
        }
        const filename = `loctiv-audit-trail-${new Date().toISOString().slice(0, 10)}.xlsx`;
        const downloaded = window.LOCTIV_ACTIVITY_LOG.downloadRecordsXlsx(exportRows, filename, columns);
        if (!downloaded) {
          statusMessage.textContent = "No matching audit records to export.";
          return;
        }
        await window.LOCTIV_ACTIVITY_LOG.record("Exported filtered audit trail", "Report Exports", {
          format: "xlsx",
          record_count: exportRows.length
        });
        await loadPage();
        statusMessage.textContent = `Exported ${exportRows.length.toLocaleString()} filtered audit record${exportRows.length === 1 ? "" : "s"}.`;
        showActionFeedback("Audit trail exported.");
      } catch (error) {
        statusMessage.textContent = error.message || "Unable to export audit records.";
        statusMessage.classList.add("is-error");
      } finally {
        exportButton.disabled = false;
      }
    };

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      offset = 0;
      loadPage();
    });
    controls.search.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        offset = 0;
        loadPage();
      }, 250);
    });
    const refreshAuditTabs = () => {
      const selectedModule = controls.module.value;
      const route = navigation.find(([, label]) => label === selectedModule)?.[0];
      const tabs = route ? moduleTabs[route] || [] : [];
      controls.tab.replaceChildren(new Option("All Tabs", ""));
      tabs.forEach(([, label]) => controls.tab.add(new Option(label, label)));
      controls.tab.disabled = tabs.length === 0;
      controls.tab.value = "";
    };
    controls.module.addEventListener("change", () => {
      refreshAuditTabs();
      offset = 0;
      loadPage();
    });
    controls.tab.addEventListener("change", () => {
      offset = 0;
      loadPage();
    });
    form.querySelectorAll("select:not(#audit-module):not(#audit-tab), input[type=date]").forEach((control) => {
      control.addEventListener("change", () => {
        if (controls.dateFrom.value && controls.dateTo.value && controls.dateTo.value < controls.dateFrom.value) {
          statusMessage.textContent = "End date must be on or after start date.";
          statusMessage.classList.add("is-error");
          return;
        }
        offset = 0;
        loadPage();
      });
    });
    previousButton.addEventListener("click", () => {
      if (pageLoading) return;
      offset = Math.max(0, offset - pageSize);
      loadPage();
    });
    nextButton.addEventListener("click", () => {
      if (pageLoading) return;
      if (offset + pageSize < total) {
        offset += pageSize;
        loadPage();
      }
    });
    pageButtons.addEventListener("click", (event) => {
      const button = event.target.closest("[data-page-number]");
      if (!button || pageLoading) return;
      const selectedPage = Number(button.dataset.pageNumber);
      if (!Number.isInteger(selectedPage)) return;
      const nextOffset = (selectedPage - 1) * pageSize;
      if (nextOffset === offset) return;
      offset = nextOffset;
      loadPage();
    });
    pageSizeTrigger.addEventListener("click", () => {
      if (pageLoading) return;
      const isExpanded = pageSizeTrigger.getAttribute("aria-expanded") === "true";
      pageSizeMenu.hidden = isExpanded;
      pageSizeTrigger.setAttribute("aria-expanded", String(!isExpanded));
    });
    pageSizeMenu.addEventListener("click", (event) => {
      const option = event.target.closest("[data-page-size]");
      if (!option || pageLoading) return;
      const selectedPageSize = Number(option.dataset.pageSize);
      if (![10, 25, 50].includes(selectedPageSize)) return;
      pageSize = selectedPageSize;
      pageSizeLabel.textContent = String(pageSize);
      pageSizeTrigger.setAttribute("aria-label", `Records per page: ${pageSize}`);
      pageSizeOptions.forEach((pageSizeOption) => {
        pageSizeOption.setAttribute("aria-checked", String(pageSizeOption === option));
      });
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
      pageSizeTrigger.focus();
      offset = 0;
      loadPage();
    });
    document.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest(".audit-page-size")) return;
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
    });
    pageSizeTrigger.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
    });
    document.querySelector("#audit-export-xlsx").addEventListener("click", exportFilteredRecords);
    tableBody.addEventListener("click", (event) => {
      const button = event.target.closest("[data-audit-id]");
      if (!button) return;
      const record = currentRecords.find((item) => String(item.id) === button.dataset.auditId);
      if (record) openRecord(record);
    });
    detailContent.addEventListener("input", (event) => {
      if (!event.target.matches("[data-bulk-record-search]")) return;
      bulkRecordsSearch = event.target.value;
      bulkRecordsPage = 0;
      if (activeAuditDetailType === "retention") {
        updateRetentionRecordPagination();
      } else {
        renderBulkAuditDetails(activeBulkRecord, activeBulkOperation);
      }
      const searchInput = detailContent.querySelector("[data-bulk-record-search]");
      searchInput.focus();
      searchInput.setSelectionRange(searchInput.value.length, searchInput.value.length);
    });
    detailContent.addEventListener("click", (event) => {
      const pageButton = event.target.closest("[data-bulk-record-page]");
      if (!pageButton || pageButton.disabled) return;
      bulkRecordsPage += Number(pageButton.dataset.bulkRecordPage);
      if (activeAuditDetailType === "retention") {
        updateRetentionRecordPagination();
      } else {
        renderBulkAuditDetails(activeBulkRecord, activeBulkOperation);
      }
    });
    document.querySelector("#audit-detail-close").addEventListener("click", () => detailDialog.close());
    detailDialog.addEventListener("click", (event) => {
      if (event.target === detailDialog) detailDialog.close();
    });
    loadPage();
  }

  function profileView() {
    const isLiveMode = window.LOCTIV_SUPABASE?.isConfigured() === true;
    const liveUser = isLiveMode ? window.LOCTIV_SUPABASE.storedSession()?.user : null;
    const liveMetadata = liveUser?.user_metadata || {};
    const liveProfile = isLiveMode ? authenticatedProfile : null;
    const canEditProfile = canEditOwnProfile();
    const stored = isLiveMode ? {} : JSON.parse(localStorage.getItem("loctiv-profile") || "{}");
    const name = isLiveMode
      ? liveProfile?.full_name || liveMetadata.full_name || liveMetadata.name || liveUser?.email?.split("@")[0] || "Account"
      : stored.name || "System Admin";
    const email = isLiveMode ? liveUser?.email || liveProfile?.email || "" : stored.email || "sys@admin.com";
    const role = isLiveMode
      ? ({ administrator: "Administrator", it_staff: "IT Staff", employee: "Employee" }[liveProfile?.role] || "Unknown role")
      : stored.role || "Administrator";
    const avatar = isLiveMode ? liveMetadata.avatar_url || "" : stored.avatar || "";
    const title = isLiveMode ? liveMetadata.title || role : stored.title || "System Administrator";
    const phone = isLiveMode ? liveProfile?.phone || liveMetadata.phone || "" : stored.phone || "";
    return `
      <section class="profile-layout">
        <aside class="profile-card panel">
          <div id="profile-avatar-preview" class="profile-avatar${avatar ? " has-image" : ""}">
            ${avatar ? `<img src="${escapeHtml(avatar)}" alt="Profile avatar">` : `<span>${escapeHtml(initials(name))}</span>`}
          </div>
          <h2>${escapeHtml(name)}</h2>
          <p class="muted">${escapeHtml(role)}</p>
          ${canEditProfile ? `<label class="button upload-button" for="profile-avatar-input">${avatar ? "Change avatar" : "Add avatar"}</label><input id="profile-avatar-input" type="file" accept="image/png,image/jpeg,image/webp" hidden>` : ""}
        </aside>
        <form id="profile-form" class="profile-form panel">
          <div class="panel-heading"><div><h2>Profile information</h2><p class="muted">${canEditProfile ? "Update your personal account details" : "Personal account details"}</p></div></div>
          ${profileEmailChangeNotice ? `<p class="muted profile-readonly-message" role="status">${escapeHtml(profileEmailChangeNotice)}</p>` : ""}
            ${!canEditProfile ? `<p class="muted profile-readonly-message" role="status">${escapeHtml(ownProfileEditAccessLoadError || "Own Profile editing is disabled globally by an administrator.")}</p>` : ""}
          <div class="form-grid">
            <label class="form-field"><span>Full name</span><input name="name" value="${escapeHtml(name)}" required${canEditProfile ? "" : " readonly"}></label>
            <label class="form-field"><span>Email address</span><input name="email" type="email" value="${escapeHtml(email)}" required${canEditProfile ? "" : " readonly"}></label>
            <label class="form-field"><span>Job title</span><input name="title" value="${escapeHtml(title)}"${canEditProfile ? "" : " readonly"}></label>
            <label class="form-field"><span>Phone number</span><input name="phone" value="${escapeHtml(phone)}" placeholder="+63"${canEditProfile ? "" : " readonly"}></label>
          </div>
          ${canEditProfile ? `
            <div class="profile-divider"></div>
            <div class="panel-heading"><div><h2>Password</h2><p class="muted">${isLiveMode ? "Change your Supabase account password" : "Change your local demo password"}</p></div></div>
            <div class="form-grid">
              <label class="form-field"><span>Current password</span><input name="currentPassword" type="password"></label>
              <label class="form-field"><span>New password</span><input name="newPassword" type="password"></label>
            </div>
          ` : ""}
          ${canEditProfile ? `
            <div class="form-actions">
              <button class="button secondary-button" id="profile-reset" type="button">Reset</button>
              <button class="button" type="submit">Save changes</button>
            </div>
          ` : ""}
        </form>
      </section>
    `;
  }

  function initials(name) {
    return name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  }

  async function hashDemoAdminPassword(password) {
    if (!window.crypto?.subtle) throw new Error("Secure password storage is unavailable in this browser.");
    const saltBytes = window.crypto.getRandomValues(new Uint8Array(16));
    const iterations = 210000;
    const keyMaterial = await window.crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const derivedBits = await window.crypto.subtle.deriveBits({
      name: "PBKDF2",
      hash: "SHA-256",
      salt: saltBytes,
      iterations
    }, keyMaterial, 256);
    const toHex = (bytes) => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return {
      algorithm: "PBKDF2",
      iterations,
      salt: toHex(saltBytes),
      hash: toHex(new Uint8Array(derivedBits))
    };
  }

  async function verifyDemoAdminPassword(password) {
    const stored = JSON.parse(localStorage.getItem("loctiv-demo-admin-password") || "null");
    if (!stored) return password === "Demo@2026!";
    if (!window.crypto?.subtle
      || stored.algorithm !== "PBKDF2"
      || !Number.isInteger(stored.iterations)
      || !/^[a-f\d]{32}$/i.test(stored.salt)
      || !/^[a-f\d]{64}$/i.test(stored.hash)) {
      throw new Error("Saved administrator demo password data is invalid.");
    }
    const salt = new Uint8Array(stored.salt.match(/.{2}/g).map((part) => Number.parseInt(part, 16)));
    const keyMaterial = await window.crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const derivedBits = await window.crypto.subtle.deriveBits({
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: stored.iterations
    }, keyMaterial, 256);
    const passwordHash = Array.from(new Uint8Array(derivedBits), (byte) => byte.toString(16).padStart(2, "0")).join("");
    return passwordHash === stored.hash;
  }

  function bindProfileActions() {
    const isLiveMode = window.LOCTIV_SUPABASE?.isConfigured() === true;
    const canEditProfile = canEditOwnProfile();
    const liveUser = isLiveMode ? window.LOCTIV_SUPABASE.storedSession()?.user : null;
    const liveMetadata = liveUser?.user_metadata || {};
    const liveProfile = isLiveMode ? authenticatedProfile : null;
    const storedProfile = isLiveMode ? {} : JSON.parse(localStorage.getItem("loctiv-profile") || "{}");
    const profileName = isLiveMode
      ? liveProfile?.full_name || liveMetadata.full_name || liveMetadata.name || liveUser?.email || "Account"
      : storedProfile.name;
    const profileRole = isLiveMode
      ? ({ administrator: "Administrator", it_staff: "IT Staff", employee: "Employee" }[liveProfile?.role] || "Unknown role")
      : storedProfile.role || "Administrator";
    const profileAvatar = isLiveMode ? liveMetadata.avatar_url : storedProfile.avatar;
    if (profileName) {
      document.querySelector(".profile-copy strong").textContent = profileName;
    }
    if (profileAvatar) {
      document.querySelectorAll(".topbar .avatar").forEach((avatar) => {
        avatar.innerHTML = `<img src="${escapeHtml(profileAvatar)}" alt="">`;
      });
    } else if (isLiveMode && profileName) {
      document.querySelectorAll(".topbar .avatar").forEach((avatar) => {
        avatar.textContent = initials(profileName);
      });
    }
    document.querySelectorAll(".profile-copy small").forEach((label) => {
      label.textContent = profileRole;
    });

    const profileSettings = document.querySelector("#profile-settings");
    if (profileSettings) {
      profileSettings.onclick = () => {
        location.hash = "profile";
        document.querySelector("#profile-dropdown").hidden = true;
      };
    }

    const avatarInput = document.querySelector("#profile-avatar-input");
    if (avatarInput) {
      avatarInput.addEventListener("change", () => {
        if (!canEditProfile) return;
        const file = avatarInput.files[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
          showAppAlert("Please choose an image smaller than 2 MB.");
          avatarInput.value = "";
          return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
          let avatarUrl = reader.result;
          try {
            if (isLiveMode) {
              const session = await window.LOCTIV_SUPABASE.getSession();
              if (!session) throw new Error("Sign in again before changing your avatar.");
              await window.LOCTIV_SUPABASE.uploadStorageObject("profile-avatars", `${session.user.id}/avatar`, file, session, true);
              avatarUrl = `${window.LOCTIV_SUPABASE.getPublicStorageUrl("profile-avatars", `${session.user.id}/avatar`)}?updated=${Date.now()}`;
              await window.LOCTIV_SUPABASE.updateAuthUser({
                data: { ...session.user.user_metadata, avatar_url: avatarUrl }
              }, session);
            }
            if (window.LOCTIV_SUPABASE.isConfigured() || sessionStorage.getItem("loctiv-demo-session") === "administrator") {
              await window.LOCTIV_ACTIVITY_LOG.record("Changed profile avatar", "System Settings");
            }
          } catch (error) {
            showAppAlert(profileUpdateErrorMessage(error));
            return;
          }
          if (!isLiveMode) {
            const profile = JSON.parse(localStorage.getItem("loctiv-profile") || "{}");
            profile.avatar = avatarUrl;
            localStorage.setItem("loctiv-profile", JSON.stringify(profile));
          }
          const preview = document.querySelector("#profile-avatar-preview");
          preview.classList.add("has-image");
          preview.innerHTML = `<img src="${escapeHtml(avatarUrl)}" alt="Profile avatar">`;
          document.querySelectorAll(".avatar").forEach((avatar) => {
            avatar.innerHTML = `<img src="${escapeHtml(avatarUrl)}" alt="">`;
          });
          showActionFeedback("Profile avatar updated.");
        };
        reader.readAsDataURL(file);
      });
    }

    const profileForm = document.querySelector("#profile-form");
    if (profileForm) {
      profileForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        let emailChangePending = false;
        if (!canEditProfile) {
          showAppAlert("Your account does not have permission to edit its profile.");
          return;
        }
        const data = new FormData(profileForm);
        const profile = isLiveMode ? null : JSON.parse(localStorage.getItem("loctiv-profile") || "{}");
        const currentPassword = String(data.get("currentPassword") || "");
        const newPassword = String(data.get("newPassword") || "");
        if ((currentPassword || newPassword) && (!currentPassword || !newPassword)) {
          showAppAlert("Enter both the current password and new password.");
          return;
        }
        if (newPassword) {
          if (newPassword.length < 8) {
            showAppAlert("The new password must be at least 8 characters.");
            return;
          }
          if (isLocalAdministratorDemo()) {
            try {
              const matches = await verifyDemoAdminPassword(currentPassword);
              if (!matches) {
                showAppAlert("The current password is incorrect.");
                return;
              }
              localStorage.setItem("loctiv-demo-admin-password", JSON.stringify(await hashDemoAdminPassword(newPassword)));
            } catch (error) {
              showAppAlert(error.message || "Unable to change the demo administrator password.");
              return;
            }
          }
        }
        if (window.LOCTIV_SUPABASE.isConfigured()) {
          try {
            const session = await window.LOCTIV_SUPABASE.getSession();
            if (!session) throw new Error("Sign in again before updating your profile.");
            const name = String(data.get("name") || "").trim();
            const email = String(data.get("email") || "").trim();
            const title = String(data.get("title") || "").trim();
            const phone = String(data.get("phone") || "").trim();
            if (!name || !email) throw new Error("Name and email are required.");

            const authUpdates = {};
            const currentEmail = session.user.email || authenticatedProfile?.email || "";
            const emailChanged = email.toLowerCase() !== currentEmail.toLowerCase();
            if (emailChanged) authUpdates.email = email;
            if (newPassword) authUpdates.password = newPassword;
            const existingMetadata = session.user.user_metadata || {};
            const updatedMetadata = {
              ...existingMetadata,
              full_name: name,
              title,
              phone
            };
            const metadataChanged = ["full_name", "title", "phone"].some((key) =>
              String(existingMetadata[key] || "") !== updatedMetadata[key]
            );
            if (metadataChanged) authUpdates.data = updatedMetadata;
            if (Object.keys(authUpdates).length) {
              const authResult = await window.LOCTIV_SUPABASE.updateAuthUser(authUpdates, session);
              const authUser = authResult.user || authResult;
              const confirmedEmail = authUser.email
                || window.LOCTIV_SUPABASE.storedSession()?.user?.email
                || currentEmail;
              emailChangePending = emailChanged && confirmedEmail.toLowerCase() !== email.toLowerCase();
            }

            const updatedProfiles = await window.LOCTIV_SUPABASE.update("profiles", {
              id: `eq.${session.user.id}`
            }, {
              full_name: name,
              phone
            }, session);
            if (!updatedProfiles[0]?.id) {
              throw new Error("Supabase did not confirm the profile update.");
            }
            authenticatedProfile = updatedProfiles[0];
          } catch (error) {
            showAppAlert(profileUpdateErrorMessage(error));
            return;
          }
        }
        if (window.LOCTIV_SUPABASE.isConfigured() || sessionStorage.getItem("loctiv-demo-session") === "administrator") {
          try {
            await window.LOCTIV_ACTIVITY_LOG.record("Updated profile", "System Settings");
          } catch (error) {
            showAppAlert(error.message || "Unable to record the profile change.");
            return;
          }
        }
        if (!isLiveMode) {
          profile.name = data.get("name");
          profile.email = data.get("email");
          profile.title = data.get("title");
          profile.phone = data.get("phone");
          profile.role = "Administrator";
          localStorage.setItem("loctiv-profile", JSON.stringify(profile));
        }
        profileEmailChangeNotice = emailChangePending
          ? "Confirm the email change using the link sent to your new address. Until confirmed, your current email remains active for sign-in."
          : "";
        location.hash = "profile";
        render();
        showActionFeedback("Profile updated.");
        document.querySelector(".topbar").animate(
          [{ boxShadow: "0 0 0 rgba(37,99,235,0)" }, { boxShadow: "0 0 24px rgba(37,99,235,.18)" }, { boxShadow: "0 0 0 rgba(37,99,235,0)" }],
          { duration: 700 }
        );
      });

      const resetButton = document.querySelector("#profile-reset");
      resetButton.addEventListener("click", () => {
        profileForm.reset();
        showActionFeedback("Profile changes reset.");
      });
    }
  }

  function initializeScheduleHistory() {
    const form = document.querySelector("#schedule-history-filters");
    const employeeFilter = document.querySelector("#schedule-history-employee");
    const dateFrom = document.querySelector("#schedule-history-date-from");
    const dateTo = document.querySelector("#schedule-history-date-to");
    const status = document.querySelector("#schedule-history-status");
    const tableBody = document.querySelector("#schedule-history-body");
    const paginationSummary = document.querySelector("#schedule-history-pagination-summary");
    const previousButton = document.querySelector("#schedule-history-prev");
    const nextButton = document.querySelector("#schedule-history-next");
    const pageButtons = document.querySelector("#schedule-history-page-buttons");
    const pageSizeTrigger = document.querySelector("#schedule-history-page-size-trigger");
    const pageSizeLabel = document.querySelector("#schedule-history-page-size-label");
    const pageSizeMenu = document.querySelector("#schedule-history-page-size-menu");
    const pageSizeOptions = [...pageSizeMenu.querySelectorAll("[data-page-size]")];
    const exportButton = document.querySelector("#schedule-history-export");
    let pageSize = activeDashboardDefaults.rows_per_page;
    let offset = 0;
    let total = 0;
    let currentRecords = [];
    let employeeNames = new Map();
    let scheduleNames = new Map();
    let requestId = 0;
    let loading = false;
    let lookupsLoaded = false;

    const filters = (limit = pageSize, pageOffset = offset) => ({
      p_search: employeeFilter.value || null,
      p_module: "Schedules",
      p_tab: "Shift Schedule",
      p_action: null,
      p_role: null,
      p_status: null,
      p_date_from: dateFrom.value || null,
      p_date_to: dateTo.value || null,
      p_sort: "newest",
      p_limit: limit,
      p_offset: pageOffset
    });

    const loadLookups = async () => {
      if (lookupsLoaded) return;
      let employees;
      let schedules;
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        employees = readDemoEmployees();
        schedules = getDemoScheduleTemplates();
      } else {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in with an administrator account to view schedule history.");
        employees = await window.LOCTIV_SUPABASE.query("employees", {
          select: "id,profile_id,employee_number",
          order: "employee_number.asc"
        }, session);
        const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
        const profiles = profileIds.length
          ? await window.LOCTIV_SUPABASE.query("profiles", {
            select: "id,full_name,email",
            id: `in.(${profileIds.join(",")})`
          }, session)
          : [];
        const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
        employees = employees.map((employee) => ({
          ...employee,
          name: profilesById.get(employee.profile_id)?.full_name
            || profilesById.get(employee.profile_id)?.email
            || employee.employee_number
            || "Unnamed employee"
        }));
        schedules = await window.LOCTIV_SUPABASE.query("schedules", {
          select: "id,name",
          order: "name.asc"
        }, session);
      }

      employeeNames = new Map(employees.map((employee) => [
        employee.id,
        employee.employee_number
          ? `${employee.name || employee.full_name || employee.employee_number} (${employee.employee_number})`
          : employee.name || employee.full_name || "Unnamed employee"
      ]));
      scheduleNames = new Map(schedules.map((schedule) => [schedule.id, schedule.name]));
      employeeFilter.replaceChildren(new Option("All employees", ""));
      employees.forEach((employee) => employeeFilter.add(new Option(
        employeeNames.get(employee.id),
        employee.id
      )));
      addEmployeeSelectSearch(employeeFilter);
      lookupsLoaded = true;
    };

    const formatDateRange = (start, end) => {
      if (!start) return "—";
      return end && end !== start ? `${start} – ${end}` : start;
    };

    const weekdayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
    const formatRule = (values) => {
      if (!values || !Object.keys(values).length) return "—";
      const scheduleName = scheduleNames.get(values.schedule_id) || "Schedule template";
      const shift = values.enabled
        ? `${values.start_time?.slice(0, 5) || "--:--"}–${values.end_time?.slice(0, 5) || "--:--"}${values.overnight ? " (overnight)" : ""}`
        : "Day off";
      const lunch = values.lunch_start && values.lunch_end
        ? `; break ${values.lunch_start.slice(0, 5)}–${values.lunch_end.slice(0, 5)}`
        : "";
      return `${scheduleName}: ${shift}${lunch}`;
    };

    const historyRecord = (record) => {
      const oldValues = safeAuditJson(record.old_values);
      const newValues = safeAuditJson(record.new_values);
      const isTemplateChange = record.module === "Schedule Templates"
        || ["schedules", "daily_schedule_rules"].includes(record.entity_type);
      const employeeId = newValues.employee_id || oldValues.employee_id;
      const oldScheduleId = oldValues.template_schedule_id || oldValues.schedule_id;
      const newScheduleId = newValues.template_schedule_id || newValues.schedule_id;
      const actionLabel = ({
        CREATE: "Created",
        ASSIGN: "Assigned",
        UNASSIGN: "Unassigned",
        UPDATE: "Changed",
        DELETE: "Deleted"
      })[record.action] || record.action || "Changed";
      if (isTemplateChange && record.entity_type === "daily_schedule_rules") {
        const weekday = newValues.weekday ?? oldValues.weekday;
        const templateName = scheduleNames.get(newValues.schedule_id || oldValues.schedule_id) || "Schedule template";
        return {
          created_at: record.created_at || "",
          employee: templateName,
          schedule_date: weekdayNames[Number(weekday)] || "—",
          previous_schedule: formatRule(oldValues),
          new_schedule: formatRule(newValues),
          change: `${actionLabel} weekday rule`,
          changed_by: record.actor_name || "System",
          remark: record.description || ""
        };
      }
      if (isTemplateChange && (record.entity_type === "schedules" || newValues.name || oldValues.name)) {
        const templateName = newValues.name || oldValues.name || "Schedule template";
        const templateState = (values) => values?.name
          ? `${values.name}${values.status ? ` (${values.status})` : ""}`
          : "—";
        return {
          created_at: record.created_at || "",
          employee: "Schedule template",
          schedule_date: "—",
          previous_schedule: templateState(oldValues),
          new_schedule: templateState(newValues),
          change: `${actionLabel} template`,
          changed_by: record.actor_name || "System",
          remark: record.description || templateName
        };
      }
      return {
        created_at: record.created_at || "",
        employee: employeeNames.get(employeeId) || (employeeId ? "Unknown employee" : "Multiple employees"),
        schedule_date: formatDateRange(
          newValues.schedule_date || oldValues.schedule_date || newValues.start_date,
          newValues.end_date
        ),
        previous_schedule: oldScheduleId
          ? scheduleNames.get(oldScheduleId) || "Unknown schedule"
          : oldValues.template_schedule_id === null ? "No schedule" : "—",
        new_schedule: newScheduleId
          ? scheduleNames.get(newScheduleId) || "Unknown schedule"
          : newValues.template_schedule_id === null ? "No schedule" : "—",
        change: actionLabel,
        changed_by: record.actor_name || "System",
        remark: newValues.remark || oldValues.remark || record.metadata?.remark || record.description || ""
      };
    };

    const renderRows = (records) => {
      currentRecords = records.map(historyRecord);
      tableBody.innerHTML = currentRecords.length
        ? currentRecords.map((record) => `
          <tr>
            <td><time datetime="${escapeHtml(record.created_at)}">${escapeHtml(formatAuditDate(record.created_at))}</time></td>
            <td>${escapeHtml(record.employee)}</td>
            <td>${escapeHtml(record.schedule_date)}</td>
            <td>${escapeHtml(record.previous_schedule)}</td>
            <td>${escapeHtml(record.new_schedule)}</td>
            <td>${escapeHtml(record.change)}</td>
            <td>${escapeHtml(record.changed_by)}</td>
            <td class="audit-description-cell">${escapeHtml(record.remark)}</td>
          </tr>
        `).join("")
        : '<tr><td colspan="8" class="audit-empty-cell">No schedule changes match the selected filters.</td></tr>';
      const first = total ? offset + 1 : 0;
      const last = Math.min(offset + currentRecords.length, total);
      const currentPage = Math.floor(offset / pageSize) + 1;
      const pageCount = Math.max(1, Math.ceil(total / pageSize));
      paginationSummary.textContent = `Showing ${first}–${last} of ${total.toLocaleString()} schedule changes`;
      pageButtons.innerHTML = paginationPageItems(pageCount, currentPage, "audit-page-number");
      previousButton.disabled = loading || offset === 0;
      nextButton.disabled = loading || offset + pageSize >= total;
      pageButtons.querySelectorAll("button").forEach((button) => {
        button.disabled = loading;
      });
    };

    const loadPage = async () => {
      const currentRequestId = ++requestId;
      loading = true;
      previousButton.disabled = true;
      nextButton.disabled = true;
      pageButtons.querySelectorAll("button").forEach((button) => {
        button.disabled = true;
      });
      exportButton.disabled = true;
      status.classList.remove("is-error");
      status.textContent = "Loading schedule history…";
      try {
        await loadLookups();
        const result = await window.LOCTIV_ACTIVITY_LOG.searchRecords(filters());
        if (currentRequestId !== requestId) return;
        total = Number(result.total) || 0;
        renderRows(result.records || []);
        status.textContent = total
          ? `${total.toLocaleString()} historical schedule change${total === 1 ? "" : "s"}`
          : "No schedule changes have been recorded for these filters.";
      } catch (error) {
        if (currentRequestId !== requestId) return;
        total = 0;
        renderRows([]);
        status.textContent = error.message || "Unable to load schedule history.";
        status.classList.add("is-error");
      } finally {
        if (currentRequestId === requestId) {
          loading = false;
          previousButton.disabled = offset === 0;
          nextButton.disabled = offset + pageSize >= total;
          exportButton.disabled = false;
        }
      }
    };

    const exportHistory = async () => {
      exportButton.disabled = true;
      status.classList.remove("is-error");
      status.textContent = "Preparing schedule history export…";
      try {
        await loadLookups();
        const exportRows = [];
        let exportOffset = 0;
        let exportTotal = 0;
        do {
          const result = await window.LOCTIV_ACTIVITY_LOG.searchRecords(filters(100, exportOffset));
          exportTotal = Number(result.total) || 0;
          exportRows.push(...(result.records || []));
          exportOffset += 100;
        } while (exportOffset < exportTotal);
        const records = exportRows.map(historyRecord);
        const columns = [
          ["created_at", "Changed At"],
          ["employee", "Employee"],
          ["schedule_date", "Schedule Date"],
          ["previous_schedule", "Previous Schedule"],
          ["new_schedule", "New Schedule"],
          ["change", "Change"],
          ["changed_by", "Changed By"],
          ["remark", "Remark"]
        ];
        if (!records.length) {
          status.textContent = "No schedule history records match the selected filters.";
          return;
        }
        const filename = `loctiv-schedule-history-${new Date().toISOString().slice(0, 10)}.xlsx`;
        if (!window.LOCTIV_ACTIVITY_LOG.downloadRecordsXlsx(records, filename, columns)) {
          status.textContent = "No schedule history records match the selected filters.";
          return;
        }
        await window.LOCTIV_ACTIVITY_LOG.record("Exported schedule history", "Report Exports", {
          format: "xlsx",
          record_count: records.length
        });
        status.textContent = `Exported ${records.length.toLocaleString()} schedule history record${records.length === 1 ? "" : "s"}.`;
        showActionFeedback("Schedule history exported.");
      } catch (error) {
        status.textContent = error.message || "Unable to export schedule history.";
        status.classList.add("is-error");
      } finally {
        exportButton.disabled = false;
      }
    };

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (dateFrom.value && dateTo.value && dateTo.value < dateFrom.value) {
        status.textContent = "End date must be on or after start date.";
        status.classList.add("is-error");
        return;
      }
      offset = 0;
      loadPage();
    });
    form.querySelectorAll("select, input[type=date]").forEach((input) => {
      input.addEventListener("change", () => {
        if (dateFrom.value && dateTo.value && dateTo.value < dateFrom.value) {
          status.textContent = "End date must be on or after start date.";
          status.classList.add("is-error");
          return;
        }
        offset = 0;
        loadPage();
      });
    });
    previousButton.addEventListener("click", () => {
      if (loading || offset === 0) return;
      offset = Math.max(0, offset - pageSize);
      loadPage();
    });
    nextButton.addEventListener("click", () => {
      if (loading || offset + pageSize >= total) return;
      offset += pageSize;
      loadPage();
    });
    pageButtons.addEventListener("click", (event) => {
      const button = event.target.closest("[data-page-number]");
      if (!button || loading) return;
      const selectedPage = Number(button.dataset.pageNumber);
      if (!Number.isInteger(selectedPage)) return;
      const nextOffset = (selectedPage - 1) * pageSize;
      if (nextOffset === offset) return;
      offset = nextOffset;
      loadPage();
    });
    pageSizeTrigger.addEventListener("click", () => {
      if (loading) return;
      const isExpanded = pageSizeTrigger.getAttribute("aria-expanded") === "true";
      pageSizeMenu.hidden = isExpanded;
      pageSizeTrigger.setAttribute("aria-expanded", String(!isExpanded));
    });
    pageSizeMenu.addEventListener("click", (event) => {
      const option = event.target.closest("[data-page-size]");
      if (!option || loading) return;
      const selectedPageSize = Number(option.dataset.pageSize);
      if (![10, 25, 50].includes(selectedPageSize)) return;
      pageSize = selectedPageSize;
      pageSizeLabel.textContent = String(pageSize);
      pageSizeTrigger.setAttribute("aria-label", `Rows per page: ${pageSize}`);
      pageSizeOptions.forEach((pageSizeOption) => {
        pageSizeOption.setAttribute("aria-checked", String(pageSizeOption === option));
      });
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
      offset = 0;
      loadPage();
    });
    document.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest(".schedule-history-page-size")) return;
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
    });
    pageSizeTrigger.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      pageSizeMenu.hidden = true;
      pageSizeTrigger.setAttribute("aria-expanded", "false");
    });
    exportButton.addEventListener("click", exportHistory);
    loadPage();
  }

  let laptopInventoryRows = [];
  let laptopInventoryPagination = null;
  let laptopLifecyclePermissions = {
    archive: false,
    unarchive: false,
    delete_permanently: false
  };

  function renderLaptopInventoryRows() {
    const body = document.querySelector("#laptop-inventory-body");
    const search = document.querySelector("#device-inventory-search");
    const typeFilter = document.querySelector("#device-inventory-type");
    const availabilityFilter = document.querySelector("#device-inventory-availability");
    if (!body || !laptopInventoryPagination || !search || !typeFilter || !availabilityFilter) return;

    const query = search.value.trim().toLowerCase();
    const filteredRows = laptopInventoryRows.filter((device) => {
      const deviceType = ["pc", "desktop"].includes(String(device.device_type).toLowerCase()) ? "desktop" : "laptop";
      const availability = String(device.availability || "available").toLowerCase();
      const searchableText = [device.asset_id, device.brand, device.model, device.serial_number].join(" ").toLowerCase();
      return (!query || searchableText.includes(query))
        && (!typeFilter.value || deviceType === typeFilter.value)
        && (availabilityFilter.value === "archived"
          ? Boolean(device.archived_at)
          : !availabilityFilter.value
            || !device.archived_at && availability === availabilityFilter.value);
    });
    const typeIcon = (type) => ["pc", "desktop"].includes(String(type).toLowerCase())
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4M8 8h8"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="12" rx="1"/><path d="M2 20h20l-2-4H4z"/></svg>';
    const settingsIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"></path><path d="m19.4 13.5 1.1.85-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.45.84l-.2 1.4h-2.2l-.2-1.4a7.8 7.8 0 0 1-1.45-.84l-1.3.5-1.1-1.9 1.1-.85a7.4 7.4 0 0 1 0-1.68l-1.1-.85 1.1-1.9 1.3.5a7.8 7.8 0 0 1 1.45-.84l.2-1.4h2.2l.2 1.4a7.8 7.8 0 0 1 1.45.84l1.3-.5 1.1 1.9-1.1.85a7.4 7.4 0 0 1 0 1.68Z" transform="translate(-1.5 -1.5)"></path></svg>';

    const rowHtml = filteredRows.map((device) => {
      const deviceType = ["pc", "desktop"].includes(String(device.device_type).toLowerCase()) ? "Desktop" : "Laptop";
      const availability = String(device.availability || "available").toLowerCase();
      const isArchived = Boolean(device.archived_at);
      const availabilityLabel = isArchived ? "Archived" : availability.charAt(0).toUpperCase() + availability.slice(1);
      const hasHistory = device.has_assignment_history
        || device.has_registration_history
        || device.has_dependent_records;
      const deviceAction = isArchived ? "unarchive" : hasHistory ? "archive" : "delete";
      const hasActionPermission = isArchived
        ? laptopLifecyclePermissions.unarchive
        : hasHistory ? laptopLifecyclePermissions.archive : laptopLifecyclePermissions.delete_permanently;
      const canManage = hasActionPermission
        && !device.has_active_assignment
        && (isArchived || availability === "available");
      const actionLabel = isArchived ? "Unarchive" : hasHistory ? "Archive" : "Delete Permanently";
      const actionTitle = canManage
        ? isArchived ? "Restore laptop to Available" : hasHistory ? "Archive device and retain history" : "Permanently delete device"
        : device.has_active_assignment ? "End the active assignment before changing this device" : "This role cannot perform this action";
      const lifecycleButton = hasActionPermission
        ? `<button type="button" data-device-action="${deviceAction}" data-device-id="${escapeHtml(device.id)}"${canManage ? "" : " disabled"} title="${escapeHtml(actionTitle)}"><span>${actionLabel}</span></button>`
        : "";
      const canViewDevice = hasSystemPermission("devices.view");
      const canEditDevice = hasSystemPermission("devices.edit");
      const actionMenu = canViewDevice || canEditDevice || lifecycleButton
        ? `<details class="device-inventory-actions">
          <summary aria-label="Actions for ${escapeHtml(device.asset_id)}" title="Actions">${settingsIcon}</summary>
          <div class="device-inventory-action-menu" role="group" aria-label="Actions for ${escapeHtml(device.asset_id)}">
            ${canViewDevice ? `<button type="button" data-device-action="view" data-device-id="${escapeHtml(device.id)}"><span>View</span></button>` : ""}
            ${!isArchived && canEditDevice ? `<button type="button" data-device-action="edit" data-device-id="${escapeHtml(device.id)}"><span>Edit</span></button>` : ""}
            ${lifecycleButton}
          </div>
        </details>`
        : "—";
      return `<tr data-record-id="${escapeHtml(device.id)}" data-record-alias="${escapeHtml(device.device_id || "")}">
        <td><strong>${escapeHtml(device.asset_id || "—")}</strong></td>
        <td><span class="device-inventory-type">${typeIcon(device.device_type)}${deviceType}</span></td>
        <td>${escapeHtml([device.brand, device.model].filter(Boolean).join(" ") || device.name || "—")}</td>
        <td>${escapeHtml(device.specifications || "—")}</td>
        <td>${escapeHtml(device.serial_number || "—")}</td>
        <td><span class="device-inventory-availability is-${isArchived ? "archived" : escapeHtml(availability)}"><i aria-hidden="true"></i>${escapeHtml(availabilityLabel)}</span></td>
        <td>${escapeHtml(device.assigned_employee || "—")}</td>
        <td>${escapeHtml(device.device_id || "—")}</td>
        <td>${actionMenu}</td>
      </tr>`;
    });
    laptopInventoryPagination.setRows(rowHtml, '<tr><td class="device-inventory-empty" colspan="9">No devices match these filters.</td></tr>');
    registerRecordNavigationHandler("devices", (recordId) => {
      search.value = "";
      typeFilter.value = "";
      availabilityFilter.value = "";
      renderLaptopInventoryRows();
      return laptopInventoryPagination.revealRecord(recordId);
    });
  }

  async function loadLaptopInventory() {
    const body = document.querySelector("#laptop-inventory-body");
    const message = document.querySelector("#laptop-inventory-message");
    const inventoryRoot = body?.closest(".device-registration-admin");
    if (!body || !message || !inventoryRoot) return;
    laptopLifecyclePermissions = { archive: false, unarchive: false, delete_permanently: false };
    message.classList.remove("is-error");
    message.textContent = "Loading device inventory…";
    renderLaptopInventoryRows();
    if (isLocalAdministratorDemo()) {
      try {
        const devices = readDemoDevices();
        laptopLifecyclePermissions = { archive: true, unarchive: true, delete_permanently: true };
        const assignments = readDemoDeviceAssignments();
        const registrationRequests = readDemoDeviceRegistrationRequests();
        const employeesById = new Map(readDemoEmployees().map((employee) => [employee.id, employee]));
        const assignmentsByDevice = new Map();
        assignments.forEach((assignment) => {
          if (!assignmentsByDevice.has(assignment.device_id)) assignmentsByDevice.set(assignment.device_id, []);
          assignmentsByDevice.get(assignment.device_id).push(assignment);
        });
        laptopInventoryRows = devices.map((device) => {
          const deviceAssignments = assignmentsByDevice.get(device.id) || [];
          const activeAssignment = deviceAssignments.find((item) => item.status === "active");
          const hasRegistrationHistory = registrationRequests.some((request) =>
            request.device_record_id === device.id || (device.device_id && request.device_id === device.device_id)
          );
          const hasAssignmentHistory = deviceAssignments.length > 0;
          return {
            ...device,
            availability: activeAssignment ? "assigned" : device.availability || "available",
            assigned_employee: employeesById.get(activeAssignment?.employee_id)?.name || "",
            has_active_assignment: Boolean(activeAssignment),
            has_assignment_history: hasAssignmentHistory,
            has_registration_history: hasRegistrationHistory,
            has_dependent_records: hasAssignmentHistory || hasRegistrationHistory
          };
        });
        renderLaptopInventoryRows();
        message.textContent = laptopInventoryRows.length
          ? `${laptopInventoryRows.length} local demo device${laptopInventoryRows.length === 1 ? "" : "s"}.`
          : "No devices registered yet.";
      } catch (error) {
        message.textContent = error.message || "Unable to load the local demo inventory.";
        message.classList.add("is-error");
      }
      return;
    }
    try {
      const session = await withTimeout(
        window.LOCTIV_SUPABASE.getSession(),
        "Loading the current session timed out. Check your connection and try again."
      );
      if (!session) throw new Error("Sign in with an administrator account to load laptop inventory.");
      const [devices, assignments, employees, lifecycleStates, permissions] = await withTimeout(Promise.all([
        window.LOCTIV_SUPABASE.query("devices", {
          select: "id,name,model,brand,specifications,asset_id,device_type,serial_number,device_id,availability,archived_at",
          order: "asset_id.asc"
        }, session),
        window.LOCTIV_SUPABASE.query("employee_device_assignments", {
          select: "device_id,employee_id,status",
        }, session),
        window.LOCTIV_SUPABASE.query("employees", { select: "id,profile_id,employee_number" }, session),
        window.LOCTIV_SUPABASE.rpc("get_device_inventory_actionability", {}, session),
        window.LOCTIV_SUPABASE.rpc("get_my_laptop_lifecycle_permissions", {}, session)
      ]), "Loading device inventory timed out. Check your connection and try again.");
      const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
      const profiles = profileIds.length ? await withTimeout(window.LOCTIV_SUPABASE.query("profiles", {
        select: "id,full_name,email",
        id: `in.(${profileIds.join(",")})`
      }, session), "Loading employee details timed out. Check your connection and try again.") : [];
      const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
      const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
      if (!Array.isArray(lifecycleStates)) {
        throw new Error("Supabase returned unexpected laptop lifecycle data.");
      }
      if (!permissions || typeof permissions !== "object") {
        throw new Error("Supabase returned unexpected laptop permissions.");
      }
      laptopLifecyclePermissions = {
        archive: permissions.archive === true,
        unarchive: permissions.unarchive === true,
        delete_permanently: permissions.delete_permanently === true
      };
      const lifecycleByDeviceId = new Map(lifecycleStates.map((state) => [state.device_record_id, state]));
      laptopInventoryRows = devices.map((device) => {
        const activeAssignment = assignments.find((item) => item.device_id === device.id && item.status === "active");
        const employee = employeesById.get(activeAssignment?.employee_id);
        const profile = profilesById.get(employee?.profile_id);
        const lifecycle = lifecycleByDeviceId.get(device.id);
        if (!device.archived_at && !lifecycle) throw new Error("Laptop lifecycle status is missing; refresh the inventory.");
        return {
          ...device,
          availability: activeAssignment ? "assigned" : device.availability || "available",
          assigned_employee: profile?.full_name || profile?.email || employee?.employee_number || "",
          has_active_assignment: Boolean(activeAssignment) || lifecycle?.has_active_assignment || false,
          has_assignment_history: lifecycle?.has_assignment_history || false,
          has_registration_history: lifecycle?.has_registration_history || false,
          has_dependent_records: lifecycle?.has_dependent_records || false
        };
      });
      renderLaptopInventoryRows();
      const activeDeviceCount = devices.filter((device) => !device.archived_at).length;
      message.textContent = activeDeviceCount ? `${activeDeviceCount} device${activeDeviceCount === 1 ? "" : "s"} in inventory.` : "No devices registered yet.";
    } catch (error) {
      message.textContent = error.message || "Unable to load laptop inventory.";
      message.classList.add("is-error");
    }
  }

  function initializeLaptopRegistration() {
    const form = document.querySelector("#laptop-register-form");
    if (!form) return;
    const dialog = document.querySelector("#laptop-register-dialog");
    const body = document.querySelector("#laptop-inventory-body");
    const inventoryRoot = body?.closest(".device-registration-admin");
    const viewDialog = document.querySelector("#device-inventory-view-dialog");
    const message = document.querySelector("#laptop-register-message");
    const submit = document.querySelector("#laptop-register-submit");
    const title = document.querySelector("#laptop-register-title");
    const permanentDeviceIdInput = document.querySelector("#laptop-register-device-id");
    const assetIdInput = form.elements.namedItem("asset_id");
    const specificationsInput = form.elements.namedItem("specifications");
    const specificationsCount = form.querySelector(".device-form-character-count");
    laptopInventoryPagination = createTablePagination(body, "device", 9);

    specificationsInput.addEventListener("input", () => {
      specificationsCount.textContent = `${specificationsInput.value.length} / ${specificationsInput.maxLength}`;
    });

    const openEditor = (device = null) => {
      form.reset();
      specificationsCount.textContent = `0 / ${specificationsInput.maxLength}`;
      form.dataset.deviceId = device?.id || "";
      message.textContent = "";
      message.classList.remove("is-error", "is-success");
      title.textContent = device ? "Edit Device" : "Add Device";
      submit.textContent = device ? "Save Changes" : "Save Device";
      permanentDeviceIdInput.value = device?.device_id || "";
      assetIdInput.readOnly = Boolean(device);
      if (device) {
        ["asset_id", "brand", "model", "serial_number", "specifications", "device_type"].forEach((field) => {
          form.elements.namedItem(field).value = device[field] || "";
        });
      }
      dialog.showModal();
    };

    document.querySelector("#add-device-button").addEventListener("click", () => openEditor());
    dialog.querySelectorAll("[data-laptop-dialog-close]").forEach((button) => {
      button.addEventListener("click", () => dialog.close());
    });

    document.querySelectorAll("[data-device-view-close]").forEach((button) => {
      button.addEventListener("click", () => viewDialog.close());
    });

    const renderDeviceDetails = (device) => {
      document.querySelector("#device-inventory-view-title").textContent = device.asset_id || "Device details";
      document.querySelector("#device-inventory-view-summary").textContent = `${String(device.device_type || "laptop").toLowerCase() === "laptop" ? "Laptop" : "Desktop"} · ${device.availability || "available"}`;
      const fields = [
        ["Asset ID", device.asset_id],
        ["Type", ["pc", "desktop"].includes(String(device.device_type).toLowerCase()) ? "Desktop" : "Laptop"],
        ["Brand", device.brand],
        ["Model", device.model],
        ["Specifications", device.specifications],
        ["Serial Number", device.serial_number],
        ["Availability", device.availability],
        ["Assigned Employee", device.assigned_employee],
        ["Permanent Device ID", device.device_id]
      ];
      document.querySelector("#device-inventory-view-details").innerHTML = fields.map(([label, value]) =>
        `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || "—")}</dd></div>`
      ).join("");
      viewDialog.showModal();
    };

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      message.classList.remove("is-error", "is-success");
      const values = Object.fromEntries(new FormData(form));
      const existing = laptopInventoryRows.find((device) => device.id === form.dataset.deviceId);
      const duplicateAssetId = laptopInventoryRows.some((device) =>
        device.id !== existing?.id && String(device.asset_id || "").toLowerCase() === values.asset_id.trim().toLowerCase()
      );
      if (duplicateAssetId) {
        message.textContent = "That Asset ID is already in the inventory.";
        message.classList.add("is-error");
        return;
      }
      const payload = {
        name: `${values.brand.trim()} ${values.model.trim()}`,
        brand: values.brand.trim(),
        model: values.model.trim(),
        specifications: values.specifications.trim() || null,
        asset_id: values.asset_id.trim(),
        serial_number: values.serial_number.trim() || null,
        device_type: values.device_type
      };
      if (isLocalAdministratorDemo()) {
        try {
          const devices = readDemoDevices();
          if (existing) {
            const index = devices.findIndex((device) => device.id === existing.id);
            devices[index] = { ...devices[index], ...payload };
          } else {
            devices.push({ ...payload, availability: "available", id: `demo-device-${Date.now()}`, device_id: null });
          }
          writeDemoDevices(devices);
          form.reset();
          dialog.close();
          showActionFeedback(existing ? "Device updated." : "Device added to inventory.");
          loadLaptopInventory();
        } catch (error) {
          message.textContent = error.message || "Unable to add a device to the demo inventory.";
          message.classList.add("is-error");
        }
        return;
      }
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        message.textContent = "Connect Supabase before registering company inventory.";
        message.classList.add("is-error");
        return;
      }
      submit.disabled = true;
      message.textContent = existing ? "Saving device changes…" : "Adding device…";
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in with an administrator account to manage the device inventory.");
        if (existing) {
          await window.LOCTIV_SUPABASE.update("devices", { id: `eq.${existing.id}` }, payload, session);
        } else {
          await window.LOCTIV_SUPABASE.insert("devices", [payload], session);
        }
        form.reset();
        dialog.close();
        showActionFeedback(existing ? "Device updated." : "Device added to inventory.");
        loadLaptopInventory();
      } catch (error) {
        message.textContent = error.message || "Unable to save device changes.";
        message.classList.add("is-error");
      } finally {
        submit.disabled = false;
      }
    });

    body.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-device-action]");
      if (!button) return;
      const device = laptopInventoryRows.find((item) => item.id === button.dataset.deviceId);
      if (!device) return;
      const actionMenu = button.closest(".device-inventory-actions");
      if (button.dataset.deviceAction === "view") {
        actionMenu.open = false;
        renderDeviceDetails(device);
        return;
      }
      if (button.dataset.deviceAction === "edit") {
        actionMenu.open = false;
        openEditor(device);
        return;
      }
      const action = button.dataset.deviceAction;
      const hasHistory = device.has_assignment_history
        || device.has_registration_history
        || device.has_dependent_records;
      const isArchived = Boolean(device.archived_at);
      if (!["delete", "archive", "unarchive"].includes(action)
        || action === "delete" && (hasHistory || !laptopLifecyclePermissions.delete_permanently)
        || action === "archive" && (!hasHistory || !laptopLifecyclePermissions.archive)
        || action === "unarchive" && (!isArchived || !laptopLifecyclePermissions.unarchive)
        || device.has_active_assignment
        || !isArchived && String(device.availability || "available").toLowerCase() !== "available") return;
      const confirmationMessage = action === "archive"
        ? "Are you sure you want to archive this laptop?"
        : action === "unarchive"
          ? "Are you sure you want to restore this laptop to Available status?"
          : "This action is permanent. Are you sure you want to delete this laptop?";
      const confirmationLabel = action === "delete" ? "Delete" : action === "archive" ? "Archive" : "Restore";
      if (!await showAppConfirm(confirmationMessage, confirmationLabel)) return;
      actionMenu.open = false;
      button.disabled = true;
      let deletionCompleted = false;
      try {
        if (!window.LOCTIV_SUPABASE.isConfigured() && isLocalAdministratorDemo()) {
          const assignments = readDemoDeviceAssignments();
          const registrationRequests = readDemoDeviceRegistrationRequests();
          if (assignments.some((assignment) => assignment.device_id === device.id && assignment.status === "active")) {
            throw new Error("End the active assignment before changing this device.");
          }
          const devices = readDemoDevices();
          const targetDevice = devices.find((item) => item.id === device.id);
          if (!targetDevice) throw new Error("The device could not be found in local demo inventory.");
          if (action === "unarchive") {
            if (!targetDevice.archived_at) throw new Error("Only archived laptops can be restored.");
            targetDevice.archived_at = null;
            targetDevice.availability = "available";
            targetDevice.authorization_status = "revoked";
            targetDevice.device_credential_hash = null;
            targetDevice.installation_id = null;
            targetDevice.public_key = null;
            targetDevice.registration_date = null;
            writeDemoDevices(devices);
            await loadLaptopInventory();
            showActionFeedback("Laptop restored to Available.");
            return;
          }
          if (targetDevice.archived_at) throw new Error("Archived laptops cannot be changed with this action.");
          const hasAssignmentHistory = assignments.some((assignment) => assignment.device_id === device.id);
          const hasRegistrationHistory = registrationRequests.some((request) =>
            request.device_record_id === device.id || (targetDevice.device_id && request.device_id === targetDevice.device_id)
          );
          if (action === "delete") {
            if (hasAssignmentHistory || hasRegistrationHistory) {
              throw new Error("This laptop has historical records and must be archived instead.");
            }
            writeDemoDevices(devices.filter((item) => item.id !== device.id));
            deletionCompleted = true;
            await recordDemoAction(
              "DELETE",
              `Permanently deleted laptop ${targetDevice.asset_id || targetDevice.device_id || targetDevice.id}`,
              "Device Management",
              {
                record_id: targetDevice.id,
                old_values: targetDevice,
                new_values: { deletion_type: "permanent", operation_result: "success" }
              }
            );
          } else {
            if (!hasAssignmentHistory && !hasRegistrationHistory) {
              throw new Error("This laptop has no historical records and can be permanently deleted instead.");
            }
            const now = new Date().toISOString();
            registrationRequests.forEach((request) => {
              if ((request.device_record_id === targetDevice.id
                || (targetDevice.device_id && request.device_id === targetDevice.device_id))
                && ["active", "generated", "pending_verification"].includes(request.status)) {
                request.status = "terminated";
                request.resolved_at = now;
              }
            });
            targetDevice.archived_at = now;
            targetDevice.availability = "maintenance";
            endDemoDeviceRegistration(registrationRequests, targetDevice, null);
            writeDemoDevices(devices);
            writeDemoDeviceRegistrationRequests(registrationRequests);
          }
        } else {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in with an administrator account to manage devices.");
          await window.LOCTIV_SUPABASE.rpc(
            action === "archive"
              ? "archive_device_from_inventory"
              : action === "unarchive"
                ? "unarchive_device_from_inventory"
                : "delete_device_from_inventory",
            { p_device_id: device.id },
            session
          );
          if (action === "delete") deletionCompleted = true;
        }
        showActionFeedback(action === "archive"
          ? "Device archived. Historical records were retained."
          : action === "unarchive" ? "Laptop restored to Available." : "Device permanently deleted.");
        await loadLaptopInventory();
      } catch (error) {
        if (action === "delete" && !deletionCompleted) {
          await recordDeleteFailure(
            "Device Management",
            device.id,
            device.asset_id || device.device_id || device.id,
            error
          );
        }
        document.querySelector("#laptop-inventory-message").textContent = error.message || `Unable to ${action} this device.`;
        document.querySelector("#laptop-inventory-message").classList.add("is-error");
        button.disabled = false;
      }
    });

    inventoryRoot?.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest(".device-inventory-actions")) return;
      inventoryRoot.querySelectorAll(".device-inventory-actions[open]").forEach((menu) => {
        menu.open = false;
      });
    });

    [
      document.querySelector("#device-inventory-search"),
      document.querySelector("#device-inventory-type"),
      document.querySelector("#device-inventory-availability")
    ].forEach((control) => {
      control.addEventListener(control.matches("input") ? "input" : "change", () => {
        renderLaptopInventoryRows();
      });
    });
  }

  function deviceInfoValue(info, ...keys) {
    for (const key of keys) {
      const value = info?.[key];
      if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
    }
    return "";
  }

  function installedBrowserLabel(info) {
    let browser = deviceInfoValue(info, "browser", "browser_name");
    let browserVersion = deviceInfoValue(info, "browser_version", "browserVersion");
    if (!browser) {
      const userAgent = deviceInfoValue(info, "user_agent");
      const match = /(Edg|Edge|Firefox|Chrome)\/([\d.]+)/i.exec(userAgent);
      if (match) {
        browser = /^Edg|Edge$/i.test(match[1]) ? "Microsoft Edge"
          : /^Firefox$/i.test(match[1]) ? "Firefox"
            : "Chrome";
        browserVersion ||= match[2];
      }
    }
    return [browser, browserVersion].filter(Boolean).join(" ") || "Not Registered";
  }

  function assignmentBrowserKey(info) {
    let browser = deviceInfoValue(info, "browser", "browser_name").toLowerCase();
    if (!browser) {
      const userAgent = deviceInfoValue(info, "user_agent");
      if (/(Edg|Edge)\//i.test(userAgent)) browser = "edge";
      else if (/Firefox\//i.test(userAgent)) browser = "firefox";
      else if (/Chrome\//i.test(userAgent)) browser = "chrome";
      else if (/Safari\//i.test(userAgent)) browser = "safari";
    }
    if (!browser) return "not_registered";
    if (browser.includes("edge") || browser === "edg") return "edge";
    if (browser.includes("chrome") || browser === "chromium") return "chrome";
    if (browser.includes("firefox")) return "firefox";
    if (browser.includes("safari")) return "safari";
    return "other";
  }

  function installedPlatformMarkup(info) {
    const browser = deviceInfoValue(info, "browser", "browser_name");
    const browserVersion = deviceInfoValue(info, "browser_version", "browserVersion");
    const operatingSystem = deviceInfoValue(info, "operating_system", "os", "operatingSystem", "platform");
    const osVersion = deviceInfoValue(info, "os_version", "operating_system_version", "platform_version", "osVersion");
    if (!browser && !operatingSystem) return "<span>Not Registered</span>";
    const browserLabel = [browser, browserVersion].filter(Boolean).join(" ");
    const operatingSystemLabel = [operatingSystem, osVersion].filter(Boolean).join(" ");
    return `<span class="device-platform-labels"><span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="15" rx="2"/><path d="M3 8h18M7 6h.01M10 6h.01"/></svg>${escapeHtml(browserLabel || "Browser unavailable")}</span><span><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="1"/><path d="M8 21h8m-4-4v4"/></svg>${escapeHtml(operatingSystemLabel || "OS unavailable")}</span></span>`;
  }

  function initializeDeviceRegistrationRequests() {
    const body = document.querySelector("#device-registration-requests-body");
    if (!body) return;
    const message = document.querySelector("#device-registration-requests-message");
    const dialog = document.querySelector("#device-registration-detail-dialog");
    const dialogMessage = document.querySelector("#device-registration-dialog-message");
    const verifyButton = document.querySelector("#device-registration-verify");
    const rejectButton = document.querySelector("#device-registration-reject");
    const approveButton = document.querySelector("#device-registration-approve");
    let requests = [];
    let employees = [];
    let devices = [];
    let selectedRequest = null;
    const pagination = createTablePagination(body, "registration request", 6);
    const searchInput = document.querySelector("#registration-request-search");
    const statusFilter = document.querySelector("#registration-request-status");
    const refreshButton = document.querySelector("#refresh-device-registration-requests");
    const renderRequests = () => {
      const query = searchInput.value.trim().toLowerCase();
      const status = statusFilter.value;
      const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
      const devicesById = new Map(devices.map((device) => [device.id, device]));
      const filtered = requests.filter((request) => {
        const employee = employeesById.get(request.employee_id);
        const device = devicesById.get(request.device_record_id);
        const searchable = [
          employee?.name,
          employee?.employee_number,
          request.registration_code,
          device?.asset_id,
          device?.serial_number,
          device?.brand,
          device?.model,
          device?.name
        ].join(" ").toLowerCase();
        return (!query || searchable.includes(query)) && (!status || request.status === status);
      });
      pagination.setRows(filtered.map((request) => {
        const employee = employeesById.get(request.employee_id);
        const statusLabel = ({ pending_verification: "Pending Verification", approved: "Approved", active: "Active", rejected: "Rejected", terminated: "Terminated" })[request.status] || request.status;
        const info = request.request_platform || request.device_info || {};
        const actions = `<button class="button device-registration-view-button" type="button" data-request-action="view" data-request-id="${escapeHtml(request.id)}"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"></path><circle cx="12" cy="12" r="2.5"></circle></svg><span>View Request</span></button>`;
        return `<tr data-record-id="${escapeHtml(request.id)}"><td>${escapeHtml(employee?.name || "Not assigned")}</td><td><code>${escapeHtml(request.registration_code || "Legacy request")}</code></td><td>${installedPlatformMarkup(info)}</td><td>${escapeHtml(formatAuditDate(request.submitted_at || request.created_at))}</td><td><span class="device-registration-status is-${escapeHtml(request.status)}">${escapeHtml(statusLabel)}${request.demo_mode ? " · Demo" : ""}</span></td><td><div class="device-registration-actions">${actions}</div></td></tr>`;
      }), '<tr><td class="blocked-template-empty" colspan="6">No registration requests match these filters.</td></tr>');
      registerRecordNavigationHandler("registration-requests", (recordId) => {
        searchInput.value = "";
        statusFilter.value = "";
        renderRequests();
        return pagination.revealRecord(recordId);
      });
      message.textContent = requests.length ? `${requests.length} registration request${requests.length === 1 ? "" : "s"}${requests.some((request) => request.demo_mode) ? " (including local demo)" : ""}.` : "No device registration requests yet.";
    };
    searchInput.addEventListener("input", renderRequests);
    statusFilter.addEventListener("change", renderRequests);

    const loadRequests = async () => {
      message.classList.remove("is-error");
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        if (isLocalAdministratorDemo()) {
          try {
            requests = readDemoDeviceRegistrationRequests().sort((left, right) =>
              new Date(right.created_at).getTime() - new Date(left.created_at).getTime()
            );
            employees = readDemoEmployees();
            devices = readDemoDevices();
          } catch (error) {
            pagination.setRows([]);
            message.textContent = error.message || "Unable to load local demo registration requests.";
            message.classList.add("is-error");
            return;
          }
          renderRequests();
          return;
        }
        message.textContent = "Connect Supabase to load device registration requests.";
        return;
      }
      message.textContent = "Loading registration requests…";
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in with an administrator account to review registration requests.");
        const [requestRows, employeeRows, deviceRows] = await Promise.all([
          window.LOCTIV_SUPABASE.query("device_approval_requests", {
            select: "id,registration_code,status,device_info,request_platform,employee_id,device_record_id,assignment_id,verified_at,created_at,submitted_at,rejection_reason",
            status: "neq.generated",
            order: "created_at.desc"
          }, session),
          window.LOCTIV_SUPABASE.query("employees", {
            select: "id,profile_id,employee_number,status",
            status: "eq.active",
            order: "employee_number.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("devices", {
            select: "id,asset_id,brand,model,name,serial_number,availability,device_id,authorization_status,platform_info,registration_date,last_verified_at",
            order: "asset_id.asc"
          }, session)
        ]);
        const profileIds = employeeRows.map((employee) => employee.profile_id).filter(Boolean);
        const profileRows = profileIds.length ? await window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,full_name,email",
          id: `in.(${profileIds.join(",")})`
        }, session) : [];
        requests = requestRows;
        employees = employeeRows.map((employee) => {
          const profile = profileRows.find((item) => item.id === employee.profile_id);
          return { ...employee, name: profile?.full_name || profile?.email || employee.employee_number };
        });
        devices = deviceRows;
        renderRequests();
      } catch (error) {
        pagination.setRows([]);
        message.textContent = error.message || "Unable to load device registration requests.";
        message.classList.add("is-error");
      }
    };

    const openRequest = (request, resolve) => {
      selectedRequest = request;
      const requestEmployee = employees.find((employee) => employee.id === request.employee_id);
      const requestDevice = devices.find((device) => device.id === request.device_record_id);
      document.querySelector("#device-registration-dialog-title").textContent = resolve ? "Verify and approve request" : "Registration request";
      const info = request.request_platform || request.device_info || {};
      document.querySelector("#device-registration-dialog-details").innerHTML = [
        ["Registration code", request.registration_code],
        ["Browser", deviceInfoValue(info, "browser", "browser_name")],
        ["Browser version", deviceInfoValue(info, "browser_version", "browserVersion")],
        ["Operating system", deviceInfoValue(info, "os", "operating_system", "operatingSystem", "platform")],
        ["OS version", deviceInfoValue(info, "os_version", "operating_system_version", "osVersion")],
        ["Extension version", deviceInfoValue(info, "extension_version", "extensionVersion")],
        ["Employee", requestEmployee?.name || "Not Registered"],
        ["Employee ID", requestEmployee?.employee_number || "Not Registered"],
        ["Assignment ID", request.assignment_id],
        ["Permanent Device ID", requestDevice?.device_id],
        ["Assigned asset ID", requestDevice?.asset_id],
        ["Laptop brand and model", requestDevice ? [requestDevice.brand, requestDevice.model || requestDevice.name].filter(Boolean).join(" · ") : "Not Registered"],
        ["Serial number", requestDevice?.serial_number],
        ["Registration status", request.status],
        ["Registration date", formatAuditDate(request.submitted_at || request.created_at)],
        ["Last verified", requestDevice?.last_verified_at ? formatAuditDate(requestDevice.last_verified_at) : "Not verified"],
        ["Physical laptop check", request.verified_at ? formatAuditDate(request.verified_at) : "Not verified"]
      ].map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || "—")}</dd></div>`).join("");
      const pending = request.status === "pending_verification";
      document.querySelector("#device-registration-reason").disabled = !resolve || !pending;
      verifyButton.hidden = !resolve || !pending;
      approveButton.hidden = !resolve || !pending;
      approveButton.disabled = !requestEmployee || !requestDevice;
      approveButton.title = request.verified_at
        ? "Approve and assign the verified device to its bound employee."
        : "Verify the physical laptop before approval.";
      rejectButton.hidden = !resolve || !pending;
      dialogMessage.textContent = request.rejection_reason || "";
      dialogMessage.classList.remove("is-error", "is-success");
      if (resolve && pending && (!requestEmployee || !requestDevice)) {
        dialogMessage.textContent = "This request is missing its bound employee or registered laptop and cannot be approved.";
        dialogMessage.classList.add("is-error");
      } else if (resolve && pending && !request.verified_at) {
        dialogMessage.textContent = "First click Verify Device and confirm the physical laptop matches the asset ID or serial number. Then click Approve and Assign.";
      }
      dialog.showModal();
    };

    const confirmPhysicalLaptop = async (request) => {
      if (request.demo_mode) {
        const demoRequestDevice = devices.find((device) => device.id === request.device_record_id);
        if (!demoRequestDevice) throw new Error("The assigned demo laptop could not be found in Device Inventory.");
        const physicalId = [demoRequestDevice.asset_id && `Asset ID ${demoRequestDevice.asset_id}`, demoRequestDevice.serial_number && `serial number ${demoRequestDevice.serial_number}`]
          .filter(Boolean).join(" / ");
        return showAppConfirm(`Confirm that the physical laptop ${physicalId ? `(${physicalId}) ` : ""}matches the Laptop Module inventory record?`, "Verify Device");
      }
      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error("Sign in with an administrator account to verify this laptop.");
      const rows = await window.LOCTIV_SUPABASE.query("devices", {
        select: "id,asset_id,serial_number",
        id: `eq.${request.device_record_id}`,
        limit: "1"
      }, session);
      const latestDevice = rows[0];
      if (!latestDevice) throw new Error("The assigned laptop could not be found in Device Inventory.");
      devices = devices.map((device) => device.id === latestDevice.id ? { ...device, ...latestDevice } : device);
      const physicalId = [latestDevice.asset_id && `Asset ID ${latestDevice.asset_id}`, latestDevice.serial_number && `serial number ${latestDevice.serial_number}`]
        .filter(Boolean).join(" / ");
      return showAppConfirm(`Confirm that the physical laptop ${physicalId ? `(${physicalId}) ` : ""}matches the Laptop Module inventory record?`, "Verify Device");
    };

    body.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-request-action]");
      if (!button) return;
      const request = requests.find((item) => item.id === button.dataset.requestId);
      if (!request) return;
      if (button.dataset.requestAction === "view") {
        openRequest(request, request.status === "pending_verification");
        return;
      }
      if (button.dataset.requestAction === "resolve") {
        openRequest(request, true);
        return;
      }
      if (button.dataset.requestAction === "reject") {
        openRequest(request, true);
        document.querySelector("#device-registration-reason").focus();
        return;
      }
      if (button.dataset.requestAction === "verify") {
        try {
          if (!await confirmPhysicalLaptop(request)) return;
        } catch (error) {
          message.textContent = error.message || "Unable to load current laptop inventory details.";
          message.classList.add("is-error");
          return;
        }
      }
      button.disabled = true;
      try {
        if (request.demo_mode) {
          const storedRequests = readDemoDeviceRegistrationRequests();
          const storedRequest = storedRequests.find((item) => item.id === request.id);
          if (!storedRequest || storedRequest.status !== "pending_verification") throw new Error("This demo registration request is no longer pending.");
          storedRequest.verified_at = new Date().toISOString();
          writeDemoDeviceRegistrationRequests(storedRequests);
        } else {
          await window.LOCTIV_SUPABASE.rpc("verify_device_registration_request", { p_request_id: request.id });
        }
        await loadRequests();
      } catch (error) {
        message.textContent = error.message || "Unable to verify this device.";
        message.classList.add("is-error");
        button.disabled = false;
      }
    });

    document.querySelectorAll("[data-registration-close]").forEach((button) => button.addEventListener("click", () => dialog.close()));
    verifyButton.addEventListener("click", async () => {
      if (!selectedRequest) return;
      try {
        if (!await confirmPhysicalLaptop(selectedRequest)) return;
      } catch (error) {
        dialogMessage.textContent = error.message || "Unable to load current laptop inventory details.";
        dialogMessage.classList.add("is-error");
        return;
      }
      verifyButton.disabled = true;
      dialogMessage.textContent = "Verifying device…";
      try {
        if (selectedRequest.demo_mode) {
          const storedRequests = readDemoDeviceRegistrationRequests();
          const storedRequest = storedRequests.find((item) => item.id === selectedRequest.id);
          if (!storedRequest || storedRequest.status !== "pending_verification") throw new Error("This demo registration request is no longer pending.");
          storedRequest.verified_at = new Date().toISOString();
          writeDemoDeviceRegistrationRequests(storedRequests);
        } else {
          await window.LOCTIV_SUPABASE.rpc("verify_device_registration_request", { p_request_id: selectedRequest.id });
        }
        selectedRequest.verified_at = new Date().toISOString();
        dialogMessage.textContent = "Device verified. The bound employee and laptop are ready for approval.";
        dialogMessage.classList.add("is-success");
        approveButton.disabled = !selectedRequest.employee_id || !selectedRequest.device_record_id
          || !employees.some((employee) => employee.id === selectedRequest.employee_id)
          || !devices.some((device) => device.id === selectedRequest.device_record_id);
        await loadRequests();
      } catch (error) {
        dialogMessage.textContent = error.message || "Unable to verify this device.";
        dialogMessage.classList.add("is-error");
      } finally {
        verifyButton.disabled = false;
      }
    });

    rejectButton.addEventListener("click", async () => {
      if (!selectedRequest || !window.confirm("Reject this device registration request?")) return;
      rejectButton.disabled = true;
      try {
        const reason = document.querySelector("#device-registration-reason").value.trim() || null;
        if (selectedRequest.demo_mode) {
          const storedRequests = readDemoDeviceRegistrationRequests();
          const storedRequest = storedRequests.find((item) => item.id === selectedRequest.id);
          const device = readDemoDevices().find((item) => item.id === selectedRequest.device_record_id);
          if (!storedRequest || !device) throw new Error("This demo registration request or laptop could not be found.");
          endDemoDeviceRegistration(storedRequests, device, storedRequest.employee_id, "rejected", reason, storedRequest.assignment_id);
          writeDemoDeviceRegistrationRequests(storedRequests);
          writeDemoDevices(readDemoDevices().map((item) => item.id === device.id ? device : item));
        } else {
          await window.LOCTIV_SUPABASE.rpc("reject_employee_device_registration_request", {
            p_request_id: selectedRequest.id,
            p_reason: reason
          });
        }
        dialog.close();
        await loadRequests();
      } catch (error) {
        dialogMessage.textContent = error.message || "Unable to reject this request.";
        dialogMessage.classList.add("is-error");
      } finally {
        rejectButton.disabled = false;
      }
    });

    document.querySelector("#device-registration-resolution-form").addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!selectedRequest || !selectedRequest.verified_at
        || !employees.some((employee) => employee.id === selectedRequest.employee_id)
        || !devices.some((device) => device.id === selectedRequest.device_record_id)) {
        dialogMessage.textContent = selectedRequest && !selectedRequest.verified_at
          ? "Click Verify Device first and confirm that the physical laptop matches the asset ID or serial number."
          : "This request must have a bound employee and registered laptop before approval.";
        dialogMessage.classList.add("is-error");
        verifyButton.focus();
        return;
      }
      approveButton.disabled = true;
      dialogMessage.textContent = "Approving request and saving the assignment…";
      try {
        if (selectedRequest.demo_mode) {
          const storedRequests = readDemoDeviceRegistrationRequests();
          const storedRequest = storedRequests.find((item) => item.id === selectedRequest.id);
          const devices = readDemoDevices();
          const device = devices.find((item) => item.id === selectedRequest.device_record_id);
          if (!storedRequest || storedRequest.status !== "pending_verification" || !storedRequest.verified_at || !device) {
            throw new Error("Verify the demo laptop before approving its registration.");
          }
          storedRequest.status = "active";
          storedRequest.resolved_at = new Date().toISOString();
          device.authorization_status = "approved";
          device.platform_info = storedRequest.request_platform || {};
          device.registration_date = storedRequest.created_at;
          device.last_verified_at = storedRequest.verified_at;
          writeDemoDeviceRegistrationRequests(storedRequests);
          writeDemoDevices(devices);
        } else {
          await window.LOCTIV_SUPABASE.rpc("approve_employee_device_registration_request", { p_request_id: selectedRequest.id });
        }
        dialog.close();
        await loadRequests();
        await refreshDeviceAssignmentTables?.();
      } catch (error) {
        dialogMessage.textContent = error.message || "Unable to approve and assign this request.";
        dialogMessage.classList.add("is-error");
      } finally {
        approveButton.disabled = !selectedRequest?.verified_at
          || !employees.some((employee) => employee.id === selectedRequest?.employee_id)
          || !devices.some((device) => device.id === selectedRequest?.device_record_id);
      }
    });

    window.addEventListener("message", (event) => {
      if (event.source === window
        && event.origin === window.location.origin
        && event.data?.type === "loctiv-demo-registration-updated") {
        loadRequests();
      }
    });
    refreshButton?.addEventListener("click", async () => {
      refreshButton.disabled = true;
      try {
        await loadRequests();
      } finally {
        refreshButton.disabled = false;
      }
    });
    loadRequests();
  }

  function initializeDemoDeviceAssignment() {
    const form = document.querySelector("#demo-device-assignment-form");
    if (!form) return;
    const message = document.querySelector("#demo-device-assignment-message");
    const employeeSelect = document.querySelector("#demo-assignment-employee");
    const employeeTrigger = document.querySelector("#demo-assignment-employee-trigger");
    const employeeTriggerValue = document.querySelector("#demo-assignment-employee-value");
    const employeeOptions = document.querySelector("#demo-assignment-employee-options");
    const employeeOptionsPanel = employeeOptions.closest(".device-assignment-employee-options");
    const employeeSearch = document.querySelector("#demo-assignment-employee-search");
    const employeeOptionsEmpty = document.querySelector(".device-assignment-employee-empty");
    const deviceSelect = document.querySelector("#demo-assignment-device");
    const submitButton = document.querySelector("#demo-assignment-submit");
    const dialog = document.querySelector("#device-assignment-create-dialog");
    let activeEmployeeOption = -1;
    const visibleEmployeeOptions = () => [...employeeOptions.children].filter((option) => !option.hidden);
    const filterEmployeeOptions = () => {
      const query = employeeSearch.value.trim().toLocaleLowerCase();
      const options = [...employeeOptions.children];
      let matches = 0;
      options.forEach((option) => {
        option.hidden = !option.textContent.toLocaleLowerCase().includes(query);
        if (!option.hidden) matches += 1;
      });
      employeeOptionsEmpty.hidden = !query || matches > 0;
      activeEmployeeOption = -1;
      const firstEnabled = visibleEmployeeOptions().findIndex((option) => !option.disabled);
      if (firstEnabled >= 0) focusEmployeeOption(firstEnabled);
    };
    const closeEmployeeOptions = (restoreFocus = false) => {
      employeeOptionsPanel.hidden = true;
      employeeSearch.value = "";
      filterEmployeeOptions();
      employeeTrigger.setAttribute("aria-expanded", "false");
      if (restoreFocus) employeeTrigger.focus();
    };
    const focusEmployeeOption = (index) => {
      const options = visibleEmployeeOptions();
      if (!options.length) return;
      const direction = index >= activeEmployeeOption ? 1 : -1;
      let nextIndex = Math.max(0, Math.min(index, options.length - 1));
      while (nextIndex >= 0 && nextIndex < options.length && options[nextIndex].disabled) {
        nextIndex += direction;
      }
      if (nextIndex < 0 || nextIndex >= options.length || options[nextIndex].disabled) return;
      activeEmployeeOption = nextIndex;
      options.forEach((option, optionIndex) => {
        option.classList.toggle("is-active", optionIndex === activeEmployeeOption);
      });
      options[activeEmployeeOption].scrollIntoView({ block: "nearest" });
    };
    const openEmployeeOptions = () => {
      employeeOptionsPanel.hidden = false;
      employeeTrigger.setAttribute("aria-expanded", "true");
      employeeSearch.value = "";
      filterEmployeeOptions();
      employeeSearch.focus();
      const options = visibleEmployeeOptions();
      const selectedIndex = options.findIndex((option) =>
        option.dataset.employeeId === employeeSelect.value && !option.disabled
      );
      activeEmployeeOption = selectedIndex >= 0
        ? selectedIndex
        : options.findIndex((option) => !option.disabled);
      focusEmployeeOption(activeEmployeeOption);
    };
    const selectEmployee = (employeeId) => {
      const option = [...employeeOptions.children].find((item) => item.dataset.employeeId === employeeId);
      if (!option || option.disabled) return;
      employeeSelect.value = employeeId;
      employeeTriggerValue.textContent = option.textContent;
      employeeOptions.querySelectorAll('[role="option"]').forEach((item) => {
        item.setAttribute("aria-selected", String(item === option));
      });
      employeeSelect.dispatchEvent(new Event("change", { bubbles: true }));
      closeEmployeeOptions();
    };
    const setEmployeeChoices = (employees, activeEmployeeIds) => {
      employeeSelect.replaceChildren(new Option("Choose account", ""));
      employeeOptions.replaceChildren();
      employees.forEach((employee) => {
        const alreadyAssigned = activeEmployeeIds.has(employee.id);
        const label = `${employee.name} · ${employee.role_label || "Employee"} · ${employee.employee_number || ""}${alreadyAssigned ? " · Already assigned" : ""}`;
        const selectOption = new Option(label, employee.id, false, false);
        selectOption.disabled = alreadyAssigned;
        employeeSelect.add(selectOption);

        const option = document.createElement("button");
        option.type = "button";
        option.className = "device-assignment-employee-option";
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", "false");
        option.dataset.employeeId = employee.id;
        option.disabled = alreadyAssigned;
        option.textContent = label;
        option.addEventListener("click", () => selectEmployee(employee.id));
        employeeOptions.append(option);
      });
      employeeTriggerValue.textContent = "Choose account";
      employeeSelect.value = "";
      employeeSearch.value = "";
      filterEmployeeOptions();
      activeEmployeeOption = -1;
      closeEmployeeOptions();
    };
    employeeTrigger.addEventListener("click", () => {
      if (employeeOptionsPanel.hidden) openEmployeeOptions();
      else closeEmployeeOptions();
    });
    employeeTrigger.addEventListener("keydown", (event) => {
      const options = visibleEmployeeOptions();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        if (employeeOptionsPanel.hidden) {
          openEmployeeOptions();
          return;
        }
        focusEmployeeOption(activeEmployeeOption + (event.key === "ArrowDown" ? 1 : -1));
      } else if ((event.key === " " || event.key === "Enter") && employeeOptionsPanel.hidden) {
        event.preventDefault();
        openEmployeeOptions();
      }
    });
    employeeSearch.addEventListener("input", filterEmployeeOptions);
    employeeSearch.addEventListener("keydown", (event) => {
      const options = visibleEmployeeOptions();
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        focusEmployeeOption(activeEmployeeOption + (event.key === "ArrowDown" ? 1 : -1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        const activeOption = options[activeEmployeeOption];
        if (activeOption) selectEmployee(activeOption.dataset.employeeId);
      } else if (event.key === "Escape") {
        event.preventDefault();
        closeEmployeeOptions(true);
      }
    });
    dialog?.addEventListener("click", (event) => {
      if (!event.target.closest(".device-assignment-employee-picker")) closeEmployeeOptions();
    });
    document.querySelector("#open-device-assignment-dialog")?.addEventListener("click", () => dialog?.showModal());
    dialog?.querySelectorAll("[data-assignment-dialog-close]").forEach((button) =>
      button.addEventListener("click", () => dialog.close())
    );

    if (!window.LOCTIV_SUPABASE.isConfigured() && isLocalAdministratorDemo()) {
      const populateChoices = () => {
        const employees = readDemoEmployees()
          .map((employee, index) => ({
            ...employee,
            role: demoEmployeeRole(employee, index)
          }))
          .filter((employee) => (employee.status === undefined || employee.status === "active")
            && ["employee", "it_staff"].includes(employee.role));
        const devices = readDemoDevices().filter((device) => !device.archived_at);
        const assignments = readDemoDeviceAssignments();
        const activeEmployeeIds = new Set(assignments
          .filter((assignment) => assignment.status === "active")
          .map((assignment) => assignment.employee_id));
        const activeDeviceIds = new Set(assignments
          .filter((assignment) => assignment.status === "active")
          .map((assignment) => assignment.device_id));
        const availableDevices = devices.filter((device) =>
          device.availability === "available" && !activeDeviceIds.has(device.id)
        );

        const assignmentEmployees = employees.map((employee) => ({
          ...employee,
          role_label: employee.role === "it_staff" ? "IT Staff" : "Employee"
        }));
        setEmployeeChoices(assignmentEmployees, activeEmployeeIds);
        deviceSelect.innerHTML = `<option value="">Choose laptop</option>${availableDevices.map((device) => `<option value="${escapeHtml(device.id)}">${escapeHtml([device.asset_id, device.brand, device.model || device.name].filter(Boolean).join(" · "))}</option>`).join("")}`;
        submitButton.disabled = !availableDevices.length || !assignmentEmployees.some((employee) => !activeEmployeeIds.has(employee.id));
        message.classList.remove("is-error", "is-success");
        message.textContent = availableDevices.length
          ? "Local demo only. Choose an unassigned employee and an available laptop."
          : "No available demo laptops. Add a device in Device Inventory first.";
      };
      refreshDeviceAssignmentChoices = () => {
        try {
          populateChoices();
        } catch (error) {
          message.textContent = error.message || "Unable to refresh demo assignment options.";
          message.classList.add("is-error");
        }
      };

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const devices = readDemoDevices();
        const assignments = readDemoDeviceAssignments();
        const employees = readDemoEmployees()
          .map((employee, index) => ({
            ...employee,
            role: demoEmployeeRole(employee, index)
          }))
          .filter((employee) => (employee.status === undefined || employee.status === "active")
            && ["employee", "it_staff"].includes(employee.role));
        const selectedDevice = devices.find((device) => device.id === deviceSelect.value
          && !device.archived_at
          && String(device.availability || "available").toLowerCase() === "available");
        const selectedEmployee = employees.find((employee) => employee.id === employeeSelect.value);
        if (!selectedDevice || !selectedEmployee) {
          message.textContent = "Choose an available laptop and employee.";
          message.classList.add("is-error");
          return;
        }
        if (assignments.some((assignment) => assignment.status === "active"
          && (assignment.employee_id === selectedEmployee.id || assignment.device_id === selectedDevice.id))) {
          message.textContent = "That employee or laptop already has an active assignment.";
          message.classList.add("is-error");
          populateChoices();
          return;
        }

        const nextDeviceNumber = devices.reduce((highest, device) => {
          const match = /^DEMO-DEVICE-(\d+)$/i.exec(device.device_id || "");
          return match ? Math.max(highest, Number(match[1])) : highest;
        }, 0) + 1;
        selectedDevice.device_id ||= `DEMO-DEVICE-${String(nextDeviceNumber).padStart(3, "0")}`;
        selectedDevice.availability = "assigned";
        selectedDevice.authorization_status = "pending_verification";
        selectedDevice.device_credential_hash = null;
        selectedDevice.installation_id = null;
        selectedDevice.public_key = null;
        selectedDevice.platform_info = {};
        selectedDevice.registration_date = null;
        selectedDevice.last_verified_at = null;
        const newAssignment = {
          id: `demo-device-assignment-${Date.now()}`,
          employee_id: selectedEmployee.id,
          device_id: selectedDevice.id,
          status: "active",
          assigned_at: new Date().toISOString()
        };
        assignments.push(newAssignment);
        writeDemoDevices(devices);
        writeDemoDeviceAssignments(assignments);
        await recordDemoAction("ASSIGN", `Assigned ${selectedDevice.asset_id} to ${selectedEmployee.name}`, "Device Assignment", {
          record_id: newAssignment.id,
          employee_id: selectedEmployee.id,
          device_id: selectedDevice.id,
          asset_id: selectedDevice.asset_id,
          assignment_status: "active",
          device_authorization_status: "pending_verification"
        });
        showActionFeedback("Laptop assigned successfully.");
        dialog?.close();
        render();
        document.querySelector('.module-tab[data-tab="assignments"]')?.click();
      });

      try {
        populateChoices();
      } catch (error) {
        form.hidden = true;
        message.textContent = error.message || "Unable to load demo employee and device options.";
        message.classList.add("is-error");
      }
      return;
    }

    if (!window.LOCTIV_SUPABASE.isConfigured()) {
      form.hidden = true;
      message.textContent = "Connect Supabase or sign in to the local administrator demo to assign laptops.";
      return;
    }

    const populateLiveChoices = async () => {
      message.textContent = "Loading employees and available laptops…";
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in with an administrator account to assign laptops.");
        const [employeeRows, devices, assignments] = await Promise.all([
          window.LOCTIV_SUPABASE.query("employees", {
            select: "id,profile_id,employee_number,status",
            status: "eq.active",
            order: "employee_number.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("devices", {
            select: "id,asset_id,brand,model,name,availability",
            availability: "eq.available",
            archived_at: "is.null",
            order: "asset_id.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("employee_device_assignments", {
            select: "employee_id,device_id,status",
            status: "eq.active"
          }, session)
        ]);
        const profileIds = employeeRows.map((employee) => employee.profile_id).filter(Boolean);
        const profiles = profileIds.length ? await window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,full_name,email,role",
          id: `in.(${profileIds.join(",")})`
        }, session) : [];
        const activeEmployeeIds = new Set(assignments.map((assignment) => assignment.employee_id));
        const activeDeviceIds = new Set(assignments.map((assignment) => assignment.device_id));
        const availableDevices = devices.filter((device) => !device.archived_at && !activeDeviceIds.has(device.id));
        const assignmentEmployees = employeeRows.flatMap((employee) => {
          const profile = profiles.find((item) => item.id === employee.profile_id);
          if (!["employee", "it_staff"].includes(profile?.role)) return [];
          const name = profile?.full_name || profile?.email || employee.employee_number;
          return [{
            ...employee,
            name,
            role_label: profile.role === "it_staff" ? "IT Staff" : "Employee"
          }];
        });
        setEmployeeChoices(assignmentEmployees, activeEmployeeIds);
        deviceSelect.innerHTML = `<option value="">Choose laptop</option>${availableDevices.map((device) => `<option value="${escapeHtml(device.id)}">${escapeHtml([device.asset_id, device.brand, device.model || device.name].filter(Boolean).join(" · "))}</option>`).join("")}`;
        submitButton.disabled = !availableDevices.length || !assignmentEmployees.some((employee) => !activeEmployeeIds.has(employee.id));
        message.classList.remove("is-error");
        message.textContent = availableDevices.length
          ? "Select an unassigned employee or IT Staff account and an available laptop."
          : "No available laptops. Add a device in Device Inventory first.";
      } catch (error) {
        form.hidden = true;
        message.textContent = error.message || "Unable to load eligible account and laptop options.";
        message.classList.add("is-error");
      }
    };

    refreshDeviceAssignmentChoices = populateLiveChoices;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!employeeSelect.value || !deviceSelect.value) {
        message.textContent = "Choose an available laptop and employee or IT Staff account.";
        message.classList.add("is-error");
        return;
      }
      submitButton.disabled = true;
      try {
        await window.LOCTIV_SUPABASE.rpc("assign_employee_laptop", {
          p_employee_id: employeeSelect.value,
          p_device_id: deviceSelect.value
        });
        showActionFeedback("Laptop assigned successfully.");
        dialog?.close();
        render();
        document.querySelector('.module-tab[data-tab="assignments"]')?.click();
      } catch (error) {
        message.textContent = error.message || "Unable to assign this laptop.";
        message.classList.add("is-error");
        submitButton.disabled = false;
      }
    });

    populateLiveChoices();
  }

  function initializeDeviceAssignments() {
    refreshDeviceAssignmentTables = null;
    const activeBody = document.querySelector("#active-device-assignments-body");
    const historyBody = document.querySelector("#device-assignment-history-body");
    if (!activeBody && !historyBody) return;

    const createAssignmentTableView = (body, history) => {
      if (!body) return null;
      const search = document.querySelector(history ? "#assignment-history-search" : "#active-assignment-search");
      const status = document.querySelector(history ? "#assignment-history-status" : "#active-assignment-status");
      const platform = document.querySelector(history ? "#assignment-history-platform" : "#active-assignment-platform");
      const dateRange = history ? document.querySelector("#assignment-history-date-range") : null;
      const message = document.querySelector(history ? "#device-assignment-history-message" : "#active-device-assignments-message");
      const pagination = createTablePagination(body, history ? "assignment history record" : "active assignment", history ? 7 : 8);
      const view = { body, search, status, platform, dateRange, message, pagination, rows: [], history };
      const render = () => {
        const query = search.value.trim().toLowerCase();
        const selectedStatus = status.value;
        const selectedPlatform = platform?.value || "";
        const selectedDateRange = Number(dateRange?.value || 0);
        const dateCutoff = selectedDateRange ? Date.now() - selectedDateRange * 24 * 60 * 60 * 1000 : 0;
        const rows = view.rows.filter((row) =>
          (!query || row.search.includes(query))
          && (!selectedStatus || row.status === selectedStatus)
          && (!selectedPlatform || row.platform === selectedPlatform)
          && (!dateCutoff || (Number.isFinite(row.assignedAt) && row.assignedAt >= dateCutoff))
        );
        pagination.setRows(rows.map((row) => row.html),
          `<tr><td class="blocked-template-empty" colspan="${history ? 7 : 8}">No assignments match these filters.</td></tr>`);
      };
      view.revealRecord = (recordId) => {
        search.value = "";
        status.value = "";
        if (platform) platform.value = "";
        if (dateRange) dateRange.value = "";
        render();
        return pagination.revealRecord(recordId);
      };
      search.addEventListener("input", render);
      status.addEventListener("change", render);
      platform.addEventListener("change", render);
      dateRange?.addEventListener("change", render);
      view.setRows = (rows) => {
        view.rows = rows;
        render();
      };
      return view;
    };

    const activeView = createAssignmentTableView(activeBody, false);
    const historyView = createAssignmentTableView(historyBody, true);
    const assignmentActionMenu = (assignmentId) => `<details class="assignment-actions">
      <summary aria-label="Assignment actions" title="Actions">
        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"></path><path d="m19.4 13.5 1.1.85-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.45.84l-.2 1.4h-2.2l-.2-1.4a7.8 7.8 0 0 1-1.45-.84l-1.3.5-1.1-1.9 1.1-.85a7.4 7.4 0 0 1 0-1.68l-1.1-.85 1.1-1.9 1.3.5a7.8 7.8 0 0 1 1.45-.84l.2-1.4h2.2l.2 1.4a7.8 7.8 0 0 1 1.45.84l1.3-.5 1.1 1.9-1.1.85a7.4 7.4 0 0 1 0 1.68Z" transform="translate(-1.5 -1.5)"></path></svg>
      </summary>
      <div class="device-inventory-action-menu" role="group" aria-label="Assignment actions">
        <button type="button" data-assignment-action="terminate" data-assignment-id="${escapeHtml(assignmentId)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3m3 0-1 13H8L7 7m3 4v5m4-5v5"/></svg><span>Terminate</span></button>
      </div>
    </details>`;

    const loadAssignments = async (body, message, activeOnly) => {
      if (!body || !message) return;
      const tableView = activeOnly ? activeView : historyView;
      message.classList.remove("is-error");
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        if (isLocalAdministratorDemo()) {
          const assignments = readDemoDeviceAssignments()
            .filter((assignment) => !activeOnly || assignment.status === "active")
            .sort((left, right) => Number(right.status === "active") - Number(left.status === "active")
              || new Date(right.assigned_at || 0).getTime() - new Date(left.assigned_at || 0).getTime());
          const devicesById = new Map(readDemoDevices().map((device) => [device.id, device]));
          const employeesById = new Map(readDemoEmployees().map((employee) => [employee.id, employee]));
          const registrationRequests = readDemoDeviceRegistrationRequests();
          const rows = assignments.map((assignment) => {
            const device = devicesById.get(assignment.device_id);
            const employee = employeesById.get(assignment.employee_id);
            const active = assignment.status === "active";
            const registrationRequest = registrationRequests
              .filter((request) => request.employee_id === assignment.employee_id && request.device_record_id === assignment.device_id)
              .filter((request) => request.assignment_id === assignment.id)
              .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime())[0];
            const registered = active && registrationRequest?.status === "active";
            const platformInfo = registrationRequest?.request_platform || (registered ? device?.platform_info : null);
            const action = activeOnly ? `<td>${assignmentActionMenu(assignment.id)}</td>` : "";
            const platformLabel = platformInfo ? installedBrowserLabel(platformInfo) : "Not Registered";
            return {
              html: `<tr data-record-id="${escapeHtml(assignment.id)}"><td>${escapeHtml(employee?.name || "Unknown employee")}</td><td>${escapeHtml([device?.brand, device?.model || device?.name].filter(Boolean).join(" ") || "Unknown device")}</td><td>${escapeHtml(device?.asset_id || "—")}</td><td>${escapeHtml(device?.device_id || "—")}</td><td>${escapeHtml(platformLabel)}</td><td>${escapeHtml(formatAuditDate(assignment.assigned_at))}${assignment.ended_at ? `<br><small>Ended ${escapeHtml(formatAuditDate(assignment.ended_at))}</small>` : ""}</td><td><span class="device-registration-status is-${active ? "active" : "terminated"}">${active ? "Active" : "Terminated"}</span></td>${action}</tr>`,
              search: [employee?.name, employee?.employee_number, device?.asset_id, device?.brand, device?.model, device?.name, device?.device_id, platformLabel].join(" ").toLowerCase(),
              status: assignment.status,
              platform: assignmentBrowserKey(platformInfo),
              assignedAt: Date.parse(assignment.assigned_at || "")
            };
          });
          tableView.setRows(rows);
          registerRecordNavigationHandler(activeOnly ? "assignments" : "assignment-history", (recordId) => tableView.revealRecord(recordId));
          message.textContent = assignments.length ? "" : "No matching local demo assignments.";
          message.hidden = assignments.length > 0;
          return;
        }
        message.textContent = "Connect Supabase to load laptop assignments.";
        message.hidden = false;
        return;
      }
      message.hidden = false;
      message.textContent = "Loading assignments…";
      try {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in with an administrator account to manage laptop assignments.");
        const [assignments, devices, employees, registrationRequests, platformHistory] = await Promise.all([
          window.LOCTIV_SUPABASE.query("employee_device_assignments", {
            select: "id,employee_id,device_id,status,assigned_at,ended_at",
            ...(activeOnly ? { status: "eq.active" } : {}),
            order: "assigned_at.desc"
          }, session),
          window.LOCTIV_SUPABASE.query("devices", {
            select: "id,asset_id,name,brand,model,serial_number,device_id,authorization_status,platform_info,registration_date,last_verified_at",
            order: "asset_id.asc"
          }, session),
          window.LOCTIV_SUPABASE.query("employees", { select: "id,profile_id,employee_number,status" }, session),
          window.LOCTIV_SUPABASE.query("device_approval_requests", {
            select: "device_record_id,employee_id,assignment_id,device_info,request_platform,created_at,status",
            status: "neq.generated",
            order: "created_at.desc"
          }, session),
          window.LOCTIV_SUPABASE.query("device_platform_history", {
            select: "device_id,employee_id,assignment_id,platform_info,reported_at",
            order: "reported_at.desc"
          }, session)
        ]);
        const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
        const profiles = profileIds.length ? await window.LOCTIV_SUPABASE.query("profiles", {
          select: "id,full_name,email",
          id: `in.(${profileIds.join(",")})`
        }, session) : [];
        const devicesById = new Map(devices.map((device) => [device.id, device]));
        const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
        const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
        const platformByAssignment = new Map();
        const registrationStatusByAssignment = new Map();
        platformHistory.forEach((entry) => {
          const assignmentKey = entry.assignment_id;
          if (assignmentKey && !platformByAssignment.has(assignmentKey)) platformByAssignment.set(assignmentKey, entry.platform_info);
        });
        registrationRequests.forEach((request) => {
          const assignmentKey = request.assignment_id;
          if (assignmentKey && request.employee_id && request.device_record_id && !registrationStatusByAssignment.has(assignmentKey)) {
            registrationStatusByAssignment.set(assignmentKey, request.status);
          }
          if (["active", "terminated"].includes(request.status)
            && request.assignment_id && !platformByAssignment.has(assignmentKey)) {
            platformByAssignment.set(assignmentKey, request.request_platform || request.device_info);
          }
        });
        const sortedAssignments = [...assignments].sort((left, right) =>
          Number(right.status === "active") - Number(left.status === "active")
          || new Date(right.assigned_at || 0).getTime() - new Date(left.assigned_at || 0).getTime()
        );
        const rows = sortedAssignments.map((assignment) => {
          const device = devicesById.get(assignment.device_id);
          const employee = employeesById.get(assignment.employee_id);
          const profile = profilesById.get(employee?.profile_id);
          const assignmentKey = assignment.id;
          const registered = assignment.status === "active" && device?.authorization_status === "approved";
          const platformInfo = registered
            ? device.platform_info
            : platformByAssignment.get(assignmentKey);
          const requestStatus = registrationStatusByAssignment.get(assignmentKey);
          const registrationStatus = registered
            ? "Approved"
            : assignment.status !== "active" || requestStatus === "terminated"
              ? "Terminated"
              : requestStatus === "pending_verification"
                ? "Pending Approval"
                : requestStatus === "rejected"
                  ? "Rejected"
                  : device?.authorization_status === "revoked" ? "Revoked" : "Not Registered";
          const platformLabel = platformInfo ? installedBrowserLabel(platformInfo) : "Not Registered";
          const deviceDetails = [
            ["Permanent Device ID", device?.device_id],
            ["Asset ID", device?.asset_id],
            ["Browser", deviceInfoValue(platformInfo, "browser", "browser_name")],
            ["Browser version", deviceInfoValue(platformInfo, "browser_version", "browserVersion")],
            ["Operating system", deviceInfoValue(platformInfo, "operating_system", "os", "platform")],
            ["OS version", deviceInfoValue(platformInfo, "os_version", "operating_system_version", "platform_version", "osVersion")],
            ["Extension version", deviceInfoValue(platformInfo, "extension_version", "extensionVersion")],
            ["Registration status", registrationStatus],
            ["Last verified", device?.last_verified_at ? formatAuditDate(device.last_verified_at) : "—"],
            ["Registration date", device?.registration_date ? formatAuditDate(device.registration_date) : "—"]
          ].map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value || "—")}</dd></div>`).join("");
          const status = assignment.status === "active" ? "Active" : "Terminated";
          const action = activeOnly ? `<td>${assignmentActionMenu(assignment.id)}</td>` : "";
          const employeeName = profile?.full_name || profile?.email || employee?.employee_number || "Unknown employee";
          const laptopName = [device?.brand, device?.model || device?.name].filter(Boolean).join(" ") || "Unknown laptop";
          return {
            html: `<tr data-record-id="${escapeHtml(assignment.id)}"><td>${escapeHtml(employeeName)}</td><td>${escapeHtml(laptopName)}</td><td>${escapeHtml(device?.asset_id || "—")}</td><td>${escapeHtml(device?.device_id || "—")}</td><td><span>${escapeHtml(platformLabel)}</span><details class="assignment-device-information"><summary>Device Information</summary><dl class="device-registration-detail-grid">${deviceDetails}</dl></details></td><td>${escapeHtml(formatAuditDate(assignment.assigned_at))}${assignment.ended_at ? `<br><small>Ended ${escapeHtml(formatAuditDate(assignment.ended_at))}</small>` : ""}</td><td><span class="device-registration-status is-${assignment.status === "active" ? "active" : "terminated"}">${status}</span></td>${action}</tr>`,
            search: [employeeName, employee?.employee_number, laptopName, device?.asset_id, device?.device_id, platformLabel].join(" ").toLowerCase(),
            status: assignment.status,
            platform: assignmentBrowserKey(platformInfo),
            assignedAt: Date.parse(assignment.assigned_at || "")
          };
        });
        tableView.setRows(rows);
        registerRecordNavigationHandler(activeOnly ? "assignments" : "assignment-history", (recordId) => tableView.revealRecord(recordId));
        message.textContent = assignments.length ? `${assignments.length} assignment${assignments.length === 1 ? "" : "s"}.` : (activeOnly ? "No active laptop assignments." : "No assignment history yet.");
      } catch (error) {
        tableView.setRows([]);
        message.textContent = error.message || "Unable to load laptop assignments.";
        message.classList.add("is-error");
      }
    };

    refreshDeviceAssignmentTables = () => Promise.all([
      loadAssignments(activeBody, document.querySelector("#active-device-assignments-message"), true),
      loadAssignments(historyBody, document.querySelector("#device-assignment-history-message"), false)
    ]);

    const activeMessage = document.querySelector("#active-device-assignments-message");
    const historyMessage = document.querySelector("#device-assignment-history-message");
    const reloadButton = document.querySelector("#refresh-active-assignments");
    reloadButton?.addEventListener("click", async () => {
      reloadButton.disabled = true;
      try {
        await loadAssignments(activeBody, activeMessage, true);
      } finally {
        reloadButton.disabled = false;
      }
    });
    loadAssignments(activeBody, activeMessage, true);
    loadAssignments(historyBody, historyMessage, false);

    activeBody?.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-assignment-action][data-assignment-id]");
      if (!button) return;
      const assignmentId = button.dataset.assignmentId;
      const action = button.dataset.assignmentAction;
      if (action !== "terminate") return;
      if (!await showAppConfirm("Terminate this assignment and immediately revoke this device’s access?", "Terminate")) return;
      button.disabled = true;
      const message = document.querySelector("#active-device-assignments-message");
      message.classList.remove("is-error");
      message.textContent = "Revoking device access and ending assignment…";
      try {
        if (!window.LOCTIV_SUPABASE.isConfigured() && isLocalAdministratorDemo()) {
          const assignments = readDemoDeviceAssignments();
          const assignment = assignments.find((item) => item.id === assignmentId && item.status === "active");
          if (!assignment) throw new Error("This active assignment could not be found.");
          const devices = readDemoDevices();
          const device = devices.find((item) => item.id === assignment.device_id);
          if (!device) throw new Error("The assigned demo laptop could not be found.");
          const registrationRequests = readDemoDeviceRegistrationRequests();
          const previousAuthorizationStatus = device.authorization_status || "approved";
          assignment.status = "ended";
          assignment.ended_at = new Date().toISOString();
          const employee = readDemoEmployees().find((item) => item.id === assignment.employee_id);
          const description = `Revoked device access and terminated assignment for ${employee?.name || "employee"}`;
          const hasActiveAssignment = assignments.some((item) => item.status === "active" && item.device_id === assignment.device_id);
          if (!hasActiveAssignment) device.availability = "available";
          endDemoDeviceRegistration(registrationRequests, device, assignment.employee_id, "terminated", null, assignment.id);
          writeDemoDevices(devices);
          writeDemoDeviceAssignments(assignments);
          writeDemoDeviceRegistrationRequests(registrationRequests);
          await recordDemoAction("REVOKE", description, "Device Assignment", {
            record_id: assignment.id,
            old_values: {
              assignment_status: "active",
              device_authorization_status: previousAuthorizationStatus
            },
            new_values: {
              assignment_status: "ended",
              device_authorization_status: "revoked",
              employee_id: assignment.employee_id,
              employee_name: employee?.name || null,
              device_id: device.device_id || device.id,
              asset_id: device.asset_id || null
            }
          });
        } else {
          await window.LOCTIV_SUPABASE.rpc("terminate_employee_device_assignment", {
            p_assignment_id: assignmentId
          });
        }
        await loadAssignments(activeBody, message, true);
        await loadAssignments(historyBody, document.querySelector("#device-assignment-history-message"), false);
        await refreshDeviceAssignmentChoices?.();
        showActionFeedback("Assignment terminated and device access revoked.");
      } catch (error) {
        message.textContent = error.message || "Unable to terminate this assignment.";
        message.classList.add("is-error");
        button.disabled = false;
      }
    });
  }

  function bindRenderedTabs() {
    document.querySelectorAll(".module-tab").forEach((button) => {
      button.addEventListener("click", () => {
        const tabId = button.dataset.tab;
        if (location.hash.startsWith("#tickets")) {
          sessionStorage.setItem("loctiv-ticket-scope", tabId);
        }
        document.querySelectorAll(".module-tab").forEach((item) => {
          item.classList.toggle("active", item === button);
          item.setAttribute("aria-selected", String(item === button));
        });
        const activePanel = location.hash.startsWith("#tickets")
          && (tabId === "categories" || tabId === "priorities")
          ? "categories"
          : tabId;
        document.querySelectorAll(".module-panel").forEach((panel) => {
          panel.classList.toggle("active", panel.dataset.tabPanel === activePanel);
        });
      });
    });

    document.querySelectorAll("[data-role-access-tab]").forEach((tab) => {
      tab.addEventListener("click", () => {
        const workspace = tab.closest(".role-access-workspace");
        if (!workspace) return;
        workspace.querySelectorAll("[data-role-access-tab]").forEach((item) => {
          const active = item === tab;
          item.classList.toggle("active", active);
          item.setAttribute("aria-selected", String(active));
        });
        workspace.querySelectorAll("[data-role-access-panel]").forEach((panel) => {
          const active = panel.dataset.roleAccessPanel === tab.dataset.roleAccessTab;
          panel.classList.toggle("active", active);
          panel.hidden = !active;
        });
        if (tab.dataset.roleAccessTab === "employee-permissions") {
          initializeIndividualEmployeePermissions();
        }
      });
    });
  }

  function render() {
    const [routeKey, routeQuery = ""] = (location.hash.slice(1) || "dashboard").split("?");
    const key = routeKey || "dashboard";
    if (authenticatedPermissions && !canAccessRoute(key)) {
      const fallbackRoute = activeNavigation[0]?.[0];
      if (fallbackRoute) {
        location.hash = fallbackRoute;
      } else {
        document.querySelector("#view").innerHTML =
          '<section class="empty-state"><h2>Access restricted</h2><p>Your administrator has not granted access to any dashboard modules.</p></section>';
      }
      return;
    }
    const ticketId = key === "tickets" ? new URLSearchParams(routeQuery).get("ticketId") : null;
    refreshDeviceAssignmentChoices = null;
    let buildAnalyticsExportSheets = null;
    if (window.loctivClockInterval) {
      window.clearInterval(window.loctivClockInterval);
      window.loctivClockInterval = null;
    }
    if (window.loctivTicketRefreshInterval) {
      window.clearInterval(window.loctivTicketRefreshInterval);
      window.loctivTicketRefreshInterval = null;
    }
    document.querySelectorAll(".nav-link").forEach((link) => {
      link.classList.toggle("active", link.dataset.view === key);
    });
    document.querySelector("#view").innerHTML = key === "tickets" && ticketId
      ? ticketDetailsPageView()
      : pageHeaderView(key) + (
        key === "dashboard" ? dashboardView()
        : key === "audit-trail" ? auditTrailView()
        : key === "profile" ? profileView()
        : tabView(key));

    bindRenderedTabs();
    loadDashboardNotifications();

    if (key === "tickets" && ticketId) {
      initializeTicketDetails(ticketId);
    }

    try {
      const pendingTarget = readPendingNotificationNavigation();
      if (pendingTarget?.route === key) {
        document.querySelectorAll(".module-tab").forEach((button) => {
          const active = button.dataset.tab === pendingTarget.tab;
          button.classList.toggle("active", active);
          button.setAttribute("aria-selected", String(active));
        });
        document.querySelectorAll(".module-panel").forEach((panel) => {
          panel.classList.toggle("active", panel.dataset.tabPanel === pendingTarget.tab);
        });
      }
    } catch (error) {
      showNotificationNavigationMessage(error.message);
    }

    if (key === "profile") bindProfileActions();
    if (key === "audit-trail") initializeAuditTrail();
    if (key === "employees") initializeEmployeeDirectory();
    if (key === "assign-device") {
      initializeDeviceRegistrationRequests();
      initializeDemoDeviceAssignment();
      initializeDeviceAssignments();
    }
    if (key === "devices") {
      initializeLaptopRegistration();
      loadLaptopInventory();
    }
    if (key === "tickets") {
      document.querySelectorAll(".ticket-operations").forEach(initializeTicketOperations);
      initializeTicketConfiguration();
    }
    if (key === "dashboard") {
      loadDashboardDemoData();
      loadDashboardLiveMetrics();
      loadDashboardMonitoringStatuses();
      loadDashboardRecentActivities();
      const timeElement = document.querySelector("#philippines-clock-time");
      const dateElement = document.querySelector("#philippines-clock-date");
      const timeZone = activeSystemPreferences.time_zone;
      const usageChart = document.querySelector("#dashboard-website-time-chart");
      const usageNote = document.querySelector("#dashboard-website-usage-note");
      const currentDateParts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
      const currentDate = new Date(Date.UTC(
        Number(currentDateParts.year),
        Number(currentDateParts.month) - 1,
        Number(currentDateParts.day)
      ));
      const trendDays = activeDashboardDefaults.date_range_days;
      const trendDates = Array.from({ length: trendDays }, (_, index) => {
        const date = new Date(currentDate);
        date.setUTCDate(currentDate.getUTCDate() - trendDays + 1 + index);
        const label = formatSystemDate(date, "UTC");
        return { date, label, key: date.toISOString().slice(0, 10), seconds: 0 };
      });
      usageChart.style.gridTemplateColumns = `repeat(${trendDays}, minmax(52px, 1fr))`;
      const renderDashboardWebsiteUsage = () => {
        const maxSeconds = Math.max(1, ...trendDates.map((item) => item.seconds));
        usageChart.innerHTML = trendDates.map((item) => {
          const height = item.seconds ? Math.max(3, item.seconds / maxSeconds * 100) : 3;
          const minutes = Math.round(item.seconds / 60);
          const time = minutes < 60
            ? `${minutes}m`
            : `${Math.floor(minutes / 60)}h${minutes % 60 ? ` ${minutes % 60}m` : ""}`;
          return `
            <div class="website-time-day">
              <strong>${time}</strong>
              <span class="website-time-column" aria-hidden="true"><span style="height:${height}%;${item.seconds ? "background:var(--primary);" : ""}"></span></span>
              <time>${escapeHtml(item.label)}</time>
            </div>
          `;
        }).join("");
      };
      const loadDashboardWebsiteUsage = async () => {
        try {
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            const demoEmployees = readDemoEmployees().length;
            trendDates.forEach((day, index) => {
              const daysAgo = trendDates.length - index - 1;
              for (let employeeIndex = 0; employeeIndex < demoEmployees; employeeIndex += 1) {
                const visits = 2 + ((daysAgo + employeeIndex) % 3);
                for (let visit = 0; visit < visits; visit += 1) {
                  day.seconds += 90 + ((daysAgo * 43 + employeeIndex * 67 + visit * 121) % 1100);
                }
              }
            });
            usageNote.textContent = "Sample demo time-spent data — illustrative, not live activity.";
            renderDashboardWebsiteUsage();
            return;
          }
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in to load website time spent.");
          const start = trendDates[0].key;
          const endDate = offsetScheduleDate(trendDates[trendDates.length - 1].key, 1);
          const usage = await window.LOCTIV_SUPABASE.query("website_usage_logs", {
            select: "visited_at,duration_seconds",
            visited_at: `gte.${localDateTimeToUtc(start, timeZone).toISOString()}`,
            and: `(visited_at.lt.${localDateTimeToUtc(endDate, timeZone).toISOString()})`,
            order: "visited_at.asc"
          }, session);
          const secondsByDay = new Map(trendDates.map((item) => [item.key, 0]));
          usage.forEach((record) => {
            const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
              timeZone,
              year: "numeric",
              month: "2-digit",
              day: "2-digit"
            }).formatToParts(new Date(record.visited_at)).map(({ type, value }) => [type, value]));
            const key = `${parts.year}-${parts.month}-${parts.day}`;
            if (secondsByDay.has(key)) {
              secondsByDay.set(key, secondsByDay.get(key) + Math.max(0, Number(record.duration_seconds) || 0));
            }
          });
          trendDates.forEach((item) => { item.seconds = secondsByDay.get(item.key) || 0; });
          usageNote.textContent = usage.length
            ? `Daily time spent from website usage logs for the last ${trendDays} days.`
            : `No website time records for the last ${trendDays} days.`;
          renderDashboardWebsiteUsage();
        } catch (error) {
          usageNote.textContent = error.message || "Unable to load website time spent.";
          usageNote.classList.add("is-error");
        }
      };
      loadDashboardWebsiteUsage();
      const updatePhilippinesClock = () => {
        const now = new Date();
        timeElement.textContent = formatSystemTime(now, { seconds: true });
        const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(now);
        dateElement.textContent = `${weekday}, ${formatSystemDate(now)}`;
      };
      updatePhilippinesClock();
      window.loctivClockInterval = window.setInterval(updatePhilippinesClock, 1000);
    }

    if (key === "analytics") {
      const dateParts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Manila",
        year: "numeric",
        month: "numeric",
        day: "numeric"
      }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
      const endDate = new Date(Date.UTC(
        Number(dateParts.year),
        Number(dateParts.month) - 1,
        Number(dateParts.day)
      ));
      const startDate = new Date(endDate);
      startDate.setUTCDate(startDate.getUTCDate() - 6);
      const dateFrom = document.querySelector("#analytics-date-from");
      const dateTo = document.querySelector("#analytics-date-to");
      const groupBy = document.querySelector("#analytics-group-by");
      const timeChart = document.querySelector("#website-time-chart");
      const emptyNote = document.querySelector("#website-time-empty");
      const employeeSelect = document.querySelector("#analytics-employee-select");
      addEmployeeSelectSearch(employeeSelect);
      const employeeChart = document.querySelector("#analytics-employee-chart");
      const employeeDescription = document.querySelector("#analytics-employee-description");
      const employeeStatusChart = document.querySelector("#analytics-employee-status-chart");
      const employeeStatusLegend = document.querySelector("#analytics-employee-status-legend");
      const employeeStatusNote = document.querySelector("#analytics-employee-status-note");
      const employeeConnectionChart = document.querySelector("#analytics-employee-connection-chart");
      const employeeConnectionLegend = document.querySelector("#analytics-employee-connection-legend");
      const employeeConnectionNote = document.querySelector("#analytics-employee-connection-note");
      const analyticsWorkingTime = document.querySelector("#analytics-working-time");
      const analyticsIdleTime = document.querySelector("#analytics-idle-time");
      const analyticsDataNote = document.querySelector("#analytics-data-note");
      const analyticsTotalTime = document.querySelector("#analytics-total-time");
      const analyticsTotalTimeNote = document.querySelector("#analytics-total-time-note");
      const analyticsTotalData = document.querySelector("#analytics-total-data");
      const analyticsTotalDataNote = document.querySelector("#analytics-total-data-note");
      const analyticsUniqueSites = document.querySelector("#analytics-unique-sites");
      const analyticsUniqueSitesNote = document.querySelector("#analytics-unique-sites-note");
      const mostVisitedChart = document.querySelector("#analytics-most-visited");
      const timeConsumptionChart = document.querySelector("#analytics-time-consumption");
      const dataConsumptionChart = document.querySelector("#analytics-data-consumption");
      const attemptsDonut = document.querySelector("#analytics-attempts-donut");
      const attemptsTotal = document.querySelector("#analytics-attempts-total");
      const attemptsLegend = document.querySelector("#analytics-attempts-legend");
      const attemptsNote = document.querySelector("#analytics-attempts-note");
      const blockedSitesBody = document.querySelector("#analytics-blocked-sites-body");
      const blockedSitesNote = document.querySelector("#analytics-blocked-sites-note");
      const analyticsEmployees = demoAnalyticsEmployees;
      let employeeRows = [];
      let usageRows = [];
      let dataUsageRows = [];
      let employeeStatusRows = [];
      let employeeConnectionRows = [];
      let workSessionTimeTotals = { working_seconds: 0, idle_seconds: 0 };
      let analyticsBuckets = [];
      let employeeRequestId = 0;
      dateTo.value = endDate.toISOString().slice(0, 10);
      dateFrom.value = startDate.toISOString().slice(0, 10);

      const manilaDateKey = (date) => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Manila",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).formatToParts(new Date(date)).map(({ type, value }) => [type, value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
      };

      const demoUsageRows = createDemoAnalyticsUsageRows(endDate);

      const displayEmployeeChartMessage = (message) => {
        employeeChart.innerHTML = `
          <span class="analytics-chart-empty" aria-live="polite">${escapeHtml(message)}</span>
          <div class="analytics-chart-grid" aria-hidden="true">
            <span></span><span></span><span></span><span></span><span></span>
          </div>
        `;
      };

      const renderMiniChart = (chart, entries, valueText) => {
        const ranked = entries.filter((entry) => entry.value > 0)
          .sort((left, right) => right.value - left.value || left.label.localeCompare(right.label))
          .slice(0, 6);
        if (!ranked.length) {
          chart.innerHTML = `
            <span class="analytics-chart-empty">No data for this date range.</span>
            <div class="analytics-chart-grid" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
          `;
          return;
        }
        const maxValue = ranked[0].value;
        chart.innerHTML = `
          <div class="analytics-bar-list">
            ${ranked.map((entry) => `
              <div class="analytics-bar-row">
                <span class="analytics-bar-label" title="${escapeHtml(entry.label)}">${escapeHtml(entry.label)}</span>
                <span class="analytics-bar-track"><span style="width:${Math.max(4, entry.value / maxValue * 100)}%"></span></span>
                <strong class="analytics-bar-value">${escapeHtml(valueText(entry.value))}</strong>
              </div>
            `).join("")}
          </div>
          <div class="analytics-chart-grid" aria-hidden="true"><span></span><span></span><span></span><span></span><span></span></div>
        `;
      };

      const formatDuration = (seconds) => {
        const totalMinutes = Math.round(seconds / 60);
        if (totalMinutes < 60) return `${totalMinutes}m`;
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        return minutes ? `${hours}h ${minutes}m` : `${hours}h`;
      };

      const renderAnalyticsData = () => {
        const filteredUsage = usageRows.filter((usage) => {
          const date = manilaDateKey(usage.visited_at);
          return date >= dateFrom.value && date <= dateTo.value;
        });
        const filteredDataUsage = dataUsageRows.filter((usage) => {
          const date = manilaDateKey(usage.recorded_at);
          return date >= dateFrom.value && date <= dateTo.value;
        });
        const totalSeconds = filteredUsage.reduce((sum, usage) => sum + Math.max(0, Number(usage.duration_seconds) || 0), 0);
        const totalBytes = filteredDataUsage.reduce((sum, usage) => sum + Math.max(0, Number(usage.data_bytes) || 0), 0);
        const uniqueDomains = new Set(filteredUsage.map((usage) => usage.domain).filter(Boolean));
        analyticsTotalTime.textContent = formatDuration(totalSeconds);
        analyticsTotalTimeNote.textContent = `${filteredUsage.length} tracked visits`;
        const dataUsageTracked = !window.LOCTIV_SUPABASE.isConfigured()
          || filteredDataUsage.length > 0;
        analyticsTotalData.textContent = dataUsageTracked
          ? `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`
          : "Not tracked";
        analyticsTotalDataNote.textContent = dataUsageTracked
          ? "Estimated received bytes from browser response headers"
          : "No live browser byte records for this date range";
        analyticsUniqueSites.textContent = String(uniqueDomains.size);
        analyticsUniqueSitesNote.textContent = "Distinct domains visited";
        emptyNote.hidden = filteredUsage.length > 0;
        emptyNote.textContent = filteredUsage.length
          ? ""
          : `No usage records are available from ${dateFrom.value} to ${dateTo.value}.`;

        const visitsByDomain = new Map();
        const timeByDomain = new Map();
        const dataByDomain = new Map();
        filteredUsage.forEach((usage) => {
          const domain = usage.domain || "Unknown website";
          visitsByDomain.set(domain, (visitsByDomain.get(domain) || 0) + 1);
          timeByDomain.set(domain, (timeByDomain.get(domain) || 0) + Math.max(0, Number(usage.duration_seconds) || 0));
        });
        filteredDataUsage.forEach((usage) => {
          const domain = usage.domain || "Unknown website";
          dataByDomain.set(domain, (dataByDomain.get(domain) || 0) + Math.max(0, Number(usage.data_bytes) || 0));
        });
        renderMiniChart(mostVisitedChart, [...visitsByDomain].map(([label, value]) => ({ label, value })), (value) => String(value));
        renderMiniChart(timeConsumptionChart, [...timeByDomain].map(([label, value]) => ({ label, value })), formatDuration);
        renderMiniChart(
          dataConsumptionChart,
          dataUsageTracked ? [...dataByDomain].map(([label, value]) => ({ label, value })) : [],
          (value) => `${(value / (1024 * 1024)).toFixed(1)} MB`
        );

        const attempts = filteredUsage.reduce((counts, usage) => {
          counts[usage.blocked ? "blocked" : "allowed"] += 1;
          return counts;
        }, { allowed: 0, blocked: 0 });
        const attemptTotal = attempts.allowed + attempts.blocked;
        const blockedAngle = attemptTotal ? attempts.blocked / attemptTotal * 360 : 0;
        attemptsDonut.style.background = attemptTotal
          ? `conic-gradient(#64748B 0deg ${blockedAngle}deg, #8B5CF6 ${blockedAngle}deg 360deg)`
          : "conic-gradient(color-mix(in srgb, var(--border) 48%, var(--card)) 0deg 360deg)";
        attemptsDonut.setAttribute("aria-label", `Website attempts: ${attempts.allowed} allowed and ${attempts.blocked} blocked`);
        attemptsTotal.textContent = String(attemptTotal);
        attemptsLegend.innerHTML = `
          <li><span class="legend-dot legend-allowed"></span><span>Allowed visits tracked</span><strong>${attempts.allowed}</strong></li>
          <li><span class="legend-dot legend-blocked"></span><span>Blocked attempts</span><strong>${attempts.blocked}</strong></li>
        `;
        attemptsNote.textContent = window.LOCTIV_SUPABASE.isConfigured()
          ? "Counts use the blocked flag in recorded website usage; separate blocked-attempt events are not included."
          : "Sample demo counts are illustrative, not live blocked-attempt events.";

        const blockedAttemptsByDomain = new Map();
        filteredUsage.forEach((usage) => {
          if (!usage.blocked) return;
          const domain = String(usage.normalized_domain || usage.domain || "").trim();
          if (!domain) return;
          blockedAttemptsByDomain.set(domain, (blockedAttemptsByDomain.get(domain) || 0) + 1);
        });
        const blockedSites = [...blockedAttemptsByDomain]
          .sort(([leftDomain, leftCount], [rightDomain, rightCount]) =>
            rightCount - leftCount || leftDomain.localeCompare(rightDomain)
          );
        const blockedAttemptCount = blockedSites.reduce((total, [, count]) => total + count, 0);
        blockedSitesBody.innerHTML = blockedSites.length
          ? blockedSites.map(([domain, count]) => `
            <tr><td>${escapeHtml(domain)}</td><td>${count}</td></tr>
          `).join("")
          : '<tr><td colspan="2" class="analytics-table-empty">No blocked website attempts for this date range.</td></tr>';
        blockedSitesNote.textContent = window.LOCTIV_SUPABASE.isConfigured()
          ? `${blockedAttemptCount} blocked attempts across ${blockedSites.length} websites.`
          : `${blockedAttemptCount} sample blocked attempts across ${blockedSites.length} websites.`;

        const bucketTotals = new Map(analyticsBuckets.map((bucket) => [bucket.key, 0]));
        filteredUsage.forEach((usage) => {
          const date = manilaDateKey(usage.visited_at);
          const dateObject = new Date(`${date}T00:00:00Z`);
          let key;
          if (groupBy.value.toLowerCase() === "monthly") {
            key = date.slice(0, 7);
          } else if (groupBy.value.toLowerCase() === "weekly") {
            const start = new Date(`${dateFrom.value}T00:00:00Z`);
            const offset = Math.floor((dateObject - start) / (7 * 86400000));
            key = `week-${offset}`;
          } else {
            key = date;
          }
          if (bucketTotals.has(key)) bucketTotals.set(key, bucketTotals.get(key) + Math.max(0, Number(usage.duration_seconds) || 0));
        });
        const maxBucketSeconds = Math.max(1, ...bucketTotals.values());
        timeChart.setAttribute("aria-label", `Website time spent chart, grouped ${groupBy.value.toLowerCase()}.`);
        timeChart.style.gridTemplateColumns = `repeat(${analyticsBuckets.length}, minmax(52px, 1fr))`;
        timeChart.innerHTML = analyticsBuckets.map((bucket) => {
          const seconds = bucketTotals.get(bucket.key) || 0;
          const height = seconds ? Math.max(3, seconds / maxBucketSeconds * 100) : 3;
          return `
            <div class="website-time-day">
              <strong>${formatDuration(seconds)}</strong>
              <span class="website-time-column" aria-hidden="true"><span style="height:${height}%;${seconds ? "background:var(--primary);" : ""}"></span></span>
              <time>${escapeHtml(bucket.label)}</time>
            </div>
          `;
        }).join("");
      };

      const renderStatusDistribution = (chart, legend, labels, counts, colors, description) => {
        const countMap = Array.isArray(counts)
          ? Object.fromEntries(labels.map((label, index) => [label, Number(counts[index] || 0)]))
          : counts || {};
        const total = labels.reduce((sum, label) => sum + Number(countMap[label] || 0), 0);
        chart.querySelector("strong").textContent = String(total);
        let currentAngle = 0;
        const segments = labels.filter((label) => countMap[label] > 0).map((label) => {
          const nextAngle = currentAngle + countMap[label] / (total || 1) * 360;
          const segment = `${colors[label]} ${currentAngle}deg ${nextAngle}deg`;
          currentAngle = nextAngle;
          return segment;
        });
        chart.style.background = segments.length
          ? `conic-gradient(${segments.join(", ")})`
          : "conic-gradient(var(--border) 0deg 360deg)";
        chart.setAttribute("aria-label", `${description}. ${labels.map((label) => `${label}: ${countMap[label] || 0}`).join(", ")}`);
        legend.innerHTML = labels.map((label) => `
          <li><span class="status-swatch status-${label.toLowerCase().replaceAll(" ", "-")}"></span><span>${label}</span><strong>${countMap[label] || 0}</strong></li>
        `).join("");
      };

      const loadEmployeeStatus = async (strict = false) => {
        const sessionLabels = ["Working", "Idle", "Lunch Break", "Overtime", "Extended Session", "Clocked Out", "Off Duty"];
        const sessionColors = {
          "Working": "#22c55e",
          "Idle": "#f59e0b",
          "Lunch Break": "#3b82f6",
          "Overtime": "#a855f7",
          "Extended Session": "#f97316",
          "Clocked Out": "#9296d1",
          "Off Duty": "#64748b"
        };
        const connectionLabels = ["Connected", "Disconnected", "Unregistered"];
        const connectionColors = { Connected: "#22c55e", Disconnected: "#ef4444", Unregistered: "#64748b" };
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          employeeStatusRows = analyticsEmployees.map((employee) => ({
            employee_id: employee.id,
            employee_name: employee.name,
            status: employee.status
          }));
          const sessionCounts = Object.fromEntries(sessionLabels.map((label) => [
            label, employeeStatusRows.filter((employee) => employee.status === label).length
          ]));
          const demoConnections = ["Connected", "Connected", "Disconnected"];
          employeeConnectionRows = analyticsEmployees.map((employee, index) => ({
            employee_id: employee.id,
            employee_name: employee.name,
            status: demoConnections[index % demoConnections.length]
          }));
          const connectionCounts = Object.fromEntries(connectionLabels.map((label) => [
            label, employeeConnectionRows.filter((employee) => employee.status === label).length
          ]));
          renderStatusDistribution(employeeStatusChart, employeeStatusLegend, sessionLabels, sessionCounts, sessionColors, "Sample employee work-session chart");
          renderStatusDistribution(employeeConnectionChart, employeeConnectionLegend, connectionLabels, connectionCounts, connectionColors, "Sample employee connection chart");
          employeeStatusNote.textContent = "Sample work-session statuses for demo purposes.";
          employeeConnectionNote.textContent = "Sample connection statuses for demo purposes.";
          return;
        }

        employeeStatusNote.textContent = "Loading live employee work-session statuses…";
        employeeConnectionNote.textContent = "Loading live employee connection statuses…";
        try {
          const { workSessionRows, connectionRows } = await loadEmployeeMonitoringStatusRows();
          employeeStatusRows = workSessionRows;
          employeeConnectionRows = connectionRows;
          const sessionCounts = Object.fromEntries(sessionLabels.map((label) => [
            label, employeeStatusRows.filter((employee) => employee.status === label).length
          ]));
          const connectionCounts = Object.fromEntries(connectionLabels.map((label) => [
            label, employeeConnectionRows.filter((employee) => employee.status === label).length
          ]));
          renderStatusDistribution(employeeStatusChart, employeeStatusLegend, sessionLabels, sessionCounts, sessionColors, "Employee work-session chart");
          renderStatusDistribution(employeeConnectionChart, employeeConnectionLegend, connectionLabels, connectionCounts, connectionColors, "Employee connection chart");
          employeeStatusNote.textContent = workSessionRows.length
            ? "Work-session status comes from the latest session record and is independent of connectivity."
            : "No employee records are available.";
          employeeConnectionNote.textContent = connectionRows.length
            ? "Connected means an approved device has sent a heartbeat within two minutes."
            : "No employee records are available.";
        } catch (error) {
          employeeStatusRows = [];
          employeeConnectionRows = [];
          employeeStatusNote.textContent = error.message || "Unable to load employee statuses from Supabase.";
          employeeConnectionNote.textContent = error.message || "Unable to load employee statuses from Supabase.";
          if (strict) throw error;
        }
      };

      buildAnalyticsExportSheets = async () => {
        if (!dateFrom.value || !dateTo.value || dateFrom.value > dateTo.value) {
          throw new Error("Choose a valid Analytics date range before exporting.");
        }
        const selectedEmployeeId = employeeSelect.value;
        await Promise.all([loadEmployeeUsage(true), loadEmployeeStatus(true)]);
        if (selectedEmployeeId && [...employeeSelect.options].some((option) => option.value === selectedEmployeeId)) {
          employeeSelect.value = selectedEmployeeId;
        }

        const dateRangeUsage = usageRows.filter((usage) => {
          const date = manilaDateKey(usage.visited_at);
          return date >= dateFrom.value && date <= dateTo.value;
        });
        const dateRangeDataUsage = dataUsageRows.filter((usage) => {
          const date = manilaDateKey(usage.recorded_at);
          return date >= dateFrom.value && date <= dateTo.value;
        });
        const employeeById = new Map(employeeRows.map((employee) => [employee.id, employee]));
        const selectedEmployee = employeeById.get(selectedEmployeeId);
        const rangeUsage = selectedEmployeeId
          ? dateRangeUsage.filter((usage) => usage.employee_id === selectedEmployeeId)
          : dateRangeUsage;
        const rangeDataUsage = selectedEmployeeId
          ? dateRangeDataUsage.filter((usage) => usage.employee_id === selectedEmployeeId)
          : dateRangeDataUsage;
        const employeeUsage = rangeUsage;
        const sumBy = (rows, getKey, getValue) => {
          const totals = new Map();
          rows.forEach((row) => {
            const key = getKey(row);
            totals.set(key, (totals.get(key) || 0) + getValue(row));
          });
          return totals;
        };
        const domainVisits = sumBy(rangeUsage, (usage) => usage.domain || "Unknown website", () => 1);
        const domainSeconds = sumBy(
          rangeUsage,
          (usage) => usage.domain || "Unknown website",
          (usage) => Math.max(0, Number(usage.duration_seconds) || 0)
        );
        const hasDataUsage = !window.LOCTIV_SUPABASE.isConfigured() || rangeDataUsage.length > 0;
        const domainBytes = hasDataUsage
          ? sumBy(
            rangeDataUsage,
            (usage) => usage.domain || "Unknown website",
            (usage) => Math.max(0, Number(usage.data_bytes) || 0)
          )
          : new Map();
        const employeeUsageRecords = [...employeeUsage]
          .sort((left, right) => new Date(right.visited_at) - new Date(left.visited_at))
          .map((usage) => {
            const durationSeconds = Math.max(0, Number(usage.duration_seconds) || 0);
            return {
              employee: employeeById.get(usage.employee_id)?.name || "Unknown employee",
              website: usage.domain || "Unknown website",
              visited_at: usage.visited_at,
              duration: formatDuration(durationSeconds),
              duration_seconds: durationSeconds,
              blocked: Boolean(usage.blocked)
            };
          });

        const group = groupBy.value.toLowerCase();
        const start = new Date(`${dateFrom.value}T00:00:00Z`);
        const end = new Date(`${dateTo.value}T00:00:00Z`);
        const dayCount = Math.floor((end - start) / 86400000) + 1;
        const timeBuckets = new Map();
        for (let offset = 0; offset < dayCount; offset += 1) {
          const date = new Date(start);
          date.setUTCDate(date.getUTCDate() + offset);
          const dateKey = date.toISOString().slice(0, 10);
          const bucketKey = group === "monthly"
            ? dateKey.slice(0, 7)
            : group === "weekly"
              ? `week-${Math.floor(offset / 7)}`
              : dateKey;
          if (!timeBuckets.has(bucketKey)) {
            const labelDate = group === "monthly"
              ? new Date(`${bucketKey}-01T00:00:00Z`)
              : date;
            timeBuckets.set(bucketKey, {
              label: group === "monthly"
                ? new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" }).format(labelDate)
                : formatSystemDate(dateKey),
              seconds: 0
            });
          }
        }
        rangeUsage.forEach((usage) => {
          const dateKey = manilaDateKey(usage.visited_at);
          const offset = Math.floor((Date.parse(`${dateKey}T00:00:00Z`) - start) / 86400000);
          const bucketKey = group === "monthly"
            ? dateKey.slice(0, 7)
            : group === "weekly"
              ? `week-${Math.floor(offset / 7)}`
              : dateKey;
          const bucket = timeBuckets.get(bucketKey);
          if (bucket) bucket.seconds += Math.max(0, Number(usage.duration_seconds) || 0);
        });
        const blockedAttempts = rangeUsage.filter((usage) => usage.blocked).length;
        const allowedAttempts = rangeUsage.length - blockedAttempts;
        const employeeStatusRecords = employeeStatusRows
          .filter((item) => !selectedEmployeeId || item.employee_id === selectedEmployeeId)
          .map((item) => ({
            employee: item.employee_name,
            status: item.status
          }));
        const employeeConnectionRecords = employeeConnectionRows
          .filter((item) => !selectedEmployeeId || item.employee_id === selectedEmployeeId)
          .map((item) => ({ employee: item.employee_name, connection: item.status }));
        return [
          {
            name: "Website Time Spent",
            records: [...timeBuckets.values()].map((bucket) => ({
              period: bucket.label,
              time_spent_seconds: bucket.seconds,
              time_spent: formatDuration(bucket.seconds)
            })),
            columns: [["period", "Period"], ["time_spent", "Time Spent"], ["time_spent_seconds", "Time Spent (Seconds)"]]
          },
          {
            name: "Website Usage by Employee",
            records: employeeUsageRecords,
            columns: [["employee", "Employee"], ["website", "Website"], ["visited_at", "Visited At"], ["duration", "Time Spent"], ["duration_seconds", "Time Spent (Seconds)"], ["blocked", "Blocked"]]
          },
          {
            name: "Most Visited Websites",
            records: [...domainVisits.entries()]
              .map(([website, visits]) => ({ website, visits }))
              .sort((left, right) => right.visits - left.visits || left.website.localeCompare(right.website)),
            columns: [["website", "Website"], ["visits", "Visits"]]
          },
          {
            name: "Website Time Consumption",
            records: [...domainSeconds.entries()]
              .map(([website, time_spent_seconds]) => ({ website, time_spent_seconds, time_spent: formatDuration(time_spent_seconds) }))
              .sort((left, right) => right.time_spent_seconds - left.time_spent_seconds || left.website.localeCompare(right.website)),
            columns: [["website", "Website"], ["time_spent", "Time Spent"], ["time_spent_seconds", "Time Spent (Seconds)"]]
          },
          {
            name: "Data Usage by Website",
            records: hasDataUsage
              ? [...domainBytes.entries()]
                .map(([website, data_bytes]) => ({ website, data_bytes, data_usage_mb: (data_bytes / (1024 * 1024)).toFixed(2) }))
                .sort((left, right) => right.data_bytes - left.data_bytes || left.website.localeCompare(right.website))
              : [{ website: "No live browser byte records", data_bytes: "", data_usage_mb: "" }],
            columns: [["website", "Website"], ["data_bytes", "Data Usage (Bytes)"], ["data_usage_mb", "Data Usage (MB)"]]
          },
          {
            name: "Employee Status",
            records: employeeStatusRecords,
            columns: [["employee", "Employee"], ["status", "Status"]]
          },
          {
            name: "Employee Connection",
            records: employeeConnectionRecords,
            columns: [["employee", "Employee"], ["connection", "Connection"]]
          },
          {
            name: "Work Session Time",
            records: [
              { status: "Working", seconds: workSessionTimeTotals.working_seconds, duration: formatDuration(workSessionTimeTotals.working_seconds) },
              { status: "Idle", seconds: workSessionTimeTotals.idle_seconds, duration: formatDuration(workSessionTimeTotals.idle_seconds) }
            ],
            columns: [["status", "Status"], ["duration", "Duration"], ["seconds", "Duration (Seconds)"]]
          },
          {
            name: "Blocked vs Allowed Attempts",
            records: [
              { attempt_type: "Allowed", attempts: allowedAttempts },
              { attempt_type: "Blocked", attempts: blockedAttempts }
            ],
            columns: [["attempt_type", "Attempt Type"], ["attempts", "Attempts"]]
          }
        ];
      };

      const renderEmployeeChart = () => {
        const selectedEmployeeId = employeeSelect.value;
        const selectedEmployee = employeeRows.find((employee) => employee.id === selectedEmployeeId);
        const rangeUsage = usageRows.filter((usage) => {
          const date = manilaDateKey(usage.visited_at);
          return date >= dateFrom.value && date <= dateTo.value;
        });
        const filteredUsage = selectedEmployeeId
          ? rangeUsage.filter((usage) => usage.employee_id === selectedEmployeeId)
          : rangeUsage;
        const isEmployeeDetail = Boolean(selectedEmployee);
        employeeDescription.textContent = isEmployeeDetail
          ? `Website visits by domain for ${selectedEmployee.name}.`
          : "Compare employee visit totals for the selected date range.";

        const totals = new Map();
        filteredUsage.forEach((usage) => {
          const label = isEmployeeDetail
            ? (usage.domain || "Unknown website")
            : (employeeRows.find((employee) => employee.id === usage.employee_id)?.name || "Unknown employee");
          const current = totals.get(label) || { visits: 0, seconds: 0 };
          current.visits += 1;
          current.seconds += Math.max(0, Number(usage.duration_seconds) || 0);
          totals.set(label, current);
        });

        const ranked = [...totals.entries()]
          .map(([label, total]) => ({ label, ...total }))
          .sort((left, right) => right.visits - left.visits || left.label.localeCompare(right.label))
          .slice(0, 6);
        if (!ranked.length) {
          const message = selectedEmployee
            ? `No website usage records for ${selectedEmployee.name} in this date range.`
            : "No website usage records for connected employees in this date range.";
          displayEmployeeChartMessage(message);
          return;
        }

        const maxVisits = ranked[0].visits;
        employeeChart.innerHTML = `
          <div class="analytics-bar-list">
            ${ranked.map((item) => `
              <div class="analytics-bar-row">
                <span class="analytics-bar-label" title="${escapeHtml(item.label)}">${escapeHtml(item.label)}</span>
                <span class="analytics-bar-track"><span style="width:${Math.max(4, item.visits / maxVisits * 100)}%"></span></span>
                <strong class="analytics-bar-value">${item.visits}</strong>
              </div>
            `).join("")}
          </div>
          <div class="analytics-chart-grid" aria-hidden="true">
            <span></span><span></span><span></span><span></span><span></span>
          </div>
        `;
      };

      const manilaBoundary = (date, nextDay) => {
        const [year, month, day] = date.split("-").map(Number);
        const boundary = new Date(Date.UTC(year, month - 1, day + (nextDay ? 1 : 0)) - 8 * 60 * 60 * 1000);
        return boundary.toISOString();
      };

      const loadEmployeeUsage = async (strict = false) => {
        const requestId = ++employeeRequestId;
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          employeeRows = analyticsEmployees.map(({ id, name }) => ({ id, name }));
          usageRows = demoUsageRows;
          dataUsageRows = demoUsageRows.map((usage) => ({
            employee_id: usage.employee_id,
            domain: usage.domain,
            recorded_at: usage.visited_at,
            data_bytes: usage.data_bytes
          }));
          workSessionTimeTotals = { working_seconds: 0, idle_seconds: 0 };
          analyticsWorkingTime.textContent = "—";
          analyticsIdleTime.textContent = "—";
          employeeSelect.replaceChildren(new Option("All employees", ""));
          employeeRows.forEach((employee) => employeeSelect.add(new Option(employee.name, employee.id)));
          analyticsDataNote.textContent = "Sample demo analytics — illustrative data, not live employee activity.";
          renderEmployeeChart();
          renderAnalyticsData();
          return;
        }

        analyticsDataNote.textContent = "Loading live analytics from Supabase…";
        displayEmployeeChartMessage("Loading employee website usage…");
        try {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) {
            throw new Error("Sign in with a Supabase administrator account to filter employee usage.");
          }

          const employees = await window.LOCTIV_SUPABASE.query("employees", {
            select: "id,employee_number,profile_id",
            order: "employee_number.asc"
          }, session);
          const profileIds = employees.map((employee) => employee.profile_id).filter(Boolean);
          const profiles = profileIds.length
            ? await window.LOCTIV_SUPABASE.query("profiles", {
              select: "id,full_name,email",
              id: `in.(${profileIds.join(",")})`
            }, session)
            : [];
          const profileById = new Map(profiles.map((profile) => [profile.id, profile]));
          employeeRows = employees.map((employee) => {
            const profile = profileById.get(employee.profile_id);
            return {
              id: employee.id,
              name: profile?.full_name || profile?.email || employee.employee_number || "Unnamed employee"
            };
          });
          const selectedValue = employeeSelect.value;
          employeeSelect.replaceChildren(new Option("All employees", ""));
          employeeRows.forEach((employee) => {
            employeeSelect.add(new Option(employee.name, employee.id));
          });
          employeeSelect.value = employeeRows.some((employee) => employee.id === selectedValue)
            ? selectedValue
            : "";

          if (!employees.length) {
            usageRows = [];
            dataUsageRows = [];
            workSessionTimeTotals = { working_seconds: 0, idle_seconds: 0 };
            analyticsWorkingTime.textContent = formatDuration(0);
            analyticsIdleTime.textContent = formatDuration(0);
            displayEmployeeChartMessage("No employee records are available for this administrator.");
            return;
          }

          const [nextUsageRows, nextDataUsageRows, timeTotals] = await Promise.all([
            window.LOCTIV_SUPABASE.query("website_usage_logs", {
              select: "employee_id,domain,normalized_domain,visited_at,duration_seconds,blocked",
              visited_at: `gte.${manilaBoundary(dateFrom.value, false)}`,
              and: `(visited_at.lt.${manilaBoundary(dateTo.value, true)})`,
              order: "visited_at.desc"
            }, session),
            window.LOCTIV_SUPABASE.query("website_data_usage_logs", {
              select: "employee_id,domain,recorded_at,data_bytes",
              recorded_at: `gte.${manilaBoundary(dateFrom.value, false)}`,
              and: `(recorded_at.lt.${manilaBoundary(dateTo.value, true)})`,
              order: "recorded_at.desc"
            }, session),
            window.LOCTIV_SUPABASE.rpc("get_work_session_time_totals", {
              p_from: manilaBoundary(dateFrom.value, false),
              p_to: manilaBoundary(dateTo.value, true)
            }, session)
          ]);
          usageRows = nextUsageRows;
          dataUsageRows = nextDataUsageRows;
          workSessionTimeTotals = {
            working_seconds: Math.max(0, Number(timeTotals?.working_seconds) || 0),
            idle_seconds: Math.max(0, Number(timeTotals?.idle_seconds) || 0)
          };
          analyticsWorkingTime.textContent = formatDuration(workSessionTimeTotals.working_seconds);
          analyticsIdleTime.textContent = formatDuration(workSessionTimeTotals.idle_seconds);
          if (requestId === employeeRequestId) {
            analyticsDataNote.textContent = "Live analytics loaded from Supabase.";
            renderEmployeeChart();
            renderAnalyticsData();
          }
        } catch (error) {
          if (requestId !== employeeRequestId) return;
          employeeRows = [];
          usageRows = [];
          dataUsageRows = [];
          workSessionTimeTotals = { working_seconds: 0, idle_seconds: 0 };
          analyticsWorkingTime.textContent = "—";
          analyticsIdleTime.textContent = "—";
          employeeSelect.replaceChildren(new Option("All employees", ""));
          analyticsDataNote.textContent = error.message || "Unable to load analytics from Supabase.";
          displayEmployeeChartMessage(error.message || "Unable to load employee usage from Supabase.");
          renderAnalyticsData();
          if (strict) throw error;
        }
      };

      const renderAnalyticsRange = () => {
        if (!dateFrom.value || !dateTo.value || dateFrom.value > dateTo.value) {
          dateTo.setCustomValidity("Choose an end date on or after the start date.");
          dateTo.reportValidity();
          timeChart.innerHTML = "";
          return;
        }
        dateTo.setCustomValidity("");

        const from = new Date(`${dateFrom.value}T00:00:00Z`);
        const to = new Date(`${dateTo.value}T00:00:00Z`);
        const group = groupBy.value.toLowerCase();
        const dayCount = Math.floor((to - from) / 86400000) + 1;
        if (group === "daily" && dayCount > 31) {
          dateTo.setCustomValidity("Daily view supports up to 31 days. Choose a shorter range or group by week or month.");
          dateTo.reportValidity();
          timeChart.innerHTML = "";
          return;
        }

        const buckets = [];
        if (group === "monthly") {
          const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
          const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));
          while (cursor <= last) {
            buckets.push(new Date(cursor));
            cursor.setUTCMonth(cursor.getUTCMonth() + 1);
          }
        } else {
          const step = group === "weekly" ? 7 : 1;
          for (let offset = 0; offset < dayCount; offset += step) {
            const date = new Date(from);
            date.setUTCDate(date.getUTCDate() + offset);
            buckets.push(date);
          }
        }

        analyticsBuckets = buckets.map((date, index) => {
          const label = group === "monthly"
            ? new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", year: "numeric" }).format(date)
            : formatSystemDate(date.toISOString().slice(0, 10));
          return {
            label,
            key: group === "monthly"
              ? date.toISOString().slice(0, 7)
              : group === "weekly"
                ? `week-${index}`
                : date.toISOString().slice(0, 10)
          };
        });
        loadEmployeeUsage();
      };

      document.querySelector("#analytics-apply-range").addEventListener("click", () => {
        renderAnalyticsRange();
        if (dateFrom.value && dateTo.value && dateFrom.value <= dateTo.value) {
          showActionFeedback("Analytics date range applied.");
        }
      });
      groupBy.addEventListener("change", renderAnalyticsRange);
      employeeSelect.addEventListener("change", renderEmployeeChart);
      renderAnalyticsRange();
      loadEmployeeStatus();
    }

    if (key === "settings") {
      initializeRoleAccessOverview();
      bindGeneralSettings();
      bindRetentionSettings();
      bindSchedulePolicySettings();
      bindAppearanceSettings();
      bindNotificationSettings();
      bindAppearanceSettings();
      bindPrivacySettings();
      bindOvertimeSettings();
      bindProfileActions();
      initializeTicketConfiguration();
      initializeLaptopLifecyclePermissions();
      initializeTicketConfigurationPermissions();
    }

    if (key === "blocking") {
      const websiteAssignDialog = document.querySelector("#website-assign-dialog");
      const websiteAssignTitle = document.querySelector("#website-assign-title");
      const websiteAssignOpen = document.querySelector("#website-assign-open");
      const websiteAssignClose = document.querySelector("#website-assign-close");
      const websiteAssignCancel = document.querySelector("#website-assign-cancel");
      const websiteAssignBack = document.querySelector("#website-assign-back");
      const websiteAssignContinue = document.querySelector("#website-assign-continue");
      const websiteAssignDescription = document.querySelector("#website-assign-description");
      const websiteAssignCurrentContext = document.querySelector("#website-assign-current-context");
      const websiteAssignContextEmployee = document.querySelector("#website-assign-context-employee");
      const websiteAssignContextTemplate = document.querySelector("#website-assign-context-template");
      const websiteAssignEmployee = document.querySelector("#website-assign-employee");
      const websiteAssignEmployeeTrigger = document.querySelector("#website-assign-employee-trigger");
      const websiteAssignEmployeeValue = document.querySelector("#website-assign-employee-value");
      const websiteAssignEmployeeOptions = document.querySelector("#website-assign-employee-options");
      const websiteAssignEmployeeSearch = document.querySelector("#website-assign-employee-search");
      const websiteAssignEmployeeField = document.querySelector("#website-assign-employee-field");
      const websiteAssignTemplate = document.querySelector("#website-assign-template");
      const websiteAssignTemplateTrigger = document.querySelector("#website-assign-template-trigger");
      const websiteAssignTemplateValue = document.querySelector("#website-assign-template-value");
      const websiteAssignTemplateOptions = document.querySelector("#website-assign-template-options");
      const websiteAssignTemplateEmpty = document.querySelector("#website-assign-template-empty");
      const websiteAssignTemplateField = document.querySelector("#website-assign-template-field");
      const websiteAssignTemplateLabel = document.querySelector("#website-assign-template-label");
      const websiteAssignTemplatePreview = document.querySelector("#website-assign-template-preview");
      const websiteAssignPreviewDescription = document.querySelector("#website-assign-preview-description");
      const websiteAssignPreviewDomains = document.querySelector("#website-assign-preview-domains");
      const websiteAssignReview = document.querySelector("#website-assign-review");
      const websiteAssignReviewEmployee = document.querySelector("#website-assign-review-employee");
      const websiteAssignReviewCurrent = document.querySelector("#website-assign-review-current");
      const websiteAssignReviewNew = document.querySelector("#website-assign-review-new");
      const websiteAssignSave = document.querySelector("#website-assign-save");
      const websiteAssignSaveLabel = document.querySelector("#website-assign-save-label");
      const websiteAssignMessage = document.querySelector("#website-assign-message");
      const websiteAssignmentsBody = document.querySelector("#website-assignments-body");
      const websiteAssignmentsTableWrap = websiteAssignmentsBody.closest(".website-assignment-table-wrap");
      const websiteAssignmentsStatus = document.querySelector("#website-assignments-status");
      const websiteAssignmentViewDialog = document.querySelector("#website-assignment-view-dialog");
      const websiteAssignmentViewTitle = document.querySelector("#website-assignment-view-title");
      const websiteAssignmentViewEmployee = document.querySelector("#website-assignment-view-employee");
      const websiteAssignmentViewContent = document.querySelector("#website-assignment-view-content");
      const websiteAssignmentSearch = document.querySelector("#website-assignment-search");
      const websiteAssignmentTypeFilter = document.querySelector("#website-assignment-type-filter");
      const websiteAssignmentTemplateFilter = document.querySelector("#website-assignment-template-filter");
      const websiteAssignmentStatusFilter = document.querySelector("#website-assignment-status-filter");
      const websiteAssignmentMonthInput = document.querySelector("#website-assignment-month-input");
      const websiteAssignmentMonthTitle = document.querySelector("#website-assignment-month-title");
      const websiteAssignmentMonthRange = document.querySelector("#website-assignment-month-range");
      const websiteAssignmentsPagination = createTablePagination(websiteAssignmentsBody, "active website schedule", 7);
      let allWebsiteAssignments = [];
      let websiteAssignmentsLoadRequest = 0;
      let websiteAssignmentStatusTimer = null;
      const currentWebsiteScheduleDate = () => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Manila",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
      };
      const websiteAssignmentStatus = (assignment, today) => {
        if (assignment.isActive === false) return "";
        if (assignment.startDate && assignment.startDate > today) return "upcoming";
        if (assignment.endDate && assignment.endDate < today) return "expired";
        return "active";
      };
      const dateInWebsiteTimezone = (value) => {
        if (!value) return "";
        if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
        const date = new Date(value);
        if (!Number.isFinite(date.getTime())) return "";
        const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Manila",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).formatToParts(date).map(({ type, value: partValue }) => [type, partValue]));
        return `${parts.year}-${parts.month}-${parts.day}`;
      };
      const currentWebsiteScheduleMonth = () => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Manila",
          year: "numeric",
          month: "2-digit"
        }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
        return `${parts.year}-${parts.month}`;
      };
      const updateWebsiteScheduleMonthLabel = () => {
        const [year, month] = websiteAssignmentMonthInput.value.split("-").map(Number);
        const startDate = new Date(Date.UTC(year, month - 1, 1));
        const endDate = new Date(Date.UTC(year, month, 0));
        websiteAssignmentMonthTitle.textContent = new Intl.DateTimeFormat("en-PH", {
          timeZone: "UTC",
          month: "long",
          year: "numeric"
        }).format(startDate);
        const formatDate = (date) => formatSystemDate(date.toISOString().slice(0, 10));
        websiteAssignmentMonthRange.textContent = `${formatDate(startDate)} – ${formatDate(endDate)}`;
      };
      let editingWebsiteAssignmentId = null;
      let websiteAssignmentEditStep = 1;
      let websiteAssignmentEditContext = null;
      let websiteAssignTemplates = [];
      let websiteAssignmentExcludedTemplateIds = new Set();
      const filterWebsiteAssignments = () => {
        const searchTerm = websiteAssignmentSearch.value.trim().toLocaleLowerCase();
        const typeFilter = websiteAssignmentTypeFilter.value;
        const templateFilter = websiteAssignmentTemplateFilter.value;
        const statusFilter = websiteAssignmentStatusFilter.value;
        const today = currentWebsiteScheduleDate();
        const filtered = allWebsiteAssignments.map((assignment) => ({
          ...assignment,
          status: websiteAssignmentStatus(assignment, today)
        })).filter((assignment) => {
          const matchesSearch = !searchTerm
            || `${assignment.employeeName} ${assignment.employeeNumber || ""} ${assignment.templateName}`.toLocaleLowerCase().includes(searchTerm);
          const matchesType = !typeFilter || assignment.scheduleTypes.some((item) => item.kind === typeFilter);
          const matchesTemplate = !templateFilter || assignment.templateId === templateFilter;
          const matchesStatus = statusFilter === "all" || assignment.status === statusFilter;
          return matchesSearch && matchesType && matchesTemplate && matchesStatus;
        });
        const emptyMessage = allWebsiteAssignments.length
          ? "No schedules match the selected search or filters."
          : "No employee schedules overlap the selected month.";
        renderWebsiteAssignments(filtered, `<tr><td class="blocked-template-empty" colspan="7">${emptyMessage}</td></tr>`);
      };
      const scheduleWebsiteAssignmentStatusRefresh = () => {
        clearTimeout(websiteAssignmentStatusTimer);
        if (!websiteAssignmentsBody.isConnected) return;
        const now = new Date();
        const [year, month, day] = currentWebsiteScheduleDate().split("-").map(Number);
        const nextMidnightManila = Date.UTC(year, month - 1, day + 1) - 8 * 60 * 60 * 1000;
        websiteAssignmentStatusTimer = setTimeout(() => {
          if (!websiteAssignmentsBody.isConnected) return;
          filterWebsiteAssignments();
          scheduleWebsiteAssignmentStatusRefresh();
        }, Math.max(1000, nextMidnightManila - now.getTime() + 50));
      };
      websiteAssignmentSearch.addEventListener("input", filterWebsiteAssignments);
      websiteAssignmentTypeFilter.addEventListener("change", filterWebsiteAssignments);
      websiteAssignmentTemplateFilter.addEventListener("change", filterWebsiteAssignments);
      websiteAssignmentStatusFilter.addEventListener("change", filterWebsiteAssignments);
      document.querySelector("#website-assignment-view-close").addEventListener("click", () => websiteAssignmentViewDialog.close());
      websiteAssignmentViewDialog.querySelector("[data-website-assignment-view-close]").addEventListener("click", () => websiteAssignmentViewDialog.close());
      const syncWebsiteAssignPicker = (select, trigger, value, options, placeholder, searchInput = null) => {
        const selectedOption = select.selectedOptions[0];
        value.textContent = selectedOption?.value ? selectedOption.textContent : placeholder;
        trigger.disabled = select.disabled;
        options.innerHTML = [...select.options].filter((option) => option.value).map((option) => `
          <button class="website-template-select-option" type="button" role="option"
            data-template-value="${escapeHtml(option.value)}"
            aria-selected="${option.selected}">
            ${escapeHtml(option.textContent)}
          </button>
        `).join("");
        if (searchInput) {
          options.prepend(searchInput);
          searchInput.value = "";
        }
      };
      const syncWebsiteAssignEmployeeOptions = () => syncWebsiteAssignPicker(
        websiteAssignEmployee,
        websiteAssignEmployeeTrigger,
        websiteAssignEmployeeValue,
        websiteAssignEmployeeOptions,
        "Choose an employee",
        websiteAssignEmployeeSearch
      );
      const syncWebsiteAssignTemplateOptions = () => syncWebsiteAssignPicker(
        websiteAssignTemplate,
        websiteAssignTemplateTrigger,
        websiteAssignTemplateValue,
        websiteAssignTemplateOptions,
        "Choose a template"
      );
      const setWebsiteAssignTemplateOptions = (excludedTemplateIds = new Set()) => {
        websiteAssignmentExcludedTemplateIds = excludedTemplateIds;
        const availableTemplates = websiteAssignTemplates.filter((template) => !excludedTemplateIds.has(template.id));
        websiteAssignTemplate.replaceChildren(new Option("Choose a template", ""));
        availableTemplates.forEach((template) => websiteAssignTemplate.add(new Option(template.name, template.id)));
        websiteAssignTemplate.disabled = availableTemplates.length === 0;
        websiteAssignTemplateEmpty.hidden = !editingWebsiteAssignmentId || availableTemplates.length > 0;
        websiteAssignTemplate.value = "";
        syncWebsiteAssignTemplateOptions();
      };
      const renderWebsiteAssignTemplatePreview = () => {
        const template = websiteAssignTemplates.find((item) => item.id === websiteAssignTemplate.value);
        websiteAssignTemplatePreview.hidden = !editingWebsiteAssignmentId || websiteAssignmentEditStep !== 1;
        if (!template) {
          websiteAssignPreviewDescription.textContent = "Select a website template to preview its blocked websites.";
          websiteAssignPreviewDomains.innerHTML = "";
          return;
        }
        websiteAssignPreviewDescription.textContent = template.description || "This template blocks the websites listed below.";
        const domains = Array.isArray(template.domains) ? template.domains : [];
        websiteAssignPreviewDomains.innerHTML = domains.length
          ? domains.map((domain) => `<li>${escapeHtml(domain)}</li>`).join("")
          : "<li>No blocked websites in this template.</li>";
      };
      const renderWebsiteAssignReview = () => {
        const template = websiteAssignTemplates.find((item) => item.id === websiteAssignTemplate.value);
        websiteAssignReview.hidden = !editingWebsiteAssignmentId || websiteAssignmentEditStep !== 2;
        if (!template || !websiteAssignmentEditContext) return;
        websiteAssignReviewEmployee.textContent = websiteAssignmentEditContext.employeeName;
        websiteAssignReviewCurrent.textContent = websiteAssignmentEditContext.currentTemplateName;
        websiteAssignReviewNew.textContent = template.name;
      };
      const renderWebsiteAssignEditStep = () => {
        const isEditing = Boolean(editingWebsiteAssignmentId);
        websiteAssignmentEditStep = websiteAssignmentEditStep === 2 ? 2 : 1;
        websiteAssignEmployeeField.hidden = isEditing;
        websiteAssignCurrentContext.hidden = !isEditing || websiteAssignmentEditStep !== 1;
        websiteAssignTemplateField.hidden = isEditing && websiteAssignmentEditStep !== 1;
        websiteAssignTemplateTrigger.classList.toggle("is-primary", isEditing && websiteAssignmentEditStep === 1);
        websiteAssignDescription.textContent = isEditing
          ? websiteAssignmentEditStep === 1
            ? "Review the employee’s current assignment and choose a replacement template."
            : "Review the assignment details below. No changes are made until you confirm."
          : "Choose an employee and a blocked website template. Scheduled dates and shifts come from the employee’s existing schedule.";
        websiteAssignTemplateLabel.textContent = isEditing ? "New Website Template" : "Website template";
        websiteAssignDialog.classList.toggle("is-review-step", isEditing && websiteAssignmentEditStep === 2);
        websiteAssignContextEmployee.textContent = websiteAssignmentEditContext?.employeeName || "";
        websiteAssignContextTemplate.textContent = websiteAssignmentEditContext?.currentTemplateName || "";
        websiteAssignBack.hidden = !isEditing || websiteAssignmentEditStep !== 2;
        websiteAssignContinue.hidden = !isEditing || websiteAssignmentEditStep !== 1;
        websiteAssignSave.hidden = isEditing && websiteAssignmentEditStep !== 2;
        renderWebsiteAssignTemplatePreview();
        renderWebsiteAssignReview();
        refreshWebsiteAssignSave();
      };
      const renderWebsiteAssignments = (assignments, emptyRow) => {
        websiteAssignmentsPagination.setRows(assignments.map((assignment) => {
            const statusLabel = assignment.status === "upcoming"
              ? "Upcoming"
              : assignment.status === "expired"
                ? "Expired"
                : "Active";
            const scheduleTypes = assignment.scheduleTypes?.length
              ? assignment.scheduleTypes.map((item) => {
                const typeClass = ["fixed-shift", "rotating-shift", "custom-schedule"].includes(item.kind)
                  ? item.kind
                  : "custom-schedule";
                const icon = typeClass === "rotating-shift"
                  ? '<path d="M7 7h10l-2.5-2.5M17 17H7l2.5 2.5"/><path d="M17 7a7 7 0 0 1 2 5m-12 5a7 7 0 0 1-2-5"/>'
                  : typeClass === "fixed-shift"
                    ? '<path d="M4 7h16M7 4v3m10-3v3M5 10h14v9H5z"/><path d="m9 14 2 2 4-4"/>'
                    : '<path d="M4 7h16M7 4v3m10-3v3M5 10h14v9H5z"/><path d="M8 14h2m4 0h2M8 17h2"/>';
                return `
                  <span class="website-assignment-schedule-type is-${typeClass}">
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${icon}</svg>
                    <span><strong>${escapeHtml(item.type)}</strong><small>${escapeHtml(item.days)}</small></span>
                  </span>
                `;
              }).join("")
              : '<span class="website-assignment-no-date is-unconfigured">No schedule assigned</span>';
            const shiftDetails = assignment.shiftDetails?.length
              ? assignment.shiftDetails.map((item) => {
                const shiftClass = item.type === "Night Shift" ? "night" : "day";
                const shiftIcon = shiftClass === "night"
                  ? '<path fill="currentColor" stroke="none" d="M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10Z"/>'
                  : '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>';
                return `
                  <span class="website-assignment-shift-detail is-${shiftClass}">
                    <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${shiftIcon}</svg>
                    <span class="website-assignment-shift-copy">
                      <strong>${escapeHtml(item.type)}</strong>
                      <small class="website-assignment-shift-time">${escapeHtml(item.time)}</small>
                      <span class="website-assignment-shift-days" title="${escapeHtml(item.allDays)}">${item.days.split(" · ").map((date) => `<span class="website-assignment-date-badge">${escapeHtml(date)}</span>`).join("")}</span>
                    </span>
                  </span>
                `;
              }).join("")
              : '<span class="website-assignment-no-date is-unconfigured">No shift details</span>';
            return `
              <tr>
                <td>
                  <div class="website-assignment-employee">
                    <span><strong>${escapeHtml(assignment.employeeName)}</strong><small class="website-assignment-subtitle">${escapeHtml(assignment.employeeNumber || "Employee")}</small></span>
                  </div>
                </td>
                <td>
                  <div class="website-assignment-template">
                    <span><strong>${escapeHtml(assignment.templateName)}</strong><small class="website-assignment-subtitle">${assignment.websiteCount} website${assignment.websiteCount === 1 ? "" : "s"}</small></span>
                  </div>
                </td>
                <td class="website-assignment-info-list">${scheduleTypes}</td>
                <td class="website-assignment-info-list">${shiftDetails}</td>
                <td class="website-assignment-period">
                  <strong>${escapeHtml(assignment.schedulePeriod)}</strong>
                  ${assignment.scheduleDuration ? `<small>${escapeHtml(assignment.scheduleDuration)}</small>` : ""}
                </td>
                <td class="website-assignment-status-cell"><span class="website-assignment-status is-${assignment.status}">${statusLabel}</span></td>
                <td>
                  <details class="schedule-template-actions website-assignment-actions">
                    <summary aria-label="Actions for ${escapeHtml(assignment.employeeName)}" title="Assignment actions">
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="5" r="1.7"></circle><circle cx="12" cy="12" r="1.7"></circle><circle cx="12" cy="19" r="1.7"></circle></svg>
                    </summary>
                    <div class="schedule-template-menu">
                      <button class="schedule-template-menu-item website-assignment-view" type="button" data-assignment-id="${escapeHtml(assignment.id)}">View</button>
                      ${assignment.status === "expired" ? "" : `
                        <button class="schedule-template-menu-item website-assignment-change-schedule" type="button" data-employee-id="${escapeHtml(assignment.employeeId || "")}">Change</button>
                        <button class="schedule-template-menu-item website-assignment-change" type="button" data-assignment-id="${escapeHtml(assignment.id)}" data-employee-id="${escapeHtml(assignment.employeeId || "")}" data-template-id="${escapeHtml(assignment.templateId)}">Edit</button>
                        <button class="schedule-template-menu-item is-danger website-assignment-terminate" type="button" data-assignment-id="${escapeHtml(assignment.id)}">Terminate</button>
                        <button class="schedule-template-menu-item is-danger website-assignment-delete" type="button" data-assignment-id="${escapeHtml(assignment.id)}">Delete</button>
                      `}
                    </div>
                  </details>
                </td>
              </tr>
            `;
          }),
          emptyRow || '<tr><td class="blocked-template-empty" colspan="7">No active website schedules yet. Use Website Assign to create one.</td></tr>');
      };
      websiteAssignmentsBody.addEventListener("toggle", (event) => {
        const actions = event.target;
        if (!actions.matches(".website-assignment-actions")) return;
        const menu = actions.querySelector(".schedule-template-menu");
        if (!actions.open) {
          menu.style.removeProperty("position");
          menu.style.removeProperty("top");
          menu.style.removeProperty("right");
          menu.style.removeProperty("bottom");
          menu.style.removeProperty("left");
          return;
        }

        websiteAssignmentsBody.querySelectorAll(".website-assignment-actions[open]").forEach((otherActions) => {
          if (otherActions === actions) return;
          otherActions.open = false;
        });
        const summaryRect = actions.querySelector("summary").getBoundingClientRect();
        menu.style.position = "fixed";
        menu.style.top = "0";
        menu.style.right = "auto";
        menu.style.bottom = "auto";
        menu.style.left = "0";
        const menuRect = menu.getBoundingClientRect();
        const margin = 8;
        const left = Math.max(margin, Math.min(
          summaryRect.right - menuRect.width,
          window.innerWidth - menuRect.width - margin
        ));
        const below = window.innerHeight - summaryRect.bottom - margin;
        const top = below >= menuRect.height || below >= summaryRect.top - margin
          ? summaryRect.bottom + 6
          : summaryRect.top - menuRect.height - 6;
        menu.style.left = `${left}px`;
        menu.style.top = `${Math.max(margin, Math.min(top, window.innerHeight - menuRect.height - margin))}px`;
      }, true);
      websiteAssignmentsTableWrap.addEventListener("scroll", () => {
        websiteAssignmentsBody.querySelectorAll(".website-assignment-actions[open]").forEach((actions) => {
          actions.open = false;
        });
      });
      const loadWebsiteAssignments = async () => {
        const requestId = ++websiteAssignmentsLoadRequest;
        websiteAssignmentsStatus.classList.remove("is-error");
        websiteAssignmentsStatus.textContent = "";
        try {
          const [monthYear, monthNumber] = websiteAssignmentMonthInput.value.split("-").map(Number);
          const monthEndDate = new Date(Date.UTC(monthYear, monthNumber, 0));
          const monthStart = `${websiteAssignmentMonthInput.value}-01`;
          const monthEnd = `${websiteAssignmentMonthInput.value}-${String(monthEndDate.getUTCDate()).padStart(2, "0")}`;
          let assignments;
          let employees;
          let templates;
          let domains = [];
          let dailyAssignments = [];
          let dailyScheduleEntries = [];
          let schedules = [];
          let rules = [];
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            assignments = JSON.parse(localStorage.getItem(demoWebsiteAssignmentsKey) || "[]");
            if (!Array.isArray(assignments)) throw new Error("Local demo website assignments are invalid.");
            employees = demoScheduleEmployees;
            templates = readDemoWebsiteTemplates();
            domains = templates.flatMap((template) => (template.domains || []).map((domain) => ({
              template_id: template.id,
              domain
            })));
            schedules = getDemoScheduleTemplates();
            schedules.forEach((schedule) => {
              if (!schedule.rules) schedule.rules = getDemoTemplateRules(schedule.id);
            });
            rules = schedules.flatMap((schedule) => schedule.rules.map((rule) => ({
              ...rule,
              schedule_id: schedule.id
            })));
            dailyScheduleEntries = readDemoScheduleAssignments();
            dailyAssignments = dailyScheduleEntries
              .filter((item) => item.schedule_date >= monthStart && item.schedule_date <= monthEnd);
          } else {
            const session = await window.LOCTIV_SUPABASE.getSession();
            if (!session) throw new Error("Sign in with a Supabase administrator account to load active schedules.");
            assignments = await window.LOCTIV_SUPABASE.query("website_assignments", {
              select: "id,employee_id,template_id,schedule_id,starts_at,ends_at,is_active",
              is_active: "eq.true",
              order: "created_at.desc"
            }, session);
            const employeeIds = [...new Set(assignments.map((item) => item.employee_id).filter(Boolean))];
            const templateIds = [...new Set(assignments.map((item) => item.template_id).filter(Boolean))];
            const employeeRecords = employeeIds.length
              ? await window.LOCTIV_SUPABASE.query("employees", {
                select: "id,employee_number,profile_id",
                id: `in.(${employeeIds.join(",")})`
              }, session)
              : [];
            const profileIds = employeeRecords.map((item) => item.profile_id).filter(Boolean);
            const profiles = profileIds.length
              ? await window.LOCTIV_SUPABASE.query("profiles", {
                select: "id,full_name,email",
                id: `in.(${profileIds.join(",")})`
              }, session)
              : [];
            const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
            employees = employeeRecords.map((employee) => {
              const profile = profilesById.get(employee.profile_id);
              return {
                ...employee,
                name: profile?.full_name || profile?.email || employee.employee_number || "Unnamed employee"
              };
            });
            templates = templateIds.length
              ? await window.LOCTIV_SUPABASE.query("website_templates", {
                select: "id,name",
                id: `in.(${templateIds.join(",")})`
              }, session)
              : [];
            domains = templateIds.length
              ? await window.LOCTIV_SUPABASE.query("website_template_domains", {
                select: "template_id,domain",
                template_id: `in.(${templateIds.join(",")})`
              }, session)
              : [];
            dailyScheduleEntries = employeeIds.length
              ? await window.LOCTIV_SUPABASE.query("employee_daily_schedule_assignments", {
                select: "employee_id,schedule_date,template_schedule_id",
                employee_id: `in.(${employeeIds.join(",")})`,
                order: "schedule_date.asc"
              }, session)
              : [];
            dailyAssignments = dailyScheduleEntries.filter((item) =>
              item.schedule_date >= monthStart && item.schedule_date <= monthEnd
            );
            const scheduleIds = [...new Set(
              dailyScheduleEntries.map((item) => item.template_schedule_id).filter(Boolean)
            )];
            schedules = scheduleIds.length
              ? await window.LOCTIV_SUPABASE.query("schedules", {
                select: "id,name",
                id: `in.(${scheduleIds.join(",")})`
              }, session)
              : [];
            rules = scheduleIds.length
              ? await window.LOCTIV_SUPABASE.query("daily_schedule_rules", {
                select: "schedule_id,weekday,enabled,start_time,end_time,overnight",
                schedule_id: `in.(${scheduleIds.join(",")})`,
              }, session)
              : [];
          }
          const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
          const templateById = new Map(templates.map((template) => [template.id, template]));
          const scheduleById = new Map(schedules.map((schedule) => [schedule.id, schedule]));
          const domainsByTemplate = new Map();
          domains.forEach((entry) => {
            domainsByTemplate.set(entry.template_id, (domainsByTemplate.get(entry.template_id) || 0) + 1);
          });
          const rulesBySchedule = new Map();
          rules.forEach((rule) => {
            rulesBySchedule.set(`${rule.schedule_id}:${Number(rule.weekday)}`, rule);
          });
          const dateEntriesByEmployee = new Map();
          const scheduleDateRangesByEmployee = new Map();
          const sortedScheduleEntries = [...dailyScheduleEntries]
            .sort((left, right) =>
              left.employee_id.localeCompare(right.employee_id)
              || left.schedule_date.localeCompare(right.schedule_date)
            );
          sortedScheduleEntries.forEach((scheduleEntry) => {
            const ranges = scheduleDateRangesByEmployee.get(scheduleEntry.employee_id) || [];
            const latestRange = ranges[ranges.length - 1];
            if (latestRange
              && latestRange.scheduleId === scheduleEntry.template_schedule_id
              && offsetScheduleDate(latestRange.endDate, 1) === scheduleEntry.schedule_date) {
              latestRange.endDate = scheduleEntry.schedule_date;
            } else {
              ranges.push({
                scheduleId: scheduleEntry.template_schedule_id,
                startDate: scheduleEntry.schedule_date,
                endDate: scheduleEntry.schedule_date
              });
            }
            scheduleDateRangesByEmployee.set(scheduleEntry.employee_id, ranges);
          });
          const assignmentByEmployeeDate = new Map(dailyScheduleEntries.map((entry) => [
            `${entry.employee_id}:${entry.schedule_date}`,
            entry
          ]));
          dailyAssignments.forEach((dailyAssignment) => {
            const schedule = scheduleById.get(dailyAssignment.template_schedule_id);
            const assignment = assignmentByEmployeeDate.get(
              `${dailyAssignment.employee_id}:${dailyAssignment.schedule_date}`
            );
            const priorDate = offsetScheduleDate(dailyAssignment.schedule_date, -1);
            const priorAssignment = assignmentByEmployeeDate.get(
              `${dailyAssignment.employee_id}:${priorDate}`
            );
            const priorSchedule = scheduleById.get(priorAssignment?.template_schedule_id);
            const date = new Date(`${dailyAssignment.schedule_date}T00:00:00Z`);
            const rule = schedule
              ? rulesBySchedule.get(`${schedule.id}:${date.getUTCDay()}`)
              : null;
            const priorRule = priorSchedule
              ? rulesBySchedule.get(`${priorSchedule.id}:${new Date(`${priorDate}T00:00:00Z`).getUTCDay()}`)
              : null;
            const dayState = resolveScheduleDayState(assignment, rule, priorRule);
            const formatTime = (value) => {
              return formatSystemClockValue(value);
            };
            const entries = dateEntriesByEmployee.get(dailyAssignment.employee_id) || [];
            if (dayState.enabled) {
              entries.push({
                date: dailyAssignment.schedule_date,
                scheduleId: schedule.id,
                type: dayState.overnight ? "Night Shift" : "Day Shift",
                time: `${formatTime(dayState.startTime)} – ${formatTime(dayState.endTime)}${dayState.overnight ? " (+1 day)" : ""}`
              });
            } else if (dayState.carryEnd) {
              entries.push({
                date: dailyAssignment.schedule_date,
                scheduleId: priorSchedule.id,
                type: "Overnight",
                time: `Continues until ${formatTime(dayState.carryEnd)}`
              });
            } else if (assignment?.template_schedule_id) {
              entries.push({
                date: dailyAssignment.schedule_date,
                scheduleId: schedule.id,
                type: "Day off",
                time: "Day off"
              });
            }
            dateEntriesByEmployee.set(
              dailyAssignment.employee_id,
              entries
            );
          });
          const formatDateRange = (startValue, endValue) => {
            const startDate = new Date(`${startValue}T00:00:00Z`);
            const endDate = new Date(`${endValue}T00:00:00Z`);
            const fullDate = (date) => formatSystemDate(date.toISOString().slice(0, 10));
            return startValue === endValue
              ? fullDate(startDate)
              : `${fullDate(startDate)} – ${fullDate(endDate)}`;
          };
          const formatAssignmentDuration = (startValue, endValue) => {
            if (!startValue || !endValue) return "";
            const startDate = new Date(`${startValue}T00:00:00Z`);
            const endExclusive = new Date(`${endValue}T00:00:00Z`);
            endExclusive.setUTCDate(endExclusive.getUTCDate() + 1);
            const addMonths = (count) => {
              const targetMonth = startDate.getUTCMonth() + count;
              const targetYear = startDate.getUTCFullYear() + Math.floor(targetMonth / 12);
              const normalizedMonth = ((targetMonth % 12) + 12) % 12;
              const day = Math.min(
                startDate.getUTCDate(),
                new Date(Date.UTC(targetYear, normalizedMonth + 1, 0)).getUTCDate()
              );
              return new Date(Date.UTC(targetYear, normalizedMonth, day));
            };
            let years = 0;
            let months = 0;
            while (addMonths((years + 1) * 12) <= endExclusive) years += 1;
            while (addMonths(years * 12 + months + 1) <= endExclusive) months += 1;
            const cursor = addMonths(years * 12 + months);
            const days = Math.round((endExclusive - cursor) / 86400000);
            const parts = [];
            if (years) parts.push(`${years} ${years === 1 ? "year" : "years"}`);
            if (months) parts.push(`${months} ${months === 1 ? "month" : "months"}`);
            if (days || !parts.length) {
              const durationDays = days || 1;
              parts.push(`${durationDays} ${durationDays === 1 ? "day" : "days"}`);
            }
            return parts.join(", ");
          };
          const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
          const scheduleTypesForEmployee = (employeeSchedules) => {
            const scheduleIds = new Set(employeeSchedules.map((schedule) => schedule.id));
            const schedulePatterns = [...scheduleIds].map((scheduleId) => {
              const scheduleRules = rules.filter((rule) => rule.schedule_id === scheduleId);
              const rulesByWeekday = new Map(scheduleRules.map((rule) => [Number(rule.weekday), rule]));
              const completeWeek = Array.from({ length: 7 }, (_, weekday) => {
                const rule = rulesByWeekday.get(weekday);
                if (!rule) return { weekday, pattern: "unknown", rule: null };
                if (!rule.enabled) return { weekday, pattern: "rest", rule };
                if (!rule.start_time || !rule.end_time) {
                  return { weekday, pattern: "unknown", rule };
                }
                const startTime = rule.start_time.slice(0, 5);
                const endTime = rule.end_time.slice(0, 5);
                return {
                  weekday,
                  pattern: `${startTime}-${endTime}-${Boolean(rule.overnight)}`,
                  rule
                };
              });
              const workingDays = completeWeek.filter((day) => day.rule?.enabled
                && day.rule.start_time
                && day.rule.end_time);
              const isComplete = completeWeek.every((day) => day.pattern !== "unknown")
                && workingDays.length > 0;
              const signature = completeWeek.map((day) => day.pattern).join("|");
              return {
                workingDays,
                signature,
                isComplete
              };
            });
            if (!schedulePatterns.length || !schedulePatterns.some((pattern) => pattern.workingDays.length)) {
              return [];
            }
            const configuredPatterns = new Set(schedulePatterns.map((pattern) => pattern.signature));
            const followsWeeklyPattern = schedulePatterns.every((pattern) => pattern.isComplete)
              && schedulePatterns.every((pattern) => pattern.workingDays.length > 0)
              && configuredPatterns.size === 1;
            const workingDays = schedulePatterns[0].workingDays;
            const shiftGroups = new Map();
            workingDays.forEach(({ weekday, rule }) => {
              const key = [
                rule.start_time.slice(0, 5),
                rule.end_time.slice(0, 5),
                Boolean(rule.overnight)
              ].join("-");
              if (!shiftGroups.has(key)) shiftGroups.set(key, []);
              shiftGroups.get(key).push(weekday);
            });
            const type = !followsWeeklyPattern
              ? "Custom"
              : shiftGroups.size === 1
                ? "Fixed Shift"
                : "Rotating Shift";
            const kind = type === "Fixed Shift"
              ? "fixed-shift"
              : type === "Rotating Shift"
                ? "rotating-shift"
                : "custom-schedule";
            const weekdayOrder = [1, 2, 3, 4, 5, 6, 0];
            const formatWeekdayRange = (days) => {
              const orderedDays = weekdayOrder.filter((weekday) => days.includes(weekday));
              const ranges = [];
              let rangeStart = orderedDays[0];
              let rangeEnd = rangeStart;
              orderedDays.slice(1).forEach((weekday) => {
                if (weekdayOrder.indexOf(weekday) === weekdayOrder.indexOf(rangeEnd) + 1) {
                  rangeEnd = weekday;
                  return;
                }
                ranges.push(rangeStart === rangeEnd
                  ? weekdayNames[rangeStart]
                  : `${weekdayNames[rangeStart]}–${weekdayNames[rangeEnd]}`);
                rangeStart = weekday;
                rangeEnd = weekday;
              });
              if (rangeStart !== undefined) {
                ranges.push(rangeStart === rangeEnd
                  ? weekdayNames[rangeStart]
                  : `${weekdayNames[rangeStart]}–${weekdayNames[rangeEnd]}`);
              }
              return ranges.join(", ");
            };
            const workingDaysLabel = formatWeekdayRange(workingDays.map(({ weekday }) => weekday));
            const shiftNames = new Set([...shiftGroups.keys()].map((pattern) =>
              pattern.split("-")[2] === "true" ? "Night" : "Day"));
            const rotatingDescription = shiftNames.size > 1
              ? "Day & Night"
              : "Varied Hours";
            const shiftDescription = type === "Custom"
              ? "Individually Configured"
              : type === "Fixed Shift"
                ? `Same Shift · ${workingDaysLabel}`
                : `${rotatingDescription} · ${workingDaysLabel}`;
            return [{
              type,
              kind,
              days: shiftDescription
            }];
          };
          const shiftDetailsForEmployee = (employeeId, employeeSchedules, assignmentStart, assignmentEnd) => {
            const details = new Map();
            const scheduleIds = new Set(employeeSchedules.map((schedule) => schedule.id));
            (dateEntriesByEmployee.get(employeeId) || [])
              .filter((entry) => scheduleIds.has(entry.scheduleId)
                && (!assignmentStart || entry.date >= assignmentStart)
                && (!assignmentEnd || entry.date <= assignmentEnd))
              .forEach((entry) => {
                const key = `${entry.type}:${entry.time}`;
                if (!details.has(key)) details.set(key, {
                  type: entry.type,
                  time: entry.time,
                  dates: new Set()
                });
                details.get(key).dates.add(entry.date);
              });
            return [...details.values()].map((item) => {
              const dateGroups = new Map();
              const sortedDates = [...item.dates].sort();
              const years = new Set(sortedDates.map((dateValue) => dateValue.slice(0, 4)));
              sortedDates.forEach((dateValue) => {
                const date = new Date(`${dateValue}T00:00:00Z`);
                const month = new Intl.DateTimeFormat("en-PH", {
                  timeZone: "UTC",
                  month: "short"
                }).format(date);
                const groupKey = `${date.getUTCFullYear()}-${date.getUTCMonth()}`;
                if (!dateGroups.has(groupKey)) {
                  dateGroups.set(groupKey, { month, year: date.getUTCFullYear(), days: [] });
                }
                dateGroups.get(groupKey).days.push(date.getUTCDate());
              });
              const allDays = [...dateGroups.values()].map((group) => {
                const ranges = [];
                let firstDay = group.days[0];
                let lastDay = firstDay;
                group.days.slice(1).forEach((day) => {
                  if (day === lastDay + 1) {
                    lastDay = day;
                    return;
                  }
                  ranges.push(firstDay === lastDay ? `${firstDay}` : `${firstDay}–${lastDay}`);
                  firstDay = day;
                  lastDay = day;
                });
                ranges.push(firstDay === lastDay ? `${firstDay}` : `${firstDay}–${lastDay}`);
                return `${group.month} ${ranges.join(", ")}${years.size > 1 ? `, ${group.year}` : ""}`;
              });
              const dateSummary = allDays.join(" · ");
              return {
                type: item.type,
                time: item.time,
                days: dateSummary,
                allDays: dateSummary
              };
            });
          };
          const rows = assignments.map((assignment) => {
            const scheduleDateRanges = scheduleDateRangesByEmployee.get(assignment.employee_id) || [];
            const rangesInMonth = scheduleDateRanges.filter((range) =>
              range.startDate <= monthEnd && range.endDate >= monthStart
              && (!assignment.schedule_id || range.scheduleId === assignment.schedule_id)
            );
            const scheduleDateRange = rangesInMonth[rangesInMonth.length - 1] || null;
            const startDate = scheduleDateRange?.startDate || "";
            const endDate = scheduleDateRange?.endDate || "";
            return { assignment, startDate, endDate, scheduleDateRange };
          }).filter(({ assignment, startDate, endDate }) => {
            if (!assignment.is_active) return false;
            return (!startDate || !endDate || startDate <= endDate)
              && (!startDate || startDate <= monthEnd)
              && (!endDate || endDate >= monthStart);
          }).map(({ assignment, startDate, endDate, scheduleDateRange }) => {
            const employee = employeeById.get(assignment.employee_id);
            const template = templateById.get(assignment.template_id);
            const employeeNumber = employee?.employee_number;
            const employeeSchedules = new Map();
            const activeSchedule = scheduleById.get(scheduleDateRange?.scheduleId);
            if (activeSchedule) employeeSchedules.set(activeSchedule.id, activeSchedule);
            const schedulePeriod = startDate && endDate
              ? formatDateRange(startDate, endDate)
              : "No schedule assigned";
            return {
              id: assignment.id,
              templateId: assignment.template_id,
              employeeId: assignment.employee_id,
              isActive: assignment.is_active !== false,
              startDate,
              endDate,
              templateName: template?.name || "Website template",
              websiteCount: domainsByTemplate.get(assignment.template_id) || 0,
              employeeName: employee?.name || "Unknown employee",
              employeeNumber,
              scheduleTypes: scheduleTypesForEmployee([...employeeSchedules.values()]),
              shiftDetails: shiftDetailsForEmployee(
                assignment.employee_id,
                [...employeeSchedules.values()],
                startDate,
                endDate
              ),
              schedulePeriod,
              scheduleDuration: startDate && endDate ? formatAssignmentDuration(startDate, endDate) : ""
            };
          });
          if (requestId !== websiteAssignmentsLoadRequest) return;
          allWebsiteAssignments = rows;
          const selectedTemplateId = websiteAssignmentTemplateFilter.value;
          const templateOptions = [...new Map(rows.map((row) => [row.templateId, row.templateName])).entries()];
          websiteAssignmentTemplateFilter.replaceChildren(
            new Option("All Templates", ""),
            ...templateOptions.map(([id, name]) => new Option(name, id))
          );
          websiteAssignmentTemplateFilter.value = templateOptions.some(([id]) => id === selectedTemplateId)
            ? selectedTemplateId
            : "";
          filterWebsiteAssignments();
          scheduleWebsiteAssignmentStatusRefresh();
        } catch (error) {
          if (requestId !== websiteAssignmentsLoadRequest) return;
          websiteAssignmentsPagination.setRows([], '<tr><td class="blocked-template-empty" colspan="7">Unable to load active schedules.</td></tr>');
          websiteAssignmentsStatus.textContent = error.message || "Unable to load active website schedules.";
          websiteAssignmentsStatus.classList.add("is-error");
        }
      };
      const refreshWebsiteAssignSave = () => {
        const hasTemplate = Boolean(websiteAssignTemplate.value);
        websiteAssignContinue.disabled = !hasTemplate
          || websiteAssignTemplate.value === websiteAssignmentEditContext?.currentTemplateId;
        websiteAssignSave.disabled = editingWebsiteAssignmentId
          ? websiteAssignmentEditStep !== 2
            || !hasTemplate
            || websiteAssignTemplate.value === websiteAssignmentEditContext?.currentTemplateId
          : !websiteAssignEmployee.value || !hasTemplate;
      };
      const closeWebsiteAssignDialog = () => websiteAssignDialog.close();
      const resetWebsiteAssignmentForm = () => {
        editingWebsiteAssignmentId = null;
        websiteAssignmentEditStep = 1;
        websiteAssignmentEditContext = null;
        websiteAssignmentExcludedTemplateIds = new Set();
        websiteAssignTitle.textContent = "Website Assign";
        websiteAssignSaveLabel.textContent = "Assign";
        websiteAssignDescription.textContent = "Choose an employee and a blocked website template. Scheduled dates and shifts come from the employee’s existing schedule.";
        websiteAssignEmployeeField.hidden = false;
        websiteAssignTemplateLabel.textContent = "Website template";
        websiteAssignEmployee.disabled = false;
        websiteAssignTemplate.disabled = false;
        websiteAssignEmployee.value = "";
        websiteAssignEmployeeSearch.value = "";
        websiteAssignTemplate.value = "";
        websiteAssignTemplateEmpty.hidden = true;
        websiteAssignTemplateTrigger.classList.remove("is-primary");
        websiteAssignEmployeeOptions.hidden = true;
        websiteAssignEmployeeTrigger.setAttribute("aria-expanded", "false");
        websiteAssignEmployeeTrigger.closest(".website-template-select-control").classList.remove("is-open-upward");
        ["position", "top", "right", "bottom", "left", "width", "max-height"].forEach((property) => websiteAssignEmployeeOptions.style.removeProperty(property));
        websiteAssignTemplateOptions.hidden = true;
        websiteAssignTemplateTrigger.setAttribute("aria-expanded", "false");
        websiteAssignTemplateTrigger.closest(".website-template-select-control").classList.remove("is-open-upward");
        ["position", "top", "right", "bottom", "left", "width", "max-height"].forEach((property) => websiteAssignTemplateOptions.style.removeProperty(property));
        syncWebsiteAssignEmployeeOptions();
        syncWebsiteAssignTemplateOptions();
        websiteAssignCurrentContext.hidden = true;
        websiteAssignTemplatePreview.hidden = true;
        websiteAssignReview.hidden = true;
        websiteAssignBack.hidden = true;
        websiteAssignContinue.hidden = true;
        websiteAssignSave.hidden = false;
        refreshWebsiteAssignSave();
      };
      websiteAssignDialog.addEventListener("close", () => {
        resetWebsiteAssignmentForm();
        websiteAssignMessage.textContent = "";
        websiteAssignMessage.classList.remove("is-error");
      });
      const loadWebsiteAssignOptions = async () => {
        websiteAssignMessage.textContent = "Loading employees and website templates…";
        try {
          let employees;
          let templates;
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            employees = demoScheduleEmployees;
            templates = readDemoWebsiteTemplates();
          } else {
            const session = await window.LOCTIV_SUPABASE.getSession();
            if (!session) throw new Error("Sign in with a Supabase administrator account to load assignment options.");
            const employeeRecords = await window.LOCTIV_SUPABASE.query("employees", {
              select: "id,employee_number,profile_id",
              order: "employee_number.asc"
            }, session);
            const profileIds = employeeRecords.map((employee) => employee.profile_id).filter(Boolean);
            const profiles = profileIds.length
              ? await window.LOCTIV_SUPABASE.query("profiles", {
                select: "id,full_name,email",
                id: `in.(${profileIds.join(",")})`
              }, session)
              : [];
            const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
            employees = employeeRecords.map((employee) => ({
              id: employee.id,
              name: profilesById.get(employee.profile_id)?.full_name
                || profilesById.get(employee.profile_id)?.email
                || employee.employee_number
                || "Unnamed employee"
            }));
            templates = await window.LOCTIV_SUPABASE.query("website_templates", {
              select: "id,name,description",
              is_active: "eq.true",
              order: "updated_at.desc"
            }, session);
            const templateIds = templates.map((template) => template.id);
            const domains = templateIds.length
              ? await window.LOCTIV_SUPABASE.query("website_template_domains", {
                select: "template_id,domain,normalized_domain",
                template_id: `in.(${templateIds.join(",")})`,
                order: "normalized_domain.asc"
              }, session)
              : [];
            const domainsByTemplate = new Map();
            domains.forEach((entry) => {
              const items = domainsByTemplate.get(entry.template_id) || [];
              items.push(entry.normalized_domain || entry.domain);
              domainsByTemplate.set(entry.template_id, items);
            });
            templates = templates.map((template) => ({
              ...template,
              domains: domainsByTemplate.get(template.id) || []
            }));
          }
          websiteAssignTemplates = templates;
          websiteAssignEmployee.replaceChildren(new Option("Choose an employee", ""));
          employees.forEach((employee) => websiteAssignEmployee.add(new Option(employee.name, employee.id)));
          setWebsiteAssignTemplateOptions();
          if (editingWebsiteAssignmentId) {
            websiteAssignTemplate.disabled = true;
            syncWebsiteAssignTemplateOptions();
          }
          syncWebsiteAssignEmployeeOptions();
          syncWebsiteAssignTemplateOptions();
          websiteAssignMessage.classList.remove("is-error");
          websiteAssignMessage.textContent = employees.length && templates.length
            ? ""
            : !templates.length
              ? "Create a blocked website template before assigning it."
              : "No employees are available to assign.";
          refreshWebsiteAssignSave();
          return true;
        } catch (error) {
          websiteAssignMessage.textContent = error.message || "Unable to load website assignment options.";
          websiteAssignMessage.classList.add("is-error");
          return false;
        }
      };
      const loadWebsiteAssignmentEditContext = async (assignmentId, employeeId) => {
        let activeAssignments;
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          activeAssignments = JSON.parse(localStorage.getItem(demoWebsiteAssignmentsKey) || "[]");
          if (!Array.isArray(activeAssignments)) throw new Error("Local demo website assignments are invalid.");
          activeAssignments = activeAssignments.filter((assignment) => assignment.is_active !== false);
        } else {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in with a Supabase administrator account to load this website assignment.");
          activeAssignments = await window.LOCTIV_SUPABASE.query("website_assignments", {
            select: "id,employee_id,template_id,is_active",
            employee_id: `eq.${employeeId}`,
            is_active: "eq.true"
          }, session);
        }
        const currentAssignment = activeAssignments.find((assignment) => assignment.id === assignmentId);
        if (!currentAssignment || currentAssignment.employee_id !== employeeId) {
          throw new Error("This website assignment is no longer active or has changed. Reload the assignments and try again.");
        }
        const currentTemplate = websiteAssignTemplates.find((template) => template.id === currentAssignment.template_id);
        websiteAssignmentEditContext.currentTemplateId = currentAssignment.template_id;
        websiteAssignmentEditContext.currentTemplateName = currentTemplate?.name
          || websiteAssignmentEditContext.currentTemplateName;
        const excludedTemplateIds = new Set([
          currentAssignment.template_id,
          ...activeAssignments
            .filter((assignment) => assignment.id !== assignmentId)
            .map((assignment) => assignment.template_id)
        ]);
        setWebsiteAssignTemplateOptions(excludedTemplateIds);
        return currentAssignment;
      };
      websiteAssignOpen.addEventListener("click", () => {
        resetWebsiteAssignmentForm();
        websiteAssignDialog.showModal();
        loadWebsiteAssignOptions();
      });
      websiteAssignClose.addEventListener("click", closeWebsiteAssignDialog);
      websiteAssignCancel.addEventListener("click", closeWebsiteAssignDialog);
      websiteAssignEmployee.addEventListener("change", () => {
        syncWebsiteAssignEmployeeOptions();
        refreshWebsiteAssignSave();
      });
      websiteAssignTemplate.addEventListener("change", () => {
        syncWebsiteAssignTemplateOptions();
        renderWebsiteAssignTemplatePreview();
        renderWebsiteAssignReview();
        refreshWebsiteAssignSave();
      });
      websiteAssignContinue.addEventListener("click", () => {
        if (websiteAssignContinue.disabled) return;
        websiteAssignmentEditStep = 2;
        websiteAssignMessage.textContent = "";
        websiteAssignMessage.classList.remove("is-error");
        renderWebsiteAssignEditStep();
      });
      websiteAssignBack.addEventListener("click", () => {
        websiteAssignmentEditStep = 1;
        websiteAssignMessage.textContent = "Select a template and review the affected employee before saving.";
        websiteAssignMessage.classList.remove("is-error");
        renderWebsiteAssignEditStep();
      });
      const bindWebsiteAssignPicker = (trigger, options, select, searchInput = null) => {
        const control = trigger.closest(".website-template-select-control");
        const clearOptionPosition = () => {
          ["position", "top", "right", "bottom", "left", "width", "max-height"].forEach((property) => {
            options.style.removeProperty(property);
          });
        };
        const focusPickerOption = (option) => {
          if (!option) return;
          option.focus({ preventScroll: true });
          const optionTop = option.offsetTop;
          const optionBottom = optionTop + option.offsetHeight;
          if (optionTop < options.scrollTop) options.scrollTop = optionTop;
          else if (optionBottom > options.scrollTop + options.clientHeight) {
            options.scrollTop = optionBottom - options.clientHeight;
          }
        };
        trigger.addEventListener("click", () => {
          const isExpanded = trigger.getAttribute("aria-expanded") === "true";
          options.hidden = isExpanded;
          trigger.setAttribute("aria-expanded", String(!isExpanded));
          if (!isExpanded) {
            const dialogBounds = websiteAssignDialog.getBoundingClientRect();
            const triggerBounds = trigger.getBoundingClientRect();
            const viewportTop = Math.max(8, dialogBounds.top + 12);
            const viewportBottom = Math.min(window.innerHeight - 8, dialogBounds.bottom - 12);
            const spaceBelow = Math.max(0, viewportBottom - triggerBounds.bottom - 4);
            const optionsHeight = Math.min(options.scrollHeight, Math.max(64, spaceBelow), 240);
            options.style.position = "fixed";
            options.style.right = "auto";
            options.style.bottom = "auto";
            options.style.left = `${Math.max(8, Math.min(triggerBounds.left, window.innerWidth - triggerBounds.width - 8))}px`;
            options.style.width = `${Math.min(triggerBounds.width, window.innerWidth - 16)}px`;
            options.style.maxHeight = `${Math.max(64, optionsHeight)}px`;
            options.style.top = `${Math.max(viewportTop, triggerBounds.bottom + 4)}px`;
            control.classList.remove("is-open-upward");
            const selectedOption = options.querySelector('[aria-selected="true"]');
            if (searchInput) searchInput.focus();
            else focusPickerOption(selectedOption || options.querySelector(".website-template-select-option"));
          } else {
            control.classList.remove("is-open-upward");
            clearOptionPosition();
          }
        });
        options.addEventListener("click", (event) => {
          const option = event.target.closest("[data-template-value]");
          if (!option) return;
          select.value = option.dataset.templateValue;
          select.dispatchEvent(new Event("change", { bubbles: true }));
          options.hidden = true;
          trigger.setAttribute("aria-expanded", "false");
          control.classList.remove("is-open-upward");
          clearOptionPosition();
          trigger.focus();
        });
        options.addEventListener("keydown", (event) => {
          if (searchInput && event.target === searchInput && event.key !== "Escape") return;
          const pickerOptions = [...options.querySelectorAll(".website-template-select-option")];
          const currentIndex = pickerOptions.indexOf(document.activeElement);
          let nextIndex = currentIndex;
          if (event.key === "ArrowDown") nextIndex = Math.min(pickerOptions.length - 1, currentIndex + 1);
          else if (event.key === "ArrowUp") nextIndex = Math.max(0, currentIndex - 1);
          else if (event.key === "Home") nextIndex = 0;
          else if (event.key === "End") nextIndex = pickerOptions.length - 1;
          else if (event.key === "Escape") {
            options.hidden = true;
            trigger.setAttribute("aria-expanded", "false");
            control.classList.remove("is-open-upward");
            clearOptionPosition();
            trigger.focus();
            return;
          } else return;
          event.preventDefault();
          focusPickerOption(pickerOptions[nextIndex]);
        });
      };
      websiteAssignEmployeeSearch.addEventListener("input", () => {
        const query = websiteAssignEmployeeSearch.value.trim().toLocaleLowerCase();
        websiteAssignEmployeeOptions.querySelectorAll(".website-template-select-option").forEach((option) => {
          option.hidden = !option.textContent.toLocaleLowerCase().includes(query);
        });
      });
      bindWebsiteAssignPicker(
        websiteAssignEmployeeTrigger,
        websiteAssignEmployeeOptions,
        websiteAssignEmployee,
        websiteAssignEmployeeSearch
      );
      bindWebsiteAssignPicker(websiteAssignTemplateTrigger, websiteAssignTemplateOptions, websiteAssignTemplate);
      websiteAssignDialog.addEventListener("click", (event) => {
        if (event.target instanceof Element && event.target.closest(".website-template-select-control")) return;
        websiteAssignEmployeeOptions.hidden = true;
        websiteAssignEmployeeTrigger.setAttribute("aria-expanded", "false");
        websiteAssignEmployeeTrigger.closest(".website-template-select-control").classList.remove("is-open-upward");
        ["position", "top", "right", "bottom", "left", "width", "max-height"].forEach((property) => websiteAssignEmployeeOptions.style.removeProperty(property));
        websiteAssignTemplateOptions.hidden = true;
        websiteAssignTemplateTrigger.setAttribute("aria-expanded", "false");
        websiteAssignTemplateTrigger.closest(".website-template-select-control").classList.remove("is-open-upward");
        ["position", "top", "right", "bottom", "left", "width", "max-height"].forEach((property) => websiteAssignTemplateOptions.style.removeProperty(property));
      });
      websiteAssignSave.addEventListener("click", async () => {
        const isEditingAssignment = Boolean(editingWebsiteAssignmentId);
        if (!websiteAssignTemplate.value
          || (!isEditingAssignment && !websiteAssignEmployee.value)) return;
        if (isEditingAssignment
          && (websiteAssignmentExcludedTemplateIds.has(websiteAssignTemplate.value)
            || websiteAssignTemplate.value === websiteAssignmentEditContext?.currentTemplateId)) {
          websiteAssignMessage.textContent = "Choose a website template that is not already assigned to this employee.";
          websiteAssignMessage.classList.add("is-error");
          refreshWebsiteAssignSave();
          return;
        }
        websiteAssignSave.disabled = true;
        websiteAssignMessage.classList.remove("is-error");
        websiteAssignMessage.textContent = isEditingAssignment
          ? "Updating website assignment…"
          : "Saving website assignment…";
        try {
          const assignment = isEditingAssignment
            ? { template_id: websiteAssignTemplate.value }
            : {
              employee_id: websiteAssignEmployee.value,
              template_id: websiteAssignTemplate.value,
              is_active: true
            };
          let previousAssignment = null;
          let savedAssignment = null;
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            let assignments = JSON.parse(localStorage.getItem(demoWebsiteAssignmentsKey) || "[]");
            if (!Array.isArray(assignments)) throw new Error("Local demo website assignments are invalid.");
            if (editingWebsiteAssignmentId) {
              const existingIndex = assignments.findIndex((item) => item.id === editingWebsiteAssignmentId);
              if (existingIndex < 0) throw new Error("The website assignment could not be found.");
              previousAssignment = assignments[existingIndex];
              if (previousAssignment.employee_id !== websiteAssignmentEditContext.employeeId
                || previousAssignment.template_id !== websiteAssignmentEditContext.currentTemplateId
                || previousAssignment.is_active === false) {
                throw new Error("This website assignment changed before it could be saved. Reload the assignments and try again.");
              }
              if (assignments.some((item) => item.id !== editingWebsiteAssignmentId
                && item.employee_id === previousAssignment.employee_id
                && item.template_id === websiteAssignTemplate.value
                && item.is_active !== false)) {
                throw new Error("This website template is already assigned to the employee.");
              }
              savedAssignment = { ...previousAssignment, ...assignment, updated_at: new Date().toISOString() };
              assignments[existingIndex] = savedAssignment;
            } else {
              if (assignments.some((item) => item.employee_id === websiteAssignEmployee.value
                && item.template_id === websiteAssignTemplate.value
                && item.is_active !== false)) {
                throw new Error("This website template is already assigned to the employee.");
              }
              const now = new Date().toISOString();
              savedAssignment = {
                id: `demo-website-assignment-${Date.now()}`,
                ...assignment,
                created_at: now,
                updated_at: now
              };
              assignments.unshift(savedAssignment);
            }
            localStorage.setItem(demoWebsiteAssignmentsKey, JSON.stringify(assignments));
            const action = isEditingAssignment ? "UPDATE" : "ASSIGN";
            await recordDemoAction(
              action,
              `${isEditingAssignment ? "Updated" : "Assigned"} website blocking for an employee`,
              "Website Blocking",
              {
                record_id: savedAssignment.id,
                old_values: previousAssignment,
                new_values: savedAssignment
              }
            );
          } else {
            const session = await window.LOCTIV_SUPABASE.getSession();
            if (!session) throw new Error("Sign in with a Supabase administrator account to save website assignments.");
            if (editingWebsiteAssignmentId) {
              const saved = await window.LOCTIV_SUPABASE.rpc("change_website_assignment_template", {
                p_assignment_id: editingWebsiteAssignmentId,
                p_expected_employee_id: websiteAssignmentEditContext.employeeId,
                p_expected_template_id: websiteAssignmentEditContext.currentTemplateId,
                p_new_template_id: websiteAssignTemplate.value
              }, session);
              if (!saved || saved.id !== editingWebsiteAssignmentId) {
                throw new Error("This website assignment changed before it could be saved. Reload the assignments and try again.");
              }
            } else {
              const saved = await window.LOCTIV_SUPABASE.insert("website_assignments", [{
                ...assignment,
                assigned_by: session.user.id
              }], session);
              if (!saved.length) throw new Error("Supabase did not confirm the website assignment.");
            }
          }
          websiteAssignDialog.close();
          await loadWebsiteAssignments();
        } catch (error) {
          websiteAssignMessage.textContent = error.message || "Unable to save the website assignment.";
          websiteAssignMessage.classList.add("is-error");
          refreshWebsiteAssignSave();
        }
      });
      websiteAssignmentsBody.addEventListener("click", async (event) => {
        const viewButton = event.target.closest(".website-assignment-view");
        if (viewButton) {
          viewButton.closest("details").open = false;
          const assignment = allWebsiteAssignments.find((item) => item.id === viewButton.dataset.assignmentId);
          if (!assignment) {
            websiteAssignmentsStatus.textContent = "This website assignment is no longer available. Reload the schedule list and try again.";
            websiteAssignmentsStatus.classList.add("is-error");
            return;
          }
          websiteAssignmentViewTitle.textContent = assignment.templateName;
          websiteAssignmentViewEmployee.textContent = `${assignment.employeeName}${assignment.employeeNumber ? ` · ${assignment.employeeNumber}` : ""}`;
          const shiftDetails = assignment.shiftDetails.length
            ? assignment.shiftDetails.map((shift) => `
              <div class="website-assignment-view-shift is-${shift.type === "Night Shift" ? "night" : "day"}">
                <strong>${escapeHtml(shift.type)}</strong>
                <span>${escapeHtml(shift.time)}</span>
                <small>${escapeHtml(shift.days)}</small>
              </div>
            `).join("")
            : '<span class="website-assignment-view-muted">No shift details</span>';
          const scheduleTypes = assignment.scheduleTypes.length
            ? assignment.scheduleTypes.map((schedule) =>
              `<div><strong>${escapeHtml(schedule.type)}</strong><small>${escapeHtml(schedule.days)}</small></div>`
            ).join("")
            : '<span class="website-assignment-view-muted">No schedule assigned</span>';
          websiteAssignmentViewContent.innerHTML = `
            <div class="website-assignment-view-field"><span>Website template</span><strong>${escapeHtml(assignment.templateName)}</strong><small>${assignment.websiteCount} website${assignment.websiteCount === 1 ? "" : "s"}</small></div>
            <div class="website-assignment-view-field"><span>Schedule type</span>${scheduleTypes}</div>
            <div class="website-assignment-view-field"><span>Shift details</span>${shiftDetails}</div>
            <div class="website-assignment-view-field"><span>Effective period</span><strong>${escapeHtml(assignment.schedulePeriod)}</strong>${assignment.scheduleDuration ? `<small>${escapeHtml(assignment.scheduleDuration)}</small>` : ""}</div>
          `;
          websiteAssignmentViewDialog.showModal();
          return;
        }

        const changeScheduleButton = event.target.closest(".website-assignment-change-schedule");
        if (changeScheduleButton) {
          changeScheduleButton.closest("details").open = false;
          location.hash = "schedules";
          return;
        }

        const changeButton = event.target.closest(".website-assignment-change");
        if (changeButton) {
          changeButton.closest("details").open = false;
          editingWebsiteAssignmentId = changeButton.dataset.assignmentId;
          const cells = [...changeButton.closest("tr").querySelectorAll("td")];
          websiteAssignmentEditStep = 1;
          websiteAssignmentEditContext = {
            currentTemplateId: changeButton.dataset.templateId,
            currentTemplateName: cells[1]?.querySelector("strong")?.textContent.trim() || "Unknown template",
            employeeName: cells[0]?.querySelector("strong")?.textContent.trim() || "Unknown employee",
            employeeId: changeButton.dataset.employeeId,
            scheduleText: cells[2]?.textContent.trim().replace(/\s+/g, " ") || "No schedule details available."
          };
          websiteAssignTitle.textContent = "Edit Website Assignment";
          websiteAssignSaveLabel.textContent = "Confirm & Save";
          websiteAssignDialog.showModal();
          websiteAssignTemplate.disabled = true;
          syncWebsiteAssignTemplateOptions();
          const optionsLoaded = await loadWebsiteAssignOptions();
          if (!optionsLoaded) {
            renderWebsiteAssignEditStep();
            return;
          }
          websiteAssignEmployee.value = changeButton.dataset.employeeId;
          websiteAssignmentEditContext.employeeName = websiteAssignEmployee.selectedOptions[0]?.textContent || websiteAssignmentEditContext.employeeName;
          websiteAssignEmployee.disabled = true;
          try {
            await loadWebsiteAssignmentEditContext(changeButton.dataset.assignmentId, changeButton.dataset.employeeId);
          } catch (error) {
            websiteAssignMessage.textContent = error.message || "Unable to verify the current website assignment.";
            websiteAssignMessage.classList.add("is-error");
            websiteAssignTemplate.disabled = true;
            syncWebsiteAssignTemplateOptions();
            renderWebsiteAssignEditStep();
            return;
          }
          websiteAssignMessage.textContent = "Select a template and review the affected employee before saving.";
          websiteAssignMessage.classList.remove("is-error");
          renderWebsiteAssignEditStep();
          return;
        }

        const terminateButton = event.target.closest(".website-assignment-terminate");
        if (terminateButton) {
          terminateButton.closest("details").open = false;
          const row = terminateButton.closest("tr");
          const label = row.querySelector("td strong")?.textContent || "this website schedule";
          terminateButton.disabled = true;
          try {
            if (!window.LOCTIV_SUPABASE.isConfigured()) {
              const assignments = JSON.parse(localStorage.getItem(demoWebsiteAssignmentsKey) || "[]");
              if (!Array.isArray(assignments)) throw new Error("Local demo website assignments are invalid.");
              const index = assignments.findIndex((item) => item.id === terminateButton.dataset.assignmentId);
              if (index < 0) throw new Error("This website assignment could not be found.");
              const previous = assignments[index];
              assignments[index] = {
                ...previous,
                is_active: false,
                ends_at: new Date().toISOString(),
                terminated_at: new Date().toISOString(),
                updated_at: new Date().toISOString()
              };
              localStorage.setItem(demoWebsiteAssignmentsKey, JSON.stringify(assignments));
              await recordDemoAction("UNASSIGN", `Terminated website blocking for ${label}`, "Website Blocking", {
                record_id: previous.id,
                old_values: previous,
                new_values: assignments[index]
              });
            } else {
              const session = await window.LOCTIV_SUPABASE.getSession();
              if (!session) throw new Error("Sign in with a Supabase administrator account to terminate website assignments.");
              const updated = await window.LOCTIV_SUPABASE.update("website_assignments", {
                id: `eq.${terminateButton.dataset.assignmentId}`
              }, {
                is_active: false,
                ends_at: new Date().toISOString()
              }, session);
              if (!updated.length) throw new Error("Supabase did not confirm the website assignment termination.");
            }
            row.remove();
            showActionFeedback("Website assignment terminated. Blocking stopped.");
            await loadWebsiteAssignments();
          } catch (error) {
            websiteAssignmentsStatus.textContent = error.message || "Unable to terminate the website assignment.";
            websiteAssignmentsStatus.classList.add("is-error");
            terminateButton.disabled = false;
          }
          return;
        }

        const deleteButton = event.target.closest(".website-assignment-delete");
        if (!deleteButton) return;
        deleteButton.closest("details").open = false;
        const row = deleteButton.closest("tr");
        const label = row.querySelector("td strong").textContent || "this website schedule";
        if (!await confirmDelete(`Delete the assignment for “${label}”?`)) return;
        deleteButton.disabled = true;
        let deletionCompleted = false;
        try {
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            const assignments = JSON.parse(localStorage.getItem(demoWebsiteAssignmentsKey) || "[]");
            if (!Array.isArray(assignments)) throw new Error("Local demo website assignments are invalid.");
            const removedAssignment = assignments.find((item) => item.id === deleteButton.dataset.assignmentId);
            localStorage.setItem(demoWebsiteAssignmentsKey, JSON.stringify(
              assignments.filter((item) => item.id !== deleteButton.dataset.assignmentId)
            ));
            deletionCompleted = true;
            await recordDemoAction(
              "UNASSIGN",
              "Unassigned website blocking from an employee",
              "Website Blocking",
              {
                record_id: removedAssignment?.id || deleteButton.dataset.assignmentId,
                old_values: removedAssignment,
                new_values: null
              }
            );
          } else {
            const session = await window.LOCTIV_SUPABASE.getSession();
            if (!session) throw new Error("Sign in with a Supabase administrator account to delete website assignments.");
            const deleted = await window.LOCTIV_SUPABASE.delete(
              "website_assignments",
              { id: `eq.${deleteButton.dataset.assignmentId}` },
              session
            );
            if (!deleted.length) throw new Error("Supabase did not confirm the assignment deletion.");
            deletionCompleted = true;
          }
          row.remove();
          showActionFeedback("Website assignment deleted.");
          await loadWebsiteAssignments();
        } catch (error) {
          if (!deletionCompleted) {
            await recordDeleteFailure("Website Blocking", deleteButton.dataset.assignmentId, label, error);
          }
          websiteAssignmentsStatus.textContent = error.message || "Unable to delete the website assignment.";
          websiteAssignmentsStatus.classList.add("is-error");
          deleteButton.disabled = false;
        }
      });
      websiteAssignmentMonthInput.value = currentWebsiteScheduleMonth();
      updateWebsiteScheduleMonthLabel();
      const moveWebsiteScheduleMonth = (offset) => {
        const [year, month] = websiteAssignmentMonthInput.value.split("-").map(Number);
        const nextMonth = new Date(Date.UTC(year, month - 1 + offset, 1));
        websiteAssignmentMonthInput.value = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, "0")}`;
        updateWebsiteScheduleMonthLabel();
        loadWebsiteAssignments();
      };
      document.querySelector("#website-assignment-month-prev").addEventListener("click", () => moveWebsiteScheduleMonth(-1));
      document.querySelector("#website-assignment-month-next").addEventListener("click", () => moveWebsiteScheduleMonth(1));
      document.querySelector("#website-assignment-month-picker").addEventListener("click", () => {
        if (typeof websiteAssignmentMonthInput.showPicker === "function") {
          websiteAssignmentMonthInput.showPicker();
          return;
        }
        websiteAssignmentMonthInput.focus();
        websiteAssignmentMonthInput.click();
      });
      websiteAssignmentMonthInput.addEventListener("change", () => {
        if (!websiteAssignmentMonthInput.value) return;
        updateWebsiteScheduleMonthLabel();
        loadWebsiteAssignments();
      });
      window.addEventListener("loctiv-schedule-synchronized", () => {
        loadWebsiteAssignments();
      });
      loadWebsiteAssignments();

      const form = document.querySelector("#blocked-template-form");
      const nameInput = document.querySelector("#blocked-template-name");
      const domainsInput = document.querySelector("#blocked-template-domains");
      const domainEntry = document.querySelector("#blocked-template-domain-entry");
      const domainChips = document.querySelector("#blocked-template-domain-chips");
      const saveButton = document.querySelector("#blocked-template-save");
      const cancelButton = document.querySelector("#blocked-template-cancel");
      const formMessage = document.querySelector("#blocked-template-message");
      const listBody = document.querySelector("#blocked-templates-body");
      const listStatus = document.querySelector("#blocked-templates-status");
      const blockedTemplatesPagination = createTablePagination(listBody, "blocked website template", 3);
      let editingTemplateId = null;
      let selectedDomains = [];

      const normalizeTemplateDomains = (input) => {
        const values = input.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
        if (!values.length) throw new Error("Enter at least one website domain.");
        const domains = values.map((value) => {
          if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value) && !/^https?:\/\//i.test(value)) {
            throw new Error(`“${value}” must use an HTTP or HTTPS website address.`);
          }
          let parsed;
          try {
            parsed = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
          } catch {
            throw new Error(`“${value}” is not a valid website domain.`);
          }
          if (parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.username || parsed.password || parsed.port) {
            throw new Error(`“${value}” must be a domain only, without a path, query, or port.`);
          }
          const domain = parsed.hostname.replace(/\.$/, "").replace(/^www\./i, "").toLowerCase();
          const labels = domain.split(".");
          if (
            domain.length > 253 ||
            labels.length < 2 ||
            labels.some((label) => !/^(?=.{1,63}$)[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label))
          ) {
            throw new Error(`“${value}” is not a valid domain. Enter a domain such as example.com without a path.`);
          }
          return domain;
        });
        const uniqueDomains = [...new Set(domains)];
        if (uniqueDomains.length !== domains.length) {
          throw new Error("Each website domain can only be listed once.");
        }
        return uniqueDomains;
      };

      const syncTemplateDomains = () => {
        domainsInput.value = selectedDomains.join("\n");
        domainChips.innerHTML = selectedDomains.map((domain, index) => `
          <span class="blocked-template-domain-chip" role="listitem">
            <span>${escapeHtml(domain)}</span>
            <button type="button" data-remove-domain="${index}" aria-label="Remove ${escapeHtml(domain)}">×</button>
          </span>
        `).join("");
      };

      const setTemplateDomains = (domains) => {
        selectedDomains = [];
        for (const value of domains) {
          const domain = normalizeTemplateDomains(value)[0];
          if (!selectedDomains.includes(domain)) selectedDomains.push(domain);
        }
        syncTemplateDomains();
      };

      const addTemplateDomains = (rawValues) => {
        const values = rawValues.split(/[\n,;]+/).map((value) => value.trim()).filter(Boolean);
        if (!values.length) return true;
        try {
          const normalized = values.flatMap((value) => normalizeTemplateDomains(value));
          const duplicates = normalized.filter((domain, index) =>
            selectedDomains.includes(domain) || normalized.indexOf(domain) !== index
          );
          if (duplicates.length) throw new Error(`“${duplicates[0]}” is already in the domain list.`);
          selectedDomains.push(...normalized);
          syncTemplateDomains();
          formMessage.textContent = "";
          formMessage.classList.remove("is-error");
          domainEntry.value = "";
          return true;
        } catch (error) {
          formMessage.textContent = error.message;
          formMessage.classList.add("is-error");
          return false;
        }
      };

      domainEntry.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === "," || event.key === ";") {
          event.preventDefault();
          addTemplateDomains(domainEntry.value);
        } else if (event.key === "Backspace" && !domainEntry.value && selectedDomains.length) {
          selectedDomains.pop();
          syncTemplateDomains();
        }
      });

      domainEntry.addEventListener("paste", (event) => {
        const pasted = event.clipboardData?.getData("text") || "";
        if (!/[\n,;]/.test(pasted)) return;
        event.preventDefault();
        addTemplateDomains(pasted);
      });

      domainChips.addEventListener("click", (event) => {
        const removeButton = event.target.closest("[data-remove-domain]");
        if (!removeButton) return;
        selectedDomains.splice(Number(removeButton.dataset.removeDomain), 1);
        syncTemplateDomains();
        domainEntry.focus();
      });

      const renderBlockedTemplateRows = (templates) => {
        blockedTemplatesPagination.setRows(templates.map((template) => {
            const domains = template.domains || [];
            const visibleDomains = domains.slice(0, 3);
            const remainingDomains = domains.slice(3);
            return `
              <tr>
                <td><strong>${escapeHtml(template.name)}</strong></td>
                <td>
                  ${visibleDomains.map((domain) => `<span class="blocked-template-domain">${escapeHtml(domain)}</span>`).join("")}
                  ${remainingDomains.length ? `<span class="blocked-template-domain blocked-template-more" title="${escapeHtml(remainingDomains.join(", "))}" aria-label="${remainingDomains.length} more website${remainingDomains.length === 1 ? "" : "s"}">+${remainingDomains.length}</span>` : ""}
                </td>
                <td>
                  <details class="schedule-template-actions blocked-template-actions">
                    <summary aria-label="Actions for ${escapeHtml(template.name)}" title="Template actions">
                      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 8.25a3.75 3.75 0 1 0 0 7.5 3.75 3.75 0 0 0 0-7.5Z"></path><path d="m19.4 13.5 1.1.85-1.1 1.9-1.3-.5a7.8 7.8 0 0 1-1.45.84l-.2 1.4h-2.2l-.2-1.4a7.8 7.8 0 0 1-1.45-.84l-1.3.5-1.1-1.9 1.1-.85a7.4 7.4 0 0 1 0-1.68l-1.1-.85 1.1-1.9 1.3.5a7.8 7.8 0 0 1 1.45-.84l.2-1.4h2.2l.2 1.4a7.8 7.8 0 0 1 1.45.84l1.3-.5 1.1 1.9-1.1.85a7.4 7.4 0 0 1 0 1.68Z" transform="translate(-1.5 -1.5)"></path></svg>
                    </summary>
                    <div class="schedule-template-menu">
                      <button class="schedule-template-menu-item" type="button" data-action="view" data-template-id="${escapeHtml(template.id)}">View</button>
                      <button class="schedule-template-menu-item" type="button" data-action="edit" data-template-id="${escapeHtml(template.id)}">Edit</button>
                      <button class="schedule-template-menu-item is-danger" type="button" data-action="delete" data-template-id="${escapeHtml(template.id)}">Delete</button>
                    </div>
                  </details>
                </td>
              </tr>
            `;
          }),
          '<tr><td class="blocked-template-empty" colspan="3">No blocked website templates yet.</td></tr>');
      };

      const loadBlockedTemplates = async () => {
        listStatus.classList.remove("is-error");
        listStatus.textContent = "";
        try {
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            const templates = readDemoWebsiteTemplates();
            renderBlockedTemplateRows(templates);
            return;
          }
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in with a Supabase administrator account to load website templates.");
          const templates = await window.LOCTIV_SUPABASE.query("website_templates", {
            select: "id,name,description,is_active",
            order: "updated_at.desc"
          }, session);
          if (!templates.length) {
            renderBlockedTemplateRows([]);
            return;
          }
          const templateIds = templates.map((template) => template.id);
          const domains = await window.LOCTIV_SUPABASE.query("website_template_domains", {
            select: "template_id,domain,normalized_domain",
            template_id: `in.(${templateIds.join(",")})`,
            order: "normalized_domain.asc"
          }, session);
          const domainsByTemplate = new Map();
          domains.forEach((entry) => {
            if (!domainsByTemplate.has(entry.template_id)) domainsByTemplate.set(entry.template_id, []);
            domainsByTemplate.get(entry.template_id).push(entry.normalized_domain || entry.domain);
          });
          renderBlockedTemplateRows(templates.map((template) => ({
            ...template,
            domains: domainsByTemplate.get(template.id) || []
          })));
        } catch (error) {
          renderBlockedTemplateRows([]);
          listStatus.textContent = error.message || "Unable to load blocked website templates.";
          listStatus.classList.add("is-error");
        }
      };

      const resetBlockedTemplateForm = () => {
        editingTemplateId = null;
        form.reset();
        setTemplateDomains([]);
        saveButton.textContent = "Save template";
        cancelButton.hidden = true;
      };

      const findBlockedTemplate = async (templateId) => {
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          return readDemoWebsiteTemplates().find((template) => template.id === templateId);
        }
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in with a Supabase administrator account to edit website templates.");
        const templates = await window.LOCTIV_SUPABASE.query("website_templates", {
          select: "id,name,description,is_active",
          id: `eq.${templateId}`
        }, session);
        if (!templates.length) return null;
        const domains = await window.LOCTIV_SUPABASE.query("website_template_domains", {
          select: "domain,normalized_domain",
          template_id: `eq.${templateId}`,
          order: "normalized_domain.asc"
        }, session);
        return {
          ...templates[0],
          domains: domains.map((entry) => entry.normalized_domain || entry.domain)
        };
      };

      const viewDialog = document.querySelector("#blocked-template-view-dialog");
      const closeViewDialog = () => viewDialog.close();
      document.querySelectorAll("[data-blocked-template-view-close]").forEach((button) => {
        button.addEventListener("click", closeViewDialog);
      });
      viewDialog.addEventListener("click", (event) => {
        if (event.target === viewDialog) closeViewDialog();
      });

      listBody.addEventListener("click", async (event) => {
        const actionButton = event.target.closest("[data-action][data-template-id]");
        if (!actionButton) return;
        const { action, templateId } = actionButton.dataset;
        const menu = actionButton.closest("details");
        menu.open = false;
        formMessage.classList.remove("is-error");
        listStatus.classList.remove("is-error");

        if (action === "view") {
          try {
            const template = await findBlockedTemplate(templateId);
            if (!template) throw new Error("This website template could not be found.");
            document.querySelector("#blocked-template-view-title").textContent = template.name;
            document.querySelector("#blocked-template-view-summary").textContent =
              `${(template.domains || []).length} website${(template.domains || []).length === 1 ? "" : "s"} in this template`;
            const domainList = document.querySelector("#blocked-template-view-domains");
            const domains = template.domains || [];
            domainList.innerHTML = domains.length
              ? domains.map((domain) => `<li><span class="blocked-template-domain-status" aria-hidden="true">✓</span><span>${escapeHtml(domain)}</span></li>`).join("")
              : '<li class="blocked-template-view-empty">No websites are listed in this template.</li>';
            viewDialog.showModal();
          } catch (error) {
            listStatus.textContent = error.message || "Unable to load the website template.";
            listStatus.classList.add("is-error");
          }
          return;
        }

        if (action === "edit") {
          try {
            const template = await findBlockedTemplate(templateId);
            if (!template) throw new Error("This website template could not be found.");
            editingTemplateId = templateId;
            nameInput.value = template.name;
            setTemplateDomains(template.domains || []);
            saveButton.textContent = "Save changes";
            cancelButton.hidden = false;
            formMessage.textContent = `Editing “${template.name}”.`;
            form.scrollIntoView({ behavior: "smooth", block: "start" });
            nameInput.focus();
          } catch (error) {
            formMessage.textContent = error.message || "Unable to load the website template.";
            formMessage.classList.add("is-error");
          }
          return;
        }

        if (action === "delete") {
          const templateRow = actionButton.closest("tr");
          const templateName = templateRow.querySelector("td strong").textContent;
          if (!await confirmDelete(`Delete the website template “${templateName}”?`)) return;
          actionButton.disabled = true;
          let deletionCompleted = false;
          try {
            if (!window.LOCTIV_SUPABASE.isConfigured()) {
              const existingTemplate = readDemoWebsiteTemplates().find((template) => template.id === templateId);
              const templates = readDemoWebsiteTemplates().filter((template) => template.id !== templateId);
              const assignments = JSON.parse(localStorage.getItem(demoWebsiteAssignmentsKey) || "[]");
              if (Array.isArray(assignments)) {
                const nextAssignments = assignments.filter((assignment) => assignment.template_id !== templateId);
                localStorage.setItem(demoWebsiteAssignmentsKey, JSON.stringify(nextAssignments));
              }
              localStorage.setItem(demoWebsiteTemplatesKey, JSON.stringify(templates));
              deletionCompleted = true;
              await recordDemoAction(
                "DELETE",
                `Deleted website blocking template “${existingTemplate?.name || templateId}”`,
                "Website Blocking Templates",
                {
                  record_id: templateId,
                  old_values: existingTemplate,
                  new_values: { deletion_type: "permanent", operation_result: "success" }
                }
              );
            } else {
              const session = await window.LOCTIV_SUPABASE.getSession();
              if (!session) throw new Error("Sign in with a Supabase administrator account to delete website templates.");
              const deleted = await window.LOCTIV_SUPABASE.delete("website_templates", { id: `eq.${templateId}` }, session);
              if (!deleted.length) throw new Error("Supabase did not confirm the website template deletion.");
              deletionCompleted = true;
            }
            if (editingTemplateId === templateId) resetBlockedTemplateForm();
            listStatus.textContent = `Deleted “${templateName}”.`;
            showActionFeedback(`Website template “${templateName}” deleted.`);
            await loadBlockedTemplates();
          } catch (error) {
            if (!deletionCompleted) await recordDeleteFailure("Website Blocking Templates", templateId, templateName, error);
            listStatus.textContent = error.message || "Unable to delete the website template.";
            listStatus.classList.add("is-error");
            actionButton.disabled = false;
          }
        }
      });

      cancelButton.addEventListener("click", () => {
        resetBlockedTemplateForm();
        formMessage.classList.remove("is-error");
        formMessage.textContent = "Edit cancelled.";
      });

      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        formMessage.classList.remove("is-error");
        listStatus.classList.remove("is-error");
        const name = nameInput.value.trim();
        if (!name) {
          formMessage.textContent = "Enter a template name.";
          formMessage.classList.add("is-error");
          nameInput.focus();
          return;
        }
        let domains;
        if (domainEntry.value.trim() && !addTemplateDomains(domainEntry.value)) {
          domainEntry.focus();
          return;
        }
        try {
          domains = normalizeTemplateDomains(domainsInput.value);
        } catch (error) {
          formMessage.textContent = error.message;
          formMessage.classList.add("is-error");
          domainEntry.focus();
          return;
        }

        saveButton.disabled = true;
        formMessage.textContent = editingTemplateId ? "Saving website template changes…" : "Saving blocked website template…";
        try {
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            const templates = readDemoWebsiteTemplates();
            const previousTemplate = templates.find((template) => template.id === editingTemplateId) || null;
            const now = new Date().toISOString();
            const updatedTemplates = editingTemplateId
              ? templates.map((template) => template.id === editingTemplateId
                ? { ...template, name, domains, updated_at: now }
                : template)
              : [{ id: `demo-website-template-${Date.now()}`, name, domains, created_at: now, updated_at: now }, ...templates];
            localStorage.setItem(demoWebsiteTemplatesKey, JSON.stringify(updatedTemplates));
            const savedTemplate = editingTemplateId
              ? updatedTemplates.find((template) => template.id === editingTemplateId)
              : updatedTemplates[0];
            const action = previousTemplate ? "UPDATE" : "CREATE";
            await recordDemoAction(
              action,
              `${action === "CREATE" ? "Created" : "Updated"} website blocking template “${name}”`,
              "Website Blocking Templates",
              {
                record_id: savedTemplate?.id || null,
                old_values: previousTemplate,
                new_values: savedTemplate
              }
            );
          } else {
            const session = await window.LOCTIV_SUPABASE.getSession();
            if (!session) throw new Error("Sign in with a Supabase administrator account to save website templates.");
            let templateId = editingTemplateId;
            if (editingTemplateId) {
              const updated = await window.LOCTIV_SUPABASE.update("website_templates", { id: `eq.${editingTemplateId}` }, { name }, session);
              if (!updated.length) throw new Error("Supabase did not confirm the updated website template.");
              await window.LOCTIV_SUPABASE.delete("website_template_domains", { template_id: `eq.${editingTemplateId}` }, session);
            } else {
              const created = await window.LOCTIV_SUPABASE.insert("website_templates", [{
                name,
                description: "Specific domain matching; subdomains are excluded.",
                created_by: session.user.id
              }], session);
              if (!created.length) throw new Error("Supabase did not return the saved website template.");
              templateId = created[0].id;
            }
            const savedDomains = await window.LOCTIV_SUPABASE.insert("website_template_domains", domains.map((domain) => ({
              template_id: templateId,
              domain,
              normalized_domain: domain
            })), session);
            if (savedDomains.length !== domains.length) {
              throw new Error(`The template was saved, but only ${savedDomains.length} of ${domains.length} domains were confirmed.`);
            }
          }
          const wasEditing = Boolean(editingTemplateId);
          resetBlockedTemplateForm();
          formMessage.textContent = wasEditing ? "Website template updated." : "Blocked website template saved.";
          showActionFeedback(wasEditing ? "Website template updated." : "Blocked website template saved.");
          await loadBlockedTemplates();
        } catch (error) {
          formMessage.textContent = error.message || "Unable to save the blocked website template.";
          formMessage.classList.add("is-error");
        } finally {
          saveButton.disabled = false;
        }
      });

      loadBlockedTemplates();
    }

    if (key === "schedules") {
      const scheduleIdInput = document.querySelector("#shift-schedule-id");
      const scheduleName = document.querySelector("#shift-schedule-name");
      const activeToggle = document.querySelector("#shift-schedule-active");
      const message = document.querySelector("#shift-schedule-message");
      const nightNotice = document.querySelector("#shift-night-notice");
      const nightSummary = document.querySelector("#shift-night-summary");
      const templatesBody = document.querySelector("#schedule-templates-body");
      const scheduleTemplatesPagination = createTablePagination(templatesBody, "schedule template", 4);
      const templatesMessage = document.querySelector("#schedule-templates-message");
      const scheduleChartMessage = document.querySelector("#schedule-chart-message");
      const scheduleChartList = document.querySelector("#schedule-chart-list");
      const scheduleWeekStart = document.querySelector("#schedule-week-start");
      const scheduleWeekRange = document.querySelector("#schedule-week-range");
      const scheduleEmployeeSearch = document.querySelector("#schedule-employee-search");
      const scheduleBulkTemplate = document.querySelector("#schedule-bulk-template");
      const scheduleBulkEmployees = document.querySelector("#schedule-bulk-employees");
      const scheduleBulkEmployeeSearch = document.querySelector("#schedule-bulk-employee-search");
      const scheduleBulkEmployeeToggle = document.querySelector("#schedule-bulk-employee-toggle");
      const scheduleBulkEmployeePicker = document.querySelector("#schedule-bulk-employee-picker");
      const scheduleBulkSelectedEmployees = document.querySelector("#schedule-add-selected-employees");
      const scheduleBulkApply = document.querySelector("#schedule-bulk-apply");
      const scheduleBulkMessage = document.querySelector("#schedule-bulk-message");
      const scheduleAddDialog = document.querySelector("#schedule-add-dialog");
      const scheduleAddStart = document.querySelector("#schedule-add-start");
      const scheduleAddEnd = document.querySelector("#schedule-add-end");
      const scheduleExportDialog = document.querySelector("#schedule-export-dialog");
      const scheduleExportForm = document.querySelector("#schedule-export-form");
      const scheduleExportEmployee = document.querySelector("#schedule-export-employee");
      const scheduleExportEmployeeTrigger = document.querySelector("#schedule-export-employee-trigger");
      const scheduleExportEmployeeValue = document.querySelector("#schedule-export-employee-value");
      const scheduleExportEmployeeOptions = document.querySelector("#schedule-export-employee-options");
      const scheduleExportEmployeeSearch = document.querySelector("#schedule-export-employee-search");
      const scheduleExportEmployeeOptionList = document.querySelector("#schedule-export-employee-option-list");
      const scheduleExportEmployeeEmpty = document.querySelector("#schedule-export-employee-empty");
      const scheduleExportEmployeeMessage = document.querySelector("#schedule-export-employee-message");
      const scheduleExportStart = document.querySelector("#schedule-export-start");
      const scheduleExportEnd = document.querySelector("#schedule-export-end");
      const scheduleBulkRemark = document.querySelector("#schedule-bulk-remark");
      const scheduleDayDialog = document.querySelector("#schedule-day-dialog");
      const scheduleDayTemplate = document.querySelector("#schedule-day-template");
      const scheduleDayPreview = document.querySelector("#schedule-day-preview");
      const scheduleDayRemark = document.querySelector("#schedule-day-remark");
      const scheduleDayMessage = document.querySelector("#schedule-day-message");
      const scheduleDaySave = document.querySelector("#schedule-day-save");
      const rows = [...document.querySelectorAll(".shift-day-row")];
      let nightPolicy = { ...defaultScheduleNightPolicy };
      let scheduleTemplates = [];
      let scheduleTemplateRules = new Map();
      let scheduleEmployees = [];
      let selectedBulkEmployeeIds = new Set();
      let employeeAssignments = new Map();
      let selectedScheduleDay = null;
      let selectedBulkTemplateId = "";
      let scheduleChartRequestId = 0;
      let scheduleEmployeePageSize = 10;
      let scheduleEmployeePage = 0;

      const setMessage = (text, isError) => {
        message.textContent = text;
        message.classList.toggle("is-error", Boolean(isError));
        message.classList.toggle("is-success", !isError && /(saved|updated|applied|success)/i.test(text));
      };

      const updateScheduleEmployeePagination = () => {
        const rowsOnChart = [...scheduleChartList.querySelectorAll(".schedule-employee-row")];
        if (!rowsOnChart.length) return;
        const query = scheduleEmployeeSearch.value.trim().toLowerCase();
        const matchingRows = rowsOnChart.filter((row) =>
          !query || row.dataset.employeeSearch.includes(query)
        );
        const pageCount = Math.max(1, Math.ceil(matchingRows.length / scheduleEmployeePageSize));
        scheduleEmployeePage = Math.min(scheduleEmployeePage, pageCount - 1);
        const firstVisible = scheduleEmployeePage * scheduleEmployeePageSize;
        const lastVisible = firstVisible + scheduleEmployeePageSize;
        const visibleRows = new Set(matchingRows.slice(firstVisible, lastVisible));
        rowsOnChart.forEach((row) => {
          row.hidden = !visibleRows.has(row);
        });

        const pagination = scheduleChartList.querySelector(".schedule-chart-pagination");
        if (!pagination) return;
        pagination.hidden = false;
        pagination.querySelector(".schedule-chart-page-navigation").hidden =
          matchingRows.length <= scheduleEmployeePageSize;
        pagination.querySelector(".schedule-chart-page-status").textContent = matchingRows.length
          ? `Showing ${firstVisible + 1}–${Math.min(lastVisible, matchingRows.length)} of ${matchingRows.length} employees`
          : "No employees match your search";
        pagination.querySelector(".schedule-chart-page-buttons").innerHTML =
          paginationPageItems(pageCount, scheduleEmployeePage + 1, "schedule-page-number");
        pagination.querySelector('[data-page-direction="previous"]').disabled = scheduleEmployeePage === 0;
        pagination.querySelector('[data-page-direction="next"]').disabled = scheduleEmployeePage >= pageCount - 1;
      };

      const syncScheduleExportEmployeePicker = () => {
        const selectedOptions = [...scheduleExportEmployee.selectedOptions];
        scheduleExportEmployeeValue.textContent = selectedOptions.length
          ? selectedOptions.length === 1
            ? selectedOptions[0].textContent
            : `${selectedOptions.length} employees selected`
          : "Select employee(s)";
        document.querySelector("#schedule-export-employee-selected").innerHTML = selectedOptions.map((option) => `
          <span class="schedule-export-employee-chip">
            <span>${escapeHtml(option.textContent)}</span>
            <button type="button" data-remove-employee="${escapeHtml(option.value)}" aria-label="Remove ${escapeHtml(option.textContent)}">×</button>
          </span>
        `).join("");
        scheduleExportEmployeeOptionList.innerHTML = [...scheduleExportEmployee.options]
          .map((option) => `
            <button class="website-template-select-option" type="button" role="option"
              data-employee-value="${escapeHtml(option.value)}"
              aria-selected="${option.selected}">${escapeHtml(option.textContent)}</button>
          `).join("");
        const search = scheduleExportEmployeeSearch.value.trim().toLowerCase();
        const options = [...scheduleExportEmployeeOptionList.querySelectorAll("[data-employee-value]")];
        options.forEach((option) => {
          option.hidden = !option.textContent.toLowerCase().includes(search);
        });
        scheduleExportEmployeeEmpty.hidden = options.some((option) => !option.hidden);
      };

      const updateDayRow = (row) => {
        const enabled = row.querySelector(".shift-enabled").checked;
        const overnightInput = row.querySelector(".shift-overnight");
        const overnight = overnightInput.checked;
        const lunchEnabled = row.querySelector(".shift-lunch-enabled").checked;
        overnightInput.closest(".shift-switch").classList.toggle("is-night-active", enabled && overnight);
        row.querySelectorAll(".shift-start, .shift-end, .shift-overnight, .shift-lunch-enabled, .shift-lunch-start, .shift-lunch-end")
          .forEach((input) => { input.disabled = !enabled; });
        overnightInput.disabled = !enabled;
        row.querySelector(".shift-lunch-start").disabled = !enabled || !lunchEnabled;
        row.querySelector(".shift-lunch-end").disabled = !enabled || !lunchEnabled;
        row.querySelector(".shift-type-badge").textContent = enabled
          ? (overnight ? "Night Shift" : "Day Shift")
          : "Day Off";
        row.querySelector(".shift-type-badge").classList.toggle("is-day", enabled && !overnight);
        row.querySelector(".shift-type-badge").classList.toggle("is-night", enabled && overnight);
        row.classList.toggle("is-disabled", !enabled);
        row.classList.toggle("is-overnight", enabled && overnight);
      };

      const copyPreviousDay = (row) => {
        const index = rows.indexOf(row);
        const previousRow = rows[index - 1];
        if (!previousRow) return;
        [".shift-enabled", ".shift-start", ".shift-end", ".shift-overnight",
          ".shift-lunch-enabled", ".shift-lunch-start", ".shift-lunch-end"].forEach((selector) => {
          row.querySelector(selector).value = previousRow.querySelector(selector).value;
          if (row.querySelector(selector).type === "checkbox") {
            row.querySelector(selector).checked = previousRow.querySelector(selector).checked;
          }
        });
        updateDayRow(row);
        updateNightNotice();
        setMessage(`Copied ${previousRow.querySelector(".shift-day-name").textContent} settings to ${row.querySelector(".shift-day-name").textContent}.`, false);
        showActionFeedback("Previous day settings copied.");
      };

      const formatShiftTime = (value) => {
        if (!value) return "--:--";
        return formatSystemClockValue(value);
      };

      const addMinutesToTime = (value, minutes) => {
        const [hour, minute] = value.split(":").map(Number);
        const total = (hour * 60 + minute + minutes) % (24 * 60);
        return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
      };

      const updateNightNotice = () => {
        const nightRows = rows.filter((row) =>
          row.querySelector(".shift-enabled").checked &&
          row.querySelector(".shift-overnight").checked
        );
        nightNotice.hidden = nightRows.length === 0;
        if (!nightRows.length) return;
        const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
        const first = nightRows[0];
        const last = nightRows[nightRows.length - 1];
        const dayRange = first === last
          ? dayNames[Number(first.dataset.weekday)]
          : `${dayNames[Number(first.dataset.weekday)].slice(0, 3)} – ${dayNames[Number(last.dataset.weekday)].slice(0, 3)}`;
        const start = formatShiftTime(first.querySelector(".shift-start").value);
        const end = formatShiftTime(first.querySelector(".shift-end").value);
        nightSummary.textContent = `${dayRange}: ${start} – ${end} (Overnight Shift)`;
      };

      const loadNightPolicy = async () => {
        if (!window.LOCTIV_SUPABASE.isConfigured()) return;
        try {
          nightPolicy = await loadScheduleNightPolicy();
          rows.forEach(updateDayRow);
          updateNightNotice();
        } catch (error) {
          setMessage(error.message || "Unable to load schedule settings.", true);
        }
      };

      const applyTemplate = (template, rename) => {
        const night = template === "night";
        rows.forEach((row) => {
          const weekday = Number(row.dataset.weekday);
          const workingDay = weekday >= 1 && weekday <= 5;
          row.querySelector(".shift-enabled").checked = workingDay;
          row.querySelector(".shift-start").value = night ? "22:00" : "08:00";
          row.querySelector(".shift-end").value = night ? "06:00" : "17:00";
          row.querySelector(".shift-overnight").checked = night && workingDay;
          row.querySelector(".shift-lunch-enabled").checked = workingDay;
          row.querySelector(".shift-lunch-start").value = night ? "01:00" : "12:00";
          row.querySelector(".shift-lunch-end").value = night ? "02:00" : "13:00";
          updateDayRow(row);
        });
        if (rename) scheduleName.value = night ? "Night Shift" : "Day Shift";
        updateNightNotice();
      };

      const getCurrentManilaDate = () => {
        const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
          timeZone: "Asia/Manila",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
        return `${parts.year}-${parts.month}-${parts.day}`;
      };

      const offsetScheduleDate = (dateValue, offset) => {
        const date = new Date(`${dateValue}T00:00:00Z`);
        date.setUTCDate(date.getUTCDate() + offset);
        return date.toISOString().slice(0, 10);
      };

      const scheduleDateDetails = (dateValue) => {
        const date = new Date(`${dateValue}T00:00:00Z`);
        return {
          weekday: date.getUTCDay(),
          label: `${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(date)}, ${formatSystemDate(dateValue)}`,
          shortDate: formatSystemDate(dateValue)
        };
      };

      const scheduleAssignmentKey = (employeeId, dateValue) => `${employeeId}:${dateValue}`;

      const selectedBulkEmployees = () => [...selectedBulkEmployeeIds];

      const updateBulkSelection = () => {
        const selectedIds = selectedBulkEmployees();
        const selectedCount = selectedIds.length;
        const selectedEmployees = scheduleEmployees.filter((employee) => selectedBulkEmployeeIds.has(employee.id));
        scheduleBulkSelectedEmployees.innerHTML = selectedEmployees.map((employee) => `
          <span class="schedule-add-employee-chip">
            <span>${escapeHtml(employee.name)}</span>
            <button type="button" data-remove-employee="${escapeHtml(employee.id)}" aria-label="Remove ${escapeHtml(employee.name)}">×</button>
          </span>
        `).join("");
        scheduleBulkEmployees.querySelectorAll("[data-employee-id]").forEach((option) => {
          option.setAttribute("aria-pressed", String(selectedBulkEmployeeIds.has(option.dataset.employeeId)));
        });
        scheduleBulkEmployeeToggle.querySelector("span").textContent = selectedCount
          ? selectedCount === 1
            ? selectedEmployees[0].name
            : `${selectedCount} employees selected`
          : "Select employee(s)";
        scheduleBulkEmployeeToggle.setAttribute("aria-expanded", String(!scheduleBulkEmployeePicker.hidden));
      };

      const updateScheduleAddRange = () => {
        const today = getCurrentManilaDate();
        scheduleAddStart.min = today;
        scheduleAddEnd.min = scheduleAddStart.value > today ? scheduleAddStart.value : today;
        scheduleAddStart.max = scheduleAddEnd.value || "";
        scheduleBulkApply.textContent = "Save";
        updateBulkSelection();
      };
      const clearScheduleBulkError = () => {
        scheduleBulkMessage.textContent = "";
        scheduleBulkMessage.classList.remove("is-error");
      };
      const rejectInvalidScheduleDate = (input) => {
        if (!input.validity.badInput) return;
        input.value = "";
        scheduleBulkMessage.textContent = "Year 0000 is invalid. Enter a year of 0001 or later.";
        scheduleBulkMessage.classList.add("is-error");
        updateScheduleAddRange();
      };

      const updateScheduleWeekRange = () => {
        if (!scheduleWeekStart.value) return "";
        const startDate = new Date(`${scheduleWeekStart.value}T00:00:00Z`);
        const endDateValue = offsetScheduleDate(scheduleWeekStart.value, 6);
        const endDate = new Date(`${endDateValue}T00:00:00Z`);
        const dateFormatter = new Intl.DateTimeFormat("en-US", {
          timeZone: "UTC",
          month: "short",
          day: "numeric"
        });
        const startLabel = dateFormatter.format(startDate);
        const endLabel = dateFormatter.format(endDate);
        const startYear = startDate.getUTCFullYear();
        const endYear = endDate.getUTCFullYear();
        scheduleWeekRange.textContent = `${startLabel} – ${endLabel}, ${startYear === endYear ? endYear : `${startYear} – ${endYear}`}`;
        return endDateValue;
      };

      const renderScheduleTemplateControls = () => {
        selectedBulkEmployeeIds = new Set([...selectedBulkEmployeeIds].filter((id) =>
          scheduleEmployees.some((employee) => employee.id === id)
        ));
        const search = scheduleBulkEmployeeSearch.value.trim().toLowerCase();
        scheduleBulkEmployees.innerHTML = scheduleEmployees.length
          ? scheduleEmployees.map((employee) => `
            <button class="schedule-add-employee-option" type="button" role="button"
              data-employee-id="${escapeHtml(employee.id)}"
              aria-pressed="${selectedBulkEmployeeIds.has(employee.id)}"
              ${search && !employee.name.toLowerCase().includes(search) ? "hidden" : ""}>
              <span>${escapeHtml(employee.name)}</span>
            </button>
          `).join("")
          : '<span class="schedule-add-employee-empty">No active employees available.</span>';
        if (!scheduleTemplates.some((template) => template.id === selectedBulkTemplateId)) {
          selectedBulkTemplateId = "";
        }
        scheduleBulkTemplate.replaceChildren(new Option("Choose a schedule", ""));
        scheduleTemplates.forEach((template) => {
          scheduleBulkTemplate.add(new Option(template.name, template.id));
        });
        scheduleBulkTemplate.value = selectedBulkTemplateId;
        scheduleExportEmployee.replaceChildren();
        scheduleEmployees.forEach((employee) => {
          const label = employee.name;
          const option = new Option(label, employee.id);
          option.dataset.employeeName = employee.name;
          option.dataset.employeeNumber = employee.employee_number || "";
          option.dataset.department = employee.department || "";
          scheduleExportEmployee.add(option);
        });
        scheduleExportEmployee.value = "";
        syncScheduleExportEmployeePicker();
        updateBulkSelection();
      };

      const resetEditor = () => {
        scheduleIdInput.value = "";
        scheduleName.value = "";
        scheduleName.setCustomValidity("");
        rows.forEach((row) => {
          row.querySelector(".shift-enabled").checked = false;
          row.querySelector(".shift-start").value = "";
          row.querySelector(".shift-end").value = "";
          row.querySelector(".shift-overnight").checked = false;
          row.querySelector(".shift-lunch-enabled").checked = false;
          row.querySelector(".shift-lunch-start").value = "";
          row.querySelector(".shift-lunch-end").value = "";
          updateDayRow(row);
        });
        updateNightNotice();
        activeToggle.checked = true;
        document.querySelectorAll(".shift-preset-button").forEach((button) => {
          button.classList.remove("is-selected");
          button.setAttribute("aria-pressed", "false");
        });
      };

      const openCreateTab = () => {
        document.querySelector('.module-tab[data-tab="create"]').click();
      };

      const loadScheduleTemplates = async () => {
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          const templates = getDemoScheduleTemplates();
          const demoRules = new Map(templates.map((template) => [
            template.id,
            getDemoTemplateRules(template.id)
          ]));
          const templateRows = templates.map((template) => {
            const rules = demoRules.get(template.id) || [];
            const workingDays = getWorkingDays(rules);
            const shifts = [...new Set(rules.map((rule) =>
              rule.enabled
                ? `${rule.start_time.slice(0, 5)}–${rule.end_time.slice(0, 5)}${rule.overnight ? " (+1 day)" : ""}`
                : null
            ).filter(Boolean))].join(", ") || "—";
            return `
              <tr>
                <td><strong>${escapeHtml(template.name)}</strong></td>
                <td>${escapeHtml(workingDays.length ? workingDays.join(", ") : "No working days")}</td>
                <td>${escapeHtml(shifts)}</td>
                <td>${scheduleTemplateActions(template.id)}</td>
              </tr>
            `;
          });
          scheduleTemplatesPagination.setRows(templateRows,
            '<tr><td class="blocked-template-empty" colspan="4">No schedule templates yet. Select Create Schedule to make your first template.</td></tr>');
          templatesMessage.textContent = "Sample templates are stored in this browser for the local demo.";
          return;
        }
        templatesMessage.textContent = "Loading schedule templates…";
        try {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in with a Supabase administrator account to load schedule templates.");
          const schedules = await window.LOCTIV_SUPABASE.query("schedules", {
            select: "id,name,status,employee_id",
            employee_id: "is.null",
            order: "updated_at.desc"
          }, session);
          if (!schedules.length) {
            scheduleTemplatesPagination.setRows([],
              '<tr><td class="blocked-template-empty" colspan="4">No schedule templates yet. Select Create Schedule to make your first template.</td></tr>');
            templatesMessage.textContent = "No schedule templates yet. Select Create Schedule to make your first template.";
            return;
          }
          const scheduleIds = schedules.map((schedule) => schedule.id);
          const rules = await window.LOCTIV_SUPABASE.query("daily_schedule_rules", {
            select: "schedule_id,weekday,enabled,start_time,end_time,overnight",
            schedule_id: `in.(${scheduleIds.join(",")})`,
            order: "weekday.asc"
          }, session);
          const rulesBySchedule = new Map();
          rules.forEach((rule) => {
            if (!rulesBySchedule.has(rule.schedule_id)) rulesBySchedule.set(rule.schedule_id, []);
            rulesBySchedule.get(rule.schedule_id).push(rule);
          });
          const templateRows = schedules.map((schedule) => {
            const activeRules = (rulesBySchedule.get(schedule.id) || []).filter((rule) => rule.enabled);
            const days = getWorkingDays(activeRules).join(", ") || "No working days";
            const shifts = [...new Set(activeRules.map((rule) =>
              `${rule.start_time?.slice(0, 5) || "--:--"}–${rule.end_time?.slice(0, 5) || "--:--"}${rule.overnight ? " (+1 day)" : ""}`
            ))].join(", ") || "—";
            return `
              <tr>
                <td><strong>${escapeHtml(schedule.name)}</strong></td>
                <td>${escapeHtml(days)}</td>
                <td>${escapeHtml(shifts)}</td>
                <td>${scheduleTemplateActions(schedule.id)}</td>
              </tr>
            `;
          });
          scheduleTemplatesPagination.setRows(templateRows,
            '<tr><td class="blocked-template-empty" colspan="4">No schedule templates yet. Select Create Schedule to make your first template.</td></tr>');
          templatesMessage.textContent = `${schedules.length} schedule template${schedules.length === 1 ? "" : "s"} created by admins.`;
        } catch (error) {
          scheduleTemplatesPagination.setRows([],
            '<tr><td class="blocked-template-empty" colspan="4">Unable to load schedule templates.</td></tr>');
          templatesMessage.textContent = error.message || "Unable to load schedule templates.";
        }
      };

      const renderScheduleWeekGrid = (rangeStart, rangeEnd) => {
        const timeToMinutes = (value) => {
          if (!value) return null;
          const [hour, minute] = value.slice(0, 5).split(":").map(Number);
          return hour * 60 + minute;
        };
        const dateValues = Array.from({ length: 7 }, (_, index) => offsetScheduleDate(rangeStart, index));
        const todayDate = getCurrentManilaDate();
        const weekHeaders = dateValues.map((dateValue) => {
          const { label, shortDate } = scheduleDateDetails(dateValue);
          return `<th scope="col"><span>${escapeHtml(label.split(",")[0])}</span><time>${escapeHtml(shortDate)}</time></th>`;
        }).join("");
        const employeeRows = scheduleEmployees.map((employee) => {
          const dayCells = dateValues.map((dateValue) => {
            const { weekday, label } = scheduleDateDetails(dateValue);
            const assignment = employeeAssignments.get(scheduleAssignmentKey(employee.id, dateValue));
            const template = scheduleTemplates.find((item) => item.id === assignment?.template_schedule_id);
            const rule = template
              ? scheduleTemplateRules.get(template.id)?.get(weekday)
              : null;
            const priorDate = offsetScheduleDate(dateValue, -1);
            const priorAssignment = employeeAssignments.get(scheduleAssignmentKey(employee.id, priorDate));
            const priorTemplate = scheduleTemplates.find((item) => item.id === priorAssignment?.template_schedule_id);
            const priorRule = priorTemplate
              ? scheduleTemplateRules.get(priorTemplate.id)?.get(scheduleDateDetails(priorDate).weekday)
              : null;
            const dayState = resolveScheduleDayState(assignment, rule, priorRule);
            const enabled = dayState.enabled;
            const overnight = dayState.overnight;
            const carryEnd = dayState.carryEnd ? timeToMinutes(dayState.carryEnd) : null;
            const shiftLabel = enabled ? (overnight ? "Night shift" : "Day shift") : (carryEnd ? "Overnight" : (template ? "Day off" : "No schedule assigned"));
            const hours = enabled
              ? `${rule.start_time?.slice(0, 5) || "--:--"} – ${rule.end_time?.slice(0, 5) || "--:--"}${overnight ? " (+1 day)" : ""}`
              : (carryEnd ? `Continues until ${priorRule.end_time.slice(0, 5)}` : (template ? "Day off" : "Click to assign"));
            const timeLabel = enabled
              ? `${formatShiftTime(rule.start_time?.slice(0, 5))}–${formatShiftTime(rule.end_time?.slice(0, 5))}`
              : (carryEnd ? `Until ${formatShiftTime(priorRule.end_time.slice(0, 5))}` : (template ? "Day off" : "No shift"));
            const templateName = template?.name || (carryEnd ? priorTemplate?.name : "") || "";
            const cellShiftClass = enabled
              ? (overnight ? "is-night" : "is-day")
              : (carryEnd ? "is-night is-continuation" : "is-off");
            return `
              <td>
                <button class="schedule-matrix-cell ${cellShiftClass}${!template && !carryEnd ? " is-unassigned" : ""}${dateValue === todayDate ? " is-today" : ""}"
                  type="button" data-employee-id="${escapeHtml(employee.id)}" data-schedule-date="${dateValue}"
                  aria-label="Change ${escapeHtml(employee.name)} schedule for ${escapeHtml(label)}: ${escapeHtml(hours)}">
                  <strong>${escapeHtml(timeLabel)}</strong>
                  <span title="${escapeHtml(template?.name || "No template assigned")}">${escapeHtml(shiftLabel)}</span>
                  ${templateName ? `<small class="schedule-matrix-template-name" title="${escapeHtml(templateName)}">${escapeHtml(templateName)}</small>` : ""}
                </button>
              </td>
            `;
          }).join("");
          return `
            <tr class="schedule-employee-row" data-employee-search="${escapeHtml(`${employee.name} ${employee.employee_number || ""} ${employee.role} ${employee.department || ""}`.toLowerCase())}">
              <th scope="row"><strong>${escapeHtml(employee.name)}</strong><small>${escapeHtml(employee.employee_number || "")}</small></th>
              <td class="schedule-employee-role">${escapeHtml(roleDisplayNames.get(employee.role) || employee.role)}</td>
              ${dayCells}
            </tr>
          `;
        }).join("");
        scheduleChartList.innerHTML = `
          <div class="schedule-week-table-wrap">
            <table class="schedule-week-table">
              <thead><tr><th scope="col">Employee</th><th scope="col">Role</th>${weekHeaders}</tr></thead>
              <tbody>${employeeRows}</tbody>
            </table>
          </div>
          <nav class="schedule-chart-pagination" aria-label="Shift schedule employee pages" hidden>
              <div class="schedule-chart-pagination-leading">
                <div class="schedule-employee-page-size">
                  <button id="schedule-page-size-trigger" class="button secondary-button schedule-page-size-trigger" type="button" aria-label="Employees per page: ${scheduleEmployeePageSize}" aria-haspopup="menu" aria-expanded="false">
                    <span id="schedule-page-size-label">${scheduleEmployeePageSize}</span>
                    <svg viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="m2 3 4 4 4-4"></path></svg>
                  </button>
                  <div id="schedule-page-size-menu" class="schedule-page-size-menu" role="menu" aria-label="Employees per page" hidden>
                    <button type="button" role="menuitemradio" data-page-size="10" aria-checked="${scheduleEmployeePageSize === 10}">10</button>
                    <button type="button" role="menuitemradio" data-page-size="25" aria-checked="${scheduleEmployeePageSize === 25}">25</button>
                    <button type="button" role="menuitemradio" data-page-size="50" aria-checked="${scheduleEmployeePageSize === 50}">50</button>
                  </div>
                </div>
                <span class="schedule-chart-page-status" aria-live="polite"></span>
              </div>
              <div class="schedule-chart-page-navigation">
              <button class="button secondary-button pagination-arrow" type="button" data-page-direction="previous" aria-label="Previous employee page">‹</button>
              <div class="schedule-chart-page-buttons" aria-label="Employee schedule pages"></div>
              <button class="button secondary-button pagination-arrow" type="button" data-page-direction="next" aria-label="Next employee page">›</button>
            </div>
          </nav>
        `;
        scheduleEmployeePage = 0;
        updateScheduleEmployeePagination();
      };

      const loadScheduleChart = async () => {
        const rangeStart = scheduleWeekStart.value;
        const rangeEnd = updateScheduleWeekRange();
        const requestId = ++scheduleChartRequestId;
        scheduleChartMessage.classList.remove("is-error");
        if (!rangeEnd) {
          scheduleChartMessage.textContent = "Choose a start date for the 7-day range.";
          scheduleChartList.innerHTML = scheduleChartEmptyView();
          return;
        }
        if (!window.LOCTIV_SUPABASE.isConfigured()) {
          try {
            scheduleEmployees = demoScheduleEmployees.map((employee) => ({
              ...employee,
              role: "Employee",
              status: "active"
            }));
            scheduleTemplates = getDemoScheduleTemplates();
            scheduleTemplateRules = new Map(scheduleTemplates.map((template) => [
              template.id,
              new Map(getDemoTemplateRules(template.id).map((rule) => [rule.weekday, rule]))
            ]));
            const storedAssignments = readDemoScheduleAssignments();
            employeeAssignments = new Map(storedAssignments.map((assignment) => [
              scheduleAssignmentKey(assignment.employee_id, assignment.schedule_date),
              assignment
            ]));
            for (const employee of scheduleEmployees) {
              const hasSavedAssignments = storedAssignments.some((assignment) => assignment.employee_id === employee.id);
              if (hasSavedAssignments) continue;
              for (let offset = -1; offset <= 6; offset += 1) {
                const dateValue = offsetScheduleDate(rangeStart, offset);
                const key = scheduleAssignmentKey(employee.id, dateValue);
                if (!employeeAssignments.has(key)) {
                  employeeAssignments.set(key, {
                    employee_id: employee.id,
                    schedule_date: dateValue,
                    template_schedule_id: defaultDemoTemplateForDate(dateValue)
                  });
                }
              }
            }
            renderScheduleTemplateControls();
            scheduleChartMessage.textContent = "";
            renderScheduleWeekGrid(rangeStart, rangeEnd);
          } catch (error) {
            scheduleChartList.innerHTML = scheduleChartEmptyView();
            scheduleChartMessage.textContent = error.message || "Unable to load local demo employee schedules.";
          }
          return;
        }
        scheduleChartMessage.textContent = "Loading employee schedules…";
        try {
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in with a Supabase administrator account to load shift schedules.");
          const employees = await window.LOCTIV_SUPABASE.query("employees", {
            select: "id,profile_id,employee_number,department,status",
            order: "employee_number.asc"
          }, session);
          scheduleEmployees = employees.filter((employee) => employee.status === "active");
          const profileIds = scheduleEmployees.map((employee) => employee.profile_id).filter(Boolean);
          const profiles = profileIds.length
            ? await window.LOCTIV_SUPABASE.query("profiles", {
              select: "id,full_name,email,role",
              id: `in.(${profileIds.join(",")})`
            }, session)
            : [];
          const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
          scheduleEmployees = scheduleEmployees.map((employee) => {
            const profile = profilesById.get(employee.profile_id);
            return {
              ...employee,
              name: profile?.full_name || profile?.email || employee.employee_number || "Unnamed employee",
              role: ({
                administrator: "Administrator",
                it_staff: "IT Staff",
                employee: "Employee"
              }[profile?.role] || "Employee")
            };
          });

          scheduleTemplates = await window.LOCTIV_SUPABASE.query("schedules", {
            select: "id,name,status",
            employee_id: "is.null",
            order: "name.asc"
          }, session);
          const templateIds = scheduleTemplates.map((template) => template.id);
          const rules = templateIds.length
            ? await window.LOCTIV_SUPABASE.query("daily_schedule_rules", {
              select: "schedule_id,weekday,enabled,start_time,end_time,overnight,lunch_start,lunch_end",
              schedule_id: `in.(${templateIds.join(",")})`,
              order: "weekday.asc"
            }, session)
            : [];
          if (requestId !== scheduleChartRequestId) return;
          scheduleTemplateRules = new Map();
          rules.forEach((rule) => {
            if (!scheduleTemplateRules.has(rule.schedule_id)) scheduleTemplateRules.set(rule.schedule_id, new Map());
            scheduleTemplateRules.get(rule.schedule_id).set(Number(rule.weekday), rule);
          });
          renderScheduleTemplateControls();
          if (!scheduleEmployees.length) {
            scheduleChartList.innerHTML = scheduleChartEmptyView();
            scheduleChartMessage.textContent = "No active employees found.";
            return;
          }

          const assignments = await window.LOCTIV_SUPABASE.query("employee_daily_schedule_assignments", {
            select: "employee_id,schedule_date,template_schedule_id,remark",
            schedule_date: `gte.${offsetScheduleDate(rangeStart, -1)}`,
            and: `(schedule_date.lte.${rangeEnd})`
          }, session);
          if (requestId !== scheduleChartRequestId) return;
          employeeAssignments = new Map(assignments.map((assignment) => [
            scheduleAssignmentKey(assignment.employee_id, assignment.schedule_date),
            assignment
          ]));
          renderScheduleWeekGrid(rangeStart, rangeEnd);
        } catch (error) {
          if (requestId !== scheduleChartRequestId) return;
          scheduleChartList.innerHTML = scheduleChartEmptyView();
          scheduleChartMessage.textContent = error.message || "Unable to load employee schedules.";
          renderScheduleTemplateControls();
        }
      };

      const updateScheduleDayPreview = () => {
        if (!selectedScheduleDay) return;
        const template = scheduleTemplates.find((item) => item.id === scheduleDayTemplate.value);
        const weekday = scheduleDateDetails(selectedScheduleDay.date).weekday;
        const rule = template ? scheduleTemplateRules.get(template.id)?.get(weekday) : null;
        scheduleDayPreview.textContent = !template
          ? "This date will have no assigned shift."
          : rule?.enabled
            ? `${template.name}: ${rule.start_time?.slice(0, 5) || "--:--"} – ${rule.end_time?.slice(0, 5) || "--:--"}${rule.overnight ? " (overnight)" : ""}`
            : `${template.name}: day off for this weekday.`;
      };

      scheduleChartList.addEventListener("click", (event) => {
        const dayButton = event.target.closest(".schedule-matrix-cell");
        if (!dayButton) return;
        if (dayButton.dataset.scheduleDate < getCurrentManilaDate()) {
          scheduleChartMessage.textContent = "Past dates can’t be changed. Historical schedule data remains visible in the chart.";
          scheduleChartMessage.classList.add("is-error");
          return;
        }
        scheduleChartMessage.classList.remove("is-error");
        const employee = scheduleEmployees.find((item) => item.id === dayButton.dataset.employeeId);
        if (!employee) return;
        selectedScheduleDay = {
          employeeId: employee.id,
          employeeName: employee.name,
          date: dayButton.dataset.scheduleDate
        };
        const { label } = scheduleDateDetails(selectedScheduleDay.date);
        document.querySelector("#schedule-day-dialog-title").textContent = `Change ${employee.name}'s schedule`;
        document.querySelector("#schedule-day-dialog-date").textContent = label;
        scheduleDayTemplate.replaceChildren(new Option("No shift assigned", ""));
        scheduleTemplates.forEach((template) => {
          scheduleDayTemplate.add(new Option(template.name, template.id));
        });
        const assignment = employeeAssignments.get(scheduleAssignmentKey(employee.id, selectedScheduleDay.date));
        scheduleDayTemplate.value = assignment?.template_schedule_id || "";
        scheduleDayRemark.value = assignment?.remark || "";
        scheduleDayMessage.textContent = "";
        scheduleDayMessage.classList.remove("is-error");
        scheduleDaySave.disabled = false;
        updateScheduleDayPreview();
        scheduleDayDialog.showModal();
      });

      scheduleDayTemplate.addEventListener("change", updateScheduleDayPreview);
      scheduleDaySave.addEventListener("click", async () => {
        if (!selectedScheduleDay) return;
        if (selectedScheduleDay.date < getCurrentManilaDate()) {
          scheduleDayMessage.textContent = "Past dates can’t be changed. Choose today or a future date.";
          scheduleDayMessage.classList.add("is-error");
          return;
        }
        scheduleDaySave.disabled = true;
        let saveSucceeded = false;
        scheduleDayMessage.textContent = "Saving this date…";
        scheduleDayMessage.classList.remove("is-error");
        try {
          const assignment = {
            employee_id: selectedScheduleDay.employeeId,
            schedule_date: selectedScheduleDay.date,
            template_schedule_id: scheduleDayTemplate.value || null,
            remark: scheduleDayRemark.value.trim(),
            updated_at: new Date().toISOString()
          };
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            await saveDemoScheduleAssignments([assignment]);
          } else {
            const session = await window.LOCTIV_SUPABASE.getSession();
            if (!session) throw new Error("Sign in with a Supabase administrator account to change employee schedules.");
            const savedAssignments = await window.LOCTIV_SUPABASE.upsert("employee_daily_schedule_assignments", [{
              ...assignment,
              assigned_by: session.user.id
            }], "employee_id,schedule_date", session);
            if (!savedAssignments.length) throw new Error("Supabase did not confirm the saved employee schedule.");
          }
          saveSucceeded = true;
          scheduleDayDialog.close();
          await loadScheduleChart();
          notifyScheduleSynchronized({
            employeeId: selectedScheduleDay.employeeId,
            scheduleDate: selectedScheduleDay.date
          });
        } catch (error) {
          scheduleDayMessage.textContent = error.message || "Unable to save this employee schedule.";
          scheduleDayMessage.classList.add("is-error");
        } finally {
          if (!saveSucceeded) scheduleDaySave.disabled = false;
        }
      });

      scheduleWeekStart.value = getCurrentManilaDate();
      scheduleWeekStart.addEventListener("change", loadScheduleChart);
      document.querySelector("#schedule-week-range-picker").addEventListener("click", () => {
        if (typeof scheduleWeekStart.showPicker === "function") {
          scheduleWeekStart.showPicker();
          return;
        }
        scheduleWeekStart.focus();
        scheduleWeekStart.click();
      });
      document.querySelector("#schedule-add-open").addEventListener("click", () => {
        selectedBulkEmployeeIds.clear();
        scheduleBulkApply.disabled = false;
        scheduleBulkEmployeeSearch.value = "";
        renderScheduleTemplateControls();
        const today = getCurrentManilaDate();
        scheduleAddStart.min = today;
        scheduleAddStart.value = "";
        scheduleAddEnd.min = today;
        scheduleAddEnd.value = "";
        updateScheduleAddRange();
        clearScheduleBulkError();
        scheduleBulkRemark.value = "";
        scheduleAddDialog.showModal();
        updateBulkSelection();
      });
      const closeScheduleAddDialog = () => {
        scheduleAddDialog.close();
        selectedBulkEmployeeIds.clear();
        scheduleBulkEmployeePicker.hidden = true;
        scheduleBulkEmployeeToggle.setAttribute("aria-expanded", "false");
        scheduleBulkEmployeeSearch.value = "";
        scheduleBulkMessage.textContent = "";
        scheduleBulkMessage.classList.remove("is-error");
        updateBulkSelection();
      };
      document.querySelector("#schedule-add-close").addEventListener("click", closeScheduleAddDialog);
      document.querySelector("#schedule-add-cancel").addEventListener("click", closeScheduleAddDialog);
      const closeScheduleExportDialog = () => scheduleExportDialog.close();
      document.querySelector("#schedule-export-close").addEventListener("click", closeScheduleExportDialog);
      document.querySelector("#schedule-export-cancel").addEventListener("click", closeScheduleExportDialog);
      scheduleExportEmployeeTrigger.addEventListener("click", () => {
        const opening = scheduleExportEmployeeOptions.hidden;
        scheduleExportEmployeeOptions.hidden = !opening;
        scheduleExportEmployeeTrigger.setAttribute("aria-expanded", String(opening));
        scheduleExportEmployeeTrigger.closest(".schedule-export-employee-picker")
          .classList.remove("is-open-upward");
        if (opening) {
          scheduleExportEmployeeSearch.focus();
        }
        scheduleExportEmployeeMessage.hidden = true;
        scheduleExportEmployeeMessage.textContent = "";
        scheduleExportEmployeeTrigger.removeAttribute("aria-invalid");
      });
      scheduleExportEmployeeOptions.addEventListener("click", (event) => {
        const option = event.target.closest("[data-employee-value]");
        if (!option) return;
        const employeeOption = [...scheduleExportEmployee.options]
          .find((item) => item.value === option.dataset.employeeValue);
        if (!employeeOption) return;
        employeeOption.selected = !employeeOption.selected;
        syncScheduleExportEmployeePicker();
        scheduleExportEmployeeMessage.hidden = true;
        scheduleExportEmployeeMessage.textContent = "";
        scheduleExportEmployeeTrigger.removeAttribute("aria-invalid");
        [...scheduleExportEmployeeOptions.querySelectorAll("[data-employee-value]")]
          .find((item) => item.dataset.employeeValue === employeeOption.value)?.focus();
      });
      scheduleExportEmployeeSearch.addEventListener("input", () => {
        const query = scheduleExportEmployeeSearch.value.trim().toLowerCase();
        const options = [...scheduleExportEmployeeOptionList.querySelectorAll("[data-employee-value]")];
        options.forEach((option) => {
          option.hidden = !option.textContent.toLowerCase().includes(query);
        });
        scheduleExportEmployeeEmpty.hidden = options.some((option) => !option.hidden);
      });
      document.querySelector("#schedule-export-employee-selected").addEventListener("click", (event) => {
        const removeButton = event.target.closest("[data-remove-employee]");
        if (!removeButton) return;
        const employeeOption = [...scheduleExportEmployee.options]
          .find((option) => option.value === removeButton.dataset.removeEmployee);
        if (!employeeOption) return;
        employeeOption.selected = false;
        syncScheduleExportEmployeePicker();
        scheduleExportEmployeeMessage.hidden = true;
        scheduleExportEmployeeMessage.textContent = "";
        scheduleExportEmployeeTrigger.removeAttribute("aria-invalid");
      });
      scheduleExportEmployeeOptions.addEventListener("keydown", (event) => {
        const options = [...scheduleExportEmployeeOptionList.querySelectorAll(".website-template-select-option")]
          .filter((option) => !option.hidden);
        const currentIndex = options.indexOf(document.activeElement);
        if (event.key === "Escape") {
          scheduleExportEmployeeOptions.hidden = true;
          scheduleExportEmployeeTrigger.setAttribute("aria-expanded", "false");
          scheduleExportEmployeeTrigger.closest(".schedule-export-employee-picker").classList.remove("is-open-upward");
          scheduleExportEmployeeTrigger.focus();
          return;
        }
        const nextIndex = event.key === "ArrowDown" ? Math.min(options.length - 1, currentIndex + 1)
          : event.key === "ArrowUp" ? Math.max(0, currentIndex - 1)
            : event.key === "Home" ? 0
              : event.key === "End" ? options.length - 1
                : -1;
        if (nextIndex < 0 || !options.length) return;
        event.preventDefault();
        options[nextIndex].focus();
      });
      scheduleExportDialog.addEventListener("click", (event) => {
        if (event.target.closest(".schedule-export-employee-picker")) return;
        scheduleExportEmployeeOptions.hidden = true;
        scheduleExportEmployeeTrigger.setAttribute("aria-expanded", "false");
        scheduleExportEmployeeTrigger.closest(".schedule-export-employee-picker").classList.remove("is-open-upward");
      });
      scheduleExportForm.addEventListener("submit", (event) => {
        event.preventDefault();
        const selectedEmployees = [...scheduleExportEmployee.selectedOptions];
        if (!selectedEmployees.length) {
          scheduleExportEmployeeMessage.textContent = "Select at least one employee to export.";
          scheduleExportEmployeeMessage.hidden = false;
          scheduleExportEmployeeTrigger.setAttribute("aria-invalid", "true");
          scheduleExportEmployeeTrigger.focus();
          return;
        }
        scheduleExportEmployeeMessage.hidden = true;
        scheduleExportEmployeeMessage.textContent = "";
        scheduleExportEmployeeTrigger.removeAttribute("aria-invalid");
        if (!scheduleExportForm.reportValidity()) return;
        if (scheduleExportStart.value > scheduleExportEnd.value) {
          scheduleExportEnd.setCustomValidity("End date must be on or after the start date.");
          scheduleExportEnd.reportValidity();
          scheduleExportEnd.setCustomValidity("");
          return;
        }
        const exportButton = document.querySelector("#export-logs");
        exportButton.dataset.exportEmployeeIds = JSON.stringify(selectedEmployees.map((option) => option.value));
        exportButton.dataset.exportEmployees = JSON.stringify(selectedEmployees.map((option) => ({
          id: option.value,
          name: option.dataset.employeeName || option.textContent,
          employee_number: option.dataset.employeeNumber || "",
          department: option.dataset.department || ""
        })));
        exportButton.dataset.exportStartDate = scheduleExportStart.value;
        exportButton.dataset.exportEndDate = scheduleExportEnd.value;
        exportButton.dataset.exportReady = "true";
        closeScheduleExportDialog();
        exportButton.click();
      });
      scheduleBulkEmployeeToggle.addEventListener("click", () => {
        scheduleBulkEmployeePicker.hidden = !scheduleBulkEmployeePicker.hidden;
        scheduleBulkEmployeeToggle.setAttribute("aria-expanded", String(!scheduleBulkEmployeePicker.hidden));
        if (!scheduleBulkEmployeePicker.hidden) scheduleBulkEmployeeSearch.focus();
      });
      scheduleBulkTemplate.addEventListener("change", () => {
        selectedBulkTemplateId = scheduleBulkTemplate.value;
        updateBulkSelection();
        clearScheduleBulkError();
      });
      scheduleBulkEmployees.addEventListener("click", (event) => {
        const option = event.target.closest("[data-employee-id]");
        if (!option) return;
        const employeeId = option.dataset.employeeId;
        if (selectedBulkEmployeeIds.has(employeeId)) selectedBulkEmployeeIds.delete(employeeId);
        else selectedBulkEmployeeIds.add(employeeId);
        updateBulkSelection();
        clearScheduleBulkError();
      });
      scheduleBulkSelectedEmployees.addEventListener("click", (event) => {
        const removeButton = event.target.closest("[data-remove-employee]");
        if (!removeButton) return;
        selectedBulkEmployeeIds.delete(removeButton.dataset.removeEmployee);
        updateBulkSelection();
        clearScheduleBulkError();
      });
      scheduleBulkEmployeeSearch.addEventListener("input", renderScheduleTemplateControls);
      document.addEventListener("click", (event) => {
        if (!scheduleBulkEmployeePicker.hidden && !event.target.closest(".schedule-add-employees")) {
          scheduleBulkEmployeePicker.hidden = true;
          scheduleBulkEmployeeToggle.setAttribute("aria-expanded", "false");
        }
      });
      scheduleAddStart.addEventListener("change", () => {
        clearScheduleBulkError();
        updateScheduleAddRange();
      });
      scheduleAddEnd.addEventListener("change", () => {
        clearScheduleBulkError();
        updateScheduleAddRange();
      });
      [scheduleAddStart, scheduleAddEnd].forEach((input) => {
        input.addEventListener("blur", () => rejectInvalidScheduleDate(input));
      });
      scheduleBulkApply.addEventListener("click", async () => {
        clearScheduleBulkError();
        const today = getCurrentManilaDate();
        const missingFields = [];
        if (!selectedBulkEmployees().length) missingFields.push("employees");
        if (!selectedBulkTemplateId) missingFields.push("schedule");
        if (!scheduleAddStart.value) missingFields.push("start date");
        if (!scheduleAddEnd.value) missingFields.push("end date");
        if (missingFields.length) {
          const missingList = missingFields.length === 1
            ? missingFields[0]
            : `${missingFields.slice(0, -1).join(", ")} and ${missingFields[missingFields.length - 1]}`;
          scheduleBulkMessage.textContent = `Complete the required fields: ${missingList}.`;
          scheduleBulkMessage.classList.add("is-error");
          return;
        }
        if ((scheduleAddStart.value && scheduleAddStart.value < today)
          || (scheduleAddEnd.value && scheduleAddEnd.value < today)) {
          scheduleBulkMessage.textContent = "Past dates can’t be assigned. Choose today or a future date.";
          scheduleBulkMessage.classList.add("is-error");
          return;
        }
        if (scheduleAddEnd.value < scheduleAddStart.value) {
          scheduleBulkMessage.textContent = "The end date must be on or after the start date.";
          scheduleBulkMessage.classList.add("is-error");
          return;
        }
        const selectedEmployeeIds = selectedBulkEmployees();
        const targetEmployees = scheduleEmployees.filter((employee) => selectedEmployeeIds.includes(employee.id));
        const rangeStart = scheduleAddStart.value;
        const rangeEnd = scheduleAddEnd.value;
        const remark = scheduleBulkRemark.value.trim();
        const selectedTemplate = scheduleTemplates.find((template) => template.id === selectedBulkTemplateId);
        if (!selectedTemplate) {
          scheduleBulkMessage.textContent = "Choose a valid schedule.";
          scheduleBulkMessage.classList.add("is-error");
          return;
        }
        const dateCount = Math.floor((Date.parse(`${rangeEnd}T00:00:00Z`) - Date.parse(`${rangeStart}T00:00:00Z`)) / 86400000) + 1;
        const assignmentDates = Array.from({ length: dateCount }, (_, index) => offsetScheduleDate(rangeStart, index));
        const assignmentRows = targetEmployees.flatMap((employee) =>
          assignmentDates.map((dateValue) => ({
            employee_id: employee.id,
            schedule_date: dateValue,
            template_schedule_id: selectedBulkTemplateId,
            remark,
            updated_at: new Date().toISOString()
          }))
        );
        const todayAssignmentRows = assignmentRows.filter((row) => row.schedule_date === today);
        scheduleBulkApply.disabled = true;
        scheduleBulkMessage.classList.remove("is-error");
        scheduleBulkMessage.textContent = `Applying to ${targetEmployees.length} employee${targetEmployees.length === 1 ? "" : "s"}…`;
        let savedRows = 0;
        let saveSucceeded = false;
        let keepDialogOpen = false;
        try {
          let employeesClockedInToday = new Set();
          let adminSession = null;
          if (window.LOCTIV_SUPABASE.isConfigured() && todayAssignmentRows.length) {
            adminSession = await window.LOCTIV_SUPABASE.getSession();
            if (!adminSession) throw new Error("Sign in with a Supabase administrator account to assign schedules.");
            const employeeIds = [...new Set(todayAssignmentRows.map((row) => row.employee_id))];
            const todayStart = new Date(`${today}T00:00:00+08:00`);
            const tomorrowStart = new Date(`${offsetScheduleDate(today, 1)}T00:00:00+08:00`);
            const workSessions = await window.LOCTIV_SUPABASE.query("work_sessions", {
              select: "employee_id,status,clock_in_at,clock_out_at",
              employee_id: `in.(${employeeIds.join(",")})`,
              status: "in.(working,idle,lunch,overtime,extended)",
              clock_in_at: `gte.${todayStart.toISOString()}`,
              clock_out_at: "is.null"
            }, adminSession);
            employeesClockedInToday = new Set(workSessions
              .filter((workSession) => {
                const clockInTime = Date.parse(workSession.clock_in_at || "");
                return Number.isFinite(clockInTime)
                  && clockInTime < tomorrowStart.getTime()
                  && !workSession.clock_out_at;
              })
              .map((workSession) => workSession.employee_id));
          } else if (todayAssignmentRows.length) {
            const demoState = await getDemoExtensionWorkSession();
            const demoWorkSession = demoState?.work_session;
            const clockInTime = Date.parse(demoWorkSession?.clock_in_at || "");
            const todayStart = new Date(`${today}T00:00:00+08:00`).getTime();
            const tomorrowStart = new Date(`${offsetScheduleDate(today, 1)}T00:00:00+08:00`).getTime();
            if (demoState?.available
              && demoWorkSession
              && ["working", "lunch", "overtime", "extended"].includes(demoWorkSession.status)
              && Number.isFinite(clockInTime)
              && clockInTime >= todayStart
              && clockInTime < tomorrowStart) {
              employeesClockedInToday.add(demoState.employee_id);
            }
          }
          const protectedEmployeeIds = new Set(todayAssignmentRows
            .filter((row) => employeesClockedInToday.has(row.employee_id))
            .map((row) => row.employee_id));
          const rowsToSave = assignmentRows.filter((row) =>
            row.schedule_date !== today || !protectedEmployeeIds.has(row.employee_id)
          );
          const protectedEmployeeNames = targetEmployees
            .filter((employee) => protectedEmployeeIds.has(employee.id))
            .map((employee) => employee.name);
          if (!rowsToSave.length) {
            scheduleBulkMessage.textContent = `Today's schedule was not changed because ${protectedEmployeeNames.join(", ")} already clocked in. Choose a future start date to assign this schedule.`;
            scheduleBulkMessage.classList.add("is-error");
            return;
          }
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            await saveDemoScheduleAssignments(rowsToSave);
            savedRows = rowsToSave.length;
          } else {
            if (!adminSession) throw new Error("Sign in with a Supabase administrator account to assign schedules.");
            for (let index = 0; index < rowsToSave.length; index += 500) {
              const batch = rowsToSave.slice(index, index + 500).map((row) => ({
                ...row,
                assigned_by: adminSession.user.id
              }));
              const saved = await window.LOCTIV_SUPABASE.upsert(
                "employee_daily_schedule_assignments",
                batch,
                "employee_id,schedule_date",
                adminSession
              );
              if (saved.length !== batch.length) {
                throw new Error("Supabase did not confirm every schedule in this range.");
              }
              savedRows += saved.length;
            }
          }
          saveSucceeded = true;
          if (protectedEmployeeNames.length) {
            keepDialogOpen = true;
            scheduleBulkMessage.textContent = `Schedule assigned. Today's existing schedule was kept for ${protectedEmployeeNames.join(", ")} because they already clocked in.`;
            scheduleBulkMessage.classList.add("is-error");
          } else {
            closeScheduleAddDialog();
          }
          scheduleWeekStart.value = rangeStart;
          await loadScheduleChart();
          notifyScheduleSynchronized({
            employeeIds: targetEmployees.map((employee) => employee.id),
            scheduleDate: today
          });
        } catch (error) {
          scheduleBulkMessage.textContent = savedRows
            ? `Partially applied ${savedRows} daily schedules. ${error.message || "Unable to finish the selected range."}`
            : (error.message || "Unable to apply the selected schedule.");
          scheduleBulkMessage.classList.add("is-error");
          await loadScheduleChart();
        } finally {
          if (!saveSucceeded || keepDialogOpen) scheduleBulkApply.disabled = false;
          updateBulkSelection();
        }
      });
      document.querySelector("#schedule-week-prev").addEventListener("click", () => {
        if (!scheduleWeekStart.value) return;
        scheduleWeekStart.value = offsetScheduleDate(scheduleWeekStart.value, -7);
        loadScheduleChart();
      });
      document.querySelector("#schedule-week-next").addEventListener("click", () => {
        if (!scheduleWeekStart.value) return;
        scheduleWeekStart.value = offsetScheduleDate(scheduleWeekStart.value, 7);
        loadScheduleChart();
      });
      scheduleEmployeeSearch.addEventListener("input", () => {
        scheduleEmployeePage = 0;
        updateScheduleEmployeePagination();
      });
      document.addEventListener("click", (event) => {
        if (event.target instanceof Element && event.target.closest(".schedule-employee-page-size")) return;
        const pageSizeMenu = scheduleChartList.querySelector("#schedule-page-size-menu");
        const pageSizeTrigger = scheduleChartList.querySelector("#schedule-page-size-trigger");
        if (!pageSizeMenu || !pageSizeTrigger) return;
        pageSizeMenu.hidden = true;
        pageSizeTrigger.setAttribute("aria-expanded", "false");
      });
      scheduleChartList.addEventListener("click", (event) => {
        const pageSizeTrigger = event.target.closest("#schedule-page-size-trigger");
        const pageSizeOption = event.target.closest("#schedule-page-size-menu [data-page-size]");
        if (pageSizeOption) {
          const selectedPageSize = Number(pageSizeOption.dataset.pageSize);
          if (![10, 20, 25, 50].includes(selectedPageSize)) return;
          scheduleEmployeePageSize = selectedPageSize;
          scheduleEmployeePage = 0;
          scheduleChartList.querySelector("#schedule-page-size-label").textContent = String(selectedPageSize);
          const trigger = scheduleChartList.querySelector("#schedule-page-size-trigger");
          trigger.setAttribute("aria-label", `Employees per page: ${selectedPageSize}`);
          scheduleChartList.querySelectorAll("#schedule-page-size-menu [data-page-size]").forEach((option) => {
            option.setAttribute("aria-checked", String(option === pageSizeOption));
          });
          scheduleChartList.querySelector("#schedule-page-size-menu").hidden = true;
          trigger.setAttribute("aria-expanded", "false");
          trigger.focus();
          updateScheduleEmployeePagination();
          return;
        }
        if (pageSizeTrigger) {
          const pageSizeMenu = scheduleChartList.querySelector("#schedule-page-size-menu");
          const isExpanded = pageSizeTrigger.getAttribute("aria-expanded") === "true";
          pageSizeMenu.hidden = isExpanded;
          pageSizeTrigger.setAttribute("aria-expanded", String(!isExpanded));
          return;
        }
        const pageNumberButton = event.target.closest(".schedule-page-number");
        if (pageNumberButton) {
          scheduleEmployeePage = Number(pageNumberButton.dataset.pageNumber) - 1;
          updateScheduleEmployeePagination();
          return;
        }
        const pageButton = event.target.closest("[data-page-direction]");
        if (!pageButton || pageButton.disabled) return;
        scheduleEmployeePage += pageButton.dataset.pageDirection === "next" ? 1 : -1;
        updateScheduleEmployeePagination();
      });

      rows.forEach((row) => {
        row.querySelector(".shift-copy-previous").addEventListener("click", () => copyPreviousDay(row));
        row.querySelectorAll("input").forEach((input) => {
          input.addEventListener("change", () => {
            if (input.matches(".shift-enabled") && input.checked) {
              const startInput = row.querySelector(".shift-start");
              const endInput = row.querySelector(".shift-end");
              const lunchStartInput = row.querySelector(".shift-lunch-start");
              const lunchEndInput = row.querySelector(".shift-lunch-end");
              if (!startInput.value) startInput.value = "08:00";
              if (!endInput.value) endInput.value = "17:00";
              row.querySelector(".shift-lunch-enabled").checked = true;
              if (!lunchStartInput.value) lunchStartInput.value = "12:00";
              if (!lunchEndInput.value) lunchEndInput.value = "13:00";
            }
            if (input.matches(".shift-enabled") && !input.checked) {
              row.querySelector(".shift-start").value = "";
              row.querySelector(".shift-end").value = "";
              row.querySelector(".shift-overnight").checked = false;
              row.querySelector(".shift-lunch-enabled").checked = false;
              row.querySelector(".shift-lunch-start").value = "";
              row.querySelector(".shift-lunch-end").value = "";
            }
            if (input.matches(".shift-overnight")) {
              const overnight = input.checked;
              row.querySelector(".shift-start").value = overnight ? nightPolicy.window_start : "08:00";
              row.querySelector(".shift-end").value = overnight ? nightPolicy.window_end : "17:00";
              row.querySelector(".shift-lunch-enabled").checked = true;
              row.querySelector(".shift-lunch-start").value = overnight
                ? addMinutesToTime(nightPolicy.window_start, 180)
                : "12:00";
              row.querySelector(".shift-lunch-end").value = overnight
                ? addMinutesToTime(nightPolicy.window_start, 240)
                : "13:00";
            }
            if (
              nightPolicy.auto_detect_overnight &&
              input.matches(".shift-start, .shift-end")
            ) {
              const start = row.querySelector(".shift-start").value;
              const end = row.querySelector(".shift-end").value;
              row.querySelector(".shift-overnight").checked = Boolean(start && end && end < start);
            }
            updateDayRow(row);
            updateNightNotice();
          });
        });
        updateDayRow(row);
      });
      document.querySelector("#shift-apply-day").addEventListener("click", () => {
        applyTemplate("day", false);
        document.querySelector("#shift-apply-day").classList.add("is-selected");
        document.querySelector("#shift-apply-day").setAttribute("aria-pressed", "true");
        document.querySelector("#shift-apply-night").classList.remove("is-selected");
        document.querySelector("#shift-apply-night").setAttribute("aria-pressed", "false");
        setMessage("Day shift preset applied. Save to store this reusable schedule.", false);
        showActionFeedback("Day shift preset applied.");
      });
      document.querySelector("#shift-apply-night").addEventListener("click", () => {
        applyTemplate("night", false);
        document.querySelector("#shift-apply-night").classList.add("is-selected");
        document.querySelector("#shift-apply-night").setAttribute("aria-pressed", "true");
        document.querySelector("#shift-apply-day").classList.remove("is-selected");
        document.querySelector("#shift-apply-day").setAttribute("aria-pressed", "false");
        setMessage("Night shift preset applied. Save to store this reusable schedule.", false);
        showActionFeedback("Night shift preset applied.");
      });
      rows.forEach((row) => {
        row.querySelectorAll("input").forEach((input) => input.addEventListener("change", () => {
          document.querySelectorAll(".shift-preset-button").forEach((button) => {
            button.classList.remove("is-selected");
            button.setAttribute("aria-pressed", "false");
          });
        }));
      });
      document.querySelector("#add-schedule-template").addEventListener("click", () => {
        resetEditor();
        setMessage("Create a reusable schedule template, then save it to your schedule library.", false);
        openCreateTab();
      });
      templatesBody.addEventListener("click", async (event) => {
        const editButton = event.target.closest("[data-schedule-id]");
        if (!editButton) return;
        resetEditor();
        scheduleIdInput.value = editButton.dataset.scheduleId;
        openCreateTab();
        setMessage("Loading schedule template…", false);
        try {
          if (!window.LOCTIV_SUPABASE.isConfigured()) {
            const template = getDemoScheduleTemplates().find((item) => item.id === editButton.dataset.scheduleId);
            if (!template) throw new Error("This local demo template could not be found.");
            scheduleName.value = template.name;
            activeToggle.checked = template.status === "active";
            getDemoTemplateRules(template.id).forEach((rule) => {
              const row = rows.find((item) => Number(item.dataset.weekday) === Number(rule.weekday));
              if (!row) return;
              row.querySelector(".shift-enabled").checked = rule.enabled;
              row.querySelector(".shift-start").value = rule.start_time?.slice(0, 5) || "";
              row.querySelector(".shift-end").value = rule.end_time?.slice(0, 5) || "";
              row.querySelector(".shift-overnight").checked = Boolean(rule.overnight);
              row.querySelector(".shift-lunch-enabled").checked = Boolean(rule.lunch_start && rule.lunch_end);
              row.querySelector(".shift-lunch-start").value = rule.lunch_start?.slice(0, 5) || "";
              row.querySelector(".shift-lunch-end").value = rule.lunch_end?.slice(0, 5) || "";
              updateDayRow(row);
            });
            updateNightNotice();
            setMessage(`Editing local demo template: ${template.name}.`, false);
            return;
          }
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in with a Supabase administrator account to edit schedule templates.");
          const schedules = await window.LOCTIV_SUPABASE.query("schedules", {
            select: "id,name,status",
            id: `eq.${editButton.dataset.scheduleId}`,
            limit: "1"
          }, session);
          if (!schedules.length) throw new Error("This schedule template could not be found.");
          const schedule = schedules[0];
          scheduleName.setCustomValidity("");
          scheduleName.value = schedule.name;
          activeToggle.checked = schedule.status === "active";
          const rules = await window.LOCTIV_SUPABASE.query("daily_schedule_rules", {
            select: "weekday,enabled,start_time,end_time,overnight,lunch_start,lunch_end",
            schedule_id: `eq.${schedule.id}`
          }, session);
          rules.forEach((rule) => {
            const row = rows.find((item) => Number(item.dataset.weekday) === Number(rule.weekday));
            if (!row) return;
            row.querySelector(".shift-enabled").checked = rule.enabled;
            row.querySelector(".shift-start").value = rule.start_time?.slice(0, 5) || "";
            row.querySelector(".shift-end").value = rule.end_time?.slice(0, 5) || "";
            row.querySelector(".shift-overnight").checked = rule.overnight;
            row.querySelector(".shift-lunch-enabled").checked = Boolean(rule.lunch_start && rule.lunch_end);
            row.querySelector(".shift-lunch-start").value = rule.lunch_start?.slice(0, 5) || "";
            row.querySelector(".shift-lunch-end").value = rule.lunch_end?.slice(0, 5) || "";
            updateDayRow(row);
          });
          updateNightNotice();
          setMessage(`Editing reusable template: ${schedule.name}.`, false);
        } catch (error) {
          setMessage(error.message || "Unable to load schedule template.", true);
        }
      });
      scheduleChartList.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || !event.target.closest("#schedule-page-size-trigger")) return;
        const trigger = scheduleChartList.querySelector("#schedule-page-size-trigger");
        scheduleChartList.querySelector("#schedule-page-size-menu").hidden = true;
        trigger.setAttribute("aria-expanded", "false");
      });
      document.querySelector("#shift-schedule-reset").addEventListener("click", () => {
        resetEditor();
        showActionFeedback("Schedule form reset.");
      });
      document.querySelector("#shift-schedule-clear").addEventListener("click", () => {
        resetEditor();
        scheduleName.value = "";
        rows.forEach((row) => {
          row.querySelector(".shift-start").value = "";
          row.querySelector(".shift-end").value = "";
          row.querySelector(".shift-lunch-start").value = "";
          row.querySelector(".shift-lunch-end").value = "";
        });
        setMessage("Schedule form cleared. Nothing was deleted from Supabase.", false);
        showActionFeedback("Schedule form cleared.");
      });
      document.querySelector("#shift-schedule-save").addEventListener("click", async () => {
        if (!scheduleName.value.trim()) {
          setMessage("Enter a schedule name before saving.", true);
          scheduleName.focus();
          scheduleName.setCustomValidity("Enter a template name before saving.");
          scheduleName.reportValidity();
          return;
        }
        scheduleName.setCustomValidity("");
        if (!rows.some((row) => row.querySelector(".shift-enabled").checked)) {
          setMessage("Enable at least one working day before saving.", true);
          return;
        }
        const rules = rows.map((row) => {
          const enabled = row.querySelector(".shift-enabled").checked;
          const start = row.querySelector(".shift-start").value;
          const end = row.querySelector(".shift-end").value;
          const overnight = row.querySelector(".shift-overnight").checked;
          const lunchEnabled = row.querySelector(".shift-lunch-enabled").checked;
          const lunchStart = row.querySelector(".shift-lunch-start").value;
          const lunchEnd = row.querySelector(".shift-lunch-end").value;
          return {
            schedule_id: "",
            weekday: Number(row.dataset.weekday),
            enabled,
            start_time: enabled ? (start || null) : null,
            end_time: enabled ? (end || null) : null,
            overnight: enabled && overnight,
            lunch_start: enabled && lunchEnabled ? (lunchStart || null) : null,
            lunch_end: enabled && lunchEnabled ? (lunchEnd || null) : null
          };
        });
        const invalidDay = rules.find((rule) => {
          if (!rule.enabled) return false;
          const row = rows.find((item) => Number(item.dataset.weekday) === rule.weekday);
          const lunchEnabled = row.querySelector(".shift-lunch-enabled").checked;
          return (
            !rule.start_time ||
            !rule.end_time ||
            (!rule.overnight && rule.end_time <= rule.start_time) ||
            (lunchEnabled && (!rule.lunch_start || !rule.lunch_end || rule.lunch_end <= rule.lunch_start))
          );
        });
        if (invalidDay) {
          const day = rows.find((row) => Number(row.dataset.weekday) === invalidDay.weekday);
          setMessage(`Check the shift and break times for ${day.querySelector(".shift-day-name").textContent}.`, true);
          return;
        }

        const saveButton = document.querySelector("#shift-schedule-save");
        saveButton.disabled = true;
        setMessage("Saving schedule template…", false);
        let scheduleSaved = false;
        try {
          if (!window.LOCTIV_SUPABASE.isConfigured() && scheduleIdInput.value.startsWith("demo-")) {
            const { previousTemplate, savedTemplate } = saveDemoScheduleTemplate({
              id: scheduleIdInput.value,
              name: scheduleName.value.trim(),
              status: activeToggle.checked ? "active" : "inactive"
            }, rules);
            const action = previousTemplate ? "UPDATE" : "CREATE";
            await recordDemoAction(
              action,
              `${action === "CREATE" ? "Created" : "Updated"} schedule template “${savedTemplate.name}”`,
              "Schedule Templates",
              {
                record_id: savedTemplate.id,
                old_values: previousTemplate,
                new_values: savedTemplate
              }
            );
            setMessage("Reusable schedule template saved successfully.", false);
            showActionFeedback("Schedule template saved.");
            await loadScheduleTemplates();
            await loadScheduleChart();
            notifyScheduleSynchronized({ scheduleId: scheduleIdInput.value });
            document.querySelector('.module-tab[data-tab="templates"]').click();
            return;
          }
          const session = await window.LOCTIV_SUPABASE.getSession();
          if (!session) throw new Error("Sign in with a Supabase administrator account to save schedules.");
          const existing = scheduleIdInput.value
            ? [{ id: scheduleIdInput.value }]
            : [];
          const values = {
            name: scheduleName.value.trim(),
            employee_id: null,
            status: activeToggle.checked ? "active" : "inactive",
            timezone: "Asia/Manila"
          };
          const savedSchedule = existing.length
            ? await window.LOCTIV_SUPABASE.update("schedules", { id: `eq.${existing[0].id}` }, values, session)
            : await window.LOCTIV_SUPABASE.insert("schedules", [values], session);
          if (!savedSchedule.length) throw new Error("Supabase did not return the saved schedule.");
          scheduleSaved = true;
          const scheduleId = savedSchedule[0].id;
          rules.forEach((rule) => { rule.schedule_id = scheduleId; });
          await window.LOCTIV_SUPABASE.upsert("daily_schedule_rules", rules, "schedule_id,weekday", session);
          scheduleIdInput.value = scheduleId;
          setMessage("Reusable schedule template saved successfully.", false);
          showActionFeedback("Schedule template saved.");
          await loadScheduleTemplates();
          await loadScheduleChart();
          notifyScheduleSynchronized({ scheduleId });
          document.querySelector('.module-tab[data-tab="templates"]').click();
        } catch (error) {
          setMessage(scheduleSaved
            ? `Schedule details were saved, but daily shift rules failed: ${error.message}`
            : (error.message || "Unable to save the shift schedule."), true);
        } finally {
          saveButton.disabled = false;
        }
      });

      resetEditor();
      loadScheduleTemplates();
      loadNightPolicy();
      loadScheduleChart();
      initializeScheduleHistory();
    }

    const exportLogsButton = document.querySelector("#export-logs");
    if (exportLogsButton) {
      exportLogsButton.addEventListener("click", async () => {
        let scheduleExportFilters = null;
        if (key === "schedules" && exportLogsButton.dataset.exportScope === "shift-schedule") {
          if (exportLogsButton.dataset.exportReady !== "true") {
            document.querySelector("#schedule-export-dialog").showModal();
            return;
          }
          scheduleExportFilters = {
            employeeIds: JSON.parse(exportLogsButton.dataset.exportEmployeeIds || "[]"),
            selectedEmployees: JSON.parse(exportLogsButton.dataset.exportEmployees || "[]"),
            startDate: exportLogsButton.dataset.exportStartDate,
            endDate: exportLogsButton.dataset.exportEndDate
          };
          delete exportLogsButton.dataset.exportReady;
          delete exportLogsButton.dataset.exportEmployeeIds;
          delete exportLogsButton.dataset.exportEmployees;
          delete exportLogsButton.dataset.exportStartDate;
          delete exportLogsButton.dataset.exportEndDate;
        }
        if (key === "blocking") {
          const status = document.querySelector("#website-assignments-status");
          exportLogsButton.disabled = true;
          status.classList.remove("is-error");
          status.textContent = "Exporting website assignment and blocked website records…";
          try {
            let assignments;
            let templates;
            let domains;
            let employees;
            let schedules;
            let dailyAssignments;
            const todayParts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
              timeZone: "Asia/Manila",
              year: "numeric",
              month: "2-digit",
              day: "2-digit"
            }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
            const todayValue = `${todayParts.year}-${todayParts.month}-${todayParts.day}`;
            if (!window.LOCTIV_SUPABASE.isConfigured()) {
              assignments = JSON.parse(localStorage.getItem(demoWebsiteAssignmentsKey) || "[]");
              if (!Array.isArray(assignments)) throw new Error("Local demo website assignments are invalid.");
              templates = readDemoWebsiteTemplates();
              domains = templates.flatMap((template) => (template.domains || []).map((domain) => ({
                template_id: template.id,
                domain
              })));
              employees = demoScheduleEmployees;
              const presetSchedules = getDemoScheduleTemplates();
              const savedSchedules = readDemoScheduleTemplates();
              const presetIds = new Set(presetSchedules.map((schedule) => schedule.id));
              schedules = [...presetSchedules, ...savedSchedules.filter((schedule) => !presetIds.has(schedule.id))];
              dailyAssignments = readDemoScheduleAssignments().filter((item) => item.schedule_date >= todayValue);
              const assignedDates = new Set(dailyAssignments.map((item) =>
                `${item.employee_id}:${item.schedule_date}`
              ));
              const today = new Date(`${todayValue}T00:00:00Z`);
              for (const employee of employees) {
                for (let offset = 0; offset < 7; offset += 1) {
                  const date = new Date(today);
                  date.setUTCDate(today.getUTCDate() + offset);
                  const scheduleDate = date.toISOString().slice(0, 10);
                  const assignmentKey = `${employee.id}:${scheduleDate}`;
                  if (assignedDates.has(assignmentKey)) continue;
                  dailyAssignments.push({
                    employee_id: employee.id,
                    schedule_date: scheduleDate,
                    template_schedule_id: defaultDemoTemplateForDate(scheduleDate)
                  });
                  assignedDates.add(assignmentKey);
                }
              }
            } else {
              const session = await window.LOCTIV_SUPABASE.getSession();
              if (!session) throw new Error("Sign in with a Supabase administrator account to export website blocking records.");
              [assignments, templates, domains] = await Promise.all([
                window.LOCTIV_SUPABASE.query("website_assignments", {
                  select: "id,employee_id,template_id,schedule_id,is_active,starts_at,ends_at,created_at",
                  order: "created_at.desc"
                }, session),
                window.LOCTIV_SUPABASE.query("website_templates", {
                  select: "id,name,is_active,created_at,updated_at",
                  order: "created_at.desc"
                }, session),
                window.LOCTIV_SUPABASE.query("website_template_domains", {
                  select: "template_id,domain,normalized_domain",
                  order: "normalized_domain.asc"
                }, session)
              ]);
              const employeeIds = [...new Set(assignments.map((item) => item.employee_id).filter(Boolean))];
              const employeeRecords = employeeIds.length
                ? await window.LOCTIV_SUPABASE.query("employees", {
                  select: "id,employee_number,profile_id",
                  id: `in.(${employeeIds.join(",")})`
                }, session)
                : [];
              const profileIds = employeeRecords.map((item) => item.profile_id).filter(Boolean);
              const profiles = profileIds.length
                ? await window.LOCTIV_SUPABASE.query("profiles", {
                  select: "id,full_name,email",
                  id: `in.(${profileIds.join(",")})`
                }, session)
                : [];
              const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
              employees = employeeRecords.map((employee) => ({
                ...employee,
                name: profilesById.get(employee.profile_id)?.full_name
                  || profilesById.get(employee.profile_id)?.email
                  || employee.employee_number
                  || "Unnamed employee"
              }));
              dailyAssignments = employeeIds.length
                ? await window.LOCTIV_SUPABASE.query("employee_daily_schedule_assignments", {
                  select: "employee_id,schedule_date,template_schedule_id",
                  employee_id: `in.(${employeeIds.join(",")})`,
                  schedule_date: `gte.${todayValue}`,
                  order: "schedule_date.asc"
                }, session)
                : [];
              const scheduleIds = [...new Set([
                ...assignments.map((item) => item.schedule_id),
                ...dailyAssignments.map((item) => item.template_schedule_id)
              ].filter(Boolean))];
              schedules = scheduleIds.length
                ? await window.LOCTIV_SUPABASE.query("schedules", {
                  select: "id,name",
                  id: `in.(${scheduleIds.join(",")})`
                }, session)
                : [];
              const assignmentIds = assignments.map((item) => item.id).filter(Boolean);
              const assignmentAudit = assignmentIds.length
                ? await window.LOCTIV_SUPABASE.query("audit_logs", {
                  select: "record_id,created_at",
                  module: "eq.Website Blocking",
                  record_id: `in.(${assignmentIds.join(",")})`,
                  order: "created_at.desc"
                }, session)
                : [];
              const assignmentUpdatedAtById = new Map();
              assignmentAudit.forEach((entry) => {
                if (entry.record_id && !assignmentUpdatedAtById.has(entry.record_id)) {
                  assignmentUpdatedAtById.set(entry.record_id, entry.created_at);
                }
              });
              assignments = assignments.map((assignment) => ({
                ...assignment,
                updated_at: assignmentUpdatedAtById.get(assignment.id) || ""
              }));
            }

            const templatesById = new Map(templates.map((template) => [template.id, template]));
            const employeesById = new Map(employees.map((employee) => [employee.id, employee]));
            const schedulesById = new Map(schedules.map((schedule) => [schedule.id, schedule]));
            const schedulesByEmployee = new Map();
            const scheduleDateRangesByEmployee = new Map();
            dailyAssignments.forEach((dailyAssignment) => {
              const schedule = schedulesById.get(dailyAssignment.template_schedule_id);
              if (!schedule) return;
              const employeeSchedules = schedulesByEmployee.get(dailyAssignment.employee_id) || new Map();
              employeeSchedules.set(schedule.id, schedule);
              schedulesByEmployee.set(dailyAssignment.employee_id, employeeSchedules);
              const dateRange = scheduleDateRangesByEmployee.get(dailyAssignment.employee_id) || {
                startDate: dailyAssignment.schedule_date,
                endDate: dailyAssignment.schedule_date
              };
              if (dailyAssignment.schedule_date < dateRange.startDate) dateRange.startDate = dailyAssignment.schedule_date;
              if (dailyAssignment.schedule_date > dateRange.endDate) dateRange.endDate = dailyAssignment.schedule_date;
              scheduleDateRangesByEmployee.set(dailyAssignment.employee_id, dateRange);
            });
            const domainsByTemplate = new Map();
            domains.forEach((entry) => {
              const domain = entry.normalized_domain || entry.domain;
              domainsByTemplate.set(entry.template_id, [...(domainsByTemplate.get(entry.template_id) || []), domain]);
            });
            const assignmentRecords = assignments.map((assignment) => {
                const template = templatesById.get(assignment.template_id);
                const employee = employeesById.get(assignment.employee_id);
                const employeeSchedules = new Map(schedulesByEmployee.get(assignment.employee_id) || []);
                const directlyLinkedSchedule = schedulesById.get(assignment.schedule_id);
                if (directlyLinkedSchedule) employeeSchedules.set(directlyLinkedSchedule.id, directlyLinkedSchedule);
                const linkedSchedules = [...employeeSchedules.values()];
                const scheduleDateRange = scheduleDateRangesByEmployee.get(assignment.employee_id);
                return {
                  record_type: "Website Assignment",
                  template_name: template?.name || "",
                  blocked_websites: (domainsByTemplate.get(assignment.template_id) || []).join("; "),
                  employee_name: employee?.name || employee?.employee_number || "",
                  employee_number: employee?.employee_number || "",
                  schedule_name: linkedSchedules.map((schedule) => schedule.name).join("; "),
                  schedule_id: linkedSchedules.map((schedule) => schedule.id).join("; "),
                  is_active: assignment.is_active ?? true,
                  start_date: assignment.starts_at?.slice(0, 10) || scheduleDateRange?.startDate || "",
                  end_date: assignment.ends_at?.slice(0, 10) || scheduleDateRange?.endDate || "",
                  created_at: assignment.created_at || "",
                  updated_at: assignment.updated_at || ""
                };
              });
            const templateRecords = templates.flatMap((template) => {
                const templateDomains = domainsByTemplate.get(template.id) || [];
                return (templateDomains.length ? templateDomains : [""]).map((domain) => ({
                  record_type: "Blocked Website Template",
                  template_name: template.name,
                  blocked_websites: domain,
                  created_at: template.created_at || "",
                  updated_at: template.updated_at || ""
                }));
              });
            const recordCount = assignmentRecords.length + templateRecords.length;
            const downloaded = window.LOCTIV_ACTIVITY_LOG.downloadWorkbookXlsx([
              {
                name: "Website Schedule",
                records: assignmentRecords,
                columns: [
                  ["record_type", "Record Type"],
                  ["template_name", "Website Template"],
                  ["blocked_websites", "Blocked Websites"],
                  ["employee_name", "Employee"],
                  ["employee_number", "Employee Number"],
                  ["schedule_name", "Schedule"],
                  ["schedule_id", "Schedule ID"],
                  ["is_active", "Active"],
                  ["start_date", "Start Date"],
                  ["end_date", "End Date"],
                  ["created_at", "Created At"],
                  ["updated_at", "Updated At"]
                ]
              },
              {
                name: "Blocked Templates",
                records: removeInternalExportIds(templateRecords),
                columns: [
                  ["record_type", "Record Type"],
                  ["template_name", "Website Template"],
                  ["blocked_websites", "Blocked Websites"],
                  ["created_at", "Created At"],
                  ["updated_at", "Updated At"]
                ]
              }
            ],
              `loctiv-website-blocking-records-${new Date().toISOString().slice(0, 10)}.xlsx`
            );
            if (downloaded) {
              await window.LOCTIV_ACTIVITY_LOG.record(
                "Exported website assignment and blocked website records",
                "Report Exports",
                { record_count: recordCount, sheets: ["Website Schedule", "Blocked Templates"] }
              );
            }
            status.textContent = downloaded
              ? ""
              : "No website assignment or blocked website records to export.";
          } catch (error) {
            status.textContent = error.message || "Unable to export website blocking records.";
            status.classList.add("is-error");
          } finally {
            exportLogsButton.disabled = false;
          }
          return;
        }
        exportLogsButton.disabled = true;
        try {
          const safeTitle = titleFor(key).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
          let sheets;
          let recordCount;
          let filename = `loctiv-${safeTitle}-records-${new Date().toISOString().slice(0, 10)}.xlsx`;
          if (key === "analytics") {
            if (!buildAnalyticsExportSheets) throw new Error("Analytics export is unavailable.");
            sheets = await buildAnalyticsExportSheets();
            recordCount = sheets.reduce((total, sheet) => total + sheet.records.length, 0);
            filename = `loctiv-analytics-${document.querySelector("#analytics-date-from").value}-to-${document.querySelector("#analytics-date-to").value}.xlsx`;
          } else if (key === "schedules" && exportLogsButton.dataset.exportScope === "shift-schedule") {
            const { employeeIds, selectedEmployees, startDate, endDate } = scheduleExportFilters;
            const selectedEmployeeIdsFromFilters = new Set(employeeIds);
            const exportEmployees = selectedEmployees.filter((employee) =>
              selectedEmployeeIdsFromFilters.has(employee.id)
            );
            if (!exportEmployees.length) throw new Error("Select at least one active employee to export.");
            const selectedEmployeeIds = new Set(exportEmployees.map((employee) => employee.id));
            let assignments;
            let schedules;
            let rules;
            if (!window.LOCTIV_SUPABASE.isConfigured()) {
              assignments = readDemoScheduleAssignments().filter((assignment) =>
                selectedEmployeeIds.has(assignment.employee_id)
                && assignment.schedule_date >= startDate
                && assignment.schedule_date <= endDate
              );
              schedules = getDemoScheduleTemplates();
              rules = schedules.flatMap((schedule) => getDemoTemplateRules(schedule.id));
            } else {
              const session = await window.LOCTIV_SUPABASE.getSession();
              if (!session) throw new Error("Sign in with a Supabase administrator account to export shift schedule records.");
              assignments = await window.LOCTIV_SUPABASE.query("employee_daily_schedule_assignments", {
                select: "employee_id,schedule_date,template_schedule_id,remark",
                employee_id: `in.(${[...selectedEmployeeIds].join(",")})`,
                schedule_date: `gte.${startDate}`,
                and: `(schedule_date.lte.${endDate})`,
                order: "schedule_date.asc"
              }, session);
              const scheduleIds = [...new Set(assignments.map((item) => item.template_schedule_id).filter(Boolean))];
              schedules = scheduleIds.length
                ? await window.LOCTIV_SUPABASE.query("schedules", {
                  select: "id,name",
                  id: `in.(${scheduleIds.join(",")})`
                }, session)
                : [];
              rules = scheduleIds.length
                ? await window.LOCTIV_SUPABASE.query("daily_schedule_rules", {
                  select: "schedule_id,weekday,enabled,start_time,end_time,overnight",
                  schedule_id: `in.(${scheduleIds.join(",")})`
                }, session)
                : [];
            }
            const assignmentsByEmployeeAndDate = new Map(assignments.map((assignment) => [
              `${assignment.employee_id}:${assignment.schedule_date}`,
              assignment
            ]));
            const schedulesById = new Map(schedules.map((schedule) => [schedule.id, schedule]));
            const rulesByScheduleAndWeekday = new Map(rules.map((rule) => [
              `${rule.schedule_id}:${rule.weekday}`,
              rule
            ]));
            const records = [];
            const lastDate = new Date(`${endDate}T00:00:00Z`);
            for (const employee of exportEmployees) {
              for (let date = new Date(`${startDate}T00:00:00Z`); date <= lastDate; date.setUTCDate(date.getUTCDate() + 1)) {
                const scheduleDate = date.toISOString().slice(0, 10);
                const assignment = assignmentsByEmployeeAndDate.get(`${employee.id}:${scheduleDate}`);
                const schedule = schedulesById.get(assignment?.template_schedule_id);
                const weekday = date.getUTCDay();
                const rule = assignment?.template_schedule_id
                  ? rulesByScheduleAndWeekday.get(`${assignment.template_schedule_id}:${weekday}`)
                  : null;
                records.push({
                  employee_name: employee.name,
                  employee_number: employee.employee_number || "",
                  department: employee.department || "",
                  schedule_date: scheduleDate,
                  schedule_name: schedule?.name || "",
                  shift_type: schedule ? (rule?.enabled ? (rule.overnight ? "Night Shift" : "Day Shift") : "Day Off") : "No Shift",
                  start_time: rule?.enabled ? rule.start_time?.slice(0, 5) || "" : "",
                  end_time: rule?.enabled ? rule.end_time?.slice(0, 5) || "" : "",
                  remark: assignment?.remark || ""
                });
              }
            }
            filename = `loctiv-shift-schedule-${exportEmployees.length}-employees-${startDate}-to-${endDate}.xlsx`;
            sheets = [{
              name: "Shift Schedule",
              records: removeInternalExportIds(records),
              columns: [
                ["employee_name", "Employee Name"],
                ["employee_number", "Employee Number"],
                ["department", "Department"],
                ["schedule_date", "Date"],
                ["schedule_name", "Schedule"],
                ["shift_type", "Shift"],
                ["start_time", "Start Time"],
                ["end_time", "End Time"],
                ["remark", "Remark"]
              ]
            }];
            recordCount = records.length;
          } else {
            const records = removeInternalExportIds(await collectModuleExportRecords(key));
            sheets = [{ name: titleFor(key), records }];
            recordCount = records.length;
          }
          const downloaded = window.LOCTIV_ACTIVITY_LOG.downloadWorkbookXlsx(
            sheets,
            filename
          );
          if (!downloaded) showAppAlert(`No ${titleFor(key).toLowerCase()} records are available to export.`);
          else {
            await window.LOCTIV_ACTIVITY_LOG.record(`Exported ${titleFor(key)} records`, "Report Exports", {
              record_count: recordCount,
              module: key,
              sheets: sheets.map((sheet) => sheet.name)
            });
            showActionFeedback(`${titleFor(key)} records exported.`);
          }
        } catch (error) {
          showAppAlert(error.message || `Unable to export ${titleFor(key).toLowerCase()} records.`);
        } finally {
          exportLogsButton.disabled = false;
        }
      });
    }

    bindProfileActions();
  }

  const sidebar = document.querySelector(".sidebar");
  const sidebarToggle = document.querySelector("#sidebar-toggle");
  function setMobileNavigationOpen(open) {
    sidebar.classList.toggle("open", open);
    sidebarToggle.setAttribute("aria-expanded", String(open));
    sidebarToggle.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
  }
  sidebarToggle.addEventListener("click", () => {
    setMobileNavigationOpen(!sidebar.classList.contains("open"));
  });
  nav.addEventListener("click", (event) => {
    if (event.target.closest(".nav-link") && window.matchMedia("(max-width: 760px)").matches) {
      setMobileNavigationOpen(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && sidebar.classList.contains("open")) {
      setMobileNavigationOpen(false);
      sidebarToggle.focus();
    }
  });

  const themeToggle = document.querySelector("#theme-toggle");
  function updateThemeControl() {
    const dark = document.documentElement.dataset.theme === "dark";
    themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    themeToggle.title = dark ? "Switch to light mode" : "Switch to dark mode";
    themeToggle.querySelector(".theme-icon-moon").hidden = dark;
    themeToggle.querySelector(".theme-icon-sun").hidden = !dark;
  }

  updateThemeControl();
  themeToggle.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    if (window.LOCTIV_STORAGE_CONSENT?.isAccepted()) localStorage.setItem("loctiv-theme", next);
    updateThemeControl();
  });

  const minimizeButton = document.querySelector("#sidebar-minimize");
  const sidebarCollapsed = window.LOCTIV_STORAGE_CONSENT?.isAccepted()
    && localStorage.getItem("loctiv-sidebar-collapsed") === "true";
  document.body.classList.toggle("sidebar-collapsed", sidebarCollapsed);
  minimizeButton.setAttribute("aria-pressed", String(sidebarCollapsed));
  minimizeButton.setAttribute("aria-label", sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar");
  minimizeButton.title = sidebarCollapsed ? "Expand sidebar" : "Minimize sidebar";
  minimizeButton.addEventListener("click", () => {
    const collapsed = document.body.classList.toggle("sidebar-collapsed");
    if (window.LOCTIV_STORAGE_CONSENT?.isAccepted()) {
      localStorage.setItem("loctiv-sidebar-collapsed", String(collapsed));
    }
    minimizeButton.setAttribute("aria-pressed", String(collapsed));
    minimizeButton.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Minimize sidebar");
    minimizeButton.title = collapsed ? "Expand sidebar" : "Minimize sidebar";
  });

  const profileButton = document.querySelector("#profile-button");
  const profileDropdown = document.querySelector("#profile-dropdown");
  profileButton.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = profileDropdown.hidden;
    profileDropdown.hidden = !open;
    profileButton.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".profile-menu")) {
      profileDropdown.hidden = true;
      profileButton.setAttribute("aria-expanded", "false");
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !profileDropdown.hidden) {
      profileDropdown.hidden = true;
      profileButton.setAttribute("aria-expanded", "false");
      profileButton.focus();
    }
  });

  const notificationButton = document.querySelector("#notification-button");
  const notificationPanel = document.querySelector("#notification-panel");
  const notificationClose = document.querySelector("#notification-close");
  const notificationMarkAllRead = document.querySelector("#notification-mark-all-read");
  const notificationBadge = notificationButton.querySelector(".notification-dot");
  const notificationStatus = document.querySelector("#notification-status");

  function setNotificationPanelOpen(open) {
    notificationPanel.hidden = !open;
    notificationButton.setAttribute("aria-expanded", String(open));
  }

  function setUnreadNotificationCount(count) {
    const unreadCount = Math.max(0, Number(count) || 0);
    notificationBadge.hidden = unreadCount === 0;
    notificationBadge.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
    notificationButton.setAttribute(
      "aria-label",
      unreadCount ? `Notifications, ${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}` : "Notifications"
    );
  }

  async function loadUnreadNotificationCount() {
    await loadDashboardNotifications();
  }

  async function markNotificationRead(notification) {
    if (notification.is_read) return;
    if (!window.LOCTIV_SUPABASE.isConfigured()) {
      let readIds;
      try {
        readIds = JSON.parse(localStorage.getItem(demoReadNotificationsKey) || "[]");
      } catch (error) {
        throw new Error("Local notification read history is invalid.", { cause: error });
      }
      if (!Array.isArray(readIds)) throw new Error("Local notification read history is invalid.");
      if (!readIds.includes(notification.id)) readIds.push(notification.id);
      localStorage.setItem(demoReadNotificationsKey, JSON.stringify(readIds));
    } else {
      const session = await window.LOCTIV_SUPABASE.getSession();
      if (!session) throw new Error("Sign in again to mark this notification as read.");
      const updated = await window.LOCTIV_SUPABASE.update("notifications", {
        id: `eq.${notification.id}`,
        recipient_profile_id: `eq.${session.user.id}`
      }, { is_read: true }, session);
      if (!updated.length) throw new Error("This notification could not be marked as read.");
    }
    notification.is_read = true;
    const unreadCount = [...dashboardNotificationRecords.values()].filter((item) => !item.is_read).length;
    setUnreadNotificationCount(unreadCount);
    document.querySelectorAll(".dashboard-notification-link").forEach((link) => {
      if (link.dataset.notificationId === String(notification.id)) {
        link.closest(".dashboard-notification-item")?.classList.add("is-read");
        link.closest(".dashboard-notification-item")?.querySelector(".dashboard-notification-indicator")?.remove();
      }
    });
  }

  async function markAllNotificationsRead() {
    const unreadNotifications = [...dashboardNotificationRecords.values()].filter((notification) => !notification.is_read);
    if (!unreadNotifications.length) return;

    try {
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        let readIds;
        try {
          readIds = JSON.parse(localStorage.getItem(demoReadNotificationsKey) || "[]");
        } catch (error) {
          throw new Error("Local notification read history is invalid.", { cause: error });
        }
        if (!Array.isArray(readIds)) throw new Error("Local notification read history is invalid.");
        unreadNotifications.forEach((notification) => {
          if (!readIds.includes(notification.id)) readIds.push(notification.id);
        });
        localStorage.setItem(demoReadNotificationsKey, JSON.stringify(readIds));
      } else {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in again to mark notifications as read.");
        for (const notification of unreadNotifications) {
          await window.LOCTIV_SUPABASE.update("notifications", {
            id: `eq.${notification.id}`,
            recipient_profile_id: `eq.${session.user.id}`
          }, { is_read: true }, session);
        }
      }
      unreadNotifications.forEach((notification) => {
        notification.is_read = true;
      });
      setUnreadNotificationCount(0);
      document.querySelectorAll(".dashboard-notification-item").forEach((item) => item.classList.add("is-read"));
      document.querySelectorAll(".dashboard-notification-indicator").forEach((dot) => dot.remove());
      notificationStatus.hidden = true;
      notificationStatus.textContent = "";
    } catch (error) {
      notificationStatus.textContent = error.message || "Unable to mark notifications as read.";
      notificationStatus.hidden = false;
      notificationStatus.classList.add("is-error");
    }
  }

  function activateNotificationTarget(target) {
    const button = [...document.querySelectorAll(".module-tab")]
      .find((item) => item.dataset.tab === target.tab);
    button?.click();
    const handler = recordNavigationHandlers.get(target.module);
    if (handler) completeNotificationNavigation(target.module, handler);
  }

  async function openNotification(notification) {
    let target = notificationTarget(notification);
    try {
      await markNotificationRead(notification);
    } catch (error) {
      showNotificationNavigationMessage(error.message || "Unable to mark this notification as read.");
    }
    setNotificationPanelOpen(false);
    if (!target?.recordId) {
      const href = notificationHref(notification);
      if (href !== "#") {
        location.hash = href.slice(1);
        return;
      }
      showNotificationNavigationMessage("This notification doesn’t include a destination that can be opened.");
      return;
    }
    if (!notificationTargetRoutes[target.module]) {
      showNotificationNavigationMessage("This notification’s module can’t open an exact record yet.");
      location.hash = target.route;
      return;
    }
    try {
      sessionStorage.setItem(notificationNavigationStorageKey, JSON.stringify(target));
    } catch (error) {
      showNotificationNavigationMessage("The target record couldn’t be opened in this session.");
      return;
    }
    if (location.hash === `#${target.route}`) {
      activateNotificationTarget(target);
      return;
    }
    location.hash = target.route;
  }

  async function dismissNotification(notificationId, button) {
    button.disabled = true;
    try {
      if (!window.LOCTIV_SUPABASE.isConfigured()) {
        const dismissedIds = JSON.parse(localStorage.getItem(demoDismissedNotificationsKey) || "[]");
        if (!Array.isArray(dismissedIds)) throw new Error("Local demo notification history is invalid.");
        if (!dismissedIds.includes(notificationId)) dismissedIds.push(notificationId);
        localStorage.setItem(demoDismissedNotificationsKey, JSON.stringify(dismissedIds));
      } else {
        const session = await window.LOCTIV_SUPABASE.getSession();
        if (!session) throw new Error("Sign in again to remove this notification.");
        const removed = await window.LOCTIV_SUPABASE.delete("notifications", {
          id: `eq.${notificationId}`,
          recipient_profile_id: `eq.${session.user.id}`
        }, session);
        if (!removed.length) throw new Error("The notification was not removed. Refresh and try again.");
      }
      notificationStatus.hidden = true;
      notificationStatus.textContent = "";
      await loadDashboardNotifications();
    } catch (error) {
      const errorMessage = error.message || "Unable to remove the notification.";
      notificationStatus.textContent = errorMessage;
      notificationStatus.hidden = false;
      notificationStatus.classList.add("is-error");
      const dashboardStatus = document.querySelector("#dashboard-notification-status");
      if (dashboardStatus) {
        dashboardStatus.textContent = errorMessage;
        dashboardStatus.hidden = false;
        dashboardStatus.classList.add("is-error");
      }
      button.disabled = false;
    }
  }

  notificationButton.addEventListener("click", () => {
    setNotificationPanelOpen(notificationPanel.hidden);
    if (!notificationPanel.hidden) loadDashboardNotifications();
  });
  function startDashboardNotificationPolling() {
    if (dashboardNotificationPollingStarted) return;
    dashboardNotificationPollingStarted = true;
    window.setInterval(() => {
      if (!document.hidden) loadDashboardNotifications();
    }, 15000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) loadDashboardNotifications();
    });
  }
  function restorePendingNotificationToast() {
    let serializedToast;
    try {
      serializedToast = sessionStorage.getItem(notificationToastRestoreKey);
      if (serializedToast) sessionStorage.removeItem(notificationToastRestoreKey);
    } catch (error) {
      console.error("Unable to read the pending notification toast.", error);
      return;
    }
    if (!serializedToast) return;
    try {
      const toast = JSON.parse(serializedToast);
      if (typeof toast.message !== "string"
        || !["success", "info", "warning", "error"].includes(toast.severity)) {
        throw new Error("Saved notification toast is invalid.");
      }
      showActionFeedback(toast.message, toast.severity);
    } catch (error) {
      console.error("Unable to restore the pending notification toast.", error);
    }
  }
  startDashboardNotificationPolling();
  restorePendingNotificationToast();
  document.addEventListener("click", (event) => {
    const dismissButton = event.target.closest(".notification-dismiss");
    if (dismissButton) {
      dismissNotification(dismissButton.dataset.notificationId, dismissButton);
      return;
    }
    const notificationLink = event.target.closest(".dashboard-notification-link");
    if (notificationLink) {
      event.preventDefault();
      const notification = dashboardNotificationRecords.get(notificationLink.dataset.notificationId);
      if (notification) openNotification(notification);
      else showNotificationNavigationMessage("This notification is no longer available. Refresh the dashboard and try again.");
    }
  });
  notificationMarkAllRead?.addEventListener("click", markAllNotificationsRead);
  notificationClose.addEventListener("click", () => {
    setNotificationPanelOpen(false);
    notificationButton.focus();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".notification-menu")) {
      setNotificationPanelOpen(false);
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !notificationPanel.hidden) {
      setNotificationPanelOpen(false);
      notificationButton.focus();
    }
  });
  loadUnreadNotificationCount();
  refreshMonitoringSyncStatus();
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refreshMonitoringSyncStatus();
  });

  document.querySelector("#sign-out").addEventListener("click", async () => {
    try {
      if (window.LOCTIV_SUPABASE.isConfigured()) {
        await window.LOCTIV_SUPABASE.signOut();
      } else {
        if (sessionStorage.getItem("loctiv-demo-session") === "administrator") {
          await window.LOCTIV_ACTIVITY_LOG.record("Signed out of the local demo", "Authentication");
        }
        sessionStorage.removeItem("loctiv-demo-session");
        sessionStorage.removeItem("loctiv-demo-email");
      }
      showActionFeedback("Signed out successfully.");
      window.location.href = "/login.html";
    } catch (error) {
      notificationStatus.textContent = error.message || "Unable to sign out and record the audit event.";
      if (!window.LOCTIV_SUPABASE.storedSession()) {
        sessionStorage.removeItem("loctiv-demo-session");
        sessionStorage.removeItem("loctiv-demo-email");
        window.location.href = "/login.html";
      } else {
        notificationStatus.classList.add("is-error");
        setNotificationPanelOpen(true);
      }
    }
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest(".profile-menu")) {
      profileDropdown.hidden = true;
      profileButton.setAttribute("aria-expanded", "false");
    }
  });

  const searchInput = document.querySelector("#global-search");
  const searchResults = document.querySelector("#global-search-results");

  function hideSearchResults() {
    searchResults.hidden = true;
    searchInput.setAttribute("aria-expanded", "false");
  }

  function searchTargets(query) {
    const targets = activeNavigation.map(([key, label]) => ({ key, label }));
    for (const [key, tabs] of Object.entries(moduleTabs)) {
      for (const [tabId, label] of visibleModuleTabs(key, tabs)) {
        targets.push({ key, label, tabId });
      }
    }
    return targets.filter((target) =>
      target.label.toLowerCase().includes(query)
      || titleFor(target.key).toLowerCase().includes(query)
    ).slice(0, 8);
  }

  searchInput.addEventListener("input", () => {
    const query = searchInput.value.trim().toLowerCase();
    if (!query) {
      hideSearchResults();
      searchResults.innerHTML = "";
      return;
    }

    const matches = searchTargets(query);
    searchResults.innerHTML = matches.length
      ? matches.map((target) => `
        <button class="search-result" type="button" role="option" data-view="${escapeHtml(target.key)}"${target.tabId ? ` data-tab="${escapeHtml(target.tabId)}"` : ""}>
          <span>${escapeHtml(target.label)}</span>
          <small>${escapeHtml(titleFor(target.key))}</small>
        </button>
      `).join("")
      : '<p class="search-empty">No matching modules or tabs</p>';
    searchResults.hidden = false;
    searchInput.setAttribute("aria-expanded", "true");
  });

  searchResults.addEventListener("click", (event) => {
    const result = event.target.closest(".search-result");
    if (!result) return;
    const { view, tab } = result.dataset;
    hideSearchResults();
    searchInput.value = "";

    const activateTab = () => {
      if (!tab) return;
      const tabButton = [...document.querySelectorAll(".module-tab")]
        .find((button) => button.dataset.tab === tab);
      if (tabButton) tabButton.click();
    };

    if (location.hash === `#${view}`) {
      activateTab();
    } else {
      window.addEventListener("hashchange", activateTab, { once: true });
      location.hash = view;
    }
    searchInput.blur();
  });

  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideSearchResults();
    if (event.key === "Enter" && !searchResults.hidden) {
      searchResults.querySelector(".search-result")?.click();
    }
  });

  document.addEventListener("click", (event) => {
    if (!event.target.closest(".topbar-search")) hideSearchResults();
  });

  window.addEventListener("hashchange", render);
  loadInitialGeneralSettingsDefaults()
    .catch((error) => console.error("Unable to load General Settings defaults.", error))
    .finally(() => {
      if (!location.hash || location.hash === "#") {
        const url = new URL(location.href);
        url.hash = activeDashboardDefaults.landing_page;
        history.replaceState(null, "", url.href);
      }
      render();
    });
})();
