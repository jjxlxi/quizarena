(function () {
    "use strict";

    const KEY_USERS = "qa_users_v1",
        KEY_SESSION = "qa_session_v1",
        KEY_RESULTS = "qa_results_v1";

    const read = (k, d) => {
        try {
            return JSON.parse(localStorage.getItem(k)) ?? d;
        } catch {
            return d;
        }
    };

    const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

    async function hash(value) {
        if (window.crypto?.subtle) {
            const bytes = new TextEncoder().encode(value);
            const digest = await crypto.subtle.digest("SHA-256", bytes);

            return [...new Uint8Array(digest)]
                .map(b => b.toString(16).padStart(2, "0"))
                .join("");
        }

        return btoa(unescape(encodeURIComponent(value)));
    }

    function users() {
        return read(KEY_USERS, []);
    }

    function current() {
        const id = localStorage.getItem(KEY_SESSION);
        return users().find(u => u.id === id) || null;
    }

    function requireUser() {
        const u = current();

        if (!u) {
            location.href = "login.html";
            return null;
        }

        return u;
    }

    async function register(username, password) {
        username = username.trim();

        if (username.length < 3 || username.length > 18)
            throw Error("Username must be 3–18 characters.");

        if (password.length < 6)
            throw Error("Password must be at least 6 characters.");

        const list = users();

        if (list.some(u => u.username.toLowerCase() === username.toLowerCase()))
            throw Error("Username is already taken.");

        const user = {
            id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
            username,
            displayName: username,
            passwordHash: await hash(password),
            avatar: "avatars/avatar-cat.png",
            bio: "",
            createdAt: new Date().toISOString(),
            games: 0,
            totalScore: 0,
            bestScore: 0,
            achievements: []
        };

        list.push(user);
        write(KEY_USERS, list);
        localStorage.setItem(KEY_SESSION, user.id);

        return user;
    }

    async function login(username, password) {
        const h = await hash(password),
            u = users().find(x =>
                x.username.toLowerCase() === username.trim().toLowerCase() &&
                x.passwordHash === h
            );

        if (!u)
            throw Error("Incorrect username or password.");

        localStorage.setItem(KEY_SESSION, u.id);

        return u;
    }

    function update(patch) {
        const u = current();

        if (!u)
            throw Error("Please login first.");

        const list = users(),
            i = list.findIndex(x => x.id === u.id);

        list[i] = { ...u, ...patch };

        write(KEY_USERS, list);

        return list[i];
    }

    function logout() {
        localStorage.removeItem(KEY_SESSION);
        location.href = "login.html";
    }

    function record(result) {
        const u = current();

        if (!u) return;

        const list = users(),
            i = list.findIndex(x => x.id === u.id);

        if (i < 0) return;

        const user = list[i];

        user.games = (user.games || 0) + 1;
        user.totalScore = (user.totalScore || 0) + Number(result.score || 0);

        user.bestScore = Math.max(
            user.bestScore || 0,
            Number(result.score || 0)
        );

        const badges = new Set(user.achievements || []);

        if (user.games >= 1) badges.add("first-quiz");
        if (Number(result.accuracy) >= 80) badges.add("sharp-mind");
        if (Number(result.score) >= 500) badges.add("high-scorer");
        if (user.games >= 10) badges.add("quiz-veteran");

        user.achievements = [...badges];
        list[i] = user;

        write(KEY_USERS, list);

        const scores = read(KEY_RESULTS, []);

        scores.push({
            username: user.username,
            displayName: user.displayName || user.username,
            score: Number(result.score || 0),
            accuracy: Number(result.accuracy || 0),
            date: new Date().toISOString(),
            mode: result.mode || "Solo"
        });

        scores.sort((a, b) =>
            b.score - a.score || b.accuracy - a.accuracy
        );

        write(KEY_RESULTS, scores.slice(0, 100));
    }

    function leaderboard() {
        return read(KEY_RESULTS, []);
    }

    function isLoggedIn() {
        return !!current();
    }

    window.QAStore = {
        users,
        current,
        requireUser,
        isLoggedIn,
        register,
        login,
        update,
        logout,
        record,
        leaderboard,
        read,
        write
    };
})();