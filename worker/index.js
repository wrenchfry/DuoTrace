const regions = new Set(['americas', 'europe', 'asia', 'sea']);
const batchSize = 100;
const matchCacheSeconds = 60 * 60 * 24 * 30;

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);

      if (url.pathname === '/api/account') {
        return await handleAccount(request, env);
      }

      if (url.pathname === '/api/match-ids') {
        return await handleMatchIds(request, env);
      }

      if (url.pathname === '/api/match') {
        return await handleMatch(request, env);
      }

      if (url.pathname.startsWith('/api/'))
        return jsonResponse({ message: 'Search endpoint not found.' }, 404);
      return env.ASSETS.fetch(request);
    } catch (error) {
      if (error instanceof Response) {
        return error;
      }

      return jsonResponse(
        { message: 'Something went wrong while checking match history.' },
        500
      );
    }
  }
};

async function handleAccount(request, env) {
  const input = await readRequest(request, env);
  const account = validateRiotId(input.account);
  const data = await riotRequest(
    input.region === 'sea' ? 'asia' : input.region,
    `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(account.gameName)}/${encodeURIComponent(account.tagLine)}`,
    env.RIOT_API_KEY
  );

  return jsonResponse(data);
}

async function handleMatchIds(request, env) {
  const input = await readRequest(request, env);
  const puuid = validateString(input.puuid, 'Missing player identifier.');
  const start = validateStart(input.start);
  const bounds = monthBounds(input.month);
  const data = await riotRequest(
    input.region,
    `/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids?start=${start}&count=${batchSize}${bounds}`,
    env.RIOT_API_KEY
  );

  return jsonResponse(data);
}

async function handleMatch(request, env) {
  const input = await readRequest(request, env);
  const matchId = validateString(input.matchId, 'Missing match ID.');
  const cached = await readCachedMatch(input.region, matchId).catch(() => null);

  if (cached) {
    return jsonResponse(cached);
  }

  const match = normalizeMatch(
    await riotRequest(
      input.region,
      `/lol/match/v5/matches/${encodeURIComponent(matchId)}`,
      env.RIOT_API_KEY
    )
  );
  await writeCachedMatch(input.region, match).catch(() => {});

  return jsonResponse(match);
}

async function readRequest(request, env) {
  if (request.method !== 'POST') {
    throw new Response(JSON.stringify({ message: 'Method not allowed.' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  if (!env.RIOT_API_KEY) {
    throw new Response(
      JSON.stringify({
        message: 'Search is temporarily unavailable. Please try again later.'
      }),
      {
        status: 503,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }

  const input = await readJsonRequest(request);

  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    !regions.has(input.region)
  ) {
    throw new Response(
      JSON.stringify({ message: 'Choose a valid routing region.' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }

  return input;
}

async function readJsonRequest(request) {
  try {
    return await request.json();
  } catch {
    throw new Response(
      JSON.stringify({ message: 'Request body must be JSON.' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }
}

async function riotRequest(region, path, apiKey) {
  const response = await fetch(`https://${region}.api.riotgames.com${path}`, {
    headers: {
      'X-Riot-Token': apiKey
    },
    signal: AbortSignal.timeout(20000)
  });

  if (!response.ok) {
    if (response.status === 429) {
      return rateLimitResponse(response);
    }

    if (response.status === 401 || response.status === 403) {
      throw new Response(
        JSON.stringify({
          message:
            'Search is temporarily unavailable because Riot rejected the service credentials. Please try again later.'
        }),
        {
          status: 503,
          headers: { 'Content-Type': 'application/json' }
        }
      );
    }

    throw new Response(
      JSON.stringify({
        message:
          response.status === 404
            ? 'Player or match not found in this region. Check the Riot IDs and region.'
            : `Riot could not complete the search (${response.status}). Please try again.`
      }),
      {
        status: response.status,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }

  return response.json();
}

function rateLimitResponse(response) {
  const retryAfter = Number(response.headers.get('retry-after'));
  throw new Response(
    JSON.stringify({
      message: 'Riot rate limit reached.',
      retryAfter:
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.ceil(retryAfter)
          : 120
    }),
    {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': String(
          Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.ceil(retryAfter)
            : 120
        )
      }
    }
  );
}

export function validateRiotId(value) {
  if (!value || typeof value !== 'object') {
    throw new Response(
      JSON.stringify({
        message: 'Use Riot ID format GameName#TAG for both players.'
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }

  const gameName =
    typeof value.gameName === 'string' ? value.gameName.trim() : '';
  const tagLine = typeof value.tagLine === 'string' ? value.tagLine.trim() : '';

  if (!gameName || !tagLine) {
    throw new Response(
      JSON.stringify({
        message: 'Use Riot ID format GameName#TAG for both players.'
      }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }

  return { gameName, tagLine };
}

export function validateString(value, message) {
  const normalized = typeof value === 'string' ? value.trim() : '';

  if (!normalized) {
    throw new Response(JSON.stringify({ message }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  return normalized;
}

export function validateStart(value) {
  const start = value;

  if (!Number.isInteger(start) || start < 0) {
    throw new Response(
      JSON.stringify({ message: 'Invalid match page start.' }),
      {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      }
    );
  }

  return start;
}

export function normalizeMatch(match) {
  return {
    metadata: {
      matchId: match.metadata.matchId,
      participants: match.metadata.participants
    },
    info: {
      queueId: match.info.queueId,
      gameCreation: match.info.gameCreation,
      gameDuration: match.info.gameDuration,
      gameMode: match.info.gameMode,
      gameVersion: match.info.gameVersion,
      participants: match.info.participants.map((participant) => ({
        puuid: participant.puuid,
        riotIdGameName: participant.riotIdGameName,
        riotIdTagline: participant.riotIdTagline,
        summonerName: participant.summonerName,
        championName: participant.championName,
        teamId: participant.teamId,
        win: participant.win,
        kills: participant.kills,
        deaths: participant.deaths,
        assists: participant.assists
      }))
    }
  };
}

async function readCachedMatch(region, matchId) {
  const response = await caches.default.match(
    getMatchCacheRequest(region, matchId)
  );

  if (!response) {
    return null;
  }

  return response.json();
}

async function writeCachedMatch(region, match) {
  const response = new Response(JSON.stringify(match), {
    headers: {
      'Cache-Control': `public, max-age=${matchCacheSeconds}`,
      'Content-Type': 'application/json'
    }
  });

  await caches.default.put(
    getMatchCacheRequest(region, match.metadata.matchId),
    response
  );
}

function getMatchCacheRequest(region, matchId) {
  return new Request(
    `https://duotrace-cache.local/v2/matches/${encodeURIComponent(region)}/${encodeURIComponent(matchId)}`
  );
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json'
    }
  });
}

export function monthBounds(month) {
  if (month === undefined || month === '') return '';
  if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw jsonResponse({ message: 'Choose a valid month.' }, 400);
  }
  const [year, index] = month.split('-').map(Number);
  if (year < 2009 || year > 2100)
    throw jsonResponse({ message: 'Choose a valid month.' }, 400);
  const start = Date.UTC(year, index - 1, 1) / 1000;
  const end = Date.UTC(year, index, 1) / 1000;
  return `&startTime=${start}&endTime=${end}`;
}
