import type { Metadata } from "next";
import { notFound } from "next/navigation";
import App from "@/App";
import { TITLES } from "@/lib/boot";
import { VIEWS, type View } from "@/state/store";
import type { Lang } from "@/lib/i18n";

type P = { params: Promise<{ lang: string; view?: string[] }> };
export const dynamicParams = false;
export function generateStaticParams() { return VIEWS.map((v) => ({ view: v === "home" ? [] : [v] })); }
export async function generateMetadata({ params }: P): Promise<Metadata> { const { lang, view } = await params, v = view?.[0] ?? "home"; return v === "home" ? {} : { title: TITLES[v]?.[lang === "az" ? 1 : 0] }; }
export default async function Page({ params }: P) {
  const { lang, view } = await params, v = (view?.[0] ?? "home") as View;
  if (!VIEWS.includes(v)) notFound();
  return <App lang={lang as Lang} view={v} />;
}
