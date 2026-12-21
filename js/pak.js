// Nagori: the ".pak" archive for bought art (GuttyKreum's portraits and icons).
//
// The GuttyKreum packs and the sound packs may be used inside the game, but players must not be
// able to simply download them: their terms forbid extraction. So the site never serves a plain
// PNG or OGG from them. tools/build-pak.mjs puts the files it needs into one archive, deflates it,
// scrambles it with the key below and gives it its own header; the game undoes that in memory and
// turns each entry into an image or a sound without ever making a URL for it.
// This is a licence requirement, not security: anyone determined can read this file. (The same
// pattern as Petit's PETITPAK.)
//
// Layout: "NAGORPAK" (8 bytes), version (u32 LE), raw length (u32 LE), then the zlib-deflated raw
// bytes XORed with a xorshift32 keystream seeded from PAK_KEY. The raw bytes are: the index
// length (u32 LE), the index (UTF-8 JSON: [{ n: name, t: mime type, o: offset, l: length }]),
// then the files, one after the other.

export const PAK_MAGIC = 'NAGORPAK';
export const PAK_KEY = 'nagori · sotto i portici · openinn';

function seedOf(key) { let h = 0x811c9dc5; for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h || 1; }

/** XORs bytes in place with the keystream (the same call scrambles and unscrambles). */
export function scramble(bytes, key = PAK_KEY) {
  let x = seedOf(key);
  for (let i = 0; i < bytes.length; i++) {
    x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    bytes[i] ^= x & 0xff;
  }
  return bytes;
}

export function isPak(buf) {
  const b = new Uint8Array(buf, 0, Math.min(8, buf.byteLength));
  return String.fromCharCode(...b) === PAK_MAGIC;
}

/** The raw (index + files) bytes, before deflating: files = [{ name, type, bytes }]. */
export function packRaw(files) {
  let off = 0;
  const index = files.map((f) => { const e = { n: f.name, t: f.type, o: off, l: f.bytes.length }; off += f.bytes.length; return e; });
  const ix = new TextEncoder().encode(JSON.stringify(index));
  const raw = new Uint8Array(4 + ix.length + off);
  new DataView(raw.buffer).setUint32(0, ix.length, true);
  raw.set(ix, 4);
  let p = 4 + ix.length;
  for (const f of files) { raw.set(f.bytes, p); p += f.bytes.length; }
  return raw;
}

/** Builds a .pak from already-deflated raw bytes (tools/build-pak.mjs does the deflating). */
export function pakFrom(deflated, rawLength, key = PAK_KEY) {
  const out = new Uint8Array(16 + deflated.length);
  for (let i = 0; i < 8; i++) out[i] = PAK_MAGIC.charCodeAt(i);
  const dv = new DataView(out.buffer);
  dv.setUint32(8, 1, true); dv.setUint32(12, rawLength, true);
  out.set(deflated, 16); scramble(out.subarray(16), key);
  return out;
}

/** Splits raw bytes into entries: Map(name → { type, bytes }). */
export function readRaw(raw) {
  const u = new Uint8Array(raw);
  const n = new DataView(u.buffer, u.byteOffset).getUint32(0, true);
  const index = JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + n)));
  const base = 4 + n;
  return new Map(index.map((e) => [e.n, { type: e.t, bytes: u.subarray(base + e.o, base + e.o + e.l) }]));
}

/** The entries of a .pak (an ArrayBuffer), using the platform's DecompressionStream (or inflate, in Node). */
export async function unpak(buf, inflate, key = PAK_KEY) {
  if (!isPak(buf)) throw new Error('not a Nagori .pak');
  const dv = new DataView(buf);
  const rawLen = dv.getUint32(12, true);
  const body = scramble(new Uint8Array(buf.slice(16)), key);
  let out;
  if (inflate) out = inflate(body);
  else {
    const stream = new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate'));
    out = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  if (out.byteLength !== rawLen) throw new Error('damaged .pak');
  return readRaw(out);
}
