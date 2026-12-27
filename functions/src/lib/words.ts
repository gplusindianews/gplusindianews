// Lowercased words of a text in any script, punctuation removed.
export function splitWords(text: string): string[] {
  return (
    text
      .toLowerCase()
      .normalize("NFKC")
      // Zero-width joiners sit inside Hindi/Bengali words; drop, don't split on them.
      .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
      // \p{M} keeps Indic vowel signs, without which की, का and के look identical.
      .replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter(Boolean)
  );
}
