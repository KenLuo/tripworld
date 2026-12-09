// 旅途照片的手機端處理（里程碑三 T27）：讀出拍攝時間，再縮小成 JPEG 上傳。
// 縮小是為了符合請求大小上限與省流量；伺服器會再壓縮一次並去除所有中繼資料（含 GPS）。

/** 上傳前的長邊上限；伺服器存的大圖長邊 1600。 */
const UPLOAD_EDGE = 2048;

/**
 * 從 JPEG 的 EXIF 讀出拍攝時間（DateTimeOriginal，沒有時區），回傳「YYYY-MM-DDTHH:MM:SS」。
 * 不是 JPEG、沒有 EXIF 或格式不對時回傳 undefined。只讀時間，不讀位置。
 */
export function readExifTakenAt(buffer: ArrayBuffer): string | undefined {
  const view = new DataView(buffer);
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return undefined;
  let offset = 2;
  while (offset + 4 <= view.byteLength) {
    const marker = view.getUint16(offset);
    const size = view.getUint16(offset + 2);
    if ((marker & 0xff00) !== 0xff00 || size < 2) return undefined;
    if (marker === 0xffe1 && offset + 10 <= view.byteLength && view.getUint32(offset + 4) === 0x45786966) {
      return readTiff(view, offset + 10, Math.min(view.byteLength, offset + 2 + size));
    }
    if (marker === 0xffda) return undefined; // 影像資料開始，後面不會有 EXIF
    offset += 2 + size;
  }
  return undefined;
}

function readTiff(view: DataView, start: number, end: number): string | undefined {
  if (start + 8 > end) return undefined;
  const order = view.getUint16(start);
  if (order !== 0x4949 && order !== 0x4d4d) return undefined;
  const little = order === 0x4949;
  const u16 = (at: number) => view.getUint16(at, little);
  const u32 = (at: number) => view.getUint32(at, little);
  const entries = (ifd: number) => {
    const at = start + ifd;
    if (at + 2 > end) return [];
    const count = u16(at);
    const list: { tag: number; type: number; count: number; valueAt: number }[] = [];
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12;
      if (entry + 12 > end) break;
      list.push({ tag: u16(entry), type: u16(entry + 2), count: u32(entry + 4), valueAt: entry + 8 });
    }
    return list;
  };
  const exifPointer = entries(u32(start + 4)).find((e) => e.tag === 0x8769);
  if (!exifPointer) return undefined;
  const taken = entries(u32(exifPointer.valueAt)).find((e) => e.tag === 0x9003 && e.type === 2 && e.count >= 19);
  if (!taken) return undefined;
  const at = start + u32(taken.valueAt);
  if (at + 19 > end) return undefined;
  const text = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at, 19));
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(text);
  if (!match || match[1] === "0000") return undefined;
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
}

/** 依拍攝方向轉正並縮小成 JPEG；讀不了的格式（例如部分瀏覽器的 HEIC）丟出可顯示的訊息。 */
export async function shrinkForUpload(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error(`無法讀取「${file.name}」，請改用 JPG 或 PNG`);
  }
  const scale = Math.min(1, UPLOAD_EDGE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  if (!blob) throw new Error(`無法處理「${file.name}」`);
  return blob;
}
