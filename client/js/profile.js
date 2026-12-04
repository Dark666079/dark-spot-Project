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
      shadow: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M7 17 22 19 32 5 42 19 57 17 50 31 56 48 39 46 32 59 25 46 8 48 14 31Z" fill="#08090c" stroke="#c3c0c7" stroke-width="1.8"/><path d="M13 28 24 20 32 24 40 20 51 28 46 41 38 46 35 55 29 55 26 46 18 41Z" fill="#240811" stroke="#c52d45" stroke-width="1.8"/><path d="m18 31 9-4 5 7-7 5ZM46 31l-9-4-5 7 7 5Z" fill="#d4d0d5"/><path d="m27 44 5-3 5 3-5 7Z" fill="#e33a50"/><path d="m5 9 8 4M59 9l-8 4" stroke="#aaa5ad" stroke-width="1.5"/></svg>',
      nova: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M7 17 22 19 32 5 42 19 57 17 50 31 56 48 39 46 32 59 25 46 8 48 14 31Z" fill="#08090c" stroke="#c3c0c7" stroke-width="1.8"/><path d="M13 28 24 20 32 24 40 20 51 28 46 41 38 46 35 55 29 55 26 46 18 41Z" fill="#240811" stroke="#c52d45" stroke-width="1.8"/><path d="m18 31 9-4 5 7-7 5ZM46 31l-9-4-5 7 7 5Z" fill="#d4d0d5"/><path d="m27 44 5-3 5 3-5 7Z" fill="#e33a50"/><path d="m5 9 8 4M59 9l-8 4" stroke="#aaa5ad" stroke-width="1.5"/></svg>',
      raven: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M7 17 22 19 32 5 42 19 57 17 50 31 56 48 39 46 32 59 25 46 8 48 14 31Z" fill="#08090c" stroke="#c3c0c7" stroke-width="1.8"/><path d="M13 28 24 20 32 24 40 20 51 28 46 41 38 46 35 55 29 55 26 46 18 41Z" fill="#240811" stroke="#c52d45" stroke-width="1.8"/><path d="m18 31 9-4 5 7-7 5ZM46 31l-9-4-5 7 7 5Z" fill="#d4d0d5"/><path d="m27 44 5-3 5 3-5 7Z" fill="#e33a50"/><path d="m5 9 8 4M59 9l-8 4" stroke="#aaa5ad" stroke-width="1.5"/></svg>',
      phoenix: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M7 17 22 19 32 5 42 19 57 17 50 31 56 48 39 46 32 59 25 46 8 48 14 31Z" fill="#08090c" stroke="#c3c0c7" stroke-width="1.8"/><path d="M13 28 24 20 32 24 40 20 51 28 46 41 38 46 35 55 29 55 26 46 18 41Z" fill="#240811" stroke="#c52d45" stroke-width="1.8"/><path d="m18 31 9-4 5 7-7 5ZM46 31l-9-4-5 7 7 5Z" fill="#d4d0d5"/><path d="m27 44 5-3 5 3-5 7Z" fill="#e33a50"/><path d="m5 9 8 4M59 9l-8 4" stroke="#aaa5ad" stroke-width="1.5"/></svg>',
      zero: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M7 17 22 19 32 5 42 19 57 17 50 31 56 48 39 46 32 59 25 46 8 48 14 31Z" fill="#08090c" stroke="#c3c0c7" stroke-width="1.8"/><path d="M13 28 24 20 32 24 40 20 51 28 46 41 38 46 35 55 29 55 26 46 18 41Z" fill="#240811" stroke="#c52d45" stroke-width="1.8"/><path d="m18 31 9-4 5 7-7 5ZM46 31l-9-4-5 7 7 5Z" fill="#d4d0d5"/><path d="m27 44 5-3 5 3-5 7Z" fill="#e33a50"/><path d="m5 9 8 4M59 9l-8 4" stroke="#aaa5ad" stroke-width="1.5"/></svg>',
      crimson: '<svg viewBox="0 0 64 64" aria-hidden="true"><path d="M7 17 22 19 32 5 42 19 57 17 50 31 56 48 39 46 32 59 25 46 8 48 14 31Z" fill="#08090c" stroke="#c3c0c7" stroke-width="1.8"/><path d="M13 28 24 20 32 24 40 20 51 28 46 41 38 46 35 55 29 55 26 46 18 41Z" fill="#240811" stroke="#c52d45" stroke-width="1.8"/><path d="m18 31 9-4 5 7-7 5ZM46 31l-9-4-5 7 7 5Z" fill="#d4d0d5"/><path d="m27 44 5-3 5 3-5 7Z" fill="#e33a50"/><path d="m5 9 8 4M59 9l-8 4" stroke="#aaa5ad" stroke-width="1.5"/></svg>'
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
