function updateRecoveryFields() {
  const isUsername = $("recoveryType").value === "username";
  $("recoveryNewUsernameField").hidden = !isUsername;
  $("recoveryNewUsername").required = isUsername;
  $("recoveryNewPasswordField").hidden = isUsername;
  $("recoveryNewPassword").required = !isUsername;
}
$("recoveryType").addEventListener("change", updateRecoveryFields);
updateRecoveryFields();

$("recoveryRequestForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const type = $("recoveryType").value;
  const payload = { username: $("recoveryUsername").value.trim(), type };
  if (type === "username") payload.newUsername = $("recoveryNewUsername").value.trim();
  else payload.newPassword = $("recoveryNewPassword").value;
  $("recoveryRequestStatus").textContent = "";
  try {
    await api("/api/account-recovery-requests", { method:"POST", body:JSON.stringify(payload) });
    $("recoveryRequestStatus").textContent = translations[language].recoveryRequestSent;
    $("recoveryRequestForm").reset();
    updateRecoveryFields();
  } catch (error) {
    $("recoveryRequestStatus").textContent = errorText(error.message);
  }
});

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
    const shareUrl = new URL("/", window.location.origin);
    shareUrl.searchParams.set("invite", invitation.code);
    const link = $("invitationShareLink");
    link.href = shareUrl.toString();
    link.textContent = shareUrl.toString();
    link.hidden = false;
    $("copyInvitationLinkButton").hidden = false;
    $("copyInvitationLinkButton").onclick = async () => {
      try {
        await navigator.clipboard.writeText(shareUrl.toString());
        $("newInvitationCode").textContent = translations[language].invitationLinkCopied;
      } catch {
        $("newInvitationCode").textContent = shareUrl.toString();
      }
    };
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
      label.textContent = r.username + " · " + (r.type === "username" ? translations[language].changeUsername + " → " + r.proposedUsername : translations[language].changePassword);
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


async function loadOwnerUsers() {
  const root = $("adminUsers");
  try {
    const { users } = await api("/api/users");
    root.replaceChildren();
    users.forEach((user) => {
      const item = document.createElement("div");
      item.className = "request-item";
      const label = document.createElement("span");
      const roleLabel = translations[language][user.role === "owner" ? "roleOwner" : user.role === "admin" ? "roleAdmin" : "roleMember"];
      label.textContent = user.username + " · " + roleLabel + (user.suspendedAt ? " · " + translations[language].accountSuspended : "");
      item.append(label);

      if (currentUser.role === "owner" && user.role !== "owner") {
        const role = document.createElement("select");
        role.setAttribute("aria-label", translations[language].changeRole);
        ["member", "admin"].forEach((value) => {
          const option = document.createElement("option");
          option.value = value;
          option.textContent = translations[language][value === "admin" ? "roleAdmin" : "roleMember"];
          role.append(option);
        });
        role.value = user.role;
        role.addEventListener("change", async () => {
          try {
            await api("/api/users/" + user.id + "/role", { method:"PATCH", body:JSON.stringify({ role:role.value }) });
            await loadOwnerUsers();
          } catch (error) {
            $("memberCreateStatus").textContent = errorText(error.message);
            await loadOwnerUsers();
          }
        });
        item.append(role);
      }

      if (user.role !== "owner") {
        const suspend = document.createElement("button");
        suspend.className = "quiet-button";
        suspend.textContent = user.suspendedAt ? translations[language].restoreMember : translations[language].suspendMember;
        suspend.addEventListener("click", async () => {
          try {
            const suspended = !user.suspendedAt;
            const confirmKey = suspended ? "confirmSuspendMember" : "confirmRestoreMember";
            if (!window.confirm(translations[language][confirmKey])) return;
            await api("/api/users/" + user.id + "/suspension", { method:"PATCH", body:JSON.stringify({ suspended }) });
            $("memberCreateStatus").textContent = translations[language][suspended ? "memberSuspended" : "memberRestored"];
            await loadOwnerUsers();
          } catch (error) {
            $("memberCreateStatus").textContent = errorText(error.message);
          }
        });
        item.append(suspend);
      }
      root.append(item);
    });
    if (!users.length) root.textContent = "—";
  } catch (error) {
    root.textContent = errorText(error.message);
  }
}

$("createMemberForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  $("memberCreateStatus").textContent = "";
  try {
    await api("/api/users", {
      method:"POST",
      body:JSON.stringify({
        username:$("memberUsername").value.trim(),
        password:$("memberPassword").value
      })
    });
    $("memberCreateStatus").textContent = translations[language].memberCreated;
    $("createMemberForm").reset();
    await loadOwnerUsers();
  } catch (error) {
    $("memberCreateStatus").textContent = errorText(error.message);
  }
});
