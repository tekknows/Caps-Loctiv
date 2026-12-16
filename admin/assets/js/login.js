(function () {
  const form = document.querySelector("#login-form");
  if (!form) return;

  const emailInput = form.querySelector("#email");
  const passwordInput = form.querySelector("#password");
  sessionStorage.removeItem("loctiv-demo-email");
  const rememberInput = form.querySelector("#remember-me");
  const message = document.querySelector("#login-message");
  const loginGuardMessage = sessionStorage.getItem("loctiv-login-guard-message");
  if (loginGuardMessage) {
    message.textContent = loginGuardMessage;
    sessionStorage.removeItem("loctiv-login-guard-message");
  }
  const passwordToggle = document.querySelector("#password-toggle");
  const themeToggle = document.querySelector("#theme-toggle");
  const demoAccess = document.querySelector(".demo-access");
  const storageConsent = window.LOCTIV_STORAGE_CONSENT;
  const rememberHelp = document.querySelector("#remember-me-help");

  function updateRememberMeAvailability() {
    const optionalStorageAllowed = storageConsent?.isAccepted() === true;
    rememberInput.disabled = !optionalStorageAllowed;
    if (!optionalStorageAllowed) rememberInput.checked = false;
    if (rememberHelp) rememberHelp.hidden = optionalStorageAllowed;
  }

  updateRememberMeAvailability();
  window.addEventListener("loctiv-storage-consent-change", updateRememberMeAvailability);

  if (window.LOCTIV_SUPABASE?.isConfigured()) {
    demoAccess.hidden = true;
  }

  const rememberedEmail = storageConsent?.isAccepted()
    ? localStorage.getItem("loctiv-remembered-email")
    : null;
  if (rememberedEmail) {
    emailInput.value = rememberedEmail;
    rememberInput.checked = true;
  }

  function updateThemeButton() {
    const dark = document.documentElement.dataset.theme === "dark";
    themeToggle.setAttribute("aria-label", dark ? "Switch to light mode" : "Switch to dark mode");
    themeToggle.title = dark ? "Switch to light mode" : "Switch to dark mode";
    themeToggle.querySelector(".login-moon-icon").hidden = !dark;
    themeToggle.querySelector(".login-sun-icon").hidden = dark;
  }

  async function verifyDemoEmployeePassword(email, password) {
    let hashes;
    try {
      hashes = JSON.parse(localStorage.getItem("loctiv-demo-employee-password-hashes") || "{}");
    } catch {
      throw new Error("Saved employee demo password data is invalid.");
    }

    const storedHash = hashes[email];
    if (!storedHash) return password === "Demo@2026!";
    if (!window.crypto?.subtle) {
      throw new Error("Secure password verification is unavailable in this browser.");
    }
    if (storedHash.algorithm !== "PBKDF2"
      || !Number.isInteger(storedHash.iterations)
      || storedHash.iterations < 100000
      || storedHash.iterations > 1000000
      || !/^[a-f\d]{32}$/i.test(storedHash.salt)
      || !/^[a-f\d]{64}$/i.test(storedHash.hash)) {
      throw new Error("Saved employee demo password data is invalid.");
    }

    const fromHex = (value) => new Uint8Array(value.match(/.{2}/g).map((part) => Number.parseInt(part, 16)));
    const keyMaterial = await window.crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const derivedBits = await window.crypto.subtle.deriveBits({
      name: "PBKDF2",
      hash: "SHA-256",
      salt: fromHex(storedHash.salt),
      iterations: storedHash.iterations
    }, keyMaterial, 256);
    const passwordHash = Array.from(new Uint8Array(derivedBits), (byte) => byte.toString(16).padStart(2, "0")).join("");
    return passwordHash === storedHash.hash;
  }

  async function verifyDemoAdminPassword(password) {
    let stored;
    try {
      stored = JSON.parse(localStorage.getItem("loctiv-demo-admin-password") || "null");
    } catch {
      throw new Error("Saved administrator demo password data is invalid.");
    }
    if (!stored) return password === "Demo@2026!";
    if (!window.crypto?.subtle
      || stored.algorithm !== "PBKDF2"
      || !Number.isInteger(stored.iterations)
      || !/^[a-f\d]{32}$/i.test(stored.salt)
      || !/^[a-f\d]{64}$/i.test(stored.hash)) {
      throw new Error("Saved administrator demo password data is invalid.");
    }
    const salt = new Uint8Array(stored.salt.match(/.{2}/g).map((part) => Number.parseInt(part, 16)));
    const keyMaterial = await window.crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const derivedBits = await window.crypto.subtle.deriveBits({
      name: "PBKDF2",
      hash: "SHA-256",
      salt,
      iterations: stored.iterations
    }, keyMaterial, 256);
    const passwordHash = Array.from(new Uint8Array(derivedBits), (byte) => byte.toString(16).padStart(2, "0")).join("");
    return passwordHash === stored.hash;
  }

  updateThemeButton();
  themeToggle.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    if (storageConsent?.isAccepted()) localStorage.setItem("loctiv-theme", next);
    updateThemeButton();
  });

  passwordToggle.addEventListener("click", () => {
    const reveal = passwordInput.type === "password";
    passwordInput.type = reveal ? "text" : "password";
    passwordToggle.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
    passwordToggle.title = reveal ? "Hide password" : "Show password";
    passwordToggle.setAttribute("aria-pressed", String(reveal));
  });

  form.addEventListener("input", () => {
    message.textContent = "";
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value;
    const supabaseConfigured = window.LOCTIV_SUPABASE?.isConfigured() === true;

    if (["employee@loctiv.demo", "employee2@loctiv.demo", "itstaff@loctiv.demo"].includes(email)) {
      try {
        if (await verifyDemoEmployeePassword(email, password)) {
          window.LOCTIV_SUPABASE?.clearSession();
          sessionStorage.setItem("loctiv-demo-session", email === "itstaff@loctiv.demo" ? "it_staff" : "employee");
          if (email === "itstaff@loctiv.demo") {
            localStorage.setItem("loctiv-profile", JSON.stringify({
              name: "Demo IT Staff",
              email: "itstaff@loctiv.demo",
              title: "IT Support Specialist",
              phone: "",
              role: "IT Staff"
            }));
          }
          sessionStorage.setItem("loctiv-demo-email", email);
          window.location.href = "/dashboard.html";
        } else {
          message.textContent = "The employee demo password is incorrect.";
        }
      } catch (error) {
        message.textContent = error.message || "Unable to verify the employee demo password.";
      }
      return;
    }

    if (email === "sys@admin.com" && await verifyDemoAdminPassword(password)) {
      if (rememberInput.checked && storageConsent?.isAccepted()) {
        localStorage.setItem("loctiv-remembered-email", email);
      } else {
        localStorage.removeItem("loctiv-remembered-email");
      }
      let existingProfile = null;
      try {
        existingProfile = JSON.parse(localStorage.getItem("loctiv-profile") || "null");
      } catch {
        existingProfile = null;
      }
      if (!existingProfile) {
        localStorage.setItem("loctiv-profile", JSON.stringify({
          name: "System Administrator",
          email: "sys@admin.com",
          title: "System Administrator",
          phone: "",
          role: "Administrator"
        }));
      }
      window.LOCTIV_SUPABASE?.clearSession();
      sessionStorage.setItem("loctiv-demo-session", "administrator");
      sessionStorage.setItem("loctiv-demo-email", email);
      sessionStorage.setItem("loctiv-show-update-log", "true");
      try {
        await window.LOCTIV_ACTIVITY_LOG.record("Signed in to the local demo", "Authentication");
        window.location.href = "/dashboard.html";
      } catch (error) {
        sessionStorage.removeItem("loctiv-demo-session");
        sessionStorage.removeItem("loctiv-demo-email");
        message.textContent = error.message || "Unable to record the demo sign-in.";
      }
      return;
    }

    if (supabaseConfigured) {
      const submitButton = form.querySelector('[type="submit"]');
      submitButton.disabled = true;
      message.textContent = "Signing in securely…";
      try {
        await window.LOCTIV_SUPABASE.signIn(email, password, rememberInput.checked);
        if (rememberInput.checked && storageConsent?.isAccepted()) {
          localStorage.setItem("loctiv-remembered-email", email);
        } else {
          localStorage.removeItem("loctiv-remembered-email");
        }
        sessionStorage.removeItem("loctiv-demo-session");
        sessionStorage.removeItem("loctiv-demo-email");
        sessionStorage.setItem("loctiv-show-update-log", "true");
        window.location.href = "/dashboard.html";
      } catch (error) {
        const errorMessage = error.message || "Unable to sign in. Check your credentials and Supabase configuration.";
        message.textContent = /invalid login credentials/i.test(errorMessage)
          ? `${errorMessage}. If you recently changed your email, confirm the change using the link sent to your new address. Until confirmed, sign in with your previous email.`
          : errorMessage;
      } finally {
        submitButton.disabled = false;
      }
      return;
    }

    message.textContent = "The email or password is incorrect. Try the local demo credentials below.";
  });
})();
