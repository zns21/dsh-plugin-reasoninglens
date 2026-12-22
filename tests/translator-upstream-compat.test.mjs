/**
 * Optional contract check against the translator package installed in the
 * local DSH profile. Skips itself when that package is not present (for
 * example on another machine). The test only replaces the bare @deepseek-ai
 * imports used by storage.js with tiny stand-ins; TranslationStorage itself is
 * the real installed file.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { apply } from '../index.js';

const UPSTREAM = path.join(
  process.env.DSH_PROFILE_DIR || path.join(process.env.USERPROFILE || '', '.dsh', 'profiles', 'desktop'),
  'node_modules',
  '@deepseek-ai',
  'dsh-experimental-translator',
  'lib',
  'types',
  'storage.js',
);

const dataUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
const stubs = {
  '@deepseek-ai/dsh-session': dataUrl(`
    const RECORD = /^plugin:[a-z0-9][a-z0-9._-]*(?:\\/[a-z0-9][a-z0-9._-]*)*$/u;
    export const SessionSeq = (value) => value;
    export function pluginRecordOf(event) {
      if (event?.ignorable !== true || typeof event.type !== 'string' || !RECORD.test(event.type)) return undefined;
      return { type: event.type, seq: event.seq, time: event.time, data: event.data };
    }
    export function appendPluginRecord() { throw new Error('not used by this contract check'); }
  `),
  '@deepseek-ai/dsh-session-persistence': dataUrl(`
    export class SessionPersistenceNotFoundError extends Error {}
  `),
  '@deepseek-ai/dsh-util-values': dataUrl(`
    export const deepFreeze = (value) => value;
    export const deepEqualJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  `),
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (Object.hasOwn(stubs, specifier)) return { url: stubs[specifier], shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const REQUEST = 'plugin:translator/request';
const RESULT = 'plugin:translator/result';

class ContractPersistence {
  constructor() {
    this.logs = new Map();
    this.revisions = new Map();
    this.reads = [];
    this.identity = Symbol('contract-persistence');
  }

  log(id) {
    if (!this.logs.has(id)) {
      this.logs.set(id, []);
      this.revisions.set(id, 0);
    }
    return this.logs.get(id);
  }

  append(id, type, data) {
    const log = this.log(id);
    const seq = log.length;
    log.push({ type, seq, time: seq + 1, data, ignorable: true });
    this.revisions.set(id, this.revisions.get(id) + 1);
    return seq;
  }

  pair(id, text, translated) {
    const seq = this.append(id, REQUEST, {
      provider: 'bing',
      text,
      sourceLanguage: 'en',
      targetLanguage: 'zh',
      recipe: 'literal-fragment-v1',
    });
    this.append(id, RESULT, { requestSeq: seq, text: translated });
  }

  async stat(id) {
    if (!this.logs.has(id)) return undefined;
    return { revision: this.revisions.get(id) };
  }

  async open(id) {
    const log = this.log(id);
    const reads = this.reads;
    return {
      async read(start = 0, count) {
        reads.push({ id, start, count });
        return { events: count === undefined ? log.slice(start) : log.slice(start, start + count) };
      },
      [Symbol.dispose]() {},
    };
  }
}

const identity = (text) => ({
  provider: 'bing',
  text,
  sourceLanguage: 'en',
  targetLanguage: 'zh',
  recipe: 'literal-fragment-v1',
});
const noCurrent = () => {};

async function loadUpstream() {
  const { TranslationStorage } = await import(pathToFileURL(UPSTREAM).href);
  return TranslationStorage;
}

function makeStorage(TranslationStorage) {
  const storage = new TranslationStorage({ effect(callback) { callback(); } });
  let cleanup;
  apply({
    inject(deps, callback) {
      assert.deepEqual(deps, ['translator']);
      cleanup = callback({ translator: { storage } });
    },
  });
  return { storage, dispose: () => cleanup?.() };
}

test('the wrapper works against the real installed TranslationStorage', { skip: !existsSync(UPSTREAM) }, async () => {
  const TranslationStorage = await loadUpstream();

  // Baseline: the untouched class with the same persistence and log.
  const baselinePersistence = new ContractPersistence();
  baselinePersistence.pair('s1', 'hello', '你好');
  baselinePersistence.pair('s1', 'world', '世界');
  const baseline = new TranslationStorage({ effect(callback) { callback(); } });
  const expected = new Map([['hello', '你好'], ['world', '世界']]);
  for (const key of expected.keys()) {
    assert.equal(await baseline.lookup('s1', identity(key), baselinePersistence, undefined, noCurrent), expected.get(key));
  }
  assert.equal(await baseline.lookup('s1', identity('missing'), baselinePersistence, undefined, noCurrent), undefined);

  const persistence = new ContractPersistence();
  persistence.pair('s1', 'hello', '你好');
  persistence.pair('s1', 'world', '世界');
  const { storage, dispose } = makeStorage(TranslationStorage);
  try {
    assert.equal(await storage.lookup('s1', identity('hello'), persistence, undefined, noCurrent), '你好');
    assert.deepEqual(persistence.reads, [{ id: 's1', start: 0, count: undefined }]);

    assert.equal(await storage.lookup('s1', identity('world'), persistence, undefined, noCurrent), '世界');
    assert.equal(persistence.reads.length, 1);

    const before = persistence.log('s1').length;
    persistence.pair('s1', 'tail', '尾');
    assert.equal(await storage.lookup('s1', identity('tail'), persistence, undefined, noCurrent), '尾');
    assert.equal(persistence.reads.length, 2);
    assert.deepEqual(persistence.reads[1], { id: 's1', start: before, count: undefined });
    assert.equal(await storage.lookup('s1', identity('hello'), persistence, undefined, noCurrent), '你好');
    assert.equal(persistence.reads.length, 2);
  } finally {
    dispose();
  }
});

test('the real installed TranslationStorage still reports invalid records', { skip: !existsSync(UPSTREAM) }, async () => {
  const TranslationStorage = await loadUpstream();
  const persistence = new ContractPersistence();
  persistence.append('s1', RESULT, { requestSeq: 0, text: 'orphan' });
  const { storage, dispose } = makeStorage(TranslationStorage);
  try {
    await assert.rejects(
      storage.lookup('s1', identity('x'), persistence, undefined, noCurrent),
      (error) => error?.code === 'TRANSLATION_STORAGE_ERROR' && error?.name === 'TranslationError',
    );
    // The first call fell back to the official lookup; later calls bypass the index too.
    await assert.rejects(
      storage.lookup('s1', identity('x'), persistence, undefined, noCurrent),
      (error) => error?.code === 'TRANSLATION_STORAGE_ERROR',
    );
  } finally {
    dispose();
  }
});
