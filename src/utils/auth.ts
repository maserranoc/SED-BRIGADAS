/**
 * Calcula el hash SHA-256 en hexadecimal (UTF-8) usando Web Crypto API.
 * Equivalente al Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, texto, Utilities.Charset.UTF_8) en Apps Script.
 */
export async function sha256Hex(input: string): Promise<string> {
  const clean = input;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(clean);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback únicamente en entornos Node/test sin crypto.subtle global
  const nodeCrypto = await import('crypto');
  return nodeCrypto.createHash('sha256').update(clean, 'utf8').digest('hex');
}

export function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `uuid-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
