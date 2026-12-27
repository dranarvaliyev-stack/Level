import { CESI } from "@/engine/cesi";
import { pick, type Lang } from "./i18n";

/** Name of a class of the index, "Insufficient data" when there is no score. */
export const className = (c: string, lang: Lang) => { const k = CESI.classes.find((x) => x.id === c); return k ? pick([k.en, k.az], lang) : lang === "az" ? "Məlumat kifayət deyil" : "Insufficient data"; };
