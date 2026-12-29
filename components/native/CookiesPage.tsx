import DocPage from "./DocPage";

import content from "@/content/cookies.json";

export default function CookiesPage() {
  const cta = content.ctas?.[0];
  return (
    <DocPage
      h1={content.h1}
      heroText={content.heroText}
      sections={content.sections}
      cta={cta ? { label: cta.label, href: cta.href } : undefined}
      ctaAction="Back to the accent test"
    />
  );
}
