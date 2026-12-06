(() => {
  const $ = (id) => document.getElementById(id);
  const status = (message) => { $("status").textContent = message; };
  const membersEl = $("members");
  let socket = null, stream = null, clientId = null, roomName = "", muted = false;
  const peers = new Map();
  const audioEls = new Map();
  const rtcConfig = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] };

  function renderMembers() {
    membersEl.replaceChildren();
    const self = document.createElement("div");
    self.className = "member";
    self.textContent = ($("name").value.trim() || "من") + " (شما)";
    membersEl.append(self);
    for (const [id, info] of peers) {
      const item = document.createElement("div");
      item.className = "member";
      item.textContent = info.name || "عضو";
      membersEl.append(item);
    }
  }

  function send(data) {
    if (socket && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
  }

  function cleanupPeer(id) {
    const pc = peers.get(id)?.pc;
    if (pc) pc.close();
    peers.delete(id);
    const audio = audioEls.get(id);
    if (audio) { audio.srcObject = null; audio.remove(); }
    audioEls.delete(id);
    renderMembers();
  }

  async function connectPeer(id, name) {
    if (id === clientId || peers.has(id)) return;
    const pc = new RTCPeerConnection(rtcConfig);
    peers.set(id, { pc, name: name || "عضو", pendingCandidates: [] });
    stream.getTracks().forEach(track => pc.addTrack(track, stream));
    pc.onicecandidate = event => {
      if (event.candidate) send({ type: "signal", to: id, data: { kind: "ice", candidate: event.candidate } });
    };
    pc.ontrack = event => {
      let audio = audioEls.get(id);
      if (!audio) {
        audio = document.createElement("audio");
        audio.autoplay = true;
        audio.playsInline = true;
        audioEls.set(id, audio);
        document.body.append(audio);
      }
      audio.srcObject = event.streams[0];
      audio.play().catch(() => status("برای پخش صدای اعضا، اجازهٔ پخش رسانه را در مرورگر تأیید کن."));
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") cleanupPeer(id);
    };
    renderMembers();
    if (clientId.localeCompare(id) < 0) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        send({ type: "signal", to: id, data: { kind: "offer", description: pc.localDescription } });
      } catch (error) { status("ساخت تماس ناموفق بود: " + error.message); }
    }
  }

  async function applyRemoteDescription(peer, description) {
    await peer.pc.setRemoteDescription(description);
    while (peer.pendingCandidates.length) {
      const candidate = peer.pendingCandidates.shift();
      await peer.pc.addIceCandidate(candidate);
    }
  }

  async function handleSignal(from, data) {
    const peer = peers.get(from);
    if (!peer) return;
    const pc = peer.pc;
    try {
      if (data.kind === "offer") {
        await applyRemoteDescription(peer, data.description);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        send({ type: "signal", to: from, data: { kind: "answer", description: pc.localDescription } });
      } else if (data.kind === "answer") {
        await applyRemoteDescription(peer, data.description);
      } else if (data.kind === "ice" && data.candidate) {
        if (!pc.remoteDescription) peer.pendingCandidates.push(data.candidate);
        else await pc.addIceCandidate(data.candidate);
      }
    } catch (error) { status("خطای برقراری ارتباط: " + error.message); }
  }

  async function join() {
    const name = $("name").value.trim();
    roomName = $("room").value.trim();
    if (!name || !roomName) { status("نام و کد اتاق را وارد کن."); return; }
    if (!navigator.mediaDevices?.getUserMedia) { status("دسترسی میکروفن نیازمند HTTPS یا localhost است."); return; }
    $("join").disabled = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
      const scheme = location.protocol === "https:" ? "wss:" : "ws:";
      socket = new WebSocket(scheme + "//" + location.host + "/signal");
      socket.onopen = () => send({ type: "join", room: roomName, name });
      socket.onmessage = async event => {
        let msg;
        try { msg = JSON.parse(event.data); } catch { return; }
        if (msg.type === "joined") {
          clientId = msg.id;
          for (const member of msg.members) await connectPeer(member.id, member.name);
          $("mute").disabled = false; $("leave").disabled = false;
          status("به اتاق «" + roomName + "» وصل شدی.");
        } else if (msg.type === "peer-joined") {
          await connectPeer(msg.member.id, msg.member.name);
        } else if (msg.type === "peer-left") {
          cleanupPeer(msg.id);
        } else if (msg.type === "signal") {
          await handleSignal(msg.from, msg.data);
        } else if (msg.type === "error") {
          status(msg.message || "اتصال رد شد.");
          leave();
        }
      };
      socket.onerror = () => status("ارتباط با سرور برقرار نشد.");
      socket.onclose = () => { if (stream) status("اتصال به سرور قطع شد."); };
    } catch (error) {
      status("دسترسی میکروفن یا اتصال ناموفق بود: " + error.message);
      leave(false);
    }
  }

  function leave(resetButton = true) {
    for (const id of [...peers.keys()]) cleanupPeer(id);
    if (socket) { socket.onclose = null; socket.close(); socket = null; }
    if (stream) { stream.getTracks().forEach(track => track.stop()); stream = null; }
    clientId = null; muted = false;
    $("mute").disabled = true; $("leave").disabled = true;
    $("mute").textContent = "🎙️";
    $("mute").setAttribute("aria-label", "خاموش کردن میکروفن");
    $("mute").title = "خاموش کردن میکروفن";
    if (resetButton) $("join").disabled = false;
    status("از تماس خارج شدی.");
    renderMembers();
  }

  $("join").addEventListener("click", join);
  $("leave").addEventListener("click", () => leave());
  $("mute").addEventListener("click", () => {
    if (!stream) return;
    muted = !muted;
    stream.getAudioTracks().forEach(track => { track.enabled = !muted; });
    $("mute").textContent = muted ? "🔇" : "🎙️";
    $("mute").setAttribute("aria-label", muted ? "روشن کردن میکروفن" : "خاموش کردن میکروفن");
    $("mute").title = muted ? "روشن کردن میکروفن" : "خاموش کردن میکروفن";
    status(muted ? "میکروفن خاموش است." : "میکروفن روشن است.");
  });
  renderMembers();
})();