"use client";

import Image from "next/image";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

export default function UpiIntentQr({
  upiUri,
  label,
}: {
  upiUri: string;
  label: string;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void QRCode.toDataURL(upiUri, {
      width: 140,
      margin: 1,
      color: { dark: "#0F172A", light: "#FFFFFF" },
    }).then((url) => {
      if (active) setDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [upiUri]);

  if (!dataUrl) {
    return (
      <div className="h-[120px] w-[120px] border border-border-warm bg-sandstone/40" />
    );
  }

  return (
    <Image
      src={dataUrl}
      alt={label}
      width={120}
      height={120}
      unoptimized
      className="border border-border-warm bg-white p-1.5"
    />
  );
}
