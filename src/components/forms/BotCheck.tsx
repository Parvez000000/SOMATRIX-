"use client";

/**
 * Cloudflare Turnstile widget (Part 11). Renders nothing when no site key is
 * configured (development). The script is added from
 * https://challenges.cloudflare.com, the only third-party script host the
 * Content-Security-Policy allows; its challenge runs in a frame from the
 * same host. The token goes into a hidden `botCheckToken` field and is
 * checked on the server (src/lib/providers/botCheck.ts).
 *
 * Tokens are single use, so the widget resets whenever `resetSignal`
 * changes (pass the form state after each submit).
 */
import { useEffect, useId, useRef, useState } from "react";

import { publicEnv } from "@/lib/public-env";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

interface TurnstileApi {
  render(el: HTMLElement, options: Record<string, unknown>): string;
  reset(id: string): void;
  remove(id: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile missing"));
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Turnstile failed to load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function BotCheck({
  action,
  resetSignal,
}: {
  action: "booking" | "contact" | "signup" | "track" | "login";
  resetSignal?: unknown;
}) {
  const siteKey = publicEnv.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const [token, setToken] = useState("");
  const [failed, setFailed] = useState(false);
  const labelId = useId();

  useEffect(() => {
    if (!siteKey || !box.current) return;
    let cancelled = false;
    loadTurnstile()
      .then((api) => {
        if (cancelled || !box.current || widget.current) return;
        widget.current = api.render(box.current, {
          sitekey: siteKey,
          action,
          theme: "light",
          size: "flexible",
          "response-field": false,
          callback: (t: string) => {
            setToken(t);
            setFailed(false);
          },
          "expired-callback": () => setToken(""),
          "error-callback": () => {
            setToken("");
            setFailed(true);
          },
        });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      if (widget.current && window.turnstile) window.turnstile.remove(widget.current);
      widget.current = null;
    };
  }, [siteKey, action]);

  // A token is spent once the server has checked it: get a fresh one.
  useEffect(() => {
    if (widget.current && window.turnstile) {
      setToken("");
      window.turnstile.reset(widget.current);
    }
  }, [resetSignal]);

  if (!siteKey) return null;
  return (
    <div className="flex flex-col gap-2" role="group" aria-labelledby={labelId}>
      <p id={labelId} className="font-semibold">
        Security check
      </p>
      <p className="text-sm text-[#596459]">
        This quick check stops automated spam. It usually finishes on its own.
      </p>
      <div ref={box} className="min-h-[65px]" data-testid="bot-check" />
      {failed ? (
        <p className="text-[#9B2C2C]" role="alert">
          <strong>Error: </strong>
          The security check could not load. Please refresh the page and try again, or call us.
        </p>
      ) : null}
      <input type="hidden" name="botCheckToken" value={token} readOnly />
    </div>
  );
}
