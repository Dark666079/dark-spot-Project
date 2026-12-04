$("joinCallButton").addEventListener("click", joinCall);
$("leaveCallButton").addEventListener("click", leaveCall);
$("audioButton").addEventListener("click", () => setMedia("audio", !audioEnabled));
$("videoButton").addEventListener("click", () => setMedia("video", !videoEnabled));
