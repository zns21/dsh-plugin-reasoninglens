import assert from 'node:assert/strict';
import test from 'node:test';

import { apply } from '../index.js';

const REQUEST = 'plugin:translator/request';
const RESULT = 'plugin:translator/result';

class FakeTranslationError extends Error {
  constructor() {
    super('Stored translation records are invalid or unavailable');
    this.name = 'FakeTranslationError';
    this.code = 'TRANSLATION_STORAGE_ERROR';
  }
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keyOf(identity) {
  return JSON.stringify([
    identity.provider,
    identity.text,
    identity.sourceLanguage,
    identity.targetLanguage,
    identity.recipe,
  ]);
}

function identity(text, extra = {}) {
  return {
    provider: 'bing',
    text,
    sourceLanguage: 'en',
    targetLanguage: 'zh',
    recipe: 'literal-fragment-v1',
    ...extra,
  };
}

function validateRequest(value) {
  if (
    !isObject(value)
    || !['provider', 'text', 'sourceLanguage', 'targetLanguage', 'recipe'].every(
      (key) => typeof value[key] === 'string',
    )
    || (value.metadata !== undefined && !isObject(value.metadata))
  ) {
    throw new FakeTranslationError();
  }
  return value;
}

/** Minimal stand-in with the same observable contract as the official TranslationStorage. */
class FakeStorage {
  constructor() {
    this.logs = new Map();
    this.revisions = new Map();
    this.readCalls = [];
    this.statCalls = 0;
    this.originalLookupCalls = 0;
    this.readDelay = 0;
    this.failNextRead = null;
  }

  log(id) {
    if (!this.logs.has(id)) {
      this.logs.set(id, []);
      this.revisions.set(id, 0);
    }
    return this.logs.get(id);
  }

  append(id, type, data, ignorable = true) {
    const log = this.log(id);
    const seq = log.length;
    const event = { type, seq, time: seq + 1, data, ignorable };
    log.push(event);
    this.revisions.set(id, this.revisions.get(id) + 1);
    return seq;
  }

  request(id, text, extra = {}) {
    return this.append(id, REQUEST, identity(text, extra));
  }

  result(id, requestSeq, text) {
    return this.append(id, RESULT, { requestSeq, text });
  }

  pair(id, text, translated) {
    const seq = this.request(id, text);
    this.result(id, seq, translated);
  }

  async stat(id, options) {
    this.statCalls += 1;
    if (options && options.signal) options.signal.throwIfAborted();
    if (!this.logs.has(id)) return undefined;
    return { revision: this.revisions.get(id) };
  }

  async read(id, persistence, signal, current, start = 0, count) {
    this.readCalls.push({ id, start, count });
    if (typeof current === 'function') current();
    if (this.readDelay > 0) await new Promise((resolve) => setTimeout(resolve, this.readDelay));
    else await Promise.resolve();
    if (typeof current === 'function') current();
    if (this.failNextRead !== null) {
      const error = this.failNextRead;
      this.failNextRead = null;
      throw error;
    }
    const log = this.log(id);
    return count === undefined ? log.slice(start) : log.slice(start, start + count);
  }

  async lookup(id, wanted, persistence, signal, current) {
    this.originalLookupCalls += 1;
    const requests = new Map();
    const results = new Map();
    for (const event of await this.read(id, persistence, signal, current)) {
      if (!event || event.ignorable !== true) continue;
      if (event.type === REQUEST) {
        requests.set(event.seq, validateRequest(event.data));
        continue;
      }
      if (event.type !== RESULT) continue;
      const data = event.data;
      if (
        !isObject(data)
        || typeof data.requestSeq !== 'number'
        || !Number.isSafeInteger(data.requestSeq)
        || data.requestSeq < 0
        || Object.is(data.requestSeq, -0)
        || typeof data.text !== 'string'
      ) {
        throw new FakeTranslationError();
      }
      const request = requests.get(data.requestSeq);
      if (request === undefined) throw new FakeTranslationError();
      results.set(keyOf(request), data.text);
    }
    return results.get(keyOf(wanted));
  }
}

function install(storage, options = {}) {
  let cleanup;
  const ctx = {
    inject(deps, callback) {
      assert.deepEqual(deps, ['translator']);
      const hasTranslator = options.hasTranslator !== false;
      cleanup = callback({ translator: hasTranslator ? { storage } : undefined });
    },
  };
  apply(ctx);
  return {
    dispose() {
      if (typeof cleanup === 'function') cleanup();
    },
  };
}

const noCurrent = () => {};

function readsFor(storage, id) {
  return storage.readCalls.filter((call) => call.id === id).length;
}

test('cold lookup scans once; unchanged revision never rereads', async () => {
  const storage = new FakeStorage();
  storage.pair('s1', 'hello', '你好');
  storage.pair('s1', 'world', '世界');
  const { dispose } = install(storage);
  try {
    assert.equal(await storage.lookup('s1', identity('hello'), storage, undefined, noCurrent), '你好');
    assert.equal(storage.readCalls.length, 1);
    assert.deepEqual(storage.readCalls[0], { id: 's1', start: 0, count: undefined });
    assert.equal(storage.originalLookupCalls, 0);

    assert.equal(await storage.lookup('s1', identity('world'), storage, undefined, noCurrent), '世界');
    assert.equal(await storage.lookup('s1', identity('missing'), storage, undefined, noCurrent), undefined);
    assert.equal(storage.readCalls.length, 1);
    assert.equal(storage.originalLookupCalls, 0);
  } finally {
    dispose();
  }
});

test('empty-string results are cached distinctly from a miss', async () => {
  const storage = new FakeStorage();
  const seq = storage.request('s1', 'empty');
  storage.result('s1', seq, '');
  const { dispose } = install(storage);
  try {
    assert.equal(await storage.lookup('s1', identity('empty'), storage, undefined, noCurrent), '');
    assert.equal(await storage.lookup('s1', identity('empty'), storage, undefined, noCurrent), '');
    assert.equal(await storage.lookup('s1', identity('absent'), storage, undefined, noCurrent), undefined);
    assert.equal(storage.readCalls.length, 1);
  } finally {
    dispose();
  }
});

test('revision change reads only the appended tail and keeps old results', async () => {
  const storage = new FakeStorage();
  storage.pair('s1', 'one', '一');
  storage.pair('s1', 'two', '二');
  const { dispose } = install(storage);
  try {
    assert.equal(await storage.lookup('s1', identity('one'), storage, undefined, noCurrent), '一');
    assert.equal(storage.readCalls.length, 1);
    const scannedBefore = storage.log('s1').length;

    storage.pair('s1', 'three', '三');
    assert.equal(await storage.lookup('s1', identity('three'), storage, undefined, noCurrent), '三');
    assert.equal(storage.readCalls.length, 2);
    assert.equal(storage.readCalls[1].start, scannedBefore);
    assert.equal(storage.readCalls[1].count, undefined);
    assert.equal(await storage.lookup('s1', identity('one'), storage, undefined, noCurrent), '一');
    assert.equal(storage.readCalls.length, 2);

    const threeSeq = storage.log('s1')[scannedBefore].seq;
    storage.result('s1', threeSeq, '第三个');
    assert.equal(await storage.lookup('s1', identity('three'), storage, undefined, noCurrent), '第三个');
    assert.equal(storage.readCalls.length, 3);
    assert.equal(storage.readCalls[2].start, scannedBefore + 2);
    assert.equal(await storage.lookup('s1', identity('two'), storage, undefined, noCurrent), '二');
    assert.equal(storage.readCalls.length, 3);
  } finally {
    dispose();
  }
});

test('a request-only revision and its later result are read in two increments', async () => {
  const storage = new FakeStorage();
  storage.pair('s1', 'old', '旧');
  const { dispose } = install(storage);
  try {
    assert.equal(await storage.lookup('s1', identity('old'), storage, undefined, noCurrent), '旧');
    const before = storage.log('s1').length;

    const seq = storage.request('s1', 'new');
    assert.equal(await storage.lookup('s1', identity('new'), storage, undefined, noCurrent), undefined);
    assert.equal(storage.readCalls.length, 2);
    assert.deepEqual(storage.readCalls[1], { id: 's1', start: before, count: undefined });

    storage.result('s1', seq, '新');
    assert.equal(await storage.lookup('s1', identity('new'), storage, undefined, noCurrent), '新');
    assert.equal(storage.readCalls.length, 3);
    assert.deepEqual(storage.readCalls[2], { id: 's1', start: before + 1, count: undefined });
    assert.equal(await storage.lookup('s1', identity('old'), storage, undefined, noCurrent), '旧');
    assert.equal(storage.readCalls.length, 3);
  } finally {
    dispose();
  }
});

test('non-translator events and non-ignorable records do not disturb the index', async () => {
  const storage = new FakeStorage();
  storage.request('s1', 'hello');
  storage.append('s1', 'user/message', { text: 'hi' }, undefined);
  storage.result('s1', 0, '你好');
  storage.append('s1', REQUEST, identity('fake'), false);
  storage.append('s1', RESULT, { requestSeq: 3, text: '假' }, false);
  const { dispose } = install(storage);
  try {
    assert.equal(await storage.lookup('s1', identity('hello'), storage, undefined, noCurrent), '你好');
    assert.equal(await storage.lookup('s1', identity('fake'), storage, undefined, noCurrent), undefined);
    assert.equal(storage.readCalls.length, 1);
    assert.equal(storage.originalLookupCalls, 0);
  } finally {
    dispose();
  }
});

test('concurrent lookups on one session share a single cold scan', async () => {
  const storage = new FakeStorage();
  storage.pair('s1', 'a', '甲');
  storage.pair('s1', 'b', '乙');
  storage.pair('s1', 'c', '丙');
  storage.readDelay = 15;
  const { dispose } = install(storage);
  try {
    const values = await Promise.all([
      storage.lookup('s1', identity('a'), storage, undefined, noCurrent),
      storage.lookup('s1', identity('b'), storage, undefined, noCurrent),
      storage.lookup('s1', identity('c'), storage, undefined, noCurrent),
    ]);
    assert.deepEqual(values, ['甲', '乙', '丙']);
    assert.equal(storage.readCalls.length, 1);
    assert.equal(storage.originalLookupCalls, 0);
  } finally {
    storage.readDelay = 0;
    dispose();
  }
});

test('invalid records fall back to the official lookup and canonical error', async () => {
  const storage = new FakeStorage();
  const { dispose } = install(storage);
  try {
    storage.result('s1', 0, 'orphan');
    await assert.rejects(
      storage.lookup('s1', identity('x'), storage, undefined, noCurrent),
      (error) => error instanceof FakeTranslationError && error.code === 'TRANSLATION_STORAGE_ERROR',
    );
    assert.equal(storage.originalLookupCalls, 1);
    assert.equal(storage.readCalls.length, 2);

    // Once our index rejects a log, later lookups go straight to the official path.
    await assert.rejects(
      storage.lookup('s1', identity('x'), storage, undefined, noCurrent),
      FakeTranslationError,
    );
    assert.equal(storage.originalLookupCalls, 2);
    assert.equal(storage.readCalls.length, 3);
  } finally {
    dispose();
  }
});

test('invalid request payloads also degrade to the official validation', async () => {
  const storage = new FakeStorage();
  storage.append('s1', REQUEST, { ...identity('bad'), metadata: [] });
  storage.result('s1', 0, 'bad');
  const { dispose } = install(storage);
  try {
    await assert.rejects(
      storage.lookup('s1', identity('bad'), storage, undefined, noCurrent),
      FakeTranslationError,
    );
    assert.equal(storage.originalLookupCalls, 1);
    assert.equal(storage.readCalls.length, 2);
  } finally {
    dispose();
  }
});

test('a transient read failure leaves no partial index behind', async () => {
  const storage = new FakeStorage();
  storage.pair('s1', 'a', '甲');
  const { dispose } = install(storage);
  try {
    storage.failNextRead = new Error('transient read failure');
    await assert.rejects(
      storage.lookup('s1', identity('a'), storage, undefined, noCurrent),
      /transient read failure/,
    );
    assert.equal(storage.readCalls.length, 1);
    assert.equal(await storage.lookup('s1', identity('a'), storage, undefined, noCurrent), '甲');
    assert.equal(storage.readCalls.length, 2);
    assert.equal(storage.readCalls[1].start, 0);
    assert.equal(storage.originalLookupCalls, 0);
  } finally {
    dispose();
  }
});

test('an aborted call rejects before scanning and does not poison the index', async () => {
  const storage = new FakeStorage();
  storage.pair('s1', 'a', '甲');
  const { dispose } = install(storage);
  try {
    const controller = new AbortController();
    const reason = new Error('stop');
    controller.abort(reason);
    const current = () => controller.signal.throwIfAborted();
    await assert.rejects(
      storage.lookup('s1', identity('a'), storage, controller.signal, current),
      (error) => error === reason,
    );
    assert.equal(storage.statCalls, 0);
    assert.equal(storage.readCalls.length, 0);
    assert.equal(await storage.lookup('s1', identity('a'), storage, undefined, noCurrent), '甲');
    assert.equal(storage.readCalls.length, 1);
  } finally {
    dispose();
  }
});

test('dispose restores the prototype lookup and a pre-existing own method', async () => {
  const plain = new FakeStorage();
  const originalProto = plain.lookup;
  const first = install(plain);
  assert.notEqual(plain.lookup, originalProto);
  assert.equal(Object.hasOwn(plain, 'lookup'), true);
  first.dispose();
  assert.equal(Object.hasOwn(plain, 'lookup'), false);
  assert.equal(plain.lookup, originalProto);

  const withOwn = new FakeStorage();
  const existing = async function existingLookup() {
    return 'existing';
  };
  Object.defineProperty(withOwn, 'lookup', {
    value: existing,
    writable: true,
    configurable: true,
    enumerable: false,
  });
  const second = install(withOwn);
  assert.notEqual(withOwn.lookup, existing);
  second.dispose();
  assert.equal(withOwn.lookup, existing);
});

test('dispose never overwrites a lookup replaced by someone else', () => {
  const storage = new FakeStorage();
  const { dispose } = install(storage);
  const replacement = async function replacementLookup() {
    return 'replacement';
  };
  storage.lookup = replacement;
  dispose();
  assert.equal(storage.lookup, replacement);
});

test('incompatible or missing translator services are left alone', () => {
  const missing = install(new FakeStorage(), { hasTranslator: false });
  missing.dispose();

  const storage = { lookup: async () => 'original', read: 'not-a-function' };
  const original = storage.lookup;
  const incompatible = install(storage);
  assert.equal(storage.lookup, original);
  incompatible.dispose();

  const frozen = new FakeStorage();
  Object.defineProperty(frozen, 'lookup', {
    value: frozen.lookup,
    writable: false,
    configurable: false,
  });
  const originalFrozen = frozen.lookup;
  assert.doesNotThrow(() => install(frozen));
  assert.equal(frozen.lookup, originalFrozen);
});

test('the in-memory index is capped and evicts the least recently used session', async () => {
  const storage = new FakeStorage();
  for (let index = 0; index < 9; index += 1) storage.pair(`s${index}`, 'a', `甲${index}`);
  const { dispose } = install(storage);
  try {
    for (let index = 0; index < 8; index += 1) {
      assert.equal(
        await storage.lookup(`s${index}`, identity('a'), storage, undefined, noCurrent),
        `甲${index}`,
      );
    }
    // Touch s0 so s1 becomes the least recently used entry.
    await storage.lookup('s0', identity('a'), storage, undefined, noCurrent);
    assert.equal(await storage.lookup('s8', identity('a'), storage, undefined, noCurrent), '甲8');

    await storage.lookup('s0', identity('a'), storage, undefined, noCurrent);
    assert.equal(readsFor(storage, 's0'), 1);
    await storage.lookup('s1', identity('a'), storage, undefined, noCurrent);
    assert.equal(readsFor(storage, 's1'), 2);
    assert.equal(storage.readCalls.at(-1).start, 0);
  } finally {
    dispose();
  }
});
