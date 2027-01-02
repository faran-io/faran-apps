// First-party anonymous counts for the faran-apps studio site.
//
// The site is plain HTML with no build step, so this wrapper only ever sends
// labels from fixed lists: page slugs, filter names and link targets. Nothing
// from a URL query string, a form field or anything a visitor types can reach a
// payload. Counts go to our own collector at telemetry.faran.io through the
// shared SDK in telemetry-sdk.js (vendored from faran-telemetry).
//
// Fail silent: offline, blocked or before the collector is live, a send does
// nothing and the queue waits on the device. Off on localhost, 127.0.0.1 and
// file:// pages. A local build or a test can force it on with
// window.FARAN_APPS_TELEMETRY = true, or override any SDK option with
// window.FARAN_APPS_TELEMETRY = { enabled, endpoint, fetchFn, nowFn, storage }.

import { createTelemetry } from "./telemetry-sdk.js";

export const SITE_APP = "faran-apps";
export const SITE_VERSION = "1.0.0";
export const ENDPOINT = "https://telemetry.faran.io/v1/events";

// The 12 titles with a support page and a privacy policy. wickdeep redirects to
// grudgewing, so it is counted as a redirect and not as a title of its own.
export const TITLE_SLUGS = [
  "ashmark",
  "blaster-island",
  "forms-of-torture",
  "gridluck",
  "grudgewing",
  "letter-ride",
  "marble-relay",
  "overdub",
  "picture-night",
  "quad-clash",
  "touchdown-dash",
  "zero-bars",
];

export const FILTER_IDS = {
  all: "filter_all",
  games: "filter_games",
  apps: "filter_apps",
  live: "filter_live",
  support: "filter_support",
};

const JUMP_IDS = {
  "#titles": "jump_titles",
  "#support": "jump_support",
  "#studio": "jump_studio",
  "#main": "jump_main",
};

// Only these off-site links are counted. Anything else is ignored, so an
// arbitrary href can never become a label.
const LINK_IDS = [
  [/^mailto:info@faran\.io(?:$|\?)/i, "email_support"],
  [/^https:\/\/support\.google\.com\/googleplay\/answer\/2479637\/?$/, "refund_google_play"],
  [/^https:\/\/reportaproblem\.apple\.com\/?$/, "refund_apple"],
];

// Turns a pathname into one of a short list of page labels. Query strings and
// hashes are never read, so ?filter=, ?email= or anything else in a URL cannot
// become a payload field.
export function screenIdFor(pathname) {
  const raw = String(pathname || "").split("?")[0].split("#")[0];
  const path = raw.replace(/^\/faran-apps(?=\/|$)/, "");
  const parts = path.split("/").filter(Boolean).map((part) => part.toLowerCase());
  if (parts.length > 0 && parts[parts.length - 1] === "index.html") parts.pop();
  if (parts.length === 0) return "hub";
  const first = parts[0];
  if (first === "404.html" || first === "404") return "not_found";
  if (first === "wickdeep") {
    return parts[1] === "privacy" ? "redirect_wickdeep_privacy" : "redirect_wickdeep";
  }
  if (!TITLE_SLUGS.includes(first)) return "other";
  if (parts.length === 1) return first;
  if (parts.length === 2 && parts[1] === "privacy") return `${first}_privacy`;
  return "other";
}

// Turns a clicked link into a fixed label, or null when the link is not one we
// count. Relative links are resolved against the page first.
export function linkIdFor(href, pageUrl) {
  const raw = String(href || "").trim();
  if (!raw) return null;
  for (const [pattern, id] of LINK_IDS) {
    if (pattern.test(raw)) return id;
  }
  if (raw.startsWith("#")) return JUMP_IDS[raw] || null;
  let url;
  let page;
  try {
    url = new URL(raw, pageUrl);
    page = new URL(pageUrl);
  } catch {
    return null;
  }
  if (url.origin !== page.origin) return null;
  // A jump link that stays on this page is counted as the section it opens.
  if (url.pathname === page.pathname && JUMP_IDS[url.hash]) return JUMP_IDS[url.hash];
  const screen = screenIdFor(url.pathname);
  if (screen === "hub") return "hub";
  if (screen === "other" || screen === "not_found") return null;
  if (screen.startsWith("redirect_wickdeep")) return "redirect_wickdeep";
  return screen.endsWith("_privacy") ? screen : `${screen}_support`;
}

export function filterIdFor(name) {
  return FILTER_IDS[String(name || "").toLowerCase()] || null;
}

function isLocalHost(loc) {
  const host = String(loc?.hostname || "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

export function isEnabledFor(loc, override) {
  if (override && typeof override === "object" && override.enabled !== undefined) {
    return Boolean(override.enabled);
  }
  if (override === true) return true;
  if (override === false) return false;
  if (String(loc?.protocol || "") === "file:") return false;
  return !isLocalHost(loc);
}

// Wires the SDK to the page. Returns null when there is no DOM (for example a
// unit test that only imports the pure helpers above).
export function createSiteTelemetry(env = {}) {
  const win = env.window || (typeof window !== "undefined" ? window : null);
  const doc = env.document || (typeof document !== "undefined" ? document : null);
  if (!win || !doc) return null;

  const loc = env.location || win.location || {};
  const override = env.override !== undefined ? env.override : win.FARAN_APPS_TELEMETRY;
  const opts = override && typeof override === "object" ? override : {};
  const enabled = isEnabledFor(loc, override);

  const tel = createTelemetry({
    app: SITE_APP,
    version: SITE_VERSION,
    platform: "web",
    endpoint: opts.endpoint || ENDPOINT,
    enabled,
    storage: opts.storage,
    nowFn: opts.nowFn,
    fetchFn: opts.fetchFn,
  });

  const pageId = screenIdFor(loc.pathname);
  const api = {
    client: tel,
    pageId,
    enabled,
    pending: () => tel.pendingCount(),
    flush: () => tel.flush(),
    endSession: () => {},
    destroy: () => {},
  };
  try {
    win.FaranAppsTelemetry = api;
  } catch {
    // A frozen window object is not a reason to break the page.
  }

  // Off on localhost, 127.0.0.1 and file pages: no storage writes, no listeners
  // and no requests at all.
  if (!enabled) return api;

  const bootMs =
    typeof win.performance?.now === "function" ? Math.round(win.performance.now()) : undefined;
  tel.open(bootMs);
  tel.screen(pageId);
  if (pageId === "not_found") {
    // A 404 is a broken inbound link or a typo. Counted by type, never by the
    // address that missed.
    tel.frustration("error", "not_found", 1);
  }

  let sessionEnded = false;
  const endOnce = () => {
    if (sessionEnded) return;
    sessionEnded = true;
    tel.endSession();
  };

  const onClick = (event) => {
    const target = event?.target;
    if (!target || typeof target.closest !== "function") return;
    const tab = target.closest("[role='tab'][data-filter]");
    if (tab) {
      const id = filterIdFor(tab.getAttribute("data-filter"));
      if (id) tel.feature(id, "use");
      return;
    }
    const link = target.closest("a[href]");
    if (!link) return;
    const id = linkIdFor(link.getAttribute("href"), loc.href);
    if (id) tel.feature(id, "use");
  };

  const onPointer = (event) => {
    tel.recordTap(event?.clientX || 0, event?.clientY || 0, pageId);
  };
  const onVisibility = () => {
    if (doc.visibilityState === "hidden") endOnce();
  };
  const onPageHide = () => endOnce();
  const onError = (event) => {
    const code = String(event?.error?.name || "runtime_error");
    tel.frustration("error", code, 1);
  };

  doc.addEventListener("click", onClick, true);
  doc.addEventListener("pointerdown", onPointer, { passive: true });
  doc.addEventListener("visibilitychange", onVisibility);
  win.addEventListener("pagehide", onPageHide);
  win.addEventListener("error", onError);

  api.endSession = endOnce;
  api.destroy = () => {
    doc.removeEventListener("click", onClick, true);
    doc.removeEventListener("pointerdown", onPointer);
    doc.removeEventListener("visibilitychange", onVisibility);
    win.removeEventListener("pagehide", onPageHide);
    win.removeEventListener("error", onError);
  };
  return api;
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  const start = () => createSiteTelemetry();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
}
