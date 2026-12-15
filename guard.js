/* Shared front-end route guard. This is a local demo gate, not server-side security. */
(function () {
    const path = location.pathname.split("/").pop() || "index.html";
    const publicPages = ["login.html", "register.html"];
    const user = window.QAStore && QAStore.current();

    if (!user && !publicPages.includes(path)) {
        location.replace("login.html");
        return;
    }

    if (user && publicPages.includes(path)) {
        location.replace("dashboard.html");
    }
})();