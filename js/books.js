// Book promos for the bottom banner. Add a future book by appending one entry.
// BOOKS_PROMO_ENABLED is the only switch: false takes every book out of the rotation.
export const BOOKS_PROMO_ENABLED = true;

export const BOOKS = [
  { title: 'Love Bug Critters', url: 'https://a.co/d/040I747u' },
  // The Last Vintage stays out of the banner until a live Amazon (a.co) link exists.
];

export const BOOK_PROMO_LINE = 'Cozy reads from Schwarze Spiele, the studio behind Petalspire';

/** Books currently allowed in the banner. Empty while the promo is off. */
export function promoBooks() {
  if (!BOOKS_PROMO_ENABLED) return [];
  return BOOKS.filter((b) => b && b.title && b.url);
}
