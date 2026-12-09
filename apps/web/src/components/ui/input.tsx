import * as React from "react";
import { cn } from "@/lib/utils";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "flex h-11 w-full min-w-0 rounded-[12px] border border-border bg-white px-3 text-base text-act-ink outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-act-muted disabled:cursor-not-allowed disabled:opacity-60",
        "focus-visible:border-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        "aria-invalid:border-act-rose",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
