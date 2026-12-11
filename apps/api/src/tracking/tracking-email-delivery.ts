// No carrier mailbox or external email provider is approved.
// This function does not open a network connection and does not report a successful send.
export function recordUnconfiguredEmailDelivery(): { state: "failed"; errorText: string } {
  return {
    state: "failed",
    errorText: "No email provider is configured",
  };
}
