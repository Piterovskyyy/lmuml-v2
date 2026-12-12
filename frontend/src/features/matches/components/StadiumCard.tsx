import { MapPin } from "lucide-react";
import { useState } from "react";
import type { Stadium } from "../api/stadium";
import "./stadium-card.css";

const capacityFormat = new Intl.NumberFormat("pl-PL");
const surfaceLabels = new Map([
  ["grass", "Trawa naturalna"],
  ["artificial turf", "Sztuczna murawa"],
  ["hybrid", "Murawa hybrydowa"],
]);

export function StadiumCard({
  stadium,
  showLabel = false,
}: {
  stadium: Stadium;
  showLabel?: boolean;
}) {
  const [failedImage, setFailedImage] = useState<string>();
  const location = [stadium.city, stadium.country].filter(Boolean).join(", ");
  const surface =
    stadium.surface && (surfaceLabels.get(stadium.surface.toLowerCase()) ?? stadium.surface);

  return (
    <div className="stadium-card">
      {stadium.imageUrl && stadium.imageUrl !== failedImage && (
        <img
          alt=""
          src={stadium.imageUrl}
          width={640}
          height={216}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedImage(stadium.imageUrl ?? undefined)}
        />
      )}
      <div className="stadium-card-body">
        {showLabel && (
          <p className="stadium-card-label">
            <MapPin aria-hidden="true" size={16} /> Stadion
          </p>
        )}
        {stadium.name && <h4>{stadium.name}</h4>}
        {(stadium.address || location) && (
          <p>{[stadium.address, location].filter(Boolean).join(" · ")}</p>
        )}
        {(stadium.capacity !== null || surface) && (
          <dl className="stadium-card-facts">
            {stadium.capacity !== null && (
              <div>
                <dt>Pojemność</dt>
                <dd>{capacityFormat.format(stadium.capacity)} miejsc</dd>
              </div>
            )}
            {surface && (
              <div>
                <dt>Nawierzchnia</dt>
                <dd>{surface}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </div>
  );
}
