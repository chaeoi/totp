const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const HASHES = new Map([
  ["SHA1", "SHA-1"],
  ["SHA256", "SHA-256"],
  ["SHA512", "SHA-512"],
]);

export class InputError extends Error {}

function decodeBase32(input) {
  const clean = input.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z2-7]+=*$/.test(clean)) {
    throw new InputError("密钥格式无效。请粘贴设置双重验证时提供的 Base32 密钥。");
  }

  const [characters] = clean.split("=");
  const byteCount = Math.floor(characters.length * 5 / 8);
  const padding = clean.length - characters.length;
  const remainder = characters.length * 5 % 8;
  if (!byteCount || remainder >= 5 || (padding && clean.length % 8 !== 0)) {
    throw new InputError("Base32 密钥长度无效。请检查是否复制完整。");
  }

  const bytes = new Uint8Array(byteCount);
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of characters) {
    buffer = (buffer << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[index++] = buffer >> bits;
      buffer &= (1 << bits) - 1;
    }
  }
  if (buffer) throw new InputError("Base32 密钥末尾无效。请重新复制密钥。");
  return bytes;
}

export function parseInput(input) {
  const value = input.trim();
  if (!value) throw new InputError("请粘贴密钥或配置链接。");
  if (value.length > 8192) throw new InputError("内容太长。请粘贴单条 TOTP 配置。");

  if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) {
    return { secret: decodeBase32(value), hash: "SHA-1", digits: 6, period: 30, label: "" };
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new InputError("配置链接格式有误。请检查链接是否复制完整。");
  }
  if (url.protocol !== "otpauth:" || url.host.toLowerCase() !== "totp" ||
      url.username || url.password) {
    throw new InputError("请选择开头为 otpauth://totp/ 的单账户配置二维码或链接。");
  }

  const params = url.searchParams;
  const hash = HASHES.get((params.get("algorithm") ?? "SHA1").toUpperCase());
  if (!hash) throw new InputError("该配置使用的算法暂不支持。");

  const digitText = params.get("digits") ?? "6";
  if (digitText !== "6" && digitText !== "8") {
    throw new InputError("请选择使用 6 位或 8 位验证码的 TOTP 配置。");
  }

  const periodText = params.get("period") ?? "30";
  const period = Number(periodText);
  if (!/^\d+$/.test(periodText) || !Number.isSafeInteger(period) || period <= 0) {
    throw new InputError("配置链接里的验证码周期无效。");
  }

  let label;
  try {
    label = decodeURIComponent(url.pathname.slice(1)).trim();
  } catch {
    throw new InputError("配置链接里的账户名称格式无效。");
  }
  const secretText = params.get("secret");
  if (!secretText) throw new InputError("配置链接缺少密钥。");

  return {
    secret: decodeBase32(secretText),
    hash,
    digits: Number(digitText),
    period,
    label: label || params.get("issuer")?.trim() || "",
  };
}

export async function makeAuthenticator({ secret, hash, digits, period, label }) {
  let key;
  try {
    key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash }, false, ["sign"]);
  } finally {
    secret.fill(0);
  }
  return { key, digits, period, label };
}

export async function generateCode({ key, digits }, counter) {
  const message = new DataView(new ArrayBuffer(8));
  message.setBigUint64(0, BigInt(counter));
  const signature = await crypto.subtle.sign("HMAC", key, message);
  const mac = new DataView(signature);
  const offset = mac.getUint8(mac.byteLength - 1) & 15;
  const number = mac.getUint32(offset) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, "0");
}
