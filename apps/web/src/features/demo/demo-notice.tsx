"use client";

import { isDemoDatasetEnabled } from "./demo-mode";

export function DemoNotice() {
  if (!isDemoDatasetEnabled()) {
    return null;
  }
  return (
    <p className="demo-notice" role="status">
      Demonstration dataset is on. Lists and details use fictional records. Search and filters apply to that sample. Save, cancel, reserve, and other commands still call the live API and do not update the sample.
    </p>
  );
}
