/**
 * The dashboard's texts in English and German. Display only: never pass a
 * translated string back into sync, mapping or an API.
 */
import type { Language } from "../language";
import { appearance } from "./appearance";
import { common } from "./common";

export const areas = { common, appearance };

type Areas = typeof areas;
export type Messages = { [K in keyof Areas]: Areas[K]["en"] };

const pick = (language: Language) =>
  Object.fromEntries(Object.entries(areas).map(([name, area]) => [name, area[language]])) as Messages;
const catalog: Record<Language, Messages> = { en: pick("en"), de: pick("de") };

export function messages(language: Language): Messages {
  return catalog[language];
}
