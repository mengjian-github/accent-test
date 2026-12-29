import { HeroTool, Section, Points, Closing, Faq, inline, type Point } from "@/components/Layout";
import SiteChrome from "@/components/site/SiteChrome";
import RhythmCheckTool from "./RhythmCheckTool";
import { uiStringsFor } from "@/lib/ui-strings";
import { siteConfig } from "@/lib/site-config";
import content from "@/content/home.json";

type SectionData = {
  id: string;
  title: string;
  body?: string;
  items?: (string | { title?: string; body?: string })[];
  steps?: (string | { title?: string; body?: string })[];
  table?: { caption?: string; columns: string[]; rows: { cells: string[] }[] };
  faq?: { question: string; answer: string }[];
};

/** The one copy fact that lives in the tool's own result area is the h1;
 * everything else on this page is the approved content file. */
export default function HomePage() {
  const strings = uiStringsFor(siteConfig.language);
  const sections = (content.sections ?? []) as SectionData[];
  const last = sections[sections.length - 1];

  return (
    <SiteChrome>
      <HeroTool
        id="tool"
        title={content.h1}
        intro={inline(content.heroText)}
      >
        <RhythmCheckTool t={strings} />
      </HeroTool>

      {sections.map((section) => {
        if (section.faq || section.id === "faq") {
          const faqItems = section.faq ?? (content as { faq?: { question: string; answer: string }[] }).faq ?? [];
          return (
            <Section key={section.id} id={section.id} title={section.title} lead={section.body}>
              <Faq items={faqItems.map((item) => ({ key: item.question, question: item.question, answer: item.answer }))} />
            </Section>
          );
        }
        if (section.table) {
          return (
            <Section key={section.id} id={section.id} title={section.title} lead={section.body}>
              <div className="ss-scroll">
                <table className="ss-table">
                  <thead>
                    <tr>{section.table.columns.map((h) => <th key={h}>{h}</th>)}</tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row) => (
                      <tr key={row.cells[0]}>
                        {row.cells.map((cell, i) => (i === 0 ? <th key={cell} scope="row">{cell}</th> : <td key={cell + i}>{inline(cell)}</td>))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          );
        }
        const list = section.steps ?? section.items;
        if (list) {
          return (
            <Section key={section.id} id={section.id} title={section.title} lead={section.body}>
              <Points
                items={list.map((item, i): Point => {
                  const entry = typeof item === "object" && item !== null ? item : { body: String(item) };
                  return {
                    key: `${section.id}-${i}`,
                    title: entry.title ? inline(entry.title) : undefined,
                    text: inline(entry.body ?? ""),
                  };
                })}
              />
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
              action={<a className="at-btn-primary" href="#tool">{strings.closingCta}</a>}
            />
          );
        }
        return (
          <Section key={section.id} id={section.id} title={section.title} lead={inline(section.body ?? "")} />
        );
      })}
    </SiteChrome>
  );
}
