const POLICY_CACHE_KEY = "loctivPolicyCache";
const DEVICE_AUTH_KEY = "loctivDeviceAuthorization";

async function readPolicyCache() {
  const result = await chrome.storage.local.get([POLICY_CACHE_KEY, DEVICE_AUTH_KEY]);
  return {
    policy: result[POLICY_CACHE_KEY] || null,
    authorization: result[DEVICE_AUTH_KEY] || null
  };
}

async function writePolicyCache(policy, authorization) {
  await chrome.storage.local.set({
    [POLICY_CACHE_KEY]: policy,
    [DEVICE_AUTH_KEY]: authorization
  });
}

