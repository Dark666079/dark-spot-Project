const messageForm = $("messageForm");
const mediaAttachButton = $("mediaAttachButton");
const mediaFileInput = $("mediaFileInput");

messageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("messageInput");
  const body = input.value.trim();
  if (!body || !socket?.connected) return;
  socket.emit("chat:send", body);
  input.value = "";
});

mediaAttachButton.addEventListener("click", () => mediaFileInput.click());

mediaFileInput.addEventListener("change", async () => {
  const files = Array.from(mediaFileInput.files || []);
  mediaFileInput.value = "";
  for (const file of files) {
    if (!socket?.connected) {
      window.alert(translations[language].mediaChatUnavailable);
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      window.alert(translations[language].mediaTooLarge);
      continue;
    }
    try {
      mediaAttachButton.disabled = true;
      mediaAttachButton.setAttribute("aria-busy", "true");
      const response = await fetch("/api/messages/media", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": file.type,
          "X-Media-Name": encodeURIComponent(file.name)
        },
        body: file
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "MEDIA_UPLOAD_FAILED");
    } catch (error) {
      const key = error.message === "MEDIA_TYPE_NOT_ALLOWED" || error.message === "MEDIA_INVALID"
        ? "mediaTypeNotAllowed" : error.message === "MEDIA_SAVE_FAILED" ? "mediaUploadFailed" : "mediaUploadFailed";
      window.alert(translations[language][key] || translations[language].mediaUploadFailed);
    } finally {
      mediaAttachButton.disabled = false;
      mediaAttachButton.removeAttribute("aria-busy");
    }
  }
});
