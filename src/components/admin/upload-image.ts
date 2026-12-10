import { upload, uploadPresigned } from "@vercel/blob/client";
import type { BlobMode } from "@/lib/blob";

const MAX_IMAGE_EDGE = 2400;

/** Reduz fotos grandes no navegador antes de enviá-las ao limite do Blob. */
async function optimizePhoto(file: File) {
  if (!/^image\/(jpeg|png)$/i.test(file.type) || file.size <= 1.5 * 1024 * 1024) return file;
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) {
    bitmap.close();
    return file;
  }
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.82));
  if (!blob || blob.size >= file.size) return file;
  const name = file.name.replace(/\.[^.]+$/, "") + ".webp";
  return new File([blob], name, { type: "image/webp", lastModified: file.lastModified });
}

/** Envia uma foto do navegador direto para o Vercel Blob e devolve a URL pública. */
export async function uploadImage(file: File, folder: "produtos" | "inicio", mode: BlobMode) {
  const send = mode === "presigned" ? uploadPresigned : upload;
  try {
    const optimized = await optimizePhoto(file);
    const blob = await send(`${folder}/${optimized.name}`, optimized, { access: "public", handleUploadUrl: "/api/admin/upload" });
    return blob.url;
  } catch (error) {
    const raw = error instanceof Error ? error.message : "erro";
    throw new Error(/client token|presigned/i.test(raw)
      ? "o envio não foi autorizado. Confira se o Blob está conectado ao projeto na Vercel e faça o Redeploy."
      : raw);
  }
}
