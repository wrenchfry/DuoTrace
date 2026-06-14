export function filterByPatches(matches, patches) {
  if (patches.includes('*')) return matches;
  const selected = new Set(patches);
  return matches.filter((match) => selected.has(match.patch));
}

export function connectPatches(initialPatches) {
  const root = document.getElementById('patchFilter');
  let touched = false;
  const count = document.getElementById('patchSelection');
  const updateCount = () => {
    const selected = [...root.querySelectorAll('input:checked')];
    count.textContent = selected.some((input) => input.value === '*')
      ? 'All patches selected'
      : `${selected.length} patch${selected.length === 1 ? '' : 'es'} selected`;
  };
  const render = (patches) => {
    const choice = (patch, index) =>
      `<label class="patch-choice"><input type="checkbox" name="patch" value="${patch}" ${index === 0 ? 'checked' : ''}><span>${patch}</span></label>`;
    root.innerHTML = `<legend>Patches <span class="patch-latest">Latest: ${patches[0]}</span></legend><div class="patch-recent"><label class="patch-choice all-patches"><input type="checkbox" name="patch" value="*"><span>All patches</span></label>${patches.slice(0, 6).map(choice).join('')}</div><details class="older-patches"><summary>Older patches</summary><div class="patch-archive">${patches
      .slice(6)
      .map((patch) => choice(patch, -1))
      .join('')}</div></details>`;
    updateCount();
  };
  root.addEventListener('change', (event) => {
    if (!event.target.matches('input[name="patch"]')) return;
    touched = true;
    document.getElementById('patchError').hidden = true;
    root.removeAttribute('aria-invalid');
    const target = event.target;
    if (target.checked) {
      root.querySelectorAll('input').forEach((input) => {
        if (
          (target.value === '*' && input !== target) ||
          (target.value !== '*' && input.value === '*')
        )
          input.checked = false;
      });
    }
    updateCount();
  });
  render(initialPatches);
  fetch('https://ddragon.leagueoflegends.com/api/versions.json', {
    signal: AbortSignal.timeout(5000)
  })
    .then((response) => (response.ok ? response.json() : []))
    .then((versions) => {
      if (
        !Array.isArray(versions) ||
        touched ||
        document.getElementById('submitButton').disabled
      )
        return;
      const patches = [
        ...new Set(
          versions
            .filter(
              (version) =>
                typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version)
            )
            .map((version) => version.split('.').slice(0, 2).join('.'))
        )
      ];
      const major = Number(patches[0]?.split('.')[0]);
      if (major)
        render(
          patches.filter((patch) => Number(patch.split('.')[0]) >= major - 2)
        );
    })
    .catch(() => {});
}
