document.addEventListener("DOMContentLoaded", () => {
  const currentFile = (location.pathname.split("/").pop() || "index.html").toLowerCase();
  const nav = document.querySelector(".qa-nav");
  if (nav) {
    nav.querySelectorAll("a[data-page]").forEach(link => {
      const isActive = link.dataset.page === currentFile;
      link.classList.toggle("active", isActive);
      if (isActive) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  function renderHeaderProfile() {
    const header = document.querySelector(".site-header");
    const user = window.QAStore?.current?.();
    if (!header || !user) return;

    let profileLink = header.querySelector(".header-profile");
    if (!profileLink) {
      profileLink = document.createElement("a");
      profileLink.className = "header-profile";
      profileLink.href = "profile.html";
      profileLink.setAttribute("aria-label", "Open player profile");
      profileLink.innerHTML = '<img class="header-profile-avatar" alt=""><span class="header-profile-name"></span>';
      header.appendChild(profileLink);
    }

    const avatar = profileLink.querySelector(".header-profile-avatar");
    const avatarPath = typeof user.avatar === "string" && user.avatar.startsWith("avatars/")
      ? user.avatar : "avatars/avatar-cat.png";
    avatar.src = avatarPath;
    avatar.alt = (user.displayName || user.username || "Player") + " profile avatar";
    profileLink.querySelector(".header-profile-name").textContent = user.displayName || user.username || "Player";
  }

  window.QARefreshHeaderProfile = renderHeaderProfile;
  renderHeaderProfile();

  const logout = document.querySelector("[data-top-logout]");
  if (logout) {
    logout.addEventListener("click", event => {
      event.preventDefault();
      if (window.QAStore) QAStore.logout();
      else location.href = "login.html";
    });
  }
});
