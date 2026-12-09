// `next dev` shows the fictional dataset so the customer-demo screens are populated.
// Set NEXT_PUBLIC_ACT_DEMO=0 to read the live API instead. Production and tests
// stay on the API unless the flag is exactly "1". Do not put the flag in the
// shared environment file.
export function isDemoDatasetEnabled(): boolean {
  const flag = process.env.NEXT_PUBLIC_ACT_DEMO;
  if (flag === "0") {
    return false;
  }
  if (flag === "1") {
    return true;
  }
  return process.env.NODE_ENV === "development";
}
