"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { validateContactFields, type ContactFieldErrors } from "@/lib/contact-validation";
import { getTurnstileClientSiteKey } from "@/lib/turnstile-keys";

type FormValues = {
  name: string;
  email: string;
  subject: string;
  message: string;
  turnstileToken: string;
};

type FormErrors = Partial<Record<keyof FormValues, string>>;

type TurnstileApi = {
  render: (container: HTMLElement, options: TurnstileRenderOptions) => string;
  remove: (widgetId: string) => void;
  reset: (widgetId: string) => void;
};

type TurnstileRenderOptions = {
  sitekey: string;
  callback?: (token: string) => void;
  "expired-callback"?: () => void;
  "error-callback"?: () => void;
};

const TURNSTILE_SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const LINKEDIN_URL = "https://www.linkedin.com/in/alloteyphilip/";

const INITIAL_VALUES: FormValues = {
  name: "",
  email: "",
  subject: "",
  message: "",
  turnstileToken: ""
};

function getTurnstile(): TurnstileApi | undefined {
  return (globalThis as unknown as { turnstile?: TurnstileApi }).turnstile;
}

function validateContactForm(values: FormValues): FormErrors {
  const errors: FormErrors = validateContactFields(values);
  if (!values.turnstileToken.trim()) {
    errors.turnstileToken = "Complete the Turnstile challenge.";
  }
  return errors;
}

function fieldClass(hasError: boolean) {
  return `w-full rounded-md border-[1.5px] bg-surface px-4 py-3 text-base text-ink outline-hidden transition placeholder:text-muted/60 focus:border-brand focus:ring-4 focus:ring-accent/60 dark:focus:border-accent dark:focus:ring-accent/25 ${
    hasError ? "border-red-500" : "border-line"
  }`;
}

function LinkedInLink() {
  return (
    <a href={LINKEDIN_URL} target="_blank" rel="noopener noreferrer" className="link font-semibold text-ink">
      Message me on LinkedIn
    </a>
  );
}

export function ContactForm() {
  const [values, setValues] = useState<FormValues>(INITIAL_VALUES);
  const [errors, setErrors] = useState<FormErrors>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const turnstileSiteKey = getTurnstileClientSiteKey();
  const [turnstileFailed, setTurnstileFailed] = useState(false);
  const [turnstileAttempt, setTurnstileAttempt] = useState(0);

  const turnstileContainerRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);

  const updateField = useCallback(
    <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
      setValues((prev) => {
        const next = { ...prev, [key]: value };
        if (submittedOnce) {
          setErrors(validateContactForm(next));
        }
        return next;
      });
    },
    [submittedOnce]
  );

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    if (!turnstileSiteKey) return;
    const siteKey = turnstileSiteKey;
    let disposed = false;

    function removeWidget() {
      const ts = getTurnstile();
      const id = turnstileWidgetIdRef.current;
      if (id && ts) {
        try {
          ts.remove(id);
        } catch {
          /* DOM may already be detached */
        }
      }
      turnstileWidgetIdRef.current = null;
    }

    function mountWidget() {
      if (disposed || !turnstileContainerRef.current) return;
      const ts = getTurnstile();
      if (!ts) return;

      removeWidget();

      turnstileWidgetIdRef.current = ts.render(turnstileContainerRef.current, {
        sitekey: siteKey,
        callback: (token: string) => updateField("turnstileToken", token),
        "expired-callback": () => updateField("turnstileToken", ""),
        "error-callback": () => updateField("turnstileToken", "")
      });
    }

    function ensureScriptThenMount() {
      if (disposed) return;
      if (getTurnstile()) {
        mountWidget();
        return;
      }

      const existing = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SCRIPT_SRC}"]`);
      const script = existing ?? document.createElement("script");
      if (!existing) {
        script.src = TURNSTILE_SCRIPT_SRC;
        script.async = true;
        // Not tied to this mount: a failed tag never fires `load` again, so a later mount needs a new one.
        script.addEventListener("error", () => script.remove());
        document.head.appendChild(script);
      }

      const onLoad = () => {
        if (!disposed) mountWidget();
      };
      const onError = () => {
        if (!disposed) setTurnstileFailed(true);
      };
      script.addEventListener("load", onLoad);
      script.addEventListener("error", onError);
      if (getTurnstile()) onLoad();

      return () => {
        script.removeEventListener("load", onLoad);
        script.removeEventListener("error", onError);
      };
    }

    const removeScriptListener = ensureScriptThenMount();

    return () => {
      disposed = true;
      removeScriptListener?.();
      removeWidget();
    };
  }, [turnstileSiteKey, turnstileAttempt, updateField]);

  /** Tokens are single-use, so every attempt needs a new one whether or not it succeeded. */
  const resetTurnstile = () => {
    setValues((prev) => ({ ...prev, turnstileToken: "" }));
    const ts = getTurnstile();
    if (ts && turnstileWidgetIdRef.current) {
      try {
        ts.reset(turnstileWidgetIdRef.current);
      } catch {
        /* ignore */
      }
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmittedOnce(true);

    const validationErrors = validateContactForm(values);
    setErrors(validationErrors);
    if (Object.keys(validationErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: values.name.trim(),
          email: values.email.trim(),
          subject: values.subject.trim(),
          message: values.message.trim(),
          turnstileToken: values.turnstileToken
        })
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        error?: string;
        fieldErrors?: ContactFieldErrors;
      };
      if (!response.ok || !payload.ok) {
        if (payload.fieldErrors) setErrors(payload.fieldErrors);
        setToast({
          type: "error",
          message: payload.error ?? "Unable to send message right now. Please try again."
        });
        return;
      }

      setValues(INITIAL_VALUES);
      setErrors({});
      setSubmittedOnce(false);

      setToast({ type: "success", message: "Message sent. I'll reply by email." });
    } catch (err) {
      console.error(err);
      setToast({ type: "error", message: "Network error while sending message. Please try again." });
    } finally {
      resetTurnstile();
      setIsSubmitting(false);
    }
  };

  if (!turnstileSiteKey) {
    return (
      <p className="text-ink/80">
        The contact form isn&apos;t available right now. <LinkedInLink />
      </p>
    );
  }

  return (
    <>
      {toast ? (
        <div
          className={`fixed left-4 right-4 top-4 z-50 rounded-md px-4 py-3 text-sm font-semibold shadow-soft sm:left-auto sm:right-5 sm:top-5 sm:max-w-sm ${
            toast.type === "error"
              ? "border border-red-500/60 bg-surface text-red-600 dark:text-red-400"
              : "bg-accent text-accent-ink"
          }`}
          role="status"
          aria-live="polite"
        >
          {toast.message}
        </div>
      ) : null}
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div>
          <label htmlFor="contact-name" className="mb-2 block text-sm font-medium text-ink">
            Name <span className="font-normal text-muted">(required)</span>
          </label>
          <input
            id="contact-name"
            name="name"
            autoComplete="name"
            maxLength={100}
            value={values.name}
            onChange={(e) => updateField("name", e.target.value)}
            className={fieldClass(Boolean(errors.name))}
          />
          {errors.name ? <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.name}</p> : null}
        </div>
        <div>
          <label htmlFor="contact-email" className="mb-2 block text-sm font-medium text-ink">
            Email <span className="font-normal text-muted">(required)</span>
          </label>
          <input
            id="contact-email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={320}
            value={values.email}
            onChange={(e) => updateField("email", e.target.value)}
            className={fieldClass(Boolean(errors.email))}
          />
          {errors.email ? <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.email}</p> : null}
        </div>
        <div>
          <label htmlFor="contact-subject" className="mb-2 block text-sm font-medium text-ink">
            Subject <span className="font-normal text-muted">(required)</span>
          </label>
          <input
            id="contact-subject"
            name="subject"
            maxLength={120}
            value={values.subject}
            onChange={(e) => updateField("subject", e.target.value)}
            className={fieldClass(Boolean(errors.subject))}
          />
          {errors.subject ? <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.subject}</p> : null}
        </div>
        <div>
          <label htmlFor="contact-message" className="mb-2 block text-sm font-medium text-ink">
            Message <span className="font-normal text-muted">(required)</span>
          </label>
          <textarea
            id="contact-message"
            name="message"
            minLength={10}
            maxLength={4000}
            rows={6}
            value={values.message}
            onChange={(e) => updateField("message", e.target.value)}
            className={fieldClass(Boolean(errors.message))}
          />
          {errors.message ? <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.message}</p> : null}
        </div>

        <div>
          <div
            ref={turnstileContainerRef}
            className={turnstileFailed ? "hidden" : "min-h-[65px] min-w-0 overflow-x-auto"}
          />
          {turnstileFailed ? (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              The spam check didn&apos;t load, so this form can&apos;t send. A content blocker may be stopping it.{" "}
              <button
                type="button"
                className="font-semibold underline"
                onClick={() => {
                  setTurnstileFailed(false);
                  setTurnstileAttempt((attempt) => attempt + 1);
                }}
              >
                Try again
              </button>
              , or: <LinkedInLink />
            </p>
          ) : errors.turnstileToken ? (
            <p className="mt-1 text-sm text-red-600 dark:text-red-400">{errors.turnstileToken}</p>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="btn btn-solid w-full sm:w-auto"
        >
          {isSubmitting ? (
            <>
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
              Sending…
            </>
          ) : (
            "Send message"
          )}
        </button>
      </form>
    </>
  );
}
