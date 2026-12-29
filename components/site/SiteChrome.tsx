"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { siteConfig as config, type SiteConfig } from "@/lib/site-config";
import AnalyticsLoader from "@/components/AnalyticsLoader";
import type { ReactNode } from "react";

const brand = String(config.brandName ?? "Accent Test");

export function SiteHeader({
  config,
  currentPath,
}: {
  config: SiteConfig;
  currentPath?: string;
}) {
  const pathname = usePathname() ?? currentPath ?? "/";
  const nav: { label: string; href: string }[] = Array.isArray(config.nav)
    ? config.nav
    : [{ label: "Contact", href: "/contact/" }];
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="site-brand" aria-label={`${brand} home`}>
          {config.brandLogo ? (
            <img src={config.brandLogo} alt={brand} className="brand-logo" width={34} height={34} />
          ) : (
            <span className="site-brand-mark" aria-hidden="true">
              <svg viewBox="0 0 32 32" width={26} height={26}>
                <rect x="3" y="14" width="4" height="8" rx="1.5" className="at-brand-bar" />
                <rect x="10" y="8" width="4" height="14" rx="1.5" className="at-brand-bar at-brand-strong" />
                <rect x="17" y="12" width="4" height="10" rx="1.5" className="at-brand-bar" />
                <rect x="24" y="6" width="4" height="16" rx="1.5" className="at-brand-bar at-brand-strong" />
              </svg>
            </span>
          )}
          <span className="site-brand-name">{brand}</span>
        </Link>
        <nav className="site-nav" aria-label="Main">
          {nav.filter((item) => item.href !== "/").map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="site-nav-link"
              aria-current={item.href === pathname ? "page" : undefined}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <Link href="/#tool" className="site-header-cta">
          Start the 30-second check
        </Link>
      </div>
    </header>
  );
}

export function SiteFooter({ config }: { config: SiteConfig }) {
  const footerGroups = Array.isArray(config.footerGroups) ? config.footerGroups : [];
  return (
    <footer className="site-footer">
      <div className="site-footer-inner">
        <div className="site-footer-brand">
          <span className="site-brand-name">{brand}</span>
          <p className="site-footer-note">{String(config.footerNote ?? "")}</p>
        </div>
        <div className="site-footer-groups">
          {footerGroups.map((group) => (
            <div key={group.title} className="site-footer-group">
              <h2 className="site-footer-title">{group.title}</h2>
              <ul className="site-footer-links">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="site-footer-link">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </footer>
  );
}

export default function SiteChrome({ children }: { children: ReactNode }) {
  return (
    <div className="site-shell">
      <a className="ss-skip" href="#main">
        Skip to content
      </a>
      <AnalyticsLoader />
      <SiteHeader config={config} />
      <main id="main">{children}</main>
      <SiteFooter config={config} />
    </div>
  );
}
