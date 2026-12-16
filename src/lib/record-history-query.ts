import { z } from "@/lib/validation";
import { HISTORY_MAX_PAGE_SIZE } from "@/lib/record-history";

/**
 * The query string every `/history` route takes: how many events, and the
 * cursor a previous page handed back.
 */
export const HistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(HISTORY_MAX_PAGE_SIZE).optional(),
  before: z.string().max(100).optional(),
});
