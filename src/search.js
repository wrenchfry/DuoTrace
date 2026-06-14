const pageSize = 100;
const maxPages = 100;

export function getMatchUrl(id) {
  const match = /^([A-Z0-9]+)_(\d+)$/.exec(id);
  if (!match) return '';
  const region = {
    BR1: 'br',
    EUN1: 'eune',
    EUW1: 'euw',
    JP1: 'jp',
    KR: 'kr',
    LA1: 'lan',
    LA2: 'las',
    ME1: 'me',
    NA1: 'na',
    OC1: 'oce',
    RU: 'ru',
    SG2: 'sg',
    TR1: 'tr',
    TW2: 'tw',
    VN2: 'vn'
  }[match[1]];
  return region
    ? `https://www.leagueofgraphs.com/match/${region}/${match[2]}`
    : '';
}

export function parseRiotId(value) {
  const parts = value.split('#').map((part) => part.trim());
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Enter both Riot IDs as GameName#TAG.');
  }
  return { gameName: parts[0], tagLine: parts[1] };
}

export function wait(ms, signal) {
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}

export function createClient(
  region,
  {
    signal,
    onStatus = () => {},
    spacing = 1300,
    fetcher = fetch,
    base = ''
  } = {}
) {
  let nextRequestAt = 0;
  const request = async (path, body) => {
    for (let attempt = 0; attempt < 4; attempt++) {
      await wait(Math.max(0, nextRequestAt - Date.now()), signal);
      nextRequestAt = Date.now() + spacing;
      const response = await fetcher(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, region }),
        signal: AbortSignal.any([
          ...(signal ? [signal] : []),
          AbortSignal.timeout(30000)
        ])
      });
      const detail = await response.json().catch(() => null);
      if (response.status === 429 && attempt < 3) {
        const seconds = Number(
          response.headers.get('retry-after') || detail?.retryAfter
        );
        const delay =
          Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 120;
        onStatus(
          `Riot is limiting requests. Retrying in ${delay} seconds. You can stop the search.`
        );
        nextRequestAt = Date.now() + delay * 1000;
        continue;
      }
      if (!response.ok)
        throw new Error(
          detail?.message ||
            `Search failed (${response.status}). Please try again.`
        );
      if (!detail)
        throw new Error(
          'The search service returned an unreadable response. Please try again.'
        );
      return detail;
    }
  };
  return {
    account: (account) => request('/api/account', { account }),
    matchIds: (puuid, start, month) =>
      request('/api/match-ids', { puuid, start, month }),
    match: (matchId) => request('/api/match', { matchId })
  };
}

// Read both histories a page at a time so shared games appear before the scan ends.
export async function scanMatches(
  client,
  first,
  second,
  { signal, month = '', onProgress = () => {}, onMatch = () => {} } = {}
) {
  if (first === second) throw new Error('Choose two different players.');
  const histories = [new Set(), new Set()];
  const players = [first, second];
  const done = [false, false];
  const loaded = new Set();
  for (let page = 0; page < maxPages; page++) {
    for (let player = 0; player < 2; player++) {
      signal?.throwIfAborted();
      if (done[player]) continue;
      onProgress(
        `Reading player ${player + 1}'s history, page ${page + 1}. ${loaded.size} shared games found.`
      );
      const ids = await client.matchIds(
        players[player],
        page * pageSize,
        month
      );
      if (!Array.isArray(ids))
        throw new Error(
          'Riot returned an unreadable match history. Please try again.'
        );
      const previousSize = histories[player].size;
      for (const id of ids) histories[player].add(id);
      done[player] =
        ids.length < pageSize || histories[player].size === previousSize;
      for (const id of ids) {
        if (!histories[1 - player].has(id) || loaded.has(id)) continue;
        signal?.throwIfAborted();
        onProgress(`Loading shared game ${loaded.size + 1}.`);
        const match = await client.match(id);
        signal?.throwIfAborted();
        loaded.add(id);
        if (
          match.info?.participants?.some((p) => p.puuid === first) &&
          match.info.participants.some((p) => p.puuid === second)
        )
          onMatch(match);
      }
    }
    if (done.every(Boolean)) return { limited: false };
  }
  return { limited: true };
}
