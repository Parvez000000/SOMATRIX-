import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PasswordInput, passwordToggleAnnouncement, passwordToggleLabel } from "./PasswordInput";

function render(props: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    createElement(PasswordInput, {
      id: "pw",
      name: "password",
      autoComplete: "current-password",
      ...props,
    }),
  );
}

describe("PasswordInput", () => {
  it("starts hidden, as a real password box", () => {
    const html = render();
    expect(html).toMatch(/<input[^>]*type="password"/);
    expect(html).toContain('data-password-visible="false"');
  });

  it("keeps the name, id and autocomplete value so password managers still work", () => {
    const html = render({ autoComplete: "new-password" });
    expect(html).toMatch(/<input[^>]*name="password"/);
    expect(html).toMatch(/<input[^>]*id="pw"/);
    expect(html).toMatch(/<input[^>]*autocomplete="new-password"/i);
  });

  it("turns off spell check, autocorrect and capitalisation", () => {
    const html = render();
    expect(html).toMatch(/<input[^>]*spellCheck="false"/);
    expect(html).toMatch(/<input[^>]*autoCapitalize="none"/);
    expect(html).toMatch(/<input[^>]*autoCorrect="off"/);
  });

  it("cannot be forced to show the password from outside", () => {
    // `type` is not a prop the component takes: callers cannot start it as text.
    const html = render({ type: "text" } as Record<string, unknown>);
    expect(html).toMatch(/<input[^>]*type="password"/);
  });

  it("has a real button (not a submit) that names the box it controls", () => {
    const html = render();
    expect(html).toMatch(/<button[^>]*type="button"/);
    expect(html).toMatch(/<button[^>]*aria-controls="pw"/);
    // Icon only: no visible words, the name comes from aria-label.
    expect(html).toMatch(/<button[^>]*aria-label="Show password"/);
    expect(html).not.toMatch(/>\s*(Show|Hide)\s*</);
    expect(html).not.toContain("Your password is");
  });

  it("names the button and announces each state in plain words", () => {
    expect(passwordToggleLabel(false)).toBe("Show password");
    expect(passwordToggleLabel(true)).toBe("Hide password");
    expect(passwordToggleAnnouncement(null)).toBe("");
    expect(passwordToggleAnnouncement(true)).toBe("Your password is shown.");
    expect(passwordToggleAnnouncement(false)).toBe("Your password is hidden.");
  });
});
