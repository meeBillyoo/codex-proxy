/**
 * Locale registry. Messages live in ./locales/<code>.ts; English is the source
 * locale and its keys define TranslationKey.
 */

import { en } from "./locales/en";
import { zh } from "./locales/zh";
import { zhTW } from "./locales/zh-TW";
import { zhHK } from "./locales/zh-HK";
import { ja } from "./locales/ja";
import type { LocaleMessages } from "./types";

export type { TranslationKey, LocaleMessages } from "./types";

export const translations = {
  en,
  zh,
  "zh-TW": zhTW,
  "zh-HK": zhHK,
  ja,
} satisfies Record<string, LocaleMessages>;

export type LangCode = keyof typeof translations;
