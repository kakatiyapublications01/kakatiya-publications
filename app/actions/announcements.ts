"use server";

import { revalidatePath } from "next/cache";
import { adminDb, requireAdmin } from "@/lib/firebase/admin";
import { AuthorizationError } from "@/lib/server/authorization";
import {
  optionalBoolean,
  optionalString,
  optionalUrl,
  requiredId,
  requiredString,
  ValidationError,
} from "@/lib/server/input-validation";

export interface AnnouncementActionResponse {
  success: boolean;
  id?: string;
  error?: string;
}

const GENERIC_ERROR = "Unable to complete the request.";

function toClientError(err: unknown): string {
  if (err instanceof AuthorizationError) return "Unauthorized.";
  if (err instanceof ValidationError) return err.message;
  return GENERIC_ERROR;
}

export async function createAnnouncementAction(
  idToken: string,
  data: {
    title: string;
    content: string;
    imageUrl?: string;
    isActive?: boolean;
    authorName?: string;
  }
): Promise<AnnouncementActionResponse> {
  try {
    // Authorization must happen before any privileged work.
    await requireAdmin(idToken);

    const title = requiredString(data?.title, "Title", 200);
    const content = requiredString(data?.content, "Content", 100_000);
    const imageUrl = optionalUrl(data?.imageUrl, "Image URL");
    const authorName = optionalString(data?.authorName, "Author name", 200);
    const isActive = optionalBoolean(data?.isActive, "isActive");

    const now = new Date().toISOString();
    const docData: Record<string, unknown> = {
      title,
      content,
      isActive: isActive !== false,
      createdAt: now,
      updatedAt: now,
    };

    if (imageUrl) {
      docData.imageUrl = imageUrl;
    }
    if (authorName) {
      docData.authorName = authorName;
    }

    const docRef = await adminDb.collection("announcements").add(docData);

    revalidatePath("/");
    revalidatePath("/admin/announcements");

    return { success: true, id: docRef.id };
  } catch (err: unknown) {
    console.error("[actions/announcements] create failed:", err);
    return { success: false, error: toClientError(err) };
  }
}

export async function updateAnnouncementAction(
  idToken: string,
  id: string,
  data: {
    title?: string;
    content?: string;
    imageUrl?: string | null;
    isActive?: boolean;
    authorName?: string;
  }
): Promise<AnnouncementActionResponse> {
  try {
    await requireAdmin(idToken);

    const announcementId = requiredId(id, "Announcement ID");
    const updatePayload: Record<string, unknown> = {
      updatedAt: new Date().toISOString(),
    };

    if (data?.title !== undefined) {
      updatePayload.title = optionalString(data.title, "Title", 200) ?? "";
    }
    if (data?.content !== undefined) {
      updatePayload.content = optionalString(data.content, "Content", 100_000) ?? "";
    }
    if (data?.imageUrl === null) {
      updatePayload.imageUrl = null;
    } else if (data?.imageUrl !== undefined) {
      updatePayload.imageUrl = optionalUrl(data.imageUrl, "Image URL") ?? "";
    }
    if (data?.isActive !== undefined) {
      updatePayload.isActive = optionalBoolean(data.isActive, "isActive");
    }
    if (data?.authorName !== undefined) {
      updatePayload.authorName = optionalString(data.authorName, "Author name", 200) ?? "";
    }

    await adminDb.collection("announcements").doc(announcementId).update(updatePayload);

    revalidatePath("/");
    revalidatePath("/admin/announcements");

    return { success: true, id: announcementId };
  } catch (err: unknown) {
    console.error("[actions/announcements] update failed:", err);
    return { success: false, error: toClientError(err) };
  }
}

export async function toggleAnnouncementActiveAction(
  idToken: string,
  id: string,
  isActive: boolean
): Promise<AnnouncementActionResponse> {
  try {
    await requireAdmin(idToken);

    const announcementId = requiredId(id, "Announcement ID");
    const active = optionalBoolean(isActive, "isActive");
    if (active === undefined) {
      throw new ValidationError("isActive is required.");
    }

    await adminDb.collection("announcements").doc(announcementId).update({
      isActive: active,
      updatedAt: new Date().toISOString(),
    });

    revalidatePath("/");
    revalidatePath("/admin/announcements");

    return { success: true, id: announcementId };
  } catch (err: unknown) {
    console.error("[actions/announcements] toggle failed:", err);
    return { success: false, error: toClientError(err) };
  }
}

export async function deleteAnnouncementAction(
  idToken: string,
  id: string
): Promise<AnnouncementActionResponse> {
  try {
    await requireAdmin(idToken);

    const announcementId = requiredId(id, "Announcement ID");
    await adminDb.collection("announcements").doc(announcementId).delete();

    revalidatePath("/");
    revalidatePath("/admin/announcements");

    return { success: true, id: announcementId };
  } catch (err: unknown) {
    console.error("[actions/announcements] delete failed:", err);
    return { success: false, error: toClientError(err) };
  }
}
