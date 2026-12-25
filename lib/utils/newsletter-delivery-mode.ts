// Real email goes out only where NEWSLETTER_LIST_DELIVERY=live is set on purpose. Anywhere else (a
// laptop, a preview deployment) messages are written to a folder instead.
export function isSimulatedDelivery() {
  return process.env.NEWSLETTER_LIST_DELIVERY?.trim() !== "live";
}
