import { okResponse } from "@/lib/api/response";

export async function GET() {
  return okResponse({ status: "ok", service: "sanchal" }, 200);
}
