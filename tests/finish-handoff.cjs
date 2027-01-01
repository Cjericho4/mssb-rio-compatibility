'use strict';

// node --test does not discover this path by default; run: node --test tests/finish-handoff.cjs

const assert = require('node:assert/strict');
const { getEventListeners, once } = require('node:events');
const { mock, test } = require('node:test');
const { setImmediate: nextTurn } = require('node:timers/promises');

const { handoff } = require('../tools/finish_handoff.cjs');

const GAME = Object.freeze({ status: 'VERIFIED', away: 3, home: 5, player: 'PRIVATE' });
const MATCH = Object.freeze({ status: 'VERIFIED', score: Object.freeze([3, 5]) });
const INCOMPLETE = { status: 'INCOMPLETE' };
const REJECTED = { status: 'REJECTED' };

// Fills in defaults and checks, on every path, that play and cleanup were each called once.
async function run({ play = async () => GAME, cleanup = async () => {}, ...rest } = {}) {
  const spies = { play: mock.fn(play), cleanup: mock.fn(cleanup) };
  try {
    return await handoff({ ...rest, ...spies });
  } finally {
    assert.equal(spies.play.mock.callCount(), 1);
    assert.equal(spies.cleanup.mock.callCount(), 1);
  }
}

// A reader settled by the test; `started` resolves to the signal the reader was given.
function manualReader() {
  const started = Promise.withResolvers();
  const report = Promise.withResolvers();
  const readBoard = (signal) => {
    started.resolve(signal);
    return report.promise;
  };
  return { readBoard, started: started.promise, resolve: report.resolve, reject: report.reject };
}

test('play, the board read and cleanup run strictly in sequence', async () => {
  const log = [];
  // Yielding a full event-loop turn makes any missing await show up as interleaving.
  const step = (name, value) => async () => {
    log.push(`${name} started`);
    await nextTurn();
    log.push(`${name} finished`);
    return value;
  };

  const result = await run({
    play: step('play', GAME),
    readBoard: step('read', MATCH),
    cleanup: step('cleanup'),
  });

  assert.deepEqual(log, [
    'play started',
    'play finished',
    'read started',
    'read finished',
    'cleanup started',
    'cleanup finished',
  ]);
  assert.equal(result.game, GAME);
  assert.deepEqual(result, { game: GAME, board: { status: 'VERIFIED', score: [3, 5] } });
});

test('the board is null when no check was requested', async () => {
  assert.deepEqual(await run(), { game: GAME, board: null });
});

test('a game that is not VERIFIED never starts the reader', async (t) => {
  const readBoard = t.mock.fn(async () => MATCH);
  for (const status of ['INCOMPLETE', 'STOPPED']) {
    const game = Object.freeze({ ...GAME, status });
    const result = await run({ play: async () => game, readBoard });
    assert.equal(result.game, game);
    assert.deepEqual(result.board, INCOMPLETE);
  }
  assert.equal(readBoard.mock.callCount(), 0);
});

test('play and cleanup failures reach the caller, even together', async (t) => {
  const playError = new Error('play failed');
  const cleanupError = new Error('cleanup failed');
  const play = async () => {
    throw playError;
  };
  const cleanup = async () => {
    throw cleanupError;
  };
  const readBoard = t.mock.fn(async () => MATCH);

  await assert.rejects(run({ play, readBoard }), (error) => error === playError);
  assert.equal(readBoard.mock.callCount(), 0);

  await assert.rejects(run({ cleanup, readBoard }), (error) => error === cleanupError);

  await assert.rejects(run({ play, cleanup }), (error) => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors, [playError, cleanupError]);
    return true;
  });
});

test('identifying fields never reach the board', async () => {
  const secrets = { player: 'PRIVATE', path: '/home/PRIVATE/report' };
  const report = { ...MATCH, ...secrets, score: Object.assign([3, 5], secrets) };
  const failingReader = async () => {
    throw Object.assign(new Error('PRIVATE'), secrets);
  };
  const outcomes = [
    [async () => report, { status: 'VERIFIED', score: [3, 5] }],
    [async () => ({ ...report, score: [5, 3] }), REJECTED],
    [async () => ({ ...report, status: 'INCOMPLETE' }), INCOMPLETE],
    [failingReader, INCOMPLETE],
  ];
  for (const [readBoard, expected] of outcomes) {
    // Strict equality fails on any extra field, including one attached to the score array.
    assert.deepEqual((await run({ readBoard })).board, expected);
  }
});

test('a reader that saw nothing is INCOMPLETE, not a contradiction', async () => {
  for (const report of [undefined, null, { status: 'INCOMPLETE' }]) {
    assert.deepEqual((await run({ readBoard: async () => report })).board, INCOMPLETE);
  }
});

test('anything but an exact, well-formed match is REJECTED', async () => {
  const verified = (score) => ({ status: 'VERIFIED', score });
  const reports = {
    'wrong score': verified([3, 4]),
    'swapped sides': verified([5, 3]),
    'numeric strings': verified(['3', '5']),
    'missing side': verified([3]),
    'extra entry': verified([3, 5, 0]),
    'array-like score': verified({ 0: 3, 1: 5, length: 2 }),
    'named sides': verified({ away: 3, home: 5 }),
    'no score': verified(undefined),
    'no status': { score: [3, 5] },
    'unknown status': { status: 'verified', score: [3, 5] },
    'reader rejection': { status: 'REJECTED', score: [3, 5] },
    'bare string': 'VERIFIED',
    'bare array': [3, 5],
  };
  for (const [name, report] of Object.entries(reports)) {
    assert.deepEqual((await run({ readBoard: async () => report })).board, REJECTED, name);
  }
});

test('runs must be nonnegative safe integers even when both sides agree', async () => {
  const check = async (away) => {
    const play = async () => Object.freeze({ ...GAME, away });
    const readBoard = async () => ({ status: 'VERIFIED', score: [away, 5] });
    return (await run({ play, readBoard })).board;
  };

  assert.deepEqual(await check(0), { status: 'VERIFIED', score: [0, 5] });
  for (const away of [-1, 1.5, NaN, Infinity, 2 ** 53, '3', null, undefined]) {
    assert.deepEqual(await check(away), REJECTED, String(away));
  }
});

test('a hung reader is aborted at the deadline and may fail late', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const unhandled = t.mock.fn();
  process.on('unhandledRejection', unhandled);
  t.after(() => process.off('unhandledRejection', unhandled));

  const reader = manualReader();
  const done = run({ readBoard: reader.readBoard });
  const readerSignal = await reader.started;

  t.mock.timers.tick(11_999);
  assert.equal(readerSignal.aborted, false);
  t.mock.timers.tick(1);
  assert.equal(readerSignal.aborted, true);
  assert.deepEqual((await done).board, INCOMPLETE);

  reader.reject(new Error('PRIVATE'));
  await nextTurn(); // An unhandled rejection would be reported before this resumes.
  assert.equal(unhandled.mock.callCount(), 0);
});

test('a report made only after the deadline cannot verify the board', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const reader = manualReader();
  const done = run({ readBoard: reader.readBoard, timeoutMs: 50 });
  const readerSignal = await reader.started;

  readerSignal.addEventListener('abort', () => reader.resolve(MATCH));
  t.mock.timers.tick(50);
  assert.deepEqual((await done).board, INCOMPLETE);
});

test('an external abort ends the read but keeps the game result', async () => {
  const external = new AbortController();
  const reader = manualReader();
  const done = run({ readBoard: reader.readBoard, signal: external.signal });
  const readerSignal = await reader.started;

  external.abort();
  assert.equal(readerSignal.aborted, true);

  const result = await done;
  assert.equal(result.game, GAME);
  assert.deepEqual(result.board, INCOMPLETE);
  assert.equal(getEventListeners(external.signal, 'abort').length, 0);
});

test('play finishes its own cancellation before cleanup starts', async (t) => {
  const external = new AbortController();
  const stoppedGame = Object.freeze({ ...GAME, status: 'STOPPED' });
  const readBoard = t.mock.fn(async () => MATCH);
  const log = [];

  const done = run({
    signal: external.signal,
    readBoard,
    play: async () => {
      await once(external.signal, 'abort');
      await nextTurn();
      log.push('play wound down');
      return stoppedGame;
    },
    cleanup: async () => {
      log.push('cleanup');
    },
  });
  await nextTurn(); // Let play start listening.
  external.abort();

  const result = await done;
  assert.equal(result.game, stoppedGame);
  assert.deepEqual(result.board, INCOMPLETE);
  assert.deepEqual(log, ['play wound down', 'cleanup']);
  assert.equal(readBoard.mock.callCount(), 0);
});

test('a signal that aborted before the read keeps the reader from starting', async (t) => {
  const readBoard = t.mock.fn(async () => MATCH);
  const result = await run({ readBoard, signal: AbortSignal.abort() });
  assert.equal(result.game, GAME);
  assert.deepEqual(result.board, INCOMPLETE);
  assert.equal(readBoard.mock.callCount(), 0);
});

test('a settled read leaves no timer or signal listener behind', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const external = new AbortController();
  const succeed = async () => MATCH;
  const fail = async () => {
    throw new Error('unreadable');
  };

  for (const read of [succeed, fail]) {
    let readerSignal;
    await run({
      signal: external.signal,
      readBoard: async (signal) => {
        readerSignal = signal;
        return read();
      },
    });
    assert.equal(getEventListeners(external.signal, 'abort').length, 0);
    t.mock.timers.tick(12_000); // A leftover timer would abort the reader here.
    assert.equal(readerSignal.aborted, false);
  }
});
