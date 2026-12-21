import assert from 'node:assert/strict';
import test from 'node:test';
import { hasPremium, renderAvatar, renderViewSwitcher, renderMembershipBadge } from '../public/assets/js/account.js';

test('Account display honours current access even with a stale role and uses local avatars', () => {
  const expired = { role: 'PREMIUM', is_premium: false };
  assert.equal(hasPremium(expired), false);
  assert.doesNotMatch(renderMembershipBadge(expired), /Premium/);
  const female = renderAvatar({ avatar: 'female' });
  const male = renderAvatar({ avatar: 'male' });
  assert.notEqual(female, male);
  assert.notEqual(male, renderAvatar({}));
  assert.equal(renderAvatar({ avatar: 'other' }), renderAvatar({}));
  assert.doesNotMatch(female + male, /https?:/);
  assert.equal(renderAvatar({ is_premium:true }), renderAvatar({}));
  assert.match(renderMembershipBadge({ is_premium:true }), /plan-label--active/);
});

test('Only administrator sessions get the two workspace links', () => {
  for (const user of [null, { is_premium:true }, { role:'ADMIN' }, { admin_role:'USER' }]) {
    assert.equal(renderViewSwitcher(user), '');
  }
  for (const admin_role of ['ADMIN', 'SUPER_ADMIN']) {
    assert.match(renderViewSwitcher({ admin_role }), /href="\/dashboard" aria-current="true"/);
    assert.match(renderViewSwitcher({ admin_role }, true), /href="\/admin" aria-current="true"/);
  }
});
