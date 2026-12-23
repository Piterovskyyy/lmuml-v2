import { z } from "zod";

// Only for independently renderable read models. The caller must report
// omissions for primary content. Never apply this to writes or ranking rows.
export function readableItems<T>(schema: z.ZodType<T>) {
  return z.array(z.unknown()).transform((items) => {
    const valid: T[] = [];
    for (const item of items) {
      const parsed = schema.safeParse(item);
      if (parsed.success) valid.push(parsed.data);
    }
    return { valid, omitted: items.length - valid.length };
  });
}
