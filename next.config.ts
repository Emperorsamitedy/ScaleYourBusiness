import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// L-1 (TASKS-LANGUAGES.md): next-intl, configured in i18n/request.ts — the
// language from a cookie, never in the URL, so no proxy/middleware is needed.
const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

/** The provider sign-in pages the connection forms hand off to (their *_AUTHORIZE_URL hosts). */
const SIGN_IN_ORIGINS = [
  "https://www.instagram.com",
  "https://www.facebook.com",
  "https://www.tiktok.com",
  "https://business-api.tiktok.com",
  "https://accounts.google.com",
];

// Security headers — the security review of 2026-10-17 found none at all.
//
// No page of this app may be framed by another site (the consent screen
// and the approval queue are clickjacking targets), the browser must not
// guess content types, and URLs don't travel to other sites in the
// Referer. The support widget is unaffected: owners embed it as a
// <script>, never as a frame. A full script CSP waits until the inline
// scripts Next.js and Sentry emit are nonce'd — a broken CSP is worse than
// the restrictive directives below, which break nothing.
const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    // form-action also governs where a submitted form's redirect may go, so
    // each "sign in with …" form (it POSTs here, then 303s to the provider's
    // own sign-in page) needs that page's origin here, and only that. Until
    // 2026-12-19 it was 'self' alone and Chrome silently stopped every one of
    // those hand-offs (found connecting PackSlim's Instagram).
    value: `frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self' ${SIGN_IN_ORIGINS.join(" ")}`,
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // The microphone is the page's own to ask for (idea 50: answering by voice;
  // the browser still asks the person). It was "microphone=()" until
  // 2026-11-18, which refused it for every page before the browser could ask:
  // the owner pressed the microphone and no prompt ever came. Nothing framed
  // in from another origin may use it; camera, location and payment stay off.
  { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=(), payment=()" },
];

// P3-52: the cutting room shells out to the FFmpeg/ffprobe binaries these
// packages ship. Bundled, their path resolves inside the bundle and the
// binary isn't there (found by running it: the render waited with "FFmpeg
// isn't here"), so they load from node_modules, and the binaries are traced
// into the functions that cut. _Verify at build_ on Vercel: the binary lands
// in the function and fits its size limit; if not, the render waits, honestly.
const FFMPEG_FILES = [
  "./node_modules/ffmpeg-static/ffmpeg*",
  "./node_modules/ffprobe-static/bin/linux/x64/**",
];

/** Where the clip editor's clips are, and where a browser sends one (@vercel/blob's own address). */
const FILE_STORE = "https://*.public.blob.vercel-storage.com";
const FILE_STORE_UPLOADS = "https://vercel.com/api/blob/";

// The clip editor (TASKS-TEDI 194) is a page of its own, and the strictest one:
// no script but our own files, and no talking to anyone but us and the file
// store. So a clip, a font or a pasted document can't bring code in or send
// anything out. Its sizes and colours are set on the elements themselves, hence
// style-src-attr; a <style> element isn't allowed. blob: and data: are what the
// page made itself: pictures it drew, sound it mixed, the worker that mixes it.
// Recording a clip needs the camera, the microphone and the screen: allowed
// here and nowhere else, and the browser still asks the person.
const EDITOR_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'none'",
      "script-src 'self'",
      "worker-src 'self' blob:",
      "style-src 'self'",
      "style-src-attr 'unsafe-inline'",
      "font-src 'self' data: blob:",
      `img-src 'self' data: blob: ${FILE_STORE}`,
      `media-src 'self' data: blob: ${FILE_STORE}`,
      `connect-src 'self' data: blob: ${FILE_STORE} ${FILE_STORE_UPLOADS}`,
      "manifest-src 'self'",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'none'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()",
  },
  { key: "Cache-Control", value: "private, no-store" },
];

// The editor's own files are about 1.5 MB, asked for again at every opening. Each
// carries a mark made from all of them (lib/clip-editor/page.ts), so a browser
// keeps them until one changes. Not while somebody is writing them.
const EDITOR_DIR = "public/clip-editor";
const EDITOR_MARK =
  process.env.NODE_ENV === "production"
    ? readdirSync(EDITOR_DIR, { recursive: true, encoding: "utf8" })
        .filter((f) => /\.(js|css)$/.test(f))
        .sort()
        .reduce((h, f) => h.update(readFileSync(`${EDITOR_DIR}/${f}`)), createHash("sha256"))
        .digest("hex")
        .slice(0, 12)
    : "";
const FOR_GOOD = [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }];

// Every route that cuts a clip, or labels and reads one back
// (lib/content/generate/label). P6-03: /api/studio generates, collects and
// picks AI video candidates, and /api/cron/collect-video collects them in
// the background; without the binaries there, every paid clip failed to be
// labelled. lib/content/ffmpeg-routes.test.ts holds this to the imports.
const nextConfig: NextConfig = {
  env: { CLIP_EDITOR_MARK: EDITOR_MARK },
  serverExternalPackages: ["ffmpeg-static", "ffprobe-static"],
  // drizzle-kit's own notes on past migrations, 44 MB, are read when a migration is
  // written and never by a running page. With them the parts that also carry
  // ffmpeg come to 249 MB, and Vercel takes 250.
  outputFileTracingExcludes: { "/*": ["./db/migrations/meta/**"] },
  outputFileTracingIncludes: {
    "/api/content/media": FFMPEG_FILES,
    "/api/cron/render-footage": FFMPEG_FILES,
    "/api/studio": FFMPEG_FILES,
    "/api/cron/collect-video": FFMPEG_FILES,
    // The keys are patterns: a bracket in a route's name is escaped, or it means "one of these letters".
    "/api/clips/\\[id\\]/files": FFMPEG_FILES,
    "/api/clips/\\[id\\]/finish": FFMPEG_FILES,
  },
  async headers() {
    return [
      { source: "/(.*)", headers: SECURITY_HEADERS },
      // The operator panel takes its key in the URL; it must never leave in a Referer.
      { source: "/ops", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      { source: "/api/ops", headers: [{ key: "Referrer-Policy", value: "no-referrer" }] },
      // TASKS-PRESENCE.md P-4a: a business's own page. It has no script, form or
      // outside request, and its policy keeps it that way: nothing loads but
      // its own inline style.
      {
        source: "/s/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
          },
        ],
      },
      { source: "/studio/editor/:id", headers: EDITOR_HEADERS },
      {
        source: "/clip-editor/:path*",
        has: [{ type: "query", key: "v" }],
        headers: FOR_GOOD,
      },
      { source: "/clip-editor/fonts/:path*", headers: FOR_GOOD },
      // Idea 51: a shared report's token is its URL. It must never leave in a
      // Referer, never be indexed, and never sit in a shared cache.
      {
        source: "/shared/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      // Security review 2026-11-09: the unsubscribe link and the WhatsApp/
      // weekly-summary opt-out link carry the same kind of bearer token in
      // their own URL as /shared — the global default below is
      // strict-origin-when-cross-origin (origin only), this is the same
      // stricter override /shared and /ops already get.
      {
        source: "/u/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        source: "/summary/stop/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        source: "/warnings/stop/:path*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};

export default withNextIntl(nextConfig);
