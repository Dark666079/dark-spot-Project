function applyAvatar(element, preset = "shadow", avatarUrl = null, fallback = "D") {
  const safePreset = avatarPresetNames.includes(preset) ? preset : "shadow";
  element.classList.remove("preset-shadow", "preset-nova", "preset-raven", "preset-phoenix", "preset-zero", "preset-crimson");
  element.classList.add("preset-" + safePreset);
  element.replaceChildren();
  if (avatarUrl) {
    const image = document.createElement("img");
    image.src = avatarUrl;
    image.alt = "";
    image.loading = "lazy";
    element.append(image);
    element.classList.add("has-image");
  } else {
    element.textContent = String(fallback || "D").slice(0, 1).toUpperCase();
    element.classList.remove("has-image");
  }
}
function renderProfile(user) {
  if (!user || !$("profilePreview")) return;
  applyAvatar($("profilePreview"), user.avatarPreset, user.avatarUrl, user.username);
  $("profileName").textContent = user.username;
  document.querySelectorAll("[data-preset]").forEach((button) => {
    button.classList.toggle("selected", button.dataset.preset === (user.avatarPreset || "shadow") && !user.avatarUrl);
  });
}
async function loadProfile() {
  try {
    const { user } = await api("/api/me");
    currentUser = { ...currentUser, ...user };
    renderProfile(currentUser);
    await loadMembers();
  } catch (error) {
    console.warn("Could not load profile", error);
  }
}
document.querySelectorAll("[data-preset]").forEach((button) => {
  button.addEventListener("click", async () => {
    $("avatarStatus").textContent = "";
    try {
      const result = await api("/api/profile/avatar", {
        method: "PUT",
        body: JSON.stringify({ preset: button.dataset.preset })
      });
      currentUser = { ...currentUser, ...result };
      renderProfile(currentUser);
      await loadMembers();
      $("avatarStatus").textContent = translations[language].avatarSaved;
    } catch (error) {
      $("avatarStatus").textContent = errorText(error.message);
    }
  });
});
$("avatarUpload").addEventListener("change", async () => {
  const file = $("avatarUpload").files && $("avatarUpload").files[0];
  if (!file) return;
  $("avatarStatus").textContent = "";
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 2 * 1024 * 1024) {
    $("avatarStatus").textContent = translations[language].avatarInvalid;
    $("avatarUpload").value = "";
    return;
  }
  try {
    const response = await fetch("/api/profile/avatar-image", {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type },
      credentials: "same-origin"
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "AVATAR_SAVE_FAILED");
    currentUser = { ...currentUser, ...result };
    renderProfile(currentUser);
    await loadMembers();
    $("avatarStatus").textContent = translations[language].avatarSaved;
  } catch (error) {
    $("avatarStatus").textContent = error.message === "AVATAR_IMAGE_INVALID"
      ? translations[language].avatarInvalid
      : translations[language].avatarSaveFailed;
  } finally {
    $("avatarUpload").value = "";
  }
});
