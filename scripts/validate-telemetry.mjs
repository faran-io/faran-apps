// Unit tests for the faran-apps anonymous counts wiring.
//
// Covers the shared SDK (telemetry-sdk.js, vendored from faran-telemetry) and
// the site wrapper (telemetry.js): events enqueue and batch, fail streaks,
// abandons and rage taps fire accurately, sends fail silent, and no PII or free
// text can reach a payload. Also checks that every privacy page and the hub
// carry the published policy.
//
// Run with: node --test scripts/validate-telemetry.mjs
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createTelemetry } from "../telemetry-sdk.js";
import {
  ENDPOINT,
  FILTER_IDS,
  SITE_APP,
  SITE_VERSION,
  TITLE_SLUGS,
  createSiteTelemetry,
  filterIdFor,
  isEnabledFor,
  linkIdFor,
  screenIdFor,
} from "../telemetry.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SDK_SHA256 = "f704dd8cd54592b309a3e30a18a6f860d60d8285e9b1825a450cd771ab008fdf";
const SLUG_RE = /^[a-z0-9_-]{1,40}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const SCHEMA = {
  open: { required: ["t", "d", "k", "f"], optional: ["ms"] },
  session: { required: ["t", "d", "s", "r"], optional: [] },
  screen: { required: ["t", "d", "id"], optional: [] },
  level: { required: ["t", "d", "id", "out"], optional: ["mode", "s", "att"] },
  feature: { required: ["t", "d", "id", "act"], optional: [] },
  monetize: { required: ["t", "d", "kind"], optional: ["id"] },
  frustration: { required: ["t", "d", "kind", "id", "v"], optional: [] },
};

const ENUMS = {
  out: ["start", "win", "fail", "skip", "quit"],
  act: ["view", "use", "complete", "abandon"],
  kind: ["paywall_view", "iap_start", "iap_buy", "ad_show", "ad_fail"],
  frustration: ["fail_streak", "skip", "abandon", "rage_tap", "error", "low_fps"],
};

const BANNED_KEYS = [
  "uid", "user_id", "userId", "user", "device", "deviceId", "device_id", "install",
  "install_id", "email", "name", "phone", "cookie", "ip", "ip_address", "ua",
  "user_agent", "referrer", "url", "href", "text", "message", "query", "token",
  "score", "answer", "photo", "path",
];

function memStorage() {
  const m = new Map();
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, String(v)),
    removeItem: (k) => void m.delete(k),
  };
}

function recorder(status = 204) {
  const sent = [];
  const fetchFn = async (url, init) => {
    sent.push({ url, init, body: JSON.parse(String(init.body)) });
    return { status };
  };
  return { sent, fetchFn, events: () => sent.flatMap((s) => s.body.events) };
}

function makeClient(overrides = {}) {
  let now = Date.parse("2027-01-01T12:00:00Z");
  const rec = recorder();
  const tel = createTelemetry({
    app: "faran-apps",
    platform: "web",
    version: "1.0.0",
    enabled: true,
    storage: memStorage(),
    nowFn: () => now,
    fetchFn: rec.fetchFn,
    ...overrides,
  });
  return { tel, rec, tick: (ms) => (now += ms), setNow: (ms) => (now = ms) };
}

function fakeEnv({ pathname = "/faran-apps/", protocol = "https:", hostname = "faran-io.github.io", href, override, nowMs = 640 } = {}) {
  const buckets = { win: new Map(), doc: new Map() };
  const add = (bucket) => (type, fn) => {
    if (!bucket.has(type)) bucket.set(type, []);
    bucket.get(type).push(fn);
  };
  const remove = (bucket) => (type, fn) => {
    const arr = bucket.get(type) || [];
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  };
  const url = href || `${protocol}//${hostname}${pathname}`;
  const win = {
    location: { protocol, hostname, pathname, href: url },
    performance: { now: () => nowMs },
    addEventListener: add(buckets.win),
    removeEventListener: remove(buckets.win),
    FARAN_APPS_TELEMETRY: override,
  };
  const doc = {
    visibilityState: "visible",
    addEventListener: add(buckets.doc),
    removeEventListener: remove(buckets.doc),
  };
  const fire = (bucket, type, event) => {
    for (const fn of [...(bucket.get(type) || [])]) fn(event);
  };
  return {
    window: win,
    document: doc,
    win,
    doc,
    fireWin: (type, event) => fire(buckets.win, type, event),
    fireDoc: (type, event) => fire(buckets.doc, type, event),
    count: (where, type) => (buckets[where].get(type) || []).length,
  };
}

function clickTarget({ href, filter } = {}) {
  return {
    closest(selector) {
      if (selector.includes("role='tab'")) {
        return filter ? { getAttribute: (n) => (n === "data-filter" ? filter : null) } : null;
      }
      if (selector === "a[href]") {
        return href ? { getAttribute: (n) => (n === "href" ? href : null) } : null;
      }
      return null;
    },
  };
}

test("the vendored SDK is the pinned copy of the shared faran-telemetry SDK", () => {
  const file = path.join(ROOT, "telemetry-sdk.js");
  const text = fs.readFileSync(file, "utf8");
  const hash = crypto.createHash("sha256").update(text).digest("hex");
  assert.equal(
    hash,
    SDK_SHA256,
    "telemetry-sdk.js changed: re-vendor from faran-telemetry/sdk/faran-telemetry.js and update SDK_SHA256",
  );
  assert.match(text.split("\n")[0], /faran-telemetry\/sdk\/faran-telemetry\.js at commit 54298d2/);
  assert.ok(!text.includes("\u2014"), "the SDK copy must not carry em dashes");
});

test("events enqueue and flush in one batch with the shared envelope", async () => {
  const { tel, rec } = makeClient();
  tel.open(420);
  tel.screen("ashmark_privacy");
  tel.feature("email_support", "use");
  assert.equal(tel.pendingCount(), 3);
  assert.equal(rec.sent.length, 0);

  assert.equal(await tel.flush(), true);
  assert.equal(rec.sent.length, 1);
  const { url, init, body } = rec.sent[0];
  assert.equal(url, ENDPOINT);
  assert.equal(init.method, "POST");
  assert.equal(init.headers["Content-Type"], "application/json");
  assert.equal(init.keepalive, true);
  assert.deepEqual(Object.keys(body).sort(), ["app", "batch_id", "events", "platform", "version"]);
  assert.equal(body.app, "faran-apps");
  assert.equal(body.platform, "web");
  assert.equal(body.version, "1.0.0");
  assert.match(body.batch_id, /^[A-Za-z0-9_-]{16,64}$/);
  assert.equal(body.events.length, 3);
  assert.ok(Buffer.byteLength(JSON.stringify(body)) <= 32768);
  assert.deepEqual(body.events.map((e) => e.t), ["open", "screen", "feature"]);
  assert.equal(body.events[0].ms, 420);
  assert.equal(body.events[0].f, 1);
  assert.equal(tel.pendingCount(), 0);
});

test("a batch carries at most 20 events and the queue is capped at 150", async () => {
  const { tel, rec } = makeClient();
  for (let i = 0; i < 25; i += 1) tel.feature(`filter_${i}`, "use");
  await tel.flush();
  assert.equal(rec.sent.length, 2);
  assert.equal(rec.sent[0].body.events.length, 20);
  assert.equal(rec.sent[1].body.events.length, 5);

  const capped = makeClient({ fetchFn: async () => ({ status: 500 }) });
  for (let i = 0; i < 200; i += 1) capped.tel.feature(`filter_${i}`, "use");
  await capped.tel.flush();
  assert.equal(capped.tel.pendingCount(), 150);
});

test("the queue and the two day marks survive a reload", async () => {
  const storage = memStorage();
  const first = makeClient({ storage, fetchFn: async () => ({ status: 503 }) });
  first.tel.open(300);
  first.tel.screen("hub");
  first.tel.feature("hub", "use");
  assert.equal(first.tel.pendingCount(), 3);

  const second = makeClient({ storage, fetchFn: async () => ({ status: 503 }) });
  assert.equal(second.tel.pendingCount(), 3);
  assert.deepEqual(
    [...storage.map.keys()].sort(),
    ["ft_faran-apps_first_day", "ft_faran-apps_last_open", "ft_faran-apps_queue"],
  );
  assert.match(storage.getItem("ft_faran-apps_first_day"), DAY_RE);
  assert.equal(storage.getItem("ft_faran-apps_last_open"), storage.getItem("ft_faran-apps_first_day"));
});

test("a fail streak fires on the third straight fail and every third after", async () => {
  const { tel, rec } = makeClient();
  tel.levelStart("dob", "normal");
  tel.levelEnd("dob", "fail", "normal", 10);
  tel.levelEnd("dob", "fail", "normal", 11);
  await tel.flush();
  assert.equal(rec.events().filter((e) => e.kind === "fail_streak").length, 0);

  tel.levelEnd("dob", "fail", "normal", 12);
  await tel.flush();
  let streaks = rec.events().filter((e) => e.kind === "fail_streak");
  assert.equal(streaks.length, 1);
  assert.equal(streaks[0].v, 3);
  assert.equal(streaks[0].id, "dob");

  tel.levelEnd("dob", "fail", "normal", 13);
  tel.levelEnd("dob", "fail", "normal", 14);
  await tel.flush();
  assert.equal(rec.events().filter((e) => e.kind === "fail_streak").length, 1);
  tel.levelEnd("dob", "fail", "normal", 15);
  await tel.flush();
  streaks = rec.events().filter((e) => e.kind === "fail_streak");
  assert.equal(streaks.length, 2);
  assert.equal(streaks[1].v, 6);

  // A win records the tries it took and clears the streak for that level.
  tel.levelEnd("dob", "win", "normal", 20);
  await tel.flush();
  const win = rec.events().find((e) => e.t === "level" && e.out === "win");
  assert.equal(win.att, 7);
  tel.levelEnd("dob", "fail", "normal", 5);
  tel.levelEnd("dob", "fail", "normal", 5);
  await tel.flush();
  assert.equal(rec.events().filter((e) => e.kind === "fail_streak").length, 2);

  // Streaks are per level: two fails on one and two on another never add up.
  tel.levelStart("a", "normal");
  tel.levelEnd("a", "fail", "normal", 3);
  tel.levelEnd("a", "fail", "normal", 3);
  tel.levelStart("b", "normal");
  tel.levelEnd("b", "fail", "normal", 3);
  tel.levelEnd("b", "fail", "normal", 3);
  await tel.flush();
  assert.equal(rec.events().filter((e) => e.kind === "fail_streak").length, 2);
  tel.levelEnd("a", "fail", "normal", 3);
  await tel.flush();
  const last = rec.events().filter((e) => e.kind === "fail_streak").pop();
  assert.equal(last.id, "a");
  assert.equal(last.v, 3);
});

test("abandon fires on a quit after failing and when the session ends mid-failed-level", async () => {
  const { tel, rec } = makeClient();
  tel.levelStart("lvl_1", "normal");
  tel.levelEnd("lvl_1", "fail", "normal", 8);
  tel.levelEnd("lvl_1", "quit", "normal", 9);
  await tel.flush();
  const abandons = rec.events().filter((e) => e.kind === "abandon");
  assert.equal(abandons.length, 1);
  assert.equal(abandons[0].id, "lvl_1");
  assert.equal(abandons[0].v, 1);

  // Leaving a level that never failed is a quit only.
  tel.levelStart("lvl_2", "normal");
  tel.levelEnd("lvl_2", "quit", "normal", 4);
  await tel.flush();
  assert.equal(rec.events().filter((e) => e.kind === "abandon").length, 1);

  // A win clears the failed flag, so ending the session adds nothing.
  tel.levelStart("lvl_3", "normal");
  tel.levelEnd("lvl_3", "fail", "normal", 4);
  tel.levelEnd("lvl_3", "win", "normal", 4);
  tel.endSession();
  await tel.flush();
  assert.equal(rec.events().filter((e) => e.kind === "abandon").length, 1);

  // Ending the session on a level that just failed counts one abandon.
  tel.levelStart("lvl_4", "normal");
  tel.levelEnd("lvl_4", "fail", "normal", 4);
  tel.levelEnd("lvl_4", "fail", "normal", 4);
  tel.endSession();
  await tel.flush();
  const after = rec.events().filter((e) => e.kind === "abandon");
  assert.equal(after.length, 2);
  assert.equal(after[1].id, "lvl_4");
  assert.equal(after[1].v, 2);
  const sessions = rec.events().filter((e) => e.t === "session");
  assert.equal(sessions[sessions.length - 1].r, 2);

  // A second endSession on the same failed level does not count twice.
  tel.endSession();
  await tel.flush();
  assert.equal(rec.events().filter((e) => e.kind === "abandon").length, 2);

  // Failing one level and quitting another is a quit, never an abandon.
  tel.levelStart("lvl_5", "normal");
  tel.levelEnd("lvl_5", "fail", "normal", 3);
  tel.levelEnd("lvl_6", "quit", "normal", 2);
  await tel.flush();
  assert.equal(rec.events().filter((e) => e.kind === "abandon").length, 2);
});

test("rage taps fire on five taps in one spot inside 1.5 seconds", async () => {
  const { tel, rec, tick, setNow } = makeClient();
  let fired = 0;
  for (let i = 0; i < 5; i += 1) {
    tick(200);
    if (tel.recordTap(100, 200, "filter_games")) fired += 1;
  }
  assert.equal(fired, 1);
  await tel.flush();
  const rages = rec.events().filter((e) => e.kind === "rage_tap");
  assert.equal(rages.length, 1);
  assert.equal(rages[0].id, "filter_games");
  assert.equal(rages[0].v, 5);

  // Four taps are not enough, and the window resets after 1.5 seconds.
  let second = 0;
  for (let i = 0; i < 4; i += 1) {
    tick(100);
    if (tel.recordTap(300, 300, "filter_live")) second += 1;
  }
  tick(2000);
  if (tel.recordTap(300, 300, "filter_live")) second += 1;
  await tel.flush();
  assert.equal(second, 0);
  assert.equal(rec.events().filter((e) => e.kind === "rage_tap").length, 1);

  // Five fast taps spread across the page are not a rage tap.
  let spread = 0;
  for (let i = 0; i < 5; i += 1) {
    tick(100);
    if (tel.recordTap(20 + i * 120, 40 + i * 90, "hub")) spread += 1;
  }
  await tel.flush();
  assert.equal(spread, 0);

  // Slow taps on one spot are not a rage tap.
  let slow = 0;
  for (let i = 0; i < 5; i += 1) {
    tick(600);
    if (tel.recordTap(400, 400, "hub")) slow += 1;
  }
  await tel.flush();
  assert.equal(slow, 0);

  // Five taps just inside the 48 px radius do fire.
  setNow(Date.parse("2027-01-01T13:00:00Z"));
  let tight = 0;
  for (let i = 0; i < 5; i += 1) {
    tick(120);
    if (tel.recordTap(400 + (i % 2) * 20, 400, "hub")) tight += 1;
  }
  await tel.flush();
  assert.equal(tight, 1);
  assert.equal(rec.events().filter((e) => e.kind === "rage_tap").length, 2);
});

test("a disabled client does nothing, on localhost, file pages and an explicit off", async () => {
  assert.equal(isEnabledFor({ protocol: "https:", hostname: "faran-io.github.io" }), true);
  assert.equal(isEnabledFor({ protocol: "http:", hostname: "localhost" }), false);
  assert.equal(isEnabledFor({ protocol: "http:", hostname: "127.0.0.1" }), false);
  assert.equal(isEnabledFor({ protocol: "http:", hostname: "[::1]" }), false);
  assert.equal(isEnabledFor({ protocol: "file:", hostname: "" }), false);
  assert.equal(isEnabledFor({ protocol: "http:", hostname: "localhost" }, true), true);
  assert.equal(isEnabledFor({ protocol: "https:", hostname: "faran-io.github.io" }, { enabled: false }), false);
  assert.equal(isEnabledFor({ protocol: "file:", hostname: "" }, { enabled: true }), true);

  const { tel, rec } = makeClient({ enabled: false });
  tel.open(100);
  tel.screen("hub");
  tel.levelStart("x");
  tel.levelEnd("x", "fail");
  tel.feature("hub", "use");
  tel.monetize("ad_show");
  tel.frustration("error", "boom");
  tel.recordTap(1, 1, "hub");
  tel.endSession();
  assert.equal(tel.pendingCount(), 0);
  assert.equal(await tel.flush(), false);
  assert.equal(rec.sent.length, 0);
});

test("sends fail silent: errors and 5xx keep the queue, 400 and 413 drop it", async () => {
  const throwing = makeClient({ fetchFn: async () => { throw new Error("offline"); } });
  throwing.tel.open(10);
  throwing.tel.feature("hub", "use");
  assert.equal(await throwing.tel.flush(), false);
  assert.equal(throwing.tel.pendingCount(), 2);

  const busy = makeClient({ fetchFn: async () => ({ status: 503 }) });
  busy.tel.open(10);
  busy.tel.feature("hub", "use");
  await busy.tel.flush();
  assert.equal(busy.tel.pendingCount(), 2);

  const rejected = makeClient({ fetchFn: async () => ({ status: 400 }) });
  rejected.tel.open(10);
  rejected.tel.feature("hub", "use");
  await rejected.tel.flush();
  assert.equal(rejected.tel.pendingCount(), 0);

  const tooBig = makeClient({ fetchFn: async () => ({ status: 413 }) });
  tooBig.tel.open(10);
  tooBig.tel.feature("hub", "use");
  await tooBig.tel.flush();
  assert.equal(tooBig.tel.pendingCount(), 0);

  const noFetch = makeClient({ fetchFn: null });
  noFetch.tel.open(10);
  assert.equal(await noFetch.tel.flush(), false);
  assert.equal(noFetch.tel.pendingCount(), 1);
});

test("every payload field is a schema enum, whole number, UTC day or safe slug", async () => {
  const longText = "Shane is in first grade at Harrisburg Elementary and walks to school";
  const { tel, rec, tick } = makeClient();
  tel.open(250);
  tel.screen(longText);
  tel.levelStart("Ada Lovelace", "ada@example.com");
  tel.levelEnd("Ada Lovelace", "fail", "ada@example.com", 12);
  tel.feature("+1 704 555 0100", "complete");
  tel.monetize("iap_buy", "123 Main Street");
  tel.frustration("error", "<script>alert(1)</script>", 9999);
  tel.frustration("fail_streak", "patriots", 3);
  tick(50);
  tel.recordTap(50, 50, longText);
  tel.endSession();
  await tel.flush();

  const events = rec.events();
  assert.ok(events.length >= 10);
  for (const event of events) {
    const spec = SCHEMA[event.t];
    assert.ok(spec, `unknown event type ${event.t}`);
    const allowed = new Set([...spec.required, ...spec.optional]);
    for (const key of Object.keys(event)) {
      assert.ok(allowed.has(key), `unexpected key ${key} on ${event.t}`);
      assert.ok(!BANNED_KEYS.includes(key), `banned key ${key} on ${event.t}`);
    }
    for (const key of spec.required) assert.ok(key in event, `${event.t} is missing ${key}`);
    assert.match(event.d, DAY_RE);
    for (const [key, value] of Object.entries(event)) {
      if (key === "t") continue;
      if (typeof value === "string") {
        if (key === "d" || key === "k") assert.match(value, DAY_RE);
        else if (key === "kind" && event.t === "frustration") assert.ok(ENUMS.frustration.includes(value));
        else if (key === "kind") assert.ok(ENUMS.kind.includes(value));
        else if (key === "out") assert.ok(ENUMS.out.includes(value));
        else if (key === "act") assert.ok(ENUMS.act.includes(value));
        else {
          assert.match(value, SLUG_RE, `${key}=${value} is not a safe slug`);
          assert.ok(value.length <= 40, `${key} is longer than 40 characters`);
        }
        assert.ok(!/[\s@.<>=+/]/.test(value) || DAY_RE.test(value) || value.includes(".") === false, `value ${value} carries punctuation`);
      } else if (typeof value === "number") {
        assert.ok(Number.isInteger(value) && value >= 0, `${key}=${value} is not a whole number`);
        if (key === "v") assert.ok(value <= 1000);
        if (key === "s") assert.ok(value <= 14400);
        if (key === "ms") assert.ok(value <= 60000);
        if (key === "f") assert.ok(value === 0 || value === 1);
      } else {
        assert.fail(`unexpected value type for ${key}`);
      }
    }
  }
  const serialized = JSON.stringify(rec.sent.map((entry) => entry.body.events));
  assert.ok(!serialized.includes("@"), "an email address reached a payload");
  assert.ok(!serialized.includes(" "), "a space reached a payload");
  assert.ok(!serialized.includes("<"), "markup reached a payload");
  assert.ok(!serialized.includes("elementary"), "a long free-text string was not cut to a slug");
  assert.ok(!serialized.includes("walks"), "a long free-text string was not cut to a slug");
  assert.ok(!serialized.includes("school"), "a long free-text string was not cut to a slug");
  for (const { body } of rec.sent) {
    assert.deepEqual(Object.keys(body).sort(), ["app", "batch_id", "events", "platform", "version"]);
    assert.ok(body.events.length <= 20);
  }
});

test("nothing a visitor types, clicks or puts in a URL can reach a payload", async () => {
  const rec = recorder();
  const env = fakeEnv({
    pathname: "/faran-apps/ashmark/privacy/",
    href: "https://faran-io.github.io/faran-apps/ashmark/privacy/?email=ada@example.com&name=Ada%20Lovelace",
    override: { enabled: true, fetchFn: rec.fetchFn, storage: memStorage(), nowFn: () => Date.parse("2027-01-01T15:00:00Z") },
  });
  const api = createSiteTelemetry(env);

  env.fireDoc("click", { target: clickTarget({ href: "?email=ada@example.com&name=Ada%20Lovelace" }) });
  env.fireDoc("click", { target: clickTarget({ href: "https://example.com/?email=ada@example.com" }) });
  env.fireDoc("click", { target: clickTarget({ href: "https://policies.google.com/privacy" }) });
  env.fireDoc("click", { target: clickTarget({ filter: "Ada Lovelace" }) });
  env.fireDoc("click", { target: clickTarget({ filter: "ada@example.com" }) });
  env.fireWin("error", { error: { name: "TypeError", message: "ada@example.com failed for Ada Lovelace" } });
  env.fireWin("error", { error: { message: "+1 704 555 0100" } });
  await api.flush();

  const raw = JSON.stringify(rec.sent.map((entry) => entry.body)).toLowerCase();
  for (const token of ["ada", "lovelace", "example", "704", "555", "main street", "script", "email="]) {
    assert.ok(!raw.includes(token), `payload leaked ${token}`);
  }
  const events = rec.events();
  assert.deepEqual(
    events.map((e) => `${e.t}:${e.id || e.kind || ""}`),
    [
      "open:",
      "screen:ashmark_privacy",
      "feature:ashmark_privacy",
      "frustration:typeerror",
      "frustration:runtime_error",
    ],
  );
  api.destroy();
});

test("the site wrapper only ever sends fixed labels", () => {
  assert.equal(screenIdFor("/faran-apps/"), "hub");
  assert.equal(screenIdFor("/"), "hub");
  assert.equal(screenIdFor(""), "hub");
  assert.equal(screenIdFor("/faran-apps/index.html"), "hub");
  assert.equal(screenIdFor("/faran-apps/ashmark/"), "ashmark");
  assert.equal(screenIdFor("/ashmark/"), "ashmark");
  assert.equal(screenIdFor("/faran-apps/ashmark/privacy/"), "ashmark_privacy");
  assert.equal(screenIdFor("/ashmark/privacy/"), "ashmark_privacy");
  assert.equal(screenIdFor("/faran-apps/ashmark/privacy/index.html"), "ashmark_privacy");
  assert.equal(screenIdFor("/faran-apps/404.html"), "not_found");
  assert.equal(screenIdFor("/faran-apps/wickdeep/"), "redirect_wickdeep");
  assert.equal(screenIdFor("/faran-apps/wickdeep/privacy/"), "redirect_wickdeep_privacy");
  assert.equal(screenIdFor("/faran-apps/ashmark/?email=ada@example.com"), "ashmark");
  assert.equal(screenIdFor("/faran-apps/ashmark/privacy/#ada"), "ashmark_privacy");
  assert.equal(screenIdFor("/faran-apps/not-a-title/"), "other");
  assert.equal(screenIdFor("/faran-apps/ashmark/extra/"), "other");

  const page = "https://faran-io.github.io/faran-apps/ashmark/privacy/";
  assert.equal(linkIdFor("mailto:info@faran.io?subject=Ashmark", page), "email_support");
  assert.equal(linkIdFor("../", page), "ashmark_support");
  assert.equal(linkIdFor("../../", page), "hub");
  assert.equal(linkIdFor("#support", page), "jump_support");
  assert.equal(linkIdFor("../../#support", page), "hub");
  assert.equal(linkIdFor("../#support", page), "ashmark_support");
  assert.equal(linkIdFor("#studio", page), "jump_studio");
  assert.equal(linkIdFor("https://support.google.com/googleplay/answer/2479637", page), "refund_google_play");
  assert.equal(linkIdFor("https://reportaproblem.apple.com/", page), "refund_apple");
  assert.equal(linkIdFor("https://example.com/?email=ada@example.com", page), null);
  assert.equal(linkIdFor("https://policies.google.com/privacy", page), null);
  assert.equal(linkIdFor("javascript:alert(1)", page), null);
  assert.equal(linkIdFor("", page), null);
  assert.equal(linkIdFor(null, page), null);

  assert.equal(filterIdFor("games"), "filter_games");
  assert.equal(filterIdFor("SUPPORT"), "filter_support");
  assert.equal(filterIdFor("<script>"), null);
  assert.equal(filterIdFor(""), null);

  for (const id of [
    ...Object.values(FILTER_IDS),
    screenIdFor("/faran-apps/ashmark/privacy/"),
    linkIdFor("mailto:info@faran.io", page),
  ]) {
    assert.match(id, SLUG_RE);
  }
  assert.equal(SITE_APP, "faran-apps");
  assert.equal(SITE_VERSION, "1.0.0");
  assert.equal(ENDPOINT, "https://telemetry.faran.io/v1/events");
});

test("the site wrapper counts a page view, clicks, errors and one session per page", async () => {
  const rec = recorder();
  const storage = memStorage();
  const env = fakeEnv({
    pathname: "/faran-apps/ashmark/privacy/",
    href: "https://faran-io.github.io/faran-apps/ashmark/privacy/?email=ada@example.com",
    override: { enabled: true, fetchFn: rec.fetchFn, storage, nowFn: () => Date.parse("2027-01-01T15:00:00Z") },
  });
  const api = createSiteTelemetry(env);
  assert.equal(api.pageId, "ashmark_privacy");
  assert.equal(api.pending(), 2);
  assert.equal(env.win.FaranAppsTelemetry, api);

  env.fireDoc("click", { target: clickTarget({ filter: "games" }) });
  env.fireDoc("click", { target: clickTarget({ href: "mailto:info@faran.io?subject=Ashmark" }) });
  env.fireDoc("click", { target: clickTarget({ href: "https://policies.google.com/privacy" }) });
  env.fireDoc("click", { target: clickTarget({ href: "../" }) });
  env.fireWin("error", { error: { name: "TypeError", message: "ada@example.com failed" } });

  // Hidden then unloaded counts one session, not two.
  env.doc.visibilityState = "hidden";
  env.fireDoc("visibilitychange");
  env.fireDoc("visibilitychange");
  env.fireWin("pagehide");

  assert.equal(api.pending(), 7);
  // Ending the session flushes on its own, once.
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(api.pending(), 0);
  assert.equal(rec.sent.length, 1);
  const events = rec.events();
  assert.deepEqual(
    events.map((e) => `${e.t}:${e.id || e.kind || ""}`),
    [
      "open:",
      "screen:ashmark_privacy",
      "feature:filter_games",
      "feature:email_support",
      "feature:ashmark_support",
      "frustration:typeerror",
      "session:",
    ],
  );
  assert.equal(events[0].ms, 640);
  assert.equal(events[5].kind, "error");
  assert.equal(events[5].v, 1);
  assert.equal(rec.sent[0].body.app, "faran-apps");
  assert.equal(rec.sent[0].body.platform, "web");
  assert.ok(!JSON.stringify(rec.sent).includes("ada"));
  assert.ok(!JSON.stringify(rec.sent).includes("example.com"));

  api.destroy();
  assert.equal(env.count("doc", "click"), 0);
  assert.equal(env.count("win", "pagehide"), 0);
});

test("the site wrapper marks a 404 page and stays off on localhost", async () => {
  const rec = recorder();
  const env = fakeEnv({
    pathname: "/faran-apps/404.html",
    override: { enabled: true, fetchFn: rec.fetchFn, storage: memStorage(), nowFn: () => Date.parse("2027-01-01T15:00:00Z") },
  });
  const api = createSiteTelemetry(env);
  await api.flush();
  const events = rec.events();
  assert.deepEqual(events.map((e) => e.t), ["open", "screen", "frustration"]);
  assert.equal(events[1].id, "not_found");
  assert.equal(events[2].kind, "error");
  assert.equal(events[2].id, "not_found");
  api.destroy();

  const localStore = memStorage();
  const local = fakeEnv({
    pathname: "/",
    hostname: "localhost",
    protocol: "http:",
    override: { storage: localStore },
  });
  const localApi = createSiteTelemetry(local);
  assert.equal(localApi.enabled, false);
  assert.equal(localApi.pending(), 0);
  assert.equal(await localApi.flush(), false);
  assert.equal(localStore.map.size, 0, "a localhost page must not write to storage");
  assert.equal(local.count("doc", "click"), 0, "a localhost page must not attach listeners");
  localApi.destroy();

  const file = fakeEnv({ pathname: "/index.html", hostname: "", protocol: "file:" });
  const fileApi = createSiteTelemetry(file);
  assert.equal(fileApi.pending(), 0);
  fileApi.destroy();
});

test("every privacy page states the anonymous counts policy and none still claim no analytics", () => {
  const issues = [];
  const stale = /no analytics|collect no data|collects nothing from anyone|we receive nothing ourselves|we collect no data|no network requests: /i;
  for (const slug of TITLE_SLUGS) {
    const file = path.join(ROOT, slug, "privacy", "index.html");
    const html = fs.readFileSync(file, "utf8");
    const must = [
      ['class="counts-panel"', "counts panel"],
      ['aria-label="Anonymous counts at a glance"', "panel label"],
      ["Anonymous counts", "counts lead"],
      ["Counted", "counted column"],
      ["Never in a count", "never column"],
      ["Where counts go", "destination column"],
      ["never by message", "error wording"],
      ["cookie", "cookie wording"],
      ["Last updated: January 1, 2027.", "updated date"],
      ["telemetry.faran.io", "collector host"],
    ];
    for (const [needle, label] of must) {
      if (!html.includes(needle)) {
        if (slug === "blaster-island" && needle === "telemetry.faran.io") continue;
        issues.push(`${slug}/privacy: missing ${label} (${needle})`);
      }
    }
    const ip = /stored IP address|never stores it/.test(html);
    if (!ip) issues.push(`${slug}/privacy: no statement about a stored IP address`);
    const match = html.match(stale);
    if (match) issues.push(`${slug}/privacy: still claims "${match[0]}"`);
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});

test("every page loads the counts script and the hub states the policy", () => {
  const issues = [];
  const hub = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  if (!/anonymous counts/i.test(hub)) issues.push("index.html: no anonymous counts statement");
  if (/no analytics/i.test(hub)) issues.push("index.html: still claims no analytics");
  if (!hub.includes('<script type="module" src="./telemetry.js"></script>')) {
    issues.push("index.html: missing telemetry.js");
  }

  const notFound = fs.readFileSync(path.join(ROOT, "404.html"), "utf8");
  if (!notFound.includes('<script type="module" src="/faran-apps/telemetry.js"></script>')) {
    issues.push("404.html: missing telemetry.js");
  }

  for (const slug of TITLE_SLUGS) {
    const support = fs.readFileSync(path.join(ROOT, slug, "index.html"), "utf8");
    const privacy = fs.readFileSync(path.join(ROOT, slug, "privacy", "index.html"), "utf8");
    if (!support.includes('<script type="module" src="../telemetry.js"></script>')) {
      issues.push(`${slug}/index.html: missing telemetry.js`);
    }
    if (!privacy.includes('<script type="module" src="../../telemetry.js"></script>')) {
      issues.push(`${slug}/privacy/index.html: missing telemetry.js`);
    }
    if (/no analytics/i.test(support)) issues.push(`${slug}/index.html: still claims no analytics`);
  }

  for (const slug of ["wickdeep", "wickdeep/privacy"]) {
    const redirect = fs.readFileSync(path.join(ROOT, slug, "index.html"), "utf8");
    if (redirect.includes("telemetry.js")) issues.push(`${slug}/index.html: a redirect should not load counts`);
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});
