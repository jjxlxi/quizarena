document.addEventListener("DOMContentLoaded", () => {
    const rows = document.getElementById("rows"),
          data = QAStore.leaderboard();

    data.forEach((r, i) => {
        const tr = document.createElement("tr");

        [i + 1, r.displayName || r.username, r.score, `${r.accuracy}%`, r.mode || "Solo"].forEach(v => {
            const td = document.createElement("td");

            td.textContent = v;
            tr.appendChild(td);
        });

        rows.appendChild(tr);
    });

    if (!data.length) {
        document.getElementById("empty").textContent =
            "No scores yet. Complete a quiz to appear here.";
    }
});