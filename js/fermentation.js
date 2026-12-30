// Orchard cider and the Fermentation Stand. Prices and times are named constants in js/data.js.
export { CIDER, FERMENT } from './data.js';
export const isCider = (id) => typeof id === 'string' && (id.startsWith('cider_') || id.startsWith('hard_'));
