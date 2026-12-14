/* CrossPoint browser plugin: Z-Library search and EPUB download. */
CrossPoint.registerPlugin((container, api) => {
  const PLUGIN = "zlibrary";
  const SESSION_KEY = `crosspoint:${PLUGIN}:session`;
  const BASE_KEY = `crosspoint:${PLUGIN}:base`;

  const style = document.createElement("style");
  style.textContent = `
    .zl-wrap { font: inherit; max-width: 760px; margin: 0 auto; padding: 1rem; }
    .zl-wrap h2 { margin: 0 0 .4rem; }
    .zl-muted { opacity: .75; font-size: .92em; }
    .zl-row { display: flex; gap: .55rem; flex-wrap: wrap; margin: .65rem 0; }
    .zl-row label { display: block; flex: 1 1 220px; }
    .zl-row input { box-sizing: border-box; width: 100%; padding: .55rem; }
    .zl-row button, .zl-result button { padding: .5rem .75rem; }
    .zl-status { min-height: 1.4em; margin: .7rem 0; }
    .zl-result { border-top: 1px solid #8886; padding: .7rem 0; }
    .zl-result-title { font-weight: 600; }
  `;
  container.appendChild(style);

  const root = document.createElement("section");
  root.className = "zl-wrap";
  root.innerHTML = `
    <h2>Z-Library</h2>
    <p class="zl-muted">Sign in, search your account’s catalog, and save an EPUB to the reader’s SD card.</p>
    <div class="zl-row">
      <label>Service address
        <input data-role="base" type="url" inputmode="url" placeholder="https://your-zlibrary-domain">
      </label>
    </div>
    <div class="zl-row">
      <label>Email
        <input data-role="email" type="email" autocomplete="username">
      </label>
      <label>Password
        <input data-role="password" type="password" autocomplete="current-password">
      </label>
    </div>
    <div class="zl-row">
      <button data-role="signin">Sign in</button>
      <button data-role="signout" type="button">Forget session</button>
    </div>
    <p class="zl-muted">The plugin does not save credentials. You may instead add a local credentials.json file; that file is plaintext on the SD card. The session stays in this browser tab.</p>
    <div class="zl-row">
      <label>Search books
        <input data-role="query" type="search" placeholder="Title, author, or ISBN">
      </label>
      <button data-role="search" type="button">Search</button>
    </div>
    <div class="zl-row">
      <label>Language (optional)
        <select data-role="language">
          <option value="">Any language</option>
          <option value="english">English</option>
          <option value="dutch">Dutch</option>
          <option value="german">German</option>
          <option value="french">French</option>
          <option value="spanish">Spanish</option>
          <option value="italian">Italian</option>
          <option value="portuguese">Portuguese</option>
          <option value="russian">Russian</option>
          <option value="chinese">Chinese</option>
          <option value="japanese">Japanese</option>
        </select>
      </label>
    </div>
    <div class="zl-row">
      <button data-role="previous" type="button" disabled>Previous page</button>
      <span data-role="page" class="zl-muted">Page 1</span>
      <button data-role="next" type="button" disabled>Next page</button>
    </div>
    <div data-role="status" class="zl-status" role="status" aria-live="polite"></div>
    <div data-role="results"></div>
  `;
  container.appendChild(root);

  const $ = (role) => root.querySelector(`[data-role="${role}"]`);
  const baseInput = $("base");
  const emailInput = $("email");
  const passwordInput = $("password");
  const queryInput = $("query");
  const languageInput = $("language");
  const status = $("status");
  const results = $("results");
  const pageLabel = $("page");
  let currentPage = 1;
  let lastQuery = "";

  baseInput.value = localStorage.getItem(BASE_KEY) || "";

  async function loadLocalCredentials() {
    try {
      const url = `/plugin?name=${encodeURIComponent(PLUGIN)}&file=credentials.json`;
      const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
      if (!response.ok) return;
      const config = JSON.parse(await response.text());
      if (typeof config.baseUrl === "string" && config.baseUrl.trim()) baseInput.value = config.baseUrl.trim();
      if (typeof config.email === "string") emailInput.value = config.email;
      if (typeof config.password === "string") passwordInput.value = config.password;
      setStatus("Loaded credentials.json from the SD card. It contains a plaintext password.");
    } catch (_) {
      setStatus("Could not read credentials.json. Check that it is valid JSON.", true);
    }
  }

  function setStatus(message, isError = false) {
    status.textContent = message;
    status.style.color = isError ? "#b00020" : "";
  }

  function baseUrl() {
    const raw = baseInput.value.trim().replace(/\/+$/, "");
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") throw new Error("Use an HTTPS service address.");
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error("Enter only the base address, without credentials or URL parameters.");
    }
    return parsed.origin;
  }

  function readSession() {
    try {
      const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) || "null");
      if (session && /^\d+$/.test(String(session.userId)) && typeof session.userKey === "string" && session.userKey) {
        return session;
      }
    } catch (_) { /* Ignore damaged tab-local state. */ }
    return null;
  }

  function cookieHeader(session) {
    return `remix_userid=${encodeURIComponent(session.userId)}; remix_userkey=${encodeURIComponent(session.userKey)}`;
  }

  function parseJson(body, context) {
    try { return JSON.parse(body); }
    catch (_) { throw new Error(`${context}: the service returned a non-JSON response.`); }
  }

  function headerValues(headers, targetName) {
    if (!Array.isArray(headers)) return [];
    return headers
      .filter((pair) => Array.isArray(pair) && String(pair[0]).toLowerCase() === targetName.toLowerCase())
      .map((pair) => String(pair[1]));
  }

  function sessionFromResponse(data, headers) {
    const user = userFrom(data || {});
    let userId = user.remix_userid || user.id || user.user_id;
    let userKey = user.remix_userkey || user.userKey || user.user_key;
    for (const cookie of headerValues(headers, "set-cookie")) {
      const firstPart = cookie.split(";", 1)[0];
      const separator = firstPart.indexOf("=");
      if (separator < 0) continue;
      const name = firstPart.slice(0, separator).trim().toLowerCase();
      const value = decodeURIComponent(firstPart.slice(separator + 1).trim());
      if (name === "remix_userid") userId = userId || value;
      if (name === "remix_userkey") userKey = userKey || value;
    }
    if (userId && userKey) return { userId: String(userId), userKey: String(userKey) };
    return null;
  }

  function apiError(data, fallback) {
    return (data && (data.error || data.message || (data.response && data.response.message))) || fallback;
  }

  async function relayJson(method, url, headers, body, context) {
    const response = await api.relay(method, url, headers, body);
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`${context} failed (HTTP ${response.status}). Check the service address or try again later.`);
    }
    const data = parseJson(response.body, context);
    if (data.success === 0 || data.success === false || data.response?.validationError) {
      throw new Error(apiError(data, `${context} was rejected.`));
    }
    return data;
  }

  function userFrom(data) {
    return data?.user || data?.response?.user || data?.data?.user || data?.response || data;
  }

  async function signIn() {
    const base = baseUrl();
    const email = emailInput.value.trim();
    const password = passwordInput.value;
    if (!email || !password) throw new Error("Enter your account email and password.");
    localStorage.setItem(BASE_KEY, base);
    setStatus("Signing in…");

    const body = new URLSearchParams({ email, password }).toString();
    const headers = {
      "Accept": "application/json",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "X-Requested-With": "XMLHttpRequest"
    };
    let session;
    let loginError;
    // The maintained KOReader plugin uses the website RPC login because the EAPI login
    // has rejected valid accounts on some domains. Capture only the resulting session.
    try {
      const response = await api.relay("POST", `${base}/rpc.php`, headers, body);
      if (response.status >= 300 && response.status < 400) {
        throw new Error(`The sign-in address redirected (HTTP ${response.status}). Use the final HTTPS service address and try again.`);
      }
      let data = {};
      if (response.status >= 200 && response.status < 300) {
        try { data = JSON.parse(response.body); } catch (_) { /* Cookie headers may still contain the session. */ }
      } else {
        throw new Error(`Sign-in failed (HTTP ${response.status}).`);
      }
      if (data.success === 0 || data.success === false || data.response?.validationError) {
        throw new Error(apiError(data, "The service rejected the sign-in."));
      }
      session = sessionFromResponse(data, response.headers);
      if (!session) throw new Error("The sign-in response did not include a usable session.");
    } catch (error) {
      loginError = error;
    }
    if (!session) {
      try {
        const data = await relayJson("POST", `${base}/eapi/user/login`, headers, body, "Sign-in");
        session = sessionFromResponse(data, []);
      } catch (_) {
        throw loginError || new Error("Sign-in failed. Check the service address and account details.");
      }
    }
    if (!session) throw new Error("Sign-in did not return the session fields required by the API.");
    session.base = base;
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    passwordInput.value = "";
    setStatus("Signed in for this browser tab. Search for a book to continue.");
  }

  async function searchBooks(page = 1) {
    const session = readSession();
    if (!session) throw new Error("Sign in first. The session lasts for this browser tab.");
    const query = queryInput.value.trim();
    if (!query) throw new Error("Enter a title, author, or ISBN to search.");
    if (page === 1 || query !== lastQuery) currentPage = 1;
    else currentPage = page;
    lastQuery = query;
    localStorage.setItem(BASE_KEY, session.base);
    results.replaceChildren();
    setStatus("Searching…");

    const form = new URLSearchParams({ message: query, page: String(currentPage), limit: "10", "extensions[]": "epub" });
    if (languageInput.value) form.append("languages[]", languageInput.value);
    const data = await relayJson("POST", `${session.base}/eapi/book/search`, {
      "Accept": "application/json",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      "Cookie": cookieHeader(session),
      "User-Agent": "CrossPoint-ZLibrary/0.1"
    }, form.toString(), "Search");

    const books = data.books || data.data?.books || data.response?.books || [];
    if (!Array.isArray(books) || books.length === 0) {
      $("previous").disabled = currentPage <= 1;
      $("next").disabled = true;
      pageLabel.textContent = `Page ${currentPage}`;
      setStatus("No EPUB results found.");
      return;
    }
    $("previous").disabled = currentPage <= 1;
    $("next").disabled = books.length < 10;
    pageLabel.textContent = `Page ${currentPage}`;
    setStatus(`${books.length} result${books.length === 1 ? "" : "s"}.`);
    for (const book of books) {
      if (!book || !book.id || !book.hash || !book.title) continue;
      const ext = String(book.extension || book.ext || "epub").replace(/^\./, "").toLowerCase();
      if (ext !== "epub") continue;
      const row = document.createElement("article");
      row.className = "zl-result";
      const title = document.createElement("div");
      title.className = "zl-result-title";
      title.textContent = book.title;
      const details = document.createElement("div");
      details.className = "zl-muted";
      details.textContent = [book.author, ext.toUpperCase(), book.filesizeString].filter(Boolean).join(" · ");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Download EPUB";
      button.addEventListener("click", () => downloadBook(book, button).catch((error) => setStatus(error.message, true)));
      row.append(title, details, button);
      results.appendChild(row);
    }
  }

  function safeFilePart(value) {
    const cleaned = String(value || "book")
      .normalize("NFKC")
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/g, "")
      .slice(0, 100);
    return cleaned || "book";
  }

  async function downloadBook(book, button) {
    const session = readSession();
    if (!session) throw new Error("Your tab session expired. Sign in again.");
    button.disabled = true;
    setStatus(`Getting the download link for “${book.title}”…`);
    try {
      const data = await relayJson("GET", `${session.base}/eapi/book/${encodeURIComponent(book.id)}/${encodeURIComponent(book.hash)}/file`, {
        "Accept": "application/json",
        "Cookie": cookieHeader(session),
        "User-Agent": "CrossPoint-ZLibrary/0.1"
      }, undefined, "Preparing download");
      const link = data.file?.downloadLink || data.downloadLink || data.url || data.link;
      if (!link) throw new Error(apiError(data, "The service did not return a download link."));

      const downloadUrl = new URL(link, `${session.base}/`);
      if (downloadUrl.protocol !== "https:" || downloadUrl.username || downloadUrl.password) {
        throw new Error("The service returned an unsafe download address; no file was downloaded.");
      }
      const destination = `/Books/Z-Library/${safeFilePart(book.title)}.epub`;
      setStatus(`Downloading “${book.title}” to the X4 Pro…`);
      const result = await api.fetchToSd(downloadUrl.href, destination, {
        "User-Agent": "CrossPoint-ZLibrary/0.1"
      });
      if (result.status < 200 || result.status >= 300 || result.complete === false) {
        throw new Error(result.error || `Download failed (HTTP ${result.status || "?"}).`);
      }
      setStatus(`Saved to ${destination}.`);
    } finally {
      button.disabled = false;
    }
  }

  $("signin").addEventListener("click", async () => {
    try { await signIn(); }
    catch (error) { setStatus(error.message || "Sign-in failed.", true); }
  });

  $("signout").addEventListener("click", () => {
    sessionStorage.removeItem(SESSION_KEY);
    passwordInput.value = "";
    results.replaceChildren();
    setStatus("Forgot the session for this tab.");
  });

  $("search").addEventListener("click", async () => {
    try { await searchBooks(1); }
    catch (error) { setStatus(error.message || "Search failed.", true); }
  });

  $("previous").addEventListener("click", async () => {
    if (currentPage <= 1) return;
    try { await searchBooks(currentPage - 1); }
    catch (error) { setStatus(error.message || "Search failed.", true); }
  });

  $("next").addEventListener("click", async () => {
    try { await searchBooks(currentPage + 1); }
    catch (error) { setStatus(error.message || "Search failed.", true); }
  });

  queryInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") $("search").click();
  });

  loadLocalCredentials();
});
