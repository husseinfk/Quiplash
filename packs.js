import { randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export class InputError extends Error {}

export function check(condition, message) {
  if (!condition) throw new InputError(message);
}

export function text(value, max, label) {
  check(typeof value === 'string' && value.trim() && value.length <= max,
    `${label} must be 1–${max} characters.`);
  return value.trim().replace(/\s+/gu, ' ');
}

export function key(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{Cf}]/gu, '');
}

const scoring = { ali: ['first', 'second'], bluff: ['correct', 'fooled'], who: ['correct'], bee: ['correct'] };

export function validatePack(pack) {
  const name = text(pack?.name, 60, 'Pack name');
  const modes = {};
  for (const [mode, fields] of Object.entries(scoring)) {
    let config = pack.modes?.[mode];
    // Older saved packs predate the spelling rounds.
    if (mode === 'bee' && config === undefined) config = { enabled: true, write: 30, correct: 200 };
    check(typeof config?.enabled === 'boolean', `Missing ${mode} settings.`);
    modes[mode] = { enabled: config.enabled };
    const timers = mode === 'bee' ? ['write'] : ['write', 'vote'];
    for (const field of [...timers, ...fields]) {
      const value = config[field];
      const [min, max] = fields.includes(field) ? [0, 10000] : [1, 600];
      check(Number.isInteger(value) && value >= min && value <= max,
        `${mode} ${field} must be a whole number from ${min} to ${max}.`);
      modes[mode][field] = value;
    }
  }
  check(Array.isArray(pack.rounds) && pack.rounds.length <= 100, 'Provide a list of up to 100 rounds.');
  const rounds = pack.rounds.map((item, i) => {
    check(typeof item?.mode === 'string' && Object.hasOwn(modes, item.mode), `Check mode in round ${i + 1}.`);
    const round = { mode: item.mode, prompt: text(item.prompt, 200, `Prompt ${i + 1}`) };
    if (item.skip === true) round.skip = true;
    if (item.mode === 'bee') {
      round.word = text(item.word, 60, `Word ${i + 1}`);
      check(/^[a-z]+$/i.test(round.word), 'Use one English word with letters only.');
      if (item.pronunciation) round.pronunciation = text(item.pronunciation, 100, 'Pronunciation');
      check(!round.prompt.toLowerCase().split(/[^a-z]+/).includes(round.word.toLowerCase()),
        'Leave the word out of its definition.');
    }
    if (item.mode === 'bluff') {
      round.truth = text(item.truth, 120, `Truth ${i + 1}`);
      check(key(round.truth), 'Provide a recognizable truth.');
      const aliases = item.aliases ?? [];
      check(Array.isArray(aliases) && aliases.length <= 30, 'Use up to 30 aliases per question.');
      round.aliases = aliases.map(alias => text(alias, 120, 'Alias'));
    }
    return round;
  });
  return { name, modes, rounds };
}

export function library(directory) {
  const packs = new Map();
  for (const file of readdirSync(directory).filter(file => file.endsWith('.json')).sort()) {
    const pack = validatePack(JSON.parse(readFileSync(join(directory, file), 'utf8')));
    packs.set(file, pack);
  }
  return {
    list: () => Array.from(packs, ([id, pack]) => ({ id, name: pack.name })),
    get(id) {
      check(packs.has(id), 'Question pack not found.');
      return packs.get(id);
    },
    save(input) {
      const pack = validatePack(input);
      const id = `custom-${randomUUID()}.json`;
      const path = join(directory, id);
      writeFileSync(`${path}.tmp`, JSON.stringify(pack, null, 2) + '\n', { flag: 'wx' });
      renameSync(`${path}.tmp`, path);
      packs.set(id, pack);
      return id;
    }
  };
}
