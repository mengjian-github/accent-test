import { Section, Cards, Faq, inline } from "@/components/Layout";
import SiteChrome from "@/components/site/SiteChrome";
import AccentWorkedExample from "./AccentWorkedExample";
import content from "@/content/searchers-ask-what-accent-they.json";
import siteConfig from "@/lib/site-config.json";
import { faqPageNode, mergeJsonLdGraph } from "@/lib/json-ld-graph";

type ItemData = { title?: string; body?: string };
type TableData = { caption?: string; columns: string[]; rows: { cells: string[] }[] };
type SectionData = {
  id: string;
  title: string;
  body?: string;
  items?: (string | ItemData)[];
  steps?: (string | ItemData)[];
  table?: TableData;
};

function paragraphs(text: string) {
  return text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function renderTable(sectionId: string, table: TableData) {
  return (
    <div className="ss-scroll">
      <table className="ss-table">
        {table.caption ? <caption>{inline(table.caption)}</caption> : null}
        <thead>
          <tr>
            {table.columns.map((column) => (
              <th key={column}>{inline(column)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, rowIndex) => (
            <tr key={`${sectionId}-row-${rowIndex}`}>
              {row.cells.map((cell, cellIndex) =>
                cellIndex === 0 ? (
                  <th key={cellIndex} scope="row">
                    {inline(cell)}
                  </th>
                ) : (
                  <td key={cellIndex}>{inline(cell)}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function SearchersAskWhatAccentTheyPage() {
  const sections = content.sections as SectionData[];
  const ctas = content.ctas ?? [];
  const primaryCta = ctas.find((cta) => cta.primary) ?? ctas[0];
  const secondaryCta = ctas.find((cta) => cta !== primaryCta);
  const faqItems = (content.faq ?? []).map((item) => ({
    key: item.question,
    question: item.question,
    answer: item.answer,
  }));

  const faqGraph = faqItems.length
    ? mergeJsonLdGraph(
        faqPageNode({
          url: `https://${siteConfig.domain}/searchers-ask-what-accent-they/`,
          name: content.title,
          description: content.description,
          questions: faqItems.map((item) => ({ question: item.question, answer: item.answer })),
        }),
      )
    : null;

  return (
    <SiteChrome>
      {faqGraph ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqGraph) }}
        />
      ) : null}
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
            {section.id === "what-the-30-second-check-measures" && section.table
              ? renderTable(section.id, section.table)
              : null}
            {section.id === "worked-example" ? (
              <>
                {section.table ? renderTable(section.id, section.table) : null}
                <AccentWorkedExample />
              </>
            ) : null}
            {raw && raw.length > 0 ? (
              <Cards>
                {raw.map((item, i) => {
                  const entry: ItemData = typeof item === "string" ? { body: item } : item;
                  const body = entry.body ?? "";
                  return (
                    <article key={`${section.id}-${i}`} className="at-guide-card">
                      {entry.title ? <h3>{inline(entry.title)}</h3> : null}
                      {paragraphs(body).map((para, j) => (
                        <p key={j}>{inline(para)}</p>
                      ))}
                    </article>
                  );
                })}
              </Cards>
            ) : null}
          </Section>
        );
      })}

      {faqItems.length > 0 ? (
        <Section id="faq" title="Frequently asked questions">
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
