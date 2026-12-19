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
  if (
    target.id === "f1459adc-f78c-48d3-9df7-0685933ca31d"
    || String(target.email || "").trim().toLowerCase() === "admin@loctiv.com"
    || String(target.full_name || "").trim().toLowerCase() === "tiano2"
  ) {
    return jsonResponse({ error: "The Tiano2 / admin@loctiv.com account role is protected." }, 403);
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

  if (payload.new_role === "administrator" && target.role !== "administrator") {
    if (!payload.password) return jsonResponse({ error: "Invalid password. Please try again." }, 400);

    const { data: passwordAttemptId, error: attemptsError } = await serviceClient.rpc(
      "begin_admin_password_attempt",
      { p_administrator_profile_id: requester.id },
    );
    if (attemptsError) {
      console.error("Role promotion could not check password attempt limits.", attemptsError.message);
      return jsonResponse({ error: "Unable to verify password attempt limits. Please try again." }, 500);
    }
    if (!passwordAttemptId) {
      return jsonResponse({ error: "Too many failed attempts. Try again later." }, 429);
    }

    const { error: passwordError } = await userClient.auth.signInWithPassword({
      email: requester.email,
      password: payload.password,
    });
    const { error: attemptRecordError } = await serviceClient.rpc("complete_admin_password_attempt", {
      p_administrator_profile_id: requester.id,
      p_attempt_id: passwordAttemptId,
      p_successful: !passwordError,
    });
    if (attemptRecordError) {
      console.error("Role promotion could not record a password attempt.", attemptRecordError.message);
      return jsonResponse({ error: "Unable to record password confirmation. Please try again." }, 500);
    }
    if (passwordError) {
      return jsonResponse({ error: "Invalid password. Please try again." }, 401);
    }

    const { data: auditEventId, error: auditError } = await userClient.rpc(
      "record_admin_promotion_authorization",
      {
        p_profile_id: target.id,
        p_attempt_id: passwordAttemptId,
      },
    );
    if (auditError || auditEventId == null) {
      console.error(
        "Role promotion authorization could not be audited.",
        auditError?.message || "The audit RPC did not return an event ID.",
      );
      return jsonResponse({
        error: auditError?.message
          ? `Unable to record the promotion authorization: ${auditError.message}`
          : "Unable to record the promotion authorization.",
      }, 500);
    }
  }

  const { data: roleChange, error: roleChangeError } = await userClient.rpc("promote_profile_role", {
    p_profile_id: target.id,
    p_new_role: payload.new_role,
  });
  if (roleChangeError) {
    console.error("Role promotion RPC failed; the role was not changed.", roleChangeError.message);
    return jsonResponse({
      error: `Unable to update the selected user's role: ${roleChangeError.message}`,
    }, 409);
  }
  if (!roleChange || typeof roleChange !== "object" || !("changed" in roleChange)) {
    console.error("Role promotion RPC returned an invalid result.");
    return jsonResponse({ error: "Role update returned an invalid result. Refresh the page and verify the user's role." }, 500);
  }

  return jsonResponse({
    success: true,
    changed: Boolean(roleChange.changed),
    profile_id: target.id,
    previous_role: roleChange.previous_role || target.role,
    new_role: roleChange.new_role || payload.new_role,
  });
  })
};
