import type { Metadata, Viewport } from "next";
import "../globals.css";
import { BOOT } from "@/lib/boot";
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };
export const metadata: Metadata = { title: "SafeSteps Baku", description: "An environmental map of Baku for children: safer routes, school surroundings, air, trees and crossings, built on open data." };
export default function Layout({ children }: { children: React.ReactNode }) { return <html lang="en" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: BOOT }} /></head><body>{children}</body></html>; }
