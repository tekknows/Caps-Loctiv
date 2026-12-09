import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function decodeBase64(value: string) {
  return Uint8Array.from(atob(value), (character) => character.charCodeAt(0));
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Device authentication is not configured on the server." }, 500);
  }

  const authorization = request.headers.get("Authorization");
  const accessToken = authorization?.replace(/^Bearer\s+/i, "");
  if (!accessToken) return jsonResponse({ error: "Sign in is required." }, 401);

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userResult, error: userError } = await userClient.auth.getUser(accessToken);
  if (userError || !userResult.user) return jsonResponse({ error: "Employee session is invalid." }, 401);

  let payload: { action?: string; installation_id?: string; challenge_id?: string; signature?: string };
  try {
    payload = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid request body." }, 400);
  }

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (payload.action === "challenge") {
    if (!payload.installation_id) return jsonResponse({ error: "Extension installation is required." }, 400);
    const { data, error } = await userClient.rpc("create_employee_device_challenge", {
      p_installation_id: payload.installation_id,
    });
    if (error) return jsonResponse({ error: error.message }, 403);
    return jsonResponse({ challenge: data });
  }

  if (payload.action !== "verify" || !payload.challenge_id || !payload.signature) {
    return jsonResponse({ error: "Unsupported device authentication request." }, 400);
  }

  const { data: challenge, error: challengeError } = await serviceClient.rpc(
    "get_employee_device_challenge_context",
    { p_challenge_id: payload.challenge_id },
  );
  if (challengeError || !challenge) {
    return jsonResponse({ error: "Device challenge expired or already used." }, 403);
  }
  if (challenge.profile_id !== userResult.user.id || !challenge.assignment_id) {
    return jsonResponse({ error: "This device is not authorized for your account." }, 403);
  }

  try {
    const publicKey = await crypto.subtle.importKey(
      "jwk",
      challenge.public_key,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
    const message = new TextEncoder().encode([
      "LOCTIV_DEVICE_CHALLENGE_V1",
      challenge.challenge_id,
      challenge.nonce,
      challenge.profile_id,
      challenge.device_id,
      challenge.installation_id,
      challenge.assignment_id,
    ].join("\n"));
    const isValid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      decodeBase64(payload.signature),
      message,
    );
    if (!isValid) return jsonResponse({ error: "This device is not authorized for your account." }, 403);
  } catch {
    return jsonResponse({ error: "Device signature could not be verified." }, 400);
  }

  const { data, error } = await serviceClient.rpc("complete_employee_device_challenge", {
    p_challenge_id: payload.challenge_id,
    p_signature_valid: true,
  });
  if (error) return jsonResponse({ error: error.message }, 403);
  return jsonResponse({ authorized: true, verified_at: data?.verified_at });
});
