import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

export function Badge({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full bg-surface-sunken px-1.5 text-[11px] font-medium text-muted",
        className,
      )}
      {...props}
    />
  );
}
