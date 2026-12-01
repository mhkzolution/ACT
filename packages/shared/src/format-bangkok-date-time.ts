import { parseISO } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";

export const BANGKOK_TIME_ZONE = "Asia/Bangkok" as const;

export function formatBangkokDateTime(
  utcIso: string,
  pattern = "yyyy-MM-dd HH:mm",
): string {
  const parsed = parseISO(utcIso);
  if (Number.isNaN(parsed.getTime())) {
    throw new RangeError(`Invalid UTC timestamp: ${utcIso}`);
  }
  return formatInTimeZone(parsed, BANGKOK_TIME_ZONE, pattern);
}