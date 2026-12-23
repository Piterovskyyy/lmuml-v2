export const qualificationZones = [
  { id: "direct", from: 1, to: 8, label: "Bezpośrednio do 1/8 finału" },
  { id: "play-off", from: 9, to: 24, label: "Baraże o 1/8 finału" },
  { id: "eliminated", from: 25, to: 36, label: "Poza fazą pucharową" },
] as const;

// A tie spanning a qualification boundary cannot be assigned to either zone yet.
export function qualificationByPosition(rows: readonly { position: number }[]) {
  const counts = new Map<number, number>();
  for (const { position } of rows) {
    counts.set(position, (counts.get(position) ?? 0) + 1);
  }
  return (position: number) => {
    const last = position + (counts.get(position) ?? 1) - 1;
    const zone = qualificationZones.find(({ from, to }) => position >= from && last <= to);
    return { last, zone };
  };
}
