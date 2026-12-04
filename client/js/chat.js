function showChat(user) {
  currentUser = user;
  initializeChatOutbox();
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
  if (typeof loadProfile === "function") loadProfile();
  connectSocket();
}
let cachedMembers = [];
let cachedOnlineIds = [];
function renderMembersFromMediaState() { renderMembers(cachedMembers, cachedOnlineIds); }
function renderMembers(members, onlineIds = []) {
  cachedMembers = members; cachedOnlineIds = onlineIds;
  const root = $("memberDirectory");
  if (!root) return;
  root.replaceChildren();
  const online = new Set(onlineIds);
  members.forEach((member) => {
    const row = document.createElement("div"); row.className = "member-row"; row.dataset.memberId = member.id;
    const avatar = document.createElement("span"); avatar.className = "member-avatar";
    applyAvatar(avatar, member.avatarPreset || "shadow", member.avatarUrl, member.username);
    const info = document.createElement("span"); info.className = "member-info";
    const name = document.createElement("strong"); name.textContent = member.username;
    const role = document.createElement("small");
    role.textContent = member.role === "owner" ? (language === "fa" ? "مالک" : "Owner") : member.role === "admin" ? (language === "fa" ? "مدیر" : "Admin") : (language === "fa" ? "عضو" : "Member");
    if (member.role === "owner") role.textContent += " ♛";
    info.append(name, role);
    const status = document.createElement("i"); status.className = "member-online" + (online.has(member.id) ? "" : " member-offline");
    status.title = online.has(member.id) ? (language === "fa" ? "آنلاین" : "Online") : (language === "fa" ? "آفلاین" : "Offline");
    const media = document.createElement("span"); media.className = "member-media-status";
    const mediaState = memberMediaStates.get(member.id);
    const inCall = mediaState?.inCall === true;
    const mic = document.createElement("span"); mic.className = "member-media-icon " + (inCall && mediaState.audioEnabled ? "is-on" : "is-off");
    mic.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"></rect><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5V22m-4 0h8"></path>' + (inCall && mediaState.audioEnabled ? '' : '<path d="m3 3 18 18"></path>') + '</svg>';
    mic.title = inCall ? (mediaState.audioEnabled ? (language === "fa" ? "میکروفون روشن" : "Microphone on") : (language === "fa" ? "میکروفون خاموش" : "Microphone off")) : (language === "fa" ? "خارج از تماس" : "Not in call");
    mic.setAttribute("aria-label", mic.title);
    const cam = document.createElement("span"); cam.className = "member-media-icon " + (inCall && mediaState.videoEnabled ? "is-on" : "is-off");
    cam.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"></rect><path d="m16 10 5-3v10l-5-3z"></path>' + (inCall && mediaState.videoEnabled ? '' : '<path d="m3 3 18 18"></path>') + '</svg>';
    cam.title = inCall ? (mediaState.videoEnabled ? (language === "fa" ? "دوربین روشن" : "Camera on") : (language === "fa" ? "دوربین خاموش" : "Camera off")) : (language === "fa" ? "خارج از تماس" : "Not in call");
    cam.setAttribute("aria-label", cam.title);
    media.append(mic, cam);
    row.append(avatar, info, media, status); root.append(row);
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
  if (message.body) { const body = document.createElement("p"); body.textContent = message.body; node.append(name, body); } else node.append(name);
  if (message.mediaUrl && message.mediaMime) {
    let media;
    if (message.mediaMime.startsWith("image/")) {
      media = document.createElement("img"); media.src = message.mediaUrl; media.alt = message.mediaName || "Shared image"; media.loading = "lazy";
    } else if (message.mediaMime.startsWith("video/")) {
      media = document.createElement("video"); media.src = message.mediaUrl; media.controls = true; media.preload = "metadata";
    } else if (message.mediaMime.startsWith("audio/")) {
      media = document.createElement("audio"); media.src = message.mediaUrl; media.controls = true; media.preload = "metadata";
    }
    if (media) { media.className = "message-media"; node.append(media); }
    const filename = document.createElement("small"); filename.className = "message-media-name"; filename.textContent = message.mediaName || "Media"; node.append(filename);
  }
  const time = document.createElement("time");
  const storedTimestamp = String(message.createdAt).replace(" ", "T");
  const isoTimestamp = storedTimestamp.endsWith("Z") ? storedTimestamp : storedTimestamp + "Z";
  time.textContent = new Date(isoTimestamp).toLocaleString(language === "fa" ? "fa-IR" : "en");
  node.append(time);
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
  try { const { messages } = await api("/api/messages"); $("messages").replaceChildren(); messages.forEach(addMessage); renderPendingChatMessages(); }
  catch (error) { console.error(error); }
}
