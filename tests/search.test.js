import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createClient,
  getMatchUrl,
  parseRiotId,
  scanMatches
} from '../src/search.js';

test('match links map platform IDs to the destination region names', () => {
  for (const [platform, region] of [
    ['LA1', 'lan'],
    ['LA2', 'las'],
    ['EUN1', 'eune'],
    ['OC1', 'oce']
  ]) {
    assert.equal(
      getMatchUrl(`${platform}_123`),
      `https://www.leagueofgraphs.com/match/${region}/123`
    );
  }
  assert.equal(getMatchUrl('UNKNOWN_123'), '');
  assert.equal(getMatchUrl('EUW1_123/other'), '');
});

const match = (id) => ({
  metadata: { matchId: id },
  info: { participants: [{ puuid: 'a' }, { puuid: 'b' }] }
});

test('Riot IDs reject whitespace-only parts', () => {
  assert.deepEqual(parseRiotId(' Alice # EUW '), {
    gameName: 'Alice',
    tagLine: 'EUW'
  });
  for (const value of ['  #EUW', 'Alice#  ', 'Alice#EUW#extra'])
    assert.throws(() => parseRiotId(value));
});

test('streams a shared game before fetching subsequent pages and deduplicates it', async () => {
  const events = [];
  const full = Array.from({ length: 100 }, (_, i) => `EUW1_${i}`);
  const client = {
    matchIds: async (player, start, month) => {
      events.push(`${player}:${start}`);
      assert.equal(month, '2026-11');
      return start === 0 ? full : ['EUW1_0'];
    },
    match: async (id) => match(id)
  };
  const found = [];
  await scanMatches(client, 'a', 'b', {
    month: '2026-11',
    onMatch: (game) => {
      found.push(game);
      events.push('result');
    }
  });
  assert.equal(found.length, 100);
  assert.ok(events.indexOf('result') < events.indexOf('a:100'));
});

test('stops a repeated full history page instead of scanning forever', async () => {
  const full = Array.from({ length: 100 }, (_, i) => `EUW1_${i}`);
  let calls = 0;
  await scanMatches(
    {
      matchIds: async () => {
        calls++;
        return full;
      },
      match: async (id) => match(id)
    },
    'a',
    'b'
  );
  assert.equal(calls, 4);
});

test('cancellation prevents late responses from rendering and rejects duplicate players', async () => {
  const controller = new AbortController();
  let rendered = false;
  const client = {
    matchIds: async () => ['EUW1_1'],
    match: async () => {
      controller.abort();
      return match('EUW1_1');
    }
  };
  await assert.rejects(
    scanMatches(client, 'a', 'b', {
      signal: controller.signal,
      onMatch: () => {
        rendered = true;
      }
    }),
    { name: 'AbortError' }
  );
  assert.equal(rendered, false);
  await assert.rejects(scanMatches(client, 'a', 'a'), /different players/);
});

test('rate-limit waits can be cancelled', async () => {
  const controller = new AbortController();
  const client = createClient('europe', {
    signal: controller.signal,
    spacing: 0,
    fetcher: async () =>
      new Response(JSON.stringify({ retryAfter: 120 }), { status: 429 }),
    onStatus: () => controller.abort()
  });
  await assert.rejects(client.account({}), { name: 'AbortError' });
});

test('rejects HTML success responses with a useful error', async () => {
  const client = createClient('europe', {
    spacing: 0,
    fetcher: async () => new Response('<html>Not an API</html>')
  });
  await assert.rejects(client.account({}), /unreadable response/);
});
