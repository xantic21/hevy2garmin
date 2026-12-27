"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useMessages } from "@/components/language-provider";
import { ChoiceCard } from "@/components/choice-card";
import { withBasePath } from "@/lib/base-path";
import { LANGUAGE_COOKIE, parseLanguageChoice, type LanguageChoice } from "@/lib/language";

/** Stored in this browser only (a cookie, so the server renders the same language). */
export function LanguageChoiceField({ initial }: { initial: LanguageChoice }) {
  const router = useRouter();
  const t = useMessages().appearance;
  const [choice, setChoice] = useState(initial);

  function choose(value: string) {
    const next = parseLanguageChoice(value);
    setChoice(next);
    const age = next === "auto" ? 0 : 60 * 60 * 24 * 365;
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${LANGUAGE_COOKIE}=${next}; Path=${withBasePath("/") || "/"}; Max-Age=${age}; SameSite=Lax${secure}`;
    router.refresh();
  }

  return (
    <ChoiceCard
      name="language"
      // Both words in the title: someone who cannot read the current language still finds it.
      title="Sprache / Language"
      hint={t.languageHint}
      // Each language is named in its own language.
      choices={[["auto", t.system], ["de", "Deutsch"], ["en", "English"]]}
      value={choice}
      onChoose={choose}
    />
  );
}
