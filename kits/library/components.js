// The common patterns people can add to a screen. An omitted binding means this library
// has no direct equivalent to offer in that kit.
export const kits = {
  swiftui: { name: 'SwiftUI', targets: ['iphone', 'ipad', 'duo', 'mac'], source: 'https://developer.apple.com/documentation/swiftui' },
  'compose-material3': { name: 'Compose Material 3', targets: ['android-fold'], source: 'https://developer.android.com/reference/kotlin/androidx/compose/material3/package-summary' },
  mui: { name: 'Material UI', targets: ['web'], source: 'https://mui.com/material-ui/all-components/' },
  shadcn: { name: 'shadcn/ui', targets: ['web'], source: 'https://ui.shadcn.com/docs/components' },
};

const kitIds = Object.keys(kits);
function component(id, title, group, description, node, swift, compose, mui, shadcn) {
  const names = Object.fromEntries([swift, compose, mui, shadcn].flatMap((name, i) => name ? [[kitIds[i], name]] : []));
  return { id, title, group, description, node, names };
}

export const components = [
  component('navigation-bar', 'Navigation bar', 'Navigation', 'Title, back control, and screen actions.', 'nav', 'NavigationStack toolbar', 'TopAppBar', 'AppBar'),
  component('tab-bar', 'Tab bar', 'Navigation', 'Switch between the main sections of an app.', 'tabs', 'TabView', 'NavigationSuiteScaffold', 'BottomNavigation'),
  component('sidebar', 'Sidebar', 'Navigation', 'Keep a list of sections beside the content.', null, 'NavigationSplitView sidebar', 'ModalNavigationDrawer / PermanentNavigationDrawer', 'Drawer (permanent)', 'Sidebar'),
  component('tabs', 'Tabs', 'Navigation', 'Switch sections within a screen.', null, null, 'PrimaryTabRow', 'Tabs', 'Tabs'),
  component('bottom-sheet', 'Bottom sheet', 'Overlays', 'A panel for a short task within the current screen.', 'sheet', '.sheet', 'ModalBottomSheet', 'Drawer (bottom)', 'Sheet (bottom)'),
  component('side-panel', 'Side panel', 'Overlays', 'Show details or filters beside the current screen.', null, '.inspector', null, 'Drawer (right)', 'Sheet (right)'),
  component('dialog', 'Dialog', 'Overlays', 'Ask for a decision before continuing.', 'alert', '.alert', 'AlertDialog', 'Dialog', 'Dialog'),
  component('popover', 'Popover', 'Overlays', 'Show a small panel by the control that opened it.', null, '.popover', null, 'Popover', 'Popover'),
  component('button', 'Button', 'Controls', 'Start an action.', 'button', 'Button', 'Button', 'Button', 'Button'),
  component('text-field', 'Text field', 'Controls', 'Enter a line of text.', 'field', 'TextField', 'TextField', 'TextField', 'Input'),
  component('switch', 'Switch', 'Controls', 'Turn a setting on or off.', 'toggle', 'Toggle', 'Switch', 'Switch', 'Switch'),
  component('checkbox', 'Checkbox', 'Controls', 'Select one or more items.', null, null, 'Checkbox', 'Checkbox', 'Checkbox'),
  component('picker', 'Picker', 'Controls', 'Choose one value from a menu.', 'picker', 'Picker', null, 'Select', 'Select'),
  component('segmented-control', 'Segmented control', 'Controls', 'Choose between a few visible options.', 'seg', 'Picker (segmented)', 'SingleChoiceSegmentedButtonRow', 'ToggleButtonGroup', 'Toggle Group'),
  component('search-field', 'Search field', 'Controls', 'Find content on the screen or in the app.', null, '.searchable', 'SearchBar'),
  component('list', 'List', 'Content', 'Scan a column of related items.', 'list', 'List', 'LazyColumn', 'List'),
  component('card', 'Card', 'Content', 'Group a small piece of related content.', null, null, 'Card', 'Card', 'Card'),
  component('progress', 'Progress bar', 'Content', 'Show how much of a task is complete.', 'progress', 'ProgressView', 'LinearProgressIndicator', 'LinearProgress', 'Progress'),
];

export const componentById = Object.fromEntries(components.map((item) => [item.id, item]));

export const sheetSources = {
  swiftui: 'https://developer.apple.com/design/human-interface-guidelines/sheets',
  duo: 'https://developer.apple.com/videos/play/tech-talks/111466/?time=516',
  compact: 'https://developer.apple.com/documentation/swiftui/view/presentationcompactadaptation(_:)',
  inspector: 'https://developer.apple.com/documentation/swiftui/view/inspector(ispresented:content:)',
  'compose-material3': 'https://developer.android.com/develop/ui/compose/components/bottom-sheets',
  mui: 'https://mui.com/material-ui/api/drawer/',
  shadcn: 'https://ui.shadcn.com/docs/components/sheet',
};
