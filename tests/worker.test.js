import assert from 'node:assert/strict';
import test from 'node:test';

import worker, {
  monthBounds,
  normalizeMatch,
  validateRiotId,
  validateStart
} from '../worker/index.js';

test('accepts a complete Riot ID', () => {
  assert.deepEqual(
    validateRiotId({ gameName: '  Wrenchfry ', tagLine: ' ZA1 ' }),
    {
      gameName: 'Wrenchfry',
      tagLine: 'ZA1'
    }
  );
});

test('rejects incomplete Riot IDs and invalid history offsets', () => {
  assert.throws(
    () => validateRiotId({ gameName: 'Wrenchfry' }),
    (error) => error instanceof Response && error.status === 400
  );
  assert.throws(
    () => validateStart(-1),
    (error) => error instanceof Response && error.status === 400
  );
});

test('normalizes a Riot match response to the data used by the client', () => {
  const match = normalizeMatch({
    metadata: {
      matchId: 'NA1_123',
      participants: ['first-puuid', 'second-puuid']
    },
    info: {
      queueId: 420,
      gameCreation: 1_700_000_000_000,
      gameDuration: 1500,
      gameMode: 'CLASSIC',
      gameVersion: '16.23.123.456',
      participants: [
        {
          puuid: 'first-puuid',
          riotIdGameName: 'First',
          riotIdTagline: 'NA1',
          summonerName: 'First',
          championName: 'Ahri',
          teamId: 100,
          win: true,
          kills: 8,
          deaths: 2,
          assists: 10,
          unnecessaryRiotField: 'not exposed'
        }
      ]
    }
  });

  assert.equal(match.metadata.matchId, 'NA1_123');
  assert.equal(match.info.gameVersion, '16.23.123.456');
  assert.equal(match.info.participants[0].championName, 'Ahri');
  assert.equal('unnecessaryRiotField' in match.info.participants[0], false);
});

test('month bounds use UTC and reject invalid dates', () => {
  assert.equal(
    monthBounds('2026-11'),
    `&startTime=${Date.UTC(2026, 10, 1) / 1000}&endTime=${Date.UTC(2026, 11, 1) / 1000}`
  );
  assert.equal(monthBounds(''), '');
  assert.throws(
    () => monthBounds('2026-13'),
    (error) => error.status === 400
  );
  assert.throws(
    () => validateRiotId({ gameName: {}, tagLine: 12 }),
    (error) => error.status === 400
  );
});

test('malformed API bodies are client errors, not server failures', async () => {
  const response = await worker.fetch(
    new Request('https://example.com/api/account', {
      method: 'POST',
      body: 'null'
    }),
    { RIOT_API_KEY: 'test' }
  );
  assert.equal(response.status, 400);
});

test('SEA accounts use Asia routing and credential failures are recoverable service errors', async (t) => {
  let url;
  t.mock.method(globalThis, 'fetch', async (input) => {
    url = String(input);
    return new Response('Forbidden', { status: 403 });
  });
  const response = await worker.fetch(
    new Request('https://example.com/api/account', {
      method: 'POST',
      body: JSON.stringify({
        region: 'sea',
        account: { gameName: 'First', tagLine: 'SG' }
      })
    }),
    { RIOT_API_KEY: 'test' }
  );
  assert.ok(url.startsWith('https://asia.api.riotgames.com/riot/account/'));
  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /credentials/);
});

test('missing credentials and unknown API routes return JSON', async () => {
  const unavailable = await worker.fetch(
    new Request('https://example.com/api/account', { method: 'POST' }),
    {}
  );
  assert.equal(unavailable.status, 503);
  const missing = await worker.fetch(
    new Request('https://example.com/api/missing'),
    {}
  );
  assert.equal(missing.status, 404);
});

test('match caching uses the updated schema and cache failures do not hide valid games', async (t) => {
  const originalCaches = globalThis.caches;
  t.after(() => {
    globalThis.caches = originalCaches;
  });
  const requestedKeys = [];
  globalThis.caches = {
    default: {
      match: async (request) => {
        requestedKeys.push(request.url);
        return null;
      },
      put: async () => {
        throw new Error('Cache unavailable');
      }
    }
  };
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      metadata: { matchId: 'EUW1_123', participants: [] },
      info: { gameVersion: '16.23.123', participants: [] }
    })
  );
  const response = await worker.fetch(
    new Request('https://example.com/api/match', {
      method: 'POST',
      body: JSON.stringify({ region: 'europe', matchId: 'EUW1_123' })
    }),
    { RIOT_API_KEY: 'test' }
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).info.gameVersion, '16.23.123');
  assert.ok(requestedKeys[0].includes('/v2/matches/'));
});
