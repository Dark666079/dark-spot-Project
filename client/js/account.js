$("changeType").addEventListener("change", () => {
  const isUsername = $("changeType").value === "username";
  $("newUsername").disabled = !isUsername; $("newUsername").required = isUsername;
  $("newPassword").disabled = isUsername; $("newPassword").required = !isUsername;
});
$("changeType").dispatchEvent(new Event("change"));
$("accountChangeForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const type = $("changeType").value;
  const payload = { type, currentPassword:$("currentPassword").value };
  if (type === "username") payload.newUsername = $("newUsername").value.trim();
  else payload.newPassword = $("newPassword").value;
  try {
    await api("/api/account-change-requests", { method:"POST", body:JSON.stringify(payload) });
    $("changeStatus").textContent = translations[language].requestSent;
    $("accountChangeForm").reset(); $("changeType").dispatchEvent(new Event("change"));
  } catch (error) {
    $("changeStatus").textContent = error.message === "REQUEST_ALREADY_PENDING" ? translations[language].requestPending : errorText(error.message);
  }
});
async function loadOwnerInvitations() {
  try {
    const { invitations } = await api("/api/invitations");
    const root = $("ownerInvitations");
    root.replaceChildren();
    invitations.forEach((invitation) => {
      const item = document.createElement("div");
      item.className = "request-item";
      const label = document.createElement("span");
      const statusKey = invitation.status === "active" ? "invitationActive" :
        invitation.status === "used" ? "invitationUsed" :
        invitation.status === "expired" ? "invitationExpired" : "invitationRevoked";
      label.textContent = "#" + invitation.id + " · " + translations[language][statusKey] +
        " · " + new Date(invitation.expiresAt).toLocaleString(language === "fa" ? "fa-IR" : "en");
      item.append(label);
      if (invitation.status === "active") {
        const revoke = document.createElement("button");
        revoke.className = "quiet-button";
        revoke.textContent = translations[language].revokeInvitation;
        revoke.addEventListener("click", async () => {
          try {
            await api("/api/invitations/" + invitation.id, { method:"DELETE" });
            await loadOwnerInvitations();
          } catch (error) { $("newInvitationCode").textContent = errorText(error.message); }
        });
        item.append(revoke);
      }
      root.append(item);
    });
    if (!invitations.length) root.textContent = "—";
  } catch (error) { console.error(error); }
}

$("createInvitationButton").addEventListener("click", async () => {
  $("newInvitationCode").textContent = "";
  try {
    const { invitation } = await api("/api/invitations", { method:"POST", body:JSON.stringify({}) });
    $("newInvitationCode").textContent = translations[language].invitationCreated + " " + invitation.code;
    await loadOwnerInvitations();
  } catch (error) {
    $("newInvitationCode").textContent = errorText(error.message);
  }
});

async function loadOwnerRequests() {
  try {
    const { requests } = await api("/api/account-change-requests");
    const root = $("ownerRequests"); root.replaceChildren();
    requests.forEach((r) => {
      const item = document.createElement("div"); item.className = "request-item";
      const label = document.createElement("span");
      label.textContent = r.username + " · " + (r.type === "username" ? "Username → " + r.proposedUsername : "Password change");
      const yes = document.createElement("button"); yes.className = "primary"; yes.textContent = translations[language].approve;
      yes.addEventListener("click", () => decideRequest(r.id, "approve"));
      const no = document.createElement("button"); no.className = "quiet-button"; no.textContent = translations[language].reject;
      no.addEventListener("click", () => decideRequest(r.id, "reject"));
      item.append(label, yes, no); root.append(item);
    });
    if (!requests.length) root.textContent = "—";
  } catch (e) { console.error(e); }
}
async function decideRequest(id, decision) {
  try { await api("/api/account-change-requests/" + id, { method:"PATCH", body:JSON.stringify({ decision }) }); await loadOwnerRequests(); }
  catch (e) { console.error(e); }
}
