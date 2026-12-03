// IGI live pages: "This Week" (weekly rotation) and "Checklist" (your raid and dungeon clears, loot and red-border patterns).
// Reads Bungie's API in the browser with the site's API key, and the Bungie login when the profile needs it.
(function () {
  const BNET = "https://www.bungie.net";
  const root = document.currentScript.src.replace(/assets\/live\.js.*$/, "");
  const PAGE = document.body.dataset.live;
  const box = document.getElementById("live");
  const CLASSES = ["Titan", "Hunter", "Warlock"];
  let DB = null;

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const img = (p) => (p ? (p.startsWith("http") ? p : BNET + p) : "");

  function token() {
    try { const t = JSON.parse(sessionStorage.getItem("igiToken")); return t && t.exp > Date.now() ? t : null; } catch (e) { return null; }
  }
  function savedAccount() {
    const t = token();
    if (t) return t.accounts.find((a) => a.membershipId === t.primary) || t.accounts.find((a) => !a.crossSaveOverride || a.crossSaveOverride === a.membershipType) || t.accounts[0];
    try { const a = JSON.parse(localStorage.getItem("igiAuth")); return a && a.acc ? a.acc : null; } catch (e) { return null; }
  }

  // Bungie calls: up to 3 tries, because Bungie sometimes answers with a short "503 unavailable" (the browser shows that as "Failed to fetch")
  async function bnet(path, tok) {
    const h = { "X-API-Key": window.igiApi ? window.igiApi.key : "" };
    if (tok) h.Authorization = "Bearer " + tok;
    let last;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
      let r;
      try { r = await fetch(BNET + "/Platform" + path, { headers: h }); } catch (e) { last = new Error("Bungie didn't answer"); continue; }
      let j = null;
      try { j = await r.json(); } catch (e) { /* an HTML error page */ }
      if (tok && (r.status === 401 || (j && /Auth|Token/i.test(j.ErrorStatus || "")))) { const e = new Error("login expired"); e.auth = true; throw e; }
      if (!j) { last = new Error(`Bungie error ${r.status}`); continue; }
      if (j.ErrorCode === 1) return j.Response;
      if (j.ErrorStatus === "SystemDisabled") throw new Error("Bungie's API is down for maintenance. Try again later.");
      if (j.ThrottleSeconds || r.status >= 500) { last = new Error(j.Message || "Bungie is busy"); continue; }
      throw new Error(j.Message || "Bungie error");
    }
    throw last;
  }

  // the profile with the login if there is one; without it, only what the player's privacy settings show to everyone
  async function profile(components) {
    const acc = savedAccount();
    if (!acc) return null;
    const t = token();
    const path = `/Destiny2/${acc.membershipType}/Profile/${acc.membershipId}/?components=${components}`;
    try {
      return { acc, P: await bnet(path, t && t.token) };
    } catch (e) {
      if (e.auth) { sessionStorage.removeItem("igiToken"); return profile(components); }
      throw e;
    }
  }

  function askLogin(why) {
    box.innerHTML = `<div class="livemsg"><p>${why}</p><button class="pill" id="liveLogin">Log in with Bungie</button>
      <small>Bungie sends you straight back here. The login lasts about an hour in this tab.</small></div>`;
    document.getElementById("liveLogin").onclick = () => {
      sessionStorage.setItem("igiBack", location.href.split("#")[0].split("?")[0]);
      window.igiApi.login();
    };
  }
  function fail(e) {
    box.innerHTML = `<div class="livemsg"><p>Couldn't load this from Bungie: <b>${esc(e.message || e)}</b></p><button class="pill" onclick="location.reload()">Try again</button></div>`;
  }

  async function loadDB() {
    if (!DB) DB = await (await fetch(root + "assets/activity_db.json")).json();
    return DB;
  }
  // anything newer than activity_db.json is looked up one by one
  const defCache = {};
  async function def(table, h) {
    const k = table + h;
    if (!(k in defCache)) defCache[k] = bnet(`/Destiny2/Manifest/${table}/${h}/`).catch(() => null);
    return defCache[k];
  }
  async function actInfo(h) {
    if (DB.acts[h]) return DB.acts[h];
    const d = await def("DestinyActivityDefinition", h);
    return d ? [d.displayProperties.name, -1, -1, ""] : ["Unknown activity", -1, -1, ""];
  }

  // ---------------------------------------------------------------- This Week
  const GENERIC = /^(Shielded Foes|Champion Foes|Master Modifiers|Advanced Modifiers|Expert Modifiers|Equipment Locked|Boosts Gained|Exotic Drop Rate Boosts Gained)$/;
  const isGeneric = (n) => GENERIC.test(n) || /Surge$|Threat$|^Overcharged /.test(n);

  function untilText(ms) {
    const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  }
  const modChip = (h) => {
    const m = DB.mods[h];
    return m ? `<span class="mchip" title="${esc(m[2])}">${m[1] ? `<img src="${img(m[1])}" alt="">` : ""}${esc(m[0])}</span>` : "";
  };

  async function week() {
    await loadDB();
    box.innerHTML = `<div class="livemsg"><p>Reading this week's activities from Bungie…</p></div>`;
    const [miles, got] = await Promise.all([bnet("/Destiny2/Milestones/"), profile("200,204").catch((e) => ({ err: e }))]);
    if (!got) return askLogin("Log in with Bungie once to load this week's rotation.");
    if (got.err) throw got.err;
    const { P } = got;
    const chars = Object.values((P.characters || {}).data || {}).sort((a, b) => b.dateLastPlayed.localeCompare(a.dateLastPlayed));
    const ca = chars.length && ((P.characterActivities || {}).data || {})[chars[0].characterId];
    if (!ca) return askLogin("Bungie only shares your available activities after you log in.");

    // every activity once, with its type, group (raid/dungeon) and Bungie's reward list
    const seen = new Set(), list = [];
    for (const a of ca.availableActivities) {
      const key = a.activityHash + "|" + JSON.stringify(a.visibleRewards || []);
      if (seen.has(key)) continue;
      seen.add(key);
      // only Portal highlights are looked up when they're newer than activity_db.json (story missions etc. are skipped)
      const info = DB.acts[a.activityHash] || (a.isFocusedActivity ? await actInfo(a.activityHash) : null);
      if (!info || info[0] === "Unknown activity") continue;
      list.push({ a, name: info[0], type: DB.types[info[1]] || "", group: info[2], pgcr: info[3] });
    }
    // weekly challenge wording ("Dungeon completed", "All encounters completed")
    const objText = {};
    await Promise.all([...new Set(list.flatMap((x) => (x.a.challenges || []).map((c) => c.objective.objectiveHash)))].map(async (h) => {
      const d = await def("DestinyObjectiveDefinition", h);
      objText[h] = d ? d.progressDescription || "" : "";
    }));
    const rewardHashes = [...new Set(list.flatMap((x) => (x.a.visibleRewards || []).flatMap((v) => v.rewardItems.map((r) => r.itemQuantity.itemHash))))];
    const names = {};
    await Promise.all(rewardHashes.map(async (h) => { const d = await def("DestinyInventoryItemDefinition", h); names[h] = d ? d.displayProperties.name : ""; }));
    const rewards = (x) => (x.a.visibleRewards || []).flatMap((v) => v.rewardItems.map((r) => names[r.itemQuantity.itemHash])).filter(Boolean);
    // the weekly "clear everything" pinnacle is on the newest raid/dungeon every week, so only other challenges count as a bonus
    const challenges = (x) => (x.a.challenges || []).filter((c) => !/^All encounters completed/i.test(objText[c.objective.objectiveHash] || ""));

    // reset time: the raid milestones all end at the weekly reset
    const ends = Object.values(miles).map((m) => m.endDate).filter(Boolean).sort();
    const reset = ends.length ? new Date(ends[0]) : null;
    let html = reset ? `<div class="resetbar"><b>Weekly reset</b> ${reset.toLocaleString(undefined, { weekday: "long", hour: "2-digit", minute: "2-digit" })}
      <span class="muted">(in ${untilText(reset - Date.now())})</span></div>` : "";

    // raids and dungeons
    const groups = DB.groups.map((g, i) => ({ g, i, acts: list.filter((x) => x.group === i) }));
    const bonusOf = (gr) => {
      const why = [];
      for (const x of gr.acts) {
        const rw = rewards(x), mode = x.name.split(": ").slice(1).join(": ") || "Standard";
        const gear = rw.filter((n) => /^(Raid Gear|Powerful Gear)$/.test(n)).length;
        if (gear >= 2 && !/Master/.test(mode)) why.push(`${gear}× ${gr.g.kind === "raid" ? "Raid Gear" : "Powerful Gear"} (${mode})`);
        if (rw.includes("Deepsight Weapon") && !/Master/.test(mode)) why.push(`guaranteed Deepsight weapon (${mode})`);
        if (challenges(x).length && !/Master/.test(mode)) why.push("featured weekly challenge");
      }
      return [...new Set(why)];
    };
    const card = (gr) => {
      const why = bonusOf(gr);
      const modes = gr.acts.map((x) => x.name.split(": ").slice(1).join(": ") || "Standard");
      const chall = [...new Set(gr.acts.flatMap((x) => x.a.modifierHashes || []).filter((h) => DB.mods[h] && !isGeneric(DB.mods[h][0])))]
        .filter((h, k, all) => all.findIndex((o) => DB.mods[o][0] === DB.mods[h][0]) === k);
      const extra = [...new Set(gr.acts.flatMap((x) => x.a.modifierHashes || []).filter((h) => DB.mods[h] && /^Overcharged /.test(DB.mods[h][0])))];
      return `<a class="wkcard${why.length ? " bonus" : ""}" href="${root}${gr.g.page}">
        <div class="wkhead"><b>${esc(gr.g.name)}</b><span class="muted">${esc([...new Set(modes)].join(" · "))}</span></div>
        ${why.length ? `<div class="wkwhy">★ ${why.map(esc).join(" · ")}</div>` : ""}
        ${chall.length ? `<div class="wkmods">${chall.map(modChip).join("")}</div>` : ""}
        ${extra.length ? `<div class="wkmods">${extra.map(modChip).join("")}</div>` : ""}
      </a>`;
    };
    const avail = groups.filter((gr) => gr.acts.length);
    const bonus = avail.filter((gr) => bonusOf(gr).length);
    if (bonus.length) html += `<h2 class="wkh">Featured this week</h2><p class="muted small">Bungie lists extra drops or a featured challenge on these right now.</p>
      <div class="wkgrid">${bonus.map(card).join("")}</div>`;

    // Nightfall: the strike is the one with the same loading-screen image
    const nfs = list.filter((x) => x.type === "Nightfall" && /^Nightfall/.test(x.name));
    if (nfs.length) {
      const strike = Object.values(DB.acts).find((v) => DB.types[v[1]] === "Strike" && v[3] && v[3] === nfs[0].pgcr);
      const byName = {};
      nfs.flatMap((x) => x.a.modifierHashes || []).forEach((h) => { if (DB.mods[h] && !/Modifiers$|^Equipment Locked$/.test(DB.mods[h][0])) byName[DB.mods[h][0]] = byName[DB.mods[h][0]] || h; });
      const mods = Object.values(byName);
      const rw = [...new Set(nfs.flatMap(rewards).map((n) => n.replace(/\s*\((Common|Uncommon|Rare)\)$/, "")))];
      html += `<h2 class="wkh">Nightfall</h2><div class="wkcard wide"${nfs[0].pgcr ? ` style="--bg:url('${BNET}/img/destiny_content/pgcr/${nfs[0].pgcr}')"` : ""}>
        <div class="wkhead"><b>${esc(strike ? strike[0] : "This week's Nightfall")}</b><span class="muted">${esc(nfs.map((x) => x.name.replace(/^Nightfall: /, "")).join(" · "))}</span></div>
        <div class="wkmods">${mods.map(modChip).join("")}</div>
        ${rw.length ? `<div class="wkrw">${rw.map((n) => `<span>${esc(n)}</span>`).join("")}</div>` : ""}</div>`;
    }

    // Portal: what Bungie marks as focused, and the weekly bonus drops in Fireteam Ops / Solo Ops
    const focus = list.filter((x) => x.a.isFocusedActivity);
    const drops = [];
    for (const x of list) {
      const rw = rewards(x).filter((n) => !/Bonus Drop|Powerful|Gear|Reward|Resounding/.test(n));
      if (/Quickplay/.test(x.name) && rw.length) drops.push([x.type === "Solo Ops" ? "Solo Ops" : "Fireteam Ops", rw]);
    }
    const dropMap = {};
    drops.forEach(([k, rw]) => rw.forEach((n) => ((dropMap[k] = dropMap[k] || new Set()).add(n))));
    if (focus.length || drops.length) {
      const fnames = [...new Set(focus.filter((x) => !/Quickplay/.test(x.name)).map((x) => x.name.replace(/: (Matchmade|Customize|Normal)$/, "")))];
      html += `<h2 class="wkh">Portal</h2><div class="wkgrid">
        ${Object.entries(dropMap).map(([k, s]) => `<div class="wkcard"><div class="wkhead"><b>${esc(k)}</b><span class="muted">Bonus drop this week</span></div>
          <div class="wkrw">${[...s].map((n) => `<span>${esc(n)}</span>`).join("")}</div></div>`).join("")}
        ${fnames.length ? `<div class="wkcard"><div class="wkhead"><b>Featured</b><span class="muted">Focused in the Portal</span></div>
          <div class="wkrw">${fnames.map((n) => `<span>${esc(n)}</span>`).join("")}</div></div>` : ""}</div>`;
    }

    html += `<h2 class="wkh">All raids</h2><div class="wkgrid">${avail.filter((gr) => gr.g.kind === "raid").map(card).join("")}</div>
      <h2 class="wkh">All dungeons</h2><div class="wkgrid">${avail.filter((gr) => gr.g.kind === "dungeon").map(card).join("")}</div>
      <p class="muted small">Read live from Bungie for your ${esc(CLASSES[chars[0].classType] || "")}. Tap a raid or dungeon for its guide.</p>`;
    box.innerHTML = html;
  }

  // ---------------------------------------------------------------- Checklist
  async function checklist() {
    await loadDB();
    box.innerHTML = `<div class="livemsg"><p>Reading your clears, collections and patterns from Bungie…</p></div>`;
    const got = await profile("100,200,800,900");
    if (!got) return askLogin("Log in with Bungie to see your own checklist.");
    const { acc, P } = got;
    const chars = Object.values((P.characters || {}).data || {}).sort((a, b) => b.dateLastPlayed.localeCompare(a.dateLastPlayed));
    const pc = ((P.profileCollectibles || {}).data || {}).collectibles;
    const pr = ((P.profileRecords || {}).data || {}).records;
    if (!pc || !pr || !chars.length) {
      if (!token()) return askLogin("Your Bungie privacy settings hide your collections. Log in with Bungie and the site can read them.");
      throw new Error("Bungie didn't send your collections");
    }
    const cc = Object.values((P.characterCollectibles || {}).data || {}).map((c) => c.collectibles);
    // owned = "not acquired" flag (1) is off on the account or any character
    const owned = (hashes) => hashes.some((h) => {
      const s = [pc[h], ...cc.map((c) => c[h])].filter(Boolean).map((x) => x.state);
      return s.length && s.some((x) => !(x & 1));
    });
    const pattern = (h) => {
      const r = h && pr[h];
      if (!r || !r.objectives || !r.objectives.length) return null;
      const o = r.objectives[0];
      return [Math.min(o.progress, o.completionValue), o.completionValue];
    };
    // clears: completions of every version of each raid / dungeon on all characters
    const clears = DB.groups.map(() => 0);
    await Promise.all(chars.map(async (c) => {
      const A = await bnet(`/Destiny2/${acc.membershipType}/Account/${acc.membershipId}/Character/${c.characterId}/Stats/AggregateActivityStats/`).catch(() => null);
      for (const a of (A && A.activities) || []) {
        const info = DB.acts[a.activityHash];
        if (info && info[2] >= 0) clears[info[2]] += a.values.activityCompletions.basic.value;
      }
    }));

    const classes = [...new Set(chars.map((c) => c.classType))];
    const state = { cls: chars[0].classType, kind: "all", missing: false };
    const tile = (row) => {
      const have = owned(row[0]), p = pattern(row[6]);
      const pdone = p && p[0] >= p[1];
      return `<div class="ltile${have ? " have" : " miss"}${row[4] ? " exo" : ""}" title="${esc(row[1])}${have ? "" : " (missing)"}${p ? ` · pattern ${p[0]}/${p[1]}` : ""}">
        <img src="${img(row[2])}" alt="" loading="lazy"><span>${esc(row[1])}</span>
        ${p ? `<em class="pat${pdone ? " done" : ""}">${pdone ? "✓ pattern" : `${p[0]}/${p[1]}`}</em>` : ""}</div>`;
    };
    function draw() {
      let tw = 0, th = 0, tp = 0, tpd = 0, rc = 0, dc = 0;
      const cards = DB.groups.map((g, i) => {
        if (state.kind !== "all" && g.kind !== state.kind) return "";
        const weapons = g.loot.filter((r) => r[3] === "w");
        const armor = g.loot.filter((r) => r[3] === "a" && (r[5] === state.cls || r[5] === 3));
        const pats = weapons.map((r) => pattern(r[6])).filter(Boolean);
        const pd = pats.filter((p) => p[0] >= p[1]).length;
        const have = [...weapons, ...armor].filter((r) => owned(r[0])).length, all = weapons.length + armor.length;
        tw += all; th += have; tp += pats.length; tpd += pd;
        if (g.kind === "raid") rc += clears[i]; else dc += clears[i];
        const show = (rows) => (state.missing ? rows.filter((r) => !owned(r[0]) || (pattern(r[6]) && pattern(r[6])[0] < pattern(r[6])[1])) : rows);
        const ws = show(weapons), as = show(armor);
        if (state.missing && !ws.length && !as.length) return "";
        return `<section class="ckcard">
          <div class="ckhead"><a href="${root}${g.page}"><b>${esc(g.name)}</b></a>
            <span class="cknum"><b>${clears[i]}</b> clear${clears[i] === 1 ? "" : "s"}</span>
            <span class="cknum"><b>${have}/${all}</b> collected</span>
            ${pats.length ? `<span class="cknum red"><b>${pd}/${pats.length}</b> patterns</span>` : ""}</div>
          <div class="ckbar"><i style="width:${all ? (have / all) * 100 : 0}%"></i></div>
          ${ws.length ? `<div class="cklabel">Weapons</div><div class="lgrid">${ws.map(tile).join("")}</div>` : ""}
          ${as.length ? `<div class="cklabel">${esc(CLASSES[state.cls])} armor</div><div class="lgrid">${as.map(tile).join("")}</div>` : ""}
        </section>`;
      }).join("");
      box.innerHTML = `
        <div class="cksum"><div><b>${rc}</b><span>raid clears</span></div><div><b>${dc}</b><span>dungeon clears</span></div>
          <div><b>${th}/${tw}</b><span>loot collected</span></div><div><b>${tpd}/${tp}</b><span>red-border patterns</span></div></div>
        <div class="cktools">
          <div class="seg">${[["all", "All"], ["raid", "Raids"], ["dungeon", "Dungeons"]].map(([k, l]) => `<button data-kind="${k}" class="${state.kind === k ? "on" : ""}">${l}</button>`).join("")}</div>
          <div class="seg">${classes.map((c) => `<button data-cls="${c}" class="${state.cls === c ? "on" : ""}">${CLASSES[c]}</button>`).join("")}</div>
          <label class="ckmiss"><input type="checkbox" ${state.missing ? "checked" : ""}> Only show what I'm missing</label>
        </div>
        ${cards || `<div class="livemsg"><p>Nothing missing here. Nice!</p></div>`}
        <p class="muted small">Collected = unlocked in your Collections. Patterns count Deepsight extractions toward the red-border pattern. Some older dungeons list most of their loot under another source in Collections, so they show only a few items here.</p>`;
      box.querySelectorAll("[data-kind]").forEach((b) => (b.onclick = () => { state.kind = b.dataset.kind; draw(); }));
      box.querySelectorAll("[data-cls]").forEach((b) => (b.onclick = () => { state.cls = Number(b.dataset.cls); draw(); }));
      box.querySelector(".ckmiss input").onchange = (e) => { state.missing = e.target.checked; draw(); };
    }
    draw();
  }

  const run = PAGE === "week" ? week : checklist;
  const start = () => run().catch(fail);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
