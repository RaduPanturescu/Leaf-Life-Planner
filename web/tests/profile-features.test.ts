import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileFeatureGroups } from '../src/lib/profile-features';

test('profile shows up to three features before the expandable group', () => {
  for (const count of [0, 1, 2, 3, 4, 6]) {
    const features = Array.from({ length: count }, (_, index) => index);
    const groups = profileFeatureGroups(features);
    assert.deepEqual(groups.visible, features.slice(0, 3));
    assert.deepEqual(groups.more, features.slice(3));
    assert.deepEqual([...groups.visible, ...groups.more], features);
  }
});
