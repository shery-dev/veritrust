'use client';
import { useRef, useState } from 'react';
import { FileText, UploadCloud, X } from 'lucide-react';

export interface PickedFile { name: string; mime: string; b64: string; size: number }

export async function fileToPicked(file: File): Promise<PickedFile> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { name: file.name, mime: file.type || 'application/octet-stream', b64: btoa(bin), size: file.size };
}

/** Big drag-and-drop area for picking a file. */
export default function FileDrop({
  value, onChange, accept = '.docx', title = 'Drop your Word file here', hint = 'or click to choose a .docx file', maxBytes = 5_000_000, compact = false,
}: {
  value: PickedFile | null; onChange: (f: PickedFile | null) => void; accept?: string; title?: string; hint?: string; maxBytes?: number; compact?: boolean;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function take(file: File | undefined) {
    setErr(null);
    if (!file) return;
    if (accept === '.docx' && !/\.docx$/i.test(file.name)) { setErr('Please choose a Word .docx file. (For an old .doc file, open it in Word and use "Save As" → .docx.)'); return; }
    if (file.size > maxBytes) { setErr(`The file is too large (max ${Math.round(maxBytes / 1e6)} MB).`); return; }
    onChange(await fileToPicked(file));
  }

  if (value) {
    return (
      <div className="flex items-center gap-3 rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-4">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-600 text-white"><FileText className="h-6 w-6" /></span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-slate-900">{value.name}</div>
          <div className="text-xs text-slate-500">{(value.size / 1024).toFixed(1)} KB</div>
        </div>
        <button type="button" onClick={() => { onChange(null); if (ref.current) ref.current.value = ''; }} className="rounded-lg p-2 text-slate-400 hover:bg-white hover:text-rose-600" title="Remove">
          <X className="h-5 w-5" />
        </button>
      </div>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => ref.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files?.[0]); }}
        className={`flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed text-center transition ${compact ? 'p-5' : 'p-10'} ${
          over ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300 bg-white hover:border-emerald-400 hover:bg-slate-50'}`}
      >
        <UploadCloud className={`${compact ? 'h-7 w-7' : 'h-10 w-10'} ${over ? 'text-emerald-600' : 'text-slate-400'}`} />
        <div className="mt-3 font-semibold text-slate-800">{title}</div>
        <div className="mt-1 text-sm text-slate-500">{hint}</div>
      </button>
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={(e) => take(e.target.files?.[0])} />
      {err && <p className="mt-2 text-sm text-rose-600">{err}</p>}
    </div>
  );
}
