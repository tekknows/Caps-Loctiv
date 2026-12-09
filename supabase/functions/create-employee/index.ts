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
    name?: string;
    email?: string;
    employee_number?: string;
    department?: string;
    position?: string;
    phone?: string;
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
    return jsonResponse({ error: "Only administrators can create employees." }, 403);
  }

  const temporaryPassword = crypto.randomUUID().replaceAll("-", "") + "Loctiv!26";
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

  const profileUpsert = await adminClient.from("profiles").upsert({
    id: createdAuth.user.id,
    email,
    full_name: name,
    role: "employee",
    is_active: true
  }, { onConflict: "id" }).select("id").single();
  if (profileUpsert.error) {
    await adminClient.auth.admin.deleteUser(createdAuth.user.id);
    return jsonResponse({ error: "Unable to create the employee profile." }, 500);
  }

  const employeeUpsert = await adminClient.from("employees").upsert({
    profile_id: createdAuth.user.id,
    employee_number: employeeNumber,
    department,
    position,
    status: "active"
  }, { onConflict: "profile_id" }).select("id,employee_number,department,position,status,profile_id").single();
  if (employeeUpsert.error) {
    await adminClient.from("profiles").delete().eq("id", createdAuth.user.id);
    await adminClient.auth.admin.deleteUser(createdAuth.user.id);
    return jsonResponse({ error: employeeUpsert.error.message.includes("employee_number")
      ? "This employee number is already in use."
      : "Unable to create the employee record." }, 409);
  }

  await adminClient.from("audit_logs").insert({
    actor_profile_id: callerAuth.user.id,
    action: "CREATE",
    entity_type: "employees",
    entity_id: employeeUpsert.data.id,
    metadata: { employee_name: name, employee_email: email, employee_number: employeeNumber, initiated_by: callerAuth.user.id }
  });

  return jsonResponse({
    success: true,
    employee: employeeUpsert.data,
    profile: profileUpsert.data,
    temporary_password: temporaryPassword
  });
});
