"use strict";

const http = require("node:http");
const path = require("node:path");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");

const ROOT = __dirname;
const PUBLIC_ROOT = path.join(ROOT, "public");
const DATA_ROOT = path.join(ROOT, ".data");
const REQUESTS_FILE = path.join(DATA_ROOT, "consultation-requests.jsonl");
const PORT = Number.parseInt(process.env.PORT || "3000", 10);
const TEAM_EMAIL = process.env.TEAM_EMAIL || "agenticai1635@gmail.com";
const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "";
const MAX_BODY_BYTES = 12 * 1024;
const RATE_LIMIT_MS = 15 * 60 * 1000;
const RATE_LIMIT_COUNT = 5;
const rateLimits = new Map();

const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

const secureHeaders = {
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

const jsonResponse = (response, statusCode, body, headers = {}) => {
  response.writeHead(statusCode, {
    ...secureHeaders,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  response.end(JSON.stringify(body));
};

const getClientKey = (request) => request.socket.remoteAddress || "unknown";

const isRateLimited = (request) => {
  const now = Date.now();
  const key = getClientKey(request);
  const recent = (rateLimits.get(key) || []).filter((time) => now - time < RATE_LIMIT_MS);
  if (recent.length >= RATE_LIMIT_COUNT) {
    rateLimits.set(key, recent);
    return true;
  }
  recent.push(now);
  rateLimits.set(key, recent);
  if (rateLimits.size > 1000) {
    for (const [ip, times] of rateLimits) {
      if (!times.some((time) => now - time < RATE_LIMIT_MS)) rateLimits.delete(ip);
    }
  }
  return false;
};

const readJsonBody = async (request) => {
  const parts = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > MAX_BODY_BYTES) {
      const error = new Error("Request is too large.");
      error.statusCode = 413;
      throw error;
    }
    parts.push(part);
  }
  try {
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
  } catch {
    const error = new Error("Please check the form and try again.");
    error.statusCode = 400;
    throw error;
  }
};

const cleanText = (value, maxLength) => {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, maxLength);
};

const validateRequest = (body) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "Please send a valid consultation request." };
  if (cleanText(body.website, 200)) return { spam: true };
  const request = {
    name: cleanText(body.name, 100),
    businessName: cleanText(body.businessName, 120),
    email: cleanText(body.email, 254),
    phone: cleanText(body.phone, 32),
    industry: cleanText(body.industry, 80),
    service: cleanText(body.service, 80),
    preferredDate: cleanText(body.preferredDate, 10),
    preferredTime: cleanText(body.preferredTime, 5),
    requirements: cleanText(body.requirements, 1500),
  };

  const allowedIndustries = new Set([
    "Restaurant or café", "Beauty or wellness", "Gym or fitness", "Clinic or healthcare",
    "Real estate", "Hotel or hospitality", "E-commerce", "Professional services", "Other",
  ]);
  const allowedServices = new Set([
    "Customer support", "Appointment booking", "Order management", "WhatsApp automation",
    "Team notifications", "AI business assistant", "Not sure yet",
  ]);
  const allowedTimes = new Set(["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"]);
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(request.preferredDate);
  const dateIsReal = dateMatch && new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]))).toISOString().slice(0, 10) === request.preferredDate;
  const utcToday = new Date().toISOString().slice(0, 10);

  if (!request.name || !request.businessName || !request.email || !request.phone || !request.industry || !request.service || !request.preferredDate || !request.preferredTime) {
    return { error: "Please complete all required fields." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(request.email)) return { error: "Please enter a valid email address." };
  if (!/^[+\d][\d\s().-]{6,30}$/.test(request.phone)) return { error: "Please enter a valid WhatsApp number." };
  if (!allowedIndustries.has(request.industry) || !allowedServices.has(request.service)) return { error: "Please choose an industry and service from the list." };
  if (!dateIsReal || request.preferredDate < utcToday || !allowedTimes.has(request.preferredTime)) return { error: "Please choose a valid upcoming date and time." };
  return { request };
};

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);

const emailIsConfigured = () => Boolean(RESEND_API_KEY && RESEND_FROM_EMAIL && TEAM_EMAIL);

const sendEmail = async ({ to, subject, html, text, replyTo }) => {
  if (!emailIsConfigured()) return false;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: RESEND_FROM_EMAIL, to: [to], subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
    signal: AbortSignal.timeout(6500),
  });
  if (!response.ok) throw new Error("email_provider_failed");
  return true;
};

const sendNotifications = async (consultation) => {
  if (!emailIsConfigured()) return;
  const fields = [
    ["Name", consultation.name], ["Business", consultation.businessName], ["Email", consultation.email],
    ["WhatsApp", consultation.phone], ["Industry", consultation.industry], ["Service", consultation.service],
    ["Preferred date", consultation.preferredDate], ["Preferred time", consultation.preferredTime],
    ["Requirements", consultation.requirements || "Not provided"],
  ];
  const rows = fields.map(([key, value]) => `<tr><th align="left" style="padding:8px 12px;border-bottom:1px solid #e2edf3;color:#526d84">${escapeHtml(key)}</th><td style="padding:8px 12px;border-bottom:1px solid #e2edf3;color:#0f223d">${escapeHtml(value)}</td></tr>`).join("");
  const safeFields = fields.map(([key, value]) => `${key}: ${value}`).join("\n");
  try {
    await sendEmail({
      to: TEAM_EMAIL,
      subject: `Consultation request — ${consultation.businessName}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;color:#0f223d"><h2>New AI AGENTS consultation request</h2><p>A visitor requested a preferred meeting time. Follow up to confirm availability.</p><table style="border-collapse:collapse;width:100%">${rows}</table><p style="font-size:12px;color:#526d84">Request ID: ${escapeHtml(consultation.id)}</p></div>`,
      text: `New AI AGENTS consultation request\n\n${safeFields}\n\nRequest ID: ${consultation.id}`,
      replyTo: consultation.email,
    });
  } catch {
    console.error("AI AGENTS team notification could not be delivered.");
  }
  try {
    await sendEmail({
      to: consultation.email,
      subject: "We received your AI AGENTS consultation request",
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#0f223d"><h2>Thanks for getting in touch.</h2><p>We received your consultation request for ${escapeHtml(consultation.businessName)}. Our team will contact you to follow up and confirm a suitable time.</p><p>This message confirms receipt of your request only; it does not reserve a time slot.</p><p>AI AGENTS<br/>agenticai1635@gmail.com</p></div>`,
      text: `Thanks for getting in touch. We received your consultation request for ${consultation.businessName}. Our team will contact you to follow up and confirm a suitable time. This confirms receipt only; it does not reserve a time slot.\n\nAI AGENTS`,
    });
  } catch {
    console.error("AI AGENTS visitor confirmation could not be delivered.");
  }
};

const handleConsultation = async (request, response, url) => {
  if (request.method !== "POST") {
    jsonResponse(response, 405, { ok: false, message: "Method not allowed." }, { Allow: "POST" });
    return;
  }
  const origin = request.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== request.headers.host) {
        jsonResponse(response, 403, { ok: false, message: "This request could not be verified." });
        return;
      }
    } catch {
      jsonResponse(response, 403, { ok: false, message: "This request could not be verified." });
      return;
    }
  }
  if (isRateLimited(request)) {
    jsonResponse(response, 429, { ok: false, message: "Too many requests. Please wait a little and try again." }, { "Retry-After": "900" });
    return;
  }

  let body;
  try {
    body = await readJsonBody(request);
  } catch (error) {
    jsonResponse(response, error.statusCode || 400, { ok: false, message: error.message || "Please check the form and try again." });
    return;
  }
  const validated = validateRequest(body);
  if (validated.spam) {
    jsonResponse(response, 201, { ok: true, id: crypto.randomUUID() });
    return;
  }
  if (validated.error) {
    jsonResponse(response, 400, { ok: false, message: validated.error });
    return;
  }

  const consultation = { id: crypto.randomUUID(), receivedAt: new Date().toISOString(), ...validated.request };
  try {
    await fs.mkdir(DATA_ROOT, { recursive: true, mode: 0o700 });
    await fs.appendFile(REQUESTS_FILE, `${JSON.stringify(consultation)}\n`, { encoding: "utf8", mode: 0o600 });
  } catch {
    jsonResponse(response, 500, { ok: false, message: "We couldn’t save your request. Please contact us on WhatsApp." });
    return;
  }
  jsonResponse(response, 201, { ok: true, id: consultation.id });
  await sendNotifications(consultation);
};

const serveStatic = async (request, response, url) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { ...secureHeaders, Allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch {
    response.writeHead(400, secureHeaders);
    response.end("Bad request");
    return;
  }
  if (pathname === "/") pathname = "/index.html";
  const filePath = path.resolve(PUBLIC_ROOT, `.${pathname}`);
  if (!filePath.startsWith(`${PUBLIC_ROOT}${path.sep}`) && filePath !== path.join(PUBLIC_ROOT, "index.html")) {
    response.writeHead(404, secureHeaders);
    response.end("Not found");
    return;
  }
  try {
    const stats = await fs.stat(filePath);
    if (!stats.isFile()) throw new Error("not_a_file");
    const extension = path.extname(filePath).toLowerCase();
    const cacheControl = pathname.startsWith("/frames/") || pathname.startsWith("/brand/")
      ? "public, max-age=86400"
      : "public, max-age=300";
    response.writeHead(200, {
      ...secureHeaders,
      "Content-Type": mimeTypes[extension] || "application/octet-stream",
      "Content-Length": stats.size,
      "Cache-Control": cacheControl,
    });
    if (request.method === "HEAD") response.end();
    else {
      const file = await fs.readFile(filePath);
      response.end(file);
    }
  } catch {
    response.writeHead(404, { ...secureHeaders, "Content-Type": "text/plain; charset=utf-8" });
    response.end("Not found");
  }
};

const server = http.createServer(async (request, response) => {
  let url;
  try { url = new URL(request.url, `http://${request.headers.host || "localhost"}`); } catch {
    jsonResponse(response, 400, { ok: false, message: "Bad request." });
    return;
  }
  if (url.pathname === "/api/consultations") {
    await handleConsultation(request, response, url);
    return;
  }
  await serveStatic(request, response, url);
});

server.listen(PORT, () => {
  console.log(`AI AGENTS website ready on http://localhost:${PORT}`);
  if (!emailIsConfigured()) console.log("Email notifications are not configured; consultation requests will still be saved privately.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
