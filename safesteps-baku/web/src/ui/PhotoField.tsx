"use client";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n";
import { prepare, render, type Area, type Prepared } from "@/lib/photo";
import { Icon } from "./icons";
import { Note, Spinner } from "./kit";

/** Add a photo, see what was hidden, and hide more by drawing over it. */
export function PhotoField({ value, onChange }: { value: Prepared | null; onChange: (p: Prepared | null) => void }) {
  const t = useT(), file = useRef<HTMLInputElement>(null), cv = useRef<HTMLCanvasElement>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [draw, setDraw] = useState<Area | null>(null), from = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { if (value && cv.current) render(value.canvas, draw ? [...value.areas, draw] : value.areas, cv.current); }, [value, draw]);
  const pick = async (f: File | undefined) => { if (!f) return; setErr(""); if (!f.type.startsWith("image/")) { setErr(t("Please choose a picture.", "Şəkil seçin.")); return; } setBusy(true); try { onChange(await prepare(f)); } catch { setErr(t("This picture could not be opened. Try a JPEG or PNG.", "Bu şəkil açılmadı. JPEG və ya PNG sınayın.")); } finally { setBusy(false); } };
  const at = (e: React.PointerEvent) => { const r = cv.current!.getBoundingClientRect(), k = cv.current!.width / r.width; return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; };
  const area = (a: { x: number; y: number }, b: { x: number; y: number }): Area => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y), auto: false });
  const auto = value?.areas.filter((a) => a.auto).length ?? 0, own = (value?.areas.length ?? 0) - auto;
  return (
    <div>
      <input ref={file} type="file" accept="image/*" className="sr-only" id="photo" aria-label={t("Add a photo", "Şəkil əlavə et")} onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
      {!value && !busy && <button type="button" className="flex w-full items-center gap-3 rounded-lg border border-dashed border-line2 px-4 py-4 text-left hover:bg-sunk" onClick={() => file.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}><Icon name="camera" size={24} className="shrink-0 text-ink2" /><span><span className="block text-[15px] font-medium">{t("Add a photo", "Şəkil əlavə et")}</span><span className="block text-[13px] leading-snug text-ink2">{t("People and number plates are blurred on this device before anything is sent.", "İnsanlar və nömrə nişanları heç nə göndərilmədən bu cihazda bulanıqlaşdırılır.")}</span></span></button>}
      {busy && <Spinner label={t("Hiding people and number plates", "İnsanlar və nömrələr gizlədilir")} />}
      {value && !busy && <>
        <canvas ref={cv} className="w-full cursor-crosshair touch-none rounded-lg" role="img" aria-label={t("Your photo with hidden areas. Drag over it to hide more.", "Gizlədilmiş sahələrlə şəkliniz. Daha çox gizlətmək üçün üzərində sürüşdürün.")}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); }} onPointerMove={(e) => { if (from.current) setDraw(area(from.current, at(e))); }}
          onPointerUp={(e) => { if (from.current) { const a = area(from.current, at(e)); if (a.w > 12 && a.h > 12) onChange({ ...value, areas: [...value.areas, a] }); } from.current = null; setDraw(null); }} />
        <p className="mt-2 text-[13.5px] leading-snug text-ink2">{value.checked ? (auto ? t(`${auto} area${auto > 1 ? "s" : ""} hidden automatically.`, `${auto} sahə avtomatik gizlədilib.`) : t("No people or vehicles were found.", "İnsan və avtomobil tapılmadı.")) + " " + t("Anything left? Drag over it to hide it.", "Nəsə qalıb? Üzərində sürüşdürüb gizlədin.") : ""}</p>
        {!value.checked && <div className="mt-2"><Note tone="warn" icon="warn">{t("The automatic check could not run here. Drag over every face, child and number plate to hide them before you send the photo.", "Avtomatik yoxlama burada işləmədi. Göndərməzdən əvvəl hər üzü, uşağı və nömrə nişanını sürüşdürüb gizlədin.")}</Note></div>}
        <div className="mt-2 flex gap-2">{own > 0 && <button type="button" className="btn btn-line !min-h-9" onClick={() => { const i = value.areas.map((a) => a.auto).lastIndexOf(false); onChange({ ...value, areas: value.areas.filter((_, k) => k !== i) }); }}><Icon name="undo" size={17} />{t("Undo", "Geri al")}</button>}<button type="button" className="btn btn-line !min-h-9" onClick={() => onChange(null)}><Icon name="bin" size={17} />{t("Remove photo", "Şəkli sil")}</button></div>
      </>}
      {err && <p role="alert" className="mt-2 text-[13.5px] text-[var(--bad)]">{err}</p>}
    </div>
  );
}
