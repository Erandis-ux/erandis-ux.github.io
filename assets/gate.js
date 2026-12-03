// IGI members-only gate: log in with Bungie, then check the account is in the IGI clan.
// This only hides pages in the browser; the files themselves are still public on GitHub Pages.
(function () {
  const CFG = { clientId: "57249", apiKey: "bd01dac8ea7442f08ab9103dd63d5bf8", clanId: "5348303", days: 7 };
  const STORE = "igiAuth";
  const BNET = "https://www.bungie.net";
  const root = document.currentScript.src.replace(/assets\/gate\.js.*$/, "");

  // hide the page straight away, before anything is drawn
  const css = document.createElement("style");
  css.textContent = `
html.igi-gated body > *:not(#igi-gate) { display: none !important; }
#igi-gate { position: fixed; inset: 0; z-index: 9999; display: flex; align-items: center; justify-content: center; padding: 20px;
  background: radial-gradient(900px 500px at 50% 0%, #2a1838 0%, transparent 70%), #0e111a; font: 16px/1.5 "Segoe UI", system-ui, sans-serif; color: #e9ebf2; }
#igi-gate .box { width: 100%; max-width: 420px; text-align: center; padding: 30px 26px 26px; border-radius: 22px;
  background: linear-gradient(160deg, #6d67cfee 0%, #4b479fdd 55%, #2f2c75ee 100%); box-shadow: 0 20px 50px #000a, 0 0 30px #8f6bff44; }
#igi-gate img { width: 110px; height: 110px; border-radius: 22px; box-shadow: 0 0 30px #b45fd288; }
#igi-gate h1 { font: 700 26px Georgia, "Times New Roman", serif; margin: 16px 0 6px; color: #fff; }
#igi-gate p { margin: 0 0 20px; color: #eef0ff; }
#igi-gate button { font: inherit; font-weight: 700; border: 0; cursor: pointer; padding: 11px 26px; border-radius: 999px; background: #14122c; color: #b9c4ff; box-shadow: 0 4px 14px #0009; }
#igi-gate button:hover { background: #8f4fb8; color: #fff; }
#igi-gate small { display: block; margin-top: 14px; color: #d6d9ff; opacity: .8; }`;
  document.head.appendChild(css);

  function saved() {
    try {
      const a = JSON.parse(localStorage.getItem(STORE));
      return a && a.clan === CFG.clanId && a.exp > Date.now() ? a : null;
    } catch (e) { return null; }
  }
  window.igiLogout = function () { localStorage.removeItem(STORE); sessionStorage.removeItem("igiToken"); location.href = root + "index.html"; };
  // used by the Armor Planner to read the member's armor (the token is kept for this browser tab only, about an hour)
  window.igiApi = { key: CFG.apiKey, login: () => login() };
  const q = new URLSearchParams(location.search);
  const returning = q.has("code") || q.has("error");
  if (saved() && !returning) return; // member, verified within the last week

  document.documentElement.classList.add("igi-gated");

  function show(title, text, btn, small) {
    const draw = () => {
      let g = document.getElementById("igi-gate");
      if (!g) { g = document.createElement("div"); g.id = "igi-gate"; document.body.appendChild(g); }
      g.innerHTML = `<div class="box"><img src="${root}assets/igibunny.png" alt=""><h1>${title}</h1><p>${text}</p>` +
        (btn ? `<button type="button">${btn}</button>` : "") + (small ? `<small>${small}</small>` : "") + `</div>`;
      const b = g.querySelector("button");
      if (b) b.onclick = login;
    };
    if (document.body) draw(); else document.addEventListener("DOMContentLoaded", draw);
  }

  function login() {
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    sessionStorage.setItem("igiState", state);
    if (!sessionStorage.getItem("igiBack")) sessionStorage.setItem("igiBack", location.href.split("?")[0]);
    location.href = `${BNET}/en/OAuth/Authorize?client_id=${CFG.clientId}&response_type=code&state=${state}`;
  }

  async function bungie(path, token) {
    const h = { "X-API-Key": CFG.apiKey };
    if (token) h.Authorization = "Bearer " + token;
    const r = await fetch(BNET + "/Platform" + path, { headers: h });
    const j = await r.json();
    if (j.ErrorCode !== 1) throw new Error(j.Message || "Bungie error");
    return j.Response;
  }

  async function verify(code) {
    show("Checking…", "Asking Bungie if you're in IGI.", null);
    const t = await fetch(`${BNET}/Platform/App/OAuth/Token/`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=authorization_code&code=${encodeURIComponent(code)}&client_id=${CFG.clientId}`,
    }).then((r) => r.json());
    if (!t.access_token) throw new Error("login failed");
    const me = await bungie("/User/GetMembershipsForCurrentUser/", t.access_token);
    const accounts = me.destinyMemberships || [];
    for (const a of accounts) {
      const g = await bungie(`/GroupV2/User/${a.membershipType}/${a.membershipId}/0/1/`);
      if ((g.results || []).some((r) => String(r.group.groupId) === CFG.clanId)) {
        // the main Destiny account is kept too, so "This Week" and "Checklist" can read public data without logging in again
        const main = accounts.find((x) => x.membershipId === me.primaryMembershipId) ||
          accounts.find((x) => !x.crossSaveOverride || x.crossSaveOverride === x.membershipType) || a;
        localStorage.setItem(STORE, JSON.stringify({ clan: CFG.clanId, name: me.bungieNetUser && me.bungieNetUser.uniqueName, exp: Date.now() + CFG.days * 864e5,
          acc: { membershipType: main.membershipType, membershipId: main.membershipId } }));
        sessionStorage.setItem("igiToken", JSON.stringify({ token: t.access_token, exp: Date.now() + ((t.expires_in || 3600) - 60) * 1000,
          accounts, primary: me.primaryMembershipId }));
        const back = sessionStorage.getItem("igiBack");
        sessionStorage.removeItem("igiBack");
        if (back && back !== location.href.split("?")[0]) {
          location.replace(back);
        } else {
          document.documentElement.classList.remove("igi-gated");
          document.getElementById("igi-gate").remove();
        }
        return;
      }
    }
    sessionStorage.removeItem("igiBack");
    localStorage.removeItem(STORE);
    show("Not in IGI", "You are not in IGI, please try again once you are in the clan.", "Try again",
      "Make sure you log in with the Bungie account that's in the clan.");
  }

  if (returning) {
    const code = q.get("code"), state = q.get("state");
    history.replaceState(null, "", location.pathname + location.hash);
    if (code && state && state === sessionStorage.getItem("igiState")) {
      sessionStorage.removeItem("igiState");
      verify(code).catch(() => show("Something went wrong", "Couldn't reach Bungie to check your clan. Bungie might be down for maintenance.", "Try again"));
      return;
    }
    if (saved()) { // already a member who cancelled a Bungie login: just carry on
      document.documentElement.classList.remove("igi-gated");
      const back = sessionStorage.getItem("igiBack");
      sessionStorage.removeItem("igiBack");
      if (back && back !== location.href.split("?")[0]) location.replace(back);
      return;
    }
  }
  show("I GOT ISSUES", "This site is for IGI clan members. Log in with your Bungie account to check you're in the clan.", "Log in with Bungie",
    "We only check your clan. Nothing is saved except a note on this device that you're a member (for 7 days).");
})();
