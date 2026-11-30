import { CalendarDays } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { ALL_MATCH_DAYS } from "../model/use-match-day-filter";
import type { MatchDateGroup } from "../model/match-presentation";
import "./match-day-select.css";

export function MatchDaySelect({
  groups,
  value,
  onChange,
  className,
}: {
  groups: readonly MatchDateGroup[];
  value: string;
  onChange: (day: string) => void;
  className?: string;
}) {
  if (groups.length < 2) return null;

  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn("match-day-select", className)} aria-label="Dzień meczowy">
        <CalendarDays aria-hidden="true" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" align="start">
        <SelectItem value={ALL_MATCH_DAYS}>Wszystkie dni</SelectItem>
        {groups.map(({ key, label }) => (
          <SelectItem key={key} value={key}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
