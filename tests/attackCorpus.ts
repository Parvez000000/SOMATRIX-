/**
 * Attack strings for the Part 10 input-safety tests (unit, database and
 * end-to-end). Each one must be either refused by the server or stored and
 * shown as inert plain text everywhere it can appear.
 */
export const ATTACK_STRINGS: readonly string[] = [
  // Markup and script injection
  "<script>alert(1)</script>",
  '"><img src=x onerror=alert(1)>',
  "&#34;&gt;&lt;img src=x onerror=alert(1)&gt;",
  "<svg onload=alert(1)>",
  "<iframe src=javascript:alert(1)></iframe>",
  '<a href="javascript:alert(1)">x</a>',
  "javascript:alert(1)",
  "JaVaScRiPt:alert(document.cookie)",
  "data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==",
  "' onmouseover='alert(1)",
  // Template and expression injection
  "{{7*7}}",
  "${7*7}",
  "#{7*7}",
  "<%= 7*7 %>",
  "{{constructor.constructor('alert(1)')()}}",
  // Spreadsheet formulas
  '=HYPERLINK("https://example.com/x","click")',
  "=1+1",
  "+91 98765 43210",
  "-2+3",
  "@SUM(A1:A2)",
  "\t=cmd|' /C calc'!A0",
  "\uff1d1+1",
  // SQL-looking text (always sent as parameters)
  '\'; DROP TABLE "Booking"; --',
  "1' OR '1'='1",
  // Null bytes and control characters
  "abc\u0000def",
  "line1\r\nline2\u0007\u001b[31mred",
  "\u0085next\u2028line\u2029para",
  // Unicode tricks
  "safe\u202etxt.exe",
  "\u2066hidden\u2069 isolate",
  "zero\u200bwidth\ufeff",
  "e\u0301 combined",
  "\uff1cscript\uff1e",
  // Header injection
  "Name\r\nBcc: victim@example.com",
  // Very long
  "A".repeat(5000),
];

/** True when no character in the text could break out of plain text or hide content. */
export function isInertPlainText(text: string): boolean {
  return !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200b\ufeff\u2028\u2029]/.test(
    text,
  );
}
