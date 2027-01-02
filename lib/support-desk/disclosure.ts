// The support reply's disclosure line — Phase 4 Session C (P4-10), rule 20.
// Pure. The customer reads it, so it is in the business's language
// (businessCustomerLocale), not the owner's. It is held here and not in the
// catalogues, so no missing key can leave a drafted reply without it.

import type { AppLocale } from "../i18n/locales";

const LINE: Readonly<Record<AppLocale, (business: string) => string>> = {
  en: (b) =>
    `This reply was drafted by an automated assistant and checked by a person at ${b} before it was sent.`,
  "es-ES": (b) =>
    `Un asistente automático redactó esta respuesta y una persona de ${b} la revisó antes de enviarla.`,
  "de-DE": (b) =>
    `Diese Antwort wurde von einem automatischen Assistenten entworfen und vor dem Senden von einer Person geprüft (${b}).`,
  "fr-FR": (b) =>
    `Cette réponse a été rédigée par un assistant automatique et vérifiée par une personne avant l’envoi (${b}).`,
  "hu-HU": (b) =>
    `Ezt a választ egy automatikus asszisztens fogalmazta meg, és elküldés előtt egy munkatárs ellenőrizte (${b}).`,
  "ru-RU": (b) =>
    `Этот ответ составил автоматический помощник, а перед отправкой его проверил человек (${b}).`,
  "zh-Hans": (b) => `此回复由自动助手起草，发送前已由 ${b} 的工作人员核对。`,
};

export function replyDisclosure(businessName: string, locale: AppLocale): string {
  return LINE[locale](businessName);
}
