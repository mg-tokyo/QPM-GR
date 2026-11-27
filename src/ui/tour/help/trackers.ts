import type { HelpPanelDefinition } from '../types';

export const xpTrackerHelp: HelpPanelDefinition = {
  windowId: 'trackers-v2-xp',
  groups: [
    {
      id: 'xp-tracking',
      label: 'XP Tracking',
      cards: [
        {
          id: 'how-xp-works',
          icon: { kind: 'emoji', value: '\u2728' },
          title: 'How XP works',
          body: 'Your team earns a base 3,600 XP per hour. Pets with XP abilities add bonus XP on top of that. The summary strip shows the full breakdown.',
          showMeSelector: '[data-tour="xp-summary"]',
        },
        {
          id: 'progress-cards',
          icon: { kind: 'emoji', value: '\uD83D\uDCCA' },
          title: 'Progress cards',
          body: 'Each card shows a pet\'s current STR level, XP progress bar, percentage to next level, and max STR. Fully levelled pets show a star badge.',
          showMeSelector: '[data-tour="xp-pet-cards"]',
        },
        {
          id: 'time-estimates',
          icon: { kind: 'emoji', value: '\u23F1\uFE0F' },
          title: 'Time estimates',
          body: 'Time chips show countdowns to the next STR level and max. Feeds per level tells you how many feeds are needed before the next level-up.',
        },
      ],
    },
    {
      id: 'near-max',
      label: 'Near Max',
      cards: [
        {
          id: 'near-max-scanner',
          icon: { kind: 'emoji', value: '\uD83C\uDFC6' },
          title: 'Near-max scanner',
          body: 'Scans your active team, inventory, and hutch for pets close to max level. Results are sorted by XP remaining — closest to max first.',
          showMeSelector: '[data-tour="xp-near-max"]',
        },
        {
          id: 'swap-pets',
          icon: { kind: 'emoji', value: '\uD83D\uDD04' },
          title: 'Swap pets in',
          body: 'Hit Swap on an inventory or hutch pet to pick an active slot. The tracker sends the swap automatically — no need to open your inventory.',
        },
        {
          id: 'xp-potions',
          icon: { kind: 'emoji', value: '\uD83E\uDDEA' },
          title: 'XP Potions',
          body: 'If you have XP Potions, a potion chip appears on eligible pets. Hover it to preview the XP gain on the progress bar, click to use.',
        },
      ],
    },
  ],
};

export const turtleTimerHelp: HelpPanelDefinition = {
  windowId: 'trackers-v2-turtle',
  groups: [
    {
      id: 'timers',
      label: 'Timers',
      cards: [
        {
          id: 'how-turtle-boosts-work',
          icon: { kind: 'emoji', value: '\uD83D\uDC22' },
          title: 'How turtle boosts work',
          body: 'Turtles with Plant Growth Boost or Egg Growth Boost abilities speed up growing times. Their strength determines the rate — stronger turtles cut more time per hour.',
          showMeSelector: '[data-tour="turtle-contributions"]',
        },
        {
          id: 'eta-countdown',
          icon: { kind: 'emoji', value: '\u23F1\uFE0F' },
          title: 'ETA countdown',
          body: 'The large timer shows adjusted time remaining with turtle boosts factored in. Below it you can see the natural time without turtles and how many minutes are saved.',
          showMeSelector: '[data-tour="turtle-dynamic"]',
        },
        {
          id: 'focus-modes',
          icon: { kind: 'emoji', value: '\uD83C\uDFAF' },
          title: 'Focus modes',
          body: 'Latest tracks the last crop to finish, earliest tracks the first. Use specific to pin a single plant or egg and watch its countdown.',
          showMeSelector: '[data-tour="turtle-focus"]',
        },
      ],
    },
    {
      id: 'turtles',
      label: 'Turtles',
      cards: [
        {
          id: 'contribution-rates',
          icon: { kind: 'emoji', value: '\u26A1' },
          title: 'Boost rates',
          body: 'Each turtle shows minutes saved per hour. Higher-strength turtles contribute more. The combined rate is shown at the top of the list.',
          showMeSelector: '[data-tour="turtle-contributions"]',
        },
        {
          id: 'hunger-activity',
          icon: { kind: 'emoji', value: '\uD83C\uDF56' },
          title: 'Hunger and activity',
          body: 'Turtles stop boosting when hungry. The hunger column shows each turtle\'s food level — keep them above 2% to maintain the speed boost.',
        },
        {
          id: 'plant-vs-egg',
          icon: { kind: 'emoji', value: '\uD83E\uDD5A' },
          title: 'Plants vs eggs',
          body: 'Plant boost turtles and egg boost turtles work independently. Use the tab bar to switch between them and see separate countdowns.',
          showMeSelector: '[data-tour="turtle-tabs"]',
        },
      ],
    },
  ],
};

export const cropBoostHelp: HelpPanelDefinition = {
  windowId: 'crop-boost-tracker',
  groups: [
    {
      id: 'tracking',
      label: 'Tracking',
      cards: [
        {
          id: 'how-boosts-work',
          icon: { kind: 'emoji', value: '\uD83D\uDC3E' },
          title: 'How crop boosts work',
          body: 'Pets with a crop size ability randomly increase crop size each minute. Only one boost fires per proc — they don\'t stack.',
        },
        {
          id: 'progress-stats',
          icon: { kind: 'emoji', value: '\uD83D\uDCCA' },
          title: 'Progress overview',
          body: 'The stats card shows total crops, how many are at max, how many still need boosts, and your completion percentage.',
          showMeSelector: '[data-tour="cropboost-stats"]',
        },
        {
          id: 'time-estimates',
          icon: { kind: 'emoji', value: '\u23F0' },
          title: 'Time estimates',
          body: 'Time ranges are based on your boost pets\' proc rates. The range shows best-case to worst-case scenarios — RNG means actual times vary.',
          showMeSelector: '[data-tour="cropboost-estimate"]',
        },
        {
          id: 'boost-pets',
          icon: { kind: 'emoji', value: '\uD83D\uDC3E' },
          title: 'Boost pets',
          body: 'The header lists which pets are contributing crop size boosts and their effective percentage per proc.',
          showMeSelector: '[data-tour="cropboost-pets"]',
        },
      ],
    },
    {
      id: 'filtering',
      label: 'Filtering',
      cards: [
        {
          id: 'species-filter',
          icon: { kind: 'emoji', value: '\uD83C\uDF3B' },
          title: 'Filter by species',
          body: 'Use the dropdown to show only one crop type. The table and estimates update to match.',
          showMeSelector: '[data-tour="cropboost-filter"]',
        },
        {
          id: 'detail-toggle',
          icon: { kind: 'emoji', value: '\uD83D\uDCCB' },
          title: 'Simple vs detailed',
          body: 'Simple view shows next-boost time ranges. Detailed view adds percentile breakdowns and received-vs-needed counts.',
          showMeSelector: '[data-tour="cropboost-toggle"]',
        },
      ],
    },
  ],
};

export const pityTrackerHelp: HelpPanelDefinition = {
  windowId: 'trackers-v2-pity',
  groups: [
    {
      id: 'pity',
      label: 'Bad Luck Protection',
      cards: [
        {
          id: 'how-pity-works',
          icon: { kind: 'sprite', value: 'sprite/ui/SeedIcon' },
          title: 'How the counter works',
          body: 'Every crop grown and egg hatched is a pull. A miss adds 1 to that outcome\'s counter, a hit resets it, and at the threshold the game forces the outcome.',
          showMeSelector: '[data-tour="pity-rows"]',
        },
        {
          id: 'guaranteed-pill',
          icon: { kind: 'sprite', value: 'sprite/ui/MutationRainbow' },
          title: 'Guaranteed next pull',
          body: 'A green pill on a row means the counter is one short of the threshold: the next pull of that item gets the outcome. The hub tile counts these as "due".',
        },
        {
          id: 'counts-source',
          icon: { kind: 'sprite', value: 'sprite/ui/EggIconColor' },
          title: 'Game counts vs QPM counts',
          body: 'When the game sends its own counters, the numbers are exact. Otherwise QPM estimates them from the pulls it watched and your account\'s start date.',
          showMeSelector: '[data-tour="pity-source"]',
        },
      ],
    },
  ],
};
