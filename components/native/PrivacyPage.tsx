import DocPage from "./DocPage";

import content from "@/content/privacy.json";

export default function PrivacyPage() {
  const cta = content.ctas?.[0];
  return (
    <DocPage
      h1={content.h1}
      heroText={content.heroText}
      sections={content.sections}
      cta={cta ? { label: cta.label, href: cta.href } : undefined}
      ctaAction="Read how the speech check works"
    />
  );
}
