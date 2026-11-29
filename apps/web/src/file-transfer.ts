const MAX_TRANSFER = 20 * 1024 * 1024;

export async function readPackage(response: Response, name: string): Promise<File> {
  if (!response.ok || !response.body) throw new Error("The extension file could not be opened.");
  const reader = response.body.getReader();
  const chunks: BlobPart[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_TRANSFER) {
        await reader.cancel();
        throw new Error("This extension is larger than Extsafe’s 20 MiB scan limit.");
      }
      chunks.push(new Uint8Array(value));
    }
  } finally {
    reader.releaseLock();
  }
  return new File(chunks, name);
}
