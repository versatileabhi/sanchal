import { cookies } from "next/headers";
import { DEMO_MODE_KEY } from "@/lib/offline/store-cache";

export async function isServerDemoRequested(
  searchParams?: Promise<Record<string, string | string[] | undefined>>,
): Promise<boolean> {
  if (searchParams) {
    const resolved = await searchParams;
    if (resolved?.demo === "1" || resolved?.demo === "true") {
      return true;
    }
  }
  try {
    const cookieStore = await cookies();
    return cookieStore.get(DEMO_MODE_KEY)?.value === "1";
  } catch {
    return false;
  }
}
