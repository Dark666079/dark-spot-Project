const messageForm = $("messageForm");
const mediaAttachButton = $("mediaAttachButton");
const mediaFileInput = $("mediaFileInput");
const CHAT_OUTBOX_LIMIT = 50;
let chatOutbox = [];
let chatOutboxUserId = null;
let flushingChatOutbox = false;
let outboxRetryTimer = null;

function chatOutboxKey() {
  return currentUser ? "dark-spot:chat-outbox:" + currentUser.id : null;
}

function createClientMessageId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
}

function setChatConnectionState(state) {
  const status = $("connectionStatus");
  if (status) {
    const key = state === "online" ? "connectionOnline" : state === "offline" ? "connectionOffline" : "connectionReconnecting";
    status.textContent = translations[language][key];
    status.dataset.state = state;
  }
  renderChatOutboxStatus();
}

function renderChatOutboxStatus() {
  const status = $("outboxStatus");
  if (!status) return;
  status.textContent = chatOutbox.length
    ? translations[language].queuedMessages.replace("{count}", String(chatOutbox.length))
    : "";
  renderPendingChatMessages();
}

function removePendingChatMessage(clientMessageId) {
  $("messages")?.querySelectorAll(".pending-message").forEach(node => {
    if (node.dataset.outboxId === clientMessageId) node.remove();
  });
}

function renderPendingChatMessages() {
  const root = $("messages");
  if (!root || !currentUser) return;
  root.querySelectorAll(".pending-message").forEach(node => node.remove());
  chatOutbox.forEach(item => {
    const node = document.createElement("article");
    node.className = "message mine pending-message";
    node.dataset.outboxId = item.clientMessageId;
    const body = document.createElement("p");
    body.textContent = item.body;
    const state = document.createElement("small");
    state.className = "message-delivery-status";
    state.textContent = translations[language].messagePending;
    node.append(body, state);
    root.append(node);
  });
}

function persistChatOutbox() {
  const key = chatOutboxKey();
  if (!key) return false;
  try {
    localStorage.setItem(key, JSON.stringify(chatOutbox));
    return true;
  } catch {
    const status = $("outboxStatus");
    if (status) status.textContent = translations[language].queueStorageUnavailable;
    return false;
  }
}

function initializeChatOutbox() {
  if (!currentUser) return;
  chatOutboxUserId = currentUser.id;
  try {
    const saved = JSON.parse(localStorage.getItem(chatOutboxKey()) || "[]");
    chatOutbox = Array.isArray(saved)
      ? saved.filter(item => item && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(item.clientMessageId) && typeof item.body === "string" && item.body.trim().length > 0 && item.body.length <= 2000).slice(0, CHAT_OUTBOX_LIMIT)
      : [];
  } catch {
    chatOutbox = [];
  }
  renderChatOutboxStatus();
}

function queueChatMessage(body) {
  if (!currentUser || chatOutboxUserId !== currentUser.id) initializeChatOutbox();
  if (chatOutbox.length >= CHAT_OUTBOX_LIMIT) {
    $("outboxStatus").textContent = translations[language].queueFull;
    return false;
  }
  chatOutbox.push({ clientMessageId: createClientMessageId(), body, queuedAt: Date.now() });
  if (!persistChatOutbox()) {
    chatOutbox.pop();
    return false;
  }
  renderChatOutboxStatus();
  flushChatOutbox();
  return true;
}

async function flushChatOutbox() {
  if (flushingChatOutbox || !currentUser || !socket?.connected || chatOutboxUserId !== currentUser.id) return;
  flushingChatOutbox = true;
  try {
    while (chatOutbox.length && socket?.connected) {
      const item = chatOutbox[0];
      const result = await new Promise(resolve => {
        socket.timeout(10000).emit("chat:send", {
          clientMessageId: item.clientMessageId,
          body: item.body
        }, (error, response) => resolve({ error, response }));
      });
      if (result.error || !result.response?.ok) {
        const retryAfter = Number(result.response?.retryAfterMs);
        if (result.response?.error === "RATE_LIMITED" && retryAfter > 0 && !outboxRetryTimer) {
          outboxRetryTimer = window.setTimeout(() => {
            outboxRetryTimer = null;
            flushChatOutbox();
          }, Math.min(retryAfter + 100, 30000));
        } else if ($("outboxStatus")) {
          $("outboxStatus").textContent = translations[language].messageDeliveryFailed;
        }
        break;
      }
      chatOutbox.shift();
      persistChatOutbox();
      removePendingChatMessage(item.clientMessageId);
      renderChatOutboxStatus();
    }
  } finally {
    flushingChatOutbox = false;
  }
}

messageForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("messageInput");
  const body = input.value.trim();
  if (!body) return;
  if (queueChatMessage(body)) input.value = "";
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
