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
  return GENERIC_ERROR;
}

function generateSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
  return `${base || "story"}-${Date.now().toString(36)}`;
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
    const slug = slugInput || generateSlug(title);

    const docData: Record<string, unknown> = {
      title,
      slug,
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

    const docRef = await adminDb.collection("stories").add(docData);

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
    const updatePayload: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (data?.title !== undefined) {
      updatePayload.title = optionalString(data.title, "Title", 200) ?? "";
    }
    if (data?.slug !== undefined) {
      updatePayload.slug = optionalString(data.slug, "Slug", 200) ?? "";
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

    await adminDb.collection("stories").doc(storyId).update(updatePayload);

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
    await adminDb.collection("stories").doc(storyId).delete();

    revalidatePath("/");
    revalidatePath("/stories");
    revalidatePath("/admin/stories");

    return { success: true, id: storyId };
  } catch (err: unknown) {
    console.error("[actions/stories] delete failed:", err);
    return { success: false, error: toClientError(err) };
  }
}
