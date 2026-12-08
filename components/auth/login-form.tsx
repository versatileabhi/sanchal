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
import { signInSchema, signUpSchema } from "@/features/auth/schemas";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { SupportedLanguage } from "@/lib/i18n/types";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export interface LoginFormProps {
  initialLanguage: SupportedLanguage;
  supabaseConfigured: boolean;
  nextPath?: string;
}

export function LoginForm({
  initialLanguage,
  supabaseConfigured,
  nextPath,
}: LoginFormProps) {
  const router = useRouter();
  const [language, setLanguage] = useState<SupportedLanguage>(initialLanguage);
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const dict = getDictionary(language);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    if (!supabaseConfigured) {
      setErrorMessage(dict.auth.configMissingBody);
      return;
    }

    if (mode === "signup") {
      const parsed = signUpSchema.safeParse({
        displayName,
        email,
        password,
        preferredLanguage: language,
      });
      if (!parsed.success) {
        setErrorMessage(
          parsed.error.issues[0]?.message ?? "Check your account details.",
        );
        return;
      }

      setIsSubmitting(true);
      try {
        const supabase = createSupabaseBrowserClient();
        const { data, error } = await supabase.auth.signUp({
          email: parsed.data.email,
          password: parsed.data.password,
          options: {
            data: {
              display_name: parsed.data.displayName,
              preferred_language: parsed.data.preferredLanguage,
            },
          },
        });

        if (error) {
          setErrorMessage(error.message);
          return;
        }

        if (!data.session) {
          setInfoMessage(dict.auth.verificationPending);
          return;
        }

        router.push(nextPath || "/onboarding");
        router.refresh();
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ?? "Check your email and password.",
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });

      if (error) {
        setErrorMessage(error.message);
        return;
      }

      const meRes = await fetch("/api/me", { method: "GET" });
      if (meRes.ok) {
        const payload = (await meRes.json()) as {
          ok: boolean;
          data?: { activeStore?: unknown };
        };
        if (payload.ok && payload.data?.activeStore) {
          router.push(nextPath || "/dashboard");
          router.refresh();
          return;
        }
      }

      router.push(nextPath || "/onboarding");
      router.refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Card className="w-full max-w-md border-border-strong bg-surface shadow-sm">
      <CardHeader className="bg-sandstone/40 rounded-t-2xl">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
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
        </div>
        <CardTitle className="pt-2">
          {mode === "signin" ? dict.auth.signInTitle : dict.auth.signUpTitle}
        </CardTitle>
        <CardDescription>{dict.auth.subtitle}</CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        {!supabaseConfigured ? (
          <Alert variant="warning" title={dict.auth.configMissingTitle}>
            {dict.auth.configMissingBody}
          </Alert>
        ) : null}

        {errorMessage ? (
          <Alert variant="danger">{errorMessage}</Alert>
        ) : null}

        {infoMessage ? (
          <Alert variant="success">{infoMessage}</Alert>
        ) : null}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "signup" ? (
            <div className="space-y-1.5">
              <Label htmlFor="login-display-name">
                {dict.auth.displayNameLabel}
              </Label>
              <Input
                id="login-display-name"
                name="displayName"
                autoComplete="name"
                placeholder={dict.auth.displayNamePlaceholder}
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                required
              />
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="login-email">{dict.auth.emailLabel}</Label>
            <Input
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              placeholder={dict.auth.emailPlaceholder}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="login-password">{dict.auth.passwordLabel}</Label>
            <Input
              id="login-password"
              name="password"
              type="password"
              autoComplete={
                mode === "signin" ? "current-password" : "new-password"
              }
              placeholder={dict.auth.passwordHint}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={8}
              required
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="w-full"
            disabled={isSubmitting || !supabaseConfigured}
          >
            {mode === "signin" ? dict.auth.signInCta : dict.auth.signUpCta}
          </Button>
        </form>
      </CardContent>

      <CardFooter className="justify-center">
        <button
          type="button"
          onClick={() => {
            setErrorMessage(null);
            setInfoMessage(null);
            setMode((prev) => (prev === "signin" ? "signup" : "signin"));
          }}
          className="text-sm font-semibold text-forest underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-saffron rounded"
        >
          {mode === "signin"
            ? dict.auth.switchToSignUp
            : dict.auth.switchToSignIn}
        </button>
      </CardFooter>
    </Card>
  );
}
