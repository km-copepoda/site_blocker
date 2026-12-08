const ITERATIONS = 310000;
const SALT_BYTES = 16;

function toBase64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(text) {
  return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
}

async function derive(password, salt, iterations) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  return toBase64(new Uint8Array(bits));
}

export async function createPasswordRecord(password) {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  return {
    salt: toBase64(salt),
    iterations: ITERATIONS,
    hash: await derive(password, salt, ITERATIONS),
  };
}

export async function verifyPassword(password, record) {
  const hash = await derive(password, fromBase64(record.salt), record.iterations);
  return hash === record.hash;
}
