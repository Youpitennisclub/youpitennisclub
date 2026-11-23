import { createFileRoute } from "@tanstack/react-router";

import { SiteHeader } from "@/components/SiteHeader";

import sunsetWide from "@/assets/photos/sunset-wide.jpg.asset.json";
import sunsetPlayer from "@/assets/photos/sunset-player.jpg.asset.json";
import sunsetCourts from "@/assets/photos/sunset-courts.jpg.asset.json";
import p0 from "@/assets/photos/IMG_20260817_183942.jpg.asset.json";
import p1 from "@/assets/photos/IMG_20260820_182107.jpg.asset.json";
import p2 from "@/assets/photos/IMG_20260731_161002.jpg.asset.json";
import p3 from "@/assets/photos/IMG_20260820_181152.jpg.asset.json";
import p4 from "@/assets/photos/IMG_20260810_181645.jpg.asset.json";
import p5 from "@/assets/photos/IMG_20260708_203415.jpg.asset.json";
import p7 from "@/assets/photos/IMG_20260925_182943.jpg.asset.json";
import montage from "@/assets/videos/youpi-tennis-club-montage.mp4.asset.json";

const TITLE = "Photos — Youpi Tennis Club";
const DESCRIPTION =
  "Snapshots from the courts: training moments, club life and sunsets over Berlin's clay with Youpi Tennis Club.";

const PHOTOS = [
  {
    src: sunsetWide.url,
    alt: "Pink and orange sunset over the courts",
    wide: true,
  },
  {
    src: sunsetPlayer.url,
    alt: "Sweeping the clay under a glowing sky",
    wide: false,
  },
  {
    src: sunsetCourts.url,
    alt: "Fiery sunset framing our clay courts",
    wide: false,
  },
  { src: p0.url, alt: "Group drills and good vibes on clay", wide: false },
  { src: p1.url, alt: "Summer Camp 2026", wide: true },
  { src: p2.url, alt: "Smiles and racquets after a great session", wide: false },
  { src: p3.url, alt: "Warm-up by the Summer Camp", wide: false },
  { src: p4.url, alt: "Sunny clay courts waiting for us", wide: true },
  { src: p5.url, alt: "Golden evening light over the courts", wide: false },
  { src: p7.url, alt: "Flowers, clay and the winter dome", wide: true },
];

export const Route = createFileRoute("/photos")({
  head: () => ({
    meta: [
      { title: TITLE },
      { name: "description", content: DESCRIPTION },
      { property: "og:title", content: TITLE },
      { property: "og:description", content: DESCRIPTION },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "canonical", href: "https://youpitennisclub.com/photos" }],
  }),
  component: PhotosPage,
});

function PhotosPage() {
  return (
    <main className="min-h-screen">
      <SiteHeader />
      <section className="mx-auto max-w-6xl px-5 py-10 sm:px-6 sm:py-16">
        <div className="mb-9 max-w-3xl">
          <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-clay">Photos</p>
          <h1 className="mb-4 text-4xl font-display uppercase break-words sm:text-6xl">
            Life on <span className="text-pink">the courts</span>
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
            A few snapshots from training days and club life in Berlin — often chased by a beautiful sky.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 sm:gap-6">
          {PHOTOS.map((photo) => (
            <figure
              key={photo.src}
              className={photo.wide ? "overflow-hidden rounded-2xl border-2 border-ink/10 shadow-sm sm:col-span-2" : "overflow-hidden rounded-2xl border-2 border-ink/10 shadow-sm"}
            >
              <img
                src={photo.src}
                alt={photo.alt}
                loading="lazy"
                className={photo.wide ? "aspect-[4/3] w-full object-cover sm:aspect-[16/9]" : "aspect-[4/5] w-full object-cover"}
              />
              <figcaption className="px-4 py-3 text-sm font-medium text-ink/80">{photo.alt}</figcaption>
            </figure>
          ))}
          <figure className="overflow-hidden rounded-2xl border-2 border-ink/10 shadow-sm sm:col-span-2">
            <video src={montage.url} controls playsInline preload="metadata" aria-label="Summer Camp in action" className="aspect-video w-full" />
            <figcaption className="px-4 py-3 text-sm font-medium text-ink/80">Summer Camp in action</figcaption>
          </figure>
        </div>
      </section>
    </main>
  );
}
