import type { Metadata, Viewport } from "next";
import "../globals.css";
import { BOOT } from "@/lib/boot";

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: [{ media: "(prefers-color-scheme: light)", color: "#ffffff" }, { media: "(prefers-color-scheme: dark)", color: "#13201d" }] };
export function generateStaticParams() { return [{ lang: "en" }, { lang: "az" }]; }
export async function generateMetadata({ params }: { params: Promise<{ lang: string }> }): Promise<Metadata> {
  const az = (await params).lang === "az", base = process.env.BASE_PATH ?? "", image = { url: `${base}/og.jpg`, width: 1200, height: 630, alt: az ? "Bakının üç ölçülü xəritəsi" : "Three-dimensional map of Baku" };
  return { ...(process.env.SITE_URL ? { metadataBase: new URL(process.env.SITE_URL) } : {}), icons: { icon: `${base}/icon.svg`, apple: `${base}/icon-180.png` }, manifest: `${base}/manifest.webmanifest`,
    openGraph: { type: "website", siteName: "SafeSteps Baku", locale: az ? "az_AZ" : "en_GB", images: [image] }, twitter: { card: "summary_large_image", images: [image.url] }, title: { default: "SafeSteps Baku", template: "%s · SafeSteps Baku" }, description: az ? "Bakıda uşaqlar üçün ekoloji mühit xəritəsi: təhlükəsiz marşrutlar, məktəb ətrafı, hava, ağaclar və keçidlər." : "An environmental map of Baku for children: safer routes, school surroundings, air, trees and crossings, built on open data.", applicationName: "SafeSteps Baku" };
}
export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ lang: string }> }) {
  return <html lang={(await params).lang} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: BOOT }} /></head><body>{children}</body></html>;
}
