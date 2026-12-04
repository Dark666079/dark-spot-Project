function callText(key) { return translations[language][key]; }
const mediaIcons = {
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2.5" width="6" height="12" rx="3"></rect><path d="M5 10.5a7 7 0 0 0 14 0M12 17.5V22m-4 0h8"></path></svg>',
  micOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9v3.5a3 3 0 0 0 5.1 2.1M15 9V5.5a3 3 0 0 0-5.8-1M5 10.5a7 7 0 0 0 11.9 5M19 10.5a7 7 0 0 1-1 3.5M12 17.5V22m-4 0h8M3 3l18 18"></path></svg>',
  camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"></rect><path d="m16 10 5-3v10l-5-3z"></path></svg>',
  cameraOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v2l5-3v10l-5-3v2a2 2 0 0 1-2 2H8M3 3l18 18"></path></svg>'
};
function setMediaIcon(button, icon, label, active) {
  button.innerHTML = mediaIcons[icon];
  button.title = label;
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-pressed", String(active));
  button.classList.toggle("media-active", active);
}

function updateCallControls() {
  $("joinCallButton").disabled = inCall;
  $("leaveCallButton").disabled = !inCall;
  $("joinCallButton").textContent = callText("joinCall");
  $("leaveCallButton").textContent = callText("leaveCall");
  $("audioButton").disabled = !inCall || audioBlockedByHost;
  $("videoButton").disabled = !inCall || videoBlockedByHost;
  setMediaIcon($("audioButton"), audioEnabled ? "mic" : "micOff", callText(audioEnabled ? "micOn" : "micOff"), audioEnabled);
  setMediaIcon($("videoButton"), videoEnabled ? "camera" : "cameraOff", callText(videoEnabled ? "cameraOn" : "cameraOff"), videoEnabled);
}
function renderHostControls(tile, userId) {
  if (currentUser?.role !== "owner") return;
  if (!tile.hostControls) {
    tile.hostControls = document.createElement("div"); tile.hostControls.className = "host-media-controls";
    tile.audioControl = document.createElement("button"); tile.videoControl = document.createElement("button");
    tile.audioControl.type = tile.videoControl.type = "button"; tile.audioControl.className = tile.videoControl.className = "quiet-button";
    tile.hostControls.append(tile.audioControl, tile.videoControl); tile.root.append(tile.hostControls);
    tile.audioControl.addEventListener("click", () => socket.emit("call:moderate-media", { targetUserId: userId, kind: "audio", blocked: !tile.audioBlockedByHost }));
    tile.videoControl.addEventListener("click", () => socket.emit("call:moderate-media", { targetUserId: userId, kind: "video", blocked: !tile.videoBlockedByHost }));
  }
  setMediaIcon(tile.audioControl, tile.audioBlockedByHost ? "micOff" : "mic", callText(tile.audioBlockedByHost ? "hostUnmuteAudio" : "hostMuteAudio"), !tile.audioBlockedByHost);
  setMediaIcon(tile.videoControl, tile.videoBlockedByHost ? "cameraOff" : "camera", callText(tile.videoBlockedByHost ? "hostEnableVideo" : "hostDisableVideo"), !tile.videoBlockedByHost);
}
function createVideoTile(userId, username, isLocal = false, participant = {}) {
  const root = document.createElement("div"); root.className = "video-tile" + (isLocal ? " local-video-tile" : "");
  const video = document.createElement("video"); video.autoplay = true; video.playsInline = true; video.muted = isLocal;
  const label = document.createElement("span"); label.className = "video-label"; label.textContent = username + (isLocal ? (language === "fa" ? " · شما" : " · You") : "");
  const placeholder = document.createElement("span"); placeholder.className = "video-placeholder"; placeholder.textContent = language === "fa" ? "دوربین خاموش است" : "Camera is off";
  root.append(video, placeholder, label); $("videoGrid").append(root);
  return { root, video, label, placeholder, username, audioBlockedByHost: participant.audioBlockedByHost === true, videoBlockedByHost: participant.videoBlockedByHost === true };
}
function ensureLocalTile() {
  let tile = remoteTiles.get("local");
  if (!tile) { tile = createVideoTile(currentUser.id, currentUser.username, true); remoteTiles.set("local", tile); }
  if (localStream && localStream.getVideoTracks().length) {
    tile.video.srcObject = localStream; tile.placeholder.hidden = true; tile.video.play().catch(() => {});
  } else { tile.video.srcObject = null; tile.placeholder.hidden = false; }
  return tile;
}
function ensureTile(userId, username, participant = {}) {
  let tile = remoteTiles.get(userId);
  if (tile) return tile;
  tile = createVideoTile(userId, username, false, participant);
  remoteTiles.set(userId, tile); renderHostControls(tile, userId); return tile;
}
function closePeer(userId) {
  const peer = peerConnections.get(userId); if (peer?.pc) peer.pc.close(); peerConnections.delete(userId);
  const tile = remoteTiles.get(userId); if (tile) tile.root.remove(); remoteTiles.delete(userId);
}
function ensurePeer(participant) {
  if (!inCall || participant.userId === currentUser.id || peerConnections.has(participant.userId)) return peerConnections.get(participant.userId);
  const peerId = participant.userId, pc = new RTCPeerConnection({ iceServers });
  const state = { pc, makingOffer:false, ignoreOffer:false, polite:currentUser.id > peerId, pendingCandidates:[] };
  peerConnections.set(peerId, state);
  if (localStream) localStream.getTracks().forEach(track => pc.addTrack(track, localStream));
  const tile = ensureTile(peerId, participant.username, participant);
  pc.ontrack = (event) => {
    const [stream] = event.streams;
    if (stream) { tile.video.srcObject = stream; const hasVideo = stream.getVideoTracks().some(track => track.readyState === "live" && track.enabled); tile.placeholder.hidden = hasVideo; tile.video.play().catch(() => {}); }
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "failed" && !state.iceRestartAttempted) { state.iceRestartAttempted = true; try { pc.restartIce(); } catch (error) { console.warn("ICE restart failed", error); closePeer(peerId); } }
    else if (pc.connectionState === "closed") closePeer(peerId);
  };
  pc.onicecandidate = (event) => { if (event.candidate && socket?.connected) socket.emit("call:signal", { targetUserId:peerId, signal:{ candidate:event.candidate } }); };
  pc.onnegotiationneeded = async () => { try { state.makingOffer = true; await pc.setLocalDescription(); socket.emit("call:signal", { targetUserId:peerId, signal:{ description:pc.localDescription } }); } catch (error) { console.warn("Call negotiation failed", error); } finally { state.makingOffer = false; } };
  return state;
}
async function handleSignal(fromUserId, signal) {
  if (!inCall) return; const state = peerConnections.get(fromUserId); if (!state) return; const pc = state.pc;
  try {
    if (signal.description) {
      const description = signal.description, readyForOffer = !state.makingOffer && (pc.signalingState === "stable" || state.isSettingRemoteAnswerPending), offerCollision = description.type === "offer" && !readyForOffer;
      state.ignoreOffer = !state.polite && offerCollision; if (state.ignoreOffer) { state.pendingCandidates.length = 0; return; }
      state.isSettingRemoteAnswerPending = description.type === "answer"; await pc.setRemoteDescription(description); state.isSettingRemoteAnswerPending = false;
      if (state.pendingCandidates.length) { const queued = state.pendingCandidates.splice(0); for (const candidate of queued) { try { await pc.addIceCandidate(candidate); } catch (error) { if (!state.ignoreOffer) throw error; } } }
      if (description.type === "offer") { await pc.setLocalDescription(); socket.emit("call:signal", { targetUserId:fromUserId, signal:{ description:pc.localDescription } }); }
    } else if (signal.candidate) {
      if (!pc.remoteDescription) { if (state.pendingCandidates.length < 64) state.pendingCandidates.push(signal.candidate); return; }
      try { await pc.addIceCandidate(signal.candidate); } catch (error) { if (!state.ignoreOffer) throw error; }
    }
  } catch (error) { console.warn("Call signaling failed", error); }
}
function handleCallJoined({ participants, selfUserId }) {
  inCall = true; $("callStatus").textContent = callText("callConnected"); updateCallControls();
  participants.forEach(participant => {
    memberMediaStates.set(participant.userId, { audioEnabled: participant.audioEnabled === true, videoEnabled: participant.videoEnabled === true, inCall: true });
    if (participant.userId !== selfUserId) ensurePeer(participant);
  });
  renderMembersFromMediaState?.();
}
async function joinCall() { if (!socket?.connected || inCall) return; $("callStatus").textContent = callText("callReady"); socket.emit("call:join"); }
async function leaveCall() {
  if (!inCall) return;
  memberMediaStates.delete(currentUser.id);
  renderMembersFromMediaState?.();
  socket.emit("call:leave");
  peerConnections.forEach(state => state.pc.close()); peerConnections.clear();
  remoteTiles.forEach(tile => tile.root.remove()); remoteTiles.clear();
  if (localStream) localStream.getTracks().forEach(track => track.stop());
  localStream = null; audioEnabled = false; videoEnabled = false; audioBlockedByHost = false; videoBlockedByHost = false; inCall = false;
  $("callStatus").textContent = callText("callReady"); updateCallControls();
}
async function stopLocalMedia(kind) {
  if (!localStream) return; const track = localStream.getTracks().find(item => item.kind === kind);
  if (track) {
    track.stop(); localStream.removeTrack(track);
    peerConnections.forEach(({pc}) => { const sender = pc.getSenders().find(item => item.track === track); if (sender) pc.removeTrack(sender); });
  }
  if (kind === "audio") audioEnabled = false; else { videoEnabled = false; if (inCall) ensureLocalTile(); }
}
async function setMedia(kind, enabled) {
  if (!inCall) return;
  if (enabled && ((kind === "audio" && audioBlockedByHost) || (kind === "video" && videoBlockedByHost))) { $("callStatus").textContent = callText("hostBlocked"); return; }
  try {
    const constraints = kind === "audio" ? {audio:true,video:false} : {audio:false,video:true};
    if (!localStream) localStream = new MediaStream();
    const existing = localStream.getTracks().find(track => track.kind === kind);
    if (enabled && !existing) {
      const acquired = await navigator.mediaDevices.getUserMedia(constraints), track = acquired.getTracks()[0];
      localStream.addTrack(track);
      peerConnections.forEach(({pc}) => pc.addTrack(track, localStream));
    } else if (!enabled && existing) await stopLocalMedia(kind);
    if (kind === "audio") audioEnabled = enabled;
    else { videoEnabled = enabled; ensureLocalTile(); }
    socket.emit("call:media-state", {audioEnabled,videoEnabled}); updateCallControls();
  } catch (error) { $("callStatus").textContent = callText("mediaDenied"); }
}
