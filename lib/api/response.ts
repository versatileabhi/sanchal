import crypto from "node:crypto";
import { NextResponse } from "next/server";

export interface ApiSuccessEnvelope<T> {
  ok: true;
  data: T;
  requestId: string;
}

export interface ApiErrorEnvelope {
  ok: false;
  error: {
    code: string;
    message: string;
    fieldErrors: Record<string, string>;
  };
  requestId: string;
}

export function generateRequestId(): string {
  return crypto.randomUUID();
}

export function okResponse<T>(
  data: T,
  status = 200,
  requestId = generateRequestId(),
) {
  const body: ApiSuccessEnvelope<T> = {
    ok: true,
    data,
    requestId,
  };
  return NextResponse.json(body, { status });
}

export function errorResponse(
  code: string,
  message: string,
  status = 400,
  fieldErrors: Record<string, string> = {},
  requestId = generateRequestId(),
) {
  const body: ApiErrorEnvelope = {
    ok: false,
    error: {
      code,
      message,
      fieldErrors,
    },
    requestId,
  };
  return NextResponse.json(body, { status });
}
