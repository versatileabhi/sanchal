"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { createPortal } from "react-dom";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui";
import { WorkspaceErrorBoundary } from "@/components/ui/error-boundary";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";

const LazySaathiPanel = dynamic(
  () => import("@/components/copilot/saathi-panel"),
  {
    ssr: false,
    loading: () => (
      <div className="border border-border-warm bg-sandstone/40 p-4 text-xs text-ink-muted">
        Loading Galla Saathi bilingual engine...
      </div>
    ),
  },
);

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

  const panelBody = (
    <WorkspaceErrorBoundary fallbackTitle="Galla Saathi unavailable">
      <LazySaathiPanel storeId={storeId} language={language} />
    </WorkspaceErrorBoundary>
  );

  if (mode === "inline") {
    return (
      <Card className="border-border-strong">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle>{dict.insights.saathiTitle}</CardTitle>
            <Badge variant="forest">Read-Only + Undoable Actions</Badge>
          </div>
          <CardDescription>{dict.insights.saathiSubtitle}</CardDescription>
        </CardHeader>
        <CardContent>{panelBody}</CardContent>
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
        onMouseEnter={() => {
          void import("@/components/copilot/saathi-panel");
        }}
        onFocus={() => {
          void import("@/components/copilot/saathi-panel");
        }}
      >
        {dict.insights.saathiTitle}
      </Button>

      {isOpen && typeof document !== "undefined"
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={dict.insights.saathiTitle}
              className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-xs sm:items-center sm:p-4"
              onClick={() => setIsOpen(false)}
            >
              <Card
                className="w-full max-w-2xl rounded-t-3xl rounded-b-none border-black/[0.08] max-h-[85vh] overflow-y-auto sm:rounded-3xl"
                onClick={(e) => e.stopPropagation()}
              >
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle>{dict.insights.saathiTitle}</CardTitle>
                      <CardDescription>
                        {dict.insights.saathiSubtitle}
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setIsOpen(false)}
                    >
                      Close
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>{panelBody}</CardContent>
              </Card>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
