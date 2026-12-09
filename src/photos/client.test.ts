import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { readExifTakenAt } from "./client";

// 手機端讀拍攝時間（里程碑三 T27）。以 sharp 產生帶 EXIF 的 JPEG 當作手機照片。

const jpeg = (exif?: Parameters<ReturnType<typeof sharp>["withExif"]>[0]) => {
  const image = sharp({ create: { width: 40, height: 20, channels: 3, background: "#c00" } }).jpeg();
  return (exif ? image.withExif(exif) : image).toBuffer();
};
const arrayBuffer = (buf: Buffer) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;

describe("讀出照片的拍攝時間", () => {
  it("讀 EXIF 的 DateTimeOriginal，換成沒有時區的當地時間", async () => {
    const buf = await jpeg({ IFD0: { Make: "Test" }, IFD2: { DateTimeOriginal: "2027:02:04 10:15:00" } });
    expect(readExifTakenAt(arrayBuffer(buf))).toBe("2027-02-04T10:15:00");
  });

  it("沒有 EXIF、不是 JPEG、內容被截斷時回傳 undefined", async () => {
    expect(readExifTakenAt(arrayBuffer(await jpeg()))).toBeUndefined();
    const png = await sharp({ create: { width: 4, height: 4, channels: 3, background: "#000" } }).png().toBuffer();
    expect(readExifTakenAt(arrayBuffer(png))).toBeUndefined();
    const full = await jpeg({ IFD2: { DateTimeOriginal: "2027:02:04 10:15:00" } });
    expect(readExifTakenAt(arrayBuffer(full.subarray(0, 40)))).toBeUndefined();
    expect(readExifTakenAt(new ArrayBuffer(0))).toBeUndefined();
  });
});
