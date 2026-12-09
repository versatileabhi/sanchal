"use client";

import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@/components/ui";
import type {
  CopilotCandidate,
  CopilotQueryResponse,
} from "@/features/copilot/types";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { formatBaseQuantity } from "@/lib/utils/currency";

export interface SaathiDrawerProps {
  storeId: string;
  language: SupportedLanguage;
  mode?: "drawer" | "inline";
}

export function SaathiDrawer({
  storeId,
  language,
  mode = "drawer",
}: SaathiDrawerProps) {
  const dict = getDictionary(language);
  const [isOpen, setIsOpen] = useState(mode === "inline");
  const [query, setQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<CopilotQueryResponse | null>(null);

  async function submitQuery(
    text: string,
    selectedProductId?: string,
  ) {
    const trimmed = text.trim();
    if (!trimmed) return;

    setIsLoading(true);
    setErrorMessage(null);
    try {
      const res = await fetch(`/api/stores/${storeId}/copilot/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          languageHint: language,
          selectedProductId,
        }),
      });

      const json = (await res.json()) as {
        ok: boolean;
        data?: CopilotQueryResponse;
        error?: { message?: string };
      };

      if (!res.ok || !json.ok || !json.data) {
        setErrorMessage(
          json.error?.message ?? "Unable to reach Galla Saathi.",
        );
        return;
      }

      setResult(json.data);
    } catch {
      setErrorMessage("Network error while querying Galla Saathi.");
    } finally {
      setIsLoading(false);
    }
  }

  function handleFormSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitQuery(query);
  }

  function handleSelectCandidate(candidate: CopilotCandidate) {
    void submitQuery(query || candidate.productName, candidate.productId);
  }

  const panelContent = (
    <div lang={language} className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {dict.insights.saathiSamplePrompts.map((sample) => (
          <button
            key={sample}
            type="button"
            disabled={isLoading}
            onClick={() => {
              setQuery(sample);
              void submitQuery(sample);
            }}
            className="min-h-9 rounded-none border border-border-warm bg-sandstone/70 px-3 py-1 text-xs font-medium text-ink-secondary transition-colors hover:border-border-strong hover:bg-sandstone-deep hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron"
          >
            {sample}
          </button>
        ))}
      </div>

      <form onSubmit={handleFormSubmit} className="flex flex-col gap-2 sm:flex-row">
        <Input
          aria-label={dict.insights.saathiTitle}
          placeholder={dict.insights.saathiPlaceholder}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          type="submit"
          variant="primary"
          disabled={isLoading || !query.trim()}
          className="shrink-0"
        >
          {isLoading ? "..." : dict.insights.saathiAskCta}
        </Button>
      </form>

      {errorMessage ? <Alert variant="danger">{errorMessage}</Alert> : null}

      {result ? (
        <div
          lang={result.detectedLanguage}
          className="rounded-none border border-border-strong bg-sandstone/60 p-4 space-y-3 text-sm animate-gf-enter"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge
                variant={
                  result.status === "ANSWERED"
                    ? "forest"
                    : result.status === "AMBIGUOUS"
                      ? "amber"
                      : "neutral"
                }
              >
                {result.status}
              </Badge>
              {result.toolName ? (
                <Badge variant="saffron">{result.toolName}</Badge>
              ) : null}
              <Badge variant="neutral">Read-Only</Badge>
            </div>
            <span className="text-xs text-ink-muted">{result.dateWindow}</span>
          </div>

          <p className="text-foreground leading-relaxed">{result.answer}</p>

          {result.status === "AMBIGUOUS" && result.candidates.length > 0 ? (
            <div className="flex flex-wrap gap-2 pt-1">
              {result.candidates.map((candidate) => (
                <Button
                  key={candidate.productId}
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleSelectCandidate(candidate)}
                >
                  {candidate.productName} (
                  {formatBaseQuantity(
                    candidate.quantityAvailableBaseUnits,
                    candidate.baseUnitLabel,
                  )}
                  )
                </Button>
              ))}
            </div>
          ) : null}

          <p className="tabular-inr text-[11px] text-ink-muted">
            Timestamp:{" "}
            {new Date(result.dataTimestampIso).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })}
          </p>
        </div>
      ) : null}
    </div>
  );

  if (mode === "inline") {
    return (
      <Card className="border-border-strong">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{dict.insights.saathiTitle}</CardTitle>
            <Badge variant="forest">Read-Only</Badge>
          </div>
          <CardDescription>{dict.insights.saathiSubtitle}</CardDescription>
        </CardHeader>
        <CardContent>{panelContent}</CardContent>
      </Card>
    );
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => setIsOpen(true)}
      >
        {dict.insights.saathiTriggerLabel}
      </Button>

      {isOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={dict.insights.saathiTitle}
          className="fixed inset-0 z-50 flex justify-end bg-black/35 backdrop-blur-[1px]"
        >
          <div className="flex h-full w-full max-w-md flex-col border-l border-border-strong bg-background shadow-xl">
            <div className="flex items-center justify-between border-b border-border-warm bg-surface px-5 py-4">
              <div>
                <h2 className="font-[family-name:var(--font-display)] text-lg font-bold text-foreground">
                  {dict.insights.saathiTitle}
                </h2>
                <p className="text-xs text-ink-secondary">
                  {dict.insights.saathiSubtitle}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsOpen(false)}
              >
                Close
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto p-5">{panelContent}</div>
          </div>
        </div>
      ) : null}
    </>
  );
}
