"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";

/** Only rendered where real files are accepted; the public demo never shows it. */
export function FileDrop({ disabled, onFiles }: { disabled?: boolean; onFiles: (files: File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      onDragOver={(event) => { event.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        if (!disabled) onFiles([...event.dataTransfer.files]);
      }}
      className={`grid justify-items-center gap-2 rounded-[10px] border border-dashed border-line-strong p-6 text-center ${over ? "bg-surface-2" : ""}`}
    >
      <p className="hidden lg:block">Drop resumes here, or</p>
      <Button variant="primary" writes disabled={disabled} onClick={() => input.current?.click()}>Choose files</Button>
      <p className="muted">PDF, DOCX or images, up to 10 MB each. English resumes only.</p>
      <input
        ref={input}
        type="file"
        multiple
        accept=".pdf,.docx,.png,.jpg,.jpeg,.tif,.tiff,.webp"
        className="hidden"
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          event.target.value = "";
        }}
      />
    </div>
  );
}
