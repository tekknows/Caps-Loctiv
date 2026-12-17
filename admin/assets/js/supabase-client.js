(function () {
  const config = window.LOCTIV_CONFIG || {};
  const sessionKey = "loctiv-supabase-session";

  function persistentStorageAllowed() {
    return window.LOCTIV_STORAGE_CONSENT?.isAccepted() === true;
  }

  function isConfigured() {
    const demoMode = ["administrator", "it_staff", "employee"].includes(
      sessionStorage.getItem("loctiv-demo-session")
    );
    return !demoMode && Boolean(config.supabaseUrl && config.supabaseAnonKey);
  }

  function getBaseUrl() {
    if (!isConfigured()) {
      throw new Error("Supabase is not configured. Set the project URL and publishable key in admin/assets/js/config.js.");
    }

    const url = new URL(config.supabaseUrl);
    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error("The Supabase URL must use HTTP or HTTPS.");
    }
    return url.href.replace(/\/+$/, "");
  }

  function storedSession() {
    const raw = sessionStorage.getItem(sessionKey)
      || (persistentStorageAllowed() ? localStorage.getItem(sessionKey) : null);
    if (!raw) return null;

    let session;
    try {
      session = JSON.parse(raw);
    } catch (error) {
      sessionStorage.removeItem(sessionKey);
      localStorage.removeItem(sessionKey);
      throw new Error("The saved Supabase session is invalid. Sign in again.");
    }
    return session && session.access_token ? session : null;
  }

  function saveSession(session, remember) {
    const stored = {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_at: session.expires_at || Math.floor(Date.now() / 1000) + session.expires_in,
      user: session.user
    };
    sessionStorage.removeItem(sessionKey);
    localStorage.removeItem(sessionKey);
    const storage = remember && persistentStorageAllowed() ? localStorage : sessionStorage;
    storage.setItem(sessionKey, JSON.stringify(stored));
    return stored;
  }

  function clearSession() {
    sessionStorage.removeItem(sessionKey);
    localStorage.removeItem(sessionKey);
  }

  async function responseJson(response) {
    if (response.status === 204) return null;

    let result;
    try {
      result = await response.json();
    } catch (error) {
      throw new Error(`Supabase returned an unreadable response (${response.status}).`);
    }
    if (!response.ok) {
      throw new Error(result.msg || result.message || result.error_description || result.error || `Supabase request failed (${response.status}).`);
    }
    return result;
  }

  async function signIn(email, password, remember) {
    const response = await fetch(`${getBaseUrl()}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ email, password })
    });
    const result = await responseJson(response);
    const session = saveSession(result, remember);
    let identity;
    try {
      identity = await getCurrentProfile(session);
    } catch (error) {
      clearSession();
      throw error;
    }
    if (!identity?.profile
      || identity.profile.id !== identity.user.id
      || !["administrator", "it_staff"].includes(identity.profile.role)) {
      clearSession();
      throw new Error("This account does not have administrator or IT Staff access. Employee accounts cannot sign in to the Admin Dashboard.");
    }
    try {
      await rpc("record_admin_audit_event", {
        p_module: "Authentication",
        p_action: "LOGIN",
        p_description: `${identity.profile.role === "it_staff" ? "IT Staff" : "Administrator"} signed in`
      }, session);
    } catch (error) {
      clearSession();
      throw new Error(`Sign-in succeeded, but the login event could not be recorded: ${error.message}`);
    }
    return session;
  }

  async function refreshSession(session) {
    if (!session.refresh_token) {
      clearSession();
      throw new Error("Your Supabase session expired. Sign in again.");
    }

    const response = await fetch(`${getBaseUrl()}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ refresh_token: session.refresh_token })
    });
    const result = await responseJson(response);
    return saveSession(result, persistentStorageAllowed() && Boolean(localStorage.getItem(sessionKey)));
  }

  async function getSession() {
    let session = storedSession();
    if (!session) return null;
    if (session.expires_at && session.expires_at <= Math.floor(Date.now() / 1000) + 30) {
      session = await refreshSession(session);
    }
    return session;
  }

  async function getCurrentProfile(session) {
    const currentSession = session || await getSession();
    if (!currentSession) return null;

    const response = await fetch(`${getBaseUrl()}/auth/v1/user`, {
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: "Bearer " + currentSession.access_token,
        Accept: "application/json"
      }
    });
    const user = await responseJson(response);
    if (!user?.id || user.id !== currentSession.user?.id) {
      clearSession();
      throw new Error("The authenticated Supabase user could not be verified. Sign in again.");
    }

    const profiles = await query("profiles", {
      select: "id,email,full_name,phone,role",
      id: `eq.${user.id}`,
      limit: "1"
    }, currentSession);
    const profile = profiles.find((row) => row.id === user.id) || null;
    saveSession(
      { ...currentSession, user },
      persistentStorageAllowed() && Boolean(localStorage.getItem(sessionKey))
    );
    return { user, profile };
  }

  async function query(table, parameters, session) {
    const currentSession = session || await getSession();
    if (!currentSession) {
      throw new Error("Sign in with an administrator account to load employee usage.");
    }

    const url = new URL(`${getBaseUrl()}/rest/v1/${encodeURIComponent(table)}`);
    Object.entries(parameters).forEach(([key, value]) => url.searchParams.set(key, value));
    const records = [];
    const pageSize = 1000;
    for (let offset = 0; ; offset += pageSize) {
      const response = await fetch(url.href, {
        headers: {
          apikey: config.supabaseAnonKey,
          Authorization: `Bearer ${currentSession.access_token}`,
          Accept: "application/json",
          "Range-Unit": "items",
          Range: `${offset}-${offset + pageSize - 1}`
        }
      });
      const result = await responseJson(response);
      if (!Array.isArray(result)) {
        throw new Error(`Supabase returned an unexpected response for ${table}.`);
      }
      records.push(...result);
      if (result.length < pageSize) return records;
    }
  }

  async function mutate(method, table, parameters, payload, session, prefer) {
    const currentSession = session || await getSession();
    if (!currentSession) {
      throw new Error("Sign in with an administrator account to update schedules.");
    }

    const url = new URL(`${getBaseUrl()}/rest/v1/${encodeURIComponent(table)}`);
    Object.entries(parameters || {}).forEach(([key, value]) => url.searchParams.set(key, value));
    const response = await fetch(url.href, {
      method,
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${currentSession.access_token}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        Prefer: prefer || "return=representation"
      },
      body: method === "DELETE" ? undefined : JSON.stringify(payload)
    });
    let result;
    try {
      result = await responseJson(response);
    } catch (error) {
      const moduleByTable = {
        profiles: "Employee Management",
        employees: "Employee Management",
        devices: "Device Management",
        device_approval_requests: "Device Registration",
        employee_device_assignments: "Device Assignment",
        schedules: "Schedule Templates",
        daily_schedule_rules: "Schedule Templates",
        employee_daily_schedule_assignments: "Shift Schedule",
        website_templates: "Website Blocking Templates",
        website_template_domains: "Website Blocking Templates",
        website_assignments: "Website Blocking",
        tickets: "Ticket Management",
        ticket_messages: "Ticket Management",
        ticket_attachments: "Ticket Management",
        system_settings: "System Settings",
        user_roles: "System Settings",
        role_permissions: "System Settings"
      };
      const module = moduleByTable[table];
      if (!response.ok && module) {
        const action = method === "DELETE" && ["employee_device_assignments", "website_assignments", "employee_daily_schedule_assignments"].includes(table) ? "UNASSIGN"
          : method === "DELETE" ? "DELETE"
          : method === "PATCH" || prefer?.includes("resolution=merge-duplicates") ? "UPDATE"
            : "CREATE";
        const recordId = parameters?.id?.startsWith("eq.") ? parameters.id.slice(3)
          : Array.isArray(payload) ? payload[0]?.id || null
            : payload?.id || null;
        try {
          await rpc("record_admin_audit_event", {
            p_module: module,
            p_action: action,
            p_description: `Failed to ${method.toLowerCase()} ${table} record`,
            p_record_id: recordId,
            p_status: "failure"
          }, currentSession);
        } catch (auditError) {
          throw new Error(`${error.message} Audit failure could not be recorded: ${auditError.message}`);
        }
      }
      throw error;
    }
    if (!Array.isArray(result)) {
      throw new Error(`Supabase returned an unexpected response while updating ${table}.`);
    }
    return result;
  }

  function insert(table, rows, session) {
    return mutate("POST", table, {}, rows, session);
  }

  function upsert(table, rows, conflictColumns, session) {
    return mutate(
      "POST",
      table,
      { on_conflict: conflictColumns },
      rows,
      session,
      "resolution=merge-duplicates,return=representation"
    );
  }

  function update(table, parameters, values, session) {
    return mutate("PATCH", table, parameters, values, session);
  }

  function remove(table, parameters, session) {
    return mutate("DELETE", table, parameters, null, session);
  }

  async function createStorageSignedUrl(bucket, path, session, expiresIn = 300) {
    const currentSession = session || await getSession();
    if (!currentSession) throw new Error("Sign in to access ticket attachments.");
    const encodedPath = String(path).split("/").map(encodeURIComponent).join("/");
    const response = await fetch(`${getBaseUrl()}/storage/v1/object/sign/${encodeURIComponent(bucket)}/${encodedPath}`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${currentSession.access_token}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ expiresIn })
    });
    const result = await responseJson(response);
    if (typeof result.signedURL !== "string" || !result.signedURL) {
      throw new Error("Supabase did not return a signed attachment URL.");
    }
    if (/^https?:\/\//i.test(result.signedURL)) return result.signedURL;
    if (result.signedURL.startsWith("/object/")) {
      return `${getBaseUrl()}/storage/v1${result.signedURL}`;
    }
    return new URL(result.signedURL, `${getBaseUrl()}/storage/v1/`).href;
  }

  async function uploadStorageObject(bucket, path, file, session, upsert = false) {
    const currentSession = session || await getSession();
    if (!currentSession) throw new Error("Sign in to upload ticket attachments.");
    const encodedPath = String(path).split("/").map(encodeURIComponent).join("/");
    const response = await fetch(`${getBaseUrl()}/storage/v1/object/${encodeURIComponent(bucket)}/${encodedPath}`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${currentSession.access_token}`,
        "Content-Type": file.type,
        "x-upsert": String(upsert)
      },
      body: file
    });
    await responseJson(response);
  }

  function getPublicStorageUrl(bucket, path) {
    const encodedPath = String(path).split("/").map(encodeURIComponent).join("/");
    return `${getBaseUrl()}/storage/v1/object/public/${encodeURIComponent(bucket)}/${encodedPath}`;
  }

  async function updateAuthUser(updates, session) {
    const currentSession = session || await getSession();
    if (!currentSession) throw new Error("Sign in to update your administrator account.");
    const response = await fetch(`${getBaseUrl()}/auth/v1/user`, {
      method: "PUT",
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${currentSession.access_token}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify(updates)
    });
    const result = await responseJson(response);
    const updatedUser = result.user || (result.id ? result : null);
    if (updatedUser?.id && updatedUser.id === currentSession.user?.id) {
      saveSession(
        { ...currentSession, user: updatedUser },
        persistentStorageAllowed() && Boolean(localStorage.getItem(sessionKey))
      );
    }
    return result;
  }

  async function invokeFunction(functionName, payload, session) {
    const currentSession = session || await getSession();
    if (!currentSession) throw new Error("Sign in as an administrator to manage role assignments.");
    let response;
    try {
      response = await fetch(`${getBaseUrl()}/functions/v1/${encodeURIComponent(functionName)}`, {
        method: "POST",
        headers: {
          apikey: config.supabaseAnonKey,
          Authorization: `Bearer ${currentSession.access_token}`,
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify(payload || {})
      });
    } catch (error) {
      console.error(`Unable to reach the Supabase Edge Function "${functionName}".`, error);
      throw new Error(`Could not reach the "${functionName}" Edge Function. Verify it is deployed to the configured Supabase project and check your network connection.`);
    }
    const result = await responseJson(response);
    const updatedUser = result.user || (result.id ? result : null);
    if (updatedUser?.id && updatedUser.id === currentSession.user?.id) {
      saveSession(
        { ...currentSession, user: updatedUser },
        persistentStorageAllowed() && Boolean(localStorage.getItem(sessionKey))
      );
    }
    return result;
  }

  async function rpc(functionName, parameters, session) {
    const currentSession = session || await getSession();
    if (!currentSession) {
      throw new Error("Sign in with an administrator account to access audit records.");
    }

    const response = await fetch(`${getBaseUrl()}/rest/v1/rpc/${encodeURIComponent(functionName)}`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${currentSession.access_token}`,
        "Content-Type": "application/json",
        Accept: "application/json"
      },
      body: JSON.stringify(parameters || {})
    });
    try {
      return await responseJson(response);
    } catch (error) {
      const failedRpcEvents = {
        approve_device: ["Device Registration", "APPROVE", parameters?.p_device_id],
        assign_employee_device: ["Device Assignment", "ASSIGN", parameters?.p_employee_id],
        reject_device: ["Device Registration", "REJECT", parameters?.p_request_id]
      };
      const failedEvent = failedRpcEvents[functionName];
      if (!response.ok && failedEvent) {
        try {
          await rpc("record_admin_audit_event", {
            p_module: failedEvent[0],
            p_action: failedEvent[1],
            p_description: `Failed ${failedEvent[1].toLowerCase()} operation`,
            p_record_id: failedEvent[2] || null,
            p_status: "failure"
          }, currentSession);
        } catch (auditError) {
          throw new Error(`${error.message} Audit failure could not be recorded: ${auditError.message}`);
        }
      }
      throw error;
    }
  }

  async function signOut() {
    let session = storedSession();
    if (!session || !isConfigured()) {
      clearSession();
      return;
    }
    session = await getSession();
    if (!session) return;

    await rpc("record_admin_audit_event", {
      p_module: "Authentication",
      p_action: "LOGOUT",
      p_description: "Administrator signed out"
    }, session);
    clearSession();

    const response = await fetch(`${getBaseUrl()}/auth/v1/logout`, {
      method: "POST",
      headers: {
        apikey: config.supabaseAnonKey,
        Authorization: `Bearer ${session.access_token}`
      }
    });
    if (!response.ok) {
      throw new Error(`Supabase sign-out failed (${response.status}).`);
    }
  }

  window.LOCTIV_SUPABASE = Object.freeze({
    clearSession,
    createStorageSignedUrl,
    getSession,
    getCurrentProfile,
    getPublicStorageUrl,
    isConfigured,
    insert,
    invokeFunction,
    delete: remove,
    query,
    rpc,
    signIn,
    signOut,
    storedSession,
    uploadStorageObject,
    updateAuthUser,
    update,
    upsert
  });
})();
