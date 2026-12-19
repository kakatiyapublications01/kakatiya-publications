import {
  collection,
  doc,
  getDocs,
  getDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
} from "firebase/firestore";
import { db } from "./config";
import { ensureAdminAuth } from "./auth";
import { Story, PublishStatus } from "@/types";
import { resolvePublicStorySlug } from "@/lib/server/story-slug.mjs";

const COLLECTION_NAME = "stories";

export async function getPublishedStories(): Promise<Story[]> {
  try {
    const q = query(
      collection(db, COLLECTION_NAME),
      where("status", "==", "published")
    );
    const snapshot = await getDocs(q);
    const docs = snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Story[];
    return docs.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
  } catch (err) {
    console.error("Error fetching published stories:", err);
    return [];
  }
}

export async function getAllStoriesAdmin(): Promise<Story[]> {
  await ensureAdminAuth();
  try {
    const q = query(collection(db, COLLECTION_NAME), orderBy("createdAt", "desc"));
    const snapshot = await getDocs(q);
    return snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Story[];
  } catch (err) {
    console.warn("Falling back to unindexed query for admin stories:", err);
    const fallbackQ = query(collection(db, COLLECTION_NAME));
    const snapshot = await getDocs(fallbackQ);
    const docs = snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...docSnap.data(),
    })) as Story[];
    return docs.sort((a, b) => {
      const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return timeB - timeA;
    });
  }
}

export async function getStoryBySlug(slug: string): Promise<Story | null> {
  return resolvePublicStorySlug(slug, async (id) => {
    const snapshot = await getDoc(doc(db, COLLECTION_NAME, id));
    return snapshot.exists() ? { id: snapshot.id, ...snapshot.data() } as Story : null;
  }, async (value) => {
    const snapshot = await getDocs(query(collection(db, COLLECTION_NAME), where("slug", "==", value)));
    if (snapshot.empty) return null;
    const result = snapshot.docs[0];
    return { id: result.id, ...result.data() } as Story;
  });
}

function sanitizeData<T extends Record<string, unknown>>(data: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

export async function createStory(
  data: Omit<Story, "id" | "createdAt" | "updatedAt">
): Promise<string> {
  await ensureAdminAuth();
  const cleanData = sanitizeData(data as unknown as Record<string, unknown>);
  const docRef = await addDoc(collection(db, COLLECTION_NAME), {
    ...cleanData,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  return docRef.id;
}

export async function updateStory(
  id: string,
  data: Partial<Omit<Story, "id" | "createdAt">>
): Promise<void> {
  await ensureAdminAuth();
  const cleanData = sanitizeData(data as unknown as Record<string, unknown>);
  const docRef = doc(db, COLLECTION_NAME, id);
  await updateDoc(docRef, {
    ...cleanData,
    updatedAt: new Date().toISOString(),
  });
}

export async function updateStoryStatus(id: string, status: PublishStatus): Promise<void> {
  await ensureAdminAuth();
  const docRef = doc(db, COLLECTION_NAME, id);
  await updateDoc(docRef, {
    status,
    updatedAt: new Date().toISOString(),
  });
}

export async function deleteStory(id: string): Promise<void> {
  await ensureAdminAuth();
  const docRef = doc(db, COLLECTION_NAME, id);
  await deleteDoc(docRef);
}
