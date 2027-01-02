// Vendored from faran-telemetry/sdk/faran-telemetry.js at commit 54298d2 (SDK 1.0.0).
// Keep in step with upstream. The faran-apps site wrapper is telemetry.js.
// Local change, one fix, the same one the Faran games carry: failedCurrentLevel remembers the level that just
// failed instead of a single yes or no, and is cleared on win, skip, quit and after an abandon. Before it, one
// fail left the flag set, so every later quit on any level counted as an abandon, and a hidden page followed by
// pagehide counted one twice.
// Zero-dependency anonymous aggregate telemetry SDK for Faran apps, games, and web tools.
// Stores ONLY first_play_day, last_open_day, and an offline event queue in localStorage.
// Zero user IDs, zero device IDs, zero cookies, zero IP addresses, zero PII or free text.

const DEFAULT_ENDPOINT = "https://telemetry.faran.io/v1/events";
const MAX_QUEUE = 150;
const BATCH_SIZE = 20;
const RAGE_TAP_COUNT = 5;
const RAGE_TAP_WINDOW_MS = 1500;
const RAGE_TAP_RADIUS_PX = 48;
const FAIL_STREAK_THRESHOLD = 3;

function safeSlug(raw, fallback = "unknown") {
  const s = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return s || fallback;
}

function utcDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

function randomBatchId() {
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`.slice(0, 24);
}

function defaultStorage() {
  try {
    if (typeof localStorage !== "undefined") return localStorage;
  } catch {
    // ignore private mode errors
  }
  const mem = new Map();
  return {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
}

function isLocalHost() {
  try {
    if (typeof location === "undefined") return false;
    return location.hostname === "localhost" || location.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

export function createTelemetry(opts) {
  const app = safeSlug(opts?.app, "unknown");
  const version = String(opts?.version || "1.0.0").replace(/[^0-9A-Za-z._-]/g, "").slice(0, 24) || "1.0.0";
  const platform = opts?.platform === "ios" || opts?.platform === "android" ? opts.platform : "web";
  const endpoint = opts?.endpoint || DEFAULT_ENDPOINT;
  const fetchFn = opts?.fetchFn || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
  const storage = opts?.storage || defaultStorage();
  const nowFn = opts?.nowFn || (() => Date.now());

  const enabled =
    opts?.enabled !== undefined
      ? Boolean(opts.enabled)
      : !(isLocalHost() && !opts?.endpoint);

  const prefix = `ft_${app}_`;
  const keyFirstDay = `${prefix}first_day`;
  const keyLastOpen = `${prefix}last_open`;
  const keyQueue = `${prefix}queue`;

  let queue = [];
  try {
    const saved = storage.getItem(keyQueue);
    if (saved) queue = JSON.parse(saved);
    if (!Array.isArray(queue)) queue = [];
  } catch {
    queue = [];
  }

  let sessionStartMs = nowFn();
  let sessionRounds = 0;
  let activeLevel = null;
  let failStreaks = new Map();
  let failedCurrentLevel = null; // the level that just failed, if any (see the note at the top)
  let flushing = false;
  let lastScreen = null;
  let taps = [];
  let detachedFns = [];

  function saveQueue() {
    try {
      if (queue.length > MAX_QUEUE) queue = queue.slice(queue.length - MAX_QUEUE);
      storage.setItem(keyQueue, JSON.stringify(queue));
    } catch {
      // ignore quota errors
    }
  }

  function enqueue(ev) {
    if (!enabled) return;
    queue.push(ev);
    saveQueue();
    if (queue.length >= BATCH_SIZE) {
      flush();
    }
  }

  async function flush() {
    if (!enabled || flushing || !fetchFn || queue.length === 0) return false;
    flushing = true;
    try {
      while (queue.length > 0) {
        const slice = queue.slice(0, BATCH_SIZE);
        const payload = JSON.stringify({
          batch_id: randomBatchId(),
          app,
          platform,
          version,
          events: slice,
        });
        const res = await fetchFn(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: payload,
          keepalive: true,
        });
        if (res.status === 204 || res.status === 400 || res.status === 413) {
          queue = queue.slice(slice.length);
          saveQueue();
        } else {
          break;
        }
      }
      return true;
    } catch {
      return false;
    } finally {
      flushing = false;
    }
  }

  function open(bootMs) {
    const today = utcDay(new Date(nowFn()));
    let firstDay = storage.getItem(keyFirstDay);
    if (!firstDay) {
      firstDay = today;
      try { storage.setItem(keyFirstDay, firstDay); } catch { /* ignore */ }
    }
    const lastOpen = storage.getItem(keyLastOpen);
    const firstToday = lastOpen !== today ? 1 : 0;
    if (firstToday) {
      try { storage.setItem(keyLastOpen, today); } catch { /* ignore */ }
    }
    const ev = { t: "open", d: today, k: firstDay, f: firstToday };
    if (typeof bootMs === "number" && Number.isFinite(bootMs)) {
      ev.ms = Math.max(0, Math.min(60000, Math.round(bootMs)));
    }
    sessionStartMs = nowFn();
    enqueue(ev);
  }

  function screen(id) {
    const slug = safeSlug(id);
    if (slug === lastScreen) return;
    lastScreen = slug;
    enqueue({ t: "screen", d: utcDay(new Date(nowFn())), id: slug });
  }

  function levelStart(id, mode = "") {
    const slug = safeSlug(id);
    activeLevel = { id: slug, mode: mode ? safeSlug(mode) : "", startedAt: nowFn() };
    const ev = { t: "level", d: utcDay(new Date(nowFn())), id: slug, out: "start" };
    if (activeLevel.mode) ev.mode = activeLevel.mode;
    enqueue(ev);
  }

  function levelEnd(id, out, mode = "", seconds) {
    const slug = safeSlug(id);
    const allowed = out === "win" || out === "fail" || out === "skip" || out === "quit" ? out : "fail";
    const sec =
      typeof seconds === "number" && Number.isFinite(seconds)
        ? Math.max(0, Math.min(3600, Math.round(seconds)))
        : activeLevel && activeLevel.id === slug
          ? Math.max(0, Math.min(3600, Math.round((nowFn() - activeLevel.startedAt) / 1000)))
          : 0;
    const m = mode ? safeSlug(mode) : activeLevel?.id === slug ? activeLevel.mode : "";
    const ev = { t: "level", d: utcDay(new Date(nowFn())), id: slug, out: allowed, s: sec };
    if (m) ev.mode = m;
    sessionRounds += 1;

    if (allowed === "fail") {
      const prev = failStreaks.get(slug) || 0;
      const next = prev + 1;
      failStreaks.set(slug, next);
      failedCurrentLevel = slug;
      if (next === FAIL_STREAK_THRESHOLD || (next > FAIL_STREAK_THRESHOLD && next % FAIL_STREAK_THRESHOLD === 0)) {
        frustration("fail_streak", slug, next);
      }
    } else if (allowed === "win") {
      ev.att = (failStreaks.get(slug) || 0) + 1;
      failStreaks.delete(slug);
      failedCurrentLevel = null;
      activeLevel = null;
    } else if (allowed === "skip") {
      frustration("skip", slug, (failStreaks.get(slug) || 0) + 1);
      failStreaks.delete(slug);
      failedCurrentLevel = null;
      activeLevel = null;
    } else if (allowed === "quit") {
      if (failedCurrentLevel === slug) {
        frustration("abandon", slug, failStreaks.get(slug) || 1);
      }
      activeLevel = null;
      failedCurrentLevel = null;
    }

    enqueue(ev);
  }

  function feature(id, act = "use") {
    const allowed = act === "view" || act === "use" || act === "complete" || act === "abandon" ? act : "use";
    enqueue({ t: "feature", d: utcDay(new Date(nowFn())), id: safeSlug(id), act: allowed });
  }

  function monetize(kind, id = "") {
    const allowed = ["paywall_view", "iap_start", "iap_buy", "ad_show", "ad_fail"].includes(kind)
      ? kind
      : "paywall_view";
    const ev = { t: "monetize", d: utcDay(new Date(nowFn())), kind: allowed };
    if (id) ev.id = safeSlug(id);
    enqueue(ev);
  }

  function frustration(kind, id, value = 1) {
    const allowed = ["fail_streak", "skip", "abandon", "rage_tap", "error", "low_fps"].includes(kind)
      ? kind
      : "error";
    enqueue({
      t: "frustration",
      d: utcDay(new Date(nowFn())),
      kind: allowed,
      id: safeSlug(id),
      v: Math.max(0, Math.min(1000, Math.round(value))),
    });
  }

  function recordTap(x, y, targetId) {
    const ts = nowFn();
    taps = taps.filter((t) => ts - t.ts <= RAGE_TAP_WINDOW_MS);
    taps.push({ x, y, ts });
    const nearby = taps.filter(
      (t) => Math.hypot(t.x - x, t.y - y) <= RAGE_TAP_RADIUS_PX,
    );
    if (nearby.length >= RAGE_TAP_COUNT) {
      taps = [];
      frustration("rage_tap", targetId || activeLevel?.id || lastScreen || "ui", nearby.length);
      return true;
    }
    return false;
  }

  function endSession() {
    const elapsedSec = Math.max(0, Math.min(14400, Math.round((nowFn() - sessionStartMs) / 1000)));
    if (activeLevel && failedCurrentLevel === activeLevel.id) {
      frustration("abandon", activeLevel.id, failStreaks.get(activeLevel.id) || 1);
      failedCurrentLevel = null;
    }
    enqueue({ t: "session", d: utcDay(new Date(nowFn())), s: elapsedSec, r: sessionRounds });
    sessionStartMs = nowFn();
    sessionRounds = 0;
    flush();
  }

  function attachAutoSignals() {
    if (typeof window === "undefined" || typeof document === "undefined") return () => {};
    const onPointer = (e) => {
      recordTap(e.clientX || 0, e.clientY || 0, activeLevel?.id || lastScreen || "ui");
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") endSession();
    };
    const onPageHide = () => endSession();
    const onErr = (e) => {
      const code = safeSlug(e?.error?.name || "runtime_error");
      frustration("error", code, 1);
    };
    document.addEventListener("pointerdown", onPointer, { passive: true });
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("error", onErr);
    const cleanup = () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("error", onErr);
    };
    detachedFns.push(cleanup);
    return cleanup;
  }

  return {
    open,
    screen,
    levelStart,
    levelEnd,
    feature,
    monetize,
    frustration,
    recordTap,
    endSession,
    flush,
    attachAutoSignals,
    pendingCount: () => queue.length,
    destroy: () => {
      while (detachedFns.length) detachedFns.pop()();
    },
  };
}
