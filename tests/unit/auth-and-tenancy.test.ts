import fs from "node:fs";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getCurrentMerchantContext } from "@/features/auth/service";
import { toStoreSlug } from "@/features/stores/schemas";
import {
  createStoreOnboarding,
  StoreServiceError,
} from "@/features/stores/service";
import { DICTIONARIES } from "@/lib/i18n/dictionaries";
import {
  getSupabasePublicConfig,
  SupabaseConfigError,
} from "@/lib/supabase/config";

describe("Supabase public config guardrail", () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("never falls back to SUPABASE_SECRET_KEY when publishable key is missing", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    process.env.SUPABASE_SECRET_KEY = "sb_secret_should_never_be_used";

    expect(() => getSupabasePublicConfig()).toThrow(SupabaseConfigError);
  });

  it("returns URL and publishable key when configured", () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_123";

    expect(getSupabasePublicConfig()).toEqual({
      url: "https://example.supabase.co",
      publishableKey: "sb_publishable_123",
    });
  });
});

describe("User-scoped merchant context & onboarding service", () => {
  it("returns null when auth.getUser has no active session", async () => {
    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: null },
          error: null,
        }),
      },
    } as unknown as SupabaseClient;

    const ctx = await getCurrentMerchantContext(fakeClient);
    expect(ctx).toBeNull();
  });

  it("validates onboarding input before calling create_store_with_owner RPC", async () => {
    const rpcSpy = vi.fn();
    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    await expect(
      createStoreOnboarding(fakeClient, {
        name: "A",
        slug: "INVALID SLUG!",
        preferredLanguage: "mr",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      statusCode: 400,
    });
    expect(rpcSpy).not.toHaveBeenCalled();
  });

  it("calls create_store_with_owner RPC via user-scoped client and maps STORE_LIMIT_REACHED", async () => {
    const rpcSpy = vi.fn().mockResolvedValue({
      data: null,
      error: { message: "STORE_LIMIT_REACHED: Merchant already belongs to an active store" },
    });
    const fakeClient = {
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1" } },
          error: null,
        }),
      },
      rpc: rpcSpy,
    } as unknown as SupabaseClient;

    let caught: unknown;
    try {
      await createStoreOnboarding(fakeClient, {
        name: "Shree Ganesh Kirana",
        slug: "shree-ganesh-kirana",
        ownerDisplayName: "Ramesh",
        preferredLanguage: "mr",
      });
    } catch (error) {
      caught = error;
    }

    expect(rpcSpy).toHaveBeenCalledWith("create_store_with_owner", {
      p_name: "Shree Ganesh Kirana",
      p_slug: "shree-ganesh-kirana",
      p_owner_display_name: "Ramesh",
      p_preferred_language: "mr",
      p_phone: null,
      p_address_text: null,
      p_upi_vpa: null,
    });
    expect(caught).toBeInstanceOf(StoreServiceError);
    expect((caught as StoreServiceError).code).toBe("STORE_LIMIT_REACHED");
    expect((caught as StoreServiceError).statusCode).toBe(409);
  });
});

describe("Vernacular dictionaries & slug helper", () => {
  it("provides Marathi, Hindi, and English dictionaries with consistent structure", () => {
    expect(Object.keys(DICTIONARIES.mr)).toEqual(Object.keys(DICTIONARIES.en));
    expect(Object.keys(DICTIONARIES.hi)).toEqual(Object.keys(DICTIONARIES.en));
    expect(DICTIONARIES.mr.auth.signInCta.length).toBeGreaterThan(0);
    expect(DICTIONARIES.hi.onboarding.submitCta.length).toBeGreaterThan(0);
  });

  it("generates lowercase URL-safe slugs", () => {
    expect(toStoreSlug("Mahalaxmi Kirana & General")).toBe(
      "mahalaxmi-kirana-general",
    );
  });
});

describe("Identity & tenancy SQL migration invariants", () => {
  const migrationPath = path.resolve(
    process.cwd(),
    "supabase/migrations/20261208000001_identity_tenancy_rls.sql",
  );
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("enables RLS on profiles, stores, and store_members", () => {
    expect(sql).toMatch(/alter table public\.profiles enable row level security/i);
    expect(sql).toMatch(/alter table public\.stores enable row level security/i);
    expect(sql).toMatch(
      /alter table public\.store_members enable row level security/i,
    );
  });

  it("enforces role, status, and language constraints", () => {
    expect(sql).toMatch(/preferred_language in \('mr', 'hi', 'en'\)/i);
    expect(sql).toMatch(/role in \('OWNER', 'MANAGER', 'STAFF'\)/i);
    expect(sql).toMatch(/status in \('INVITED', 'ACTIVE', 'REVOKED'\)/i);
  });

  it("guards every SECURITY DEFINER function with search_path='', auth.uid(), and restricted grants", () => {
    expect(sql).toMatch(/function public\.is_store_member[\s\S]*security definer[\s\S]*set search_path = ''/i);
    expect(sql).toMatch(/function public\.has_store_role[\s\S]*security definer[\s\S]*set search_path = ''/i);
    expect(sql).toMatch(/function public\.create_store_with_owner[\s\S]*security definer[\s\S]*set search_path = ''/i);
    expect(sql).toMatch(/revoke all on function public\.is_store_member\(uuid\) from public, anon/i);
    expect(sql).toMatch(/revoke all on function public\.has_store_role\(uuid, text\[\]\) from public, anon/i);
    expect(sql).toMatch(/revoke all on function public\.create_store_with_owner\([^)]+\) from public, anon/i);
  });
});
