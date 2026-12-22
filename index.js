/**
 * Host half of ReasoningLens (translation infrastructure itself is owned by the
 * official cot-translation bundle).
 *
 * The official translator rebuilds its translation index by scanning the whole
 * Session log on every cache lookup. Instead of patching that package on disk,
 * this plugin wraps the live `translator.storage.lookup` at runtime: it keeps a
 * per-session index in memory, uses the persistence revision to skip unchanged
 * logs, and reads only the appended tail through the storage's own
 * `read(offset)` contract. The upstream files and profile are left untouched.
 *
 * The wrapper relies only on the runtime shapes of the installed translator
 * (`translator.storage.lookup/read`, `persistence.stat/identity`). If the
 * service is missing or a record cannot be indexed, it leaves the official
 * lookup in charge; an unexpected shape therefore degrades to the original
 * (slower) path rather than breaking translation.
 */

const REQUEST_TYPE = 'plugin:translator/request';
const RESULT_TYPE = 'plugin:translator/result';
const MAX_INDEXED_SESSIONS = 8;
const WRAPPED = Symbol.for('dsh-plugin-reasoninglens.incrementalLookup.v1');

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function identityKey(identity) {
  return JSON.stringify([
    identity.provider,
    identity.text,
    identity.sourceLanguage,
    identity.targetLanguage,
    identity.recipe,
  ]);
}

/** Validate and key a stored translator request exactly like the official storage does. */
function requestKey(value) {
  if (
    !isObject(value)
    || !['provider', 'text', 'sourceLanguage', 'targetLanguage', 'recipe'].every(
      (key) => typeof value[key] === 'string',
    )
    || (value.metadata !== undefined && !isObject(value.metadata))
  ) {
    throw new Error('invalid translator request record');
  }
  return identityKey(value);
}

function samePersistence(state, persistence) {
  if (state.persistence === persistence) return true;
  const left = state.persistenceIdentity;
  const right = persistence && persistence.identity;
  return left !== undefined && right !== undefined && left === right;
}

/**
 * Fold new events into request/result additions without mutating the live
 * index. Throws when a stored record violates the official contract; the
 * caller then discards its index and delegates to the official lookup.
 */
function collectAdditions(events, previousRequests) {
  const requests = new Map();
  const results = new Map();
  for (const event of events) {
    if (!isObject(event) || event.ignorable !== true) continue;
    if (event.type === REQUEST_TYPE) {
      requests.set(event.seq, requestKey(event.data));
      continue;
    }
    if (event.type !== RESULT_TYPE) continue;
    const data = event.data;
    if (
      !isObject(data)
      || typeof data.requestSeq !== 'number'
      || !Number.isSafeInteger(data.requestSeq)
      || data.requestSeq < 0
      || Object.is(data.requestSeq, -0)
      || typeof data.text !== 'string'
    ) {
      throw new Error('invalid translator result record');
    }
    const key = requests.has(data.requestSeq)
      ? requests.get(data.requestSeq)
      : previousRequests.get(data.requestSeq);
    if (key === undefined) throw new Error('translator result references an unknown request');
    results.set(key, data.text);
  }
  return { requests, results };
}

function createLookup(storage, originalLookup) {
  const states = new Map();
  let disposed = false;

  function stateFor(id, persistence) {
    let state = states.get(id);
    if (state !== undefined && samePersistence(state, persistence)) {
      states.delete(id);
      states.set(id, state);
      return state;
    }
    state = {
      persistence,
      persistenceIdentity: persistence && persistence.identity,
      tail: Promise.resolve(),
      index: null,
      bypassed: false,
    };
    states.set(id, state);
    while (states.size > MAX_INDEXED_SESSIONS) {
      const oldest = states.keys().next().value;
      if (oldest === id) break;
      states.delete(oldest);
    }
    return state;
  }

  /** Serialize index updates per session; the tail always settles successfully. */
  function enqueue(state, task) {
    const result = state.tail.then(task, task);
    state.tail = result.then(() => {}, () => {});
    return result;
  }

  async function lookup(id, identity, persistence, signal, current) {
    const callOriginal = () => originalLookup.call(storage, id, identity, persistence, signal, current);
    if (disposed) return callOriginal();
    const check = () => {
      if (typeof current === 'function') current();
    };
    check();
    const state = stateFor(id, persistence);
    if (state.bypassed) return callOriginal();

    const outcome = await enqueue(state, async () => {
      if (state.bypassed) return { fallback: true };
      check();
      const snapshot = await persistence.stat(id, { signal });
      check();
      if (snapshot === undefined) return { fallback: true };

      let index = state.index;
      if (
        index !== null
        && snapshot.revision !== undefined
        && index.revision === snapshot.revision
      ) {
        return { value: index.results.get(identityKey(identity)) };
      }

      const events = await storage.read(
        id,
        persistence,
        signal,
        current,
        index === null ? 0 : index.scanned,
      );
      check();

      let additions;
      try {
        additions = collectAdditions(events, index === null ? new Map() : index.requests);
      } catch (_error) {
        // The official lookup owns validation errors; stop maintaining an index
        // for this session so every lookup goes straight to the original path.
        state.index = null;
        state.bypassed = true;
        return { fallback: true };
      }

      if (index === null) {
        index = {
          revision: snapshot.revision,
          scanned: events.length,
          requests: additions.requests,
          results: additions.results,
        };
        state.index = index;
      } else {
        for (const [seq, key] of additions.requests) index.requests.set(seq, key);
        for (const [key, text] of additions.results) index.results.set(key, text);
        index.scanned += events.length;
        index.revision = snapshot.revision;
      }
      return { value: index.results.get(identityKey(identity)) };
    });

    if (outcome.fallback) return callOriginal();
    return outcome.value;
  }

  return {
    lookup,
    dispose() {
      disposed = true;
    },
  };
}

export function apply(ctx) {
  ctx.inject(['translator'], (child) => {
    let translator;
    let storage;
    try {
      translator = child.translator;
      storage = translator && translator.storage;
    } catch (_error) {
      return undefined;
    }
    if (!storage || typeof storage.lookup !== 'function' || typeof storage.read !== 'function') {
      return undefined;
    }

    try {
      const originalLookup = storage.lookup;
      if (originalLookup[WRAPPED] === true) return undefined;
      const previousDescriptor = Object.getOwnPropertyDescriptor(storage, 'lookup');
      const { lookup: wrappedLookup, dispose } = createLookup(storage, originalLookup);
      Object.defineProperty(wrappedLookup, WRAPPED, { value: true });
      Object.defineProperty(storage, 'lookup', {
        value: wrappedLookup,
        writable: true,
        configurable: true,
        enumerable: previousDescriptor ? previousDescriptor.enumerable : false,
      });

      return () => {
        dispose();
        const current = Object.getOwnPropertyDescriptor(storage, 'lookup');
        if (!current || current.value !== wrappedLookup) return;
        if (previousDescriptor === undefined) delete storage.lookup;
        else Object.defineProperty(storage, 'lookup', previousDescriptor);
      };
    } catch (_error) {
      // A frozen or otherwise unexpected storage simply keeps the official path.
      return undefined;
    }
  });
}
