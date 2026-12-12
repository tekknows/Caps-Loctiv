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

  const userClient = context.supabase;
  const adminClient = context.supabaseAdmin;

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

  const { data: requester, error: requesterError } = await userClient
    .from("profiles")
    .select("id,email,full_name,role,is_active")
    .eq("id", callerAuth.user.id)
    .maybeSingle();

  if (requesterError) {
    console.error("Employee deletion could not verify the requester profile.", requesterError.message);
    return jsonResponse({ error: `Unable to verify the administrator profile: ${requesterError.message}` }, 500);
  }
  if (!requester?.is_active) {
    return jsonResponse({ error: "The signed-in account is inactive." }, 403);
  }
  const { data: canDeleteEmployee, error: permissionError } = await userClient.rpc(
    "has_system_permission",
    { p_permission: "employees.delete" },
  );
  if (permissionError) {
    console.error("Employee deletion could not verify the caller's permission.", permissionError.message);
    return jsonResponse({ error: "Unable to verify employee deletion permission." }, 500);
  }
  if (canDeleteEmployee !== true) {
    return jsonResponse({ error: "Your administrator has not granted employee deletion permission." }, 403);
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
    return jsonResponse({ error: `Unable to load the target profile: ${targetError.message}` }, 500);
  }
  if (!target) {
    return jsonResponse({ success: true, changed: false, already_deleted: true, profile_id: targetProfileId });
  }
  if (target.role === "administrator") {
    return jsonResponse({ error: "Administrator accounts are protected." }, 403);
  }
  if (requester.role !== "administrator" && target.role !== "employee") {
    return jsonResponse({ error: "IT Staff can only permanently delete employee accounts." }, 403);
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
  const auditDetails = {
    employee_id: employeeId,
    employee_number: employee?.employee_number || null,
    employee_name: target.full_name,
    employee_email: target.email,
    deletion_type: "permanent",
    operation_result: "success",
  };
  const { error: deleteError } = await adminClient.auth.admin.deleteUser(targetProfileId);
  if (deleteError) {
    console.error("Employee account deletion failed.", deleteError.message);
    return jsonResponse({ error: `Database error deleting user: ${deleteError.message || "Unknown Supabase Auth deletion error"}` }, 409);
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
    new_values: auditDetails,
    search_text: [
      requester.full_name || requester.email,
      requester.role,
      "DELETE",
      employeeId ? "Employees" : "Employee Management",
      employee?.employee_number,
      target.full_name,
      target.email,
      targetProfileId,
    ].filter(Boolean).join(" ").toLowerCase(),
    status: "success",
    metadata: auditDetails,
  });
  if (auditError) {
    console.error("Employee was deleted, but its audit event could not be recorded.", auditError.message);
  }

  return jsonResponse({
    success: true,
    changed: true,
    ...(auditError ? { audit_warning: `The employee was deleted, but its audit event could not be recorded: ${auditError.message}` } : {}),
    profile_id: targetProfileId,
    deleted_user: {
      id: targetProfileId,
      email: target.email,
      name: target.full_name,
    },
  });
  })
};
