import { Section, Cards, Faq, inline } from "@/components/Layout";
import SiteChrome from "@/components/site/SiteChrome";
import { articleNode } from "@/lib/json-ld-graph";
import { absoluteSiteUrl } from "@/lib/site-config";
import content from "@/content/english-accent-test.json";

type ItemData = { title?: string; body?: string };
type SectionData = {
  id: string;
  title: string;
  body?: string;
  items?: (string | ItemData)[];
  steps?: (string | ItemData)[];
};

function paragraphs(text: string) {
  return text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
}

export default function EnglishAccentTestPage() {
  const sections = content.sections as SectionData[];
  const ctas = content.ctas ?? [];
  const primaryCta = ctas.find((cta) => cta.primary) ?? ctas[0];
  const secondaryCta = ctas.find((cta) => cta !== primaryCta);
  const faqItems = (content.faq ?? []).map((item) => ({
    key: item.question,
    question: item.question,
    answer: item.answer,
  }));

  const articleJsonLd = articleNode({
    url: absoluteSiteUrl("/english-accent-test/"),
    name: content.title,
    description: content.description,
  });

  return (
    <SiteChrome>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(articleJsonLd) }}
      />
      <div className="doc-head">
        <h1>{content.h1}</h1>
        {content.heroText ? <p className="doc-lede">{inline(content.heroText)}</p> : null}
        {primaryCta || secondaryCta ? (
          <div className="at-guide-actions">
            {primaryCta ? (
              <a className="at-btn-primary" href={primaryCta.href}>
                {primaryCta.label}
              </a>
            ) : null}
            {secondaryCta ? (
              <a className="at-guide-link" href={secondaryCta.href}>
                {secondaryCta.label}
              </a>
            ) : null}
          </div>
        ) : null}
      </div>

      {sections.map((section) => {
        const raw = section.steps ?? section.items;
        return (
          <Section key={section.id} id={section.id} title={section.title}>
            {section.body
              ? paragraphs(section.body).map((para, i) => <p key={`${section.id}-p-${i}`}>{inline(para)}</p>)
              : null}
            {raw && raw.length > 0 ? (
              <Cards>
                {raw.map((item, i) => {
                  const entry: ItemData = typeof item === "string" ? { body: item } : item;
                  const body = entry.body ?? "";
                  const isQuote = body.startsWith("> ");
                  const cleanBody = isQuote ? body.replace(/^>\s+/, "") : body;
                  return (
                    <article key={`${section.id}-${i}`} className="at-guide-card">
                      {entry.title ? <h3>{entry.title}</h3> : null}
                      {isQuote ? (
                        <blockquote className="at-guide-quote">{inline(cleanBody)}</blockquote>
                      ) : (
                        paragraphs(cleanBody).map((para, j) => <p key={j}>{inline(para)}</p>)
                      )}
                    </article>
                  );
                })}
              </Cards>
            ) : null}
          </Section>
        );
      })}

      {faqItems.length > 0 ? (
        <Section id="faq">
          <Faq items={faqItems} />
          {primaryCta ? (
            <div className="at-guide-actions">
              <a className="at-btn-primary" href={primaryCta.href}>
                {primaryCta.label}
              </a>
            </div>
          ) : null}
        </Section>
      ) : null}
    </SiteChrome>
  );
}
