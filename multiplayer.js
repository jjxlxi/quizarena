"use strict";

// Quiz Arena multiplayer: the administrator's browser is the game host.
// PeerJS Cloud is used only to help browsers establish WebRTC connections.
const $ = (id) => document.getElementById(id);
const panels = ["modePanel", "adminSetup", "adminRoom", "adminGame", "playerJoin", "playerWait", "playerGame", "leaderboardPanel"];
const showPanel = (id) => panels.forEach((panelId) => { $(panelId).hidden = panelId !== id; });
const connectionStatus = $("mpConnectionStatus");
const MAX_QUESTIONS = 27;
const QUESTION_TIME = 20;
// Multiplayer background music.
// Browsers may block autoplay until the player clicks the music button.
const mpMusic = document.getElementById("mpBackgroundMusic");
const musicVolume = document.getElementById("mpMusicVolume");
let mpMusicEnabled = true;

function updateMpMusicButtons() {
  const isPlaying = Boolean(mpMusic && !mpMusic.paused && !mpMusic.ended);
  document.querySelectorAll(".mp-music-button").forEach((button) => {
    button.textContent = isPlaying ? "🔊 Music On" : "▶ Play Music";
    button.setAttribute("aria-pressed", String(isPlaying));
  });
}

function startMpMusic() {
  if (!mpMusic || !mpMusicEnabled) return;
  if (musicVolume) mpMusic.volume = Number(musicVolume.value);
  else mpMusic.volume = 0.50;

  const playback = mpMusic.play();
  if (playback && typeof playback.catch === "function") {
    playback.then(updateMpMusicButtons).catch((error) => {
      // Expected when the browser blocks autoplay. The user can start it
      // with the visible Play Music button, which is a permitted gesture.
      updateMpMusicButtons();
      console.info("Music autoplay was blocked; use the Play Music button.", error);
    });
  }
}

function stopMpMusic() {
  if (!mpMusic) return;
  mpMusic.pause();
  mpMusic.currentTime = 0;
  updateMpMusicButtons();
}

function toggleMpMusic() {
  if (!mpMusic) return;
  if (mpMusic.paused) {
    mpMusicEnabled = true;
    startMpMusic();
  } else {
    mpMusicEnabled = false;
    mpMusic.pause();
    updateMpMusicButtons();
  }
}

document.querySelectorAll(".mp-music-button").forEach((button) => {
  button.addEventListener("click", toggleMpMusic);
});

if (musicVolume) {
  musicVolume.addEventListener("input", () => {
    if (mpMusic) mpMusic.volume = Number(musicVolume.value);
  });
}

if (mpMusic) {
  mpMusic.addEventListener("play", updateMpMusicButtons);
  mpMusic.addEventListener("pause", updateMpMusicButtons);
  mpMusic.addEventListener("ended", updateMpMusicButtons);
  mpMusic.addEventListener("error", () => {
    console.error("Could not load multiplayer background music:", mpMusic.error);
    document.querySelectorAll(".mp-music-button").forEach((button) => {
      button.textContent = "Music unavailable";
    });
  });
  updateMpMusicButtons();
}
const STREAK_BONUS = 5;
let peer = null;
let hostPeerId = "";
let roomCode = "";
let isHost = false;
let playerConnection = null;
let players = new Map();
let gameQuestions = [];
let currentIndex = 0;
let currentDifficulty = "easy";
let hostTimer = null;
let nextQuestionTimer = null;
let secondsLeft = QUESTION_TIME;
let gameRunning = false;
let localPlayerName = "";
let localPlayerId = "";
let localAnswered = false;
let playerTimer = null;

function setStatus(elementId, text) { $(elementId).textContent = text; }

// Use the signed-in player display name as the suggested room name.
document.addEventListener("DOMContentLoaded", () => {
  const user = window.QAStore?.current();
  if (user && $("playerName")) $("playerName").value = user.displayName || user.username;
});
function cleanHtml(text) {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = text;
  return textarea.value;
}
function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
function makeRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}
function makePeerId(code) { return `qa-${code.toLowerCase()}`; }
function destroyPeer() {
  if (hostTimer) clearInterval(hostTimer);
  if (nextQuestionTimer) clearTimeout(nextQuestionTimer);
  if (playerTimer) clearInterval(playerTimer);
  hostTimer = nextQuestionTimer = playerTimer = null;
  if (peer && !peer.destroyed) peer.destroy();
  peer = null;
  playerConnection = null;
}
function showConnection(text) { connectionStatus.textContent = text; }

$("adminModeBtn").addEventListener("click", () => showPanel("adminSetup"));
$("playerModeBtn").addEventListener("click", () => showPanel("playerJoin"));
document.querySelectorAll(".backModeBtn").forEach((button) => button.addEventListener("click", () => showPanel("modePanel")));

async function loadMpCategories() {
  try {
    const categories = await QAApi.categories();
    $("mpCategory").textContent = "";
    categories.forEach((category) => {
      const option = document.createElement("option");
      option.value = category.id;
      option.textContent = category.name;
      $("mpCategory").appendChild(option);
    });
  } catch (error) {
    setStatus("adminSetupStatus", "Could not load categories. " + error.message);
  }
}

function renderAdminPlayers() {
  const list = $("adminPlayerList");
  list.textContent = "";
  [...players.entries()].forEach(([id, player], index) => {
    const item = document.createElement("li");
    const details = document.createElement("span");
    details.textContent = `${index + 1}. ${player.name} — ${player.connected ? "Connected" : "Disconnected"}`;
    item.appendChild(details);

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "mp-manage-button";
    editButton.textContent = "Edit";
    editButton.disabled = gameRunning;
    editButton.addEventListener("click", () => {
      const updatedName = prompt("Enter the new player name:", player.name);
      if (updatedName === null) return;
      const cleanName = updatedName.trim().slice(0, 18);
      if (!cleanName) { alert("Player name cannot be empty."); return; }
      const duplicate = [...players.values()].some((other) => other !== player && other.name.toLowerCase() === cleanName.toLowerCase());
      if (duplicate) { alert("That player name is already in use."); return; }
      player.name = cleanName;
      if (player.conn && player.conn.open) player.conn.send({ type: "name-updated", name: cleanName });
      renderAdminPlayers();
    });

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "mp-manage-button";
    removeButton.textContent = "Remove";
    removeButton.disabled = gameRunning;
    removeButton.addEventListener("click", () => {
      if (!confirm(`Remove ${player.name} from this room?`)) return;
      if (player.conn && player.conn.open) {
        player.conn.send({ type: "kicked" });
        player.conn.close();
      }
      players.delete(id);
      renderAdminPlayers();
    });

    item.append(editButton, removeButton);
    list.appendChild(item);
  });
  const connectedCount = [...players.values()].filter((player) => player.connected).length;
  setStatus("adminRoomStatus", `${connectedCount} player(s) connected. Share the room code to invite more.`);
  $("adminStartBtn").disabled = connectedCount < 1 || gameRunning;
}

function sendToAll(payload) {
  players.forEach((player) => {
    if (player.connected && player.conn && player.conn.open) player.conn.send(payload);
  });
}

async function createRoom() {
  if (typeof Peer === "undefined") {
    setStatus("adminSetupStatus", "PeerJS could not load. Check your internet connection and refresh.");
    return;
  }
  $("createRoomBtn").disabled = true;
  setStatus("adminSetupStatus", "Connecting to the multiplayer service...");
  isHost = true;
  players = new Map();
  roomCode = makeRoomCode();
  hostPeerId = makePeerId(roomCode);
  peer = new Peer(hostPeerId);
  peer.on("open", (id) => {
    showConnection("Connected. Your room is ready.");
    $("roomCodeDisplay").textContent = roomCode;
    $("adminStartBtn").disabled = true;
    showPanel("adminRoom");
    setStatus("adminRoomStatus", "Room created! Waiting for players...");
    renderAdminPlayers();
    $("createRoomBtn").disabled = false;
  });
  peer.on("connection", (conn) => {
    conn.on("data", (data) => {
      if (!data || typeof data !== "object") return;
      if (data.type === "join" && gameRunning) {
        conn.send({ type: "join-rejected", reason: "This quiz has already started. Please join the next room." });
        conn.close();
      } else if (data.type === "join" && !gameRunning) {
        const name = String(data.name || "Player").trim().slice(0, 18);
        const normalized = name.toLowerCase();
        const duplicate = [...players.values()].some((p) => p.name.toLowerCase() === normalized && p.connected);
        if (!name || duplicate) {
          conn.send({ type: "join-rejected", reason: duplicate ? "That player name is already taken." : "Enter a valid player name." });
          conn.close();
          return;
        }
        const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const player = { id, name, conn, connected: true, score: 0, streak: 0, correct: 0, wrong: 0, answered: false, lastAnswer: "" };
        players.set(id, player);
        conn.send({ type: "joined", id, name });
        renderAdminPlayers();
        if (gameRunning) conn.send({ type: "game-in-progress" });
      } else if (data.type === "answer" && gameRunning) {
        handlePlayerAnswer(data, conn);
      }
    });
    conn.on("close", () => {
      players.forEach((player) => {
        if (player.conn === conn) player.connected = false;
      });
      renderAdminPlayers();
      updateAdminAnswerCount();
    });
  });
  peer.on("error", (error) => {
    console.error("PeerJS admin error:", error);
    setStatus("adminSetupStatus", error.type === "unavailable-id" ? "Room code collision. Click Create Game Room again." : "Could not create room. Please try again.");
    showConnection(`Connection error: ${error.type}`);
    destroyPeer();
    $("createRoomBtn").disabled = false;
  });
}

$("createRoomBtn").addEventListener("click", createRoom);

async function joinRoom() {
  const name = $("playerName").value.trim();
  const code = $("joinRoomCode").value.trim().toUpperCase();
  if (!name || name.length > 18 || !/^[A-Z0-9]{6}$/.test(code)) {
    setStatus("playerJoinStatus", "Enter a player name and a valid 6-character room code.");
    return;
  }
  if (typeof Peer === "undefined") {
    setStatus("playerJoinStatus", "PeerJS could not load. Check your internet connection and refresh.");
    return;
  }
  $("joinRoomBtn").disabled = true;
  setStatus("playerJoinStatus", "Connecting to room...");
  localPlayerName = name;
  roomCode = code;
  hostPeerId = makePeerId(code);
  peer = new Peer();
  peer.on("open", () => {
    playerConnection = peer.connect(hostPeerId, { reliable: true, serialization: "json" });
    playerConnection.on("open", () => {
      playerConnection.send({ type: "join", name: localPlayerName });
      showConnection("Connected to the room host.");
    });
    playerConnection.on("data", handlePlayerMessage);
    playerConnection.on("close", () => {
      showConnection("Disconnected from the host.");
      if (!$("leaderboardPanel").hidden) return;
      setStatus("playerJoinStatus", "The connection to the host was lost. Please rejoin if the game has not ended.");
    });
    playerConnection.on("error", (error) => setStatus("playerJoinStatus", `Connection error: ${error.type}`));
  });
  peer.on("error", (error) => {
    console.error("PeerJS player error:", error);
    setStatus("playerJoinStatus", error.type === "peer-unavailable" ? "Room not found. Check the code and try again." : "Could not connect. Please try again.");
    showConnection(`Connection error: ${error.type}`);
    $("joinRoomBtn").disabled = false;
  });
}
$("joinRoomBtn").addEventListener("click", joinRoom);

function handlePlayerMessage(data) {
  if (!data || typeof data !== "object") return;
  if (data.type === "joined") {
    localPlayerId = data.id;
    $("playerWelcome").textContent = `Welcome, ${data.name}! Room ${roomCode}. Wait for the administrator to start.`;
    showPanel("playerWait");
    $("joinRoomBtn").disabled = false;
  } else if (data.type === "join-rejected") {
    setStatus("playerJoinStatus", data.reason || "Could not join this room.");
    $("joinRoomBtn").disabled = false;
    destroyPeer();
  } else if (data.type === "question") {
    showPlayerQuestion(data);
  } else if (data.type === "reveal") {
    if (playerTimer) clearInterval(playerTimer);
    setStatus("playerFeedback", data.correct ? "Correct!" : `Correct answer: ${data.correctAnswer}`);
    $("playerAnswers").querySelectorAll("button").forEach((button) => {
      button.disabled = true;
      if (button.textContent === data.correctAnswer) button.classList.add("correct");
    });
  } else if (data.type === "leaderboard") {
  stopMpMusic();

  if (playerTimer) clearInterval(playerTimer);
    if (window.QAStore && QAStore.current()) {
      const mine = data.results.find(r => r.name.toLowerCase() === localPlayerName.toLowerCase());
      if (mine) QAStore.record({ score: mine.score, accuracy: mine.accuracy, mode: "Multiplayer" });
    }
    renderLeaderboard(data.results, true);
  } else if (data.type === "game-in-progress") {
    setStatus("playerJoinStatus", "The quiz has already started. Please wait for the next room.");
  } else if (data.type === "name-updated") {
    localPlayerName = data.name;
    $("playerWelcome").textContent = `Your player name was updated to ${data.name}. Wait for the administrator to start.`;
  } else if (data.type === "kicked") {
    setStatus("playerJoinStatus", "The administrator removed you from this room.");
    showPanel("playerJoin");
    destroyPeer();
    $("joinRoomBtn").disabled = false;
  }
}

function showPlayerQuestion(data) {
  startMpMusic();

  if (playerTimer) clearInterval(playerTimer);
  localAnswered = false;
  showPanel("playerGame");
  $("playerProgress").textContent = `Question ${data.index + 1} of ${data.total}`;
  $("playerQuestion").textContent = data.question;
  $("playerAnswers").textContent = "";
  setStatus("playerFeedback", "Choose your answer before time runs out.");
  let remaining = data.seconds || QUESTION_TIME;
  $("playerTimer").textContent = remaining;
  data.answers.forEach((answer) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = answer;
    button.addEventListener("click", () => {
      if (localAnswered || !playerConnection || !playerConnection.open) return;
      localAnswered = true;
      playerConnection.send({ type: "answer", index: data.index, answer });
      $("playerAnswers").querySelectorAll("button").forEach((b) => { b.disabled = true; });
      setStatus("playerFeedback", "Answer submitted! Waiting for other players...");
    });
    $("playerAnswers").appendChild(button);
  });
  playerTimer = setInterval(() => {
    remaining--;
    $("playerTimer").textContent = Math.max(remaining, 0);
    if (remaining <= 0) clearInterval(playerTimer);
  }, 1000);
}

$("adminStartBtn").addEventListener("click", startHostedQuiz);
async function startHostedQuiz() {
  const category = Number($("mpCategory").value);
  const difficulty = $("mpDifficulty").value;
  const count = Number($("mpCount").value);
  const connectedPlayers = [...players.values()].filter((p) => p.connected);
  if (!category || !Number.isInteger(count) || count < 1 || count > MAX_QUESTIONS || connectedPlayers.length < 1) return;
  $("adminStartBtn").disabled = true;
  setStatus("adminRoomStatus", "Loading quiz questions...");
  try {
    const data = await QAApi.questions({ count, category, difficulty });
    gameQuestions = data.map((item) => ({
      question: QAApi.clean(item.question),
      correctAnswer: QAApi.clean(item.correct_answer),
      answers: shuffle([QAApi.clean(item.correct_answer), ...item.incorrect_answers.map(QAApi.clean)])
    }));
    currentDifficulty = difficulty;
    players.forEach((p) => { p.score = 0; p.streak = 0; p.correct = 0; p.wrong = 0; p.answered = false; p.lastAnswer = ""; });
    currentIndex = 0;
    gameRunning = true;
    showPanel("adminGame");
    startMpMusic();
    beginHostQuestion();
  } catch (error) {
    setStatus("adminRoomStatus", error.message || "Could not load questions.");
    $("adminStartBtn").disabled = false;
  }
}

function beginHostQuestion() {
  if (currentIndex >= gameQuestions.length) { finishHostedQuiz(); return; }
  const question = gameQuestions[currentIndex];
  players.forEach((p) => { p.answered = false; p.lastAnswer = ""; });
  secondsLeft = QUESTION_TIME;
  $("adminProgress").textContent = `Question ${currentIndex + 1} of ${gameQuestions.length}`;
  $("adminQuestion").textContent = question.question;
  $("adminTimer").textContent = secondsLeft;
  sendToAll({ type: "question", index: currentIndex, total: gameQuestions.length, question: question.question, answers: question.answers, seconds: QUESTION_TIME });
  renderAdminLivePlayers();
  if (hostTimer) clearInterval(hostTimer);
  hostTimer = setInterval(() => {
    secondsLeft--;
    $("adminTimer").textContent = Math.max(secondsLeft, 0);
    if (secondsLeft <= 0) endHostQuestion();
  }, 1000);
}

function handlePlayerAnswer(data, conn) {
  if (!gameRunning || data.index !== currentIndex) return;
  const player = [...players.values()].find((p) => p.conn === conn && p.connected);
  if (!player || player.answered) return;
  const question = gameQuestions[currentIndex];
  if (!question.answers.includes(String(data.answer || ""))) return;
  player.answered = true;
  player.lastAnswer = String(data.answer || "");
  if (player.lastAnswer === question.correctAnswer) {
    const basePoints = currentDifficulty === "hard" ? 20 : currentDifficulty === "medium" ? 15 : 10;
    player.streak++;
    const bonus = player.streak > 0 && player.streak % 3 === 0 ? STREAK_BONUS : 0;
    player.score += basePoints + bonus;
    player.correct++;
  } else {
    player.streak = 0;
    player.wrong++;
  }
  renderAdminLivePlayers();
  updateAdminAnswerCount();
  const active = [...players.values()].filter((p) => p.connected);
  if (active.length > 0 && active.every((p) => p.answered)) endHostQuestion();
}

function updateAdminAnswerCount() {
  const active = [...players.values()].filter((p) => p.connected);
  const answered = active.filter((p) => p.answered).length;
  setStatus("adminAnswerCount", `${answered} of ${active.length} connected player(s) answered`);
}
function renderAdminLivePlayers() {
  const list = $("adminLivePlayers");
  list.textContent = "";
  players.forEach((p) => {
    const li = document.createElement("li");
    li.textContent = `${p.name}: ${p.answered ? "Answer submitted" : p.connected ? "Answering..." : "Disconnected"} | ${p.score} pts`;
    list.appendChild(li);
  });
  updateAdminAnswerCount();
}

function endHostQuestion() {
  if (!gameRunning || !hostTimer) return;
  clearInterval(hostTimer);
  hostTimer = null;
  const correctAnswer = gameQuestions[currentIndex].correctAnswer;
  players.forEach((p) => {
    if (p.connected && p.conn && p.conn.open) {
      p.conn.send({ type: "reveal", correctAnswer, correct: p.lastAnswer === correctAnswer });
    }
  });
  setStatus("adminAnswerCount", `Correct answer: ${correctAnswer}`);
  nextQuestionTimer = setTimeout(() => {
    currentIndex++;
    beginHostQuestion();
  }, 2200);
}

function finishHostedQuiz() {
  gameRunning = false;
  stopMpMusic();
  if (hostTimer) clearInterval(hostTimer);
  hostTimer = null;
  const results = [...players.values()].map((p) => ({
    name: p.name,
    score: Math.round(p.score + (p.score * 0.29)),
    baseScore: p.score,
    correct: p.correct,
    wrong: gameQuestions.length - p.correct,
    totalQuestions: gameQuestions.length,
    accuracy: gameQuestions.length ? Math.round((p.correct / gameQuestions.length) * 100) : 0
  })).sort((a, b) => b.score - a.score || b.correct - a.correct || a.name.localeCompare(b.name));
  results.forEach((result, index) => { result.rank = index + 1; });
  if (window.QAStore && QAStore.current()) {
    const mine = results.find(r => r.name.toLowerCase() === QAStore.current().username.toLowerCase());
    if (mine) QAStore.record({ score: mine.score, accuracy: mine.accuracy, mode: "Multiplayer" });
  }
  sendToAll({ type: "leaderboard", results });
  renderLeaderboard(results, false);
}

function renderLeaderboard(results, isPlayer) {
  showPanel("leaderboardPanel");
  const body = $("leaderboardBody");
  body.textContent = "";
  results.forEach((result) => {
    const row = document.createElement("tr");
    if (isPlayer && result.name.toLowerCase() === localPlayerName.toLowerCase()) row.classList.add("my-result-row");
    [result.rank, result.name, `${result.score} pts`, `${result.correct}/${result.totalQuestions || (result.correct + result.wrong)}`, `${result.accuracy}%`].forEach((value) => {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.appendChild(cell);
    });
    body.appendChild(row);
  });
  if (isPlayer) {
    const mine = results.find((r) => r.name.toLowerCase() === localPlayerName.toLowerCase());
    $("playerFinalMessage").textContent = mine ? `You finished at Rank #${mine.rank} with ${mine.score} points. Great job, ${mine.name}!` : "Quiz completed! Check the leaderboard below.";
  } else {
    $("playerFinalMessage").textContent = "Quiz completed. Here are the final player rankings.";
  }
  showConnection("Quiz finished.");
}

window.addEventListener("beforeunload", destroyPeer);
loadMpCategories();
