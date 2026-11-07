import { describe, expect, test } from "bun:test";
import { IMAGE_FILE, MAX_IMAGE_BYTES, sniffImage } from "./image-type";

const bytes = (...values: number[]) => new Uint8Array(values);
const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

describe("sniffImage", () => {
  test("names a PNG by its eight-byte signature", () => {
    expect(sniffImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe("png");
  });
  test("names a JPEG by its three-byte start", () => {
    expect(sniffImage(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe("jpeg");
  });
  test("names both GIF versions", () => {
    expect(sniffImage(bytes(...ascii("GIF87a"), 1))).toBe("gif");
    expect(sniffImage(bytes(...ascii("GIF89a"), 1))).toBe("gif");
  });
  test("names a WebP by RIFF at the start and WEBP at byte 8", () => {
    expect(sniffImage(bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBP")))).toBe("webp");
  });
  test("refuses a RIFF file that is not WebP", () => {
    expect(sniffImage(bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE")))).toBeUndefined();
  });
  test("refuses text, an empty file and a cut signature", () => {
    expect(sniffImage(new TextEncoder().encode("just words"))).toBeUndefined();
    expect(sniffImage(bytes())).toBeUndefined();
    expect(sniffImage(bytes(0x89, 0x50, 0x4e))).toBeUndefined();
  });
  test("keeps the limit at 20 MB and gives every type an extension", () => {
    expect(MAX_IMAGE_BYTES).toBe(20 * 1024 * 1024);
    expect(Object.values(IMAGE_FILE).map((f) => f.ext)).toEqual(["png", "jpg", "gif", "webp"]);
  });
});
