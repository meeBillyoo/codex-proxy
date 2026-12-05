import { describe, expect, it } from "vitest";
import { translations } from "./translations";

describe("locales", () => {
  const enKeys = Object.keys(translations.en).sort();

  for (const [code, messages] of Object.entries(translations)) {
    it(`${code} defines exactly the English keys with non-empty strings`, () => {
      expect(Object.keys(messages).sort()).toEqual(enKeys);
      for (const [key, value] of Object.entries(messages)) {
        expect(typeof value === "string" && value.length > 0, `${code}.${key}`).toBe(true);
      }
    });

    it(`${code} keeps the same {placeholders} as English`, () => {
      const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
      for (const key of enKeys) {
        const en = translations.en[key as keyof typeof translations.en];
        const local = (messages as Record<string, string>)[key];
        expect(placeholders(local), `${code}.${key}`).toEqual(placeholders(en));
      }
    });
  }
});
