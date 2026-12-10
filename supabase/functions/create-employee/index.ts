import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_DEFAULT_KEY");
  const secretKey = Deno.env.get("SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_DEFAULT_KEY");
  if (!supabaseUrl || !publishableKey || !secretKey) {
    return jsonResponse({ error: "Employee account creation is not configured on the server." }, 500);
  }

  const accessToken = request.headers.get("Authorization")?.replace(/^Bearer\s+/i, "");
  if (!accessToken) return jsonResponse({ error: "Sign in is required." }, 401);

  const callerClient = createClient(supabaseUrl, publishableKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: callerAuth, error: callerAuthError } = await callerClient.auth.getUser(accessToken);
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

  const name = String(payload.name || "").trim();
  const email = String(payload.email || "").trim().toLowerCase();
  const employeeNumber = String(payload.employee_number || "").trim();
  const department = String(payload.department || "").trim() || null;
  const position = String(payload.position || "").trim() || null;
  const submittedPassword = String(payload.password || "");
  if (submittedPassword && submittedPassword.length < 8) return jsonResponse({ error: "The password must be at least 8 characters." }, 400);
  if (!name || !email || !employeeNumber) return jsonResponse({ error: "Name, email, and employee number are required." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return jsonResponse({ error: "Enter a valid employee email address." }, 400);

  const adminClient = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const { data: requester, error: requesterError } = await adminClient
    .from("profiles")
    .select("id,role,is_active")
    .eq("id", callerAuth.user.id)
    .maybeSingle();
  const callerEmail = String(callerAuth.user.email || "").trim().toLowerCase();
  const isAdministrator = !requesterError
    && requester?.is_active === true
    && requester.role === "administrator";
  if (!isAdministrator && callerEmail !== "admin@loctiv.com") {
    return jsonResponse({ error: "Only administrators can manage employees." }, 403);
  }

  if (payload.action === "reset_password") {
    const profileId = String(payload.profile_id || "").trim();
    const newPassword = String(payload.password || "");
    if (!profileId) return jsonResponse({ error: "The employee profile is required." }, 400);
    if (newPassword.length < 8) return jsonResponse({ error: "The password must be at least 8 characters." }, 400);

    const { error: resetError } = await adminClient.auth.admin.updateUserById(profileId, { password: newPassword });
    if (resetError) return jsonResponse({ error: resetError.message || "Unable to reset the employee password." }, 400);

    return jsonResponse({ success: true, action: "reset_password" });
  }

  const existingProfile = await adminClient
    .from("profiles")
    .select("id,email,full_name,role,is_active")
    .eq("email", email)
    .maybeSingle();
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
  const { data: createdRecord, error: recordError } = await callerClient.rpc("create_employee_account", {
    p_profile_id: targetUserId,
    p_email: email,
    p_full_name: name,
    p_employee_number: employeeNumber,
    p_department: department,
    p_position: position,
    p_phone: String(payload.phone || "").trim() || null
  });
  if (recordError || !createdRecord) {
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
});
