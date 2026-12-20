/** Browser-only optimizer. Decline unsafe transformations and never upload a source for processing. */
async function image(blob: Blob, type = 'image/webp') {
  if (typeof OffscreenCanvas === 'undefined') return blob;
  const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  try {
    const scale = Math.min(1, 2200 / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(
      Math.max(1, Math.round(bitmap.width * scale)),
      Math.max(1, Math.round(bitmap.height * scale))
    );
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await canvas.convertToBlob({ type, quality: 0.85 });
    return result.size < blob.size && result.type === type ? result : blob;
  } finally {
    bitmap.close();
  }
}
async function pdf(file: File) {
  const { PDFDocument, PDFName, PDFRawStream, PDFDict } = await import('pdf-lib');
  const bytes = await file.arrayBuffer();
  if (/\/(ByteRange|Sig|AcroForm|Encrypt|Perms|XFA)\b/.test(new TextDecoder('latin1').decode(bytes)))
    return file;
  const doc = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true });
  if (doc.catalog.has(PDFName.of('AcroForm')) || doc.isEncrypted) return file;
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (
      obj instanceof PDFDict &&
      ['/Sig', '/DocTimeStamp'].includes(String(obj.get(PDFName.of('Type'))))
    )
      return file;
    // Preserve text, vector objects and links. Downsample only simple RGB JPEG scans.
    if (!(obj instanceof PDFRawStream)) continue;
    const key = (name: string) => String(obj.dict.get(PDFName.of(name)));
    if (
      key('Subtype') !== '/Image' ||
      key('Filter') !== '/DCTDecode' ||
      key('ColorSpace') !== '/DeviceRGB' ||
      key('BitsPerComponent') !== '8' ||
      ['SMask', 'Mask', 'Decode', 'DecodeParms'].some((k) => obj.dict.has(PDFName.of(k)))
    )
      continue;
    const orig = new Blob([new Uint8Array(obj.getContents())], { type: 'image/jpeg' });
    const out = await image(orig, 'image/jpeg');
    if (out === orig) continue;
    const bitmap = await createImageBitmap(out);
    const stream = doc.context.stream(new Uint8Array(await out.arrayBuffer()), {
      Type: 'XObject',
      Subtype: 'Image',
      ColorSpace: 'DeviceRGB',
      BitsPerComponent: 8,
      Filter: 'DCTDecode',
      Width: bitmap.width,
      Height: bitmap.height
    });
    bitmap.close();
    doc.context.assign(ref, stream);
  }
  const out = await doc.save({
    useObjectStreams: true,
    addDefaultPage: false,
    updateFieldAppearances: false
  });
  return out.length < file.size ? new Blob([new Uint8Array(out)], { type: file.type }) : file;
}
self.onmessage = async (e: MessageEvent<File>) => {
  try {
    const source = e.data;
    const result = source.type === 'application/pdf' ? await pdf(source) : await image(source);
    self.postMessage(result);
  } catch {
    self.postMessage(e.data);
  }
};
export {};
