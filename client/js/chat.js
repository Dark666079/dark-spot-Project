function showChat(user) {
  currentUser = user;
  $("authPanel").hidden = true;
  $("chatPanel").hidden = false;
  $("currentUser").textContent = user.username + " · " + user.role;
  $("ownerRequestsPanel").hidden = user.role !== "owner";
  $("ownerInvitationsPanel").hidden = user.role !== "owner";
  $("adminUsersPanel").hidden = !["owner", "admin"].includes(user.role);
  if (user.role === "owner") { loadOwnerRequests(); loadOwnerInvitations(); }
  if (["owner", "admin"].includes(user.role)) loadOwnerUsers();
  loadMessages();
  loadMembers();
  connectSocket();
}
function renderMembers(members, onlineIds = []) {
  const root = $("memberDirectory");
  if (!root) return;
  root.replaceChildren();
  const online = new Set(onlineIds);
  members.forEach((member) => {
    const row = document.createElement("div"); row.className = "member-row";
    const avatar = document.createElement("span"); avatar.className = "member-avatar";
    avatar.textContent = member.username.slice(0, 1).toUpperCase();
    const info = document.createElement("span"); info.className = "member-info";
    const name = document.createElement("strong"); name.textContent = member.username;
    const role = document.createElement("small");
    role.textContent = member.role === "owner" ? (language === "fa" ? "مالک" : "Owner") : member.role === "admin" ? (language === "fa" ? "مدیر" : "Admin") : (language === "fa" ? "عضو" : "Member");
    if (member.role === "owner") role.textContent += " ♛";
    info.append(name, role);
    const status = document.createElement("i"); status.className = "member-online" + (online.has(member.id) ? "" : " member-offline");
    status.title = online.has(member.id) ? (language === "fa" ? "آنلاین" : "Online") : (language === "fa" ? "آفلاین" : "Offline");
    row.append(avatar, info, status); root.append(row);
  });
  $("memberCount").textContent = String(members.length);
  $("onlineCount").textContent = online.size + " / 6";
}
async function loadMembers() {
  try {
    const { members, onlineIds } = await api("/api/members");
    renderMembers(members, onlineIds);
  } catch (error) { console.warn("Could not load members", error); }
}
function addMessage(message, beforeNode = null) {
  const node = document.createElement("article");
  node.className = "message" + (currentUser && message.userId === currentUser.id ? " mine" : "");
  node.dataset.messageId = message.id;
  const name = document.createElement("strong"); name.textContent = message.username;
  const body = document.createElement("p"); body.textContent = message.body;
  const time = document.createElement("time");
  const storedTimestamp = String(message.createdAt).replace(" ", "T");
  const isoTimestamp = storedTimestamp.endsWith("Z") ? storedTimestamp : storedTimestamp + "Z";
  time.textContent = new Date(isoTimestamp).toLocaleString(language === "fa" ? "fa-IR" : "en");
  node.append(name, body, time);
  if (message.editedAt) { const edited = document.createElement("small"); edited.className = "message-edited"; edited.textContent = translations[language].edited; node.append(edited); }
  const actions = document.createElement("div"); actions.className = "message-actions";
  if (currentUser && message.userId === currentUser.id) {
    const edit = document.createElement("button"); edit.type = "button"; edit.className = "quiet-button"; edit.textContent = translations[language].editMessage;
    edit.addEventListener("click", async () => { const nextBody = window.prompt(translations[language].editPrompt, message.body); if (nextBody === null) return; try { await api("/api/messages/" + message.id, { method:"PATCH", body:JSON.stringify({ body:nextBody }) }); } catch (error) { window.alert(errorText(error.message)); } });
    actions.append(edit);
  }
  if (currentUser && ["owner","admin"].includes(currentUser.role)) {
    const remove = document.createElement("button"); remove.type = "button"; remove.className = "quiet-button danger-button"; remove.textContent = translations[language].deleteMessage;
    remove.addEventListener("click", async () => { if (!window.confirm(translations[language].confirmDelete)) return; try { await api("/api/messages/" + message.id, { method:"DELETE" }); } catch (error) { window.alert(errorText(error.message)); } });
    actions.append(remove);
  }
  if (actions.childElementCount) node.append(actions);
  if (beforeNode) $("messages").insertBefore(node, beforeNode); else $("messages").append(node);
  $("messages").scrollTop = $("messages").scrollHeight;
  $("lastMessagePreview").textContent = message.body;
}
function updateMessage(message) { const oldNode = $("messages").querySelector('[data-message-id="' + message.id + '"]'); if (!oldNode) return addMessage(message); addMessage(message, oldNode); oldNode.remove(); }
function deleteMessage(messageId) { const node = $("messages").querySelector('[data-message-id="' + messageId + '"]'); if (node) node.remove(); }
async function loadMessages() {
  try { const { messages } = await api("/api/messages"); $("messages").replaceChildren(); messages.forEach(addMessage); }
  catch (error) { console.error(error); }
}
