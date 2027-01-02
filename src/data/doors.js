/** Real doors from a shop, with their listing photos. How a face is described: src/scene/doorLeaf.js. */
import LIST from './doors.json';

const photos = import.meta.glob('../doors/*.webp', { eager: true, query: '?inline', import: 'default' });
/** When the prices were read. */
export const CHECKED = '2027-01-02';
export const DOORS = LIST.map((d) => ({ ...d, photo: photos[`../doors/${d.id}.webp`] }));
export const GROUPS = ['Interior', 'Glass', 'Closet', 'Barn', 'Entrance'];

/** What is kept with a door of the house: everything but the photo and the shop's words. */
export const designOf = ({ photo, group, ...d }) => d;
export const photoOf = (design, state) => [...DOORS, ...(state?.settings.ownDoors || [])].find((d) => d.id === design?.id)?.photo || null;
