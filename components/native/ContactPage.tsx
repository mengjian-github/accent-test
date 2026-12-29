import ContactForm from "./ContactForm";
import DocPage from "./DocPage";

import content from "@/content/contact.json";

export default function ContactPage() {
  const cta = content.ctas?.[0];
  return (
    <DocPage
      h1={content.h1}
      heroText={content.heroText}
      sections={content.sections}
      cta={cta ? { label: cta.label, href: cta.href } : undefined}
      ctaAction="Run the 30-second speech check"
      before={
        <div className="contact-block">
          <ContactForm />
        </div>
      }
    />
  );
}
