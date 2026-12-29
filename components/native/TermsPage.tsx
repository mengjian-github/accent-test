import DocPage from "./DocPage";

import content from "@/content/terms.json";

export default function TermsPage() {
  const cta = content.ctas?.[0];
  return (
    <DocPage
      h1={content.h1}
      heroText={content.heroText}
      sections={content.sections}
      cta={cta ? { label: cta.label, href: cta.href } : undefined}
      ctaAction="Run the 30-second speech check"
    />
  );
}
