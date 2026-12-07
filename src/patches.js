export function filterByPatches(matches, patches) {
  if (patches.includes('*')) return matches;
  const selected = new Set(patches);
  return matches.filter((match) => selected.has(match.patch));
}

export function connectPatches(onVersions = () => {}) {
  const root = document.getElementById('patchFilter');
  const count = document.getElementById('patchSelection');
  const error = document.getElementById('patchError');
  let touched = false;
  root.innerHTML = `
    <legend class="visually-hidden">Patches</legend>
    <button id="patchToggle" class="patch-toggle secondary" type="button"
      popovertarget="patchMenu" aria-expanded="false" aria-controls="patchMenu"
      aria-describedby="patchError">
      <span>Patches</span><strong id="patchValue"></strong>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>
    </button>
    <div id="patchMenu" class="patch-menu" popover>
      <label class="patch-search-label" for="patchSearch">Filter patches</label>
      <input id="patchSearch" type="search" placeholder="e.g. 16.23" autocomplete="off" spellcheck="false">
      <label class="patch-option patch-all"><input type="checkbox" name="patch" value="*"><span>All patches</span></label>
      <div id="patchOptions" class="patch-options"></div>
      <p id="patchNoResults" class="patch-no-results" role="status" hidden>No matching patches.</p>
      <div class="patch-menu-footer"><span id="patchMenuCount"></span><button class="secondary" type="button" popovertarget="patchMenu" popovertargetaction="hide">Done</button></div>
    </div>`;
  const toggle = document.getElementById('patchToggle');
  const menu = document.getElementById('patchMenu');
  const search = document.getElementById('patchSearch');
  const options = document.getElementById('patchOptions');
  const all = root.querySelector('input[value="*"]');
  const updateCount = () => {
    const selected = [...root.querySelectorAll('input[name="patch"]:checked')];
    const values = selected.map((input) => input.value);
    const allSelected = values.includes('*');
    const label = allSelected ? 'All patches' : values.length
      ? values.slice(0, 2).join(', ') + (values.length > 2 ? ` +${values.length - 2}` : '')
      : 'Choose patches';
    document.getElementById('patchValue').textContent = label;
    const selection = allSelected ? 'All patches' : `${values.length} selected`;
    document.getElementById('patchMenuCount').textContent = selection;
    count.textContent = allSelected ? 'All patches selected' : `Selected patches: ${values.join(', ') || 'none'}`;
    toggle.setAttribute('aria-label', `Patches: ${label}`);
  };
  const filterOptions = () => {
    const query = search.value.trim().toLowerCase();
    for (const group of options.querySelectorAll('.patch-group')) {
      let visible = 0;
      for (const label of group.querySelectorAll('.patch-option')) {
        label.hidden = !label.textContent.toLowerCase().includes(query);
        if (!label.hidden) visible++;
      }
      group.hidden = visible === 0;
    }
    document.getElementById('patchNoResults').hidden =
      [...options.querySelectorAll('.patch-option')].some((label) => !label.hidden);
  };
  const positionMenu = () => {
    const rect = toggle.getBoundingClientRect();
    const gutter = 16;
    const width = Math.min(344, window.innerWidth - gutter * 2);
    menu.style.width = `${width}px`;
    menu.style.left = `${Math.max(gutter, Math.min(rect.left, window.innerWidth - width - gutter))}px`;
    const below = window.innerHeight - rect.bottom - gutter;
    const above = rect.top - gutter;
    const openBelow = below >= 440 || below >= above;
    menu.style.top = openBelow ? `${rect.bottom + 8}px` : 'auto';
    menu.style.bottom = openBelow ? 'auto' : `${window.innerHeight - rect.top + 8}px`;
    menu.style.maxHeight = `${Math.max(120, (openBelow ? below : above) - 8)}px`;
  };
  menu.addEventListener('beforetoggle', (event) => {
    if (event.newState === 'open') {
      touched = true;
      positionMenu();
    }
    toggle.setAttribute('aria-expanded', String(event.newState === 'open'));
  });
  window.addEventListener('resize', () => {
    if (menu.matches(':popover-open')) positionMenu();
  });
  // Keep the popover attached to its trigger when the page scrolls.
  window.addEventListener('scroll', () => {
    if (menu.matches(':popover-open')) positionMenu();
  }, { passive: true });
  search.addEventListener('input', filterOptions);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') event.preventDefault();
  });
  root.addEventListener('change', (event) => {
    if (!event.target.matches('input[name="patch"]')) return;
    touched = true;
    error.hidden = true;
    root.removeAttribute('aria-invalid');
    const target = event.target;
    if (target.checked) {
      root.querySelectorAll('input[name="patch"]').forEach((input) => {
        if ((target.value === '*' && input !== target) ||
            (target.value !== '*' && input.value === '*')) input.checked = false;
      });
    }
    updateCount();
  });
  const render = (patches) => {
    const seasons = Map.groupBy(patches, (patch) => patch.split('.')[0]);
    options.innerHTML = [...seasons].map(([season, items]) => `
      <div class="patch-group">
        <h3>Season ${season}</h3>
        <div class="patch-season-options">${items.map((patch) => `
          <label class="patch-option"><input type="checkbox" name="patch" value="${patch}" ${patch === patches[0] ? 'checked' : ''}><span>${patch}</span>${patch === patches[0] ? '<small>Latest</small>' : ''}</label>`).join('')}</div>
      </div>`).join('');
    all.checked = !patches.length;
    updateCount();
    filterOptions();
  };
  render([]);
  fetch('https://ddragon.leagueoflegends.com/api/versions.json', {
    signal: AbortSignal.timeout(5000)
  })
    .then((response) => response.ok ? response.json() : [])
    .then((versions) => {
      if (!Array.isArray(versions)) return;
      const validVersions = versions.filter((version) =>
        typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version));
      if (!validVersions.length) return;
      onVersions(validVersions);
      if (touched || document.getElementById('submitButton').disabled) return;
      const patches = [...new Set(validVersions
        .map((version) => version.split('.').slice(0, 2).join('.')))];
      const major = Number(patches[0]?.split('.')[0]);
      if (major) render(patches.filter((patch) => Number(patch.split('.')[0]) >= major - 2));
    })
    .catch(() => {
      // All patches remains available when the version service cannot be reached.
    });
}
