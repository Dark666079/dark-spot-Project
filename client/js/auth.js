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
    showChat(data.user);
  } catch (error) {
    $("authError").textContent = errorText(error.message);
  }
}

async function configureRegistration() {
  try {
    const status = await api("/api/status");
    ownerSetupMode = Boolean(status.needsOwnerSetup);
    $("setupField").hidden = !ownerSetupMode;
    $("invitationField").hidden = ownerSetupMode;
    $("registrationHint").textContent = translations[language][ownerSetupMode ? "setupHint" : "inviteHint"];
    $("registerButton").disabled = ownerSetupMode && !status.ownerSetupAvailable;
    if (ownerSetupMode && !status.ownerSetupAvailable) {
      $("authError").textContent = translations[language].ownerSetupDisabled;
    }
  } catch (error) {
    $("authError").textContent = errorText(error.message);
  }
}

$("authForm").addEventListener("submit", (event) => {
  event.preventDefault();
  authenticate("login");
});
$("registerButton").addEventListener("click", () => authenticate("register"));
$("languageButton").addEventListener("click", () => setLanguage(language === "fa" ? "en" : "fa"));
$("logoutButton").addEventListener("click", async () => {
  try { await api("/api/logout", { method:"POST" }); } catch {}
  if (socket) socket.disconnect();
  currentUser = null;
  $("chatPanel").hidden = true;
  $("authPanel").hidden = false;
  $("password").value = "";
});
