"use server";

import { revalidatePath } from "next/cache";
import { adminDb, requireAdmin } from "@/lib/firebase/admin";
import { AuthorizationError } from "@/lib/server/authorization";
import {
  optionalEnum,
  optionalString,
  optionalUrl,
  requiredId,
  requiredString,
  ValidationError,
} from "@/lib/server/input-validation";
import { PublishStatus, Story } from "@/types";
import { reserveStorySlug, releaseStorySlug } from "@/lib/server/story-slug.mjs";

export interface StoryActionResponse {
  success: boolean;
  id?: string;
  error?: string;
}

const GENERIC_ERROR = "Unable to complete the request.";
const CATEGORIES: readonly Story["category"][] = [
  "Editorial",
  "Message",
  "Cultural",
  "Feature",
  "Event",
];
const STATUSES: readonly PublishStatus[] = ["published", "draft", "archived"];

function toClientError(err: unknown): string {
  if (err instanceof AuthorizationError) return "Unauthorized.";
  if (err instanceof ValidationError) return err.message;
  if (err instanceof Error && err.message === "That story URL is already in use.") return err.message;
  return GENERIC_ERROR;
}

function slugTransaction(transaction: FirebaseFirestore.Transaction) {
  const reservations = adminDb.collection("storySlugReservations");
  const stories = adminDb.collection("stories");
  const observedOwners = new Map<string, string | null>();
  return {
    getReservation: async (slug: string) => {
      const reservation = await transaction.get(reservations.doc(slug));
      const owner = reservation.exists ? String(reservation.get("storyId")) : null;
      observedOwners.set(slug, owner);
      return owner;
    },
    getLegacySlugOwner: async (slug: string, exceptId: string) => {
      const matches = await transaction.get(stories.where("slug", "==", slug).limit(2));
      return matches.docs.find((doc) => doc.id !== exceptId)?.id ?? null;
    },
    setReservation: (slug: string, storyId: string) => transaction.set(reservations.doc(slug), { storyId }),
    deleteReservation: (slug: string, storyId: string) => {
      if (observedOwners.get(slug) === storyId) transaction.delete(reservations.doc(slug));
    },
  };
}

export async function createStoryAction(
  idToken: string,
  data: {
    title: string;
    slug?: string;
    posterUrl?: string;
    content: string;
    excerpt: string;
    category: Story["category"];
    date: string;
    author?: string;
    status: PublishStatus;
  }
): Promise<StoryActionResponse> {
  try {
    // Authorization must happen before any privileged work.
    await requireAdmin(idToken);

    const title = requiredString(data?.title, "Story title", 200);
    const content = requiredString(data?.content, "Story content", 200_000);
    const excerpt = optionalString(data?.excerpt, "Excerpt", 2_000);
    const category = optionalEnum(data?.category, CATEGORIES, "Category");
    const status = optionalEnum(data?.status, STATUSES, "Status") ?? "published";
    const date = optionalString(data?.date, "Date", 40);
    const author = optionalString(data?.author, "Author", 200);
    const posterUrl = optionalUrl(data?.posterUrl, "Poster URL");
    const slugInput = optionalString(data?.slug, "Slug", 200);

    const now = new Date().toISOString();
    const docData: Record<string, unknown> = {
      title,
      posterUrl: posterUrl || "",
      content,
      excerpt: excerpt || content.slice(0, 150) + "...",
      category: category ?? "Editorial",
      date: date || now.split("T")[0],
      author: author || "KakatiyaPulse Editorial Board",
      status,
      createdAt: now,
      updatedAt: now,
    };

    const docRef = adminDb.collection("stories").doc();
    await adminDb.runTransaction(async (transaction) => {
      const slug = await reserveStorySlug(slugTransaction(transaction), title, slugInput, docRef.id);
      transaction.set(docRef, { ...docData, slug });
    });

    revalidatePath("/");
    revalidatePath("/stories");
    revalidatePath("/admin/stories");

    return { success: true, id: docRef.id };
  } catch (err: unknown) {
    console.error("[actions/stories] create failed:", err);
    return { success: false, error: toClientError(err) };
  }
}

export async function updateStoryAction(
  idToken: string,
  id: string,
  data: Partial<Omit<Story, "id" | "createdAt">>
): Promise<StoryActionResponse> {
  try {
    await requireAdmin(idToken);

    const storyId = requiredId(id, "Story ID");
    const storyRef = adminDb.collection("stories").doc(storyId);
    const updatePayload: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (data?.title !== undefined) {
      updatePayload.title = optionalString(data.title, "Title", 200) ?? "";
    }
    if (data?.posterUrl !== undefined) {
      updatePayload.posterUrl = optionalUrl(data.posterUrl, "Poster URL") ?? "";
    }
    if (data?.content !== undefined) {
      updatePayload.content = optionalString(data.content, "Content", 200_000) ?? "";
    }
    if (data?.excerpt !== undefined) {
      updatePayload.excerpt = optionalString(data.excerpt, "Excerpt", 2_000) ?? "";
    }
    if (data?.category !== undefined) {
      updatePayload.category = optionalEnum(data.category, CATEGORIES, "Category");
    }
    if (data?.date !== undefined) {
      updatePayload.date = optionalString(data.date, "Date", 40) ?? "";
    }
    if (data?.author !== undefined) {
      updatePayload.author = optionalString(data.author, "Author", 200) ?? "";
    }
    if (data?.status !== undefined) {
      updatePayload.status = optionalEnum(data.status, STATUSES, "Status");
    }

    await adminDb.runTransaction(async (transaction) => {
      const current = await transaction.get(storyRef);
      if (!current.exists) throw new ValidationError("Story not found.");
      const slugTx = slugTransaction(transaction);
      const previousSlug = current.get("slug");
      const previousOwner = previousSlug ? await slugTx.getReservation(String(previousSlug)) : null;
      if (data?.slug !== undefined && data.slug !== current.get("slug")) {
        const nextSlug = await reserveStorySlug(slugTx, String(data.title || current.get("title") || "story"), optionalString(data.slug, "Slug", 200), storyId);
        if (previousSlug && previousSlug !== nextSlug && previousOwner === storyId) releaseStorySlug(slugTx, String(previousSlug), storyId);
        updatePayload.slug = nextSlug;
      } else if (previousSlug && previousOwner === null) {
        // Backfill a missing reservation for legacy stories without changing their URL.
        slugTx.setReservation(String(previousSlug), storyId);
      }
      transaction.update(storyRef, updatePayload);
    });

    revalidatePath("/");
    revalidatePath("/stories");
    revalidatePath("/admin/stories");

    return { success: true, id: storyId };
  } catch (err: unknown) {
    console.error("[actions/stories] update failed:", err);
    return { success: false, error: toClientError(err) };
  }
}

export async function updateStoryStatusAction(
  idToken: string,
  id: string,
  status: PublishStatus
): Promise<StoryActionResponse> {
  try {
    await requireAdmin(idToken);

    const storyId = requiredId(id, "Story ID");
    const nextStatus = optionalEnum(status, STATUSES, "Status");
    if (nextStatus === undefined) {
      throw new ValidationError("Status is required.");
    }

    await adminDb.collection("stories").doc(storyId).update({
      status: nextStatus,
      updatedAt: new Date().toISOString(),
    });

    revalidatePath("/");
    revalidatePath("/stories");
    revalidatePath("/admin/stories");

    return { success: true, id: storyId };
  } catch (err: unknown) {
    console.error("[actions/stories] status update failed:", err);
    return { success: false, error: toClientError(err) };
  }
}

export async function deleteStoryAction(
  idToken: string,
  id: string
): Promise<StoryActionResponse> {
  try {
    await requireAdmin(idToken);

    const storyId = requiredId(id, "Story ID");
    const storyRef = adminDb.collection("stories").doc(storyId);
    await adminDb.runTransaction(async (transaction) => {
      const story = await transaction.get(storyRef);
      if (!story.exists) return;
      const slug = story.get("slug");
      if (slug) {
        const slugTx = slugTransaction(transaction);
        const owner = await slugTx.getReservation(String(slug));
        if (owner === storyId) releaseStorySlug(slugTx, String(slug), storyId);
      }
      transaction.delete(storyRef);
    });

    revalidatePath("/");
    revalidatePath("/stories");
    revalidatePath("/admin/stories");

    return { success: true, id: storyId };
  } catch (err: unknown) {
    console.error("[actions/stories] delete failed:", err);
    return { success: false, error: toClientError(err) };
  }
}
