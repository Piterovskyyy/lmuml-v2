import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import "./native-select.css";

export function NativeSelect({ className, ...props }: ComponentProps<"select">) {
  return <select data-slot="native-select" className={cn("native-select", className)} {...props} />;
}
