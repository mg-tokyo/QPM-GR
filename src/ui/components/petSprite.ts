import { getPetSpriteDataUrlWithMutations, onSpritesReady } from '../../sprite-v2/compat';

export interface PetSpriteOptions {
  size: number;
  /** Text shown until the sprite loads, e.g. a species monogram. */
  fallback?: string;
}

// Per-species pet Rive renders lazily, so the first URL can be ''. The img carries a
// `data-qpm-sprite` descriptor (compat.ts refreshMarkedSpriteElements fills it when the
// sprite lands) and stays hidden until it loads, so an empty src never shows a broken image.
export function createPetSprite(
  species: string,
  mutations: readonly string[] = [],
  options: PetSpriteOptions,
): HTMLElement {
  const { size, fallback } = options;
  const box = document.createElement('span');
  box.style.cssText =
    `display:inline-flex;align-items:center;justify-content:center;` +
    `width:${size}px;height:${size}px;flex-shrink:0;`;

  const img = document.createElement('img');
  img.dataset.qpmSprite = `pet:${species}:${mutations.join(',')}`;
  img.alt = '';
  img.draggable = false;
  img.style.cssText = `width:${size}px;height:${size}px;object-fit:contain;display:none;`;

  let fallbackEl: HTMLElement | null = null;
  if (fallback) {
    fallbackEl = document.createElement('span');
    fallbackEl.textContent = fallback;
    fallbackEl.style.cssText = 'font-size:12px;font-weight:700;line-height:1;';
    box.appendChild(fallbackEl);
  }

  img.addEventListener('load', () => {
    fallbackEl?.remove();
    fallbackEl = null;
    img.style.display = '';
  });
  box.appendChild(img);

  const url = getPetSpriteDataUrlWithMutations(species, [...mutations]);
  if (url) {
    img.src = url;
  } else {
    onSpritesReady(() => {
      const late = getPetSpriteDataUrlWithMutations(species, [...mutations]);
      if (late && !img.getAttribute('src')) img.src = late;
    });
  }
  return box;
}
