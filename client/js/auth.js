function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "register";
  $("invitationField").hidden = !registering || ownerSetupMode;
  $("setupField").hidden = !registering || !ownerSetupMode;
  showAuthStep("login");
  $("authError").textContent = "";
  $("loginButton").setAttribute("aria-label", registering ? "بازگشت به ورود" : "ورود");
  $("registerButton").setAttribute("aria-label", registering ? "ساخت حساب" : "نمایش فرم ساخت حساب");
  if (registering) $(ownerSetupMode ? "setupToken" : "invitationCode").focus();
}

function showAuthStep(step) {
  $("authForm").hidden = step !== "login";
  $("registrationHint").hidden = step !== "login";
  $("twoFactorChallenge").hidden = step !== "challenge";
  $("twoFactorSetup").hidden = step !== "setup";
  $("twoFactorRecovery").hidden = step !== "recovery";
  $("authError").textContent = "";
}

async function beginTwoFactorSetup() {
  showAuthStep("setup");
  try {
    const data = await api("/api/2fa/setup", { method:"POST", body:JSON.stringify({}) });
    $("twoFactorSecret").textContent = data.secret;
    $("twoFactorSetupCode").value = "";
    $("twoFactorSetupCode").focus();
  } catch (error) {
    $("authError").textContent = errorText(error.message);
    showAuthStep("login");
  }
}

async function authenticate(mode) {
  $("authError").textContent = "";
  const username = $("username").value.trim();
  const password = $("password").value;
  try {
    const payload = { username, password };
    let endpoint = "/api/login";
    if (mode === "register") {
      if (ownerSetupMode) {
        endpoint = "/api/setup";
        payload.setupToken = $("setupToken").value;
      } else {
        endpoint = "/api/register";
        payload.invitationCode = $("invitationCode").value.trim();
      }
    }
    const data = await api(endpoint, { method:"POST", body:JSON.stringify(payload) });
    if (data.requiresTwoFactor) {
      showAuthStep("challenge");
      $("twoFactorLoginCode").value = "";
      $("twoFactorLoginCode").focus();
    } else if (data.requiresTwoFactorSetup) {
      await beginTwoFactorSetup();
    } else {
      showChat(data.user);
    }
  } catch (error) {
    $("authError").textContent = errorText(error.message);
  }
}

$("twoFactorBackButton").addEventListener("click", () => { showAuthStep("login"); $("twoFactorLoginCode").value = ""; });

$("twoFactorChallengeForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const data = await api("/api/login/verify", {
      method:"POST",
      body:JSON.stringify({ code:$("twoFactorLoginCode").value.trim() })
    });
    showChat(data.user);
  } catch (error) {
    $("authError").textContent = errorText(error.message);
  }
});

$("twoFactorSetupForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    const data = await api("/api/2fa/confirm", {
      method:"POST",
      body:JSON.stringify({ code:$("twoFactorSetupCode").value.trim() })
    });
    $("twoFactorRecoveryCodes").textContent = data.recoveryCodes.join("\\n");
    showAuthStep("recovery");
  } catch (error) {
    $("authError").textContent = errorText(error.message);
  }
});

$("finishTwoFactorButton").addEventListener("click", async () => {
  try {
    const { user } = await api("/api/me");
    showChat(user);
  } catch (error) {
    $("authError").textContent = errorText(error.message);
  }
});

async function configureRegistration() {
  try {
    const status = await api("/api/status");
    ownerSetupMode = Boolean(status.needsOwnerSetup);
    $("setupField").hidden = true;
    $("invitationField").hidden = true;
    $("registrationHint").textContent = translations[language][ownerSetupMode ? "setupHint" : "inviteHint"];
    $("registerButton").disabled = ownerSetupMode && !status.ownerSetupAvailable;
    setAuthMode("login");
    if (ownerSetupMode && !status.ownerSetupAvailable) {
      $("authError").textContent = translations[language].ownerSetupDisabled;
    }
  } catch (error) {
    $("authError").textContent = errorText(error.message);
  }
}

$("authForm").addEventListener("submit", (event) => {
  event.preventDefault();
  authenticate(authMode);
});
$("loginButton").addEventListener("click", () => {
  if (authMode === "register") setAuthMode("login");
  else authenticate("login");
});
$("registerButton").addEventListener("click", () => {
  if (authMode === "register") authenticate("register");
  else setAuthMode("register");
});
$("languageButton").addEventListener("click", () => setLanguage(language === "fa" ? "en" : "fa"));
$("logoutButton").addEventListener("click", async () => {
  try { await api("/api/logout", { method:"POST" }); } catch {}
  if (socket) socket.disconnect();
  currentUser = null;
  $("chatPanel").hidden = true;
  $("authPanel").hidden = false;
  showAuthStep("login");
  $("password").value = "";
  setAuthMode("login");
});
