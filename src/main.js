import './styles.css';
import { connectSearch } from './controller.js';
import { getMatchUrl } from './search.js';
import { connectPatches, filterByPatches } from './patches.js';

const regions = ['americas', 'europe', 'asia', 'sea'];
const patchSeasons = [
  { label: 'Current season', prefix: '16', patches: 23 },
  { label: '2025 season', prefix: '15', patches: 24 },
  { label: '2024 season', prefix: '14', patches: 24 }
];
const queueNames = new Map([
  [400, 'Draft Pick'],
  [420, 'Ranked Solo/Duo'],
  [430, 'Blind Pick'],
  [440, 'Ranked Flex'],
  [450, 'ARAM'],
  [480, 'Swiftplay'],
  [700, 'Clash'],
  [830, 'Intro Bots'],
  [840, 'Beginner Bots'],
  [850, 'Intermediate Bots'],
  [900, 'URF'],
  [1020, 'One for All'],
  [1300, 'Nexus Blitz'],
  [1400, 'Ultimate Spellbook'],
  [1700, 'Arena'],
  [1810, 'Swarm'],
  [1820, 'Swarm'],
  [1830, 'Swarm'],
  [1840, 'Swarm'],
  [1900, 'URF']
]);

document.querySelector('#app').innerHTML = `
  <main class="shell">
    <nav class="topbar" aria-label="DuoTrace">
      <a class="brand" href="./" aria-label="DuoTrace home"><span class="brand-word">Duo<span>Trace</span></span></a>
      <span class="product-context">League of Legends</span>
    </nav>
    <section class="lookup-panel" aria-labelledby="lookupTitle">
      <div class="lookup-heading"><h1 id="lookupTitle">Shared match history</h1><p>Find games played together or against each other.</p></div>
      <form id="lookupForm" class="lookup-form">
        <div class="query-grid">
          <label><span>First Riot ID</span><input id="playerOne" autocomplete="off" spellcheck="false" placeholder="GameName#TAG" required /></label>
          <label><span>Second Riot ID</span><input id="playerTwo" autocomplete="off" spellcheck="false" placeholder="GameName#TAG" required /></label>
          <label class="region-field"><span>Region</span><select id="region">${regions.map((region) => `<option value="${region}">${titleCase(region)}</option>`).join('')}</select></label>
        </div>
        <fieldset id="patchFilter" aria-describedby="patchSelection"></fieldset>
        <p id="patchError" class="field-error" role="alert" hidden></p>
        <div class="search-footer">
          <span id="patchSelection" aria-live="polite"></span>
          <div class="actions"><button id="submitButton" type="submit">Find games</button><button id="stopButton" type="button" class="secondary" hidden>Stop search</button></div>
        </div>
      </form>
      <p class="limitations-panel">Older matches may be unavailable from Riot.</p>
    </section>
    <section id="duoSummary" class="duo-summary" hidden aria-live="polite"><h2>Shared-game summary</h2><div id="duoSummaryMetrics" class="duo-summary-grid"></div></section>
    <section class="results" aria-label="Search results">
      <div class="results-heading"><h2>Matches</h2><div class="results-tools"><span id="resultCount"></span><button id="clearButton" type="button" class="secondary" hidden>Clear results</button></div></div>
      <div id="message" class="message" role="status" hidden></div>
      <div id="resultList" class="result-list"></div>
      <div id="emptyState" class="empty-state"><h3>No search yet</h3><p>Enter two Riot IDs to see the games they share.</p></div>
    </section>
  </main>
`;
connectPatches(
  patchSeasons.flatMap(({ prefix, patches }) =>
    Array.from(
      { length: patches },
      (_, index) => `${prefix}.${patches - index}`
    )
  )
);

const resultList = document.querySelector('#resultList');
const duoSummary = document.querySelector('#duoSummary');
const duoSummaryMetrics = document.querySelector('#duoSummaryMetrics');
connectSearch({
  formatMatch,
  filterMatches: (matches, input) => filterByPatches(matches, input.patches),
  sortMatches,
  renderSummary: renderDuoSummary,
  renderResults
});

function formatMatch(match, firstPuuid, secondPuuid) {
  const first = match.info.participants.find(
    (participant) => participant.puuid === firstPuuid
  );
  const second = match.info.participants.find(
    (participant) => participant.puuid === secondPuuid
  );

  return {
    id: match.metadata.matchId,
    queueId: match.info.queueId,
    queue: queueNames.get(match.info.queueId) || `Queue ${match.info.queueId}`,
    patch: extractPatch(match.info.gameVersion),
    startedAt: new Date(match.info.gameCreation),
    duration: formatDuration(match.info.gameDuration),
    gameMode: match.info.gameMode,
    first: formatParticipant(first),
    second: formatParticipant(second)
  };
}

function formatParticipant(participant) {
  return {
    name: participant.riotIdGameName
      ? `${participant.riotIdGameName}#${participant.riotIdTagline}`
      : participant.summonerName,
    champion: participant.championName,
    teamId: participant.teamId,
    win: participant.win,
    kda: `${participant.kills}/${participant.deaths}/${participant.assists}`
  };
}

function renderDuoSummary(matches) {
  if (!matches.length) {
    duoSummary.hidden = true;
    duoSummaryMetrics.innerHTML = '';
    return;
  }

  const sameTeamMatches = matches.filter(
    (match) => match.first.teamId === match.second.teamId
  );
  const sameTeamWins = sameTeamMatches.filter(
    (match) => match.first.win && match.second.win
  ).length;
  const queueCounts = countBy(matches, (match) => match.queue);
  const championPairs = countBy(
    matches,
    (match) => `${match.first.champion} + ${match.second.champion}`
  );
  const bestQueue = [...queueCounts.entries()].sort(
    ([, first], [, second]) => second - first
  )[0];
  const bestPair = [...championPairs.entries()].sort(
    ([, first], [, second]) => second - first
  )[0];

  duoSummaryMetrics.innerHTML = [
    metricCard('Shared games', matches.length),
    metricCard('Games on same team', sameTeamMatches.length),
    metricCard(
      'Same-team win rate',
      sameTeamMatches.length
        ? formatPercentage(getWinRate(sameTeamWins, sameTeamMatches.length))
        : '—'
    ),
    metricCard('Most-played queue', bestQueue ? bestQueue[0] : '—'),
    metricCard('Most-played pair', bestPair ? bestPair[0] : '—')
  ].join('');

  duoSummary.hidden = false;
}

function metricCard(label, value) {
  return `
    <article class="summary-metric-card">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(value)}</strong>
    </article>
  `;
}

function countBy(items, getter) {
  return items.reduce((counts, item) => {
    const key = getter(item);
    counts.set(key, (counts.get(key) || 0) + 1);
    return counts;
  }, new Map());
}

function getWinRate(wins, total) {
  if (!total) {
    return 0;
  }

  return wins / total;
}

function formatPercentage(value) {
  return `${Math.round(value * 100)}%`;
}

function renderResults(matches) {
  resultList.innerHTML = matches
    .map((match) => {
      const together = match.first.teamId === match.second.teamId;
      const matchUrl = getMatchUrl(match.id);
      const queue = queueNames.get(match.queueId) || match.queue;

      return `
      <article class="match-card">
        <div class="match-heading">
          <div>
            <span class="match-date">${escapeHtml(formatDate(match.startedAt))}</span>
            <h3>${escapeHtml(queue)}</h3>
          </div>
          <span class="team-chip">${together ? 'Same team' : 'Opposite teams'}</span>
        </div>

        <div class="players">
          ${renderPlayer(match.first)}
          ${renderPlayer(match.second)}
        </div>

        <dl class="meta-grid">
          <div>
            <dt>Duration</dt>
            <dd>${escapeHtml(match.duration)}</dd>
          </div>
          <div>
            <dt>Mode</dt>
            <dd>${escapeHtml(match.gameMode)}</dd>
          </div>
          <div>
            <dt>Patch</dt>
            <dd>${escapeHtml(match.patch || 'Unknown')}</dd>
          </div>
        </dl>

        <div class="match-actions">
          ${matchUrl ? `<a href="${escapeHtml(matchUrl)}" target="_blank" rel="noreferrer">Open match page</a>` : ''}
        </div>
      </article>
    `;
    })
    .join('');
  resultList.querySelectorAll('img').forEach((img) =>
    img.addEventListener(
      'error',
      () => {
        img.hidden = true;
      },
      { once: true }
    )
  );
}

function renderPlayer(player) {
  return `
    <div class="player-card ${player.win ? 'winner' : ''}">
      <span class="champion-portrait" aria-hidden="true"><span>${escapeHtml(player.champion.slice(0, 2))}</span><img src="https://ddragon.leagueoflegends.com/cdn/16.23.1/img/champion/${encodeURIComponent(player.champion === 'FiddleSticks' ? 'Fiddlesticks' : player.champion)}.png" alt="" loading="lazy" width="44" height="44"></span><div class="player-identity">
      <span>${escapeHtml(player.name)}</span>
      <strong>${escapeHtml(player.champion)}</strong>
      </div><small class="player-score"><span>${escapeHtml(player.kda)}</span><span class="outcome">${player.win ? 'Win' : 'Loss'}</span></small>
    </div>
  `;
}

function extractPatch(gameVersion) {
  const match = String(gameVersion || '').match(/\d+\.\d+/);
  return match ? match[0] : 'unknown';
}

function formatDate(date) {
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(date);
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
}

function titleCase(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function sortMatches(matches) {
  return [...matches].sort(
    (first, second) => second.startedAt - first.startedAt
  );
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
