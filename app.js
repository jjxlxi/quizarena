"use strict";


const ID_PREFIX = "TRS";
const LIMIT = 27;
const RATE = 29;
const EASY_POINTS = 10;
const MEDIUM_POINTS = 15;
const HARD_POINTS = 20;
const STREAK_BONUS = 5;
const RETRY_DELAY = 650;
const REQUEST_INTERVAL = 5000;

const ALLOWED_STATUS = ["Expired", "Delivered", "Archived"];

let isLoading = false;
let requestNumber = 0;
let apiToken = "";
let requestQueue = Promise.resolve();
let lastRequestStartedAt = 0;
let nextId = 1;

let missedQuestions = [];
let answeredQuestions = 0;
let correctQuestions = 0;
let questions = [];
let currentQuestionIndex = 0;
let score = 0;
let streak = 0;
let countdown = 20;
let timerId = null;
let answerLocked = false;


const categorySelect = document.getElementById("category");
const message = document.getElementById("message");
const networkState = document.getElementById("networkState");
const inspector = document.getElementById("inspector");

const startBtn = document.getElementById("startBtn");
const setupSection = document.getElementById("setup");
const quizSection = document.getElementById("quiz");
const questionElement = document.getElementById("question");
const answersElement = document.getElementById("answers");
const progressElement = document.getElementById("progress");
const scoreElement = document.getElementById("score");
const streakElement = document.getElementById("streak");
const timerElement = document.getElementById("timer");
const feedbackElement = document.getElementById("feedback");
const nextBtn = document.getElementById("nextBtn");
const resultsSection = document.getElementById("results");
const scoreSummary = document.getElementById("scoreSummary");
const reviewList = document.getElementById("reviewList");
const newGameBtn = document.getElementById("newGameBtn");


function makeId() {
  const id = `${ID_PREFIX}-${String(nextId).padStart(4, "0")}`;
  nextId++;
  return id;
}

function isValidId(id) {
  return /^TRS-\d{4}$/.test(id);
}

function isValidStatus(status) {
  return ALLOWED_STATUS.includes(status);
}


const describeStatus = function(status) {
  switch (status) {
    case 200:
      return "Request successful";
    case 400:
      return "Bad request";
    case 404:
      return "Resource not found";
    case 500:
      return "Server error";
    default:
      return `HTTP status ${status}`;
  }
};


function logRequest(url, status, ok, details) {
  requestNumber++;

  const item = document.createElement("li");

  item.textContent =
    `Request #${requestNumber} | GET | ${url} | ` +
    `${status} | response.ok: ${ok} | ${details}`;

  inspector.appendChild(item);

  networkState.textContent = `Requests made: ${requestNumber}`;
}

function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}


function queuedFetch(url) {
  const queuedRequest = requestQueue.then(async () => {
    if (lastRequestStartedAt !== 0) {
      const elapsed = Date.now() - lastRequestStartedAt;
      const remainingWait = REQUEST_INTERVAL - elapsed;

      if (remainingWait > 0) {
        await wait(remainingWait);
      }
    }

    lastRequestStartedAt = Date.now();

    console.log(`[TRS] Sending queued API request: ${url}`);

    return fetch(url);
  });

  requestQueue = queuedRequest.then(
    () => undefined,
    () => undefined
  );

  return queuedRequest;
}

async function apiGet(url) {
  let attempt = 0;
  let delay = RETRY_DELAY;

  while (true) {
    let response;

    try {
      response = await queuedFetch(url);
    } catch (error) {
      console.error(
        `[TRS] Network failure on attempt ${attempt + 1}:`,
        error.message
      );

      if (attempt >= 3) {
        throw new Error("Network failure after 3 retries.");
      }

      await wait(delay);
      delay *= 2;
      attempt++;
      continue;
    }

    logRequest(
      url,
      response.status,
      response.ok,
      describeStatus(response.status)
    );

    if (response.status === 429) {
      if (attempt >= 3) {
        throw new Error("HTTP 429: Too many requests.");
      }

      await wait(Math.max(delay, 5000));
      delay *= 2;
      attempt++;
      continue;
    }

    if (!response.ok) {
      throw new Error(`HTTP error: ${response.status}`);
    }

    let data;

    try {
      data = await response.json();
    } catch {
      throw new Error("The server returned unusable JSON.");
    }

    if (
      data === null ||
      typeof data !== "object" ||
      Array.isArray(data)
    ) {
      throw new Error("The server returned an unusable response body.");
    }

    return data;
  }
}


async function requestToken() {
  const data = await apiGet(
    "https://opentdb.com/api_token.php?command=request"
  );

  if (data.response_code !== 0 || !data.token) {
    throw new Error("Could not obtain an API token.");
  }

  apiToken = data.token;

  console.log("[TRS] API token obtained.");
}


async function resetToken() {
  if (!apiToken) {
    await requestToken();
    return;
  }

  const url =
    "https://opentdb.com/api_token.php?command=reset" +
    `&token=${encodeURIComponent(apiToken)}`;

  const data = await apiGet(url);

  if (data.response_code !== 0) {
    throw new Error("Could not reset the API token.");
  }

  console.log("[TRS] API token reset.");
}


async function loadCategories() {
  categorySelect.textContent = "";

  const loadingOption = document.createElement("option");
  loadingOption.value = "";
  loadingOption.textContent = "Loading categories...";

  categorySelect.appendChild(loadingOption);

  try {
    const data = await apiGet(
      "https://opentdb.com/api_category.php"
    );
    
  
    if (
      !Array.isArray(data.trivia_categories) ||
      data.trivia_categories.length === 0
    ) {
      categorySelect.textContent = "";

      const emptyOption = document.createElement("option");
      emptyOption.value = "";
      emptyOption.textContent = "No categories available";

      categorySelect.appendChild(emptyOption);

      message.textContent =
        "No categories were returned by the API.";

      console.warn("[TRS] No categories available.");
      return;
    }

    categorySelect.textContent = "";

    data.trivia_categories.forEach((category) => {
      const option = document.createElement("option");

      option.value = category.id;
      option.textContent = category.name;

      categorySelect.appendChild(option);
    });

    console.log(
      "[TRS] Categories loaded:",
      data.trivia_categories.length
    );
  } catch (error) {
    categorySelect.textContent = "";

    const errorOption = document.createElement("option");
    errorOption.value = "";
    errorOption.textContent = "Unable to load categories";

    categorySelect.appendChild(errorOption);

    message.textContent =
      "Could not load categories. Check your internet and try again.";

    console.error(
      "[TRS] Could not load categories:",
      error.message
    );
  }
}


function cleanText(text) {
  const entities = {
    "&quot;": '"',
    "&#039;": "'",
    "&amp;": "&",
    "&lt;": "<",
    "&gt;": ">",
    "&eacute;": "é",
    "&ldquo;": "“",
    "&rdquo;": "”"
  };

  return text.replace(
    /&quot;|&#039;|&amp;|&lt;|&gt;|&eacute;|&ldquo;|&rdquo;/g,
    (entity) => entities[entity]
  );
}


function shuffleAnswers(answers) {
  const shuffled = [...answers];

  for (let i = shuffled.length - 1; i > 0; i--) {
    const randomIndex = Math.floor(Math.random() * (i + 1));

    const temporary = shuffled[i];
    shuffled[i] = shuffled[randomIndex];
    shuffled[randomIndex] = temporary;
  }

  return shuffled;
}


startBtn.addEventListener("click", startQuiz);

async function startQuiz() {
  if (isLoading) {
    return;
  }

  const category = Number(categorySelect.value);
  const difficulty = document.getElementById("difficulty").value;
  const count = Number(
    document.getElementById("questionCount").value
  );

  if (
    !category ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > LIMIT
  ) {
    message.textContent =
      `Choose a category and enter 1–${LIMIT} questions.`;
    return;
  }

  isLoading = true;
  startBtn.disabled = true;
  message.textContent = "Loading questions...";

  try {
    if (!apiToken) {
      await requestToken();
    }

    const url =
      `https://opentdb.com/api.php?amount=${count}` +
      `&category=${category}&difficulty=${difficulty}&type=multiple` +
      `&token=${encodeURIComponent(apiToken)}`;

    const data = await apiGet(url);

    switch (data.response_code) {
      case 0:
        if (
          !Array.isArray(data.results) ||
          data.results.length === 0
        ) {
          message.textContent =
            "No questions available for this selection. Try another category or difficulty.";
          return;
        }
        break;

      case 1:
        message.textContent =
          "No results found. Try fewer questions or another category.";
        return;

      case 2:
        message.textContent =
          "Invalid API parameters. Check your quiz selections.";
        return;

      case 3:
        try {
          await requestToken();

          message.textContent =
            "A new session token was created. Please click Start Quiz again.";
        } catch (error) {
          message.textContent =
            "Could not create a new session. Please try again.";

          console.error(
            "[TRS] Token request failed:",
            error.message
          );
        }
        return;

      case 4:
        try {
          await resetToken();

          message.textContent =
            "The session token was reset. Please click Start Quiz again.";
        } catch (error) {
          message.textContent =
            "Could not reset the session. Please try again.";

          console.error(
            "[TRS] Token reset failed:",
            error.message
          );
        }
        return;

      case 5:
        message.textContent =
          "The API rate limit was reached. Please wait a few seconds before trying again.";

        console.warn("[TRS] API rate limit reached.");
        return;

      default:
        message.textContent =
          `Unexpected API response code: ${data.response_code}. Please try again.`;

        console.warn(
          "[TRS] Unexpected response code:",
          data.response_code
        );
        return;
    }

    questions = data.results.map((item) => ({
      id: makeId(),
      question: cleanText(item.question),
      correctAnswer: cleanText(item.correct_answer),
      answeredCorrectly: false,
      answers: shuffleAnswers([
        cleanText(item.correct_answer),
        ...item.incorrect_answers.map(cleanText)
      ])
    }));

    currentQuestionIndex = 0;
    score = 0;
    streak = 0;
    missedQuestions = [];
    correctQuestions = 0;
    answeredQuestions = 0;

    scoreElement.textContent = score;
    streakElement.textContent = streak;
    message.textContent = "";

    setupSection.hidden = true;
    quizSection.hidden = false;
    resultsSection.hidden = true;

    showQuestion();
  } catch (error) {
    message.textContent =
      "Unable to load questions. Please try again.";

    console.error(
      "[TRS] Could not start the quiz:",
      error.message
    );
  } finally {
    isLoading = false;
    startBtn.disabled = false;
  }
}


function showQuestion() {
  answerLocked = false;
  countdown = 20;

  const currentQuestion = questions[currentQuestionIndex];

  questionElement.textContent = currentQuestion.question;

  progressElement.textContent =
    `Question ${currentQuestionIndex + 1} of ${questions.length}`;

  timerElement.textContent = `Time: ${countdown}s`;
  feedbackElement.textContent = "";
  answersElement.textContent = "";

  nextBtn.disabled = true;
  nextBtn.hidden = false;

  currentQuestion.answers.forEach((answer) => {
    const button = document.createElement("button");

    button.type = "button";
    button.textContent = answer;

    button.addEventListener("click", () => {
      checkAnswer(answer, button);
    });

    answersElement.appendChild(button);
  });

  startTimer();
}


function playAnswerSound(isCorrect) {
  const AudioContextClass =
    window.AudioContext || window.webkitAudioContext;

  if (!AudioContextClass) {
    return;
  }

  const audioContext = new AudioContextClass();

  function playTone(frequency, startTime, duration, volume, type) {
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, startTime);

    oscillator.connect(gain);
    gain.connect(audioContext.destination);

    gain.gain.setValueAtTime(volume, startTime);

    gain.gain.setTargetAtTime(
      0.001,
      startTime + duration * 0.7,
      duration * 0.1
    );

    oscillator.start(startTime);
    oscillator.stop(startTime + duration);
  }

  const now = audioContext.currentTime;

  if (isCorrect) {
    playTone(880, now, 0.22, 0.9, "sine");
    playTone(1175, now + 0.18, 0.28, 0.9, "sine");
    playTone(1480, now + 0.36, 0.32, 0.9, "sine");
  } else {
    playTone(180, now, 0.3, 0.9, "sawtooth");
    playTone(130, now + 0.25, 0.35, 0.9, "sawtooth");
  }

  setTimeout(() => {
    audioContext.close();
  }, 1000);
}


function checkAnswer(selectedAnswer, selectedButton) {
  if (answerLocked) {
    return;
  }

  answerLocked = true;

  const currentQuestion = questions[currentQuestionIndex];
  const buttons = answersElement.querySelectorAll("button");

  buttons.forEach((button) => {
    button.disabled = true;

    if (button.textContent === currentQuestion.correctAnswer) {
      button.classList.add("correct");
    }
  });

  if (selectedAnswer === currentQuestion.correctAnswer) {
  playAnswerSound(true);

  const difficulty =
    document.getElementById("difficulty").value;

  let pointsEarned;

  switch (difficulty) {
    case "easy":
      pointsEarned = EASY_POINTS;
      break;

    case "medium":
      pointsEarned = MEDIUM_POINTS;
      break;

    case "hard":
      pointsEarned = HARD_POINTS;
      break;

    default:
      pointsEarned = EASY_POINTS;
  }

  streak++;

  let streakBonus = 0;

  if (streak > 0 && streak % 3 === 0) {
    streakBonus = STREAK_BONUS;
  }

  pointsEarned += streakBonus;
  score += pointsEarned;
  currentQuestion.answeredCorrectly = true;
  correctQuestions++;

  selectedButton.classList.add("correct");

  feedbackElement.textContent =
    streakBonus > 0
      ? `Correct! +${pointsEarned} points (${streakBonus} streak bonus)!`
      : `Correct! +${pointsEarned} points!`;
} else {
    playAnswerSound(false);

    streak = 0;
    selectedButton.classList.add("incorrect");

    missedQuestions.push(currentQuestion);

    feedbackElement.textContent =
      "Incorrect! Correct answer: " +
      currentQuestion.correctAnswer;
  }

  answeredQuestions++;

  scoreElement.textContent = score;
  streakElement.textContent = streak;

  nextBtn.disabled = false;

  stopTimer();
}



function startTimer() {
  stopTimer();

  countdown = 20;
  timerElement.textContent = `Time: ${countdown}s`;

  const currentIndex = currentQuestionIndex;

  function tick() {
    if (
      currentIndex !== currentQuestionIndex ||
      answerLocked ||
      timerId === null
    ) {
      return;
    }

    countdown--;
    timerElement.textContent = `Time: ${countdown}s`;

    if (countdown <= 0) {
      timerId = null;
      answerLocked = true;

      const currentQuestion = questions[currentQuestionIndex];

      streak = 0;
      missedQuestions.push(currentQuestion);
      answeredQuestions++;

      const buttons = answersElement.querySelectorAll("button");

      buttons.forEach((button) => {
        button.disabled = true;

        if (button.textContent === currentQuestion.correctAnswer) {
          button.classList.add("correct");
        }
      });

      playAnswerSound(false);
      streakElement.textContent = streak;

      feedbackElement.textContent =
        "Time's up! Correct answer: " +
        currentQuestion.correctAnswer;

      nextBtn.disabled = false;
      timerElement.textContent = "Time: 0s";
      return;
    }

    timerId = setTimeout(tick, 1000);
  }

  timerId = setTimeout(tick, 1000);
}


function stopTimer() {
  if (timerId !== null) {
    clearTimeout(timerId);
    timerId = null;
  }
}


function nextQuestion() {
  if (!answerLocked) {
    return;
  }

  currentQuestionIndex++;

  if (currentQuestionIndex < questions.length) {
    showQuestion();
  } else {
    finishQuiz();
  }
}

nextBtn.addEventListener("click", nextQuestion);


function createElement(tagName, className, textContent) {
  const element = document.createElement(tagName);

  if (className) {
    element.className = className;
  }

  if (textContent !== undefined) {
    element.textContent = textContent;
  }

  return element;
}


function buildResultsSummary(
  correct,
  wrong,
  baseScore,
  bonus,
  finalScore,
  accuracy
) {
  if (!scoreSummary) {
    console.error(
      '[TRS] Missing required HTML element: "#scoreSummary".'
    );
    return;
  }

  
  scoreSummary.textContent = "";
  scoreSummary.className = "score-summary";

  const title = createElement(
    "h2",
    "results-title",
    "Your Quiz Results"
  );

  const layout = createElement("div", "results-layout");
  const left = createElement("div", "results-left");
  const stats = createElement("div", "answer-stats");

  const correctStat = createElement(
    "div",
    "answer-stat correct-stat"
  );

  correctStat.append(
    createElement("p", "stat-label", "Correct Answers"),
    createElement("h3", "stat-value", String(correct))
  );

  const wrongStat = createElement(
    "div",
    "answer-stat wrong-stat"
  );

  wrongStat.append(
    createElement("p", "stat-label", "Wrong Answers"),
    createElement("h3", "stat-value", String(wrong))
  );

  stats.append(correctStat, wrongStat);

  const breakdown = createElement("div", "score-breakdown");

  const baseRow = createElement("div", "score-row");

  baseRow.append(
    createElement("span", "", "Base Score"),
    createElement("strong", "", `${baseScore} pts`)
  );

  const bonusRow = createElement("div", "score-row");

  bonusRow.append(
    createElement("span", "", `${RATE}% Bonus`),
    createElement("strong", "", `+${bonus.toFixed(1)} pts`)
  );

  const finalRow = createElement("div", "final-score-row");

  finalRow.append(
    createElement("span", "", "Final Score"),
    createElement("strong", "", `${finalScore} pts`)
  );

  breakdown.append(baseRow, bonusRow, finalRow);
  left.append(stats, breakdown);

  const accuracySection = createElement(
    "div",
    "accuracy-section"
  );

  const circle = createElement("div", "accuracy-circle");
  circle.id = "accuracyCircle";

  circle.setAttribute("role", "img");
  circle.setAttribute(
    "aria-label",
    `Quiz accuracy: ${accuracy}%`
  );

  
  circle.style.setProperty("--accuracy", `${accuracy}%`);

  const inner = createElement("div", "accuracy-inner");

  inner.append(
    createElement("strong", "", `${accuracy}%`),
    createElement("span", "", "Accuracy")
  );

  circle.appendChild(inner);

  accuracySection.append(
    circle,
    createElement("p", "overall-accuracy", "Overall Accuracy")
  );

  layout.append(left, accuracySection);
  scoreSummary.append(title, layout);
}


function finishQuiz() {
  stopTimer();

  quizSection.hidden = true;
  resultsSection.hidden = false;

  
const totalQuestions = questions.length;

const correctTotal = questions.reduce(
  (total, question) =>
    total + (question.answeredCorrectly ? 1 : 0),
  0
);

const wrongAnswers = totalQuestions - correctTotal;

const accuracy = totalQuestions > 0
  ? Math.round((correctTotal / totalQuestions) * 100)
  : 0;


  const baseScore = score;
  const bonus = baseScore * (RATE / 100);
  const finalScore = Math.round(baseScore + bonus);

  buildResultsSummary(
  correctTotal,
  wrongAnswers,
  baseScore,
  bonus,
  finalScore,
  accuracy
);

  
  const oldFinalScore = document.getElementById("finalScore");
  const oldAccuracy = document.getElementById("accuracy");

  if (oldFinalScore) {
    oldFinalScore.hidden = true;
  }

  if (oldAccuracy) {
    oldAccuracy.hidden = true;
  }

  
  const questionsToReview = questions.filter(
  (question) =>
    missedQuestions.some((missed) => missed.id === question.id)
);
  reviewList.textContent = "";

  if (questionsToReview.length === 0) {
    const item = document.createElement("li");

    item.textContent = "Great job! No missed questions.";

    reviewList.appendChild(item);
  } else {
    questionsToReview.forEach((question) => {
      const item = document.createElement("li");

      const questionText = createElement(
        "strong",
        "",
        question.question
      );

      const answerText = createElement(
        "p",
        "",
        `Correct answer: ${question.correctAnswer}`
      );

      item.append(questionText, answerText);
      reviewList.appendChild(item);
    });
  }

  console.log(
    `[TRS] Quiz completed. Correct: ${correctTotal}, ` +
    `Wrong: ${wrongAnswers}, Base score: ${baseScore}, ` +
    `Bonus: ${bonus.toFixed(1)}, Final score: ${finalScore}, ` +
    `Accuracy: ${accuracy}%`
  );
  window.dispatchEvent(new CustomEvent("qa:solo-complete", {
    detail: { score: finalScore, baseScore, correct: correctTotal,
      wrong: wrongAnswers, total: totalQuestions, accuracy }
  }));
}


newGameBtn.addEventListener("click", () => {
  stopTimer();

  resultsSection.hidden = true;
  setupSection.hidden = false;

  message.textContent = "";
  feedbackElement.textContent = "";
  timerElement.textContent = "Time: 20s";

  nextBtn.disabled = true;

  questions = [];
  missedQuestions = [];
  currentQuestionIndex = 0;
  correctQuestions = 0;
  answeredQuestions = 0;
  score = 0;
  streak = 0;
  countdown = 20;
  answerLocked = false;

  scoreElement.textContent = "0";
  streakElement.textContent = "0";
  answersElement.textContent = "";
  questionElement.textContent = "";
  progressElement.textContent = "";

  
  const oldFinalScore = document.getElementById("finalScore");
  const oldAccuracy = document.getElementById("accuracy");

  if (oldFinalScore) {
    oldFinalScore.hidden = false;
    oldFinalScore.textContent = "";
  }

  if (oldAccuracy) {
    oldAccuracy.hidden = false;
    oldAccuracy.textContent = "";
  }
});


loadCategories();

requestToken().catch((error) => {
  console.error("[TRS] Token setup failed:", error.message);
});
