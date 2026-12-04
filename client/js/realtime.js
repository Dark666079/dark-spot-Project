function connectSocket() {
  if (socket) socket.disconnect();
  socket = io();
  socket.on("chat:message", addMessage);\n  socket.on("members:presence", loadMembers);
  socket.on("chat:updated", updateMessage);
  socket.on("chat:deleted", ({ id }) => deleteMessage(id));
  socket.on("call:joined", handleCallJoined);
  socket.on("call:participant-joined", ({ participant }) => {
    if (inCall && participant) ensurePeer(participant);
  });
  socket.on("call:participants", ({ participants }) => {
    if (inCall) participants.forEach((participant) => { if (participant.userId !== currentUser.id) ensurePeer(participant); });
  });
  socket.on("call:participant-left", ({ userId }) => closePeer(userId));
  socket.on("call:media-state", (state) => {
    const tile = remoteTiles.get(state.userId);
    if (!tile) return;
    tile.audioBlockedByHost = state.audioBlockedByHost === true;
    tile.videoBlockedByHost = state.videoBlockedByHost === true;
    tile.label.textContent = tile.username + (state.audioEnabled ? " · 🎙" : " · 🔇") + (state.videoEnabled ? " · 📷" : " · ▫");\n    if (!state.videoEnabled) tile.placeholder.hidden = false;
    renderHostControls(tile, state.userId);
  });
  socket.on("call:moderation", async ({ kind, blocked }) => {
    if (kind === "audio") audioBlockedByHost = blocked;
    if (kind === "video") videoBlockedByHost = blocked;
    if (blocked) await stopLocalMedia(kind);
    updateCallControls();
    $("callStatus").textContent = blocked ? callText("hostBlocked") : callText("callConnected");
    socket.emit("call:media-state", { audioEnabled, videoEnabled });
  });
  socket.on("call:signal", ({ fromUserId, signal }) => handleSignal(fromUserId, signal));
  socket.on("call:error", ({ error }) => {
    const key = error === "CALL_FULL" ? "callFull" : error === "ALREADY_IN_CALL" ? "callAlready" : "callFailed";
    $("callStatus").textContent = translations[language][key];
  });
  socket.on("account-change:request", loadOwnerRequests);
  socket.on("account-change:result", async (r) => {
    $("changeStatus").textContent = translations[language][r.decision === "approve" ? "requestResultApproved" : "requestResultRejected"];
    if (r.decision === "approve" && r.type === "username") {
      try {
        const { user } = await api("/api/me");
        currentUser = user;
        $("currentUser").textContent = user.username + " · " + user.role;
        if (socket) { socket.disconnect(); connectSocket(); }
      } catch (error) { console.error(error); }
    }
    $("currentPassword").value = "";
    $("newPassword").value = "";
    $("newUsername").value = "";
  });
  socket.on("connect_error", (error) => {
    if (error.message === "AUTH_REQUIRED") socket.disconnect();
  });
}
