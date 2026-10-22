// Busboy interprets multipart filenames as Latin-1 unless a charset is supplied.
// Decode only a lossless, valid UTF-8 byte sequence; leave real Unicode alone.
export function decodeFilename(name: string): string {
  if (
    ![...name].some((c) => c.charCodeAt(0) >= 128) ||
    [...name].some((c) => c.charCodeAt(0) > 255)
  )
    return name;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(name, 'latin1'));
  } catch {
    return name;
  }
}

export function safeFilename(name: string): string {
  const cleaned = decodeFilename(name)
    .split(/[\\/]/)
    .pop()!
    .replace(/[\x00-\x1f\x7f]/g, '');
  return [...cleaned].slice(0, 255).join('') || 'download';
}
