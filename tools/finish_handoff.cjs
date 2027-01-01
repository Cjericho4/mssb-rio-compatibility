'use strict';

const isRunCount = (n) => Number.isSafeInteger(n) && n >= 0;

function judge(report, game) {
  const { status, score } = report ?? { status: 'INCOMPLETE' };
  if (status === 'INCOMPLETE') return { status: 'INCOMPLETE' };

  const [away, home] = Array.isArray(score) && score.length === 2 ? score : [];
  const confirmed =
    status === 'VERIFIED' &&
    isRunCount(away) &&
    isRunCount(home) &&
    away === game.away &&
    home === game.home;
  return confirmed ? { status: 'VERIFIED', score: [away, home] } : { status: 'REJECTED' };
}

async function checkBoard({ readBoard, game, signal, timeoutMs }) {
  if (game?.status !== 'VERIFIED' || signal?.aborted) return { status: 'INCOMPLETE' };

  const reader = new AbortController();
  const stopped = Promise.withResolvers();
  const stop = () => {
    stopped.resolve(); // Before the abort, so a report made in answer to it comes too late.
    reader.abort();
  };

  signal?.addEventListener('abort', stop);
  const timer = setTimeout(stop, timeoutMs);
  try {
    return judge(await Promise.race([stopped.promise, readBoard(reader.signal)]), game);
  } catch {
    return { status: 'INCOMPLETE' };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

async function handoff({ play, readBoard, cleanup, signal, timeoutMs = 12_000 }) {
  let result;
  try {
    const game = await play();
    const board = readBoard ? await checkBoard({ readBoard, game, signal, timeoutMs }) : null;
    result = { game, board };
  } catch (playError) {
    try {
      await cleanup();
    } catch (cleanupError) {
      throw new AggregateError([playError, cleanupError], 'play and cleanup both failed');
    }
    throw playError;
  }
  await cleanup();
  return result;
}

module.exports = { handoff };
