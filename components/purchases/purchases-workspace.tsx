"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@/components/ui";
import {
  DEMO_UPDATED_EVENT,
  emitDemoSnapshotUpdated,
} from "@/components/layout/demo-mode-bar";
import type { ProductCatalogItem } from "@/features/catalog/types";
import { computeReviewedLineMetrics } from "@/features/purchases/service";
import type {
  InvoiceDetailResponse,
  PurchaseInvoiceLineRecord,
  PurchaseInvoiceRecord,
} from "@/features/purchases/types";
import { DEMO_STORE_ID } from "@/lib/demo/judge-preset";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import {
  applyDemoInvoiceConfirm,
  ensureJudgeDemoSnapshot,
  writeStoreSnapshot,
} from "@/lib/offline/store-cache";
import { formatBaseQuantity, formatINR } from "@/lib/utils/currency";

const OCR_RATE_LIMIT_MESSAGE =
  "OCR rate limit reached — please wait a few seconds and retry.";
const OCR_TIMEOUT_MESSAGE =
  "Invoice OCR timed out — try a smaller/clearer photo or retry.";
const CLIENT_DOWNSCALE_THRESHOLD_BYTES = 1024 * 1024;
const CLIENT_DOWNSCALE_MAX_EDGE_PX = 1800;

function formatOcrErrorMessage(
  errorCode?: string | null,
  fallbackMessage?: string | null,
): string {
  if (
    errorCode === "OCR_PROVIDER_RATE_LIMITED" ||
    errorCode === "OCR_PROVIDER_HTTP_429"
  ) {
    return OCR_RATE_LIMIT_MESSAGE;
  }
  if (errorCode === "OCR_TIMEOUT") {
    return OCR_TIMEOUT_MESSAGE;
  }
  if (fallbackMessage) {
    return fallbackMessage;
  }
  return errorCode ? `OCR failed (${errorCode}).` : "OCR failed (OCR_FAILED).";
}

async function prepareInvoiceFileForUpload(file: File): Promise<File> {
  if (
    file.type === "application/pdf" ||
    file.size <= CLIENT_DOWNSCALE_THRESHOLD_BYTES
  ) {
    return file;
  }

  const isSupportedRaster =
    file.type === "image/jpeg" ||
    file.type === "image/png" ||
    file.type === "image/webp" ||
    /\.(jpe?g|png|webp)$/i.test(file.name);

  if (!isSupportedRaster || typeof document === "undefined") {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Image decode failed"));
      img.src = objectUrl;
    });

    const maxEdge = Math.max(image.naturalWidth, image.naturalHeight);
    if (maxEdge <= 0) {
      return file;
    }

    const scale =
      maxEdge > CLIENT_DOWNSCALE_MAX_EDGE_PX
        ? CLIENT_DOWNSCALE_MAX_EDGE_PX / maxEdge
        : 1;
    const targetWidth = Math.max(1, Math.round(image.naturalWidth * scale));
    const targetHeight = Math.max(1, Math.round(image.naturalHeight * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return file;
    }

    // Fill white background before drawing so PNG/WebP alpha flattens cleanly to JPEG
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.drawImage(image, 0, 0, targetWidth, targetHeight);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.82);
    });
    if (!blob || blob.size === 0 || blob.size >= file.size) {
      return file;
    }

    const baseName = file.name.replace(/\.[^.]+$/, "") || "invoice";
    return new File([blob], `${baseName}.jpg`, {
      type: "image/jpeg",
      lastModified: file.lastModified,
    });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export interface PurchasesWorkspaceProps {
  storeId: string;
  language: SupportedLanguage;
  isFirstInvoiceStore: boolean;
  initialInvoices: PurchaseInvoiceRecord[];
  initialProducts: ProductCatalogItem[];
  initialSelectedInvoice: InvoiceDetailResponse | null;
  isDemoMode?: boolean;
}

export function PurchasesWorkspace({
  storeId,
  language,
  isFirstInvoiceStore,
  initialInvoices,
  initialProducts,
  initialSelectedInvoice,
  isDemoMode = false,
}: PurchasesWorkspaceProps) {
  const router = useRouter();
  const dict = getDictionary(language);
  const demoActive = isDemoMode || storeId === DEMO_STORE_ID;

  const [invoices, setInvoices] =
    useState<PurchaseInvoiceRecord[]>(initialInvoices);
  const [products, setProducts] =
    useState<ProductCatalogItem[]>(initialProducts);
  const [selectedDetail, setSelectedDetail] =
    useState<InvoiceDetailResponse | null>(initialSelectedInvoice);
  const [draftLines, setDraftLines] = useState<PurchaseInvoiceLineRecord[]>(
    initialSelectedInvoice?.lines ?? [],
  );
  const [verifiedAmberFields, setVerifiedAmberFields] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isSavingLines, setIsSavingLines] = useState(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [feedback, setFeedback] = useState<{
    variant: "success" | "danger" | "warning" | "info";
    message: string;
  } | null>(null);
  const confirmIdempotencyKeyRef = useRef<string | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    const syncDemo = () => {
      if (!demoActive) return;
      void ensureJudgeDemoSnapshot().then((snap) => {
        if (!active) return;
        setInvoices(snap.invoices);
        setProducts(snap.products);
        const firstId = snap.invoices[0]?.id;
        const detail = firstId ? (snap.invoiceDetails[firstId] ?? null) : null;
        setSelectedDetail(detail);
        setDraftLines(detail?.lines ?? []);
        setVerifiedAmberFields(false);
      });
    };

    syncDemo();
    window.addEventListener(DEMO_UPDATED_EVENT, syncDemo);
    return () => {
      active = false;
      window.removeEventListener(DEMO_UPDATED_EVENT, syncDemo);
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
      }
    };
  }, [storeId, demoActive]);

  async function loadInvoiceDetail(invoiceId: string) {
    const res = await fetch(
      `/api/stores/${storeId}/invoices/${invoiceId}`,
      { method: "GET" },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      ok: boolean;
      data?: InvoiceDetailResponse;
    };
    if (json.ok && json.data) {
      setSelectedDetail(json.data);
      setDraftLines(json.data.lines);
      confirmIdempotencyKeyRef.current = crypto.randomUUID();
      return json.data;
    }
    return null;
  }

  async function refreshListAndCatalog() {
    const [invRes, prodRes] = await Promise.all([
      fetch(`/api/stores/${storeId}/invoices`, { method: "GET" }),
      fetch(`/api/stores/${storeId}/products`, { method: "GET" }),
    ]);
    if (invRes.ok) {
      const invJson = (await invRes.json()) as {
        ok: boolean;
        data?: { invoices: PurchaseInvoiceRecord[] };
      };
      if (invJson.ok && invJson.data) {
        setInvoices(invJson.data.invoices);
      }
    }
    if (prodRes.ok) {
      const prodJson = (await prodRes.json()) as {
        ok: boolean;
        data?: { products: ProductCatalogItem[] };
      };
      if (prodJson.ok && prodJson.data) {
        setProducts(prodJson.data.products);
      }
    }
    router.refresh();
  }

  async function pollInvoiceStatus(invoiceId: string, attempt = 0) {
    if (attempt > 30) {
      setFeedback({
        variant: "warning",
        message: "OCR is taking longer than expected. Refresh status shortly.",
      });
      return;
    }

    const res = await fetch(
      `/api/stores/${storeId}/invoices/${invoiceId}/status`,
      { method: "GET" },
    );
    if (!res.ok) return;

    const json = (await res.json()) as {
      ok: boolean;
      data?: {
        invoiceStatus: string;
        latestJob?: { status: string; last_error_code: string | null } | null;
      };
    };
    if (!json.ok || !json.data) return;

    const { invoiceStatus, latestJob } = json.data;
    if (invoiceStatus === "NEEDS_REVIEW") {
      await loadInvoiceDetail(invoiceId);
      await refreshListAndCatalog();
      setFeedback({
        variant: "info",
        message: "OCR extraction complete. Review pack conversion before confirming.",
      });
      return;
    }

    if (invoiceStatus === "FAILED") {
      await loadInvoiceDetail(invoiceId);
      await refreshListAndCatalog();
      setFeedback({
        variant: "danger",
        message: formatOcrErrorMessage(latestJob?.last_error_code),
      });
      return;
    }

    const delayMs = Math.min(4000, 800 + attempt * 400);
    pollTimerRef.current = setTimeout(() => {
      void pollInvoiceStatus(invoiceId, attempt + 1);
    }, delayMs);
  }

  async function handleUploadAndExtract(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);

    if (!selectedFile) {
      setFeedback({
        variant: "danger",
        message: "Select a JPG, PNG, WEBP, or single-page PDF invoice first.",
      });
      return;
    }

    setIsUploading(true);
    try {
      const fileToUpload = await prepareInvoiceFileForUpload(selectedFile);
      const formData = new FormData();
      formData.append("file", fileToUpload);

      const uploadRes = await fetch(`/api/stores/${storeId}/invoices`, {
        method: "POST",
        body: formData,
      });

      const uploadJson = (await uploadRes.json()) as {
        ok: boolean;
        data?: { invoice: PurchaseInvoiceRecord };
        error?: { message?: string };
      };

      if (!uploadRes.ok || !uploadJson.ok || !uploadJson.data) {
        setFeedback({
          variant: "danger",
          message: uploadJson.error?.message ?? "Failed to upload invoice.",
        });
        return;
      }

      const invoice = uploadJson.data.invoice;
      setInvoices((prev) => [invoice, ...prev]);

      // 202 Accepted: enqueue durable OCR job
      const extractRes = await fetch(
        `/api/stores/${storeId}/invoices/${invoice.id}/extract`,
        { method: "POST" },
      );

      const extractJson = (await extractRes.json()) as {
        ok: boolean;
        data?: { processUrl: string; statusUrl: string };
        error?: { message?: string };
      };

      if (!extractRes.ok || !extractJson.ok || !extractJson.data) {
        setFeedback({
          variant: "danger",
          message:
            extractJson.error?.message ?? "Failed to queue OCR extraction job.",
        });
        return;
      }

      setFeedback({
        variant: "info",
        message: `${dict.purchases.processingStatus} (QUEUED → PROCESSING)...`,
      });
      setSelectedFile(null);

      // Start status polling concurrently while invoking bounded Round 1 processing route
      void pollInvoiceStatus(invoice.id, 0);

      const procRes = await fetch(extractJson.data.processUrl, {
        method: "POST",
      });
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      if (!procRes.ok) {
        const procErr = (await procRes.json().catch(() => null)) as {
          error?: { code?: string; message?: string };
        } | null;
        setFeedback({
          variant: "danger",
          message: formatOcrErrorMessage(
            procErr?.error?.code,
            procErr?.error?.message ??
              "Bounded OCR processing failed. Retry extraction or check AI provider env vars.",
          ),
        });
      }

      await loadInvoiceDetail(invoice.id);
      await refreshListAndCatalog();
    } catch {
      setFeedback({
        variant: "danger",
        message: "Network error during invoice upload/OCR.",
      });
    } finally {
      setIsUploading(false);
    }
  }

  function updateDraftLine(
    lineId: string,
    patch: Partial<PurchaseInvoiceLineRecord>,
  ) {
    setDraftLines((prev) =>
      prev.map((line) => {
        if (line.id !== lineId) return line;
        const merged = { ...line, ...patch, review_status: "EDITED" as const };
        const metrics = computeReviewedLineMetrics({
          quantityPurchased: merged.quantity_purchased,
          unitsPerPurchaseUnit: merged.units_per_purchase_unit,
          lineTotalPayable: merged.line_total_payable,
        });
        return {
          ...merged,
          quantity_base_units: metrics.quantityBaseUnits,
          inventory_cost_per_base_unit: metrics.inventoryCostPerBaseUnit,
        };
      }),
    );
  }

  async function saveLines(): Promise<boolean> {
    if (!selectedDetail) return false;
    setIsSavingLines(true);
    try {
      if (demoActive) {
        const snap = await ensureJudgeDemoSnapshot();
        const existingDetail = snap.invoiceDetails[selectedDetail.invoice.id];
        if (!existingDetail) return false;
        const updatedDetail: InvoiceDetailResponse = {
          ...existingDetail,
          lines: draftLines,
        };
        await writeStoreSnapshot({
          ...snap,
          invoiceDetails: {
            ...snap.invoiceDetails,
            [selectedDetail.invoice.id]: updatedDetail,
          },
          updatedAtIso: new Date().toISOString(),
        });
        setSelectedDetail(updatedDetail);
        setFeedback({ variant: "success", message: "Review changes saved locally." });
        emitDemoSnapshotUpdated();
        return true;
      }

      const res = await fetch(
        `/api/stores/${storeId}/invoices/${selectedDetail.invoice.id}/lines`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            lines: draftLines.map((line) => ({
              id: line.id,
              matchedProductId: line.matched_product_id,
              proposedProductName: line.proposed_product_name,
              proposedSellingPrice: line.proposed_selling_price,
              proposedReorderLevel: line.proposed_reorder_level,
              quantityPurchased: line.quantity_purchased,
              purchaseUnitLabel: line.purchase_unit_label,
              unitsPerPurchaseUnit: line.units_per_purchase_unit,
              baseUnitLabel: line.base_unit_label,
              lineNetAmount: line.line_net_amount,
              taxAmount: line.tax_amount,
              lineTotalPayable: line.line_total_payable,
              mrp: line.mrp,
              batchCode: line.batch_code,
              expiryDate: line.expiry_date,
              reviewStatus: line.review_status,
            })),
          }),
        },
      );

      const json = (await res.json()) as {
        ok: boolean;
        data?: InvoiceDetailResponse;
        error?: { message?: string };
      };

      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          variant: "danger",
          message: json.error?.message ?? "Could not save line changes.",
        });
        return false;
      }

      setSelectedDetail(json.data);
      setDraftLines(json.data.lines);
      setFeedback({ variant: "success", message: "Review changes saved." });
      return true;
    } finally {
      setIsSavingLines(false);
    }
  }

  async function handleConfirmPurchase() {
    if (!selectedDetail) return;
    setFeedback(null);

    if (hasAmberReview && !verifiedAmberFields) {
      setFeedback({
        variant: "warning",
        message:
          "Please review and check the confirmation box for all amber low-confidence / expiry cells before committing batches.",
      });
      return;
    }

    if (demoActive) {
      setIsConfirming(true);
      try {
        const snap = await ensureJudgeDemoSnapshot();
        const key =
          confirmIdempotencyKeyRef.current ??
          (confirmIdempotencyKeyRef.current = crypto.randomUUID());
        const committed = applyDemoInvoiceConfirm(snap, {
          invoiceId: selectedDetail.invoice.id,
          lines: draftLines,
          idempotencyKey: key,
        });
        await writeStoreSnapshot(committed.snapshot);
        setSelectedDetail(committed.detail);
        setDraftLines(committed.detail.lines);
        setInvoices(committed.snapshot.invoices);
        setProducts(committed.snapshot.products);
        emitDemoSnapshotUpdated();
        setFeedback({
          variant: "success",
          message: `Purchase confirmed atomically! Committed ${committed.detail.lines.length} FEFO batch(es) to inventory.`,
        });
      } catch (err) {
        setFeedback({
          variant: "danger",
          message:
            err instanceof Error
              ? err.message
              : "Invoice confirmation blocked under NEEDS_REVIEW.",
        });
      } finally {
        setIsConfirming(false);
      }
      return;
    }

    const saved = await saveLines();
    if (!saved) return;

    setIsConfirming(true);
    try {
      const res = await fetch(
        `/api/stores/${storeId}/invoices/${selectedDetail.invoice.id}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            idempotencyKey:
              confirmIdempotencyKeyRef.current ??
              (confirmIdempotencyKeyRef.current = crypto.randomUUID()),
          }),
        },
      );

      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          createdProductsCount: number;
          createdBatchesCount: number;
          idempotentReplay: boolean;
        };
        error?: { message?: string };
      };

      if (!res.ok || !json.ok || !json.data) {
        setFeedback({
          variant: "danger",
          message:
            json.error?.message ??
            "Invoice confirmation blocked. Verify pack conversions on all lines.",
        });
        return;
      }

      setFeedback({
        variant: "success",
        message: `Purchase confirmed! Created ${json.data.createdProductsCount} new product(s) and ${json.data.createdBatchesCount} batch(es).`,
      });
      await loadInvoiceDetail(selectedDetail.invoice.id);
      await refreshListAndCatalog();
    } finally {
      setIsConfirming(false);
    }
  }

  async function handleRejectInvoice() {
    if (!selectedDetail) return;
    if (demoActive) {
      const snap = await ensureJudgeDemoSnapshot();
      const existing = snap.invoiceDetails[selectedDetail.invoice.id];
      if (!existing) return;
      const rejected = {
        ...existing.invoice,
        status: "REJECTED" as const,
        updated_at: new Date().toISOString(),
      };
      const nextDetail: InvoiceDetailResponse = {
        ...existing,
        invoice: rejected,
      };
      await writeStoreSnapshot({
        ...snap,
        invoices: snap.invoices.map((i) =>
          i.id === rejected.id ? rejected : i,
        ),
        invoiceDetails: {
          ...snap.invoiceDetails,
          [rejected.id]: nextDetail,
        },
      });
      setSelectedDetail(nextDetail);
      setInvoices((prev) =>
        prev.map((i) => (i.id === rejected.id ? rejected : i)),
      );
      emitDemoSnapshotUpdated();
      setFeedback({ variant: "warning", message: "Invoice rejected." });
      return;
    }

    const res = await fetch(
      `/api/stores/${storeId}/invoices/${selectedDetail.invoice.id}/reject`,
      { method: "POST" },
    );
    if (res.ok) {
      setFeedback({ variant: "warning", message: "Invoice rejected." });
      await loadInvoiceDetail(selectedDetail.invoice.id);
      await refreshListAndCatalog();
    }
  }

  const hasMissingConversion = draftLines.some(
    (l) =>
      l.review_status !== "REJECTED" &&
      (!l.quantity_purchased ||
        !l.units_per_purchase_unit ||
        !l.base_unit_label),
  );

  const hasAmberReview = useMemo(
    () =>
      draftLines.some(
        (l) =>
          l.review_status !== "REJECTED" &&
          ((l.confidence !== null && l.confidence < 0.8) ||
            !l.units_per_purchase_unit ||
            !l.expiry_date ||
            l.warnings.length > 0),
      ),
    [draftLines],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-foreground">
          {dict.purchases.title}
        </h1>
        <p className="text-sm text-ink-secondary">{dict.purchases.subtitle}</p>
      </div>

      {isFirstInvoiceStore ? (
        <Alert variant="warning" title={dict.purchases.firstBillTitle}>
          {dict.purchases.firstBillBody}
        </Alert>
      ) : null}

      {feedback ? (
        <Alert variant={feedback.variant}>{feedback.message}</Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>{dict.purchases.uploadLabel}</CardTitle>
            <CardDescription>{dict.purchases.uploadHint}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="border border-saffron/30 bg-saffron-soft/35 p-3 text-xs space-y-1.5">
              <p className="font-semibold text-foreground">
                Guided Bill Framing &amp; Anti-Glare Tips
              </p>
              <ul className="list-disc pl-4 space-y-0.5 text-ink-secondary">
                <li>Place bill flat on counter; align all 4 corners inside frame.</li>
                <li>Tilt phone slightly to avoid overhead bulb glare on glossy thermal/GST paper.</li>
                <li>Single-page bills only; low-confidence cells highlight in amber under <code>NEEDS_REVIEW</code>.</li>
              </ul>
            </div>

            <form onSubmit={handleUploadAndExtract} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="invoice-file-input">Supplier Bill File</Label>
                <Input
                  id="invoice-file-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  capture="environment"
                  onChange={(event) =>
                    setSelectedFile(event.target.files?.[0] ?? null)
                  }
                />
              </div>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                disabled={isUploading || !selectedFile || demoActive}
              >
                {demoActive
                  ? "Sample NEEDS_REVIEW Bill Loaded →"
                  : isUploading
                    ? dict.purchases.uploadingCta
                    : dict.purchases.uploadCta}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <div className="flex items-baseline justify-between gap-2">
              <CardTitle>{dict.purchases.recentInvoicesTitle}</CardTitle>
              <span className="tabular-inr text-xs font-medium text-ink-muted">
                {invoices.length} bill(s)
              </span>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {invoices.length === 0 ? (
              <p className="px-5 py-4 text-sm text-ink-muted">
                {dict.purchases.emptyInvoices}
              </p>
            ) : (
              <div className="divide-y divide-border-warm/70">
                {invoices.map((inv) => {
                  const isSelected = selectedDetail?.invoice.id === inv.id;
                  return (
                    <button
                      key={inv.id}
                      type="button"
                      onClick={() => void loadInvoiceDetail(inv.id)}
                      className={[
                        "w-full flex flex-wrap items-center justify-between gap-3 border-l-4 px-5 py-3 text-left text-sm transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-saffron",
                        isSelected
                          ? "border-l-saffron bg-saffron-soft/45"
                          : "border-l-transparent bg-surface hover:bg-sandstone/25",
                      ].join(" ")}
                    >
                      <div>
                        <p className="font-semibold text-foreground">
                          {inv.supplier_name_extracted || "Uploaded Bill"}{" "}
                          {inv.invoice_number ? `· ${inv.invoice_number}` : ""}
                        </p>
                        <p className="tabular-inr text-xs text-ink-muted">
                          {inv.invoice_date || inv.created_at.slice(0, 10)} ·{" "}
                          {Math.round(inv.file_size_bytes / 1024)} KB
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5">
                        {inv.grand_total !== null ? (
                          <span className="tabular-inr font-[family-name:var(--font-display)] font-semibold text-foreground">
                            {formatINR(inv.grand_total)}
                          </span>
                        ) : null}
                        <Badge
                          variant={
                            inv.status === "CONFIRMED"
                              ? "forest"
                              : inv.status === "FAILED" ||
                                  inv.status === "REJECTED"
                                ? "danger"
                                : "saffron"
                          }
                        >
                          {inv.status}
                        </Badge>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {selectedDetail ? (
        <Card className="border-border-strong">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>{dict.purchases.reviewTitle}</CardTitle>
                <CardDescription>
                  {selectedDetail.invoice.supplier_name_extracted || "Supplier"}{" "}
                  · Status:{" "}
                  <strong>{selectedDetail.invoice.status}</strong>
                  {selectedDetail.latestJob
                    ? ` · OCR Job: ${selectedDetail.latestJob.status}`
                    : ""}
                </CardDescription>
              </div>
              {selectedDetail.invoice.totals_mismatch_warning ? (
                <Badge variant="danger">Totals mismatch warning</Badge>
              ) : null}
            </div>
            <p className="text-xs text-amber-status pt-1">
              {dict.purchases.conversionWarning}
            </p>
            <p className="text-xs text-ink-muted">
              {dict.purchases.taxConventionNote}
            </p>
          </CardHeader>

          <CardContent className="space-y-4">
            {draftLines.length === 0 ? (
              <p className="text-sm text-ink-muted">
                No extracted lines available for this invoice yet.
              </p>
            ) : (
              draftLines.map((line) => {
                const isNewProduct = !line.matched_product_id;
                const conversionMissing =
                  !line.quantity_purchased ||
                  !line.units_per_purchase_unit ||
                  !line.base_unit_label;
                const readOnly =
                  selectedDetail.invoice.status === "CONFIRMED" ||
                  selectedDetail.invoice.status === "REJECTED";
                const lowConfidence =
                  line.confidence !== null && line.confidence < 0.8;
                const factorAmber = !readOnly && !line.units_per_purchase_unit;
                const expiryAmber = !readOnly && !line.expiry_date;

                return (
                  <div
                    key={line.id}
                    className={
                      lowConfidence || factorAmber || expiryAmber
                        ? "rounded-none border-2 border-amber-status bg-amber-soft/20 p-4 space-y-3"
                        : "rounded-none border border-border-warm bg-surface p-4 space-y-3"
                    }
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="tabular-inr text-xs font-semibold text-ink-muted">
                          Line {line.line_number}
                          {line.confidence !== null
                            ? ` · OCR ${Math.round(line.confidence * 100)}%`
                            : ""}
                        </span>
                        <p className="font-semibold text-foreground">
                          {line.raw_description}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {lowConfidence ? (
                          <Badge variant="amber">Low confidence</Badge>
                        ) : null}
                        {conversionMissing ? (
                          <Badge variant="amber">Conversion required</Badge>
                        ) : (
                          <Badge variant="forest" className="tabular-inr">
                            {line.quantity_purchased} {line.purchase_unit_label}{" "}
                            × {line.units_per_purchase_unit} ={" "}
                            {formatBaseQuantity(
                              line.quantity_base_units,
                              line.base_unit_label ?? "unit",
                            )}
                          </Badge>
                        )}
                        {line.warnings.map((w) => (
                          <Badge key={w} variant="amber">
                            {w}
                          </Badge>
                        ))}
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="space-y-1">
                        <Label htmlFor={`match-${line.id}`}>
                          Catalogue Match
                        </Label>
                        <select
                          id={`match-${line.id}`}
                          disabled={readOnly}
                          value={line.matched_product_id ?? ""}
                          onChange={(e) => {
                            const matched = products.find(
                              (p) => p.id === e.target.value,
                            );
                            updateDraftLine(line.id, {
                              matched_product_id: e.target.value || null,
                              base_unit_label:
                                matched?.base_unit_label ??
                                line.base_unit_label,
                            });
                          }}
                          className="min-h-11 w-full rounded-none border border-border-strong bg-input px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
                        >
                          <option value="">+ Create new product</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({p.base_unit_label})
                            </option>
                          ))}
                        </select>
                      </div>

                      {isNewProduct ? (
                        <>
                          <div className="space-y-1">
                            <Label htmlFor={`new-name-${line.id}`}>
                              New Product Name
                            </Label>
                            <Input
                              id={`new-name-${line.id}`}
                              disabled={readOnly}
                              value={line.proposed_product_name ?? ""}
                              onChange={(e) =>
                                updateDraftLine(line.id, {
                                  proposed_product_name: e.target.value,
                                })
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label htmlFor={`new-reorder-${line.id}`}>
                              Reorder Level (Optional)
                            </Label>
                            <Input
                              id={`new-reorder-${line.id}`}
                              type="number"
                              min="0"
                              step="0.001"
                              disabled={readOnly}
                              placeholder="Optional"
                              value={line.proposed_reorder_level ?? ""}
                              onChange={(e) =>
                                updateDraftLine(line.id, {
                                  proposed_reorder_level: e.target.value
                                    ? Number(e.target.value)
                                    : null,
                                })
                              }
                            />
                          </div>
                        </>
                      ) : null}

                      <div className="space-y-1">
                        <Label htmlFor={`qty-purch-${line.id}`}>
                          Purchase Qty
                        </Label>
                        <Input
                          id={`qty-purch-${line.id}`}
                          type="number"
                          min="0.001"
                          step="0.001"
                          disabled={readOnly}
                          value={line.quantity_purchased ?? ""}
                          onChange={(e) =>
                            updateDraftLine(line.id, {
                              quantity_purchased: e.target.value
                                ? Number(e.target.value)
                                : null,
                            })
                          }
                        />
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`purch-unit-${line.id}`}>
                          Purchase Unit
                        </Label>
                        <Input
                          id={`purch-unit-${line.id}`}
                          disabled={readOnly}
                          placeholder="case / box / dozen"
                          value={line.purchase_unit_label ?? ""}
                          onChange={(e) =>
                            updateDraftLine(line.id, {
                              purchase_unit_label: e.target.value || null,
                            })
                          }
                        />
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`factor-${line.id}`}>
                          Units per Purchase Unit
                        </Label>
                        <Input
                          id={`factor-${line.id}`}
                          type="number"
                          min="0.001"
                          step="0.001"
                          disabled={readOnly}
                          placeholder="e.g. 24"
                          className={
                            factorAmber
                              ? "border-amber-status bg-amber-soft/45 font-semibold"
                              : undefined
                          }
                          value={line.units_per_purchase_unit ?? ""}
                          onChange={(e) =>
                            updateDraftLine(line.id, {
                              units_per_purchase_unit: e.target.value
                                ? Number(e.target.value)
                                : null,
                            })
                          }
                        />
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`base-unit-${line.id}`}>
                          Canonical Base Unit
                        </Label>
                        <Input
                          id={`base-unit-${line.id}`}
                          disabled={readOnly}
                          placeholder="packet / piece"
                          value={line.base_unit_label ?? ""}
                          onChange={(e) =>
                            updateDraftLine(line.id, {
                              base_unit_label: e.target.value || null,
                            })
                          }
                        />
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`payable-${line.id}`}>
                          Line Total Payable (₹)
                        </Label>
                        <Input
                          id={`payable-${line.id}`}
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={readOnly}
                          value={line.line_total_payable ?? ""}
                          onChange={(e) =>
                            updateDraftLine(line.id, {
                              line_total_payable: e.target.value
                                ? Number(e.target.value)
                                : null,
                            })
                          }
                        />
                      </div>

                      <div className="space-y-1">
                        <Label htmlFor={`expiry-${line.id}`}>
                          Expiry Date (if printed)
                        </Label>
                        <Input
                          id={`expiry-${line.id}`}
                          type="date"
                          disabled={readOnly}
                          className={
                            expiryAmber
                              ? "border-amber-status bg-amber-soft/45"
                              : undefined
                          }
                          value={line.expiry_date ?? ""}
                          onChange={(e) =>
                            updateDraftLine(line.id, {
                              expiry_date: e.target.value || null,
                            })
                          }
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-warm/60 pt-2.5 text-xs text-ink-secondary">
                      <span className="tabular-inr">
                        Net:{" "}
                        {line.line_net_amount !== null
                          ? formatINR(line.line_net_amount)
                          : "—"}{" "}
                        · Tax:{" "}
                        {line.tax_amount !== null
                          ? formatINR(line.tax_amount)
                          : "—"}
                      </span>
                      <span className="tabular-inr font-semibold text-foreground">
                        Unit Cost (tax-incl.):{" "}
                        {line.inventory_cost_per_base_unit !== null
                          ? `${formatINR(line.inventory_cost_per_base_unit)} / ${line.base_unit_label ?? "unit"}`
                          : "—"}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>

          {selectedDetail.invoice.status === "NEEDS_REVIEW" ? (
            <CardFooter className="flex flex-col items-stretch gap-3">
              {hasAmberReview ? (
                <label className="flex items-start gap-2.5 border border-amber-status bg-amber-soft/35 p-3 text-xs font-medium text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={verifiedAmberFields}
                    onChange={(e) => setVerifiedAmberFields(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-forest"
                  />
                  <span>
                    I verified all amber low-confidence cells, pack conversion
                    factors, and expiry dates for atomic FEFO batch commit.
                  </span>
                </label>
              ) : null}

              <div className="flex flex-wrap justify-between gap-3">
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isSavingLines || isConfirming}
                    onClick={() => void saveLines()}
                  >
                    {dict.purchases.saveLinesCta}
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    disabled={isSavingLines || isConfirming}
                    onClick={() => void handleRejectInvoice()}
                  >
                    {dict.purchases.rejectInvoiceCta}
                  </Button>
                </div>
                <Button
                  type="button"
                  variant="primary"
                  size="lg"
                  disabled={
                    isConfirming ||
                    isSavingLines ||
                    hasMissingConversion ||
                    (hasAmberReview && !verifiedAmberFields)
                  }
                  onClick={() => void handleConfirmPurchase()}
                >
                  {dict.purchases.confirmPurchaseCta}
                </Button>
              </div>
            </CardFooter>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
