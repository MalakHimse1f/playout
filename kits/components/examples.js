// Example screens in the wireframe format. EXAMPLES has the shape of the layout stage's output,
// so it renders with renderWires(). GALLERY shows every node type and field once.

const tabs = active => ({ items: [{ label: 'Today', icon: 'check', id: 'tab-today' }, { label: 'Habits', icon: 'list', id: 'tab-habits' }, { label: 'Stats', icon: 'chart', id: 'tab-stats' }], active });
const addHabit = { icon: 'plus', label: 'Add', id: 'add-habit' };

const weekStrip = { t: 'week', id: 'week-strip', days: ['M', 'T', 'W', 'T', 'F', 'S', 'S'], marks: ['done', 'done', 'missed', 'today', 'none', 'none', 'none'] };

const todayBody = [
  weekStrip,
  { t: 'section', title: 'To do', c: [
    { t: 'list', id: 'todo-list', c: [
      { t: 'row', id: 'habit-row', title: 'Read 20 pages', sub: 'Every day', lead: 'check', act: 'check-in', swipe: ['Skip'] },
      { t: 'row', title: 'Run', sub: '3 times a week, 1 left', lead: 'check' },
    ] },
  ] },
  { t: 'section', title: 'Avoid', c: [
    { t: 'list', id: 'avoid-list', c: [
      { t: 'row', id: 'avoid-row', title: 'No phone in bed', sub: '12 days clean', lead: 'icon:ban', trail: 'button:Slipped', act: 'log-slip' },
    ] },
  ] },
  { t: 'section', title: 'Done', c: [
    { t: 'list', id: 'done-list', c: [
      { t: 'row', title: 'Drink water', sub: 'Every day', lead: 'checked' },
    ] },
  ] },
];

const todayCompact = {
  nav: { title: 'Today', large: true, trail: [addHabit] },
  tabs: tabs(0),
  body: todayBody,
  notes: [{ part: 'check-in', text: 'Tapping the circle checks the habit in for today.' }],
};

const monthMarks = ['1', '2', '3', '4', '!5', '6', '7', '8', '9', '10', '11', '!12', '13', '14', '15', '16', '17', '18', '19', '20', '21', '22', '23', '!24', '25', '26', '27', '28', '29', '30'];

const stats = { t: 'h', id: 'habit-stats', c: [
  { t: 'stat', label: 'Streak', value: '6', sub: 'days' },
  { t: 'stat', label: 'Best', value: '31', sub: 'days' },
  { t: 'stat', label: 'This month', value: '90%', sub: '27 of 30' },
] };

const history = [
  stats,
  { t: 'month', id: 'habit-month', title: 'November 2026', marks: monthMarks },
];

const deleteHabit = { t: 'button', id: 'delete-habit', label: 'Delete habit', kind: 'destructive', icon: 'trash' };

const habitRow = (title, sub, extra) => ({ t: 'row', title, sub, lead: 'ring', trail: 'chevron', ...extra });

const habitList = [
  { t: 'seg', id: 'kind-filter', items: ['All', 'Build', 'Avoid'], active: 0 },
  { t: 'section', title: 'Building', c: [
    { t: 'list', id: 'habit-list', c: [
      habitRow('Read 20 pages', 'Every day', { id: 'habit-row', selected: true }),
      habitRow('Run', '3 times a week'),
      habitRow('Drink water', 'Every day'),
      habitRow('Stretch', 'Weekdays'),
    ] },
  ] },
  { t: 'section', title: 'Avoiding', c: [
    { t: 'list', id: 'avoid-list', c: [
      { t: 'row', id: 'avoid-row', title: 'No phone in bed', sub: '12 days clean', lead: 'icon:ban', trail: 'chevron' },
    ] },
  ] },
];

const detailCompact = {
  nav: { title: 'Read 20 pages', back: 'Habits', trail: [{ icon: 'edit', label: 'Edit', id: 'edit-habit' }] },
  tabs: tabs(1),
  body: [...history, deleteHabit],
};

const detailWide = {
  tabs: tabs(1),
  panes: [
    { id: 'habit-pane', role: 'sidebar', w: '1/2', nav: { title: 'Habits', large: true, trail: [addHabit] }, body: habitList },
    { role: 'detail', w: '1/2', nav: { title: 'Read 20 pages', large: true, trail: [{ icon: 'edit', label: 'Edit', id: 'edit-habit' }] }, body: [...history, deleteHabit] },
  ],
};

const todayWide = {
  tabs: tabs(0),
  panes: [
    { role: 'content', w: '1/2', nav: { title: 'Today', large: true, trail: [addHabit] }, body: [weekStrip, { t: 'section', title: 'To do', c: [
      { t: 'list', id: 'todo-list', c: [
        { t: 'row', id: 'habit-row', title: 'Read 20 pages', sub: 'Every day', lead: 'check', act: 'check-in', swipe: ['Skip'], selected: true },
        { t: 'row', title: 'Run', sub: '3 times a week, 1 left', lead: 'check' },
      ] },
    ] }, ...todayBody.slice(2)] },
    { role: 'detail', w: '1/2', nav: { title: 'Read 20 pages', large: true }, body: [
      ...history,
      { t: 'progress', id: 'week-progress', v: 0.57, label: 'This week' },
    ] },
  ],
  notes: [{ part: 'habit-row', text: 'Selecting a habit shows its history on the right.' }],
};

const newHabitSheet = {
  id: 'new-habit-sheet',
  title: 'New habit',
  detent: 'large',
  lead: [{ icon: 'close', label: 'Cancel', id: 'cancel-habit' }],
  trail: [{ icon: 'check', label: 'Save', id: 'save-habit' }],
  body: [
    { t: 'field', id: 'habit-name', label: 'Name', value: 'Meditate' },
    { t: 'seg', id: 'kind-picker', items: ['Build', 'Avoid'], active: 0 },
    { t: 'section', title: 'How often', c: [
      { t: 'chips', id: 'frequency-picker', items: ['Every day', 'Weekdays', 'Weekly'], on: [2] },
      { t: 'stepper', id: 'weekly-target', label: 'Times a week', value: '3' },
      { t: 'picker', id: 'reminder-picker', label: 'Remind me', value: '7:30 AM' },
      { t: 'toggle', id: 'weekend-toggle', label: 'Include weekends', on: true },
    ] },
    { t: 'button', id: 'create-habit', label: 'Create habit', kind: 'primary' },
  ],
};

const newHabit = { over: 'today', sheet: newHabitSheet, notes: [{ part: 'frequency-picker', text: 'Choosing Weekly shows the number of times a week.' }] };

const states = (compact, wide) => [
  { target: 'iphone', state: 'portrait', screen: compact },
  { target: 'duo', state: 'closed', same_as: 'iphone/portrait' },
  { target: 'duo', state: 'open-landscape', screen: wide },
];

export const EXAMPLES = {
  screens: [
    { id: 'today', name: 'Today list', route: '/today', states: states(todayCompact, todayWide) },
    { id: 'new-habit', name: 'New habit sheet', route: '/habits/new', states: [
      { target: 'iphone', state: 'portrait', screen: newHabit },
      { target: 'duo', state: 'closed', same_as: 'iphone/portrait' },
      { target: 'duo', state: 'open-landscape', same_as: 'iphone/portrait' },
    ] },
    { id: 'habit-detail', name: 'Habit history', route: '/habits/read', states: states(detailCompact, detailWide) },
  ],
};

export const GALLERY = [
  { title: 'Rows: every lead and trail', screen: {
    nav: { title: 'Rows', large: true, lead: [{ label: 'Edit', id: 'edit-list' }], trail: [{ icon: 'search', id: 'search' }, { icon: 'more', id: 'more' }] },
    tabs: { items: [{ label: 'Today', icon: 'check' }, { label: 'Habits', icon: 'list' }, { label: 'Stats', icon: 'chart' }, { label: 'Alerts', icon: 'bell' }, { label: 'You', icon: 'person' }], active: 1 },
    body: [
      { t: 'list', id: 'lead-list', c: [
        { t: 'row', id: 'row-check', title: 'Lead check, trail chevron', lead: 'check', trail: 'chevron', act: 'row-circle' },
        { t: 'row', title: 'Selected row, trail check', lead: 'checked', trail: 'check', selected: true },
        { t: 'row', title: 'Lead ring, with a badge', sub: 'And a second line', lead: 'ring', trail: 'badge:3' },
        { t: 'row', title: 'Lead dot, with a button', lead: 'dot', trail: 'button:Skip' },
        { t: 'row', title: 'Swipes to delete', lead: 'dot', swipe: ['Archive', 'Delete'] },
        { t: 'row', title: 'Lead icon, switch on', lead: 'icon:flame', trail: 'toggle-on' },
        { t: 'row', title: 'Unknown icon, switch off', lead: 'icon:rocket', trail: 'toggle-off' },
        { t: 'row', title: 'Value and stepper', value: '3', trail: 'stepper', lead: 'none' },
        { t: 'row', title: 'A very long habit name that cannot possibly fit on one line', sub: 'And an equally long description of how often it repeats each week', value: 'Every weekday', trail: 'chevron' },
      ] },
    ],
  } },
  { title: 'Form controls', screen: {
    nav: { title: 'Controls', back: 'Habits', trail: [{ label: 'Save', id: 'save' }] },
    body: [
      { t: 'field', id: 'name-field', label: 'Name', hint: 'Shown on the Today list' },
      { t: 'section', title: 'Goal', footer: 'A goal is counted once a day.', c: [
        { t: 'field', id: 'goal-field', label: 'Goal', value: '20 pages' },
        { t: 'field', id: 'unit-field', label: 'Unit', value: '', error: 'Choose a unit' },
        { t: 'toggle', id: 'remind-toggle', label: 'Remind me', on: true },
        { t: 'toggle', label: 'Show on lock screen', on: false },
        { t: 'stepper', id: 'times-stepper', label: 'Times a week', value: '3' },
        { t: 'picker', id: 'time-picker', label: 'Time', value: '7:30 AM' },
      ] },
      { t: 'seg', id: 'range-seg', items: ['Day', 'Week', 'Month', 'Year'], active: 1 },
      { t: 'chips', id: 'day-chips', items: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], on: [0, 2, 4] },
      { t: 'button', id: 'primary', label: 'Primary', kind: 'primary', icon: 'plus' },
      { t: 'h', c: [
        { t: 'button', id: 'secondary', label: 'Secondary' },
        { t: 'button', id: 'destructive', label: 'Delete', kind: 'destructive' },
      ] },
      { t: 'button', id: 'plain', label: 'Plain button', kind: 'plain' },
    ],
  } },
  { title: 'Data', screen: {
    nav: { title: 'Progress', large: true },
    body: [
      weekStrip,
      { t: 'h', align: 'center', c: [
        { t: 'ring', id: 'week-ring', v: 0.72, label: 'This week', w: '1/2' },
        { t: 'v', w: '1/2', c: [
          { t: 'stat', id: 'streak-stat', label: 'Streak', value: '6', sub: 'days' },
        ] },
      ] },
      { t: 'progress', id: 'month-progress', v: 0.4, label: 'Monthly goal' },
      { t: 'chart', id: 'bar-chart', kind: 'bar', label: 'Check-ins' },
      { t: 'chart', id: 'line-chart', kind: 'line', label: 'Completion' },
    ],
  } },
  { title: 'History', screen: {
    nav: { title: 'History', back: 'Stats' },
    body: [
      { t: 'chart', id: 'heat-chart', kind: 'heat', label: 'Last 18 weeks' },
      { t: 'month', id: 'month-grid', title: 'December 2026', marks: ['1', '2', '!3'] },
      { t: 'grid', id: 'badge-grid', cols: 3, c: [
        { t: 'stat', label: 'Done', value: '84' },
        { t: 'stat', label: 'Missed', value: '7' },
        { t: 'stat', label: 'Skipped', value: '3' },
      ] },
      { t: 'month', marks: ['4', '5', '!6', '12'] },
    ],
  } },
  { title: 'Text, banner, image, custom', screen: {
    nav: { title: 'Details', back: 'Today' },
    body: [
      { t: 'banner', id: 'offline-banner', text: 'You are offline. Check-ins are saved on this phone.', action: 'Retry' },
      { t: 'v', c: [
        { t: 'text', v: 'Large title', s: 'large-title' },
        { t: 'text', v: 'Title', s: 'title' },
        { t: 'text', v: 'Headline', s: 'headline' },
        { t: 'text', v: 'Body text runs to three lines at most and then ends in an ellipsis, so a wireframe never grows without limit however much an agent writes into one paragraph of it.' },
        { t: 'text', v: 'Caption, dimmed', s: 'caption', dim: true },
      ] },
      { t: 'divider' },
      { t: 'image', id: 'cover-image', label: 'Cover photo', ratio: '16:9' },
      { t: 'card', id: 'tip-card', c: [
        { t: 'text', v: 'A card', s: 'headline' },
        { t: 'row', title: 'Rows sit flat inside it', trail: 'chevron' },
        { t: 'row', title: 'Separated by a hairline', value: '2' },
      ] },
      { t: 'custom', id: 'mood-dial', name: 'MoodDial', label: 'A dial to rate the day', lines: 2 },
      { t: 'hologram', id: 'unknown-node' },
    ],
  } },
  { title: 'Empty state', screen: {
    nav: { title: 'Habits', large: true, trail: [addHabit] },
    tabs: tabs(1),
    body: [{ t: 'empty', id: 'habits-empty', title: 'No habits yet', text: 'Add one you want to build, or one you want to stop.', action: 'Add habit' }],
  } },
  { title: 'Medium sheet', screen: {
    ...todayCompact,
    notes: [],
    sheet: { title: 'Skip today', detent: 'medium', lead: [{ label: 'Cancel' }], trail: [{ label: 'Done', id: 'confirm-skip' }], body: [
      { t: 'list', id: 'skip-reasons', c: [
        { t: 'row', title: 'Rest day', trail: 'check' },
        { t: 'row', title: 'Sick' },
        { t: 'row', title: 'Travelling' },
      ] },
      { t: 'spacer' },
      { t: 'button', label: 'Skip without a reason', kind: 'plain' },
    ] },
  } },
  { title: 'Three panes', target: 'ipad', state: 'landscape', screen: {
    panes: [
      { id: 'places-pane', role: 'sidebar', w: '1/3', nav: { title: 'Lists', large: true }, body: [
        { t: 'list', id: 'place-list', c: [
          { t: 'row', id: 'place-row', title: 'Today', lead: 'icon:check', trail: 'badge:3', selected: true },
          { t: 'row', title: 'All habits', lead: 'icon:list' },
          { t: 'row', title: 'Statistics', lead: 'icon:chart' },
        ] },
      ] },
      { id: 'today-pane', role: 'content', w: '1/3', nav: { title: 'Today', large: true, trail: [addHabit] }, body: [habitList[1]] },
      { id: 'detail-pane', role: 'detail', w: '1/3', nav: { title: 'Read 20 pages', large: true }, body: history },
    ],
  } },
  { title: 'Alert', screen: {
    ...detailCompact,
    alert: { id: 'delete-alert', title: 'Delete this habit?', text: 'Its history of 84 check-ins is removed from this phone.', actions: [{ label: 'Cancel', role: 'cancel', id: 'keep-habit' }, { label: 'Delete', role: 'destructive', id: 'confirm-delete' }] },
    notes: [{ part: 'delete-habit', text: 'The alert opens from this button.' }],
  } },
  { title: 'Dialog', screen: {
    ...detailCompact,
    alert: { style: 'dialog', from: 'delete-habit', title: 'Delete this habit?', text: 'Its history is removed from this phone.', actions: [{ label: 'Cancel', role: 'cancel' }, { label: 'Pause instead' }, { label: 'Delete habit', role: 'destructive' }] },
  } },
];
