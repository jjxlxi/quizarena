document.addEventListener("DOMContentLoaded", () => {
    const logout = document.getElementById("logoutLink");

    if (logout)
        logout.addEventListener("click", e => {
            e.preventDefault();
            QAStore.logout();
        });
});

window.addEventListener("qa:solo-complete", e => {
    if (window.QAStore?.current())
        QAStore.record({ ...e.detail, mode: "Solo" });
});