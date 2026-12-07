import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const repository = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..'
);
const git = (...args) =>
  execFileSync('git', ['-C', repository, ...args], { encoding: 'utf8' }).trim();
const before = git('rev-parse', '--verify', '153856b^{commit}');
const after = git('rev-parse', '--verify', 'a0b25ec^{commit}');
const legacy = git('show', `${before}:src/main.js`);
const start = legacy.indexOf('async function findSharedMatchIds(');
const end = legacy.indexOf('function formatMatch(', start);
assert.ok(start >= 0 && end > start, 'Expected baseline search functions');
const batchSize = Number(legacy.match(/const batchSize = (\d+);/)[1]);
const context = {};
vm.runInNewContext(
  `const batchSize=${batchSize}; const setMessage=()=>{}; ${legacy.slice(start, end)}; globalThis.find=findSharedMatchIds;`,
  context
);
const searchSource = git('show', `${after}:src/search.js`);
const { scanMatches } = await import(
  `data:text/javascript;base64,${Buffer.from(searchSource).toString('base64')}`
);

const match = (id) => ({
  metadata: { matchId: id, participants: ['first', 'second'] },
  info: {
    queueId: 420,
    gameVersion: '16.24.1',
    gameCreation: 1_700_000_000_000,
    gameDuration: 1800,
    gameMode: 'CLASSIC',
    participants: [
      {
        puuid: 'first',
        riotIdGameName: 'Alice',
        riotIdTagline: 'EUW',
        championName: 'Ahri',
        teamId: 100,
        win: true,
        kills: 4,
        deaths: 2,
        assists: 8
      },
      {
        puuid: 'second',
        riotIdGameName: 'Bob',
        riotIdTagline: 'EUW',
        championName: 'Lux',
        teamId: 100,
        win: true,
        kills: 2,
        deaths: 3,
        assists: 12
      }
    ]
  }
});

function clientFor(sharedIndex) {
  const histories = {
    first: Array.from({ length: 1000 }, (_, index) => `EUW1_${index + 1}`),
    second: Array.from({ length: 1000 }, (_, index) => `EUW1_${index + 1001}`)
  };
  if (sharedIndex !== null)
    histories.second[sharedIndex] = histories.first[sharedIndex];
  const state = {
    historyRequests: 0,
    detailRequests: 0,
    beforeFirstResult: null,
    resultIds: []
  };
  return {
    state,
    client: {
      matchIds: async (player, offset) => {
        state.historyRequests++;
        return histories[player].slice(offset, offset + 100);
      },
      match: async (id) => {
        state.detailRequests++;
        return match(id);
      }
    },
    record(game) {
      state.beforeFirstResult ??= state.historyRequests + state.detailRequests;
      state.resultIds.push(game.metadata.matchId);
    }
  };
}

const cases = [];
for (const [name, sharedIndex] of [
  ['shared-first-page', 0],
  ['shared-last-page', 999],
  ['no-shared-games', null]
]) {
  const old = clientFor(sharedIndex);
  const ids = await context.find(old.client, 'first', 'second');
  for (const id of ids) old.record(await old.client.match(id));
  const current = clientFor(sharedIndex);
  await scanMatches(current.client, 'first', 'second', {
    onMatch: (game) => current.record(game)
  });
  assert.deepEqual(current.state.resultIds, old.state.resultIds);
  assert.equal(current.state.historyRequests, old.state.historyRequests);
  assert.equal(current.state.detailRequests, old.state.detailRequests);
  cases.push({
    name,
    historyEntries: 2000,
    before: old.state,
    after: current.state
  });
}

const originalFetch = globalThis.fetch;
const originalCaches = globalThis.caches;
let upstreamMatchRequests = 0;
try {
  const cached = new Map();
  globalThis.caches = {
    default: {
      match: async (request) => cached.get(request.url)?.clone(),
      put: async (request, response) =>
        cached.set(request.url, response.clone())
    }
  };
  globalThis.fetch = async (input) => {
    assert.ok(
      String(input).includes('api.riotgames.com/lol/match/v5/matches/')
    );
    upstreamMatchRequests++;
    return Response.json(match('EUW1_1'));
  };
  const workerSource = git('show', `${after}:worker/index.js`);
  const { default: worker } = await import(
    `data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}`
  );
  for (let index = 0; index < 10; index++) {
    const response = await worker.fetch(
      new Request('https://example.test/api/match', {
        method: 'POST',
        body: JSON.stringify({ region: 'europe', matchId: 'EUW1_1' })
      }),
      { RIOT_API_KEY: 'benchmark' }
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).metadata.matchId, 'EUW1_1');
  }
  assert.equal(upstreamMatchRequests, 1);
} finally {
  globalThis.fetch = originalFetch;
  globalThis.caches = originalCaches;
}

const report = {
  commits: { before, after },
  currentSearchMatchesMeasuredSource:
    git('rev-parse', 'HEAD:src/search.js') ===
    git('rev-parse', `${after}:src/search.js`),
  currentWorkerMatchesMeasuredSource:
    git('rev-parse', 'HEAD:worker/index.js') ===
    git('rev-parse', `${after}:worker/index.js`),
  method:
    'Deterministic API fixtures; 1,000 IDs per player; one shared match or none. Account resolution, network timing, rate-limit delays, and DOM rendering are excluded.',
  cases,
  warmCache: {
    sequentialRequestsForOneMatch: 10,
    upstreamMatchRequests,
    note: 'In-memory implementation of Cache API match/put; no eviction or expiry during the run.'
  }
};
assert.ok(
  report.currentSearchMatchesMeasuredSource &&
    report.currentWorkerMatchesMeasuredSource
);
const output = path.join(repository, 'tests/artifacts/request-counts.json');
mkdirSync(path.dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
