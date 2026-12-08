import crypto from "node:crypto";

export const MAX_INVOICE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export type AllowedInvoiceMimeType =
  | "image/jpeg"
  | "image/png"
  | "image/webp"
  | "application/pdf";

export class FileValidationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode = 400,
  ) {
    super(message);
    this.name = "FileValidationError";
  }
}

export interface ValidatedInvoiceUpload {
  mimeType: AllowedInvoiceMimeType;
  extension: "jpg" | "png" | "webp" | "pdf";
  sizeBytes: number;
  storagePath: string;
}

const EXTENSION_BY_MIME: Record<
  AllowedInvoiceMimeType,
  "jpg" | "png" | "webp" | "pdf"
> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp", "pdf"]);

/**
 * Inspects actual file magic bytes rather than trusting browser MIME headers.
 */
export function detectMagicMimeType(
  bytes: Uint8Array,
): AllowedInvoiceMimeType | null {
  if (bytes.length < 12) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }

  // WEBP: "RIFF" .... "WEBP"
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }

  // PDF: "%PDF-"
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return "application/pdf";
  }

  return null;
}

/**
 * Estimates page count for simple uncompressed/text PDF structures and blocks
 * obvious multi-page PDFs in Round 1.
 */
export function estimatePdfPageCount(bytes: Uint8Array): number {
  const latin1 = Buffer.from(bytes).toString("latin1");
  const matches = latin1.match(/\/Type\s*\/Page(?![sS\w])/g);
  return matches ? matches.length : 1;
}

/**
 * Validates invoice file size, extension, magic bytes, single-page cap, and
 * generates a server-controlled UUID storage path under `storeId/invoiceId/`.
 */
export function validateAndPrepareInvoiceUpload(params: {
  storeId: string;
  invoiceId: string;
  originalFileName: string;
  declaredMimeType?: string;
  bytes: Uint8Array;
}): ValidatedInvoiceUpload {
  const { storeId, invoiceId, originalFileName, bytes } = params;

  if (bytes.length === 0) {
    throw new FileValidationError("EMPTY_FILE", "Uploaded file is empty.", 400);
  }

  if (bytes.length > MAX_INVOICE_FILE_BYTES) {
    throw new FileValidationError(
      "FILE_TOO_LARGE",
      "Invoice file exceeds the 5 MB limit.",
      413,
    );
  }

  const extMatch = originalFileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch?.[1] ?? "";
  if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
    throw new FileValidationError(
      "UNSUPPORTED_EXTENSION",
      "Only JPG, PNG, WEBP, and single-page PDF invoices are supported.",
      400,
    );
  }

  const detectedMime = detectMagicMimeType(bytes);
  if (!detectedMime) {
    throw new FileValidationError(
      "INVALID_FILE_SIGNATURE",
      "File content does not match a supported JPG, PNG, WEBP, or PDF signature.",
      400,
    );
  }

  if (detectedMime === "application/pdf" && estimatePdfPageCount(bytes) > 1) {
    throw new FileValidationError(
      "MULTI_PAGE_UNSUPPORTED",
      "Only single-page PDFs are supported in this release. Upload one page at a time.",
      400,
    );
  }

  const canonicalExt = EXTENSION_BY_MIME[detectedMime];
  const storagePath = `${storeId}/${invoiceId}/${crypto.randomUUID()}.${canonicalExt}`;

  return {
    mimeType: detectedMime,
    extension: canonicalExt,
    sizeBytes: bytes.length,
    storagePath,
  };
}
