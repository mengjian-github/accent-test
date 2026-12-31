"use client";

import { useEffect } from "react";
import { siteConfig } from "@/lib/site-config";

/**
 * Loads every analytics tag configured in lib/site-config.json
 * (key analyticsTags), only on a production build, once per page.
 * Renders nothing: the tags are appended to document.head from the effect.
 * The vendor bootstraps (dataLayer / gtag / clarity) are ordinary code here,
 * never script text injected into the page.
 */
export default function AnalyticsLoader() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    const tags = (siteConfig as { analyticsTags?: Record<string, unknown> } | null)?.analyticsTags;
    if (!tags || typeof tags !== "object") return;

    const added = new Set<string>();
    const script = (src: string, attrs: Record<string, string> = {}, key?: string) => {
      const dedupeKey = key ?? src;
      if (added.has(dedupeKey)) return;
      if (document.querySelector(`script[data-shipsite-analytics="${CSS.escape(dedupeKey)}"]`)) {
        added.add(dedupeKey);
        return;
      }
      const el = document.createElement("script");
      el.src = src;
      el.async = true;
      el.setAttribute("data-shipsite-analytics", dedupeKey);
      for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
      document.head.appendChild(el);
      added.add(dedupeKey);
    };

    try {
      // Google Analytics 4
      const ga4 = tags.ga4;
      if (typeof ga4 === "string" && ga4) {
        const w = window as unknown as Record<string, unknown> & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
        w.dataLayer = w.dataLayer || [];
        // gtag.js reads the Arguments object itself; a rest-parameter array is
        // ignored and GA4 records nothing.
        w.gtag = function gtag() { (w.dataLayer as unknown[]).push(arguments); };
        w.gtag("js", new Date());
        w.gtag("config", ga4);
        script(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4)}`, {}, `gtag-js-${ga4}`);
      }

      // Google Tag Manager
      const gtm = tags.gtm;
      if (typeof gtm === "string" && gtm) {
        const w = window as unknown as { dataLayer?: Array<Record<string, unknown>> };
        w.dataLayer = w.dataLayer || [];
        w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
        script(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtm)}`, {}, `gtm-js-${gtm}`);
      }

      // Microsoft Clarity
      const clarity = tags.clarity;
      if (typeof clarity === "string" && clarity) {
        const w = window as unknown as Record<string, unknown>;
        const wAny = w as { clarity?: ((...args: unknown[]) => void) & { q?: unknown[] } };
        wAny.clarity = wAny.clarity || function clarityFn() {
          const fn = wAny.clarity as ((...args: unknown[]) => void) & { q?: unknown[] };
          (fn.q = fn.q || []).push(arguments);
        };
        script(`https://www.clarity.ms/tag/${encodeURIComponent(clarity)}`, {}, `clarity-${clarity}`);
      }

      // Cloudflare Web Analytics beacon
      const cloudflare = tags.cloudflare;
      if (typeof cloudflare === "string" && cloudflare) {
        script(
          "https://static.cloudflareinsights.com/beacon.min.js",
          { "data-cf-beacon": JSON.stringify({ token: cloudflare }) },
          "cloudflare-insights",
        );
      }

      // Plausible (src read from the config, never written here)
      const plausible = tags.plausible as { src?: unknown; domain?: unknown } | undefined;
      if (
        plausible &&
        typeof plausible.src === "string" && plausible.src &&
        typeof plausible.domain === "string" && plausible.domain
      ) {
        try {
          if (new URL(plausible.src).protocol === "https:") {
            script(plausible.src, { "data-domain": plausible.domain });
          }
        } catch {
          // invalid URL: skip
        }
      }
    } catch {
      // analytics must never break the page
    }
  }, []);

  return null;
}
