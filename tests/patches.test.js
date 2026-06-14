import assert from 'node:assert/strict';
import test from 'node:test';
import { filterByPatches } from '../src/patches.js';

test('multiple patches include games from either selected patch without duplicates', () => {
  const matches = [
    { id: 'one', patch: '16.23' },
    { id: 'two', patch: '16.22' },
    { id: 'three', patch: '16.21' }
  ];
  assert.deepEqual(
    filterByPatches(matches, ['16.23', '16.22', '16.22']).map(
      (match) => match.id
    ),
    ['one', 'two']
  );
  assert.deepEqual(filterByPatches(matches, ['*']), matches);
  assert.deepEqual(filterByPatches(matches, []), []);
});
