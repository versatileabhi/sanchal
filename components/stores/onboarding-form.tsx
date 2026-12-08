"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Label,
  LanguageSwitcher,
} from "@/components/ui";
import { toStoreSlug } from "@/features/stores/schemas";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";

export interface OnboardingFormProps {
  initialLanguage: SupportedLanguage;
  initialOwnerName: string;
}

export function OnboardingForm({
  initialLanguage,
  initialOwnerName,
}: OnboardingFormProps) {
  const router = useRouter();
  const [language, setLanguage] = useState<SupportedLanguage>(initialLanguage);
  const [ownerDisplayName, setOwnerDisplayName] = useState(initialOwnerName);
  const [storeName, setStoreName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [phone, setPhone] = useState("");
  const [addressText, setAddressText] = useState("");
  const [upiVpa, setUpiVpa] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const dict = getDictionary(language);

  function handleStoreNameChange(nextName: string) {
    setStoreName(nextName);
    if (!slugEdited) {
      setSlug(toStoreSlug(nextName));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/stores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: storeName,
          slug,
          ownerDisplayName,
          preferredLanguage: language,
          phone,
          addressText,
          upiVpa,
        }),
      });

      const payload = (await response.json()) as {
        ok: boolean;
        error?: {
          code: string;
          message: string;
          fieldErrors?: Record<string, string>;
        };
      };

      if (!response.ok || !payload.ok) {
        if (payload.error?.code === "STORE_LIMIT_REACHED") {
          router.push("/dashboard");
          router.refresh();
          return;
        }
        setErrorMessage(
          payload.error?.message ?? "Unable to create your store.",
        );
        setFieldErrors(payload.error?.fieldErrors ?? {});
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } catch {
      setErrorMessage("Network error while creating store. Please retry.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="w-full max-w-xl border-border-strong bg-surface shadow-sm">
      <CardHeader className="bg-sandstone/40 rounded-t-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-forest">
            {dict.languageLabel}
          </span>
          <LanguageSwitcher
            value={language}
            onChange={setLanguage}
            label={dict.languageLabel}
          />
        </div>
        <p className="text-xs text-ink-muted">{dict.languageRuleNote}</p>
        <CardTitle className="pt-2">{dict.onboarding.title}</CardTitle>
        <CardDescription>{dict.onboarding.subtitle}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {errorMessage ? (
          <Alert variant="danger">{errorMessage}</Alert>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="onboarding-owner-name">
              {dict.onboarding.ownerNameLabel}
            </Label>
            <Input
              id="onboarding-owner-name"
              value={ownerDisplayName}
              onChange={(event) => setOwnerDisplayName(event.target.value)}
              required
            />
            {fieldErrors.ownerDisplayName ? (
              <p className="text-xs text-danger-status">
                {fieldErrors.ownerDisplayName}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="onboarding-store-name">
              {dict.onboarding.storeNameLabel}
            </Label>
            <Input
              id="onboarding-store-name"
              placeholder={dict.onboarding.storeNamePlaceholder}
              value={storeName}
              onChange={(event) => handleStoreNameChange(event.target.value)}
              required
            />
            {fieldErrors.name ? (
              <p className="text-xs text-danger-status">{fieldErrors.name}</p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="onboarding-slug">{dict.onboarding.slugLabel}</Label>
            <Input
              id="onboarding-slug"
              placeholder="mahalaxmi-kirana"
              value={slug}
              onChange={(event) => {
                setSlugEdited(true);
                setSlug(event.target.value.toLowerCase());
              }}
              required
            />
            <p className="text-xs text-ink-muted">{dict.onboarding.slugHint}</p>
            {fieldErrors.slug ? (
              <p className="text-xs text-danger-status">{fieldErrors.slug}</p>
            ) : null}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="onboarding-phone">
                {dict.onboarding.phoneLabel}
              </Label>
              <Input
                id="onboarding-phone"
                type="tel"
                placeholder="+91 98XXXXXX10"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="onboarding-upi">
                {dict.onboarding.upiVpaLabel}
              </Label>
              <Input
                id="onboarding-upi"
                placeholder="shopname@upi"
                value={upiVpa}
                onChange={(event) => setUpiVpa(event.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="onboarding-address">
              {dict.onboarding.addressLabel}
            </Label>
            <Input
              id="onboarding-address"
              placeholder="Shop No. 4, Gandhi Chowk"
              value={addressText}
              onChange={(event) => setAddressText(event.target.value)}
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            disabled={isSubmitting}
          >
            {isSubmitting
              ? dict.onboarding.submittingCta
              : dict.onboarding.submitCta}
          </Button>
        </form>
      </CardContent>

      <CardFooter className="text-xs text-ink-muted">
        <span>{dict.onboarding.singleStoreRule}</span>
      </CardFooter>
    </Card>
  );
}
