setLanguage("fa");
updateCallControls();
configureRegistration();
api("/api/me").then(({ user }) => showChat(user)).catch(() => {});
