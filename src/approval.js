// The owner's approval of one exact request to one supplier. It can be used once, soon after
// it was given, and for nothing else.
const LIFETIME_MS = 2 * 60 * 1000;
const FIELDS = ["sku", "quantity", "deliveryType", "quoteId"];
const issued = new WeakMap();

/** Call this only when the owner presses the approve button for this request. */
export function approveRequest({ networkUrl, request }, now = Date.now()) {
  const approval = Object.freeze({
    networkUrl,
    request: Object.freeze(Object.fromEntries(FIELDS.filter((field) => request[field] !== undefined).map((field) => [field, request[field]]))),
  });
  issued.set(approval, now);
  return approval;
}

/** Use up an approval, or throw if it does not cover this exact request. */
export function useApproval(approval, { networkUrl, request }, now = Date.now()) {
  const given = approval && typeof approval === "object" ? issued.get(approval) : undefined;
  if (given === undefined) throw new Error("Supplier contact requires the owner's explicit approval.");
  issued.delete(approval);
  if (now - given > LIFETIME_MS) throw new Error("The approval has expired. Review the request again.");
  if (approval.networkUrl !== networkUrl || FIELDS.some((field) => approval.request[field] !== request[field])) {
    throw new Error("The owner approved a different request.");
  }
}
