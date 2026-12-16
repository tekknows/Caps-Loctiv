import { withSupabase } from "npm:@supabase/server@1";

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

    const { data: authResult, error: authError } = await context.supabase.auth.getUser();
    if (authError || !authResult.user) return jsonResponse({ error: "Authentication failed." }, 401);

    let payload: { profile_id?: string; email?: string };
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid request body." }, 400);
    }

    const profileId = String(payload.profile_id || "").trim();
    const email = String(payload.email || "").trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(profileId)
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: "A profile and valid email address are required." }, 400);
    }

    const requesterResult = await context.supabase
      .from("profiles")
      .select("id,role,is_active")
      .eq("id", authResult.user.id)
      .maybeSingle();
    if (requesterResult.error) {
      console.error("Account email update could not verify the requester.", requesterResult.error.message);
      return jsonResponse({ error: "Unable to verify your account permissions." }, 500);
    }
    const requester = requesterResult.data;
    if (!requester || requester.is_active !== true) {
      return jsonResponse({ error: "An active account is required to change employee login emails." }, 403);
    }
    if (!["administrator", "it_staff"].includes(requester.role)) {
      return jsonResponse({ error: "Only administrators and IT Staff can change employee login emails." }, 403);
    }
    if (requester.id === profileId) {
      return jsonResponse({ error: "Change your own login email from My Profile." }, 403);
    }
    if (requester.role === "it_staff") {
      const { data: canEditEmployees, error: permissionError } = await context.supabase.rpc(
        "has_system_permission",
        { p_permission: "employees.edit" },
      );
      if (permissionError) {
        console.error("Account email update could not verify employee-edit permission.", permissionError.message);
        return jsonResponse({ error: "Unable to verify your employee-edit permission." }, 500);
      }
      if (canEditEmployees !== true) {
        return jsonResponse({ error: "Your administrator has not granted employee-edit permission." }, 403);
      }
    }

    const adminClient = context.supabaseAdmin;
    const targetResult = await adminClient
      .from("profiles")
      .select("id,email,role,is_active")
      .eq("id", profileId)
      .maybeSingle();
    if (targetResult.error) {
      console.error("Account email update could not load the target profile.", targetResult.error.message);
      return jsonResponse({ error: "Unable to verify the selected account." }, 500);
    }
    const target = targetResult.data;
    if (!target || target.is_active !== true || !["employee", "it_staff"].includes(target.role)) {
      return jsonResponse({ error: "Only active employee and IT Staff accounts can be changed here." }, 404);
    }
    if (target.role === "it_staff" && requester.role !== "administrator") {
      return jsonResponse({ error: "Only administrators can change an IT Staff login email." }, 403);
    }

    const employeeResult = await adminClient
      .from("employees")
      .select("id")
      .eq("profile_id", profileId)
      .eq("status", "active")
      .maybeSingle();
    if (employeeResult.error) {
      console.error("Account email update could not verify the employee record.", employeeResult.error.message);
      return jsonResponse({ error: "Unable to verify the selected employee record." }, 500);
    }
    if (!employeeResult.data) {
      return jsonResponse({ error: "The selected account has no active employee record." }, 404);
    }

    if (target.email.toLowerCase() === email) {
      return jsonResponse({ success: true, changed: false, email: target.email });
    }

    const duplicateResult = await adminClient
      .from("profiles")
      .select("id")
      .eq("email", email)
      .neq("id", profileId)
      .maybeSingle();
    if (duplicateResult.error) {
      console.error("Account email update could not check for duplicates.", duplicateResult.error.message);
      return jsonResponse({ error: "Unable to verify that the email is available." }, 500);
    }
    if (duplicateResult.data) {
      return jsonResponse({ error: "This email address is already linked to another account." }, 409);
    }

    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(profileId, { email });
    if (authUpdateError) {
      console.error("Account login email update failed.", authUpdateError.message);
      return jsonResponse({ error: authUpdateError.message || "Unable to update the account login email." }, 409);
    }

    const profileUpdate = await adminClient
      .from("profiles")
      .update({ email })
      .eq("id", profileId)
      .select("id,email")
      .maybeSingle();
    const warnings: string[] = [];
    if (profileUpdate.error || !profileUpdate.data) {
      console.error("Account login email changed but the profile email could not be synchronized.", profileUpdate.error?.message);
      warnings.push("The login email changed, but the profile record could not be synchronized. Contact your administrator.");
    }

    const { error: auditError } = await context.supabase.rpc("record_admin_audit_event", {
      p_module: "Employee Management",
      p_action: "UPDATE",
      p_description: "Changed an employee account login email",
      p_record_id: profileId,
      p_old_values: { email: target.email },
      p_new_values: { email },
      p_tab: "Employees"
    });
    if (auditError) {
      console.error("Account login email changed but the audit event could not be recorded.", auditError.message);
      warnings.push("The login email changed, but its audit event could not be recorded.");
    }

    return jsonResponse({
      success: true,
      changed: true,
      email: profileUpdate.data?.email || email,
      warning: warnings.length ? warnings.join(" ") : null
    });
  })
};
