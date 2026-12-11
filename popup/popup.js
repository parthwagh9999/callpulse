const $ = (id) => document.getElementById(id);
const DEFAULT_LATE_MSG = "Hi! Wrapping up a quick item — joining in 2 minutes.";

let toastTimer = null;
function toast(m) {
  const t = $("toast");
  t.textContent = m;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 1800);
}

function calcLongestDeepBlock(events) {
  const now = Date.now();
  const endOfWorkday = new Date();
  endOfWorkday.setHours(18, 0, 0, 0);
  const endOfNight = new Date();
  endOfNight.setHours(23, 59, 59, 999);

  const eveningEvs = events.filter((e) => e.endMs > now && e.startMs <= endOfNight.getTime());
  if (now >= endOfWorkday.getTime() && !eveningEvs.length) {
    return { mins: 0, label: "Evening clear" };
  }

  const horizon = now < endOfWorkday.getTime() ? endOfWorkday.getTime() : endOfNight.getTime();
  const todayEvs = events
    .filter((e) => e.endMs > now && e.startMs < horizon)
    .sort((a, b) => a.startMs - b.startMs);

  let best = 0;
  if (!todayEvs.length) {
    best = Math.max(0, Math.round((horizon - now) / 60000));
  } else {
    let cursor = now;
    for (const ev of todayEvs) {
      if (ev.startMs > cursor) best = Math.max(best, Math.round((ev.startMs - cursor) / 60000));
      cursor = Math.max(cursor, ev.endMs);
    }
    if (horizon > cursor) best = Math.max(best, Math.round((horizon - cursor) / 60000));
  }
  const label = best >= 60 ? `${(best / 60).toFixed(1)}h deep block` : `${best}m deep block`;
  return { mins: best, label };
}

function normalizeUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (/^(javascript|data|vbscript):/i.test(val)) return null;
  if (/^https?:\/\//i.test(val)) return val;
  return "https://" + val;
}

let prepTimer = null;
let currentNextId = null;

async function render() {
  const { cpManual = [], cpIcsEvents = [], cpIcsUrl = "", cpDismissed = [], cpPrep = {}, cpLateMsg = DEFAULT_LATE_MSG } =
    await chrome.storage.local.get(["cpManual", "cpIcsEvents", "cpIcsUrl", "cpDismissed", "cpPrep", "cpLateMsg"]);
  if (document.activeElement !== $("icsInp")) $("icsInp").value = cpIcsUrl;
  if (document.activeElement !== $("lateMsgInp")) $("lateMsgInp").value = cpLateMsg;

  $("restoreDismissedBtn").style.display = cpDismissed.length ? "inline-flex" : "none";

  const now = Date.now();
  const dismissedSet = new Set(cpDismissed);
  const all = [...cpManual, ...cpIcsEvents]
    .filter((e) => e.endMs > now && !dismissedSet.has(e.id))
    .sort((a, b) => a.startMs - b.startMs);
  const next = all[0];
  currentNextId = next?.id || null;
  const deep = calcLongestDeepBlock(all);

  if (next) {
    const mins = Math.round((next.startMs - now) / 60000);
    $("nextTitle").textContent = next.title;
    $("nextTime").textContent = mins <= 0
      ? "Happening right now"
      : `Starts in ${mins} min (${new Date(next.startMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`;
    $("freeGapLbl").textContent = deep.label;
    $("prepRow").style.display = "flex";
    if (document.activeElement !== $("prepNote")) $("prepNote").value = cpPrep[next.id] || "";
    $("joinBtn").style.display = next.callUrl ? "inline-flex" : "none";
    $("joinBtn").onclick = () => chrome.runtime.sendMessage({ type: "JOIN_CALL", url: next.callUrl, autoMute: true });
  } else {
    $("nextTitle").textContent = "No upcoming meetings";
    $("nextTime").textContent = "Enjoy uninterrupted deep work.";
    $("freeGapLbl").textContent = deep.label;
    $("prepRow").style.display = "none";
    $("joinBtn").style.display = "none";
  }

  const list = $("evList");
  list.textContent = "";
  if (!all.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = "No upcoming meetings.";
    list.appendChild(empty);
  }
  all.slice(0, 8).forEach((ev) => {
    const row = document.createElement("div");
    row.className = "list-item";
    const left = document.createElement("div");
    left.className = "truncate";
    const tStr = new Date(ev.startMs).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const durMin = Math.round((ev.endMs - ev.startMs) / 60000);
    left.textContent = `${tStr} (${durMin}m) · ${ev.title}`;

    const actions = document.createElement("div");
    actions.className = "row";
    actions.style.gap = "2px";
    if (ev.callUrl) {
      const jb = document.createElement("button");
      jb.className = "btn btn-ghost";
      jb.textContent = "Join";
      jb.style.padding = "2px 7px";
      jb.style.fontSize = "11px";
      jb.addEventListener("click", () => chrome.runtime.sendMessage({ type: "JOIN_CALL", url: ev.callUrl, autoMute: true }));
      actions.appendChild(jb);
    }

    const rm = document.createElement("button");
    rm.className = "btn btn-ghost";
    rm.textContent = "×";
    rm.style.padding = "2px 6px";
    rm.title = "Dismiss / Remove";
    rm.addEventListener("click", async () => {
      if (cpManual.some((x) => x.id === ev.id)) {
        await chrome.storage.local.set({ cpManual: cpManual.filter((x) => x.id !== ev.id) });
      } else {
        await chrome.storage.local.set({ cpDismissed: [...cpDismissed, ev.id] });
      }
      await chrome.runtime.sendMessage({ type: "REFRESH" });
      render();
    });
    actions.appendChild(rm);
    row.append(left, actions);
    list.appendChild(row);
  });
}

$("prepNote").addEventListener("input", () => {
  const id = currentNextId;
  const val = $("prepNote").value;
  if (!id) return;
  clearTimeout(prepTimer);
  prepTimer = setTimeout(async () => {
    const { cpPrep = {} } = await chrome.storage.local.get("cpPrep");
    cpPrep[id] = val;
    await chrome.storage.local.set({ cpPrep });
  }, 200);
});

$("clearPrepBtn").addEventListener("click", async () => {
  clearTimeout(prepTimer);
  $("prepNote").value = "";
  await chrome.storage.local.set({ cpPrep: {} });
  toast("Prep notes cleared");
});

async function addMeeting() {
  const title = $("mTitle").value.trim();
  const timeStr = $("mTime").value;
  if (!title || !timeStr) return toast("Enter title and time");
  const rawUrl = $("mUrl").value.trim();
  const callUrl = normalizeUrl(rawUrl);
  if (rawUrl && callUrl === null) return toast("Invalid meeting URL");
  const durMin = Math.max(5, Number($("mDur").value) || 30);

  const [hh, mm] = timeStr.split(":").map(Number);
  const dt = new Date();
  dt.setHours(hh, mm, 0, 0);
  if (dt.getTime() < Date.now() - 60000) dt.setDate(dt.getDate() + 1);
  const { cpManual = [] } = await chrome.storage.local.get("cpManual");
  cpManual.push({
    id: "m_" + Date.now(),
    title,
    startMs: dt.getTime(),
    endMs: dt.getTime() + durMin * 60000,
    callUrl: callUrl || ""
  });
  await chrome.storage.local.set({ cpManual });
  $("mTitle").value = "";
  $("mUrl").value = "";
  await chrome.runtime.sendMessage({ type: "REFRESH" });
  toast("Meeting added");
  render();
}

$("addBtn").addEventListener("click", addMeeting);
[$("mTitle"), $("mUrl")].forEach((inp) => {
  inp.addEventListener("keydown", (e) => { if (e.key === "Enter") addMeeting(); });
});

async function triggerSyncIcs() {
  const urlVal = $("icsInp").value.trim();
  if (!urlVal) {
    await chrome.storage.local.set({ cpIcsUrl: "", cpIcsEvents: [] });
    await chrome.runtime.sendMessage({ type: "REFRESH" });
    toast("ICS feed cleared");
    render();
    return;
  }
  if (!/^https?:\/\//i.test(urlVal)) {
    toast("ICS URL must start with http:// or https://");
    return;
  }
  await chrome.storage.local.set({ cpIcsUrl: urlVal });
  const res = await chrome.runtime.sendMessage({ type: "SYNC_ICS" });
  if (res?.ok) toast(`Synced ICS (${res.count} event${res.count === 1 ? "" : "s"})`);
  else toast(res?.error || "Failed to sync ICS");
  render();
}

$("syncBtn").addEventListener("click", triggerSyncIcs);
$("icsInp").addEventListener("keydown", (e) => { if (e.key === "Enter") triggerSyncIcs(); });

$("clearIcsBtn").addEventListener("click", async () => {
  $("icsInp").value = "";
  await chrome.storage.local.set({ cpIcsUrl: "", cpIcsEvents: [] });
  await chrome.runtime.sendMessage({ type: "REFRESH" });
  toast("ICS feed cleared");
  render();
});

$("restoreDismissedBtn").addEventListener("click", async () => {
  await chrome.storage.local.set({ cpDismissed: [] });
  await chrome.runtime.sendMessage({ type: "REFRESH" });
  toast("Dismissed events restored");
  render();
});

$("clearMeetingsBtn").addEventListener("click", async () => {
  await chrome.storage.local.set({ cpManual: [], cpIcsEvents: [], cpDismissed: [] });
  await chrome.runtime.sendMessage({ type: "REFRESH" });
  toast("All meetings cleared");
  render();
});

$("editLateBtn").addEventListener("click", () => {
  const open = $("lateEditBar").style.display === "flex";
  $("lateEditBar").style.display = open ? "none" : "flex";
  if (!open) $("lateMsgInp").focus();
});

async function saveLateMsg() {
  const val = $("lateMsgInp").value.trim() || DEFAULT_LATE_MSG;
  await chrome.storage.local.set({ cpLateMsg: val });
  $("lateEditBar").style.display = "none";
  toast("Late message saved");
}
$("saveLateBtn").addEventListener("click", saveLateMsg);
$("lateMsgInp").addEventListener("keydown", (e) => { if (e.key === "Enter") saveLateMsg(); });

$("lateBtn").addEventListener("click", async () => {
  const { cpLateMsg = DEFAULT_LATE_MSG } = await chrome.storage.local.get("cpLateMsg");
  try {
    await navigator.clipboard.writeText(cpLateMsg);
    toast("Copied!");
  } catch {
    toast("Clipboard copy failed");
  }
});

render();
