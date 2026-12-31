import type { ButtonHTMLAttributes } from "react";
import { useOnline } from "@/lib/hooks";

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger"; pending?: boolean;
  /** A button that changes data is disabled while offline. */
  writes?: boolean;
};

export function Button({ variant = "secondary", pending, writes, disabled, className = "", title, ...rest }: Props) {
  const online = useOnline();
  const offline = writes && !online;
  const tone = variant === "secondary" ? "" : `btn-${variant}`;
  return (
    <button
      type="button"
      {...rest}
      title={offline ? "You are offline." : title}
      disabled={disabled || pending || offline}
      aria-busy={pending || undefined}
      className={`btn ${tone} ${className}`}
    />
  );
}
