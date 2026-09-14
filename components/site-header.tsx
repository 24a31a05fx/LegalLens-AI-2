"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale, useT } from "@/components/locale-provider";
import { LOCALES, type Locale } from "@/lib/constants";
import type { TranslationKey } from "@/lib/i18n";

const NAV: ReadonlyArray<{ href: string; key: TranslationKey }> = [
  { href: "/", key: "navAnalyze" },
  { href: "/compare", key: "navCompare" },
  { href: "/about", key: "navAbout" },
];

const LOCALE_NAMES: Record<Locale, string> = { en: "English", hi: "हिन्दी" };

/** The LegalLens AI mark: a document analyzed by an intelligent precision lens. */
function Mark() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" className="h-7 w-7 shrink-0">
      <defs>
        <linearGradient id="header-lens-grad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#1e3a8a" />
          <stop offset="100%" stopColor="#0f172a" />
        </linearGradient>
        <linearGradient id="header-lens-rim" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#60a5fa" />
          <stop offset="100%" stopColor="#2563eb" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="14" fill="url(#header-lens-grad)" />
      <rect x="14" y="12" width="28" height="38" rx="3" fill="#f8fafc" />
      <rect x="19" y="19" width="16" height="2.5" rx="1.25" fill="#3b82f6" />
      <rect x="19" y="25" width="18" height="2.5" rx="1.25" fill="#94a3b8" />
      <rect x="19" y="31" width="12" height="2.5" rx="1.25" fill="#94a3b8" />
      <rect x="19" y="37" width="15" height="2.5" rx="1.25" fill="#94a3b8" />
      <circle
        cx="41"
        cy="40"
        r="13"
        fill="#0f172a"
        stroke="url(#header-lens-rim)"
        strokeWidth="3"
      />
      <circle cx="41" cy="40" r="9" fill="#1e3a8a" opacity="0.6" />
      <circle cx="41" cy="40" r="4.5" fill="#f59e0b" />
      <path d="M50 49 L58 57" stroke="#93c5fd" strokeWidth="3.5" strokeLinecap="round" />
    </svg>
  );
}

export function SiteHeader() {
  const t = useT();
  const { locale, setLocale } = useLocale();
  const pathname = usePathname();

  return (
    <header className="z-10 border-b border-line bg-surface/95 backdrop-blur md:sticky md:top-0">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 text-lg font-bold text-text no-underline">
          <Mark />
          <span className="font-heading">{t("appName")}</span>
        </Link>
        <nav aria-label={t("navMain")} className="max-w-full overflow-x-auto">
          <ul className="flex gap-1 whitespace-nowrap">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={pathname === item.href ? "page" : undefined}
                  className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-medium text-text no-underline hover:bg-surface-2 aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent"
                >
                  {t(item.key)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <label className="flex items-center gap-2 text-sm">
          <span>{t("languageLabel")}</span>
          <select
            value={locale}
            onChange={(event) => setLocale(event.target.value as Locale)}
            className="min-h-11 rounded-md border border-control-line bg-surface px-2"
          >
            {LOCALES.map((code) => (
              <option key={code} value={code} lang={code === "hi" ? "hi-IN" : "en-IN"}>
                {LOCALE_NAMES[code]}
              </option>
            ))}
          </select>
        </label>
      </div>
    </header>
  );
}
