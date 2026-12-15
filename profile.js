document.addEventListener("DOMContentLoaded", () => {
    const u = QAStore.requireUser();
    if (!u) return;

    const $ = id => document.getElementById(id);
    const defaultAvatar = "avatars/avatar-cat.png";
    const avatarButtons = [...document.querySelectorAll(".avatar-choice")];
    let selectedAvatar = u.avatar && u.avatar.startsWith("avatars/") ? u.avatar : defaultAvatar;

    function showAvatar(path) {
        $("avatar").src = path;
        avatarButtons.forEach(button => {
            const selected = button.dataset.avatar === path;
            button.classList.toggle("selected", selected);
            button.setAttribute("aria-checked", String(selected));
        });
    }

    $("avatar").src = selectedAvatar;
    $("name").textContent = u.displayName || u.username;
    $("stats").textContent = `Games played: ${u.games || 0} · Best score: ${u.bestScore || 0} · Average score: ${u.games ? Math.round((u.totalScore || 0) / u.games) : 0}`;
    $("bioView").textContent = u.bio || "No bio added yet.";
    $("achievementView").textContent = `Achievements unlocked: ${(u.achievements || []).length}`;
    $("displayName").value = u.displayName || u.username;
    $("bio").value = u.bio || "";

    showAvatar(selectedAvatar);

    avatarButtons.forEach(button => {
        button.addEventListener("click", () => {
            selectedAvatar = button.dataset.avatar;
            showAvatar(selectedAvatar);
            $("status").textContent = "Avatar selected. Click Save Profile to keep it.";
        });
    });

    $("profileForm").addEventListener("submit", e => {
        e.preventDefault();
        try {
            const updated = QAStore.update({
                displayName: $("displayName").value.trim() || u.username,
                avatar: selectedAvatar,
                bio: $("bio").value.trim()
            });
            $("name").textContent = updated.displayName || updated.username;
            $("bioView").textContent = updated.bio || "No bio added yet.";
            if (window.QARefreshHeaderProfile) window.QARefreshHeaderProfile();
            $("status").textContent = "Profile saved successfully!";
        } catch (err) {
            $("status").textContent = err.message;
        }
    });
});