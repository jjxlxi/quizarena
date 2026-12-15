document.addEventListener("DOMContentLoaded", () => {
    if (QAStore.current()) {
        location.replace("dashboard.html");
        return;
    }

    const status = document.getElementById("status");
    const login = document.getElementById("loginForm");
    const register = document.getElementById("registerForm");
    const field = id => document.getElementById(id);

    if (login)
        login.addEventListener("submit", async e => {
            e.preventDefault();

            try {
                await QAStore.login(
                    field("username").value,
                    field("password").value
                );

                location.href = "dashboard.html";
            } catch (err) {
                status.textContent = err.message;
            }
        });

    if (register)
        register.addEventListener("submit", async e => {
            e.preventDefault();

            try {
                if (field("password").value !== field("confirmPassword").value)
                    throw Error("Passwords do not match.");

                await QAStore.register(
                    field("username").value,
                    field("password").value
                );

                location.href = "dashboard.html";
            } catch (err) {
                status.textContent = err.message;
            }
        });
});