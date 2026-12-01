import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isValidRoomId } from './model.js';
import {
  normalizeRoomName,
  randomRoomName,
  ROOM_NAME_ADJECTIVES,
  ROOM_NAME_CREATURES,
  roomNameProblem,
} from './room-names.js';

test('suggested room names are valid ids built from the word lists', () => {
  for (let i = 0; i < 500; i++) {
    const name = randomRoomName();
    assert.ok(isValidRoomId(name), name);
    const [adjective, creature, number] = name.split('-');
    assert.ok((ROOM_NAME_ADJECTIVES as readonly string[]).includes(adjective!), name);
    assert.ok((ROOM_NAME_CREATURES as readonly string[]).includes(creature!), name);
    assert.match(number!, /^[1-9]\d{3}$/);
  }
});

test('suggested names cover the edges of the lists', () => {
  assert.equal(
    randomRoomName(() => 0),
    `${ROOM_NAME_ADJECTIVES[0]}-${ROOM_NAME_CREATURES[0]}-1000`,
  );
  assert.equal(
    randomRoomName(() => 0.999999),
    `${ROOM_NAME_ADJECTIVES.at(-1)}-${ROOM_NAME_CREATURES.at(-1)}-9999`,
  );
});

test('word lists use plain lower-case letters without duplicates', () => {
  for (const list of [ROOM_NAME_ADJECTIVES, ROOM_NAME_CREATURES]) {
    assert.equal(new Set(list).size, list.length);
    for (const word of list) assert.match(word, /^[a-z]+$/);
  }
});

test('normalizeRoomName makes typed names URL-friendly', () => {
  assert.equal(normalizeRoomName('  Goblin Cave '), 'goblin-cave');
  assert.equal(normalizeRoomName('Höhle des Drachen'), 'hoehle-des-drachen');
  assert.equal(normalizeRoomName('Straße_der Zwerge'), 'strasse-der-zwerge');
  assert.equal(normalizeRoomName('Café  --  Noir'), 'cafe-noir');
  assert.equal(normalizeRoomName('-tomb-'), 'tomb');
  assert.equal(normalizeRoomName('brave-owlbear-4821'), 'brave-owlbear-4821');
});

test('roomNameProblem explains invalid names', () => {
  assert.equal(roomNameProblem('Goblin Cave'), undefined);
  assert.match(roomNameProblem('   ') ?? '', /enter/);
  assert.match(roomNameProblem('ab') ?? '', /at least 3/);
  assert.match(roomNameProblem('x'.repeat(65)) ?? '', /at most 64/);
  assert.match(roomNameProblem('dragon!') ?? '', /letters, numbers and dashes/);
});
