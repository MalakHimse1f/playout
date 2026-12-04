// The common patterns agents draw from when they lay out or redraw a screen. An omitted name means the kit has no direct
// equivalent; the drawing then follows what apps on that platform usually build instead.
export const kits = {
  swiftui: { name: 'SwiftUI', targets: ['iphone', 'ipad', 'duo', 'mac'], source: 'https://developer.apple.com/documentation/swiftui' },
  'compose-material3': { name: 'Compose Material 3', targets: ['android-fold'], source: 'https://developer.android.com/reference/kotlin/androidx/compose/material3/package-summary' },
  mui: { name: 'Material UI', targets: ['web'], source: 'https://mui.com/material-ui/all-components/' },
  shadcn: { name: 'shadcn/ui', targets: ['web'], source: 'https://ui.shadcn.com/docs/components' },
};

export const groups = ['Navigation', 'Overlays', 'Actions', 'Inputs', 'Content', 'Feedback'];

// Reference pages, by kit, keyed by the last part of the address.
const swift = (page) => `https://developer.apple.com/documentation/swiftui/${page}`;
const compose = (page) => `https://developer.android.com/develop/ui/compose/components/${page}`;
const mui = (page) => `https://mui.com/material-ui/react-${page}/`;
const shadcn = (page) => `https://ui.shadcn.com/docs/components/${page}`;

/**
 * id, title, group, description; node: the wireframe node it stands for (one component per node);
 * web: true when it is a web pattern that phones and tablets do not use;
 * names and docs: per kit, [name, reference page].
 */
function component(id, title, group, description, { node = null, web = false, swiftui, compose: c, mui: m, shadcn: s } = {}) {
  const pairs = { swiftui, 'compose-material3': c, mui: m, shadcn: s };
  const names = {};
  const docs = {};
  for (const [kit, pair] of Object.entries(pairs)) {
    if (!pair) continue;
    names[kit] = pair[0];
    if (pair[1]) docs[kit] = pair[1];
  }
  return { id, title, group, description, node, web, names, docs };
}

export const components = [
  // Navigation
  component('navigation-bar', 'Navigation bar', 'Navigation', 'Title, back control, and screen actions along the top.', {
    node: 'nav',
    swiftui: ['NavigationStack toolbar', swift('navigationstack')],
    compose: ['TopAppBar', compose('app-bars')],
    mui: ['AppBar', mui('app-bar')],
    shadcn: ['Navigation Menu', shadcn('navigation-menu')],
  }),
  component('tab-bar', 'Tab bar', 'Navigation', 'Switch between the main sections of an app.', {
    node: 'tabs',
    swiftui: ['TabView', swift('tabview')],
    compose: ['NavigationSuiteScaffold', 'https://developer.android.com/develop/ui/compose/layouts/adaptive/build-adaptive-navigation'],
    mui: ['BottomNavigation', mui('bottom-navigation')],
  }),
  component('sidebar', 'Sidebar', 'Navigation', 'Keep a list of sections beside the content.', {
    swiftui: ['NavigationSplitView', swift('navigationsplitview')],
    compose: ['ModalNavigationDrawer / PermanentNavigationDrawer', compose('drawer')],
    mui: ['Drawer', mui('drawer')],
    shadcn: ['Sidebar', shadcn('sidebar')],
  }),
  component('tabs', 'Tabs', 'Navigation', 'Switch views within one screen, under its title.', {
    compose: ['PrimaryTabRow', compose('tabs')],
    mui: ['Tabs', mui('tabs')],
    shadcn: ['Tabs', shadcn('tabs')],
  }),
  component('toolbar', 'Bottom toolbar', 'Navigation', 'A few actions for the current screen along the bottom.', {
    swiftui: ['ToolbarItem(placement: .bottomBar)', swift('toolbaritemplacement')],
    compose: ['BottomAppBar', compose('app-bars')],
  }),
  component('search', 'Search bar', 'Navigation', 'Find content in the app or on the screen.', {
    swiftui: ['.searchable', swift('view/searchable(text:placement:prompt:)')],
    compose: ['SearchBar', compose('search-bar')],
    shadcn: ['Command', shadcn('command')],
  }),
  component('breadcrumbs', 'Breadcrumbs', 'Navigation', 'Show where a page sits and go up a level. Web pages only.', {
    web: true,
    mui: ['Breadcrumbs', mui('breadcrumbs')],
    shadcn: ['Breadcrumb', shadcn('breadcrumb')],
  }),
  component('pagination', 'Pagination', 'Navigation', 'Move between pages of results. Web pages only.', {
    web: true,
    mui: ['Pagination', mui('pagination')],
    shadcn: ['Pagination', shadcn('pagination')],
  }),

  // Overlays
  component('bottom-sheet', 'Bottom sheet', 'Overlays', 'A panel for a short task within the current screen.', {
    node: 'sheet',
    swiftui: ['.sheet', swift('view/sheet(ispresented:ondismiss:content:)')],
    compose: ['ModalBottomSheet', compose('bottom-sheets')],
    mui: ['Drawer (bottom)', mui('drawer')],
    shadcn: ['Drawer', shadcn('drawer')],
  }),
  component('side-panel', 'Side panel', 'Overlays', 'Show details or filters beside the current screen.', {
    swiftui: ['.inspector', swift('view/inspector(ispresented:content:)')],
    mui: ['Drawer (right)', mui('drawer')],
    shadcn: ['Sheet', shadcn('sheet')],
  }),
  component('dialog', 'Dialog', 'Overlays', 'Ask for a decision before continuing.', {
    node: 'alert',
    swiftui: ['.alert', swift('modal-presentations')],
    compose: ['AlertDialog', compose('dialog')],
    mui: ['Dialog', mui('dialog')],
    shadcn: ['Alert Dialog', shadcn('alert-dialog')],
  }),
  component('confirmation', 'Action choices', 'Overlays', 'Offer a few actions about one item, such as Delete.', {
    swiftui: ['.confirmationDialog', swift('view/confirmationdialog(_:ispresented:titlevisibility:actions:)-46zbb')],
    compose: ['ModalBottomSheet', compose('bottom-sheets')],
    mui: ['Menu', mui('menu')],
    shadcn: ['Dropdown Menu', shadcn('dropdown-menu')],
  }),
  component('popover', 'Popover', 'Overlays', 'Show a small panel by the control that opened it.', {
    swiftui: ['.popover', swift('view/popover(ispresented:attachmentanchor:arrowedge:content:)')],
    mui: ['Popover', mui('popover')],
    shadcn: ['Popover', shadcn('popover')],
  }),
  component('menu', 'Menu', 'Overlays', 'A short list of commands that opens from a button.', {
    swiftui: ['Menu', swift('menu')],
    compose: ['DropdownMenu', compose('menu')],
    mui: ['Menu', mui('menu')],
    shadcn: ['Dropdown Menu', shadcn('dropdown-menu')],
  }),
  component('toast', 'Toast', 'Overlays', 'A brief message that goes away by itself.', {
    compose: ['Snackbar', compose('snackbar')],
    mui: ['Snackbar', mui('snackbar')],
    shadcn: ['Sonner', shadcn('sonner')],
  }),
  component('tooltip', 'Tooltip', 'Overlays', 'Name an icon button when the pointer rests on it.', {
    swiftui: ['.help', swift('view/help(_:)')],
    compose: ['TooltipBox', compose('tooltip')],
    mui: ['Tooltip', mui('tooltip')],
    shadcn: ['Tooltip', shadcn('tooltip')],
  }),

  // Actions
  component('button', 'Button', 'Actions', 'Start the main action.', {
    node: 'button',
    swiftui: ['Button (.borderedProminent)', swift('button')],
    compose: ['Button', compose('button')],
    mui: ['Button (contained)', mui('button')],
    shadcn: ['Button', shadcn('button')],
  }),
  component('icon-button', 'Icon button', 'Actions', 'An action shown as a symbol alone.', {
    swiftui: ['Button with Image(systemName:)', swift('button')],
    compose: ['IconButton', compose('button')],
    mui: ['IconButton', mui('button')],
    shadcn: ['Button (size="icon")', shadcn('button')],
  }),
  component('fab', 'Floating action button', 'Actions', 'One main action that floats over the content.', {
    compose: ['FloatingActionButton', compose('fab')],
    mui: ['Fab', mui('floating-action-button')],
  }),
  component('chip', 'Chips', 'Actions', 'Small filters or choices in a row.', {
    node: 'chips',
    compose: ['FilterChip', compose('chip')],
    mui: ['Chip', mui('chip')],
    shadcn: ['Toggle', shadcn('toggle')],
  }),

  // Inputs
  component('text-field', 'Text field', 'Inputs', 'Enter a line of text.', {
    node: 'field',
    swiftui: ['TextField', swift('textfield')],
    compose: ['TextField', 'https://developer.android.com/develop/ui/compose/text/user-input'],
    mui: ['TextField', mui('text-field')],
    shadcn: ['Input', shadcn('input')],
  }),
  component('text-area', 'Text area', 'Inputs', 'Enter a few lines of text.', {
    swiftui: ['TextEditor', swift('texteditor')],
    compose: ['TextField (multi-line)', 'https://developer.android.com/develop/ui/compose/text/user-input'],
    mui: ['TextField (multiline)', mui('text-field')],
    shadcn: ['Textarea', shadcn('textarea')],
  }),
  component('switch', 'Switch', 'Inputs', 'Turn a setting on or off.', {
    node: 'toggle',
    swiftui: ['Toggle', swift('toggle')],
    compose: ['Switch', compose('switch')],
    mui: ['Switch', mui('switch')],
    shadcn: ['Switch', shadcn('switch')],
  }),
  component('checkbox', 'Checkbox', 'Inputs', 'Select one or more items.', {
    compose: ['Checkbox', compose('checkbox')],
    mui: ['Checkbox', mui('checkbox')],
    shadcn: ['Checkbox', shadcn('checkbox')],
  }),
  component('radio-group', 'Radio group', 'Inputs', 'Choose one of a few options, all visible.', {
    swiftui: ['Picker (.inline)', swift('picker')],
    compose: ['RadioButton', compose('radio-button')],
    mui: ['RadioGroup', mui('radio-button')],
    shadcn: ['Radio Group', shadcn('radio-group')],
  }),
  component('slider', 'Slider', 'Inputs', 'Pick a value in a range.', {
    swiftui: ['Slider', swift('slider')],
    compose: ['Slider', compose('slider')],
    mui: ['Slider', mui('slider')],
    shadcn: ['Slider', shadcn('slider')],
  }),
  component('stepper', 'Stepper', 'Inputs', 'Raise or lower a small number.', {
    node: 'stepper',
    swiftui: ['Stepper', swift('stepper')],
  }),
  component('picker', 'Select', 'Inputs', 'Choose one value from a menu.', {
    node: 'picker',
    swiftui: ['Picker (.menu)', swift('picker')],
    compose: ['ExposedDropdownMenuBox', compose('menu')],
    mui: ['Select', mui('select')],
    shadcn: ['Select', shadcn('select')],
  }),
  component('segmented-control', 'Segmented control', 'Inputs', 'Choose between a few visible options.', {
    node: 'seg',
    swiftui: ['Picker (.segmented)', swift('picker')],
    compose: ['SingleChoiceSegmentedButtonRow', compose('segmented-button')],
    mui: ['ToggleButtonGroup', mui('toggle-button')],
    shadcn: ['Toggle Group', shadcn('toggle-group')],
  }),
  component('date-picker', 'Date picker', 'Inputs', 'Choose a date from a calendar.', {
    swiftui: ['DatePicker', swift('datepicker')],
    compose: ['DatePicker', compose('datepickers')],
    mui: ['DatePicker (MUI X)', 'https://mui.com/x/react-date-pickers/date-picker/'],
    shadcn: ['Date Picker', shadcn('date-picker')],
  }),

  // Content
  component('list', 'List', 'Content', 'Scan a column of related items.', {
    node: 'list',
    swiftui: ['List', swift('list')],
    compose: ['ListItem', 'https://developer.android.com/develop/ui/compose/lists'],
    mui: ['List', mui('list')],
    shadcn: ['Item', shadcn('item')],
  }),
  component('card', 'Card', 'Content', 'Group a small piece of related content.', {
    node: 'card',
    swiftui: ['GroupBox', swift('groupbox')],
    compose: ['Card', compose('card')],
    mui: ['Card', mui('card')],
    shadcn: ['Card', shadcn('card')],
  }),
  component('table', 'Table', 'Content', 'Rows and columns of data.', {
    swiftui: ['Table', swift('table')],
    mui: ['Table', mui('table')],
    shadcn: ['Table', shadcn('table')],
  }),
  component('accordion', 'Expanding rows', 'Content', 'Rows that open to show more.', {
    swiftui: ['DisclosureGroup', swift('disclosuregroup')],
    mui: ['Accordion', mui('accordion')],
    shadcn: ['Accordion', shadcn('accordion')],
  }),
  component('carousel', 'Carousel', 'Content', 'Swipe through a few large items.', {
    swiftui: ['TabView (.page)', swift('pagetabviewstyle')],
    compose: ['HorizontalMultiBrowseCarousel', compose('carousel')],
    shadcn: ['Carousel', shadcn('carousel')],
  }),
  component('avatar', 'Avatar', 'Content', 'A person shown as a photo or initials.', {
    mui: ['Avatar', mui('avatar')],
    shadcn: ['Avatar', shadcn('avatar')],
  }),
  component('badge', 'Badge', 'Content', 'A count or status on an icon or item.', {
    swiftui: ['.badge', swift('view/badge(_:)')],
    compose: ['BadgedBox', compose('badges')],
    mui: ['Badge', mui('badge')],
    shadcn: ['Badge', shadcn('badge')],
  }),
  component('divider', 'Divider', 'Content', 'A thin line between groups.', {
    node: 'divider',
    swiftui: ['Divider', swift('divider')],
    compose: ['HorizontalDivider', compose('divider')],
    mui: ['Divider', mui('divider')],
    shadcn: ['Separator', shadcn('separator')],
  }),
  component('empty-state', 'Empty state', 'Content', 'Say why a screen is empty and what to do.', {
    node: 'empty',
    swiftui: ['ContentUnavailableView', swift('contentunavailableview')],
    shadcn: ['Empty', shadcn('empty')],
  }),

  // Feedback
  component('progress', 'Progress bar', 'Feedback', 'Show how much of a task is complete.', {
    node: 'progress',
    swiftui: ['ProgressView (linear)', swift('progressview')],
    compose: ['LinearProgressIndicator', compose('progress')],
    mui: ['LinearProgress', mui('progress')],
    shadcn: ['Progress', shadcn('progress')],
  }),
  component('spinner', 'Spinner', 'Feedback', 'Show that something is loading.', {
    swiftui: ['ProgressView', swift('progressview')],
    compose: ['CircularProgressIndicator', compose('progress')],
    mui: ['CircularProgress', mui('progress')],
    shadcn: ['Spinner', shadcn('spinner')],
  }),
  component('skeleton', 'Loading placeholder', 'Feedback', 'Gray shapes where content will load.', {
    swiftui: ['.redacted(reason: .placeholder)', swift('view/redacted(reason:)')],
    mui: ['Skeleton', mui('skeleton')],
    shadcn: ['Skeleton', shadcn('skeleton')],
  }),
  component('alert-banner', 'Inline message', 'Feedback', 'A message in the page about what just happened.', {
    node: 'banner',
    mui: ['Alert', mui('alert')],
    shadcn: ['Alert', shadcn('alert')],
  }),
];

export const componentById = Object.fromEntries(components.map((item) => [item.id, item]));

// Pages that explain where a sheet goes on each platform.
export const sheetSources = {
  swiftui: 'https://developer.apple.com/design/human-interface-guidelines/sheets',
  duo: 'https://developer.apple.com/videos/play/tech-talks/111466/?time=516',
  compact: 'https://developer.apple.com/documentation/swiftui/view/presentationcompactadaptation(_:)',
  inspector: 'https://developer.apple.com/documentation/swiftui/view/inspector(ispresented:content:)',
  'compose-material3': 'https://developer.android.com/develop/ui/compose/components/bottom-sheets',
  mui: 'https://mui.com/material-ui/react-drawer/',
  shadcn: 'https://ui.shadcn.com/docs/components/drawer',
};
