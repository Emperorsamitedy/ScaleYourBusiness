// Warnings sent at once: the email and its switch. Pure: no database.

import { describe, expect, it } from "vitest";

process.env.CONNECTOR_KEY ??= "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

import { wordsFor } from "../i18n/recipient";
import { composeWarningEmail } from "./email";
import { stopToken as summaryStopToken } from "../summary/switch";
import { logWords } from "../watch/words";
import { seasonLine } from "../seasons/warning-line";
import {
  WARNING_PREF_KEY,
  verifyWarningStopToken,
  warningEmailOn,
  warningPref,
  warningStopToken,
} from "./switch";

const input = {
  kind: "cash_warning" as const,
  sentences: [
    "Money could get tight this week: at the cautious end the balance is about €7,770, under the €9,600 you want to keep.",
  ],
  screen: "Cash flow",
  settings: "Alerts and modules",
  origin: "https://app.example",
  to: "owner@example.com",
  alert_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
};

describe("the warning's email", () => {
  const mail = composeWarningEmail(input);

  it("says the warning in the watch's own sentence, and gives the way to its screen", () => {
    expect(mail.to).toBe("owner@example.com");
    expect(mail.text).toContain(input.sentences[0]);
    expect(mail.text).toContain("Open Cash flow: https://app.example/cash");
    expect(mail.html).toContain('href="https://app.example/cash"');
    const stock = composeWarningEmail({ ...input, kind: "stock_warning", screen: "Stock" });
    expect(stock.text).toContain("Open Stock: https://app.example/stock");
  });

  it("has a subject with no figure in it: a subject shows on a lock screen too", () => {
    expect(mail.subject).toBe("Your cash could get tight in the weeks ahead");
    expect(mail.subject).not.toMatch(/\d|€/);
  });

  it("says why it came and where to stop it", () => {
    expect(mail.text).toContain("I tell you once, the first time a warning like this appears.");
    expect(mail.text).toContain(
      "To stop these emails, switch them off under Alerts and modules. https://app.example/settings/alerts",
    );
    expect(mail.html).toContain('href="https://app.example/settings/alerts"');
  });

  it("is the same bytes for the same warning, and a second send of it is a duplicate", () => {
    expect(composeWarningEmail(input)).toEqual(mail);
    expect(mail.idempotency_key).toBe(`warning-${input.alert_id}`);
  });

  it("never lets a sentence's own characters into the page as markup", () => {
    const odd = composeWarningEmail({ ...input, sentences: [`Mugs <b>&</b> "plates" run out`] });
    expect(odd.html).toContain("Mugs &lt;b&gt;&amp;&lt;/b&gt; &quot;plates&quot; run out");
    expect(odd.html).not.toContain("<b>&</b>");
    // The text email carries it as written.
    expect(odd.text).toContain(`Mugs <b>&</b> "plates" run out`);
  });

  it("puts several warnings of one run in one email, each on its own line, and counts them", () => {
    const three = composeWarningEmail({
      ...input,
      kind: "stock_warning",
      screen: "Stock",
      sentences: [
        "Mugs run out in about 3 days.",
        "Plates run out in about 5 days.",
        "Bowls run out in about 6 days.",
      ],
    });
    expect(three.subject).toBe("3 warnings worth knowing");
    expect(three.text.split("\n").slice(0, 3)).toEqual([
      "Mugs run out in about 3 days.",
      "Plates run out in about 5 days.",
      "Bowls run out in about 6 days.",
    ]);
    expect(three.html.match(/<p style="margin:0 0 16px">\w+ run out in/g)).toHaveLength(3);
  });

  it("speaks the owner's language (L-6)", async () => {
    const de = composeWarningEmail(
      { ...input, screen: "Cashflow", settings: "Hinweise und Module" },
      await wordsFor("de-DE", "emails.warning"),
      await wordsFor("de-DE", "warningPush"),
    );
    expect(de.subject).toBe("Ihr Geld könnte in den nächsten Wochen knapp werden");
    expect(de.text).toContain("Cashflow öffnen: https://app.example/cash");
  });
});

describe("W-6: the stop link that needs no sign-in", () => {
  const USER = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
  const token = warningStopToken(USER);
  const mail = composeWarningEmail({ ...input, stop_token: token });

  it("links a page that asks first, and gives mail clients a one-click POST", () => {
    expect(mail.text).toContain(
      `Stop these emails without signing in: https://app.example/warnings/stop/${token}`,
    );
    expect(mail.html).toContain(`href="https://app.example/warnings/stop/${token}"`);
    expect(mail.headers).toEqual({
      "List-Unsubscribe": `<https://app.example/api/warnings/stop/${token}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    });
  });

  it("has no stop link and no headers without a token", () => {
    const bare = composeWarningEmail(input);
    expect(bare.text).not.toContain("/warnings/stop/");
    expect(bare.headers).toBeUndefined();
  });

  it("verifies as its own user only", () => {
    expect(verifyWarningStopToken(token)).toBe(USER);
    const other = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    // Another user's id with this user's signature is not a token.
    expect(verifyWarningStopToken(`${other}.${token.split(".")[1]}`)).toBeNull();
    expect(verifyWarningStopToken(warningStopToken(other))).toBe(other);
  });

  it("refuses a forged or mangled token", () => {
    const [id, mac] = token.split(".") as [string, string];
    const flipped = `${id}.${(mac[0] === "A" ? "B" : "A") + mac.slice(1)}`;
    expect(verifyWarningStopToken(flipped)).toBeNull();
    expect(verifyWarningStopToken(`${id}.${"x".repeat(43)}`)).toBeNull();
    expect(verifyWarningStopToken("not-a-token")).toBeNull();
    expect(verifyWarningStopToken(`${token}x`)).toBeNull();
  });

  it("is not the weekly summary's token, either way round", () => {
    const summary = summaryStopToken(USER);
    expect(summary).not.toBe(token);
    expect(verifyWarningStopToken(summary)).toBeNull();
  });
});

describe("W-6: the goal and season lines in the owner's language", () => {
  it("reads a goal alert back in Hungarian, and the English as stored", async () => {
    const line =
      "Alert: this goal has been off track for 3 weekly checks in a row. A full review of everything since day zero comes next.";
    const hu = await wordsFor("hu-HU", "watchWords");
    expect(logWords(line, { tr: hu.t, locale: "hu-HU" })).toContain("3 heti ellenőrzés");
    const en = await wordsFor("en", "watchWords");
    expect(logWords(line, { tr: en.t, locale: "en" })).toBe(line);
  });

  it("reads the season line the writer writes back in German, its date the German way", async () => {
    const { detail } = seasonLine({
      run: {
        kind: "busy",
        start: "2025-12-15",
        end: "2025-12-28",
        weeks: 2,
        total: 0,
        index: 1.8,
        low: 1.6,
        high: 2,
      },
      starts_in_weeks: 3,
      starts_on: "2026-12-14",
      ends_on: "2026-12-27",
      in_progress: false,
      sentence: "",
    });
    expect(detail).toBe(
      "Busy weeks ahead: last year the same 2 weeks ran at 1.8× your normal week. This year they start on 2026-12-14, in 3 weeks.",
    );
    const de = await wordsFor("de-DE", "watchWords");
    const said = logWords(detail, { tr: de.t, locale: "de-DE" });
    expect(said).toMatch(/^Starke Wochen voraus/);
    expect(said).toContain("14. Dez. 2026");
  });
});

describe("the email's switch", () => {
  it("is on until the owner switches it off", () => {
    expect(warningEmailOn(warningPref(null))).toBe(true);
    expect(warningEmailOn(warningPref({}))).toBe(true);
    expect(warningEmailOn(warningPref({ weekly_summary: false }))).toBe(true);
    expect(warningEmailOn(warningPref({ [WARNING_PREF_KEY]: true }))).toBe(true);
  });

  it("stays off once the owner said so, and reads nothing else as their word", () => {
    expect(warningEmailOn(warningPref({ [WARNING_PREF_KEY]: false }))).toBe(false);
    expect(warningPref({ [WARNING_PREF_KEY]: "no" })).toBeNull();
    expect(warningPref("off")).toBeNull();
  });
});
