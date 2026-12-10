"use client";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

/** JSON call to /api/admin, never throwing: network and server errors come back as messages a person can read. */
export async function api<T>(method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, body?: unknown): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    return { ok: false, status: 0, error: "Could not reach the site. Check your connection and try again." };
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Vercel answers an oversized body with a plain-text 413.
  }
  if (!res.ok) {
    const error =
      (data as { error?: string } | null)?.error ??
      (res.status === 413 ? "That save is too large. Save with fewer new images, then add the rest." : `The server answered ${res.status}.`);
    return { ok: false, status: res.status, error };
  }
  return { ok: true, data: data as T };
}
