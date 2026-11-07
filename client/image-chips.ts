// The tokens and chips of pasted images, as pure functions. A chip of position k owns the token
// [Image #k] in the draft. See #chat-images.

/** The size limit of one image, in bytes. The page checks it before the upload. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export type Chip =
  | { id: string; status: "uploading" }
  | { id: string; status: "done"; name: string }
  | { id: string; status: "refused"; reason: string };

export const imageToken = (n: number): string => `[Image #${n}]`;

/** The draft with the token of number n put at the caret, and the caret after it. */
export function insertToken(
  draft: string,
  caret: number,
  n: number,
): { draft: string; caret: number } {
  const at = Math.min(Math.max(caret, 0), draft.length);
  const token = imageToken(n);
  return { draft: draft.slice(0, at) + token + draft.slice(at), caret: at + token.length };
}

/** The draft without the token of number n, and every higher token one number lower. */
export function dropToken(draft: string, n: number): string {
  return draft
    .split(imageToken(n))
    .join("")
    .replace(/\[Image #(\d+)\]/g, (whole, digits: string) => {
      const k = Number(digits);
      return k > n ? imageToken(k - 1) : whole;
    });
}

/** The reason for an image that is too large, or undefined when the size is fine. */
export function sizeReason(bytes: number): string | undefined {
  return bytes > MAX_IMAGE_BYTES ? "the image is over the 20 MB limit" : undefined;
}

/** What a send carries: the token number and stored name of each chip that uploaded. */
export function sendable(chips: Chip[]): { n: number; name: string }[] {
  return chips.flatMap((chip, i) =>
    chip.status === "done" ? [{ n: i + 1, name: chip.name }] : [],
  );
}
