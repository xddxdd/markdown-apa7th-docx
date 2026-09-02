import {
  Document,
  Paragraph,
  TextRun,
  Header,
  Tab,
  PageNumber,
  AlignmentType,
  SectionType,
  TabStopType,
  TabStopPosition,
  Packer,
  PageBreak,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ImageRun,
  FootnoteReferenceRun,
} from "docx";
import type { ISectionOptions } from "docx";
import type {
  SemanticModel,
  AbstractContent,
  BodyElement,
  HeadingElement,
  ParagraphElement,
  BlockQuoteElement,
  BulletListElement,
  OrderedListElement,
  TableElement,
  FigureElement,
  CodeBlockElement,
  Run,
  FormattedReference,
} from "./types.js";
import {
  APA,
  normalParagraphSpacing,
  singleParagraphSpacing,
  referenceParagraphStyle,
} from "./styles.js";

export async function renderToDocx(model: SemanticModel): Promise<Buffer> {
  const doc = createDocument(model);
  return Packer.toBuffer(doc);
}

function createDocument(model: SemanticModel): Document {
  const isProfessional = model.titlePage.paperType === "professional";
  const titlePageSection = createTitlePageSection(model, isProfessional);
  const bodySection = createBodySection(model, isProfessional);

  return new Document({
    footnotes: createFootnotes(model),
    styles: {
      default: {
        document: {
          run: { font: APA.FONT, size: APA.FONT_SIZE },
          paragraph: { spacing: normalParagraphSpacing() },
        },
      },
    },
    sections: [titlePageSection, bodySection],
  });
}

function createFootnotes(model: SemanticModel): {
  [id: number]: { children: Paragraph[] };
} {
  const footnotes: { [id: number]: { children: Paragraph[] } } = {};
  for (const note of model.footnotes) {
    const children = note.content
      .filter((el) => el.type === "paragraph")
      .map((el) => renderFootnoteParagraph(el as ParagraphElement));
    if (children.length > 0) {
      footnotes[note.id] = { children };
    }
  }
  return footnotes;
}

function renderFootnoteParagraph(element: ParagraphElement): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: normalParagraphSpacing(),
    indent: { firstLine: APA.FIRST_LINE_INDENT },
    children: element.runs.map((r) => runToChild(r)),
  });
}

function createTitlePageHeader(isProfessional: boolean, runningHead?: string): Header {
  if (isProfessional && runningHead) {
    return new Header({
      children: [
        new Paragraph({
          tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
          spacing: { after: 0, before: 0, line: APA.LINE_SPACING },
          children: [
            new TextRun({ text: runningHead, font: APA.FONT, size: APA.FONT_SIZE }),
            new Tab(),
            new TextRun({
              children: [PageNumber.CURRENT],
              font: APA.FONT,
              size: APA.FONT_SIZE,
            }),
          ],
        }),
      ],
    });
  }

  return new Header({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 0, before: 0, line: APA.LINE_SPACING },
        children: [
          new TextRun({
            children: [PageNumber.CURRENT],
            font: APA.FONT,
            size: APA.FONT_SIZE,
          }),
        ],
      }),
    ],
  });
}

function createTitlePageSection(
  model: SemanticModel,
  isProfessional: boolean,
): ISectionOptions {
  const tp = model.titlePage;
  const children: Paragraph[] = [];

  // APA: title page content vertically centered — ~7 empty double-spaced lines
  for (let i = 0; i < 7; i++) {
    children.push(new Paragraph({ spacing: normalParagraphSpacing(), children: [] }));
  }

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: normalParagraphSpacing(),
      children: [
        new TextRun({ text: tp.title, bold: true, font: APA.FONT, size: APA.FONT_SIZE }),
      ],
    }),
  );

  for (const author of tp.author) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: normalParagraphSpacing(),
        children: [new TextRun({ text: author, font: APA.FONT, size: APA.FONT_SIZE })],
      }),
    );
  }

  if (tp.affiliation) {
    for (const aff of tp.affiliation) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: normalParagraphSpacing(),
          children: [new TextRun({ text: aff, font: APA.FONT, size: APA.FONT_SIZE })],
        }),
      );
    }
  }

  if (!isProfessional) {
    if (tp.course) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: normalParagraphSpacing(),
          children: [
            new TextRun({ text: tp.course, font: APA.FONT, size: APA.FONT_SIZE }),
          ],
        }),
      );
    }
    if (tp.instructor) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: normalParagraphSpacing(),
          children: [
            new TextRun({ text: tp.instructor, font: APA.FONT, size: APA.FONT_SIZE }),
          ],
        }),
      );
    }
    if (tp.date) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: normalParagraphSpacing(),
          children: [new TextRun({ text: tp.date, font: APA.FONT, size: APA.FONT_SIZE })],
        }),
      );
    }
  }

  // APA: professional papers may include author note in bottom half of title page

  if (model.abstract) {
    // APA: abstract on new page
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(...createAbstractParagraphs(model.abstract));
  }

  const defaultHeader = createTitlePageHeader(isProfessional, tp.runningHead);

  const sectionConfig: ISectionOptions = {
    properties: {
      page: {
        margin: {
          top: APA.MARGIN,
          bottom: APA.MARGIN,
          left: APA.MARGIN,
          right: APA.MARGIN,
        },
        pageNumbers: { start: 1 },
      },
      ...(isProfessional ? { titlePage: true } : {}),
    },
    headers: {
      default: defaultHeader,
      ...(isProfessional
        ? {
            first: new Header({
              children: [
                new Paragraph({
                  alignment: AlignmentType.RIGHT,
                  spacing: { after: 0, before: 0, line: APA.LINE_SPACING },
                  children: [
                    new TextRun({
                      children: [PageNumber.CURRENT],
                      font: APA.FONT,
                      size: APA.FONT_SIZE,
                    }),
                  ],
                }),
              ],
            }),
          }
        : {}),
    },
    children,
  };

  return sectionConfig;
}

function createAbstractParagraphs(abstract: AbstractContent): Paragraph[] {
  const paragraphs: Paragraph[] = [];

  paragraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: normalParagraphSpacing(),
      children: [
        new TextRun({
          text: "Abstract",
          bold: true,
          font: APA.FONT,
          size: APA.FONT_SIZE,
        }),
      ],
    }),
  );

  paragraphs.push(
    new Paragraph({
      spacing: normalParagraphSpacing(),
      children: [
        new TextRun({ text: abstract.text, font: APA.FONT, size: APA.FONT_SIZE }),
      ],
    }),
  );

  if (abstract.keywords && abstract.keywords.length > 0) {
    paragraphs.push(
      new Paragraph({
        spacing: normalParagraphSpacing(),
        indent: { firstLine: APA.FIRST_LINE_INDENT },
        children: [
          new TextRun({
            text: "Keywords: ",
            italics: true,
            font: APA.FONT,
            size: APA.FONT_SIZE,
          }),
          new TextRun({
            text: abstract.keywords.join(", "),
            font: APA.FONT,
            size: APA.FONT_SIZE,
          }),
        ],
      }),
    );
  }

  return paragraphs;
}

function createBodySection(
  model: SemanticModel,
  isProfessional: boolean,
): ISectionOptions {
  const tp = model.titlePage;
  const children: (Paragraph | Table)[] = [];

  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: normalParagraphSpacing(),
      children: [
        new TextRun({ text: tp.title, bold: true, font: APA.FONT, size: APA.FONT_SIZE }),
      ],
    }),
  );

  for (const element of model.body) {
    children.push(...renderBodyElement(element));
  }

  if (model.references.length > 0) {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(...renderReferences(model.references));
  }

  const header = createRunningHeader(isProfessional, tp.runningHead);

  return {
    properties: {
      type: SectionType.NEXT_PAGE,
      page: {
        margin: {
          top: APA.MARGIN,
          bottom: APA.MARGIN,
          left: APA.MARGIN,
          right: APA.MARGIN,
        },
      },
    },
    headers: { default: header },
    children,
  };
}

function createRunningHeader(isProfessional: boolean, runningHead?: string): Header {
  if (isProfessional && runningHead) {
    return new Header({
      children: [
        new Paragraph({
          tabStops: [{ type: TabStopType.RIGHT, position: TabStopPosition.MAX }],
          spacing: { after: 0, before: 0, line: APA.LINE_SPACING },
          children: [
            new TextRun({ text: runningHead, font: APA.FONT, size: APA.FONT_SIZE }),
            new Tab(),
            new TextRun({
              children: [PageNumber.CURRENT],
              font: APA.FONT,
              size: APA.FONT_SIZE,
            }),
          ],
        }),
      ],
    });
  }

  return new Header({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 0, before: 0, line: APA.LINE_SPACING },
        children: [
          new TextRun({
            children: [PageNumber.CURRENT],
            font: APA.FONT,
            size: APA.FONT_SIZE,
          }),
        ],
      }),
    ],
  });
}

function renderBodyElement(element: BodyElement): (Paragraph | Table)[] {
  switch (element.type) {
    case "heading":
      return [renderHeading(element)];
    case "paragraph":
      return [renderParagraph(element)];
    case "block_quote":
      return renderBlockQuote(element);
    case "bullet_list":
      return renderBulletList(element, 0);
    case "ordered_list":
      return renderOrderedList(element, 0);
    case "table":
      return renderTable(element);
    case "figure":
      return renderFigure(element);
    case "code_block":
      return renderCodeBlock(element);
    case "page_break":
      return [new Paragraph({ children: [new PageBreak()] })];
  }
}

function renderHeading(element: HeadingElement): Paragraph {
  const style = getHeadingStyle(element.level);

  // outlineLevel exposes the heading to Word's navigation pane
  const props = { outlineLevel: element.level - 1 };

  // APA Level 4/5: indented, bold, ends with period, run-in heading
  if (element.level === 4 || element.level === 5) {
    return new Paragraph({
      ...props,
      alignment: style.alignment,
      spacing: style.spacing,
      indent: style.indent,
      children: [
        new TextRun({
          text: element.text.endsWith(".") ? element.text : element.text + ".",
          bold: style.run.bold,
          italics: style.run.italics,
          font: APA.FONT,
          size: APA.FONT_SIZE,
        }),
      ],
    });
  }

  return new Paragraph({
    ...props,
    alignment: style.alignment,
    spacing: style.spacing,
    children: [
      new TextRun({
        text: element.text,
        bold: style.run.bold,
        italics: style.run.italics,
        font: APA.FONT,
        size: APA.FONT_SIZE,
      }),
    ],
  });
}

function getHeadingStyle(level: 1 | 2 | 3 | 4 | 5) {
  return {
    1: {
      alignment: AlignmentType.CENTER,
      spacing: normalParagraphSpacing(),
      indent: undefined,
      run: { bold: true, italics: false },
    },
    2: {
      alignment: AlignmentType.LEFT,
      spacing: normalParagraphSpacing(),
      indent: undefined,
      run: { bold: true, italics: false },
    },
    3: {
      alignment: AlignmentType.LEFT,
      spacing: normalParagraphSpacing(),
      indent: undefined,
      run: { bold: true, italics: true },
    },
    4: {
      alignment: AlignmentType.LEFT,
      spacing: normalParagraphSpacing(),
      indent: { firstLine: APA.FIRST_LINE_INDENT },
      run: { bold: true, italics: false },
    },
    5: {
      alignment: AlignmentType.LEFT,
      spacing: normalParagraphSpacing(),
      indent: { firstLine: APA.FIRST_LINE_INDENT },
      run: { bold: true, italics: true },
    },
  }[level];
}

function renderParagraph(element: ParagraphElement): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: normalParagraphSpacing(),
    indent: { firstLine: APA.FIRST_LINE_INDENT },
    children: element.runs.map((r) => runToChild(r)),
  });
}

function renderBlockQuote(
  element: BlockQuoteElement,
  baseIndent: number = APA.BLOCK_QUOTE_INDENT,
): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  for (const child of element.children) {
    if (child.type === "paragraph") {
      out.push(
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: normalParagraphSpacing(),
          indent: { left: baseIndent },
          children: child.runs.map((r) => runToChild(r)),
        }),
      );
    } else if (child.type === "block_quote") {
      // Nested quote: each level indents another 0.5"
      out.push(...renderBlockQuote(child, baseIndent + APA.BLOCK_QUOTE_INDENT));
    } else if (child.type === "bullet_list") {
      out.push(...renderBulletList(child, 0, baseIndent));
    } else if (child.type === "ordered_list") {
      out.push(...renderOrderedList(child, 0, baseIndent));
    } else {
      out.push(...renderBodyElement(child));
    }
  }
  return out;
}

function renderBulletList(
  element: BulletListElement,
  depth: number,
  baseLeft = 0,
): (Paragraph | Table)[] {
  return renderListItems(element.items, depth, () => "• ", baseLeft);
}

function renderOrderedList(
  element: OrderedListElement,
  depth: number,
  baseLeft = 0,
): (Paragraph | Table)[] {
  const start = element.start ?? 1;
  return renderListItems(element.items, depth, (i) => `${start + i}. `, baseLeft);
}

// APA 6.49–6.52: the bullet/numeral replaces the first-line indent (0.5"), so
// wrapped lines return flush to the margin; each nesting level shifts right 0.25".
function renderListItems(
  items: BodyElement[][],
  depth: number,
  marker: (index: number) => string,
  baseLeft = 0,
): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  items.forEach((item, idx) => {
    item.forEach((child, j) => {
      if (child.type === "paragraph") {
        out.push(
          renderListItemParagraph(child, depth, j === 0 ? marker(idx) : "", baseLeft),
        );
      } else if (child.type === "bullet_list") {
        out.push(...renderBulletList(child, depth + 1, baseLeft));
      } else if (child.type === "ordered_list") {
        out.push(...renderOrderedList(child, depth + 1, baseLeft));
      } else {
        out.push(...renderBodyElement(child));
      }
    });
  });
  return out;
}

function listItemIndent(depth: number, baseLeft = 0) {
  return {
    left: baseLeft + APA.LIST_STEP * depth,
    firstLine: APA.FIRST_LINE_INDENT,
  };
}

function renderListItemParagraph(
  element: ParagraphElement,
  depth: number,
  prefix: string,
  baseLeft = 0,
): Paragraph {
  const children = prefix
    ? [
        new TextRun({ text: prefix, font: APA.FONT, size: APA.FONT_SIZE }),
        ...element.runs.map((r) => runToChild(r)),
      ]
    : element.runs.map((r) => runToChild(r));
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: normalParagraphSpacing(),
    indent: listItemIndent(depth, baseLeft),
    children,
  });
}

function renderReferences(references: FormattedReference[]): Paragraph[] {
  const paragraphs: Paragraph[] = [];

  paragraphs.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: normalParagraphSpacing(),
      children: [
        new TextRun({
          text: "References",
          bold: true,
          font: APA.FONT,
          size: APA.FONT_SIZE,
        }),
      ],
    }),
  );

  const refStyle = referenceParagraphStyle();
  for (const ref of references) {
    paragraphs.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: refStyle.spacing,
        indent: refStyle.indent,
        children: ref.runs.map((r) => runToTextRun(r)),
      }),
    );
  }

  return paragraphs;
}

// APA 7.11–7.21: "Table N" label bold above, italic title below it, table with
// horizontal borders only (top, below header, bottom), no vertical lines.
const APA_BORDER = { style: BorderStyle.SINGLE, size: 4, color: "000000" };
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: "auto" };

function renderTable(element: TableElement): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];

  out.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: normalParagraphSpacing(),
      children: [
        new TextRun({
          text: `Table ${element.number}`,
          bold: true,
          font: APA.FONT,
          size: APA.FONT_SIZE,
        }),
      ],
    }),
  );

  if (element.caption) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: normalParagraphSpacing(),
        children: [
          new TextRun({
            text: element.caption,
            italics: true,
            font: APA.FONT,
            size: APA.FONT_SIZE,
          }),
        ],
      }),
    );
  }

  const colCount = Math.max(
    element.header.length,
    ...element.rows.map((r) => r.length),
    1,
  );
  // Even percentage widths; the last column absorbs rounding remainder.
  const evenPct = Math.round((100 / colCount) * 100) / 100;
  const widths = Array.from({ length: colCount }, (_, i) =>
    i === colCount - 1
      ? Math.round((100 - evenPct * (colCount - 1)) * 100) / 100
      : evenPct,
  );

  const headerRow = new TableRow({
    tableHeader: true,
    children: renderRowCells(element.header, colCount, widths, true),
  });
  const bodyRows = element.rows.map(
    (row) =>
      new TableRow({
        children: renderRowCells(row, colCount, widths, false, element.align),
      }),
  );

  out.push(
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      borders: {
        top: APA_BORDER,
        bottom: APA_BORDER,
        left: NO_BORDER,
        right: NO_BORDER,
        insideHorizontal: NO_BORDER,
        insideVertical: NO_BORDER,
      },
      rows: [headerRow, ...bodyRows],
    }),
  );

  if (element.note) {
    out.push(renderNoteParagraph(element.note));
  }

  return out;
}

function renderRowCells(
  cells: Run[][],
  colCount: number,
  widths: number[],
  isHeader: boolean,
  align?: ("left" | "center" | "right" | null)[],
): TableCell[] {
  const row: TableCell[] = [];
  for (let i = 0; i < colCount; i++) {
    const cellRuns = cells[i] ?? [];
    // Header cells stay centered (APA 7.16); body cells honor the GFM
    // delimiter-row alignment when given.
    const alignment = isHeader
      ? AlignmentType.CENTER
      : align?.[i] === "center"
        ? AlignmentType.CENTER
        : align?.[i] === "right"
          ? AlignmentType.RIGHT
          : AlignmentType.LEFT;
    row.push(
      new TableCell({
        width: { size: widths[i], type: WidthType.PERCENTAGE },
        ...(isHeader ? { borders: { bottom: APA_BORDER } } : {}),
        children: [
          new Paragraph({
            alignment,
            spacing: singleParagraphSpacing(),
            children: cellRuns.map((r) => runToChild(r)),
          }),
        ],
      }),
    );
  }
  return row;
}

// APA 7.28–7.33: "Figure N" label bold, italic caption below, image, optional note.
function renderFigure(element: FigureElement): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];

  out.push(
    new Paragraph({
      alignment: AlignmentType.LEFT,
      spacing: normalParagraphSpacing(),
      children: [
        new TextRun({
          text: `Figure ${element.number}`,
          bold: true,
          font: APA.FONT,
          size: APA.FONT_SIZE,
        }),
      ],
    }),
  );

  if (element.caption) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: normalParagraphSpacing(),
        children: [
          new TextRun({
            text: element.caption,
            italics: true,
            font: APA.FONT,
            size: APA.FONT_SIZE,
          }),
        ],
      }),
    );
  }

  if (element.placeholder) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: singleParagraphSpacing(),
        children: [
          new TextRun({
            text: `[Image: ${element.placeholder}]`,
            font: APA.FONT,
            size: APA.FONT_SIZE,
          }),
        ],
      }),
    );
  } else if (element.image) {
    out.push(
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: singleParagraphSpacing(),
        children: [
          new ImageRun({
            type: element.image.type,
            data: element.image.data,
            transformation: {
              width: element.image.width,
              height: element.image.height,
            },
          }),
        ],
      }),
    );
  }

  if (element.note) {
    out.push(renderNoteParagraph(element.note));
  }

  return out;
}

function renderNoteParagraph(note: string): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.LEFT,
    spacing: normalParagraphSpacing(),
    children: [
      new TextRun({
        text: "Note. ",
        italics: true,
        font: APA.FONT,
        size: APA.FONT_SIZE,
      }),
      new TextRun({ text: note, font: APA.FONT, size: APA.FONT_SIZE }),
    ],
  });
}

// APA 8.28/code: monospace font, no first-line indent, single spacing per line.
function renderCodeBlock(element: CodeBlockElement): Paragraph[] {
  return element.text.split("\n").map(
    (line) =>
      new Paragraph({
        alignment: AlignmentType.LEFT,
        spacing: singleParagraphSpacing(),
        indent: { left: APA.FIRST_LINE_INDENT },
        children: [
          new TextRun({
            text: line.length > 0 ? line : " ",
            font: APA.CODE_FONT,
            size: APA.CODE_FONT_SIZE,
          }),
        ],
      }),
  );
}

function runToTextRun(run: Run): TextRun {
  if (run.lineBreak) {
    return new TextRun({ text: "", break: 1 });
  }
  return new TextRun({
    text: run.text,
    bold: run.bold,
    italics: run.italic,
    strike: run.strike,
    font: run.code ? APA.CODE_FONT : APA.FONT,
    size: run.code ? APA.CODE_FONT_SIZE : APA.FONT_SIZE,
  });
}

function runToChild(run: Run): TextRun | ImageRun | FootnoteReferenceRun {
  if (run.image) {
    return new ImageRun({
      type: run.image.type,
      data: run.image.data,
      transformation: { width: run.image.width, height: run.image.height },
    });
  }
  if (run.footnoteId !== undefined) {
    return new FootnoteReferenceRun(run.footnoteId);
  }
  return runToTextRun(run);
}
