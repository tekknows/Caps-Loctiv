import { withSupabase } from "npm:@supabase/server@1";

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const { data: userResult, error: userError } = await context.supabase.auth.getUser();
  if (userError || !userResult.user) return jsonResponse({ error: "Authentication failed." }, 401);

  let payload: { profile_id?: string; new_role?: string; password?: string };
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }
  if (!payload.profile_id || !["administrator", "it_staff", "employee"].includes(payload.new_role || "")) {
    return jsonResponse({ error: "Invalid role assignment." }, 400);
  }

  const userClient = context.supabase;
  const serviceClient = context.supabaseAdmin;

  const { data: requester, error: requesterError } = await userClient
    .from("profiles")
    .select("id,email,full_name,role,is_active")
    .eq("id", userResult.user.id)
    .maybeSingle();

  if (requesterError) {
    console.error("Role promotion could not verify the requester profile.", requesterError.message);
    return jsonResponse({
      error: `Unable to verify the administrator profile: ${requesterError.message || "database lookup failed"}.`,
    }, 500);
  }

  if (!requester) {
    return jsonResponse({
      error: "No administrator profile is linked to this signed-in session. Sign out and sign in again as admin@loctiv.com.",
    }, 403);
  }
  if (!requester.is_active) {
    return jsonResponse({ error: "The administrator profile is inactive." }, 403);
  }
  if (requester.role !== "administrator") {
    return jsonResponse({
      error: `The signed-in profile role is ${requester.role}; an active administrator role is required.`,
    }, 403);
  }
  if (payload.profile_id === requester.id) {
    return jsonResponse({ error: "Use the administrator account workflow for the requesting account." }, 403);
  }

  const { data: target, error: targetError } = await userClient
    .from("profiles")
    .select("id,email,full_name,role,is_active")
    .eq("id", payload.profile_id)
    .maybeSingle();
  if (targetError) {
    console.error("Role promotion could not load the selected profile.", targetError.message);
    return jsonResponse({ error: "Unable to load the selected employee account. Please try again." }, 500);
  }
  if (!target || !target.is_active) {
    return jsonResponse({ error: "The selected employee account was not found." }, 404);
  }
  if (target.role === payload.new_role) {
    return jsonResponse({
      success: true,
      changed: false,
      profile_id: target.id,
      previous_role: target.role,
      new_role: payload.new_role,
    });
  }

  let auditEventId: string | number | null = null;
  if (payload.new_role === "administrator" && target.role !== "administrator") {
    if (!payload.password) return jsonResponse({ error: "Invalid password. Please try again." }, 400);

    const { count, error: attemptsError } = await serviceClient
      .from("admin_password_attempts")
      .select("id", { count: "exact", head: true })
      .eq("administrator_profile_id", requester.id)
      .gte("attempted_at", new Date(Date.now() - 15 * 60 * 1000).toISOString())
      .eq("successful", false);
    if (attemptsError) {
      console.error("Role promotion could not check password attempt limits.", attemptsError.message);
      return jsonResponse({ error: "Unable to verify password attempt limits. Please try again." }, 500);
    }
    if ((count || 0) >= 5) {
      return jsonResponse({ error: "Too many failed attempts. Try again later." }, 429);
    }

    const { error: passwordError } = await userClient.auth.signInWithPassword({
      email: requester.email,
      password: payload.password,
    });
    const { error: attemptRecordError } = await serviceClient.from("admin_password_attempts").insert({
      administrator_profile_id: requester.id,
      successful: !passwordError,
    });
    if (attemptRecordError) {
      console.error("Role promotion could not record a password attempt.", attemptRecordError.message);
      return jsonResponse({ error: "Unable to record password confirmation. Please try again." }, 500);
    }
    if (passwordError) {
      return jsonResponse({ error: "Invalid password. Please try again." }, 401);
    }

    const { data: auditEvent, error: auditError } = await serviceClient.from("audit_logs").insert({
      actor_profile_id: requester.id,
      action: "UPDATE",
      entity_type: "user_roles",
      entity_id: target.id,
      metadata: {
        employee_id: target.id,
        employee_name: target.full_name,
        employee_email: target.email,
        previous_role: target.role,
        new_role: "administrator",
        initiated_by: requester.id,
        authorized_by: requester.id,
        authorization_result: "authorized",
      },
    }).select("id").single();
    if (auditError || !auditEvent) {
      return jsonResponse({ error: "Administrator promotion authorization could not be audited." }, 500);
    }
    auditEventId = auditEvent.id;
  }

  const { data: updatedProfile, error: updateError } = await serviceClient
    .from("profiles")
    .update({ role: payload.new_role, updated_at: new Date().toISOString() })
    .eq("id", target.id)
    .eq("role", target.role)
    .select("id")
    .maybeSingle();
  if (updateError || !updatedProfile) {
    await serviceClient.from("audit_logs").insert({
      actor_profile_id: requester.id,
      action: "UPDATE",
      entity_type: "user_roles",
      entity_id: target.id,
      metadata: {
        previous_role: target.role,
        new_role: payload.new_role,
        initiated_by: requester.id,
        authorized_by: requester.id,
        authorization_result: updateError ? "server_error" : "concurrent_change",
      },
    });
    return jsonResponse({ error: "Server error. The existing role was preserved." }, 500);
  }

  if (auditEventId === null) {
    const { data: auditEvent, error: auditError } = await serviceClient.from("audit_logs").insert({
      actor_profile_id: requester.id,
      action: "UPDATE",
      entity_type: "user_roles",
      entity_id: target.id,
      metadata: {
        employee_id: target.id,
        employee_name: target.full_name,
        employee_email: target.email,
        previous_role: target.role,
        new_role: payload.new_role,
        initiated_by: requester.id,
        authorized_by: requester.id,
        authorization_result: "authorized",
      },
    }).select("id").single();
    if (auditError || !auditEvent) {
      return jsonResponse({
        success: true,
        changed: true,
        profile_id: target.id,
        previous_role: target.role,
        new_role: payload.new_role,
        notification_warning: "The role changed, but its audit record could not be saved.",
      });
    }
    auditEventId = auditEvent.id;
  }

  const notificationBody = `Your account role has been updated from ${target.role.replaceAll("_", " ")} to ${payload.new_role.replaceAll("_", " ")} by the system administrator. Your available system access and permissions have changed.`;
  const { error: notificationError } = await serviceClient.from("notifications").insert({
    recipient_profile_id: target.id,
    type: "info",
    title: "Your account role changed",
    body: notificationBody,
    dedupe_key: `role-change:${auditEventId}`,
    payload: {
      event_source: "administrator",
      actor_profile_id: requester.id,
      actor_name: requester.full_name || requester.email,
      affected_profile_id: target.id,
      module: "Roles & Access",
      audit_event_id: auditEventId,
      previous_role: target.role,
      new_role: payload.new_role,
      occurred_at: new Date().toISOString(),
      toast_on_delivery: true,
      href: "#settings",
    },
  });
  const { error: administratorNotificationError } = await serviceClient.from("notifications").insert({
    recipient_profile_id: requester.id,
    type: "success",
    title: "User role updated",
    body: `User role has been successfully changed to ${payload.new_role.replaceAll("_", " ")}.`,
    dedupe_key: `role-change-admin:${auditEventId}`,
    payload: {
      event_source: "administrator",
      actor_profile_id: requester.id,
      actor_name: requester.full_name || requester.email,
      affected_profile_id: target.id,
      module: "Roles & Access",
      audit_event_id: auditEventId,
      previous_role: target.role,
      new_role: payload.new_role,
      toast_on_delivery: false,
      href: "#settings",
    },
  });

  return jsonResponse({
    success: true,
    changed: true,
    profile_id: target.id,
    previous_role: target.role,
    new_role: payload.new_role,
    ...(notificationError || administratorNotificationError
      ? { notification_warning: "The role changed, but one or more notifications could not be saved." }
      : {}),
  });
  })
};
