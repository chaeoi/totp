import { InputError } from "./totp.mjs";

export async function readImage(file) {
  if (file.type && !file.type.startsWith("image/")) {
    throw new InputError("请选择图片文件。");
  }
  if (file.size > 24 * 1024 * 1024) {
    throw new InputError("图片超过 24 MB。请裁剪到二维码附近后再试。");
  }

  let image;
  try {
    image = await createImageBitmap(file);
  } catch {
    throw new InputError("无法读取这张图片。请尝试 PNG 或 JPEG 截图。");
  }

  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true, alpha: false });
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const qr = window.jsQR(pixels.data, pixels.width, pixels.height);
    if (!qr) throw new InputError("没有识别到二维码。请使用清晰截图，或裁剪到二维码附近再试。");
    return qr.data;
  } finally {
    image.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

export async function readClipboard() {
  try {
    if (navigator.clipboard?.read) {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imageType = item.types.find((type) => type.startsWith("image/"));
        if (imageType) return readImage(await item.getType(imageType));
      }
      const textItem = items.find((item) => item.types.includes("text/plain"));
      if (textItem) return (await textItem.getType("text/plain")).text();
    } else if (navigator.clipboard?.readText) {
      return await navigator.clipboard.readText();
    }
  } catch {
    throw new InputError("无法读取剪贴板。请直接粘贴，或选择二维码图片。");
  }
  throw new InputError("剪贴板中没有图片或文本。请先复制二维码或密钥。");
}
