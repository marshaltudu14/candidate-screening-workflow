"use client";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/Button";
import type { User } from "@/lib/api/types";
import { sectionOf } from "./AppNav";
import { Brand } from "./Brand";

export function TopBar({ user, simulated, onSignOut }: { user?: User; simulated: boolean; onSignOut?: () => void }) {
  const section = sectionOf(usePathname());
  return (
    <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 lg:px-8">
      <div className="lg:hidden"><Brand /></div>
      <p className="muted hidden lg:block">{section}</p>
      <div className="flex flex-wrap items-center gap-3">
        {simulated && <span className="label muted rounded-full border border-line px-2 py-1">Simulated calls</span>}
        {user && onSignOut && (
          <>
            <span className="muted">{user.name}</span>
            <Button onClick={onSignOut}>Sign out</Button>
          </>
        )}
      </div>
    </header>
  );
}
