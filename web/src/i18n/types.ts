import type { en } from "./locales/en";

export type TranslationKey = keyof typeof en;
/** A complete locale: one string for every English key (checked at compile time). */
export type LocaleMessages = Record<TranslationKey, string>;
