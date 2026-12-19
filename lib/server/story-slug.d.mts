export function slugBase(value: string): string;
export function reserveStorySlug(
  transaction: {
    getReservation(slug: string): Promise<string | null>;
    getLegacySlugOwner(slug: string, exceptId: string): Promise<string | null>;
    setReservation(slug: string, storyId: string): void;
  },
  title: string,
  preferred: string | undefined,
  storyId: string
): Promise<string>;
export function releaseStorySlug(
  transaction: { deleteReservation(slug: string, storyId: string): void },
  slug: string | undefined,
  storyId: string
): void;
export function resolvePublicStorySlug<T extends { status: string }>(
  slug: string,
  getById: (id: string) => Promise<T | null>,
  getBySlug: (slug: string) => Promise<T | null>
): Promise<T | null>;
