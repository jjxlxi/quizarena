document.addEventListener("DOMContentLoaded", () => {
    const user = QAStore.requireUser();

    if (!user) return;

    document.getElementById("welcome").textContent =
        `Welcome, ${user.displayName || user.username}!`;
});
