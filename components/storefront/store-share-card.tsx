"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui";

export interface StoreShareCardProps {
  storeId: string;
  slug: string;
  initialIsPublic: boolean;
  appBaseUrl: string;
  canEditSettings: boolean;
}

export function StoreShareCard({
  storeId,
  slug,
  initialIsPublic,
  appBaseUrl,
  canEditSettings,
}: StoreShareCardProps) {
  const router = useRouter();
  const [isPublic, setIsPublic] = useState(initialIsPublic);
  const [isSaving, setIsSaving] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const normalizedBase = appBaseUrl.replace(/\/$/, "");
  const publicPath = `/store/${slug}`;
  const publicUrl = `${normalizedBase}${publicPath}`;

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(publicUrl, {
      width: 148,
      margin: 1,
      color: { dark: "#0B0D12", light: "#F4F6FB" },
    }).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [publicUrl]);

  async function togglePublic() {
    setIsSaving(true);
    try {
      const next = !isPublic;
      const res = await fetch(`/api/stores/${storeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: next }),
      });
      if (res.ok) {
        setIsPublic(next);
        router.refresh();
      }
    } finally {
      setIsSaving(false);
    }
  }

  async function copyLink() {
    await navigator.clipboard?.writeText(publicUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>QR Store Catalogue</CardTitle>
          <Badge variant={isPublic ? "forest" : "neutral"}>
            {isPublic ? "Public Live" : "Private"}
          </Badge>
        </div>
        <CardDescription>
          Catalogue-only link exposing shop info, product names, ₹ prices, and
          stock status (no batch costs or Khata).
        </CardDescription>
      </CardHeader>

      <CardContent className="flex flex-wrap items-center gap-5">
        {qrDataUrl ? (
          <Image
            src={qrDataUrl}
            alt={`QR code for ${publicPath}`}
            width={124}
            height={124}
            unoptimized
            className="rounded-none border border-border-warm bg-[#F4F6FB] p-2"
          />
        ) : (
          <div className="h-[124px] w-[124px] rounded-none border border-border-warm bg-sandstone/30" />
        )}

        <div className="flex-1 min-w-[220px] space-y-2.5 text-xs">
          <p className="font-mono break-all rounded-none border border-border-warm bg-sandstone/25 px-3 py-2 text-foreground">
            {publicUrl}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => void copyLink()}>
              {copied ? "Copied!" : "Copy Link"}
            </Button>
            {isPublic ? (
              <Link
                href={publicPath}
                target="_blank"
                className="inline-flex min-h-9 items-center justify-center rounded-none border border-border-strong bg-surface px-3 py-1.5 text-sm font-semibold text-forest hover:bg-sandstone"
              >
                Open Catalogue
              </Link>
            ) : null}
          </div>
        </div>
      </CardContent>

      {canEditSettings ? (
        <CardFooter>
          <Button
            type="button"
            size="sm"
            variant={isPublic ? "outline" : "secondary"}
            disabled={isSaving}
            onClick={() => void togglePublic()}
          >
            {isPublic ? "Unpublish Public Catalogue" : "Publish QR Catalogue"}
          </Button>
        </CardFooter>
      ) : null}
    </Card>
  );
}
