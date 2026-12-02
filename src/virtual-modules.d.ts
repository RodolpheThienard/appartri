/** Badge texts cut from src/locales at build time (scripts/lib/badge-messages.mjs). */
declare module 'virtual:badge-messages' {
  const messages: Record<string, Record<string, string>> & { en: Record<string, string> };
  export default messages;
}
