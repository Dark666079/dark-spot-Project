$("messageForm").addEventListener("submit", (event) => {
  event.preventDefault();
  const input = $("messageInput");
  const body = input.value.trim();
  if (!body || !socket?.connected) return;
  socket.emit("chat:send", body);
  input.value = "";
});
