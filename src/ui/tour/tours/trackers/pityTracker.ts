import type { TourDefinition } from '../../types';

export const pityTrackerTour: TourDefinition = {
  windowId: 'trackers-v2-pity',
  label: 'Pity Tracker',
  category: 'trackers',
  version: 1,
  steps: [
    {
      id: 'source',
      selector: '[data-tour="pity-source"]',
      title: 'Where the numbers come from',
      body: 'The first chip says whether these counts come straight from the game or from pulls QPM watched. The second shows when your account\'s counters started.',
      placement: 'bottom',
    },
    {
      id: 'track',
      selector: '[data-tour="pity-track"]',
      title: 'Pick what to track',
      body: 'Turn seeds, eggs or capsules on or off. Only the kinds you track are listed below.',
      placement: 'bottom',
    },
    {
      id: 'rows',
      selector: '[data-tour="pity-rows"]',
      title: 'Watch the bars fill',
      body: 'Each bar fills toward the pull where the game forces that outcome. A green "Guaranteed next pull" pill means your next one is forced.',
      placement: 'auto',
    },
    {
      id: 'reference',
      selector: '[data-tour="pity-tabs"]',
      title: 'Look up any threshold',
      body: 'The Reference tab lists every plant, egg and capsule with the pull each rare outcome is guaranteed by.',
      placement: 'bottom',
    },
  ],
};
