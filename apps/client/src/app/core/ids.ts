/**
 * Random ids. crypto.randomUUID is only available in secure contexts (https / localhost),
 * so phones testing against a LAN dev server need the fallback.
 */
export function randomId(length = 12): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}
