import { createClient, parseRiotId, scanMatches } from './search.js';

export function connectSearch({
  formatMatch,
  filterMatches,
  sortMatches,
  renderSummary,
  renderResults
}) {
  const get = (id) => document.getElementById(id);
  const form = get('lookupForm');
  let controller;
  let matches = [];
  const status = (text, type = 'info') => {
    get('message').hidden = false;
    get('message').dataset.type = type;
    get('message').textContent = text;
  };
  const busy = (value) => {
    get('submitButton').disabled = value;
    get('submitButton').textContent = value ? 'Searching…' : 'Find games';
    get('stopButton').hidden = !value;
    get('patchFilter').disabled = value;
    if (value && get('patchMenu').matches(':popover-open'))
      get('patchMenu').hidePopover();
    if (value) get('clearButton').hidden = false;
    form.querySelectorAll('input, select').forEach((field) => {
      field.disabled = value;
    });
    get('resultList').setAttribute('aria-busy', String(value));
  };
  const clear = () => {
    matches = [];
    renderResults(matches);
    renderSummary(matches);
  };
  get('clearButton').addEventListener('click', () => {
    controller?.abort();
    controller = null;
    clear();
    busy(false);
    get('message').hidden = true;
    get('clearButton').hidden = true;
    get('resultCount').textContent = '';
  });
  get('stopButton').addEventListener('click', () => controller?.abort());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    let input;
    try {
      input = {
        first: parseRiotId(get('playerOne').value),
        second: parseRiotId(get('playerTwo').value),
        region: get('region').value,
        patches: [...get('patchFilter').querySelectorAll('input[name="patch"]:checked')].map(
          (input) => input.value
        )
      };
      if (!input.patches.length) {
        get('patchError').textContent =
          'Select at least one patch, or choose All patches.';
        get('patchError').hidden = false;
        get('patchFilter').setAttribute('aria-invalid', 'true');
        get('patchToggle').focus();
        return;
      }
    } catch (error) {
      status(error.message, 'error');
      return;
    }
    controller?.abort();
    const search = new AbortController();
    controller = search;
    clear();
    get('resultCount').textContent = 'Searching';
    busy(true);
    status('Finding both Riot accounts…');
    const progress = (text) => {
      if (controller === search && !search.signal.aborted) status(text);
    };
    const client = createClient(input.region, {
      signal: search.signal,
      onStatus: progress,
      base: import.meta.env.VITE_API_BASE_URL || ''
    });
    try {
      const first = await client.account(input.first);
      const second = await client.account(input.second);
      if (!first.puuid || !second.puuid)
        throw new Error(
          'Riot could not identify both players. Check their Riot IDs.'
        );
      const outcome = await scanMatches(client, first.puuid, second.puuid, {
        signal: search.signal,
        onProgress: progress,
        onMatch: (match) => {
          const formatted = formatMatch(match, first.puuid, second.puuid);
          if (!filterMatches([formatted], input).length) return;
          matches = sortMatches([...matches, formatted]);
          renderSummary(matches);
          renderResults(matches);
          get('resultCount').textContent =
            `${matches.length} shared game${matches.length === 1 ? '' : 's'}`;
        }
      });
      if (controller !== search) return;
      status(
        outcome.limited
          ? 'Search limit reached: checked up to 10,000 games per player. Results may be incomplete.'
          : matches.length
            ? 'Search complete. Results are newest first.'
            : 'No shared games found. Check the region or try clearing the filters.'
      );
      get('resultCount').textContent =
        `${matches.length} shared game${matches.length === 1 ? '' : 's'}`;
    } catch (error) {
      if (controller !== search) return;
      status(
        search.signal.aborted
          ? 'Search stopped. Any games found are kept below.'
          : `${error.name === 'TimeoutError' ? 'The search service took too long. Please try again.' : error.message || 'Could not complete the search.'}${matches.length ? ' Results below are incomplete.' : ''}`,
        search.signal.aborted ? 'info' : 'error'
      );
      get('resultCount').textContent =
        `${matches.length} game${matches.length === 1 ? '' : 's'} found — incomplete`;
    } finally {
      if (controller === search) {
        busy(false);
        controller = null;
      }
    }
  });
}
