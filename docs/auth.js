/* Sign-in for the site: Google OAuth plus plain email + password, on Supabase.
 *
 * Deliberately self-contained. It owns the header account control and the
 * dialog, and touches nothing the router in app.js renders, so topic pages and
 * demos behave the same whether or not anyone is signed in.
 *
 * Nothing here gates the content. The visualizations stay open to everyone -
 * an account exists so progress can be saved later, not to put a wall in front
 * of a student who is stuck at 11pm.
 */
const cfg = window.SUPABASE_CONFIG || {};
const configured = Boolean(cfg.url && cfg.anonKey);

// A reader who never signs in should not pay for the sign-in library, so
// supabase-js is fetched on demand: when the dialog opens, or (checked
// synchronously below, without loading anything) when a stored session says
// this browser is already signed in. From then on the browser asks esm.sh for
// the library and Supabase for the account. The one request to another company
// on every visit is boot.js: the fonts, from Google. privacy.js tells students.
//
// One exact version, so the code that handles passwords only changes when
// somebody changes this line and tries sign-in, sign-out and password reset.
// It must be 2.119.0 or newer: older ones keep the session when "Sign out" is
// pressed without a connection.
const LIBRARY = "https://esm.sh/@supabase/supabase-js@2.120.0";
const LIBRARY_MS = 10000;
const REQUEST_MS = 15000;
const STORAGE_KEY = configured
  ? "sb-" + new URL(cfg.url).hostname.split(".")[0] + "-auth-token"
  : "";

function hasStoredSession() {
  try { return Boolean(localStorage.getItem(STORAGE_KEY)); } catch (e) { return false; }
}

function storedUserId() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)).user.id || ""; } catch (e) { return ""; }
}

function isAuthCallbackUrl() {
  return /[?&#](code|access_token|refresh_token|error)=/.test(location.search + location.hash);
}

// Read before the library tidies the address.
const returning = isAuthCallbackUrl();

// Google only gets the plain address, so the page the student pressed the
// button on waits here until they are back.
const RETURN_KEY = "slimeib:auth-return";
function takeReturnPage() {
  try {
    const page = sessionStorage.getItem(RETURN_KEY) || "";
    sessionStorage.removeItem(RETURN_KEY);
    return page;
  } catch (e) { return ""; }
}

const slot = document.getElementById("account");
const dlg = document.getElementById("auth-dialog");
const form = document.getElementById("auth-form");
const emailEl = document.getElementById("auth-email");
const passEl = document.getElementById("auth-password");
const submitBtn = document.getElementById("auth-submit");
const googleBtn = document.getElementById("auth-google");
const msgEl = document.getElementById("auth-msg");
const titleEl = document.getElementById("auth-title");
const switchBtn = document.getElementById("auth-switch");
const switchTxt = document.getElementById("auth-switch-text");
const resetBtn = document.getElementById("auth-reset");
const setupEl = document.getElementById("auth-setup");
const orRow = document.getElementById("auth-or");
const switchRow = document.getElementById("auth-switch-row");
const emailLabel = document.getElementById("auth-email-label");
const passLabel = document.getElementById("auth-password-label");
const ageLine = document.getElementById("auth-age");

let supabase = null;
let currentUser = null;
let headerSprite = "";
let loading = null;
let loads = 0;
let recovering = returning;

// A request that gets no answer is called off, so no button waits for ever.
function timedFetch(input, init) {
  if (typeof AbortController !== "function") return fetch(input, init);
  const stop = new AbortController();
  const outer = init && init.signal;
  if (outer) {
    if (outer.aborted) stop.abort();
    else outer.addEventListener("abort", () => stop.abort());
  }
  // A whole history on a slow line takes longer, see sendMs() in account.js.
  // It ends its reading of a long history by itself.
  const size = init && typeof init.body === "string" ? init.body.length : 0;
  const reads = outer && !size && /\/learner_state\?/.test(String(input));
  const timer = setTimeout(() => stop.abort(), reads ? 300000 : REQUEST_MS + size / 5);
  return fetch(input, Object.assign({}, init, { signal: stop.signal })).finally(() => clearTimeout(timer));
}

function loadLibrary() {
  // Some browsers remember a download that failed, so the next try has its own address.
  const address = loads ? LIBRARY + "?retry=" + loads : LIBRARY;
  loads++;
  return new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error("timeout")), LIBRARY_MS);
    import(address).then(ok, no).finally(() => clearTimeout(timer));
  });
}

// Resolves to a ready client. A failed load is forgotten, so the next press tries again.
function client() {
  if (supabase) return Promise.resolve(supabase);
  if (loading) return loading;
  loading = loadLibrary().then(function (mod) {
    supabase = mod.createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: "pkce"
      },
      global: { fetch: timedFetch }
    });
    // Fires on every sign-in, sign-out and token refresh, so this is the only
    // place the header is painted and it cannot drift from the real session.
    supabase.auth.onAuthStateChange(function (event, session) {
      // The first report without a session decides nothing: the address may
      // still be read, or the server may be out of reach. begin() decides.
      if (event === "INITIAL_SESSION" && !session) return;

      if (session && session.user) applySignedIn(session.user);
      else applySignedOut();

      // A reset link signs the student in, but they came to choose a new password.
      if (event === "PASSWORD_RECOVERY") openRecovery();
      else if (session && dlg.open && mode !== "recover") dlg.close();

      // Defer clearing so detectSessionInUrl can finish first.
      if (session) setTimeout(clearAuthCallbackUrl, 100);
    });
    window.auth = supabase;
    return supabase;
  }).catch(function (err) {
    loading = null;
    console.warn("sign-in library:", err && err.message);
    const plain = new Error("Sign-in could not be loaded. Check your connection and try again.");
    plain.plain = true;
    throw plain;
  });
  return loading;
}

// Takes what Google or an e-mail link added to the address away again, and
// goes to the page the student is on or came from.
function clearAuthCallbackUrl() {
  const h = location.hash || "", s = location.search || "";
  const isPage = /^#\//.test(h);
  const back = takeReturnPage();
  const dirtyHash = !isPage && /(?:access_token|refresh_token|error|error_code|error_description)=/.test(h);
  const dirtySearch = /[?&](?:code|error|error_code|error_description)=/.test(s);
  const wasReturning = returning && recovering;
  recovering = false;
  const goBack = wasReturning && !isPage && /^#\//.test(back);
  if (!dirtyHash && !dirtySearch && !goBack) return;
  const page = isPage ? h : goBack ? back : "#/";
  history.replaceState(history.state, "", location.pathname + page);
  if (window.Slime && typeof Slime.route === "function") Slime.route();
}

function publishAuth(user) {
  try {
    document.dispatchEvent(new CustomEvent("auth:change", {
      detail: { client: supabase, user: user || null }
    }));
  } catch (e) { /* older browsers */ }
}

let mode = "signin";   // "signin" | "signup" | "recover"
let busy = false;
let toGoogle = false;  // the browser is on its way to Google

/* ----------------------------------------------------------------- helpers */

function say(text, kind) {
  msgEl.textContent = text || "";
  msgEl.dataset.kind = kind || "";
  msgEl.hidden = !text;
}

const SUBMIT_LABEL = { signin: "Sign in", signup: "Create account", recover: "Save new password" };

function setBusy(on) {
  busy = on;
  submitBtn.disabled = on;
  googleBtn.disabled = on;
  submitBtn.textContent = on ? "Working\u2026" : SUBMIT_LABEL[mode];
}

function setMode(next) {
  mode = next;
  const signin = mode === "signin", recover = mode === "recover";
  titleEl.textContent = recover ? "Choose a new password" : signin ? "Sign in" : "Create an account";
  submitBtn.textContent = SUBMIT_LABEL[mode];
  switchTxt.textContent = signin ? "New here?" : "Already have an account?";
  switchBtn.textContent = signin ? "Create an account" : "Sign in";
  passEl.autocomplete = signin ? "current-password" : "new-password";
  passLabel.textContent = recover ? "New password" : "Password";
  resetBtn.hidden = !signin;
  // Choosing a new password is one field and one button.
  [ageLine, googleBtn, orRow, switchRow, emailEl, emailLabel].forEach((el) => { el.style.display = recover ? "none" : ""; });
  say("");
}

// Supabase error text is written for developers. These are the few a student
// will actually hit, said in a way that tells them what to do next.
function friendly(error) {
  const m = (error && error.message) || "";
  if (error && error.plain) return m;
  if (/invalid login credentials/i.test(m)) return "That email and password do not match an account.";
  if (/email not confirmed/i.test(m)) return "Check your email and click the confirmation link first.";
  if (/user already registered/i.test(m)) return "There is already an account with that email. Try signing in.";
  if (/password should be at least/i.test(m)) return "Passwords need to be at least 6 characters.";
  // The project's own limit for emails lasts an hour, and without a mail service
  // only its team gets any (README, Sign-in). Before the line for all limits.
  if (/email rate limit|email.* not authorized/i.test(m)) return "No email can be sent right now. Use Continue with Google, or try again in an hour.";
  if (/rate limit|too many|only request this after/i.test(m)) return "Too many attempts. Wait a minute and try again.";
  if (/validate email|email address .*invalid/i.test(m)) return "That email address does not look right.";
  return window.Slime && Slime.account ? Slime.account.friendly(error) : "That did not work. Try again.";
}

// Every button of the dialog goes through here: whatever fails, the button
// works again and one sentence says why.
async function run(action) {
  if (busy) return;
  setBusy(true);
  say("");
  try {
    await action(await client());
  } catch (err) {
    toGoogle = false;
    say(friendly(err), "err");
  } finally {
    if (!toGoogle) setBusy(false);
  }
}

/* -------------------------------------------------------------- header UI */

// The phone nav forwards its account tab to the header button, so the label
// has to say which button that is: a tab reading "Sign in" that silently
// signs you out would be the worst kind of surprise.
function mirrorToNav(text) {
  const el = document.getElementById("mnav-account-label");
  if (el) el.textContent = text;
}

function label(user) {
  const meta = user.user_metadata || {};
  if (Object.prototype.hasOwnProperty.call(meta, "slime_name")) {
    return meta.slime_name || user.email || "Signed in";
  }
  return meta.full_name || meta.name || user.email || "Signed in";
}

function renderSigningIn() {
  mirrorToNav("Signing in…");
  slot.innerHTML = "";
  const who = document.createElement("span");
  who.className = "account-who";
  who.textContent = "Signing in…";
  slot.appendChild(who);
}

let present = storedUserId();   // who was signed in here last, until it is dealt with
let leaving = false;            // Sign out was pressed

function note(text, button, action) {
  if (window.Slime && Slime.note) Slime.note("out", text, button, action);
}

// "slimeib:left" holds the account that was left on purpose: every open tab
// hears about it, and only a session that ended by itself needs a word.
function leftOnPurpose(id) {
  if (leaving) return true;
  try { return (localStorage.getItem("slimeib:left") || "").split("|")[0] === id; } catch (e) { return false; }
}

function applySignedOut() {
  currentUser = null;
  headerSprite = "";
  const ended = present && !leftOnPurpose(present);
  present = "";
  if (slot) delete slot.dataset.signed;
  renderSignedOut();
  publishAuth(null);
  if (ended) note("You were signed out. Sign in to see your progress.", "Sign in", open);
}

function applySignedIn(user) {
  currentUser = user;
  if (!headerSprite) headerSprite = (user.user_metadata || {}).slime_sprite || "";
  present = user.id;
  note("");
  if (slot) slot.dataset.signed = "in";
  renderSignedIn(user);
  publishAuth(user);
}

// The lanyard save writes the profile first, then paints the header from it.
document.addEventListener("slime:profile", function (e) {
  if (!currentUser || !e.detail) return;
  currentUser.user_metadata = Object.assign({}, currentUser.user_metadata, {
    slime_name: e.detail.display_name || ""
  });
  if ("sprite" in e.detail) headerSprite = e.detail.sprite || "";
  renderSignedIn(currentUser);
});

function renderSignedOut() {
  mirrorToNav("Sign in");
  slot.innerHTML = "";
  const btn = document.createElement("button");
  btn.className = "ghost-btn";
  btn.id = "open-auth";
  btn.textContent = "Sign in";
  btn.addEventListener("click", open);
  slot.appendChild(btn);
}

function renderSignedIn(user) {
  mirrorToNav("Profile");
  slot.innerHTML = "";

  const who = document.createElement("a");
  who.className = "account-who";
  who.href = "#/profile";
  who.title = "Open your lanyard";
  // On narrow windows only the picture shows, and that is hidden from screen readers.
  who.setAttribute("aria-label", label(user) + ", open your lanyard");
  const sprite = document.createElement("canvas");
  sprite.className = "account-sprite";
  sprite.width = 32;
  sprite.height = 32;
  sprite.setAttribute("aria-hidden", "true");
  if (window.Slime && Slime.pixels) {
    Slime.pixels.paint(sprite, Slime.pixels.gridFrom(headerSprite || (user.user_metadata || {}).slime_sprite || ""));
  }
  const name = document.createElement("span");
  name.textContent = label(user);
  who.append(sprite, name);

  const out = document.createElement("button");
  out.className = "ghost-btn";
  out.textContent = "Sign out";
  out.addEventListener("click", signOutHere);

  slot.append(who, out);
}

function toast(text) {
  if (window.Slime && Slime.ui && Slime.ui.toast) Slime.ui.toast(text);
}

// Saves first, then ends the session on this device only. The header button
// and the one on the Lanyard page both come here.
async function signOutHere() {
  if (leaving) return;
  leaving = true;
  const out = slot.querySelector("button");
  if (out) out.disabled = true;
  const account = window.Slime && Slime.account, id = present;
  let saved = false, pending = false;
  if (account) {
    try {
      saved = await Promise.race([account.flush(), new Promise((ok) => setTimeout(ok, 8000))]) === true;
    } catch (e) { /* still sign out */ }
    pending = !saved && account.unsaved();
  }
  try { localStorage.setItem("slimeib:left", id + (saved ? "|saved|" + account.savedAt() : "|kept")); } catch (e) { /* private mode */ }
  let error = null;
  try {
    error = (await (await client()).auth.signOut({ scope: "local" })).error;
  } catch (e) { error = e; }
  if (hasStoredSession()) {
    if (error) console.warn("sign out:", error.message);
    try { localStorage.removeItem("slimeib:left"); } catch (e) { /* private mode */ }
    if (out) out.disabled = false;
    toast("Sign out did not work. Check your connection and try again.");
  } else {
    if (slot.dataset.signed) applySignedOut();
    if (pending) toast("Signed out. Your last answers are not on your account yet. They are kept in this browser until you sign in here again.");
  }
  leaving = false;
}

/* ---------------------------------------------------------------- dialog */

function open() {
  setBusy(false);
  toGoogle = false;
  setMode("signin");
  // The real controls are always shown, so what the page will look like once
  // the keys are in is never a surprise. They are just inert until then.
  // The fetch starts while they read the form; a failure is said at once.
  if (configured) client().catch((err) => { if (dlg.open && !busy) say(friendly(err), "err"); });
  setupEl.hidden = configured;
  submitBtn.disabled = !configured;
  googleBtn.disabled = !configured;
  emailEl.disabled = passEl.disabled = resetBtn.disabled = !configured;
  emailEl.value = "";
  passEl.value = "";
  if (!dlg.open) dlg.showModal();
  if (configured) emailEl.focus();
}

function openRecovery() {
  open();
  setMode("recover");
  passEl.focus();
}

// For the "Sign in" buttons on the pages, and for "Sign out" on the Lanyard.
if (window.Slime) {
  Slime.signIn = open;
  Slime.signOut = signOutHere;
}

// Back changes the page behind the window, so the window goes with it.
window.addEventListener("hashchange", () => { if (dlg.open) dlg.close(); });

switchBtn.addEventListener("click", () => setMode(mode === "signin" ? "signup" : "signin"));

// Back from Google's page, the browser shows this one exactly as it was left.
window.addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  toGoogle = false;
  takeReturnPage();
  if (busy) setBusy(false);
});

googleBtn.addEventListener("click", () => run(async (sb) => {
  // OAuth providers strip URL fragments from redirect_uri, so do not put a
  // hash here. We go back to the page ourselves after the session is restored.
  try { sessionStorage.setItem(RETURN_KEY, location.hash || "#/"); } catch (e) { /* they land on Home */ }
  toGoogle = true;
  const { error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + location.pathname }
  });
  // On success the browser navigates away, so reaching here means it failed.
  if (error) { takeReturnPage(); throw error; }
}));

form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (busy) return;

  const email = emailEl.value.trim();
  const password = passEl.value;

  if (mode === "recover") {
    if (password.length < 6) { say("Passwords need to be at least 6 characters.", "err"); return; }
    run(async (sb) => {
      const { error } = await sb.auth.updateUser({ password });
      if (error) throw error;
      passEl.value = "";
      dlg.close();
      toast("Password updated.");
    });
    return;
  }

  if (!email || !password) { say("Enter an email and a password.", "err"); return; }

  run(async (sb) => {
    if (mode === "signin") {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
      dlg.close();                     // onAuthStateChange repaints the header
      return;
    }
    const { data, error } = await sb.auth.signUp({
      email, password, options: { emailRedirectTo: location.origin + location.pathname }
    });
    if (error) throw error;
    // With email confirmation on, there is no session yet, and the server does
    // not say whether the address already had an account. So say both.
    if (data.session) dlg.close();
    else say("If this address is new, a confirmation link is on its way. If you already have an account, sign in or reset your password.", "ok");
  });
});

resetBtn.addEventListener("click", () => {
  const email = emailEl.value.trim();
  if (!email) { say("Type your email above first, then press this.", "err"); emailEl.focus(); return; }
  run(async (sb) => {
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    if (error) throw error;
    say("Password reset link sent to " + email + ".", "ok");
  });
});

/* ----------------------------------------------------------------- start */

// Two reasons to load the client immediately: a session is already stored, or
// we have just come back from Google or an e-mail link with a code, tokens or
// an error in the URL.
if (returning || (configured && hasStoredSession())) renderSigningIn();
else renderSignedOut();

let again = 2000;
let againTimer = null;

// A session is stored, but nobody can be asked about it now: the account's own
// copy stays open, and this is tried again.
function retryBegin() {
  renderSignedOut();
  if (window.Slime && Slime.account) Slime.account.unreachable();
  clearTimeout(againTimer);
  againTimer = setTimeout(begin, again);
  again = Math.min(30000, again * 2);
}
window.addEventListener("online", () => {
  if (againTimer && !slot.dataset.signed && hasStoredSession()) { clearTimeout(againTimer); begin(); }
});

// The link or Google brought no session.
function endedWithout(message) {
  const google = Boolean(sessionStorageHas(RETURN_KEY));
  clearAuthCallbackUrl();
  open();
  say(message || (google
    ? "Sign-in with Google did not finish. Try again."
    : "This link has expired or was opened in another browser. If you were confirming your account, just sign in; otherwise ask for a new link here."), "err");
}

function sessionStorageHas(key) {
  try { return sessionStorage.getItem(key); } catch (e) { return ""; }
}

function begin() {
  againTimer = null;
  return client().then((sb) => sb.auth.getSession().then(async (res) => {
    let session = res && res.data && res.data.session;
    if (!session && recovering) {
      // Still recovering from the URL: give detectSessionInUrl a moment.
      await new Promise((ok) => setTimeout(ok, 800));
      const second = await sb.auth.getSession();
      session = second && second.data && second.data.session;
    }
    if (session) {
      if (!slot.dataset.signed) applySignedIn(session.user);
      setTimeout(clearAuthCallbackUrl, 100);
      return;
    }
    if (hasStoredSession()) { recovering = false; retryBegin(); return; }
    const wasRecovering = recovering;
    applySignedOut();
    if (wasRecovering) endedWithout("");
  })).catch(function (err) {
    if (recovering) {
      endedWithout(friendly(err));
      if (!hasStoredSession()) { applySignedOut(); return; }
    }
    if (hasStoredSession()) retryBegin();
    else applySignedOut();
  });
}

if (configured && (hasStoredSession() || returning)) begin();
else if (returning) renderSignedOut();
