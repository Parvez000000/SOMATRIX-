/**
 * Design system reference. DEVELOPMENT ONLY: this file is compiled only when
 * APP_ENV=development (see pageExtensions in next.config.ts), and it also
 * answers 404 at runtime in any other environment.
 */
import "server-only";

import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageIntro } from "@/components/site/PageIntro";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Checkbox, Field, Select, Textarea, TextInput } from "@/components/ui/Field";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Notice } from "@/components/ui/Notice";
import { PhotoSlot } from "@/components/ui/PhotoSlot";
import { PHOTO_SLOTS, type PhotoSlotName } from "@/components/ui/photoSlots";
import { Eyebrow, Section } from "@/components/ui/Section";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Design system", robots: { index: false } };

const PALETTE = [
  ["cream", "#FAF6EF", "Page background", "bg-cream"],
  ["paper", "#FFFDF9", "Cards and fields", "bg-paper"],
  ["sand", "#EFE6D8", "Alternate sections", "bg-sand"],
  ["line", "#DDD3C3", "Thin borders", "bg-line"],
  ["sage100", "#E3EBE1", "Soft panels", "bg-sage-100"],
  ["sage600", "#4D6B58", "Primary button (white text)", "bg-sage-600"],
  ["sage700", "#3E5849", "Links, hover, focus ring", "bg-sage-700"],
  ["clay100", "#F4E1D6", "Important notices", "bg-clay-100"],
  ["clay600", "#A85A3C", "Small accents, secondary button", "bg-clay-600"],
  ["clay700", "#8F4A30", "Accent text", "bg-clay-700"],
  ["sky100", "#E1EBEE", "Information notices", "bg-sky-100"],
  ["ink", "#2E3732", "Text", "bg-ink"],
  ["muted", "#596459", "Secondary text", "bg-muted"],
  ["fieldBorder", "#76806F", "Input borders", "bg-field-border"],
  ["error", "#9B2C2C on #FBE9E7", "Errors", "bg-error"],
  ["success", "#2F6B3F on #E3F1E3", "Success", "bg-success"],
  ["warning", "#7A5200 on #FFF3D6", "Warnings", "bg-warning"],
] as const;

const ICONS: IconName[] = [
  "phone",
  "location",
  "clock",
  "mail",
  "info",
  "important",
  "warning",
  "error",
  "checkCircle",
  "check",
];

export default function DesignSystemPage() {
  if (env.APP_ENV !== "development") notFound();
  return (
    <>
      <PageIntro
        title="Design system"
        lead={<p>Every component and colour, in one place. Development only.</p>}
      />

      <Section labelledBy="ds-palette">
        <h2 id="ds-palette" className="text-3xl">
          Palette
        </h2>
        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PALETTE.map(([name, hex, use, cls]) => (
            <li
              key={name}
              className="flex items-center gap-4 rounded-md border border-line bg-paper p-3"
            >
              <span
                aria-hidden="true"
                className={`size-14 shrink-0 rounded-sm border border-line ${cls}`}
              />
              <span>
                <span className="block font-bold">{name}</span>
                <span className="block text-sm text-muted">{hex}</span>
                <span className="block text-sm">{use}</span>
              </span>
            </li>
          ))}
        </ul>
      </Section>

      <Section tone="sand" labelledBy="ds-type">
        <h2 id="ds-type" className="text-3xl">
          Type
        </h2>
        <div className="mt-6 space-y-4">
          <p className="font-serif text-5xl font-semibold">Lora 600, 52 px</p>
          <p className="font-serif text-4xl font-semibold">Lora 600, 40 px</p>
          <p className="font-serif text-3xl font-semibold">Lora 600, 32 px</p>
          <p className="font-serif text-2xl font-semibold">Lora 600, 26 px</p>
          <p className="text-lg">Nunito Sans, 19 px lead text.</p>
          <p className="max-w-prose">
            Nunito Sans body text, 17 px on phones and 18 px on larger screens, line height 1.65,
            with lines kept to about 65 characters so they are easy to follow.
          </p>
          <p className="text-sm text-muted">Small secondary text, 15 px, in muted.</p>
          <Eyebrow>Eyebrow label</Eyebrow>
        </div>
      </Section>

      <Section labelledBy="ds-buttons">
        <h2 id="ds-buttons" className="text-3xl">
          Buttons and links
        </h2>
        <div className="mt-6 flex flex-wrap items-center gap-4">
          <ButtonLink href="/book">Book a Home Visit</ButtonLink>
          <Button variant="secondary">Secondary action</Button>
          <ButtonLink href="/contact" variant="quiet">
            Quiet text link
          </ButtonLink>
          <Button variant="secondary" icon="phone">
            Call with icon
          </Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="mt-8">
          <Breadcrumbs
            label="Example breadcrumb"
            items={[
              { href: "/", label: "Home" },
              { href: "/services", label: "Services" },
              { label: "Current page" },
            ]}
          />
        </div>
      </Section>

      <Section tone="sand" labelledBy="ds-forms">
        <h2 id="ds-forms" className="text-3xl">
          Form fields
        </h2>
        <form className="mt-6 grid max-w-xl gap-6" aria-label="Example fields">
          <Field id="ds-name" label="Full name" helper="As you would like us to address you.">
            <TextInput id="ds-name" autoComplete="off" describedBy="ds-name-help" />
          </Field>
          <Field
            id="ds-mobile"
            label="Mobile number"
            error="Enter a 10-digit Indian mobile number starting with 6, 7, 8 or 9."
          >
            <TextInput
              id="ds-mobile"
              type="tel"
              inputMode="numeric"
              defaultValue="12345"
              invalid
              describedBy="ds-mobile-error"
            />
          </Field>
          <Field id="ds-age" label="Age group" optional>
            <Select
              id="ds-age"
              options={[
                { value: "", label: "Choose one" },
                { value: "under18", label: "Under 18" },
                { value: "18to59", label: "18 to 59" },
                { value: "60plus", label: "60 or above" },
              ]}
            />
          </Field>
          <Field
            id="ds-notes"
            label="Short description"
            helper="Please do not type detailed medical records."
            optional
          >
            <Textarea id="ds-notes" describedBy="ds-notes-help" />
          </Field>
          <Checkbox
            id="ds-consent"
            label="I agree to SOMATRIX sharing my details with the assigned practitioner."
            helper="You can withdraw this at any time."
          />
          <Checkbox
            id="ds-consent-err"
            label="I have read the charge rules."
            error="Please confirm you have read the charge rules."
          />
        </form>
      </Section>

      <Section labelledBy="ds-notices">
        <h2 id="ds-notices" className="text-3xl">
          Notices
        </h2>
        <div className="mt-6 grid max-w-2xl gap-4">
          <Notice tone="info">
            <p>Information on sky.</p>
          </Notice>
          <Notice tone="important">
            <p>Important on clay.</p>
          </Notice>
          <Notice tone="warning">
            <p>A warning.</p>
          </Notice>
          <Notice tone="error" role="note">
            <p>An error (an alert when used in a form).</p>
          </Notice>
          <Notice tone="success">
            <p>Success.</p>
          </Notice>
        </div>
      </Section>

      <Section tone="sand" labelledBy="ds-cards">
        <h2 id="ds-cards" className="text-3xl">
          Cards, photo slots and icons
        </h2>
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          <Card>
            <h3 className="text-2xl">A card</h3>
            <p className="mt-2">Paper, a thin cream border, no heavy shadow.</p>
          </Card>
          <Card>
            <h3 className="text-2xl">Icons</h3>
            <ul className="mt-3 flex flex-wrap gap-4">
              {ICONS.map((n) => (
                <li key={n} className="flex items-center gap-2 text-sm">
                  <Icon name={n} className="size-6 text-sage-700" />
                  {n}
                </li>
              ))}
            </ul>
          </Card>
        </div>
        <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(PHOTO_SLOTS) as PhotoSlotName[]).map((n) => (
            <li key={n}>
              <PhotoSlot name={n} />
              <p className="mt-2 text-sm text-muted">Slot: {n}</p>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
