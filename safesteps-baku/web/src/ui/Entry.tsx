"use client";
import { useEffect } from "react";
const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
export function Entry() {
  useEffect(() => { let l: string | null = null; try { l = localStorage.getItem("safesteps.lang"); } catch { /* no storage */ } if (l !== "az" && l !== "en") l = navigator.languages?.some((x) => x.toLowerCase().startsWith("az")) ? "az" : "en"; location.replace(`${BASE}/${l}/`); }, []);
  return <p style={{ padding: 24 }}><a href={`${BASE}/en/`}>SafeSteps Baku in English</a> · <a href={`${BASE}/az/`} lang="az">Azərbaycanca</a></p>;
}
