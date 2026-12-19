import Image from "next/image";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { Container } from "@/components/ui/container";
import { getStoryBySlug } from "@/lib/firebase/stories";
import { siteConfig } from "@/config/site";
import { StoryShareButtons } from "./share-buttons";

type Props = { params: Promise<{ slug: string }> };
const publicPath = (story: { slug?: string; id: string }) => `/stories/${encodeURIComponent(story.slug || story.id)}`;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const story = await getStoryBySlug(decodeURIComponent(slug));
  if (!story || story.status !== "published") return { title: "Story not found" };
  const description = (story.excerpt || story.content).replace(/<[^>]*>/g, "").slice(0, 200);
  const url = `${siteConfig.url}${publicPath(story)}`;
  const image = story.posterUrl || (story as typeof story & { imageUrl?: string }).imageUrl;
  return { title: story.title, description, alternates: { canonical: url }, openGraph: { type: "article", title: story.title, description, url, images: image ? [{ url: image }] : [] }, twitter: { card: image ? "summary_large_image" : "summary", title: story.title, description, images: image ? [image] : [] } };
}

export default async function StoryDetailPage({ params }: Props) {
  const { slug } = await params;
  const story = await getStoryBySlug(decodeURIComponent(slug));
  if (!story || story.status !== "published") notFound();
  const image = story.posterUrl || (story as typeof story & { imageUrl?: string }).imageUrl;
  const path = publicPath(story);
  return <div className="min-h-screen flex flex-col bg-white"><Header /><main className="flex-1 py-12 sm:py-16"><Container size="xl"><article className="mx-auto max-w-4xl space-y-8">
    <div className="space-y-4"><p className="text-xs font-bold uppercase tracking-widest text-[#C9A227]">{story.category}</p><h1 className="font-serif text-3xl sm:text-5xl font-bold leading-tight">{story.title}</h1><p className="text-sm text-[#555]">{story.author || "KakatiyaPulse Editorial Board"} · {story.date || story.createdAt?.slice(0, 10)}</p></div>
    {image ? <Image src={image} alt={story.title} width={1200} height={675} priority className="w-full aspect-[16/9] object-cover" /> : <div className="w-full aspect-[16/9] bg-[#F8F7F3] border border-[#E5E5E0]" aria-label="No story image" />}
    <div className="prose prose-lg max-w-none whitespace-pre-wrap" dangerouslySetInnerHTML={{ __html: story.content }} />
    <StoryShareButtons title={story.title} url={`${siteConfig.url}${path}`} />
  </article></Container></main><Footer /></div>;
}
