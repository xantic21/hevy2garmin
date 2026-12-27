"use client";

import { createContext, useContext } from "react";
import { messages, type Messages } from "@/lib/i18n";
import { DEFAULT_LANGUAGE, type Language } from "@/lib/language";

const LanguageContext = createContext<Language>(DEFAULT_LANGUAGE);

/** The server resolves the language once; client components render the same one. */
export function LanguageProvider({ language, children }: { language: Language; children: React.ReactNode }) {
  return <LanguageContext.Provider value={language}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): Language {
  return useContext(LanguageContext);
}

export function useMessages(): Messages {
  return messages(useContext(LanguageContext));
}
