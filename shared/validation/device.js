function isValidDeviceId(value) {
  return typeof value === "string"
    && value.length >= 16
    && value.length <= 128
    && /^[A-Za-z0-9_-]+$/.test(value);
}

if (typeof module !== "undefined") {
  module.exports = { isValidDeviceId };
}
