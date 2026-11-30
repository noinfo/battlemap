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

/** Human-friendly room ids like "brave-otter-4821". */
export function randomRoomId(): string {
  const adjectives = ['brave', 'quiet', 'swift', 'clever', 'misty', 'golden', 'hidden', 'wild'];
  const nouns = ['otter', 'dragon', 'tavern', 'goblin', 'tower', 'raven', 'dungeon', 'griffin'];
  const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)]!;
  const number = Math.floor(1000 + Math.random() * 9000);
  return `${pick(adjectives)}-${pick(nouns)}-${number}`;
}
