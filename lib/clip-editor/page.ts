// The clip editor's page: a document of its own, not React. Its scripts and
// styles are files in public/clip-editor, its data is one block of JSON, and
// nothing in it is code (next.config.ts EDITOR_HEADERS allows no other script).

import type { AppLocale } from "../i18n/locales";
import { intlTag } from "../i18n/locales";

/** In the order they build on each other. lex.js and plans.js wait for the release that has Lex in here. */
export const EDITOR_SCRIPTS = [
  "words",
  "icons",
  "core",
  "gpu",
  "player",
  "ui",
  "media",
  "timeline",
  "library",
  "settings",
  "fx",
  "grade",
  "text",
  "sound",
  "export",
  "store",
  "boot",
] as const;
const STYLES = [
  "editor",
  "css/fx",
  "css/grade",
  "css/text",
  "css/sound",
  "css/export",
  "css/touch",
];
export const EDITOR_FILES = "/clip-editor/";
/** Changes when one of the files does, so a browser may keep them (next.config.ts EDITOR_MARK). */
const MARK = process.env.CLIP_EDITOR_MARK ? `?v=${process.env.CLIP_EDITOR_MARK}` : "";

/** The words of a language, keyed by the English: words/<locale>.json. English needs none, and a missing one shows in English. */
export type EditorWords = Readonly<Record<string, string>>;
/** hu-HU.more.json holds what the editor came to say after hu-HU.json was written. */
const TRANSLATED: Partial<Record<AppLocale, () => Promise<EditorWords>>> = {
  "hu-HU": async () => {
    const [first, more] = await Promise.all([
      import("../../public/clip-editor/words/hu-HU.json"),
      import("../../public/clip-editor/words/hu-HU.more.json"),
    ]);
    return { ...first.default, ...more.default };
  },
};

export async function editorWords(locale: AppLocale): Promise<EditorWords> {
  return (await TRANSLATED[locale]?.()) ?? {};
}

const esc = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

/** JSON that can stand inside a script element: nothing in it can close that, or open a comment. */
export const blockOf = (data: unknown) =>
  JSON.stringify(data).replace(
    /[<>&\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

const LOGO = `Scale<svg viewBox="0 0 100 100" aria-hidden="true"><g stroke="#fff" stroke-width="17" stroke-linecap="round"><path d="M10 10 30 30M70 70 90 90"/></g><path d="M10 90 66 34" stroke="#00A86B" stroke-width="17" stroke-linecap="round"/><path d="M94 6 61 14 86 39z" fill="#00A86B"/></svg>`;

const head = (locale: AppLocale, title: string, rest: string) =>
  `<!DOCTYPE html>
<html lang="${intlTag(locale)}"><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<link rel="icon" href="/icon/32">
${STYLES.map((s) => `<link rel="stylesheet" href="${EDITOR_FILES}${s}.css${MARK}">`).join("")}
${rest}</head>`;

export function editorPage(p: {
  projectId: string;
  locale: AppLocale;
  words: EditorWords;
}): string {
  const T = (s: string) => esc(p.words[s] ?? s);
  const icon = (id: string, label: string, more = "") =>
    `<button class="ic" id="${id}" aria-label="${T(label)}"${more}></button>`;
  const data = blockOf({
    project: p.projectId,
    api: "/api/clips",
    home: "/studio",
    locale: intlTag(p.locale),
    words: p.words,
  });
  return `${head(
    p.locale,
    `${p.words["Clip editor"] ?? "Clip editor"}, ScaleX`,
    EDITOR_SCRIPTS.map((s) => `<script defer src="${EDITOR_FILES}${s}.js${MARK}"></script>`).join(
      "\n",
    ),
  )}
<body><div id="app" data-work="edit">
<header id="top"><a class="logo" href="/studio" title="${T("To Ads and videos")}" aria-label="${T("To Ads and videos")}">${LOGO}</a>
<nav id="menus" aria-label="${T("Menus")}">${["File", "Edit", "Clip", "Mark", "View", "Help"].map((m) => `<button data-menu="${m}">${T(m)}</button>`).join("")}</nav>
<input id="name" maxlength="120" aria-label="${T("Name of the video")}"><button id="saved" data-act="saved" data-state="opening">${T("Opening")}</button>
<div id="works" role="tablist" aria-label="${T("Work on")}">${[
    ["edit", "Edit"],
    ["colour", "Colour"],
    ["sound", "Sound"],
    ["export", "Export"],
  ]
    .map(([w, n]) => `<button role="tab" data-work-go="${w}">${T(n!)}</button>`)
    .join("")}</div>
<div class="grow"></div>${icon("undo", "Undo", ' data-run="edit.undo"')}${icon("redo", "Redo", ' data-run="edit.redo"')}<button id="finder" data-run="help.find"></button>
<select id="ratio" aria-label="${T("Shape of the video")}">${["9:16", "4:5", "1:1", "16:9", "4:3", "21:9"].map((r) => `<option>${r}</option>`).join("")}</select><button class="go" data-work-go="export" id="to-export">${T("Export")}</button></header>
<nav id="rail" aria-label="${T("Library")}"></nav><aside id="left"></aside>
<main id="stage">
<section class="mon" id="mon-src" data-none aria-label="${T("Clip viewer")}"><h3><span id="src-name">${T("Clip")}</span><output id="src-range"></output></h3><div class="pic"><p id="src-none">${T("Press a clip to look at it here")}</p><video id="source" playsinline crossorigin="anonymous"></video></div><canvas id="src-bar" aria-label="${T("Part of the clip to use")}"></canvas><div class="ctl">${icon("src-play", "Play this part", ' data-act="src-play"')}<button data-act="src-in" title="${T("Start here (Shift+I)")}">${T("In")}</button><button data-act="src-out" title="${T("End here (Shift+O)")}">${T("Out")}</button><span class="grow"></span><button data-act="src-insert">${T("Insert")}</button><button data-act="src-over">${T("Overwrite")}</button><button data-act="src-lay">${T("Lay over")}</button></div></section>
<section class="mon" id="mon-pro" aria-label="${T("Video viewer")}"><h3><span id="pro-name">${T("Your video")}</span><select id="fine" aria-label="${T("Picture quality while editing")}"><option value="1">${T("Full")}</option><option value="0.5">${T("Half")}</option><option value="0.3">${T("Quarter")}</option></select>${icon("guides", "Guides", ' data-act="guides"')}${icon("big", "Fill the screen", ' data-act="big"')}</h3><div class="pic"><div id="frame"><canvas id="screen" width="540" height="960"></canvas><canvas id="over"></canvas></div><div id="empty" hidden></div><p id="load" role="status">${T("Opening your project")}</p></div><div class="ctl"><output id="now">00:00:00</output><div class="keys">${icon("first", "Go to the start", ' data-run="play.start"')}${icon("back", "One frame back", ' data-run="play.back"')}<button class="ic big" id="play" data-run="play.toggle" aria-label="${T("Play")}"></button>${icon("fwd", "One frame on", ' data-run="play.on"')}${icon("last", "Go to the end", ' data-run="play.end"')}${icon("loopb", "Loop the chosen part", ' data-run="play.loop"')}</div><output id="all">00:00:00</output></div></section>
</main>
<section id="deck"></section>
<aside id="side"><div class="tabs" role="tablist" id="rtabs"></div><div id="right"></div></aside>
<div id="tools" role="toolbar" aria-label="${T("Timeline tools")}"></div>
<section id="time"><div class="heads" id="heads"></div><canvas id="tl" tabindex="0" role="application" aria-label="${T("Timeline")}"></canvas><div id="vu" aria-hidden="true"></div></section>
<section id="page"></section>
<nav id="bar" aria-label="${T("Editor tools")}"></nav><div id="sheet"></div></div>
<p id="note" role="status" hidden></p><input type="file" id="file" multiple hidden><dialog id="dlg"></dialog>
<noscript><p>${T("The editor needs JavaScript switched on in this browser.")}</p></noscript>
<script type="application/json" id="data">${data}</script></body></html>`;
}

/** What a wrong or old address says: one sentence and the way back. */
export function noEditorPage(p: { locale: AppLocale; title: string; text: string; back: string }) {
  return `${head(p.locale, `${p.title}, ScaleX`, "")}
<body class="lost"><main><a class="logo" href="/studio">${LOGO}</a><h1>${esc(p.title)}</h1><p>${esc(p.text)}</p><a class="button go" href="/studio">${esc(p.back)}</a></main></body></html>`;
}
