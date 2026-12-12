import { UserRound } from "lucide-react";
import { useState } from "react";

export function PlayerPhoto({ url, className }: { url: string | null; className: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  return (
    <span className={className} aria-hidden="true">
      {url && url !== failedUrl ? (
        <img
          src={url}
          alt=""
          width={40}
          height={40}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <UserRound size={20} />
      )}
    </span>
  );
}
