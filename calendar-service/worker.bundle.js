// public/domain.js
var DEFAULT_SETTINGS = { id: "main", displayName: "Sam", timezone: "Australia/Sydney", titleTemplate: "{person} - Work", shareLocation: true, shareCrew: false, shareNotes: false, eventTypes: ["excavate", "prep", "pour"], jobIds: [] };
function localUTC(value, zone = "Australia/Sydney") {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value || "")) throw Error("Choose a valid date and time.");
  const [y, m, d, h, mi] = value.match(/\d+/g).map(Number), target = Date.UTC(y, m - 1, d, h, mi);
  const check = new Date(target);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d || h > 23 || mi > 59) throw Error("Choose a valid date and time.");
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  let guess = target;
  for (let i = 0; i < 4; i++) {
    const p = Object.fromEntries(fmt.formatToParts(new Date(guess)).filter((x) => x.type !== "literal").map((x) => [x.type, Number(x.value)]));
    const diff = target - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    if (!diff) return new Date(guess).toISOString();
    guess += diff;
  }
  throw Error("That local time does not exist because of daylight saving.");
}
function icsEscape(value) {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/\r?\n/g, "\\n").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r/g, "");
}
function foldLine(value) {
  const encoder = new TextEncoder();
  let parts = [], part = "", bytes = 0;
  for (const char of value) {
    const n = encoder.encode(char).length;
    if (bytes + n > 75) {
      parts.push(part);
      part = " ";
      bytes = 1;
    }
    part += char;
    bytes += n;
  }
  parts.push(part);
  return parts.join("\r\n");
}
var stamp = (value) => value.replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
function calendarICS(state, options = {}, onlyEvent = null, method = "PUBLISH") {
  const cfg = { ...DEFAULT_SETTINGS, ...options }, jobs = state.jobs || {}, people = state.contractors || {};
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Brunacci Concreting//Work Calendar//EN", "CALSCALE:GREGORIAN", "METHOD:" + method, "X-WR-CALNAME:Brunacci Work", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"];
  for (const event of Object.values(state.events || {})) {
    if (onlyEvent && event.id !== onlyEvent) continue;
    if (!onlyEvent && !(cfg.eventTypes || []).includes(event.type)) continue;
    if ((cfg.jobIds || []).length && !cfg.jobIds.includes(event.jobId)) continue;
    const job = jobs[event.jobId];
    if (!job) continue;
    const cancelled = event.deleted || job.deleted || job.status === "cancelled";
    const crew = (event.contractorIds || []).map((id) => people[id]?.name).filter(Boolean).join(", ");
    const title = String(cfg.titleTemplate || "{person} - Work").replace(/\{(person|job|type)\}/g, (_, k) => ({ person: cfg.displayName, job: job.title, type: event.type === "excavate" ? "Excavate" : event.type === "prep" ? "Prep" : event.type === "pour" ? "Pour" : "Work" })[k]);
    lines.push("BEGIN:VEVENT", "UID:" + event.id + "@brunacci.app", "DTSTAMP:" + stamp([event.updatedAt, job.updatedAt].filter(Boolean).sort().pop() || "2026-01-01T00:00:00.000Z"), "SEQUENCE:" + ((event.version || 0) + (job.version || 0)), "DTSTART:" + stamp(localUTC(event.start)), "DTEND:" + stamp(localUTC(event.end)), "SUMMARY:" + icsEscape(title), "STATUS:" + (cancelled ? "CANCELLED" : "CONFIRMED"));
    if (cfg.shareLocation) lines.push("LOCATION:" + icsEscape(job.address));
    const details = [];
    if (cfg.shareCrew && crew) details.push("Crew: " + crew);
    if (cfg.shareNotes && job.notes) details.push(job.notes);
    if (details.length) lines.push("DESCRIPTION:" + icsEscape(details.join("\n")));
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

// calendar-service/core.js
var token = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, "0")).join("");
var hash = async (text) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), (n) => n.toString(16).padStart(2, "0")).join("");
var escape = (text) => String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function project(state) {
  const out = { events: {}, people: {}, jobs: {}, feeds: {} };
  for (const [id, e] of Object.entries(state.events || {})) out.events[id] = { id, jobId: e.jobId, type: e.type, start: e.start, end: e.end, contractorIds: e.contractorIds, deleted: !!e.deleted, updatedAt: e.updatedAt || "" };
  for (const [id, p] of Object.entries(state.contractors || state.people || {})) out.people[id] = { id, name: p.name, email: p.email || "", deleted: !!p.deleted, updatedAt: p.updatedAt || "" };
  for (const [id, j] of Object.entries(state.jobs || {})) out.jobs[id] = { id, title: j.title, address: j.address || "", status: j.status, deleted: !!j.deleted, updatedAt: j.updatedAt || "" };
  for (const [id, f] of Object.entries(state.feeds || {})) out.feeds[id] = { id, name: f.name || "Work", displayName: f.displayName || "Sam", titleTemplate: f.titleTemplate || "{person} - Work", eventTypes: f.eventTypes || ["excavate", "prep", "pour"], jobIds: f.jobIds || [], shareLocation: !!f.shareLocation, deleted: !!f.deleted, updatedAt: f.updatedAt || "" };
  return out;
}
function validateProjection(input) {
  if (!input || JSON.stringify(input).length > 9e5) throw Error("Calendar sync is too large.");
  const id = (v) => typeof v === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(v) && !["__proto__", "constructor", "prototype"].includes(v);
  for (const kind of ["events", "people", "jobs", "feeds"]) {
    if (!input[kind] || typeof input[kind] !== "object" || Array.isArray(input[kind]) || Object.keys(input[kind]).length > 2e3) throw Error("Invalid " + kind);
    for (const [key, r] of Object.entries(input[kind])) {
      if (!id(key) || !r || r.id !== key) throw Error("Invalid record ID.");
      if (r.updatedAt && !Number.isFinite(Date.parse(r.updatedAt))) throw Error("Invalid modification date.");
    }
  }
  for (const e of Object.values(input.events)) {
    if (!id(e.jobId) || !Array.isArray(e.contractorIds) || e.contractorIds.length > 50 || e.contractorIds.some((c) => !id(c))) throw Error("Invalid crew.");
    if (localUTC(e.start) >= localUTC(e.end)) throw Error("Invalid day times.");
    if (!["excavate", "prep", "pour", "other"].includes(e.type)) throw Error("Invalid work type.");
  }
  for (const p of Object.values(input.people)) if (typeof p.name !== "string" || p.name.length > 180 || p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email) || p.email?.length > 254) throw Error("Invalid contractor.");
  for (const j of Object.values(input.jobs)) if (typeof j.title !== "string" || j.title.length > 180 || typeof j.address !== "string" || j.address.length > 1e3) throw Error("Invalid job.");
  return project(input);
}
var signature = (e, p) => JSON.stringify([e.start, e.end, e.type, e.jobId, p.email.toLowerCase()]);
function active(doc, e, p) {
  const j = doc.jobs[e?.jobId];
  return !!(e && !e.deleted && j && !j.deleted && !["cancelled", "rejected"].includes(j.status) && p && !p.deleted && p.email && e.contractorIds.includes(p.id));
}
function enqueue(doc, inv, kind, now) {
  const id = inv.id + ":" + inv.sequence + ":" + kind;
  if (doc.mail[id]) return;
  doc.mail[id] = { id, invitationId: inv.id, sequence: inv.sequence, kind, createdAt: now, attempts: 0, state: "pending" };
}
async function applyProjection(doc, input, ownerEmail, now = (/* @__PURE__ */ new Date()).toISOString()) {
  for (const kind of ["events", "people", "jobs"]) for (const [id, r] of Object.entries(input[kind])) {
    const old = doc[kind][id];
    if (old?.updatedAt && r.updatedAt < old.updatedAt) continue;
    if (old?.updatedAt && old.updatedAt === r.updatedAt && JSON.stringify(old) !== JSON.stringify(r)) throw Object.assign(Error("Calendar record changed on another device. Refresh backup before retrying."), { status: 409 });
    if (JSON.stringify(old) !== JSON.stringify(r)) doc.icalRevision = (doc.icalRevision || 0) + 1;
    doc[kind][id] = r;
  }
  for (const [id, f] of Object.entries(input.feeds)) {
    const old = doc.feeds[id];
    if (old?.updatedAt && f.updatedAt < old.updatedAt || old?.deleted && !f.deleted && f.updatedAt <= old.updatedAt) continue;
    doc.feeds[id] = { ...f, token: old?.token || token() };
  }
  for (const inv of Object.values(doc.invitations)) {
    const e = doc.events[inv.eventId], p = doc.people[inv.contractorId];
    if (!active(doc, e, p) && inv.status !== "cancelled") {
      inv.status = "cancelled";
      inv.sequence++;
      inv.updatedAt = now;
      for (const m of Object.values(doc.mail)) if (m.invitationId === inv.id && m.state === "pending") m.state = "superseded";
      if (inv.sentAt && !inv.autoConfirmed) enqueue(doc, inv, "cancel", now);
    }
  }
  for (const e of Object.values(doc.events)) for (const id of new Set(e.contractorIds || [])) {
    const p = doc.people[id];
    if (!active(doc, e, p)) continue;
    const key = await hash(e.id + ":" + p.id), old = doc.invitations[key], sig = signature(e, p);
    if (old?.signature === sig && old.status !== "cancelled") continue;
    if (localUTC(e.end) < now) continue;
    if (old) {
      for (const m of Object.values(doc.mail)) if (m.invitationId === key && m.state === "pending") m.state = "superseded";
    }
    const inv = { id: key, eventId: e.id, contractorId: p.id, jobId: e.jobId, start: e.start, end: e.end, type: e.type, email: p.email, signature: sig, token: token(), sequence: (old?.sequence || 0) + 1, status: p.email.toLowerCase() === ownerEmail.trim().toLowerCase() ? "confirmed" : "pending", autoConfirmed: p.email.toLowerCase() === ownerEmail.trim().toLowerCase(), updatedAt: now, sentAt: old?.sentAt || null };
    doc.invitations[key] = inv;
    const feedID = "crew_" + p.id;
    if (!doc.feeds[feedID]) doc.feeds[feedID] = { id: feedID, name: p.name + " \xB7 Work", displayName: p.name, titleTemplate: "{job} \xB7 {type}", shareLocation: true, eventTypes: ["excavate", "prep", "pour", "other"], contractorId: p.id, token: token() };
    if (!inv.autoConfirmed) enqueue(doc, inv, old?.sentAt ? "update" : "invite", now);
  }
  return doc;
}
function publicInvitations(doc) {
  return Object.values(doc.invitations).map((i) => ({ id: i.id, eventId: i.eventId, contractorId: i.contractorId, jobId: i.jobId, start: i.start, end: i.end, type: i.type, status: i.status, autoConfirmed: i.autoConfirmed, personEmail: i.email, createdAt: i.updatedAt, delivery: i.autoConfirmed ? "self" : Object.values(doc.mail).some((m) => m.invitationId === i.id && m.sequence === i.sequence && m.state === "failed") ? "failed" : i.sentAt ? "sent" : "queued" }));
}
function feedICS(doc, feed) {
  const events = {};
  for (const [id, e] of Object.entries(doc.events)) {
    if (feed.contractorId && !e.contractorIds.includes(feed.contractorId)) continue;
    const inv = feed.contractorId ? Object.values(doc.invitations).find((i) => i.eventId === id && i.contractorId === feed.contractorId) : null;
    events[id] = { ...e, deleted: e.deleted || !!feed.contractorId && inv?.status !== "confirmed", version: doc.icalRevision || 0, updatedAt: inv?.updatedAt || e.updatedAt };
  }
  return calendarICS({ events, jobs: doc.jobs, contractors: doc.people }, feed);
}
function requestICS(doc, inv, publicURL, ownerEmail) {
  const e = doc.events[inv.eventId], j = doc.jobs[inv.jobId], cfg = { displayName: "Brunacci", titleTemplate: "{job} \xB7 {type}", shareLocation: true, eventTypes: ["excavate", "prep", "pour", "other"] };
  let ics = calendarICS({ events: { [e.id]: { ...e, deleted: e.deleted || inv.status === "cancelled" } }, jobs: { [j.id]: j }, contractors: doc.people }, cfg, e.id, inv.status === "cancelled" ? "CANCEL" : "PUBLISH");
  ics = ics.replace(/SEQUENCE:\d+/, "SEQUENCE:" + (doc.icalRevision || inv.sequence)).replace("END:VEVENT", foldLine("URL:" + publicURL + "/r/" + inv.token) + "\r\nEND:VEVENT");
  return ics;
}

// calendar-service/worker.js
var headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
var json = (data, status = 200) => Response.json(data, { status, headers });
async function load(env) {
  const row = await env.DB.prepare("SELECT revision, document FROM calendar WHERE id=1").first();
  if (!row) throw Error("Apply calendar database migrations first.");
  return { revision: row.revision, doc: JSON.parse(row.document) };
}
async function change(env, fn) {
  for (let tries = 0; tries < 6; tries++) {
    const { revision, doc } = await load(env), value = await fn(doc);
    if (JSON.stringify(doc).length > 18e5) throw Error("Calendar storage needs archiving.");
    const result = await env.DB.prepare("UPDATE calendar SET document=?,revision=revision+1 WHERE id=1 AND revision=?").bind(JSON.stringify(doc), revision).run();
    if (result.meta.changes === 1) return { doc, value, revision: revision + 1 };
  }
  throw Object.assign(Error("Calendar busy. Try again."), { status: 409 });
}
function ready(env) {
  return !!(env.RESEND_API_KEY && env.MAIL_FROM && env.OWNER_EMAIL && env.PUBLIC_URL);
}
function prune(doc) {
  const keep = Date.now() - 30 * 864e5;
  for (const [id, m] of Object.entries(doc.mail)) if (["sent", "superseded"].includes(m.state) && Date.parse(m.createdAt) < keep) delete doc.mail[id];
}
async function deliver(env) {
  if (!env.PUBLIC_URL) {
    const saved = await load(env);
    env = { ...env, PUBLIC_URL: saved.doc.publicURL };
  }
  if (!ready(env)) return;
  await change(env, (doc) => {
    prune(doc);
    for (const inv of Object.values(doc.invitations)) {
      const e = doc.events[inv.eventId], p = doc.people[inv.contractorId];
      if (inv.status !== "confirmed" || inv.autoConfirmed || !active(doc, e, p)) continue;
      const hours = (Date.parse(localUTC(e.start)) - Date.now()) / 36e5;
      if (hours > 0 && hours <= 24) enqueue(doc, inv, "reminder", (/* @__PURE__ */ new Date()).toISOString());
    }
  });
  for (let count = 0; count < 15; count++) {
    const lease = token(), now = Date.now();
    const claimed = await change(env, (doc2) => {
      const item2 = Object.values(doc2.mail).find((m) => m.state === "pending" && (!m.leaseUntil || m.leaseUntil < now) && (!m.nextAttempt || m.nextAttempt < now));
      if (!item2) return null;
      if (now - Date.parse(item2.createdAt) > 20 * 36e5 || item2.attempts >= 5) {
        item2.state = "failed";
        return null;
      }
      const inv2 = doc2.invitations[item2.invitationId];
      if (!inv2 || inv2.sequence !== item2.sequence || inv2.status === "cancelled" && item2.kind !== "cancel") {
        item2.state = "superseded";
        return null;
      }
      item2.lease = lease;
      item2.leaseUntil = now + 3e5;
      item2.attempts++;
      return structuredClone(item2);
    });
    const item = claimed.value;
    if (!item) break;
    const { doc } = await load(env), inv = doc.invitations[item.invitationId], event = doc.events[inv.eventId], job = doc.jobs[inv.jobId], url = env.PUBLIC_URL.replace(/\/$/, "");
    let failure = "";
    try {
      const label = { invite: "Work request", update: "Work request updated", cancel: "Work cancelled", reminder: "Work reminder" }[item.kind], reply = url + "/r/" + inv.token;
      const text = label + " \xB7 " + job.title + "\n" + event.start.replace("T", " ") + " \u2013 " + event.end.replace("T", " ") + " (Sydney time)\n" + (job.address || "") + "\n" + (item.kind === "cancel" ? "This day has been cancelled." : "Respond: " + reply + "\nCalendar: " + reply + "/calendar.ics");
      const ics = requestICS(doc, inv, url, env.OWNER_EMAIL), bytes = new TextEncoder().encode(ics);
      let encoded = "";
      for (const b of bytes) encoded += String.fromCharCode(b);
      const response = await (env.EMAIL_FETCH || fetch)("https://api.resend.com/emails", { method: "POST", signal: AbortSignal.timeout(2e4), headers: { Authorization: "Bearer " + env.RESEND_API_KEY, "Content-Type": "application/json", "Idempotency-Key": "brunacci-" + await hash(item.id + ":" + (item.retryGeneration || 0)) }, body: JSON.stringify({ from: env.MAIL_FROM, to: [inv.email], reply_to: env.OWNER_EMAIL, subject: label + " \xB7 " + job.title, text, html: "<h2>" + escape(label + " \xB7 " + job.title) + "</h2><p>" + escape(event.start.replace("T", " ") + " \u2013 " + event.end.replace("T", " ") + " (Sydney time)") + "</p><p>" + escape(job.address) + "</p>" + (item.kind === "cancel" ? "<p>This day has been cancelled.</p>" : '<p><a href="' + escape(reply) + '">Accept, Maybe or Decline</a></p><p>Use this link to send your response to Brunacci.</p>'), attachments: [{ filename: "work.ics", content: btoa(encoded), content_type: "text/calendar; method=" + (item.kind === "cancel" ? "CANCEL" : "PUBLISH") }] }) });
      if (!response.ok) throw Error("Email provider returned " + response.status);
    } catch (error) {
      failure = error.message;
    }
    await change(env, (doc2) => {
      const current = doc2.mail[item.id];
      if (!current || current.lease !== lease) return;
      current.leaseUntil = 0;
      if (failure) {
        current.error = failure;
        current.nextAttempt = Date.now() + Math.min(36e5, 6e4 * 2 ** current.attempts);
        if (current.attempts >= 5) current.state = "failed";
      } else {
        current.state = "sent";
        current.sentAt = (/* @__PURE__ */ new Date()).toISOString();
        const i = doc2.invitations[item.invitationId];
        if (i && i.sequence === item.sequence) i.sentAt = current.sentAt;
      }
    });
  }
}
var page = (title, body, status = 200) => new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escape(title) + "</title><style>body{font:16px/1.5 system-ui;background:#f3f4ef;color:#203730;margin:0;padding:24px}main{max-width:480px;margin:10vh auto;background:white;padding:24px;border-radius:18px}button,a{display:inline-block;padding:12px;margin:5px;border-radius:9px;border:0;background:#284a38;color:white}h1{font-size:25px}p{white-space:pre-wrap}</style><main><h1>" + escape(title) + "</h1>" + body + "</main></html>", { status, headers: { ...headers, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" } });
async function route(request, env, ctx) {
  const url = new URL(request.url), path = url.pathname;
  if (path.startsWith("/api/")) {
    if (!env.ADMIN_KEY || env.ADMIN_KEY.length < 32) throw Object.assign(Error("Set the calendar administrator key."), { status: 503 });
    if (await hash(request.headers.get("Authorization") || "") !== await hash("Bearer " + env.ADMIN_KEY)) return json({ error: "Calendar access key is incorrect." }, 401);
    if (!env.PUBLIC_URL) {
      await change(env, (d) => {
        d.publicURL = url.origin;
      });
      env.PUBLIC_URL = url.origin;
    }
    if (path === "/api/status" && request.method === "GET") {
      const { doc } = await load(env);
      return json({ ok: true, emailReady: ready(env), pending: Object.values(doc.mail).filter((m) => m.state === "pending").length, failed: Object.values(doc.mail).filter((m) => m.state === "failed").length });
    }
    if (path === "/api/retry" && request.method === "POST") {
      const result = await change(env, (doc) => {
        let count = 0;
        for (const m of Object.values(doc.mail)) {
          if (m.state !== "failed") continue;
          const inv = doc.invitations[m.invitationId];
          if (!inv || inv.sequence !== m.sequence) {
            m.state = "superseded";
            continue;
          }
          m.state = "pending";
          m.retryGeneration = (m.retryGeneration || 0) + 1;
          m.attempts = 0;
          m.createdAt = (/* @__PURE__ */ new Date()).toISOString();
          m.nextAttempt = 0;
          m.leaseUntil = 0;
          count++;
        }
        return count;
      });
      ctx.waitUntil(deliver(env).catch(() => {
      }));
      return json({ queued: result.value });
    }
    if (path === "/api/sync" && request.method === "POST") {
      const text = await request.text();
      if (text.length > 95e4) return json({ error: "Calendar sync is too large." }, 413);
      const input = validateProjection(JSON.parse(text));
      const { doc } = await change(env, (d) => applyProjection(d, input, env.OWNER_EMAIL || ""));
      ctx.waitUntil(deliver(env).catch(() => {
      }));
      return json({ calendar: project(doc), invitations: publicInvitations(doc), feeds: Object.values(doc.feeds).map((f) => ({ id: f.id, url: env.PUBLIC_URL.replace(/\/$/, "") + "/feeds/" + f.token + ".ics" })), emailReady: ready(env), failed: Object.values(doc.mail).filter((m) => m.state === "failed").length });
    }
    return json({ error: "Unknown calendar action." }, 404);
  }
  const feedMatch = path.match(/^\/feeds\/([a-f0-9]{64})\.ics$/);
  if (feedMatch && request.method === "GET") {
    const { doc } = await load(env), f = Object.values(doc.feeds).find((f2) => f2.token === feedMatch[1] && !f2.deleted);
    if (!f) return page("Calendar unavailable", "<p>This calendar link was removed.</p>", 404);
    const ics = feedICS(doc, f);
    return new Response(ics, { headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="work.ics"', ETag: '"' + await hash(ics) + '"' } });
  }
  const match = path.match(/^\/r\/([a-f0-9]{64})(\/calendar\.ics)?$/);
  if (match) {
    const { doc } = await load(env);
    env = { ...env, PUBLIC_URL: env.PUBLIC_URL || doc.publicURL };
    const inv = Object.values(doc.invitations).find((i) => i.token === match[1]);
    if (!inv) return page("Request unavailable", "<p>This request was replaced or removed. Contact Brunacci Concreting for the latest details.</p>", 404);
    if (match[2] && request.method === "GET") {
      return new Response(requestICS(doc, inv, env.PUBLIC_URL, env.OWNER_EMAIL), { headers: { ...headers, "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="work.ics"' } });
    }
    if (request.method === "POST") {
      if (request.headers.get("Origin") !== url.origin) return page("Request denied", "<p>Open the request link and try again.</p>", 403);
      const body = await request.text();
      if (body.length > 2e3) return page("Invalid response", "", 400);
      const status = new URLSearchParams(body).get("response");
      if (!["confirmed", "tentative", "declined"].includes(status)) return page("Invalid response", "", 400);
      const result = await change(env, (d) => {
        const current = Object.values(d.invitations).find((i) => i.token === match[1]);
        if (!current || current.status === "cancelled") return false;
        if (current.status !== status) d.icalRevision = (d.icalRevision || 0) + 1;
        current.status = status;
        current.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
        return true;
      });
      return page(result.value ? "Response saved" : "Request cancelled", "<p>" + (result.value ? escape({ confirmed: "Accepted", tentative: "Maybe", declined: "Declined" }[status]) : "This day is no longer booked.") + "</p>" + (result.value && status !== "declined" ? '<a href="' + path + '/calendar.ics">Add to calendar</a>' : ""), result.value ? 200 : 409);
    }
    if (request.method !== "GET") return new Response(null, { status: 405, headers });
    const job = doc.jobs[inv.jobId], event = doc.events[inv.eventId], personal = doc.feeds["crew_" + inv.contractorId], subscribe = personal ? '<a href="' + escape(env.PUBLIC_URL.replace(/^https:/, "webcal:") + "/feeds/" + personal.token + ".ics") + '">Subscribe to my work calendar</a>' : "";
    return page(inv.status === "cancelled" ? "Work cancelled" : job.title, "<p>" + escape(event.type + " \xB7 " + event.start.replace("T", " ") + " \u2013 " + event.end.replace("T", " ") + " (Sydney time)\n" + job.address) + "</p><p>Response: " + escape(inv.status) + "</p>" + (inv.status === "cancelled" ? "" : '<form method="post"><button name="response" value="confirmed">Accept</button><button name="response" value="tentative">Maybe</button><button name="response" value="declined">Decline</button></form><a href="' + path + '/calendar.ics">Add to calendar</a>' + subscribe));
  }
  return page("Brunacci Calendar", "<p>Open your work-request link, or connect this calendar service from the Brunacci app.</p>");
}
var worker_default = {
  async fetch(request, env, ctx) {
    const origin = request.headers.get("Origin"), allowed = origin && origin === env.APP_ORIGIN;
    let response;
    if (request.method === "OPTIONS") response = new Response(null, { status: 204 });
    else try {
      response = await route(request, { ...env }, ctx);
    } catch (error) {
      response = json({ error: error.status ? error.message : "Calendar request could not complete. Check setup and try again." }, error.status || 400);
    }
    response = new Response(response.body, response);
    if (allowed) {
      response.headers.set("Access-Control-Allow-Origin", origin);
      response.headers.set("Access-Control-Allow-Headers", "Authorization, Content-Type");
      response.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      response.headers.set("Vary", "Origin");
    }
    return response;
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(deliver(env));
  }
};
export {
  worker_default as default,
  deliver
};
