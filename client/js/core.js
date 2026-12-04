function setLanguage(next) {
  language = next;
  document.documentElement.lang = next;
  document.documentElement.dir = next === "fa" ? "rtl" : "ltr";
  document.body.dir = document.documentElement.dir;
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = translations[next][node.dataset.i18n];
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    node.placeholder = translations[next][node.dataset.i18nPlaceholder];
  });
  $("languageButton").textContent = next === "fa" ? "English" : "فارسی";
  if ($("registrationHint")) $("registrationHint").textContent = translations[next][ownerSetupMode ? "setupHint" : "inviteHint"];
  if ($("joinCallButton")) updateCallControls();
  if (typeof setChatConnectionState === "function") setChatConnectionState(socket?.connected ? "online" : navigator.onLine ? "reconnecting" : "offline");
  if (currentUser && $("chatPanel") && !$("chatPanel").hidden) loadMessages();
}

function errorText(code) {
  const map = { INVALID_CREDENTIALS:"invalid", USERNAME_TAKEN:"taken", USER_LIMIT:"limit", PASSWORD_RULES:"passwordRules", USERNAME_RULES:"usernameRules", CURRENT_PASSWORD_INVALID:"currentPasswordInvalid", REQUEST_ALREADY_PENDING:"requestPending", SAME_USERNAME:"sameUsername", INVITATION_INVALID:"invitationInvalid", INVALID_SETUP_TOKEN:"setupInvalid", OWNER_SETUP_DISABLED:"ownerSetupDisabled", INVITATION_CAPACITY_REACHED:"invitationCapacity", MESSAGE_RULES:"messageRules", LOGIN_RATE_LIMITED:"loginRateLimited", SETUP_RATE_LIMITED:"setupRateLimited", REGISTRATION_RATE_LIMITED:"registrationRateLimited", ACCOUNT_CHANGE_RATE_LIMITED:"accountChangeRateLimited", ACCOUNT_RECOVERY_RATE_LIMITED:"accountRecoveryRateLimited", CROSS_SITE_REQUEST_BLOCKED:"crossSiteBlocked", ACCOUNT_SUSPENDED:"accountSuspended", CANNOT_SUSPEND_SELF:"cannotSuspendSelf", CANNOT_SUSPEND_ROLE:"cannotSuspendRole", INVALID_SUSPENSION_STATE:"invalidSuspensionState", MEMBER_MANAGEMENT_RATE_LIMITED:"memberManagementRateLimited" };
  return translations[language][map[code] || "network"];
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type":"application/json", ...(options.headers || {}) },
    credentials: "same-origin"
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "NETWORK");
  return data;
}
