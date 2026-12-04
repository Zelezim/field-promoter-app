/** Inline bilingual text for the newer screens: L(lang, "português", "english"). */
export const L = (lang, pt, en) => (lang === "pt" ? pt : en);
