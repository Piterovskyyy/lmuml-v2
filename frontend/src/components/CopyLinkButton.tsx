import { useState } from "react";
import { Link } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CopyLinkButton({ href, label }: { href: string; label: string }) {
  const [feedback, setFeedback] = useState<{ href: string; copied: boolean }>();
  const current = feedback?.href === href ? feedback : undefined;
  const url = new URL(href, window.location.origin).href;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback({ href, copied: true });
    } catch {
      setFeedback({ href, copied: false });
    }
  }

  return (
    <div className="grid min-w-0 justify-items-start gap-2">
      <Button type="button" variant="outline" className="min-h-11" onClick={() => void copy()}>
        <Link aria-hidden="true" /> {label}
      </Button>
      {current?.copied && <p role="status">Link skopiowany.</p>}
      {current && !current.copied && (
        <label className="grid w-full min-w-0 gap-1 text-sm">
          Skopiuj link ręcznie
          <Input value={url} readOnly onFocus={(event) => event.currentTarget.select()} />
        </label>
      )}
    </div>
  );
}
