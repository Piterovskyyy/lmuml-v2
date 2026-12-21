import { z } from "zod";

const count = z.int().nonnegative();
const instant = z.iso.datetime({ offset: true });
const outcomes = z.enum([
  "OK",
  "HTTP_ERROR",
  "API_ERROR",
  "TRANSPORT_ERROR",
  "INVALID_RESPONSE",
  "IMPORT_ERROR",
]);

export const footballMonitorSchema = z.object({
  account: z
    .object({ limit: z.int().positive(), remaining: count, observedAt: instant })
    .nullable(),
  manualReserved: count,
  manualCap: z.int().positive(),
  proReserved: count,
  proCap: z.int().positive(),
  batchSize: z.int().positive(),
  coverage: z.object({
    finished: count,
    events: count,
    lineups: count,
    statistics: count,
    players: count,
    eligible: count,
  }),
  forecast: z.object({ day: z.iso.date(), fixtures: count, liveRequests: count }).nullable(),
  days: z.array(z.object({ day: z.iso.date(), calls: count })),
  endpoints: z.array(z.object({ path: z.string(), calls: count, errors: count, retries: count })),
  incidents: z.array(
    z.object({
      at: instant,
      endpoint: z.string(),
      source: z.enum(["PRO", "MANUAL"]),
      outcome: outcomes,
      httpStatus: z.int().nullable(),
      retry: z.boolean(),
    }),
  ),
});
export type FootballMonitor = z.infer<typeof footballMonitorSchema>;
