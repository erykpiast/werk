import type { ComponentProps } from "react";
import { cn } from "../lib/utils";

export function Alert({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      role="alert"
      className={cn(
        "grid gap-2 rounded-md border border-mark-stale bg-mark-stale-bg px-3 py-2 text-sm text-mark-stale",
        className,
      )}
      {...props}
    />
  );
}
