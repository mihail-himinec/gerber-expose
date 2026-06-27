import type { Locale, Messages } from "../types";
import { en } from "./en";
import { ru } from "./ru";

export const messagesByLocale: Record<Locale, Messages> = {
  ru,
  en,
};

export { en, ru };
