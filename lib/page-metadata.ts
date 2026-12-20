import type { Metadata } from "next";

type PageMetadataInput = { title: string; description: string; path: string };

/**
 * Metadata for an inner page. A page's `openGraph` replaces the root layout's object (including the
 * app/opengraph-image.tsx image) and `twitter` is inherited as is, so both are set in full here.
 */
export function pageMetadata({ title, description, path }: PageMetadataInput): Metadata {
  const images = [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Philip Allotey, full-stack developer in Accra" }];
  return {
    title,
    description,
    openGraph: { title, description, url: path, siteName: "Philip Allotey", type: "website", images },
    twitter: { card: "summary_large_image", title, description, images }
  };
}
