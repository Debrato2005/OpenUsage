// The website refresh proof of SC-070, written from the contract and not from the product. Synthetic keys only.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const PROOF = /^[A-Za-z0-9_-]{48}$/;

function boundTo(desktopId, epoch, label = 'OURR') {
  const bound = Buffer.alloc(29);
  bound.write(label);
  bound[4] = 1;
  bound.writeBigUInt64BE(BigInt(epoch), 5);
  bound.write(desktopId.replaceAll('-', ''), 13, 'hex');
  return bound;
}

export function sealRefresh({ desktopId, epoch, key, atMs, label, nonce = randomBytes(12) }) {
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(atMs));
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(boundTo(desktopId, epoch, label));
  return Buffer.concat([nonce, cipher.update(time), cipher.final(), cipher.getAuthTag()]).toString('base64url');
}

/** Returns the request time and the nonce. Throws when the proof has another form, key, desktop or epoch. */
export function openRefresh(proof, { desktopId, epoch, key }) {
  if (typeof proof !== 'string' || !PROOF.test(proof)) throw new Error('A refresh proof is 48 base64url characters');
  const bytes = Buffer.from(proof, 'base64url');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(boundTo(desktopId, epoch));
  decipher.setAuthTag(bytes.subarray(20));
  const time = Buffer.concat([decipher.update(bytes.subarray(12, 20)), decipher.final()]);
  return { atMs: Number(time.readBigUInt64BE()), nonce: bytes.subarray(0, 12).toString('hex') };
}
