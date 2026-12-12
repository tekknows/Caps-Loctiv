import { withSupabase } from "npm:@supabase/server@1";

function jsonResponse(body: unknown, status = 200) {
  return Response.json(body, { status });
}

export default {
  fetch: withSupabase({ auth: "user" }, async (request, context) => {
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const { data: callerAuth, error: callerAuthError } = await context.supabase.auth.getUser();
  if (callerAuthError || !callerAuth.user) return jsonResponse({ error: "Authentication failed." }, 401);

  let payload: {
    action?: string;
    profile_id?: string;
    name?: string;
    email?: string;
    employee_number?: string;
    department?: string;
    position?: string;
    phone?: string;

    password?: string;
  };
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const adminClient = context.supabaseAdmin;
  const requester = await context.supabase
    .from("profiles")
    .select("id,email,role,is_active")
    .eq("id", callerAuth.user.id)
    .maybeSingle();

  if (requester.error) {
    return jsonResponse({
      error: `Unable to verify the administrator profile: ${requester.error.message || "database lookup failed"}.`
    }, 500);
  }
  if (!requester.data) {
    return jsonResponse({
      error: "No profile is linked to this signed-in session. Sign in again using admin@loctiv.com."
    }, 403);
  }
  if (requester.data.is_active !== true) {
    return jsonResponse({ error: "The signed-in account is inactive." }, 403);
  }

  if (payload.action === "reset_password") {
    if (requester.data.role !== "administrator") {
      return jsonResponse({ error: "Only administrators can reset employee passwords." }, 403);
    }
    const profileId = String(payload.profile_id || "").trim();
    const newPassword = String(payload.password || "");
    if (!profileId) return jsonResponse({ error: "The employee profile is required." }, 400);
    if (profileId === requester.data.id) return jsonResponse({ error: "You cannot reset your own password from employee management." }, 403);
    if (newPassword.length < 8) return jsonResponse({ error: "The password must be at least 8 characters." }, 400);

    const { data: target, error: targetError } = await adminClient
      .from("profiles")
      .select("id,role,is_active")
      .eq("id", profileId)
      .maybeSingle();
    if (targetError) {
      console.error("Employee password reset could not load the target profile.", targetError.message);
      return jsonResponse({ error: "Unable to verify the selected employee account." }, 500);
    }
    if (!target || target.is_active !== true) {
      return jsonResponse({ error: "The selected employee account was not found or is inactive." }, 404);
    }
    if (target.role === "administrator") {
      return jsonResponse({ error: "Administrator passwords cannot be reset from employee management." }, 403);
    }

    const { data: employee, error: employeeError } = await adminClient
      .from("employees")
      .select("id")
      .eq("profile_id", profileId)
      .neq("status", "inactive")
      .maybeSingle();
    if (employeeError) {
      console.error("Employee password reset could not verify the employee record.", employeeError.message);
      return jsonResponse({ error: "Unable to verify the selected employee record." }, 500);
    }
    if (!employee) {
      return jsonResponse({ error: "The selected employee record was not found or is inactive." }, 404);
    }

    const { error: resetError } = await adminClient.auth.admin.updateUserById(profileId, { password: newPassword });
    if (resetError) {
      console.error("Employee password reset failed.", resetError.message);
      return jsonResponse({ error: resetError.message || "Unable to reset the employee password." }, 400);
    }

    return jsonResponse({ success: true, action: "reset_password" });
  }

  const { data: canCreateEmployee, error: permissionError } = await context.supabase.rpc(
    "has_system_permission",
    { p_permission: "employees.create" },
  );
  if (permissionError) {
    console.error("Employee creation could not verify the caller's permission.", permissionError.message);
    return jsonResponse({ error: "Unable to verify employee creation permission." }, 500);
  }
  if (canCreateEmployee !== true) {
    return jsonResponse({ error: "Your administrator has not granted employee creation permission." }, 403);
  }

  const name = String(payload.name || "").trim();
  const email = String(payload.email || "").trim().toLowerCase();
  const employeeNumber = String(payload.employee_number || "").trim();
  const department = String(payload.department || "").trim() || null;
  const position = String(payload.position || "").trim() || null;
  const submittedPassword = String(payload.password || "");
  if (submittedPassword && submittedPassword.length < 8) return jsonResponse({ error: "The password must be at least 8 characters." }, 400);
  if (!name || !email || !employeeNumber) return jsonResponse({ error: "Name, email, and employee number are required." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "Enter a valid employee email address." }, 400);

  const existingProfile = await adminClient
    .from("profiles")
    .select("id,email,full_name,role,is_active")
    .eq("email", email)
    .maybeSingle();
  if (existingProfile.error) {
    console.error("Employee creation could not check for an existing profile.", existingProfile.error.message);
    return jsonResponse({ error: "Unable to check whether this employee account already exists." }, 500);
  }
  if (existingProfile.data && existingProfile.data.role !== "employee") {
    return jsonResponse({ error: "This account already has an elevated role and cannot be changed through employee creation." }, 403);
  }
  let targetUserId: string | null = existingProfile.data?.id || null;
  let temporaryPassword: string | null = null;

  if (!targetUserId) {
    temporaryPassword = submittedPassword || crypto.randomUUID().replaceAll("-", "") + "Loctiv!26";
    const { data: createdAuth, error: authError } = await adminClient.auth.admin.createUser({
      email,
      password: temporaryPassword,
      email_confirm: true,
      user_metadata: { full_name: name, phone: String(payload.phone || "").trim() }
    });
    if (authError || !createdAuth.user) {
      return jsonResponse({ error: authError?.message?.includes("already been registered")
        ? "This email already has a Supabase account. Use the existing account workflow."
        : authError?.message || "Unable to create the Supabase employee account." }, 409);
    }
    targetUserId = createdAuth.user.id;
  }

  if (!targetUserId) return jsonResponse({ error: "Unable to resolve the employee account." }, 500);
  const { data: createdRecord, error: recordError } = await context.supabase.rpc("create_employee_account", {
    p_profile_id: targetUserId,
    p_email: email,
    p_full_name: name,
    p_employee_number: employeeNumber,
    p_department: department,
    p_position: position,
    p_phone: String(payload.phone || "").trim() || null
  });
  if (recordError || !createdRecord) {
    if (temporaryPassword) {
      const { error: cleanupError } = await adminClient.auth.admin.deleteUser(targetUserId);
      if (cleanupError) {
        console.error("Failed employee creation left an unlinked auth account.", cleanupError.message);
        return jsonResponse({
          error: `${recordError?.message || "Unable to create the employee profile and record."} Cleanup also failed: ${cleanupError.message}`
        }, 500);
      }
    }
    return jsonResponse({
      error: recordError?.message || "Unable to create the employee profile and record."
    }, 409);
  }

  return jsonResponse({
    success: true,
    employee: createdRecord.employee,
    profile: createdRecord.profile,
    temporary_password: temporaryPassword
  });
  })
};
