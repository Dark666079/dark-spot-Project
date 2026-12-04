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

const emojiButton = $("emojiButton");
const emojiPicker = $("emojiPicker");
const emojiGrid = $("emojiGrid");
const emojiCloseButton = $("emojiCloseButton");
const chatEmojis = ["😀","😃","😄","😁","😆","😅","😂","🤣","🙂","🙃","😉","😊","😎","🤔","🤫","🤨","😐","😶","😴","😈","👿","👹","👺","💀","☠️","👁️","🖤","❤️","💜","💔","🔥","🌑","🌒","🌓","🌕","⭐","✨","⚡","🕯️","🗝️","🦇","🐈‍⬛","🕷️","🕸️","🐍","🥀","⛓️","🩸","🗡️","🎭","👑","🤘","🙏","👍","👎","👏","💬","🎥","🎙️"];
chatEmojis.forEach((emoji) => {
  const item = document.createElement("button");
  item.type = "button";
  item.className = "emoji-choice";
  item.textContent = emoji;
  item.setAttribute("aria-label", emoji);
  item.addEventListener("click", () => {
    const input = $("messageInput");
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + emoji + input.value.slice(end);
    input.focus();
    const cursor = start + emoji.length;
    input.setSelectionRange(cursor, cursor);
    emojiPicker.hidden = true;
  });
  emojiGrid.append(item);
});
function setEmojiPicker(open) {
  emojiPicker.hidden = !open;
  emojiButton.setAttribute("aria-expanded", String(open));
  if (open) $("messageInput").focus();
}
emojiButton.addEventListener("click", () => setEmojiPicker(emojiPicker.hidden));
emojiCloseButton.addEventListener("click", () => setEmojiPicker(false));
document.addEventListener("pointerdown", (event) => {
  if (!emojiPicker.hidden && !emojiPicker.contains(event.target) && !emojiButton.contains(event.target)) setEmojiPicker(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !emojiPicker.hidden) setEmojiPicker(false);
});
