import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASE_URL = "https://faran-io.github.io/faran-apps/";
const SITE_IGNORE = new Set([".git", "node_modules", "scripts", ".worktrees"]);
const ALL_IGNORE = new Set([".git", "node_modules", ".worktrees"]);

const TITLES = [
  { slug: "ashmark", name: "Ashmark" },
  { slug: "blaster-island", name: "Blaster Island" },
  { slug: "forms-of-torture", name: "Forms of Torture" },
  { slug: "gridluck", name: "Gridluck" },
  { slug: "grudgewing", name: "Grudgewing" },
  { slug: "letter-ride", name: "Letter Ride" },
  { slug: "marble-relay", name: "Marble Relay" },
  { slug: "overdub", name: "OVERDUB" },
  { slug: "picture-night", name: "Picture Night" },
  { slug: "quad-clash", name: "Quad Clash" },
  { slug: "touchdown-dash", name: "Touchdown Dash" },
  { slug: "zero-bars", name: "Zero Bars" }
];

function walkFiles(dir, ignore) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignore.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, ignore));
    else out.push(full);
  }
  return out;
}

function walkDirs(dir, ignore) {
  const out = [dir];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ignore.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkDirs(full, ignore));
  }
  return out;
}

function rel(file) {
  return path.relative(ROOT, file).split(path.sep).join("/");
}

function read(file) {
  return fs.readFileSync(file, "utf8");
}

function decodeEntities(text) {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, value) => String.fromCodePoint(Number(value)))
    .replace(/&#x([0-9a-f]+);/gi, (_, value) => String.fromCodePoint(parseInt(value, 16)));
}

function stripTags(html) {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function getAttr(tag, name) {
  const pattern = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const match = tag.match(pattern);
  return match ? (match[1] ?? match[2]) : null;
}

function tags(html) {
  return html.replace(/<!--[\s\S]*?-->/g, "").match(/<([a-zA-Z][\w:-]*)\b[^>]*>/g) || [];
}

function checkXmlWellFormed(text, label) {
  const stack = [];
  const re = /<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)(?:\s+[^<>]*?)?(\/?)>/g;
  let match;
  let roots = 0;
  while ((match = re.exec(text))) {
    if (match[1]) {
      const open = stack.pop();
      if (open !== match[1]) {
        throw new Error(`${label}: closing </${match[1]}> does not match <${open ?? "none"}>`);
      }
    } else if (match[2]) {
      if (stack.length === 0) roots += 1;
      if (!match[3]) stack.push(match[2]);
    }
  }
  if (roots !== 1) throw new Error(`${label}: expected one root element, found ${roots}`);
  if (stack.length) throw new Error(`${label}: unclosed <${stack[stack.length - 1]}>`);
  const leftover = text.replace(re, "");
  if (/[<>]/.test(leftover)) throw new Error(`${label}: stray angle bracket outside a tag`);
}

function resolveInternal(file, baseHref, raw) {
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith("#")) return null;
  if (/^(?:mailto|tel|data|javascript):/i.test(value)) return null;
  if (/^(?:https?:)?\/\//i.test(value)) return null;

  const withoutHash = value.split("#")[0].split("?")[0];
  if (!withoutHash) return null;

  let baseDir = path.dirname(file);
  let targetPath = withoutHash;

  if (baseHref) {
    if (baseHref.startsWith("/faran-apps/")) {
      baseDir = ROOT;
      targetPath = baseHref.slice("/faran-apps/".length) + withoutHash;
    } else if (baseHref.startsWith("/")) {
      return { error: `base href ${baseHref} is not the project Pages path` };
    } else {
      baseDir = path.resolve(path.dirname(file), path.dirname(baseHref));
    }
  } else if (withoutHash.startsWith("/faran-apps/")) {
    baseDir = ROOT;
    targetPath = withoutHash.slice("/faran-apps/".length);
  } else if (withoutHash.startsWith("/")) {
    return { error: `root-absolute link ${value} breaks on the project Pages path` };
  }

  let decoded = targetPath;
  try {
    decoded = decodeURIComponent(targetPath);
  } catch {
    decoded = targetPath;
  }

  const resolved = path.resolve(baseDir, decoded);
  const relativeToRoot = path.relative(ROOT, resolved);
  if (relativeToRoot.startsWith("..") || path.isAbsolute(relativeToRoot)) {
    return { error: `link escapes repo root: ${value}` };
  }

  return { path: resolved, raw: value };
}

const allFiles = walkFiles(ROOT, ALL_IGNORE);
const htmlFiles = allFiles.filter((file) => file.endsWith(".html"));
const cssFiles = allFiles.filter((file) => file.endsWith(".css"));
const jsFiles = allFiles.filter((file) => /\.(?:js|mjs)$/.test(file));

test("every site subdirectory has an index.html", () => {
  const issues = [];
  for (const dir of walkDirs(ROOT, SITE_IGNORE)) {
    const indexFile = path.join(dir, "index.html");
    if (!fs.existsSync(indexFile)) {
      issues.push(`${rel(dir) || "."}: missing index.html`);
    }
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});

test("zero broken internal links and assets", () => {
  const issues = [];
  for (const file of htmlFiles) {
    const html = read(file);
    const baseTag = tags(html).find((tag) => /^<base\b/i.test(tag));
    const baseHref = baseTag ? getAttr(baseTag, "href") : null;

    for (const tag of tags(html)) {
      const name = (tag.match(/^<([a-zA-Z][\w:-]*)/) || [])[1]?.toLowerCase();
      if (name === "base") {
        if (getAttr(tag, "href") !== "/faran-apps/") {
          issues.push(`${rel(file)}: base href should be /faran-apps/`);
        }
        continue;
      }

      for (const attr of ["href", "src"]) {
        const raw = getAttr(tag, attr);
        if (raw === null) continue;
        const result = resolveInternal(file, baseHref, raw);
        if (!result) continue;
        if (result.error) {
          issues.push(`${rel(file)}: ${result.error}`);
          continue;
        }
        if (!fs.existsSync(result.path)) {
          issues.push(`${rel(file)}: missing target for ${attr}="${raw}"`);
          continue;
        }
        const stat = fs.statSync(result.path);
        if (stat.isDirectory() && !fs.existsSync(path.join(result.path, "index.html"))) {
          issues.push(`${rel(file)}: directory target has no index.html for ${attr}="${raw}"`);
        }
      }
    }

    for (const tag of tags(html)) {
      const property = getAttr(tag, "property");
      if (property === "og:url" || property === "og:image") {
        const content = getAttr(tag, "content");
        if (!content || !content.startsWith(BASE_URL)) continue;
        const rest = content.slice(BASE_URL.length);
        const target = rest.endsWith("/") || rest === ""
          ? path.join(ROOT, rest, "index.html")
          : path.join(ROOT, rest);
        if (!fs.existsSync(target)) {
          issues.push(`${rel(file)}: ${property} points at missing ${content}`);
        }
      }
      const relAttr = getAttr(tag, "rel");
      if (relAttr === "canonical") {
        const href = getAttr(tag, "href");
        if (href && href.startsWith(BASE_URL)) {
          const rest = href.slice(BASE_URL.length);
          const target = rest.endsWith("/") || rest === ""
            ? path.join(ROOT, rest, "index.html")
            : path.join(ROOT, rest);
          if (!fs.existsSync(target)) {
            issues.push(`${rel(file)}: canonical points at missing ${href}`);
          }
        }
      }
    }
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});

test("zero em dashes and zero em dash entities", () => {
  const issues = [];
  const textFiles = allFiles.filter((file) => !rel(file).startsWith("scripts/") && /\.(?:html|css|js|mjs|md|xml|txt|svg|json)$/.test(file));
  for (const file of textFiles) {
    const lines = read(file).split(/\r?\n/);
    lines.forEach((line, index) => {
      if (line.includes("\u2014")) {
        issues.push(`${rel(file)}:${index + 1}: contains an em dash`);
      }
      if (/&mdash;|&#8212;|&#x2014;|&#X2014;/.test(line)) {
        issues.push(`${rel(file)}:${index + 1}: contains an em dash entity`);
      }
    });
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});

test("zero comma or participial headings", () => {
  const issues = [];
  const participle = /^(?:[A-Z0-9][\w'&-]*\s+){1,5}(?:made|built|designed|crafted|answered|trusted|tested|loved|written|drawn|shown|held|kept|chosen|broken|spoken|hidden|driven|grown|flown|frozen|gotten|risen|shaken|stolen|sworn|torn|worn|begun|sung|sunk|swum|rung|shrunk|sprung|stung|struck|hung|dug|stuck|spun|swung|run|set|sold|told|known|seen|done|given|taken)\b/;
  for (const file of htmlFiles) {
    const html = read(file);
    const headingRe = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
    let match;
    while ((match = headingRe.exec(html))) {
      const text = stripTags(match[2]);
      if (text.includes(",")) {
        issues.push(`${rel(file)}: heading contains a comma: "${text}"`);
      }
      if (participle.test(text)) {
        issues.push(`${rel(file)}: heading looks like a participial modifier: "${text}"`);
      }
    }
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});

test("consistent Faran LLC legal footer on every page", () => {
  const issues = [];
  for (const file of htmlFiles) {
    const html = read(file);
    const footers = html.match(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi) || [];
    if (footers.length !== 1) {
      issues.push(`${rel(file)}: expected one footer, found ${footers.length}`);
      continue;
    }
    const text = stripTags(footers[0]);
    if (!text.includes("Faran, LLC \u00b7 Charlotte, NC")) {
      issues.push(`${rel(file)}: footer is missing "Faran, LLC \u00b7 Charlotte, NC"`);
    }
    if (!/href="mailto:info@faran\.io"/.test(footers[0])) {
      issues.push(`${rel(file)}: footer is missing the info@faran.io mailto link`);
    }
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});

test("valid HTML structure on every page", () => {
  const issues = [];
  const voidElements = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);

  for (const file of htmlFiles) {
    const html = read(file);
    const name = rel(file);
    if (!/^\s*<!doctype html>/i.test(html)) issues.push(`${name}: missing doctype`);
    if (!/<html\b[^>]*\blang="en"/i.test(html)) issues.push(`${name}: missing html lang="en"`);
    if (!/<head\b/i.test(html) || !/<\/head>/i.test(html)) issues.push(`${name}: missing head`);
    if (!/<body\b/i.test(html) || !/<\/body>/i.test(html)) issues.push(`${name}: missing body`);
    if (!/<\/html>\s*$/i.test(html)) issues.push(`${name}: missing closing html tag`);
    if (!/<meta\b[^>]*charset="utf-8"/i.test(html)) issues.push(`${name}: missing utf-8 charset`);
    if (!/<title>[^<]+<\/title>/i.test(html)) issues.push(`${name}: missing or empty title`);
    if (!/<meta\b[^>]*name="description"[^>]*content="[^"]+"/i.test(html)) issues.push(`${name}: missing meta description`);
    if (!/<link\b[^>]*rel="icon"[^>]*href="[^"]*favicon\.svg"/i.test(html)) issues.push(`${name}: missing favicon link`);
    if (!/<link\b[^>]*rel="stylesheet"[^>]*href="[^"]*style\.css"/i.test(html)) issues.push(`${name}: missing stylesheet link`);

    const viewport = tags(html).find((tag) => getAttr(tag, "name") === "viewport");
    if (!viewport || !(getAttr(viewport, "content") || "").includes("width=device-width, initial-scale=1")) {
      issues.push(`${name}: missing viewport meta`);
    }

    const mainCount = (html.match(/<main\b/gi) || []).length;
    if (mainCount !== 1) issues.push(`${name}: expected one main element, found ${mainCount}`);

    const h1Count = (html.match(/<h1\b/gi) || []).length;
    if (h1Count !== 1) issues.push(`${name}: expected one h1, found ${h1Count}`);

    const ids = new Map();
    for (const tag of tags(html)) {
      const id = getAttr(tag, "id");
      if (!id) continue;
      if (ids.has(id)) issues.push(`${name}: duplicate id="${id}"`);
      ids.set(id, true);
    }

    const withoutComments = html.replace(/<!--[\s\S]*?-->/g, "");
    const withoutRawText = withoutComments
      .replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/gi, "$1$2")
      .replace(/(<style\b[^>]*>)[\s\S]*?(<\/style>)/gi, "$1$2")
      .replace(/<!doctype[^>]*>/gi, "");
    const tagRe = /<(\/?)([a-zA-Z][\w:-]*)(?:\s[^<>]*?)?(\/?)>/g;
    const stack = [];
    let match;
    while ((match = tagRe.exec(withoutRawText))) {
      const closing = match[1] === "/";
      const tagName = match[2].toLowerCase();
      const selfClosing = match[3] === "/" || voidElements.has(tagName);
      if (closing) {
        const open = stack.pop();
        if (open !== tagName) {
          issues.push(`${name}: closing </${tagName}> does not match <${open ?? "none"}>`);
          break;
        }
      } else if (!selfClosing) {
        stack.push(tagName);
      }
    }
    if (stack.length) issues.push(`${name}: unclosed <${stack[stack.length - 1]}>`);
  }

  assert.deepEqual(issues, [], issues.join("\n"));
});

test("valid sitemap XML and robots.txt", () => {
  const issues = [];
  const sitemapFile = path.join(ROOT, "sitemap.xml");
  const robotsFile = path.join(ROOT, "robots.txt");
  assert.ok(fs.existsSync(sitemapFile), "sitemap.xml is missing");
  assert.ok(fs.existsSync(robotsFile), "robots.txt is missing");

  const sitemap = read(sitemapFile);
  try {
    checkXmlWellFormed(sitemap, "sitemap.xml");
  } catch (error) {
    issues.push(error.message);
  }
  if (!/<urlset\b[^>]*xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/.test(sitemap)) {
    issues.push("sitemap.xml: missing sitemap namespace");
  }

  const locs = Array.from(sitemap.matchAll(/<loc>([^<]+)<\/loc>/g), (match) => match[1].trim());
  if (locs.length === 0) issues.push("sitemap.xml: no <loc> entries");
  const seen = new Set();
  for (const loc of locs) {
    if (seen.has(loc)) issues.push(`sitemap.xml: duplicate loc ${loc}`);
    seen.add(loc);
    if (!loc.startsWith(BASE_URL)) {
      issues.push(`sitemap.xml: loc does not use the site base URL: ${loc}`);
      continue;
    }
    const rest = loc.slice(BASE_URL.length);
    const target = rest.endsWith("/") || rest === ""
      ? path.join(ROOT, rest, "index.html")
      : path.join(ROOT, rest);
    if (!fs.existsSync(target)) issues.push(`sitemap.xml: loc points at missing page: ${loc}`);
  }

  for (const block of sitemap.match(/<url>[\s\S]*?<\/url>/g) || []) {
    if (!/<loc>[^<]+<\/loc>/.test(block)) issues.push("sitemap.xml: <url> without <loc>");
    const lastmod = (block.match(/<lastmod>([^<]+)<\/lastmod>/) || [])[1];
    if (lastmod && !/^\d{4}-\d{2}-\d{2}$/.test(lastmod)) {
      issues.push(`sitemap.xml: invalid lastmod ${lastmod}`);
    }
  }

  const expected = [BASE_URL, ...TITLES.flatMap(({ slug }) => [`${BASE_URL}${slug}/`, `${BASE_URL}${slug}/privacy/`])];
  for (const url of expected) {
    if (!seen.has(url)) issues.push(`sitemap.xml: missing ${url}`);
  }

  const robots = read(robotsFile);
  if (!/^User-agent:\s*\*/m.test(robots)) issues.push("robots.txt: missing User-agent: *");
  if (!/^Allow:\s*\/$/m.test(robots)) issues.push("robots.txt: missing Allow: /");
  if (!robots.includes(`Sitemap: ${BASE_URL}sitemap.xml`)) issues.push("robots.txt: missing sitemap reference");

  assert.deepEqual(issues, [], issues.join("\n"));
});

test("every title has support and privacy pages linked from the hub and 404", () => {
  const issues = [];
  const hub = read(path.join(ROOT, "index.html"));
  const notFound = read(path.join(ROOT, "404.html"));
  for (const { slug, name } of TITLES) {
    const support = path.join(ROOT, slug, "index.html");
    const privacy = path.join(ROOT, slug, "privacy", "index.html");
    if (!fs.existsSync(support)) issues.push(`${slug}: missing support page`);
    if (!fs.existsSync(privacy)) issues.push(`${slug}: missing privacy page`);
    if (!hub.includes(`href="${slug}/"`)) issues.push(`index.html: missing support link for ${slug}`);
    if (!hub.includes(`href="${slug}/privacy/"`)) issues.push(`index.html: missing privacy link for ${slug}`);
    if (!hub.includes(`>${name}<`) && !hub.includes(`>${name} `)) issues.push(`index.html: missing title name ${name}`);
    if (!notFound.includes(`href="/faran-apps/${slug}/"`)) issues.push(`404.html: missing support link for ${slug}`);
    if (!notFound.includes(`href="/faran-apps/${slug}/privacy/"`)) issues.push(`404.html: missing privacy link for ${slug}`);
    if (fs.existsSync(support)) {
      const html = read(support);
      if (!html.includes('href="privacy/"')) issues.push(`${slug}/index.html: missing privacy link`);
      if (!html.includes('mailto:info@faran.io')) issues.push(`${slug}/index.html: missing support email`);
    }
    if (fs.existsSync(privacy)) {
      const html = read(privacy);
      if (!html.includes('href="../"')) issues.push(`${slug}/privacy/index.html: missing support link`);
      if (!html.includes('mailto:info@faran.io')) issues.push(`${slug}/privacy/index.html: missing support email`);
    }
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});

test("hub filter tabs have accessible controls and working local script", () => {
  const issues = [];
  const hub = read(path.join(ROOT, "index.html"));
  const scriptFile = path.join(ROOT, "site.js");
  assert.ok(fs.existsSync(scriptFile), "site.js is missing");
  const script = read(scriptFile);

  if (!hub.includes('role="tablist"')) issues.push("index.html: missing tablist");
  for (const filter of ["all", "games", "apps", "live", "support"]) {
    if (!hub.includes(`data-filter="${filter}"`)) issues.push(`index.html: missing filter tab ${filter}`);
  }
  if (!hub.includes('aria-controls="catalog"')) issues.push("index.html: tabs do not reference catalog");
  if (!hub.includes('id="catalog"') || !hub.includes('role="tabpanel"')) issues.push("index.html: missing catalog tabpanel");
  if (!hub.includes('id="filter-status"') || !hub.includes('aria-live="polite"')) issues.push("index.html: missing live filter status");

  const cardCount = (hub.match(/class="title-card"/g) || []).length;
  if (cardCount !== TITLES.length) issues.push(`index.html: expected ${TITLES.length} title cards, found ${cardCount}`);
  const appCards = (hub.match(/data-categories="[^"]*\bapps\b[^"]*"/g) || []).length;
  if (appCards !== 1) issues.push(`index.html: expected one app card, found ${appCards}`);

  for (const token of ["ArrowRight", "ArrowLeft", "Home", "End", "aria-selected", "hidden"]) {
    if (!script.includes(token)) issues.push(`site.js: missing ${token} handling`);
  }
  if (/https?:\/\//i.test(script)) issues.push("site.js: should not reference external URLs");

  assert.deepEqual(issues, [], issues.join("\n"));
});

test("zero external CDN, font or tracker requests", () => {
  const issues = [];
  const assetTags = new Set(["script", "img", "source", "video", "audio", "iframe", "embed", "object"]);
  const assetRels = new Set(["stylesheet", "icon", "preload", "modulepreload", "manifest", "apple-touch-icon", "mask-icon", "prefetch", "preconnect", "dns-prefetch"]);

  const isExternal = (value) => /^(?:https?:)?\/\//i.test(value.trim());

  for (const file of htmlFiles) {
    const html = read(file);
    for (const tag of tags(html)) {
      const name = (tag.match(/^<([a-zA-Z][\w:-]*)/) || [])[1]?.toLowerCase();
      if (name === "link") {
        const relValues = (getAttr(tag, "rel") || "").toLowerCase().split(/\s+/);
        if (relValues.some((value) => assetRels.has(value))) {
          const href = getAttr(tag, "href");
          if (href && isExternal(href)) issues.push(`${rel(file)}: external asset link ${href}`);
        }
      }
      if (assetTags.has(name)) {
        const src = getAttr(tag, "src");
        if (src && isExternal(src)) issues.push(`${rel(file)}: external asset request ${src}`);
        const srcset = getAttr(tag, "srcset");
        if (srcset && /(?:https?:)?\/\//i.test(srcset)) issues.push(`${rel(file)}: external srcset request`);
      }
    }
    if (/googletagmanager|google-analytics|gtag\(|plausible\.io|umami\.is|hotjar|segment\.com|mixpanel|connect\.facebook/i.test(html)) {
      issues.push(`${rel(file)}: contains a third-party tracker reference`);
    }
  }

  for (const file of cssFiles) {
    const css = read(file);
    if (/@import\s+(?:url\()?['"]?(?:https?:)?\/\//i.test(css) || /url\(\s*['"]?(?:https?:)?\/\//i.test(css)) {
      issues.push(`${rel(file)}: contains an external CSS request`);
    }
  }

  for (const file of jsFiles.filter((file) => !rel(file).startsWith("scripts/"))) {
    const js = read(file);
    if (/googletagmanager|google-analytics|gtag\(|plausible\.io|umami\.is|hotjar|segment\.com|mixpanel|connect\.facebook/i.test(js)) {
      issues.push(`${rel(file)}: contains a third-party tracker reference`);
    }
  }

  assert.deepEqual(issues, [], issues.join("\n"));
});

test("brand assets, 404 page and redirects are present and valid", () => {
  const issues = [];
  const required = ["404.html", "robots.txt", "sitemap.xml", "favicon.svg", "og-card.svg", "style.css", "site.js", ".nojekyll"];
  for (const file of required) {
    if (!fs.existsSync(path.join(ROOT, file))) issues.push(`${file}: missing`);
  }

  const favicon = read(path.join(ROOT, "favicon.svg"));
  const ogCard = read(path.join(ROOT, "og-card.svg"));
  for (const [name, content] of [["favicon.svg", favicon], ["og-card.svg", ogCard]]) {
    try {
      checkXmlWellFormed(content, name);
    } catch (error) {
      issues.push(error.message);
    }
    if (!/<svg\b[^>]*viewBox="/.test(content)) issues.push(`${name}: missing viewBox`);
    if (/(?:href|xlink:href)="(?:https?:)?\/\//i.test(content) || /url\(\s*['"]?(?:https?:)?\/\//i.test(content)) {
      issues.push(`${name}: contains an external reference`);
    }
  }
  if (!/width="1200"/.test(ogCard) || !/height="630"/.test(ogCard)) {
    issues.push("og-card.svg: expected 1200x630 dimensions");
  }

  const notFound = read(path.join(ROOT, "404.html"));
  if (!notFound.includes('href="/faran-apps/style.css"')) issues.push("404.html: missing project stylesheet path");
  if (/<base\b/i.test(notFound)) issues.push("404.html: remove base tag so fragment links stay on the page");

  const redirect = read(path.join(ROOT, "wickdeep", "index.html"));
  const redirectPrivacy = read(path.join(ROOT, "wickdeep", "privacy", "index.html"));
  if (!/http-equiv="refresh"[^>]*url=\.\.\/grudgewing\//i.test(redirect)) issues.push("wickdeep/index.html: missing Grudgewing redirect");
  if (!/http-equiv="refresh"[^>]*url=\.\.\/\.\.\/grudgewing\/privacy\//i.test(redirectPrivacy)) issues.push("wickdeep/privacy/index.html: missing Grudgewing privacy redirect");
  if (!redirect.includes("https://faran-io.github.io/faran-apps/grudgewing/")) issues.push("wickdeep/index.html: missing canonical target");
  if (!redirectPrivacy.includes("https://faran-io.github.io/faran-apps/grudgewing/privacy/")) issues.push("wickdeep/privacy/index.html: missing canonical target");

  const css = read(path.join(ROOT, "style.css"));
  for (const token of [":focus-visible", "min-height: 44px", "min-width: 884px", "min-width: 1240px", "prefers-reduced-motion", "overflow-x: clip"]) {
    if (!css.includes(token)) issues.push(`style.css: missing ${token}`);
  }

  assert.deepEqual(issues, [], issues.join("\n"));
});

test("no parental math gates on the site", () => {
  const issues = [];
  const patterns = [
    /parental gate/i,
    /math gate/i,
    /\b\d+\s*(?:\*|x|times)\s*\d+\b/i,
    /what is \d+/i
  ];
  for (const file of htmlFiles) {
    const html = read(file);
    for (const pattern of patterns) {
      if (pattern.test(html)) issues.push(`${rel(file)}: matched ${pattern}`);
    }
  }
  assert.deepEqual(issues, [], issues.join("\n"));
});
