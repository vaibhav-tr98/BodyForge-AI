/**
 * Escapes regular expression metacharacters so literal strings can be matched safely inside RegExp.
 */
export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
