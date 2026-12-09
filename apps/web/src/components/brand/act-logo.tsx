import { cn } from "@/lib/utils";

export function ActLogo({ className }: { className?: string }) {
  return (
    <img
      src="/brand/act-logo-long.png"
      alt="American Commercial Transport"
      width={1410}
      height={100}
      className={cn("act-logo", className)}
    />
  );
}
