// The longer information card for Layout (SPEC.md 7.16, lines 598-604).
// Pure: builds one card with a footing on every line covering targets and oldest OS,
// component catalog, navigation, existing screens, what changes what fits
// (largest text size, right to left, longest language) and what is fixed
// (brand rules, design system rules, accessibility standard).

import * as R from './record.js';
import { deviceName, featureTargets } from './targets.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function targetsLine(record, settings) {
  const ground = record?.stage?.ground;
  const targets = featureTargets(record, settings, R.effects);
  const stackMatch = (ground?.stack ?? []).find((x) => /platform|target|os/i.test(x.k));
  if (!targets.length) {
    return {
      key: 'targets',
      label: 'Targets and oldest OS',
      value: stackMatch?.v ?? 'No target set for this project yet',
      footing: stackMatch?.footing ?? 'assumed',
      ref: stackMatch?.ref ?? null,
    };
  }
  const withOs = targets.every((t) => Boolean(t.min_os));
  const text = targets.map((t) => (t.min_os ? `${deviceName(t.id)} (${t.min_os})` : deviceName(t.id))).join(', ');
  return {
    key: 'targets',
    label: 'Targets and oldest OS',
    value: withOs ? text : `${text}. Oldest OS not set for every target`,
    footing: stackMatch?.footing ?? (withOs ? 'stated' : 'assumed'),
    ref: stackMatch?.ref ?? (withOs ? 'playout.json' : null),
  };
}

function catalogLine(ground) {
  const list = ground?.catalog ?? [];
  if (!list.length) {
    return {
      key: 'catalog',
      label: 'Component catalog',
      value: 'Not gathered yet. Run ground first',
      footing: 'assumed',
      ref: null,
    };
  }
  const counts = { sdk: 0, 'design-system': 0, custom: 0 };
  for (const item of list) if (Object.hasOwn(counts, item.kind)) counts[item.kind] += 1;
  const parts = [
    counts['design-system'] ? `${counts['design-system']} design system` : null,
    counts.sdk ? `${counts.sdk} SDK` : null,
    counts.custom ? `${counts.custom} custom` : null,
  ].filter(Boolean);
  const footing = list.some((c) => c.footing === 'read') ? 'read'
    : list.some((c) => c.footing === 'stated') ? 'stated' : 'assumed';
  const ref = list.find((c) => c.ref)?.ref ?? null;
  return {
    key: 'catalog',
    label: 'Component catalog',
    value: `${plural(list.length, 'component')}${parts.length ? `: ${parts.join(', ')}` : ''}`,
    footing,
    ref,
  };
}

function navigationLine(ground) {
  const nav = ground?.navigation;
  if (!nav) {
    return {
      key: 'navigation',
      label: 'Navigation',
      value: 'Not gathered yet',
      footing: 'assumed',
      ref: null,
    };
  }
  const places = nav.places?.length ? `: ${nav.places.join(', ')}` : '';
  return {
    key: 'navigation',
    label: 'Navigation',
    value: `${nav.pattern}${places}`,
    footing: nav.footing ?? 'assumed',
    ref: nav.ref ?? null,
  };
}

function existingScreensLine(ground) {
  const list = ground?.existing_screens ?? [];
  if (!list.length) {
    return {
      key: 'existing_screens',
      label: 'Existing screens',
      value: 'None read yet. New screens follow platform defaults',
      footing: 'assumed',
      ref: null,
    };
  }
  const footing = list.some((s) => s.footing === 'read') ? 'read'
    : list.some((s) => s.footing === 'stated') ? 'stated' : 'assumed';
  return {
    key: 'existing_screens',
    label: 'Existing screens',
    value: list.map((s) => (s.layout ? `${s.name}: ${s.layout}` : s.name)).join('; '),
    footing,
    ref: list.find((s) => s.ref)?.ref ?? null,
  };
}

function fromField(field, key, label, fallbackValue) {
  if (field?.v) {
    return { key, label, value: field.v, footing: field.footing ?? 'assumed', ref: field.ref ?? null };
  }
  return { key, label, value: fallbackValue, footing: 'assumed', ref: null };
}

function designSystemLine(ground) {
  if (ground?.fixed?.design_system?.v) {
    return fromField(ground.fixed.design_system, 'design_system', 'Design system', '');
  }
  const match = (ground?.stack ?? []).find((x) => /design system|ui framework|component/i.test(x.k));
  if (match) {
    return { key: 'design_system', label: 'Design system', value: match.v, footing: match.footing, ref: match.ref ?? null };
  }
  return {
    key: 'design_system',
    label: 'Design system',
    value: 'Not stated. Assumed platform SDK and custom components allowed',
    footing: 'assumed',
    ref: null,
  };
}

/**
 * Builds the longer information card model from a feature record and project settings.
 * Always returns all 6 SPEC.md 7.16 areas as structured groups, with a footing on every line.
 */
export function buildInfoCard(record, settings = {}) {
  const ground = record?.stage?.ground ?? null;
  const supports = ground?.supports ?? {};
  const fixed = ground?.fixed ?? {};

  const groups = [
    {
      id: 'app',
      title: 'Targets, components and structure',
      lines: [
        targetsLine(record, settings),
        catalogLine(ground),
        navigationLine(ground),
        existingScreensLine(ground),
      ],
    },
    {
      id: 'fits',
      title: 'What changes what fits',
      lines: [
        fromField(supports.text_size, 'text_size', 'Largest text size', 'Not stated. Assumed to grow with system text size'),
        fromField(supports.rtl, 'rtl', 'Right to left', 'Not stated. Assumed left to right only'),
        fromField(supports.longest_language, 'longest_language', 'Longest language', 'Not stated. Assumed English'),
      ],
    },
    {
      id: 'fixed',
      title: 'What is fixed',
      lines: [
        fromField(fixed.brand, 'brand', 'Brand', 'Not stated. Assumed lo-fi monochrome layout'),
        designSystemLine(ground),
        fromField(fixed.accessibility, 'accessibility', 'Accessibility', 'Not stated. Assumed platform defaults (44 pt Apple, 48 dp Android)'),
      ],
    },
  ];

  const all = groups.flatMap((g) => g.lines);
  const counts = {
    read: all.filter((l) => l.footing === 'read').length,
    stated: all.filter((l) => l.footing === 'stated').length,
    assumed: all.filter((l) => l.footing === 'assumed').length,
    total: all.length,
  };

  return {
    footingLine: record ? R.footingLine(record) : 'No repository was read.',
    hasGround: Boolean(ground),
    groups,
    lines: all,
    counts,
  };
}
