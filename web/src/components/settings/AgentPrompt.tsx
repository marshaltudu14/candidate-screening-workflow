"use client";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { SARVAM_PROMPT } from "@/lib/sarvamPrompt";

/** The text to paste into the Sarvam voice agent when setting it up for real calls. Folded: few need it. */
export function AgentPrompt() {
  const toast = useToast();
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(SARVAM_PROMPT);
      setFailed(false);
      toast("Prompt copied");
    } catch {
      setFailed(true);
    }
  };
  return (
    <details className="panel p-4 sm:p-5">
      <summary className="min-h-9 cursor-pointer font-semibold">For whoever connects phone calls</summary>
      <div className="mt-3 grid gap-3">
        <p className="muted">Paste this into your Sarvam voice agent before making real calls.</p>
        <Button className="justify-self-start" onClick={() => void copy()}>Copy</Button>
        {failed && <p role="alert" className="font-semibold text-stop-fg">Copying did not work. Select the text and copy it.</p>}
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-2 p-4 font-sans">
          {SARVAM_PROMPT}
        </pre>
      </div>
    </details>
  );
}
