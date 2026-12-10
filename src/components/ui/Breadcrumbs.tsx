import Link from "next/link";

/** Simple breadcrumb trail. The last item is the current page (not a link). */
export function Breadcrumbs({
  items,
  label = "Breadcrumb",
}: {
  items: { href?: string; label: string }[];
  label?: string;
}) {
  return (
    <nav aria-label={label} className="text-sm">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={item.label} className="flex items-center gap-2">
              {item.href && !last ? (
                <Link
                  href={item.href}
                  className="inline-flex min-h-11 items-center text-sage-700 underline hover:decoration-2"
                >
                  {item.label}
                </Link>
              ) : (
                <span aria-current={last ? "page" : undefined} className="text-ink">
                  {item.label}
                </span>
              )}
              {last ? null : (
                <span aria-hidden="true" className="text-field-border">
                  /
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
