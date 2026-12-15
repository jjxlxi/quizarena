"use strict";
/* Shared OpenTDB helper for the added multiplayer feature.
   The original app.js keeps its existing queue/retry/token implementation. */
window.QAApi = (() => {
  const TOKEN_REQUEST = "https://opentdb.com/api_token.php?command=request";
  const TOKEN_RESET = "https://opentdb.com/api_token.php?command=reset";
  const CATEGORY_URL = "https://opentdb.com/api_category.php";
  const QUESTION_URL = "https://opentdb.com/api.php?amount=";
  let token = "";
  let queue = Promise.resolve();
  let lastRequestAt = 0;
  const INTERVAL = 5000;

  const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  async function queuedFetch(url) {
    const job = queue.then(async () => {
      const remaining = INTERVAL - (Date.now() - lastRequestAt);
      if (lastRequestAt && remaining > 0) await wait(remaining);
      lastRequestAt = Date.now();
      return fetch(url);
    });
    queue = job.then(() => undefined, () => undefined);
    return job;
  }
  async function get(url) {
    let attempt = 0, delay = 650;
    while (true) {
      let response;
      try { response = await queuedFetch(url); }
      catch (e) {
        if (attempt++ >= 3) throw new Error("Network failure after retries.");
        await wait(delay); delay *= 2; continue;
      }
      if (response.status === 429) {
        if (attempt++ >= 3) throw new Error("OpenTDB rate limit reached. Wait before retrying.");
        await wait(Math.max(delay, 5000)); delay *= 2; continue;
      }
      if (!response.ok) throw new Error(`OpenTDB HTTP error: ${response.status}`);
      const data = await response.json();
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid OpenTDB response.");
      return data;
    }
  }
  async function requestToken() {
    const data = await get(TOKEN_REQUEST);
    if (data.response_code !== 0 || !data.token) throw new Error("Could not obtain OpenTDB token.");
    token = data.token;
    return token;
  }
  async function resetToken() {
    if (!token) return requestToken();
    const data = await get(`${TOKEN_RESET}&token=${encodeURIComponent(token)}`);
    if (data.response_code !== 0) throw new Error("Could not reset OpenTDB token.");
    return token;
  }
  async function categories() {
    const data = await get(CATEGORY_URL);
    if (!Array.isArray(data.trivia_categories)) throw new Error("Categories unavailable.");
    return data.trivia_categories;
  }
  async function questions({count, category, difficulty}) {
    if (!token) await requestToken();
    const url = `${QUESTION_URL}${encodeURIComponent(count)}&category=${encodeURIComponent(category)}&difficulty=${encodeURIComponent(difficulty)}&type=multiple&token=${encodeURIComponent(token)}`;
    let data = await get(url);
    if (data.response_code === 3) { await requestToken(); data = await get(url.replace(/token=[^&]+/, `token=${encodeURIComponent(token)}`)); }
    if (data.response_code === 4) { await resetToken(); data = await get(url.replace(/token=[^&]+/, `token=${encodeURIComponent(token)}`)); }
    if (data.response_code !== 0 || !Array.isArray(data.results) || !data.results.length) {
      const messages = {1:"No questions found for this selection.",2:"Invalid quiz settings.",5:"OpenTDB rate limit reached."};
      throw new Error(messages[data.response_code] || `OpenTDB response code ${data.response_code}.`);
    }
    return data.results;
  }
  function clean(text) {
    const el = document.createElement("textarea");
    el.innerHTML = text;
    return el.value;
  }
  return { get, requestToken, resetToken, categories, questions, clean,
    endpoints: { TOKEN_REQUEST, TOKEN_RESET, CATEGORY_URL, QUESTION_URL } };
})();