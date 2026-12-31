// A chosen file as text. Banks and booking systems often save a CSV in the
// alphabet of their country instead of UTF-8, and read as UTF-8 its accented
// headings ("Könyvelés dátuma") would match nothing.

import type { AppLocale } from "../../lib/i18n/locales";

/** What a file that isn't Unicode is most likely written in, by the reader's language. */
const OLDER: Readonly<Record<AppLocale, string>> = {
  en: "windows-1252",
  "de-DE": "windows-1252",
  "es-ES": "windows-1252",
  "fr-FR": "windows-1252",
  "hu-HU": "windows-1250",
  "ru-RU": "windows-1251",
  "zh-Hans": "gb18030",
};

/** Pure: a file's bytes as text. Unicode is known by its marks or its own shape; only then is it guessed. */
export function decodeText(bytes: Uint8Array, locale: AppLocale): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder(OLDER[locale]).decode(bytes);
  }
}

export async function readFileText(file: File, locale: AppLocale): Promise<string> {
  return decodeText(new Uint8Array(await file.arrayBuffer()), locale);
}
