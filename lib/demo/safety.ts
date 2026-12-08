export class DemoSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DemoSafetyError";
  }
}

export interface DemoEnvCheckInput {
  nodeEnv?: string;
  appUrl?: string;
  supabaseUrl?: string;
  confirmNonProd?: string;
}

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

function isLocalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Prevents demo seed/reset scripts from running against production environments
 * or unconfirmed remote Supabase instances.
 */
export function assertSafeDemoEnvironment(input: DemoEnvCheckInput): void {
  if (input.nodeEnv?.toLowerCase() === "production") {
    throw new DemoSafetyError(
      "REFUSED: Demo seed/reset scripts cannot run when NODE_ENV=production.",
    );
  }

  const supabaseUrl = input.supabaseUrl?.trim() ?? "";
  if (!supabaseUrl) {
    throw new DemoSafetyError(
      "Missing NEXT_PUBLIC_SUPABASE_URL for demo seed/reset.",
    );
  }

  const appUrl = input.appUrl?.trim();
  if (appUrl && !isLocalUrl(appUrl)) {
    throw new DemoSafetyError(
      `REFUSED: NEXT_PUBLIC_APP_URL (${appUrl}) is not a local URL.`,
    );
  }

  if (
    !isLocalUrl(supabaseUrl) &&
    input.confirmNonProd?.toLowerCase() !== "true"
  ) {
    throw new DemoSafetyError(
      "REFUSED: Remote Supabase target detected. Set SANCHAL_DEMO_CONFIRM_NONPROD=true only for a dedicated non-production test project.",
    );
  }
}
