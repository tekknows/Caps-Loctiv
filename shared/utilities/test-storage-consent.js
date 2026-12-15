const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

class MemoryStorage {
  constructor(initial = {}) {
    this.values = new Map(Object.entries(initial));
    this.failWrites = false;
  }

  getItem(key) {
    return this.values.has(key) ? this.values.get(key) : null;
  }

  setItem(key, value) {
    if (this.failWrites) throw new Error("storage unavailable");
    this.values.set(key, String(value));
  }

  removeItem(key) {
    this.values.delete(key);
  }
}

function createButton() {
  const handlers = new Map();
  return {
    addEventListener(type, handler) {
      handlers.set(type, handler);
    },
    click() {
      handlers.get("click")();
    },
    focus() {}
  };
}

const localStorage = new MemoryStorage({
  "loctiv-theme": "light",
  "loctiv-remembered-email": "admin@example.com",
  "loctiv-sidebar-collapsed": "true",
  "loctiv-supabase-session": "{\"access_token\":\"session\"}"
});
const sessionStorage = new MemoryStorage();
const acceptButton = createButton();
const rejectButton = createButton();
const manageButton = createButton();
const status = { hidden: true, textContent: "" };
const banner = {
  hidden: true,
  className: "",
  innerHTML: "",
  setAttribute() {},
  querySelector(selector) {
    if (selector === "[data-storage-accept]") return acceptButton;
    if (selector === "[data-storage-reject]") return rejectButton;
    if (selector === ".storage-consent-status") return status;
    return null;
  },
  addEventListener() {}
};
const dispatchedEvents = [];
const document = {
  body: {
    appendChild(element) {
      assert.equal(element, banner);
    }
  },
  createElement(tag) {
    assert.equal(tag, "section");
    return banner;
  },
  querySelectorAll(selector) {
    assert.equal(selector, "[data-storage-preferences]");
    return [manageButton];
  }
};
const window = {
  dispatchEvent(event) {
    dispatchedEvents.push(event);
  }
};

const context = {
  CustomEvent: class CustomEvent {
    constructor(type, options) {
      this.type = type;
      this.detail = options.detail;
    }
  },
  document,
  localStorage,
  sessionStorage,
  window
};
const source = fs.readFileSync(
  path.join(__dirname, "..", "..", "admin", "assets", "js", "storage-consent.js"),
  "utf8"
);
vm.runInNewContext(source, context);

assert.equal(context.window.LOCTIV_STORAGE_CONSENT.isAccepted(), false);
assert.equal(banner.hidden, false);

rejectButton.click();
assert.equal(localStorage.getItem("loctiv-browser-storage-consent"), "rejected");
assert.equal(localStorage.getItem("loctiv-theme"), null);
assert.equal(localStorage.getItem("loctiv-remembered-email"), null);
assert.equal(localStorage.getItem("loctiv-sidebar-collapsed"), null);
assert.equal(localStorage.getItem("loctiv-supabase-session"), null);
assert.equal(sessionStorage.getItem("loctiv-supabase-session"), "{\"access_token\":\"session\"}");
assert.equal(banner.hidden, true);

manageButton.click();
assert.equal(banner.hidden, false);
acceptButton.click();
assert.equal(context.window.LOCTIV_STORAGE_CONSENT.isAccepted(), true);
assert.equal(localStorage.getItem("loctiv-browser-storage-consent"), "accepted");
assert.equal(banner.hidden, true);
assert.deepEqual(dispatchedEvents.map((event) => event.detail.preference), ["rejected", "accepted"]);

localStorage.setItem("loctiv-supabase-session", "{\"access_token\":\"persistent\"}");
sessionStorage.failWrites = true;
manageButton.click();
rejectButton.click();
assert.equal(localStorage.getItem("loctiv-browser-storage-consent"), "accepted");
assert.equal(banner.hidden, false);
assert.match(status.textContent, /storage unavailable/);

sessionStorage.failWrites = false;
rejectButton.click();
assert.equal(localStorage.getItem("loctiv-browser-storage-consent"), "rejected");
assert.equal(localStorage.getItem("loctiv-supabase-session"), null);

const authSession = { access_token: "persistent-session", user: { id: "employee-id" } };
const authLocalStorage = new MemoryStorage({
  "loctiv-supabase-session": JSON.stringify(authSession)
});
const authSessionStorage = new MemoryStorage();
const supabaseWindow = {
  LOCTIV_CONFIG: {
    supabaseUrl: "https://example.supabase.co",
    supabaseAnonKey: "publishable"
  },
  LOCTIV_STORAGE_CONSENT: {
    isAccepted: () => false
  }
};
const supabaseSource = fs.readFileSync(
  path.join(__dirname, "..", "..", "admin", "assets", "js", "supabase-client.js"),
  "utf8"
);
vm.runInNewContext(supabaseSource, {
  Date,
  URL,
  fetch() {
    throw new Error("Network access is not expected in this test.");
  },
  localStorage: authLocalStorage,
  sessionStorage: authSessionStorage,
  window: supabaseWindow
});
assert.equal(supabaseWindow.LOCTIV_SUPABASE.storedSession(), null);
supabaseWindow.LOCTIV_STORAGE_CONSENT.isAccepted = () => true;
assert.deepEqual(
  JSON.parse(JSON.stringify(supabaseWindow.LOCTIV_SUPABASE.storedSession())),
  authSession
);

console.log("Browser storage consent tests passed.");
