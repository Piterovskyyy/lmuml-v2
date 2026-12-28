import { Button } from "@/components/ui/button";
import { commonCopy } from "@/lib/common-copy";
import type { HomeProblem } from "../model/use-home-data";

export function HomeNotice({ problem, onRetry }: { problem: HomeProblem; onRetry: () => void }) {
  return (
    <div className="refresh-notice">
      <p role={problem.hasData ? "status" : "alert"}>{problem.text}</p>
      <Button type="button" variant="outline" onClick={onRetry}>
        {commonCopy.retry}
      </Button>
    </div>
  );
}
