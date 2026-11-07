// The type sniffer for pasted images: it reads the first bytes and trusts nothing else. See
// #chat-images.

export type ImageType = "png" | "jpeg" | "gif" | "webp";

/** The size limit of one image, in bytes. */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

const startsWith = (bytes: Uint8Array, at: number, signature: number[]): boolean =>
  bytes.length >= at + signature.length && signature.every((b, i) => bytes[at + i] === b);

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

/** The image type that the first bytes name, or undefined when they name none of the four. */
export function sniffImage(bytes: Uint8Array): ImageType | undefined {
  if (startsWith(bytes, 0, [0x89, ...ascii("PNG"), 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, 0, ascii("GIF87a")) || startsWith(bytes, 0, ascii("GIF89a"))) return "gif";
  if (startsWith(bytes, 0, ascii("RIFF")) && startsWith(bytes, 8, ascii("WEBP"))) return "webp";
  return undefined;
}

/** The file extension and the response type of each image type. */
export const IMAGE_FILE: Record<ImageType, { ext: string; mime: string }> = {
  png: { ext: "png", mime: "image/png" },
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  gif: { ext: "gif", mime: "image/gif" },
  webp: { ext: "webp", mime: "image/webp" },
};
