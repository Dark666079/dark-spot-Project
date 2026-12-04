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
    const glyphs = {
      shadow: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 54 14 24 32 7 50 24 56 54 42 46 32 51 22 46Z" fill="#080609" stroke="#e42c45" stroke-width="2.5"/><path d="M20 31 32 20 44 31 39 45 32 40 25 45Z" fill="#210810"/><path d="m25 33 7 3 7-3" fill="none" stroke="#ff304c" stroke-width="2.5"/></svg>',
      nova: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 6 57 53H7Z" fill="none" stroke="#c49aff" stroke-width="2.5"/><path d="M9 32Q32 8 55 32 32 56 9 32Z" fill="#160d2c" stroke="#d7baff" stroke-width="2"/><circle cx="32" cy="32" r="8" fill="#8e4de0"/><circle cx="32" cy="32" r="3" fill="#f3eaff"/></svg>',
      raven: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M10 28 20 12 38 8 54 21 48 36 36 43 29 57 22 43 12 39Z" fill="#090a0d" stroke="#a9a9b5" stroke-width="2"/><path d="m19 29 10-5 5 8-9 5ZM39 29l8-5 2 9-9 4Z" fill="#d0c8d0"/><path d="m30 40 8 0-4 8Z" fill="#d0c8d0"/></svg>',
      phoenix: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M32 5 38 23 54 14 45 31 60 39 40 41 32 59 24 41 4 39 19 31 10 14 26 23Z" fill="#210909" stroke="#ff7439" stroke-width="2"/><path d="M32 16c-9 11 8 13 0 29-8-7-12-17 0-29Z" fill="#ffb04a"/><path d="M32 27c-4 6 3 9 0 14-4-4-4-9 0-14Z" fill="#fff0bd"/></svg>',
      zero: '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="24" fill="#101014" stroke="#a7a1b3" stroke-width="2"/><path d="M32 9 48 22 42 48 20 51 12 27Z" fill="none" stroke="#d5cbdc" stroke-width="2"/><path d="m18 18 28 28M46 18 18 46M32 8v48" stroke="#9e2337" stroke-width="2"/><circle cx="32" cy="32" r="5" fill="#e52b48"/></svg>',
      crimson: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M8 18 25 25 32 7 39 25 56 18 47 36 54 53 35 45 32 59 29 45 10 53 17 36Z" fill="#17050b" stroke="#e82b4b" stroke-width="2"/><path d="M21 31 32 23 43 31 39 45 32 41 25 45Z" fill="#050407"/><path d="m25 33 7 3 7-3" stroke="#ff3d5d" stroke-width="2" fill="none"/></svg>'
    };
    element.innerHTML = glyphs[safePreset];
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
