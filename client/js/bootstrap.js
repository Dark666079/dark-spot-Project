setLanguage("fa");
updateCallControls();
configureRegistration();
api("/api/me").then(({ user }) => showChat(user)).catch(() => {});


// Navigation, room shortcut and search controls all perform a visible action.
document.querySelectorAll(".main-nav .nav-link").forEach((link) => {
  link.addEventListener("click", (event) => {
    const selector = link.getAttribute("href");
    if (!selector || !selector.startsWith("#")) return;
    const target = document.querySelector(selector);
    if (!target) return;
    event.preventDefault();
    const parentDetails = target.closest("details");
    if (parentDetails) parentDetails.open = true;
    document.querySelectorAll(".main-nav .nav-link").forEach(item => item.classList.toggle("active", item === link));
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  });
});
const roomShortcut = document.querySelector(".conversation-item");
roomShortcut?.addEventListener("click", () => $("messages").scrollIntoView({ behavior: "smooth", block: "end" }));

$("conversationSearch").addEventListener("input", () => {
  const query = $("conversationSearch").value.trim().toLocaleLowerCase();
  document.querySelectorAll("#messages .message").forEach((message) => {
    message.hidden = query.length > 0 && !message.textContent.toLocaleLowerCase().includes(query);
  });
  document.querySelectorAll("#memberDirectory .member-row").forEach((member) => {
    member.hidden = query.length > 0 && !member.textContent.toLocaleLowerCase().includes(query);
  });
});
