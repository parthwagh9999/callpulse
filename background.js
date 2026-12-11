// CallPulse — Zero-Login Local ICS & Meeting Countdown Engine
function unescapeIcs(str = "") {
  return String(str)
    .replace(/\\n/gi, "\n")
    .replace(/\\,/g, ",")
    .replace(/\\;/g, ";")
    .replace(/\\\\/g, "\\");
}

function extractCallUrl(text = "") {
  const clean = unescapeIcs(text);
  const m = clean.match(
    /https?:\/\/(?:meet\.google\.com\/[a-z0-9-]+|[a-z0-9.-]*zoom\.us\/(?:j|wc\/join)\/[^\s<>"]+|teams\.microsoft\.com\/l\/meetup-join\/[^\s<>"]+|teams\.live\.com\/meet\/[^\s<>"]+|[a-z0-9.-]*webex\.com\/(?:meet|join)\/[^\s<>"]+|meet\.jit\.si\/[^\s<>"]+)/i
  );
  return m ? m[0].replace(/[),.;\]>]+$/, "") : "";
}

function getTzOffsetMs(timeZone, utcMs) {
  try {
    const dtf = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      hour12: false
    });
    const parts = {};
    for (const p of dtf.formatToParts(new Date(utcMs))) {
      parts[p.type] = p.value;
    }
    const hr = parts.hour === "24" ? 0 : Number(parts.hour);
    const asUtc = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), hr, Number(parts.minute), Number(parts.second));
    return asUtc - utcMs;
  } catch {
    return null;
  }
}

function parseIcsDate(rawVal = "", tzid = "") {
  const val = rawVal.trim();
  // All-day YYYYMMDD
  const dateOnly = val.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (dateOnly) {
    return {
      ms: new Date(+dateOnly[1], +dateOnly[2] - 1, +dateOnly[3], 0, 0, 0).getTime(),
      allDay: true
    };
  }
  const m = val.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (!m) return null;
  const [, yr, mo, dy, hr, mn, sc, z] = m;
  if (z === "Z") {
    return { ms: Date.UTC(+yr, +mo - 1, +dy, +hr, +mn, +sc), allDay: false };
  }
  if (tzid) {
    const approxUtc = Date.UTC(+yr, +mo - 1, +dy, +hr, +mn, +sc);
    const off = getTzOffsetMs(tzid.replace(/^"|"$/g, ""), approxUtc);
    if (off !== null) {
      return { ms: approxUtc - off, allDay: false };
    }
  }
  return { ms: new Date(+yr, +mo - 1, +dy, +hr, +mn, +sc).getTime(), allDay: false };
}

function parsePropLine(block, propName) {
  const re = new RegExp(`^${propName}(?:;([^:]+))?:([^\\r\\n]+)$`, "m");
  const m = block.match(re);
  if (!m) return null;
  const params = m[1] || "";
  const tzMatch = params.match(/TZID=([^;]+)/i);
  return { val: m[2].trim(), params, tzid: tzMatch ? tzMatch[1] : "" };
}

const ICS_DAYS = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

function expandRRule(startMs, durMs, rruleStr, exDatesSet, windowStart, windowEnd) {
  const parts = {};
  for (const kv of rruleStr.split(";")) {
    const [k, v] = kv.split("=");
    if (k && v) parts[k.toUpperCase()] = v.toUpperCase();
  }
  const freq = parts.FREQ;
  if (!["DAILY", "WEEKLY", "MONTHLY"].includes(freq)) {
    return [startMs];
  }
  const interval = Math.max(1, parseInt(parts.INTERVAL || "1", 10) || 1);
  const maxCount = parts.COUNT ? Math.max(1, parseInt(parts.COUNT, 10) || 1) : 500;
  let untilMs = windowEnd;
  if (parts.UNTIL) {
    const u = parseIcsDate(parts.UNTIL);
    if (u) untilMs = Math.min(untilMs, u.ms + (u.allDay ? 86399999 : 0));
  }

  const out = [];
  let emitted = 0;

  if (freq === "WEEKLY" && parts.BYDAY) {
    const byDays = parts.BYDAY.split(",").map((d) => ICS_DAYS[d.slice(-2)]).filter((n) => n !== undefined);
    if (!byDays.length) byDays.push(new Date(startMs).getDay());
    const base = new Date(startMs);
    const startWeekSun = new Date(base);
    startWeekSun.setDate(base.getDate() - base.getDay());
    for (let w = 0; w < 120 && emitted < maxCount; w += interval) {
      for (const dayIdx of byDays.sort((a, b) => a - b)) {
        const cand = new Date(startWeekSun);
        cand.setDate(startWeekSun.getDate() + w * 7 + dayIdx);
        cand.setHours(base.getHours(), base.getMinutes(), base.getSeconds(), 0);
        const ms = cand.getTime();
        if (ms < startMs) continue;
        if (ms > untilMs || emitted >= maxCount) break;
        emitted++;
        if (ms + durMs >= windowStart && ms <= windowEnd && !exDatesSet.has(ms)) {
          out.push(ms);
        }
      }
      if (startWeekSun.getTime() + w * 7 * 86400000 > untilMs) break;
    }
    return out;
  }

  let cur = new Date(startMs);
  for (let i = 0; i < 400 && emitted < maxCount; i++) {
    const ms = cur.getTime();
    if (ms > untilMs) break;
    emitted++;
    if (ms + durMs >= windowStart && ms <= windowEnd && !exDatesSet.has(ms)) {
      out.push(ms);
    }
    if (freq === "DAILY") cur.setDate(cur.getDate() + interval);
    else if (freq === "WEEKLY") cur.setDate(cur.getDate() + 7 * interval);
    else if (freq === "MONTHLY") cur.setMonth(cur.getMonth() + interval);
  }
  return out;
}

function parseIcs(icsText) {
  if (!icsText || !icsText.includes("BEGIN:VCALENDAR")) {
    throw new Error("Invalid .ics calendar data");
  }
  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const blocks = unfolded.split("BEGIN:VEVENT").slice(1);
  const now = Date.now();
  const windowStart = now - 3600000;
  const windowEnd = now + 14 * 86400000;
  const events = [];

  for (const rawBlock of blocks) {
    const block = rawBlock.split("END:VEVENT")[0] || rawBlock;
    const sumProp = parsePropLine(block, "SUMMARY");
    const title = unescapeIcs(sumProp?.val || "Meeting").trim();
    const dtStartProp = parsePropLine(block, "DTSTART");
    if (!dtStartProp) continue;
    const startParsed = parseIcsDate(dtStartProp.val, dtStartProp.tzid);
    if (!startParsed) continue;

    const dtEndProp = parsePropLine(block, "DTEND");
    const endParsed = dtEndProp ? parseIcsDate(dtEndProp.val, dtEndProp.tzid) : null;
    const defaultDur = startParsed.allDay ? 86400000 : 30 * 60000;
    const durMs = endParsed && endParsed.ms > startParsed.ms ? (endParsed.ms - startParsed.ms) : defaultDur;

    const exDatesSet = new Set();
    const exMatches = block.matchAll(/^EXDATE(?:;([^:]+))?:([^\r\n]+)$/gm);
    for (const em of exMatches) {
      const tzM = (em[1] || "").match(/TZID=([^;]+)/i);
      const tz = tzM ? tzM[1] : "";
      for (const token of em[2].split(",")) {
        const parsedEx = parseIcsDate(token.trim(), tz);
        if (parsedEx) exDatesSet.add(parsedEx.ms);
      }
    }

    const uid = (parsePropLine(block, "UID")?.val || title.slice(0, 12)).replace(/[^a-zA-Z0-9_-]/g, "");
    const callUrl = extractCallUrl(block);
    const rruleProp = parsePropLine(block, "RRULE");

    const instances = rruleProp
      ? expandRRule(startParsed.ms, durMs, rruleProp.val, exDatesSet, windowStart, windowEnd)
      : (startParsed.ms + durMs >= windowStart && startParsed.ms <= windowEnd && !exDatesSet.has(startParsed.ms) ? [startParsed.ms] : []);

    for (const instStart of instances) {
      events.push({
        id: `ics_${uid}_${instStart}`,
        title,
        startMs: instStart,
        endMs: instStart + durMs,
        callUrl
      });
    }
  }
  return events;
}

async function syncIcs() {
  const { cpIcsUrl = "" } = await chrome.storage.local.get("cpIcsUrl");
  if (!cpIcsUrl) {
    await chrome.storage.local.set({ cpIcsEvents: [] });
    return { ok: true, cleared: true, count: 0 };
  }
  try {
    const res = await fetch(cpIcsUrl);
    if (!res.ok) return { ok: false, error: `HTTP ${res.status} fetching ICS` };
    const text = await res.text();
    const events = parseIcs(text);
    await chrome.storage.local.set({ cpIcsEvents: events, cpLastSync: Date.now() });
    return { ok: true, count: events.length };
  } catch (err) {
    return { ok: false, error: err?.message || "Failed to fetch/parse ICS" };
  }
}

async function refreshBadge() {
  const { cpManual = [], cpIcsEvents = [], cpNotified = {}, cpDismissed = [], cpNotifUrls = {} } =
    await chrome.storage.local.get(["cpManual", "cpIcsEvents", "cpNotified", "cpDismissed", "cpNotifUrls"]);
  const now = Date.now();
  const dismissedSet = new Set(cpDismissed);
  const all = [...cpManual, ...cpIcsEvents]
    .filter((e) => e.endMs > now && !dismissedSet.has(e.id))
    .sort((a, b) => a.startMs - b.startMs);
  const next = all[0];
  if (!next) {
    await chrome.action.setBadgeText({ text: "" });
    return;
  }
  const mins = Math.ceil((next.startMs - now) / 60000);
  if (mins <= 60 && mins >= -5) {
    await chrome.action.setBadgeText({ text: mins <= 0 ? "NOW" : `${mins}m` });
    await chrome.action.setBadgeBackgroundColor({ color: mins <= 2 ? "#EF4444" : mins <= 5 ? "#F59E0B" : "#2563EB" });
    if (mins <= 2 && mins >= 0 && !cpNotified[next.id]) {
      cpNotified[next.id] = true;
      if (next.callUrl) cpNotifUrls[next.id] = next.callUrl;
      await chrome.storage.local.set({ cpNotified, cpNotifUrls });
      chrome.notifications.create(next.id, {
        type: "basic",
        iconUrl: "icons/icon128.png",
        title: `Starting in ${Math.max(1, mins)}m: ${next.title}`,
        message: next.callUrl ? "Click to join call & mute background tabs." : "Your upcoming event is about to start."
      });
    }
  } else {
    await chrome.action.setBadgeText({ text: "" });
  }
}

function setupAlarms() {
  chrome.alarms.create("cp_badge", { periodInMinutes: 1 });
  chrome.alarms.create("cp_sync", { periodInMinutes: 15 });
}

chrome.runtime.onInstalled.addListener(() => {
  setupAlarms();
  refreshBadge();
});

chrome.runtime.onStartup.addListener(() => {
  setupAlarms();
  syncIcs().then(refreshBadge);
});

chrome.alarms.onAlarm.addListener(async (a) => {
  if (a.name === "cp_sync") await syncIcs();
  await refreshBadge();
});

chrome.notifications.onClicked.addListener(async (notifId) => {
  const { cpNotifUrls = {} } = await chrome.storage.local.get("cpNotifUrls");
  const url = cpNotifUrls[notifId];
  if (url) {
    const tabs = await chrome.tabs.query({ audible: true });
    for (const t of tabs) await chrome.tabs.update(t.id, { muted: true }).catch(() => {});
    await chrome.tabs.create({ url });
  }
  chrome.notifications.clear(notifId).catch(() => {});
});

chrome.runtime.onMessage.addListener((msg, _s, sendResponse) => {
  (async () => {
    if (msg.type === "SYNC_ICS") {
      const res = await syncIcs();
      await refreshBadge();
      sendResponse(res);
    } else if (msg.type === "JOIN_CALL") {
      if (msg.autoMute) {
        const tabs = await chrome.tabs.query({ audible: true });
        for (const t of tabs) await chrome.tabs.update(t.id, { muted: true }).catch(() => {});
      }
      if (msg.url) await chrome.tabs.create({ url: msg.url });
      sendResponse({ ok: true });
    } else if (msg.type === "REFRESH") {
      await refreshBadge();
      sendResponse({ ok: true });
    }
  })();
  return true;
});
