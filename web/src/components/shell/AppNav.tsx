"use client";
import { Briefcase, LayoutList, Settings, Upload, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { Brand } from "./Brand";

const GROUPS = [
  {
    name: "Workspace",
    links: [
      { href: "/", label: "Overview", icon: LayoutList },
      { href: "/openings", label: "Openings", icon: Briefcase },
      { href: "/candidates", label: "Candidates", icon: Users },
    ],
  },
  { name: "Manage", links: [{ href: "/settings", label: "Settings", icon: Settings }] },
];
const LINKS = GROUPS.flatMap((group) => group.links);

export const sectionOf = (path: string) =>
  LINKS.find(({ href }) => (href === "/" ? path === "/" : path.startsWith(href)))?.label ?? "";

export function AppNav({ onUpload }: { onUpload: () => void }) {
  const path = usePathname();
  const current = sectionOf(path);
  const tab = ({ href, label, icon: Icon }: (typeof LINKS)[number]) => (
    <Link
      key={href}
      href={href}
      aria-current={label === current ? "page" : undefined}
      className={`flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-semibold no-underline ${label === current ? "bg-surface-2" : "muted"}`}
    >
      <Icon aria-hidden size={20} />
      {label}
    </Link>
  );
  return (
    <>
      <div className="hidden w-[232px] flex-none border-r border-line bg-surface lg:block">
        <div className="sticky top-0 flex max-h-dvh flex-col gap-5 overflow-y-auto p-3">
          <div className="px-2 pt-1"><Brand /></div>
          <Button onClick={onUpload}><Upload aria-hidden size={16} />Upload resumes</Button>
          <nav aria-label="Main" className="grid gap-4">
            {GROUPS.map((group) => (
              <div key={group.name} className="grid gap-1">
                <p className="label muted px-3">{group.name}</p>
                {group.links.map(({ href, label, icon: Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    aria-current={label === current ? "page" : undefined}
                    className={`row flex min-h-9 items-center gap-2 rounded-lg px-3 no-underline ${label === current ? "bg-surface-2 font-semibold" : "muted"}`}
                  >
                    <Icon aria-hidden size={16} />
                    {label}
                  </Link>
                ))}
              </div>
            ))}
          </nav>
        </div>
      </div>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-5 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden"
      >
        {LINKS.slice(0, 2).map(tab)}
        <button type="button" onClick={onUpload} className="muted flex min-h-14 flex-col items-center justify-center gap-1 text-xs font-semibold">
          <Upload aria-hidden size={20} />
          Upload
        </button>
        {LINKS.slice(2).map(tab)}
      </nav>
    </>
  );
}
