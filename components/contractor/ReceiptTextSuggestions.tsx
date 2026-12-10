"use client";

import { useState } from "react";
import { extractReceiptTextSuggestions, type ReceiptSuggestions } from "@/lib/contractor-finances/receipt-text";

type BrowserTextDetector = new () => {
  detect(image: ImageBitmap): Promise<Array<{ rawValue: string }>>;
};

export function ReceiptTextSuggestions({ url, onApply, disabled }: { url?: string; onApply: (value: ReceiptSuggestions) => void; disabled: boolean }) {
  const [suggestions, setSuggestions] = useState<ReceiptSuggestions | null>(null);
  const [pastedText, setPastedText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const scan = async () => {
    if (busy) return;
    if (!url && (!file || !["image/jpeg", "image/jpg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024)) {
      setError("Choose a JPEG, PNG or WebP photo up to 5 MB.");
      return;
    }
    const Detector = (window as Window & { TextDetector?: BrowserTextDetector }).TextDetector;
    if (!Detector || typeof createImageBitmap !== "function") {
      setError("This browser does not support receipt text recognition. Paste recognized text or enter receipt details manually.");
      return;
    }
    setBusy(true); setError(""); setSuggestions(null);
    try {
      let blob: Blob;
      if (url) {
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) throw new Error("Unable to load the private receipt.");
        blob = await response.blob();
      } else {
        if (!file) throw new Error("Choose a receipt photo.");
        blob = file;
      }
      const image = await createImageBitmap(blob);
      try {
        const detected = await new Detector().detect(image);
        const text = detected.map((item) => item.rawValue).join("\n");
        setSuggestions(extractReceiptTextSuggestions(text));
      } finally { image.close(); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to recognize receipt text."); }
    finally { setBusy(false); }
  };
  return <div className="mt-2 text-sm">
    {!url && <>
      <label className="block">Receipt photo for local recognition
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || disabled} onChange={(event) => {
          setFile(event.target.files?.[0] ?? null); setSuggestions(null); setError("");
        }} className="mt-1 block w-full" />
      </label>
      <p className="mt-1 text-slate-600">This photo stays on your device. To attach it to the expense, save the entry and upload it separately when receipt uploads are available.</p>
    </>}
    <button type="button" disabled={busy || disabled || (!url && !file)} onClick={scan} className="font-semibold text-rose-700 underline disabled:opacity-50">{busy ? "Reading receipt..." : "Suggest receipt details"}</button>
    <p className="mt-1 text-slate-600">Uses your browser&apos;s optional text recognition, not a paid AI service. Results may be incomplete or wrong; review every field before saving.</p>
    <details className="mt-2">
      <summary className="cursor-pointer font-semibold text-rose-700">Paste recognized receipt text</summary>
      <p className="mt-1 text-slate-600">Copy text from your device&apos;s photo or accessibility tools and paste it here. It stays in this browser; only reviewed fields are saved when you save the expense.</p>
      <label className="mt-2 block">Receipt text
        <textarea disabled={busy || disabled} maxLength={50000} rows={5} value={pastedText} onChange={(event) => {
          setPastedText(event.target.value); setSuggestions(null); setError("");
        }} className="mt-1 block w-full rounded border p-2" />
      </label>
      <button type="button" disabled={busy || disabled || !pastedText.trim()} onClick={() => {
        setError(""); setSuggestions(extractReceiptTextSuggestions(pastedText));
      }} className="mt-2 font-semibold text-rose-700 underline disabled:opacity-50">Suggest from pasted text</button>
    </details>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {suggestions && <>
      {Object.values(suggestions).some((value) => value !== null) ? <>
        <ul className="mt-2 text-slate-700">
          {suggestions.merchant && <li>Merchant: {suggestions.merchant}</li>}
          {suggestions.occurredOn && <li>Date: {suggestions.occurredOn}</li>}
          {suggestions.subtotal && <li>Subtotal: {suggestions.subtotal}</li>}
          {suggestions.tax && <li>Taxes: {suggestions.tax}</li>}
          {suggestions.total && <li>Total: {suggestions.total}</li>}
        </ul>
        <button type="button" disabled={disabled} onClick={() => onApply(suggestions)} className="mt-2 font-semibold text-rose-700 underline disabled:opacity-50">Review suggestions in expense form</button>
      </> : <p role="status" className="mt-2">No unambiguous labelled details found. Enter the receipt manually.</p>}
    </>}
  </div>;
}
