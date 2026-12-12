import { withSupabase } from "npm:@supabase/server@1";

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
    if (request.method !== "POST") {
      return jsonResponse({ error: "Method not allowed." }, 405);
    }

    const { data: callerAuth, error: callerAuthError } = await context.supabase.auth.getUser();
    if (callerAuthError || !callerAuth.user) {
      return jsonResponse({ error: "Authentication failed." }, 401);
    }

    let payload: { profile_id?: string };
    try {
      payload = await request.json();
    } catch {
      return jsonResponse({ error: "Invalid request body." }, 400);
    }

    const targetProfileId = String(payload.profile_id || "").trim();
    if (!targetProfileId) {
      return jsonResponse({ error: "The user profile is required." }, 400);
    }

    const adminClient = context.supabaseAdmin;
    const { data: requester, error: requesterError } = await adminClient
      .from("profiles")
      .select("id,email,full_name,role,is_active")
      .eq("id", callerAuth.user.id)
      .maybeSingle();

    if (requesterError) {
      return jsonResponse({ error: requesterError.message || "Unable to verify the administrator profile." }, 500);
    }
    if (!requester?.is_active || requester.role !== "administrator") {
      return jsonResponse({ error: "Only active administrators can delete users." }, 403);
    }
    if (targetProfileId === callerAuth.user.id) {
      return jsonResponse({ error: "The current administrator account cannot be deleted." }, 403);
    }

    const { data: target, error: targetError } = await adminClient
      .from("profiles")
      .select("id,email,full_name,role,is_active")
      .eq("id", targetProfileId)
      .maybeSingle();

    if (targetError) {
      return jsonResponse({ error: targetError.message || "Unable to load the target profile." }, 500);
    }
    if (!target) {
      return jsonResponse({ success: true, changed: true, already_deleted: true, profile_id: targetProfileId });
    }
    if (target.role === "administrator") {
      return jsonResponse({ error: "Administrator accounts are protected." }, 403);
    }

    const { data: employeeRows, error: employeeLookupError } = await adminClient
      .from("employees")
      .select("id,employee_number")
      .eq("profile_id", targetProfileId)
      .limit(1);
    if (employeeLookupError) {
      return jsonResponse({ error: `Unable to load the employee record: ${employeeLookupError.message}` }, 500);
    }
    const employee = employeeRows?.[0] || null;
    const employeeId = employee?.id || null;

    const { error: deleteError } = await adminClient.auth.admin.deleteUser(targetProfileId);
    if (deleteError) {
      return jsonResponse({
        error: `Database error deleting user: ${deleteError.message || "Unknown Supabase Auth deletion error"}`
      }, 409);
    }

    const { error: auditError } = await adminClient.from("audit_logs").insert({
      actor_profile_id: requester.id,
      action: "DELETE",
      entity_type: employeeId ? "employees" : "profiles",
      entity_id: employeeId || targetProfileId,
      actor_role: requester.role,
      actor_name: requester.full_name || requester.email,
      module: employeeId ? "Employees" : "Employee Management",
      description: employeeId
        ? `Permanently deleted employee ${employee?.employee_number || target.email}`
        : `Permanently deleted user ${target.email}`,
      record_id: employeeId || targetProfileId,
      new_values: {
        employee_id: employeeId,
        employee_number: employee?.employee_number || null,
        employee_name: target.full_name,
        employee_email: target.email,
        deletion_type: "permanent",
        operation_result: "success"
      },
      search_text: [
        requester.full_name || requester.email,
        requester.role,
        "DELETE",
        employeeId ? "Employees" : "Employee Management",
        employee?.employee_number,
        target.full_name,
        target.email,
        targetProfileId
      ].filter(Boolean).join(" ").toLowerCase(),
      status: "success",
      metadata: {
        employee_id: employeeId,
        employee_name: target.full_name,
        employee_email: target.email,
        deletion_type: "permanent",
        operation_result: "success"
      }
    });
    if (auditError) {
      return jsonResponse({
        error: `The account was permanently deleted, but its audit event could not be recorded: ${auditError.message}`
      }, 500);
    }

    return jsonResponse({
      success: true,
      changed: true,
      profile_id: targetProfileId,
      deleted_user: {
        id: targetProfileId,
        email: target.email,
        name: target.full_name
      }
    });
  })
};
