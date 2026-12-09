const LIVE_POLICY_CACHE_KEY = "loctivLivePolicyCache";
const DEMO_POLICY_CACHE_KEY = "loctivDemoPolicyCache";
const DEVICE_AUTH_KEY = "loctivDeviceAuthorization";

async function readPolicyCache(mode) {
  const cacheKey = mode === "demo" ? DEMO_POLICY_CACHE_KEY : LIVE_POLICY_CACHE_KEY;
  const result = await chrome.storage.local.get([cacheKey, DEVICE_AUTH_KEY]);
  return {
    policy: result[cacheKey] || null,
    authorization: result[DEVICE_AUTH_KEY] || null
  };
}

async function writePolicyCache(mode, policy, authorization) {
  const cacheKey = mode === "demo" ? DEMO_POLICY_CACHE_KEY : LIVE_POLICY_CACHE_KEY;
  await chrome.storage.local.set({
    [cacheKey]: policy,
    [DEVICE_AUTH_KEY]: authorization
  });
}

