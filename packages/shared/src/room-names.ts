import { isValidRoomId } from './model.js';

/**
 * Words for suggested room names like "brave-owlbear-4821". Every word is easy to spell
 * after hearing it once (no silent letters, no common alternative spellings such as
 * griffin/gryphon or orc/ork), so a room name can be read out over voice chat.
 */
export const ROOM_NAME_ADJECTIVES = [
  'brave',
  'bold',
  'quiet',
  'swift',
  'clever',
  'misty',
  'golden',
  'silver',
  'hidden',
  'wild',
  'ancient',
  'mighty',
  'sleepy',
  'grumpy',
  'jolly',
  'lucky',
  'sneaky',
  'stormy',
  'frosty',
  'rusty',
] as const;

export const ROOM_NAME_CREATURES = [
  'elf',
  'dwarf',
  'halfling',
  'dragon',
  'owlbear',
  'bugbear',
  'goblin',
  'hobgoblin',
  'kobold',
  'troll',
  'giant',
  'golem',
  'mimic',
  'hydra',
  'kraken',
  'unicorn',
  'pegasus',
  'centaur',
  'werewolf',
  'vampire',
  'wizard',
  'druid',
  'bard',
  'paladin',
  'ranger',
  'knight',
] as const;

/** A suggested room name like "brave-owlbear-4821"; the number keeps names hard to guess. */
export function randomRoomName(random: () => number = Math.random): string {
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const number = 1000 + Math.floor(random() * 9000);
  return `${pick(ROOM_NAME_ADJECTIVES)}-${pick(ROOM_NAME_CREATURES)}-${number}`;
}

/**
 * Turns what someone typed into a room id: lower case, spaces and underscores become dashes,
 * German umlauts and accents are spelled out ("Höhle des Drachen" → "hoehle-des-drachen").
 * The result may still be invalid (e.g. too short or with other symbols); check it with
 * isValidRoomId.
 */
export function normalizeRoomName(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Why a typed room name can't be used, or undefined if it can. */
export function roomNameProblem(input: string): string | undefined {
  const id = normalizeRoomName(input);
  if (id.length === 0) return 'Please enter a room name.';
  if (id.length < 3) return 'Room names need at least 3 characters.';
  if (id.length > 64) return 'Room names can be at most 64 characters long.';
  if (!isValidRoomId(id)) return 'Room names use only letters, numbers and dashes.';
  return undefined;
}
