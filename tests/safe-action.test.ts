import { describe, expect, it, vi } from "vitest";
import { FAILED_MESSAGE, OFFLINE_MESSAGE, OUTDATED_MESSAGE, safeAction } from "@/lib/utils/safe-action";

vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));

describe("safeAction", () => {
  it("passes results through", async () => {
    expect(await safeAction(async (n: number) => ({ ok: true as const, n }))(2)).toEqual({ ok: true, n: 2 });
  });

  it("turns a failed save into a message instead of a crash", async () => {
    const outdated = safeAction(async () => {
      throw new Error('Server Action "7f1a" was not found on the server.');
    });
    expect(await outdated()).toEqual({ ok: false, error: OUTDATED_MESSAGE });
    expect(await safeAction(async () => Promise.reject(new TypeError("Failed to fetch")))()).toEqual({ ok: false, error: OFFLINE_MESSAGE });
    expect(await safeAction(async () => Promise.reject(new Error("boom")))()).toEqual({ ok: false, error: FAILED_MESSAGE });
    expect(fetch).toHaveBeenCalled();
  });

  it("lets Next.js redirects through", async () => {
    const redirect = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });
    await expect(safeAction(async () => Promise.reject(redirect))()).rejects.toBe(redirect);
  });
});
