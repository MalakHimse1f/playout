// PL-195: a profile screen whose header collapses on scroll and whose floating button hides on scroll down.
export const PROFILE = {
  nav: { title: 'Maya Chen' },
  body: [
    { t: 'image', id: 'profile-header', label: 'Cover photo and avatar', ratio: '3:2' },
    { t: 'seg', id: 'profile-tabs', items: ['Posts', 'Likes'], active: 0 },
    { t: 'list', id: 'post-list', c: [{ t: 'row', id: 'post-row', title: 'Morning run by the river', sub: '2 hours ago' }, { t: 'row', title: 'New trail shoes', sub: 'Yesterday' }] },
  ],
  behaviors: [
    { part: 'profile-header', kind: 'collapse-on-scroll', from: 280, to: 64 },
    { part: 'fab', kind: 'hide-on-scroll' },
  ],
};
