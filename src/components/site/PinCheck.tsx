"use client";

import { CSRF_HEADER, CSRF_HEADER_VALUE } from "@/lib/security/sameOrigin";
import Link from "next/link";
import { type FormEvent, useId, useState } from "react";

import { Button, ButtonLink } from "@/components/ui/Button";
import { Field, fieldDescribedBy, TextInput } from "@/components/ui/Field";
import { Notice } from "@/components/ui/Notice";

type Result =
  | { kind: "idle" }
  | { kind: "covered"; pin: string; locality: string | null }
  | { kind: "notCovered"; pin: string }
  | { kind: "error"; message: string; reference?: string };

const PIN = /^[1-9]\d{5}$/;

/** "Check if we visit your area": asks the coverage endpoint about one pin code. */
export function PinCheck() {
  const id = useId();
  const [pin, setPin] = useState("");
  const [fieldError, setFieldError] = useState<string | undefined>();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result>({ kind: "idle" });

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = pin.trim();
    if (!PIN.test(value)) {
      setFieldError("Enter your 6-digit pin code, for example the one on a letter or parcel.");
      setResult({ kind: "idle" });
      return;
    }
    setFieldError(undefined);
    setPending(true);
    try {
      const res = await fetch("/api/coverage-check", {
        method: "POST",
        headers: { "Content-Type": "application/json", [CSRF_HEADER]: CSRF_HEADER_VALUE },
        body: JSON.stringify({ pinCode: value }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        covered?: boolean;
        locality?: string | null;
        message?: string;
        requestId?: string;
      };
      if (res.ok && typeof body.covered === "boolean") {
        setResult(
          body.covered
            ? { kind: "covered", pin: value, locality: body.locality ?? null }
            : { kind: "notCovered", pin: value },
        );
      } else if (res.status === 400 || res.status === 429) {
        setResult({ kind: "error", message: body.message ?? "Please try again." });
      } else {
        setResult({
          kind: "error",
          message: "We could not check right now. Please try again in a minute.",
          reference: body.requestId ?? res.headers.get("x-request-id") ?? undefined,
        });
      }
    } catch {
      setResult({
        kind: "error",
        message: "We could not reach the server. Check your connection and try again.",
      });
    } finally {
      setPending(false);
    }
  }

  const inputId = `${id}-pin`;
  return (
    <div>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3">
        <Field
          id={inputId}
          label="Your pin code"
          helper="The 6-digit code of the home where the visit will happen."
          error={fieldError}
        >
          <div className="flex gap-2">
            <TextInput
              id={inputId}
              name="pinCode"
              inputMode="numeric"
              autoComplete="postal-code"
              pattern="[1-9][0-9]{5}"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              invalid={Boolean(fieldError)}
              describedBy={fieldDescribedBy(inputId, true, fieldError)}
              className="max-w-44 text-lg tracking-[0.12em]"
            />
            <Button type="submit" disabled={pending} className="px-5">
              {pending ? "Checking…" : "Check"}
            </Button>
          </div>
        </Field>
      </form>
      <div aria-live="polite" className="mt-4 empty:mt-0">
        {result.kind === "covered" ? (
          <Notice
            tone="success"
            title={`Yes, we visit ${result.locality ?? "this area"} (${result.pin}).`}
          >
            <p>
              Send us your request and our team will call you to check the details and availability.
            </p>
            <p>
              <ButtonLink href="/book" className="mt-1">
                Book a Home Visit
              </ButtonLink>
            </p>
          </Notice>
        ) : null}
        {result.kind === "notCovered" ? (
          <Notice tone="info" title={`We do not visit ${result.pin} yet.`}>
            <p>
              We are sorry. We only book visits where we can send a verified practitioner. You are
              welcome to{" "}
              <Link href="/contact" className="font-semibold text-sage-700 underline">
                contact us
              </Link>{" "}
              to ask about your area.
            </p>
          </Notice>
        ) : null}
        {result.kind === "error" ? (
          <Notice tone="error" title="Could not check">
            <p>{result.message}</p>
            {result.reference ? <p className="text-sm">Reference: {result.reference}</p> : null}
          </Notice>
        ) : null}
      </div>
    </div>
  );
}
