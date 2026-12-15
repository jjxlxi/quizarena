document.addEventListener("DOMContentLoaded", () => {
    const u = QAStore.requireUser();

    if (!u) return;

    const all = [
        ["first-quiz", "🚀", "First Launch", "Complete your first quiz."],
        ["sharp-mind", "🧠", "Sharp Mind", "Reach at least 80% accuracy."],
        ["high-scorer", "🏆", "High Scorer", "Earn 500 or more points in one quiz."],
        ["quiz-veteran", "🌟", "Quiz Veteran", "Complete 10 quizzes."]
    ];

    const earned = new Set(u.achievements || []);
    const box = document.getElementById("badges");

    all.forEach(([id, icon, name, desc]) => {
        const el = document.createElement("p");

        el.className = "qa-badge";
        el.style.opacity = earned.has(id) ? "1" : ".4";
        el.textContent = `${icon} ${name} — ${earned.has(id) ? "Unlocked" : "Locked"} · ${desc}`;

        box.appendChild(el);
    });
});