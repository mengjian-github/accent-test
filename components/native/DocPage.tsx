import { Section, Points, Closing, inline, type Point } from "@/components/Layout";
import SiteChrome from "@/components/site/SiteChrome";

type ItemData = { title: string; body: string };
type SectionData = {
  id: string;
  title: string;
  body?: string;
  items?: (string | ItemData)[];
  steps?: (string | ItemData)[];
};

export type DocPageProps = {
  h1: string;
  heroText?: string;
  cta?: { label: string; href: string };
  /** Extra content shown under the page head, before the sections (the contact form). */
  before?: React.ReactNode;
  sections: SectionData[];
  ctaAction: string;
};

export default function DocPage({ h1, heroText, cta, before, sections, ctaAction }: DocPageProps) {
  const last = sections[sections.length - 1];

  return (
    <SiteChrome>
      <div className="doc-head">
        <h1>{h1}</h1>
        {heroText ? <p className="doc-lede">{inline(heroText)}</p> : null}
      </div>
      {before}
      {sections.map((section) => {
        const raw = section.steps ?? section.items;
        if (raw) {
          const items = raw.map((item, i): Point => {
            if (typeof item === "string") return { key: `${section.id}-${i}`, title: undefined, text: inline(item) };
            return { key: `${section.id}-${i}`, title: item.title, text: inline(item.body) };
          });
          return (
            <Section key={section.id} id={section.id} title={section.title} lead={section.body}>
              <Points items={items} />
            </Section>
          );
        }
        if (section === last) {
          return (
            <Closing
              key={section.id}
              id={section.id}
              title={section.title}
              line={inline(section.body ?? "")}
              action={
                cta
                  ? <a className="at-btn-primary" href={cta.href}>{cta.label}</a>
                  : <a className="at-btn-primary" href="#main">{ctaAction}</a>
              }
            />
          );
        }
        return <Section key={section.id} id={section.id} title={section.title} lead={inline(section.body ?? "")} />;
      })}
    </SiteChrome>
  );
}
