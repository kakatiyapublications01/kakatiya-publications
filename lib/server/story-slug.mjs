export function slugBase(value) {
  return value.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 180) || "story";
}

// transaction must expose reservation reads/writes backed by the active Firestore transaction.
export async function reserveStorySlug(transaction, title, preferred, storyId) {
  const base = slugBase(preferred || title);
  for (let suffix = 0; suffix < 1000; suffix++) {
    const slug = suffix ? `${base}-${suffix}` : base;
    const owner = await transaction.getReservation(slug);
    const legacyOwner = owner === null ? await transaction.getLegacySlugOwner(slug, storyId) : null;
    if ((owner === null || owner === storyId) && legacyOwner === null) {
      transaction.setReservation(slug, storyId);
      return slug;
    }
    if (preferred) throw new Error("That story URL is already in use.");
  }
  throw new Error("Unable to generate a unique story URL.");
}

export function releaseStorySlug(transaction, slug, storyId) {
  if (slug) transaction.deleteReservation(slug, storyId);
}

export async function resolvePublicStorySlug(slug, getById, getBySlug) {
  const byId = await getById(slug);
  const story = byId || await getBySlug(slug);
  return story?.status === "published" ? story : null;
}
