import { getEggSafe, getItemSafe, getMutationName, getPlantSafe, isValidMutation } from '../../utils/game/catalogHelpers';
import { isRecord } from '../../utils/typeGuards';

// Display names for line slots, or null when the catalog does not know the id (or is not ready yet).
const nameOf = (o: unknown): string | null => (isRecord(o) && typeof o.name === 'string' && o.name ? o.name : null);

export const seedName = (species: string): string | null => nameOf(getPlantSafe(species)?.seed);
export const cropName = (species: string): string | null => nameOf(getPlantSafe(species)?.crop);
export const eggName = (eggId: string): string | null => nameOf(getEggSafe(eggId));
export const itemName = (itemId: string): string | null => nameOf(getItemSafe(itemId));
export const mutationName = (mutationId: string): string | null => (isValidMutation(mutationId) ? getMutationName(mutationId) : null);
