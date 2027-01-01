const PREFIX_LENGTH = 6;
const SUFFIX_LENGTH = 4;

/** a tiny payment from an address made to look like ours, hoping we later copy it from the history by mistake */
export function isLikelyAddressPoisoning(from: string[], to: string[], weOwnAddress: (address: string) => boolean): boolean {
  if (from.length !== 1 || to.length !== 1) return false;
  const [sender] = from;
  const [recipient] = to;
  return (
    sender !== recipient &&
    sender.length === recipient.length &&
    sender.slice(0, PREFIX_LENGTH) === recipient.slice(0, PREFIX_LENGTH) &&
    sender.slice(-SUFFIX_LENGTH) === recipient.slice(-SUFFIX_LENGTH) &&
    weOwnAddress(recipient) &&
    !weOwnAddress(sender)
  );
}
