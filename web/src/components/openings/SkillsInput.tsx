"use client";
import { X } from "lucide-react";
import { useState, type InputHTMLAttributes } from "react";

/** Skills as removable tags in one input. `value` holds one skill per line: "Name, other name". */
export function SkillsInput({ value, onChange, onBlur, className, ...control }: Omit<
  InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onBlur"
> & { value: string; onChange: (value: string) => void; onBlur: () => void }) {
  const [typed, setTyped] = useState("");
  const skills = value.split("\n").filter(Boolean);
  const add = () => {
    if (typed.trim()) onChange([...skills, typed.trim()].join("\n"));
    setTyped("");
  };
  return (
    <div className={`${className} flex flex-wrap items-center gap-2`}>
      {skills.map((skill, index) => (
        <span key={`${skill}-${index}`} className="inline-flex max-w-full items-center rounded-md bg-surface-2 pl-2">
          <span className="min-w-0 break-words">{skill}</span>
          <button type="button" aria-label={`Remove ${skill}`} className="grid h-8 w-8 flex-none cursor-pointer place-items-center"
            onClick={() => onChange(skills.filter((_, i) => i !== index).join("\n"))}>
            <X aria-hidden size={14} />
          </button>
        </span>
      ))}
      <input
        {...control}
        className="min-h-7 min-w-32 flex-1 bg-transparent outline-none"
        value={typed}
        placeholder={skills.length ? "" : "Type a skill, then press Enter"}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={() => { add(); onBlur(); }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add();
          } else if (event.key === "Backspace" && !typed && skills.length) {
            onChange(skills.slice(0, -1).join("\n"));
          }
        }}
      />
    </div>
  );
}
