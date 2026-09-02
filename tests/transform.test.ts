import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseMarkdown } from "../src/parse.js";
import { transform } from "../src/transform.js";
import { collectCitationKeys } from "../src/transform.js";
import type { SemanticModel, BodyElement, Run } from "../src/types.js";

const baseDir = new URL("..", import.meta.url).pathname;

function runsText(runs: Run[]): string {
  return runs.map((r) => r.text).join("");
}

function toText(elements: BodyElement[]): string {
  return elements
    .map((el) => {
      if (el.type === "paragraph") return runsText(el.runs);
      if (el.type === "heading") return el.text;
      if (el.type === "block_quote") return toText(el.children);
      if (el.type === "bullet_list" || el.type === "ordered_list")
        return el.items.map(toText).join("\n");
      return `<${el.type}>`;
    })
    .join("\n");
}

const FM = "---\ntitle: Test\nauthor: Tester\n---\n";

function transformBody(md: string): BodyElement[] {
  return transform(parseMarkdown(FM + md)).body;
}

describe("parse + transform of sample document", () => {
  const raw = readFileSync(join(__dirname, "sample.md"), "utf-8");
  const parsed = parseMarkdown(raw);
  const model = transform(parsed, { baseDir: join(__dirname) });

  it("keeps footnotes", () => {
    expect(model.footnotes).toHaveLength(1);
    expect(model.footnotes[0].id).toBe(1);
    const text = toText(model.footnotes[0].content);
    expect(text).toContain("24-hour deprivation");
  });

  it("numbers tables sequentially and attaches caption/note", () => {
    const tables = model.body.filter((el) => el.type === "table") as Extract<
      BodyElement,
      { type: "table" }
    >[];
    expect(tables).toHaveLength(1);
    expect(tables[0].number).toBe(1);
    expect(tables[0].caption).toBe("Descriptive statistics by experimental condition");
    expect(tables[0].note).toBe("Scores are means across 60 participants per condition.");
    expect(tables[0].header.map(runsText)).toEqual([
      "Measure",
      "Sleep-deprived",
      "Control",
    ]);
    expect(tables[0].rows).toHaveLength(3);
  });

  it("builds a figure from an image-only paragraph", () => {
    const figures = model.body.filter((el) => el.type === "figure") as Extract<
      BodyElement,
      { type: "figure" }
    >[];
    expect(figures).toHaveLength(1);
    expect(figures[0].number).toBe(1);
    expect(figures[0].caption).toBe("Mean attention scores by experimental condition");
    expect(figures[0].image.type).toBe("png");
    expect(figures[0].image.data.length).toBeGreaterThan(0);
    expect(figures[0].image.width).toBeLessThanOrEqual(624);
  });

  it("keeps code blocks", () => {
    const code = model.body.find((el) => el.type === "code_block") as Extract<
      BodyElement,
      { type: "code_block" }
    >;
    expect(code.text).toContain('pd.read_csv("scores.csv")');
  });

  it("does not duplicate blockquote/list content (SKIP descent)", () => {
    const text = toText(model.body);
    const quoteCount = (text.match(/between-subjects design/g) ?? []).length;
    expect(quoteCount).toBe(1);
  });
});

describe("transform: tables", () => {
  it("parses GFM tables into header + rows with inline runs", () => {
    const body = transformBody(
      [
        "| Group | N |",
        "| ----- | - |",
        "| A | 10 |",
        "| B | 12 |",
      ].join("\n"),
    );
    const table = body[0];
    expect(table.type).toBe("table");
    if (table.type !== "table") return;
    expect(table.header.map(runsText)).toEqual(["Group", "N"]);
    expect(table.rows.map((r) => r.map(runsText))).toEqual([
      ["A", "10"],
      ["B", "12"],
    ]);
  });

  it("increments table numbers in document order", () => {
    const body = transformBody("| a | b |\n| - | - |\n\n---\n\n| c | d |\n| - | - |");
    const tables = body.filter((el) => el.type === "table");
    expect(tables.map((t) => (t as { number: number }).number)).toEqual([1, 2]);
  });
});

describe("transform: figures", () => {
  it("keeps the figure with a placeholder for remote images", () => {
    const body = transformBody("![A chart](https://example.com/chart.png)");
    const figures = body.filter((el) => el.type === "figure");
    expect(figures).toHaveLength(1);
    const fig = figures[0] as { placeholder?: string };
    expect(fig.placeholder).toBe("A chart");
  });
});

describe("transform: footnotes", () => {
  it("numbers footnote references in order of appearance", () => {
    const body = transformBody(
      "First[^a] second[^b] again[^a].\n\n[^a]: Note A\n\n[^b]: Note B",
    );
    const para = body[0];
    if (para.type !== "paragraph") throw new Error("expected paragraph");
    const ids = para.runs
      .filter((r) => r.footnoteId !== undefined)
      .map((r) => r.footnoteId);
    expect(ids).toEqual([1, 2, 1]);
  });

  it("keeps markers for undefined footnotes as text", () => {
    const body = transformBody("Hello[^missing]");
    const para = body[0];
    if (para.type !== "paragraph") throw new Error("expected paragraph");
    expect(runsText(para.runs)).toContain("[^missing]");
  });
});

describe("transform: strikethrough and inline images", () => {
  it("maps GFM delete to strike runs", () => {
    const body = transformBody("The ~~old~~ new result");
    const para = body[0];
    if (para.type !== "paragraph") throw new Error("expected paragraph");
    const struck = para.runs.find((r) => r.strike);
    expect(struck?.text).toBe("old");
  });
});

describe("transform: lists", () => {
  it("preserves nested lists and multi-paragraph items", () => {
    const body = transformBody(
      [
        "- Outer one",
        "  - Inner one",
        "  - Inner two",
        "",
        "  Second paragraph of outer item? No — belongs to nothing.",
      ].join("\n"),
    );
    const list = body[0];
    expect(list.type).toBe("bullet_list");
    if (list.type !== "bullet_list") return;
    expect(list.items).toHaveLength(1);
    const [outer] = list.items;
    expect(outer[0].type).toBe("paragraph");
    expect(outer[1].type).toBe("bullet_list");
    const nested = outer[1] as Extract<BodyElement, { type: "bullet_list" }>;
    expect(nested.items).toHaveLength(2);
  });
});

describe("citation keys still collected", () => {
  it("finds narrative and parenthetical keys", () => {
    const parsed = parseMarkdown(FM + "Text @smith2023 and [@brown2022; @jones2024]");
    expect(collectCitationKeys(parsed.mdast)).toEqual(
      new Set(["smith2023", "brown2022", "jones2024"]),
    );
  });
});
const REFS_FM = [
  "---",
  'title: Test',
  "author: Tester",
  "references:",
  "  smith2023:",
  "    type: journal_article",
  '    author: ["Smith, J.", "Jones, A. R.", "Lee, C."]',
  "    year: 2023",
  "    title: A study",
  "    journal: Journal of Studies",
  "    volume: 1",
  "    pages: 1-2",
  "  adams2020:",
  "    type: book",
  '    author: ["Adams, B."]',
  "    year: 2020",
  "    title: A book",
  "    publisher: Press",
  "---\n",
].join("\n");

function transformFull(md: string): SemanticModel {
  return transform(parseMarkdown(REFS_FM + md));
}

describe("transform: regression fixes", () => {
  it("marks inline code runs with code styling", () => {
    const body = transformBody("Uses `const x = 1` here.");
    const para = body[0];
    if (para.type !== "paragraph") throw new Error("expected paragraph");
    const code = para.runs.find((r) => r.code);
    expect(code?.text).toBe("const x = 1");
  });

  it("renders soft line breaks as line-break runs", () => {
    const body = transformBody("Line one\nLine two");
    const para = body[0];
    if (para.type !== "paragraph") throw new Error("expected paragraph");
    expect(para.runs.some((r) => r.lineBreak)).toBe(true);
    expect(runsText(para.runs)).toBe("Line oneLine two");
  });

  it("keeps nested blockquotes", () => {
    const body = transformBody("> Outer.\n>\n> > Nested.");
    expect(body[0].type).toBe("block_quote");
    if (body[0].type !== "block_quote") return;
    const nested = body[0].children.find((c) => c.type === "block_quote");
    expect(nested).toBeDefined();
  });

  it("keeps lists inside blockquotes", () => {
    const body = transformBody("> Quote:\n>\n> - one\n> - two");
    if (body[0].type !== "block_quote") throw new Error("expected block_quote");
    const list = body[0].children.find((el) => el.type === "bullet_list");
    expect(list).toBeDefined();
  });

  it("captures GFM column alignment", () => {
    const body = transformBody(
      "| L | C | R |\n|:--|:-:|--:|\n| a | b | c |",
    );
    if (body[0].type !== "table") throw new Error("expected table");
    expect(body[0].align).toEqual(["left", "center", "right"]);
  });

  it("stacks a caption and a Note on the same table", () => {
    const body = transformBody(
      "| a | b |\n| - | - |\n\n: Caption here\n\nNote: Stacked note.",
    );
    if (body[0].type !== "table") throw new Error("expected table");
    expect(body[0].caption).toBe("Caption here");
    expect(body[0].note).toBe("Stacked note.");
  });

  it("supports parenthetical citations with locators", () => {
    const model = transformFull("Findings [@smith2023; p. 45] and [@adams2020, pp. 5-7].");
    const para = model.body[0];
    if (para.type !== "paragraph") throw new Error("expected paragraph");
    const text = runsText(para.runs);
    expect(text).toContain("(Smith et al., 2023, p. 45)");
    expect(text).toContain("(Adams, 2020, pp. 5-7)");
  });

  it("does not treat locator text as citation keys", () => {
    const parsed = parseMarkdown(REFS_FM + "See [@smith2023; p. 45].");
    expect(collectCitationKeys(parsed.mdast)).toEqual(new Set(["smith2023"]));
  });

  it("uses surname only for in-text citations", () => {
    const model = transformFull("Shown by @adams2020 clearly. Also [@smith2023].");
    const para = model.body[0];
    if (para.type !== "paragraph") throw new Error("expected paragraph");
    const text = runsText(para.runs);
    expect(text).toContain("Adams (2020)");
    expect(text).toContain("(Smith et al., 2023)");
  });

  it("merges level 4/5 headings into the following paragraph (run-in)", () => {
    const body = transformBody("#### A run-in heading\n\nParagraph text here.");
    expect(body).toHaveLength(1);
    if (body[0].type !== "paragraph") throw new Error("expected paragraph");
    const bold = body[0].runs[0];
    expect(bold.text).toBe("A run-in heading. ");
    expect(bold.bold).toBe(true);
  });

  it("keeps remote-image figures with a placeholder and a warning", () => {
    const model = transformFull("![Remote chart](https://example.com/c.png)\n\n: Caption kept");
    const figures = model.body.filter((el) => el.type === "figure") as Extract<
      BodyElement,
      { type: "figure" }
    >[];
    expect(figures).toHaveLength(1);
    expect(figures[0].placeholder).toBe("Remote chart");
    expect(figures[0].caption).toBe("Caption kept");
    expect(model.warnings.some((w) => w.includes("Remote image"))).toBe(true);
  });
});

describe("transform: captions between adjacent tables", () => {
  it("does not drop captions when two tables each have caption above and note below", () => {
    const body = transformBody(
      [
        ": Caption one",
        "",
        "| a | b |",
        "| - | - |",
        "",
        "Note: Note one.",
        "",
        ": Caption two",
        "",
        "| c | d |",
        "| - | - |",
        "",
        "Note: Note two.",
      ].join("\n"),
    );
    const tables = body.filter((el) => el.type === "table") as Extract<
      BodyElement,
      { type: "table" }
    >[];
    expect(tables).toHaveLength(2);
    expect(tables[0].caption).toBe("Caption one");
    expect(tables[0].note).toBe("Note one.");
    expect(tables[1].caption).toBe("Caption two");
    expect(tables[1].note).toBe("Note two.");
  });

  it("gives a caption between two tables to the table missing its caption", () => {
    const body = transformBody(
      [
        "| a | b |",
        "| - | - |",
        "",
        ": Caption one",
        "",
        ": Caption two",
        "",
        "| c | d |",
        "| - | - |",
      ].join("\n"),
    );
    const tables = body.filter((el) => el.type === "table") as Extract<
      BodyElement,
      { type: "table" }
    >[];
    expect(tables).toHaveLength(2);
    expect(tables[0].caption).toBe("Caption one");
    expect(tables[1].caption).toBe("Caption two");
  });
});
