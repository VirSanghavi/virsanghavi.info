"use client";

import { fileSlug } from "@/lib/cms/paths";

/**
 * Images are resized in the browser before they are sent (the longest side
 * at most 1600px), so a 12 MB phone photo becomes a few hundred KB, and
 * named by a hash of their bytes. The server recomputes the same name from
 * the bytes it receives and refuses anything that does not match.
 */

export type PendingImage = {
  /** Site path the image will have, e.g. /uploads/2026/rocket-1a2b3c4d.jpg */
  path: string;
  name: string;
  dataBase64: string;
  year: number;
  /** For previews until the deploy makes the real file reachable. */
  objectUrl: string;
  bytes: number;
};

const MAX_SIDE = 1600;
const MAX_BYTES = 3.5 * 1024 * 1024;

async function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), type, quality));
}

async function hex8(buf: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(digest).slice(0, 4)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function base64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export async function prepareImageFile(file: File): Promise<PendingImage> {
  let out: Blob;
  let ext: "jpg" | "png" | "gif";
  if (file.type === "image/gif") {
    out = file; // keep animation
    ext = "gif";
  } else {
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      throw new Error(`“${file.name}” is not an image this browser can read. Use a JPEG, PNG, WebP or GIF.`);
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    // Screenshots and graphics stay PNG (sharp text, transparency) unless that is huge.
    if (file.type === "image/png") {
      ctx.drawImage(bitmap, 0, 0, w, h);
      const png = await toBlob(canvas, "image/png");
      if (png.size <= 1.5 * 1024 * 1024) {
        out = png;
        ext = "png";
        bitmap.close();
        return finish(file.name, out, ext);
      }
      ctx.clearRect(0, 0, w, h);
    }
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    out = await toBlob(canvas, "image/jpeg", 0.85);
    ext = "jpg";
  }
  return finish(file.name, out, ext);
}

async function finish(name: string, blob: Blob, ext: string): Promise<PendingImage> {
  if (blob.size > MAX_BYTES) throw new Error(`“${name}” is still over 3.5 MB after resizing. Use a smaller image.`);
  const buf = await blob.arrayBuffer();
  const year = new Date().getUTCFullYear();
  return {
    path: `/uploads/${year}/${fileSlug(name)}-${await hex8(buf)}.${ext}`,
    name,
    dataBase64: base64(buf),
    year,
    objectUrl: URL.createObjectURL(blob),
    bytes: blob.size,
  };
}

/** The pending images a document actually references, ready to send with a save. */
export function referenced(pending: Map<string, PendingImage>, ...texts: string[]): PendingImage[] {
  const all = texts.join("\n");
  return [...pending.values()].filter((p) => all.includes(p.path));
}

/** Vercel refuses request bodies over 4.5 MB; keep a margin for the JSON around the images. */
export function tooLarge(images: PendingImage[]): boolean {
  return images.reduce((n, i) => n + i.dataBase64.length, 0) > 4_000_000;
}

export function uploadsPayload(images: PendingImage[]) {
  return images.map((i) => ({ name: i.name, dataBase64: i.dataBase64, year: i.year }));
}

/** Where the admin shows an image from: the in-browser copy if unsaved, else the repositories via /api/admin/asset. */
export function adminSrc(path: string, pending?: Map<string, PendingImage>): string {
  const local = pending?.get(path);
  if (local) return local.objectUrl;
  return path.startsWith("/uploads/") ? `/api/admin/asset?path=${encodeURIComponent(path)}` : path;
}
