"use client";
import { useEffect, useRef, useState } from "react";
import { Field } from "@/components/ui/Field";

export const SEARCH_DELAY = 300;

/** Searches once typing pauses. */
export function SearchBox({ start, onSearch }: { start: string; onSearch: (text: string) => void }) {
  const [text, setText] = useState(start);
  const search = useRef(onSearch);
  const sent = useRef(start);
  useEffect(() => { search.current = onSearch; });
  useEffect(() => {
    if (text === sent.current) return;
    const timer = setTimeout(() => { sent.current = text; search.current(text); }, SEARCH_DELAY);
    return () => clearTimeout(timer);
  }, [text]);
  return (
    <Field label="Search name, phone or email">
      {(control) => (
        <input {...control} type="text" inputMode="search" value={text} onChange={(e) => setText(e.target.value)} />
      )}
    </Field>
  );
}
