import { visit, SKIP } from "unist-util-visit";
import type {
  Root,
  RootContent,
  PhrasingContent,
  Heading,
  List,
  ListItem,
  Text,
  Paragraph as MdastParagraph,
  Image,
  Table as MdastTable,
  TableRow as MdastTableRow,
  TableCell as MdastTableCell,
  Code,
  FootnoteDefinition,
} from "mdast";
import type {
  BodyElement,
  Run,
  SemanticModel,
  TitlePageContent,
  AbstractContent,
  FormattedReference,
  ReferenceEntry,
  AuthorEntry,
  JournalArticleRef,
  BookRef,
  EditedBookRef,
  BookChapterRef,
  WebPageRef,
  ConferencePresentationRef,
  DissertationRef,
  TechnicalReportRef,
  FootnoteNote,
  ImagePayload,
  TableCellRuns,
} from "./types.js";
import type { ParsedDocument } from "./parse.js";
import { loadImage } from "./image.js";

export interface TransformOptions {
  /** Directory used to resolve relative image paths (defaults to cwd). */
  baseDir?: string;
}

interface TransformContext {
  references: Record<string, ReferenceEntry>;
  /** GFM footnote identifier → sequential docx footnote id. */
  footnoteIds: Map<string, number>;
  footnoteDefs: Map<string, FootnoteDefinition>;
  baseDir?: string;
  tableCount: number;
  figureCount: number;
}

export function transform(
  parsed: ParsedDocument,
  options: TransformOptions = {},
): SemanticModel {
  const { frontmatter: fm, mdast } = parsed;
  const references = fm.references ?? {};

  const titlePage: TitlePageContent = {
    title: fm.title,
    author: Array.isArray(fm.author) ? fm.author : [fm.author],
    affiliation: fm.affiliation
      ? Array.isArray(fm.affiliation)
        ? fm.affiliation
        : [fm.affiliation]
      : undefined,
    course: fm.course,
    instructor: fm.instructor,
    date: fm.date,
    paperType: fm.paper_type ?? "student",
    runningHead: fm.running_head?.toUpperCase(),
  };

  let abstract: AbstractContent | undefined;
  if (fm.abstract) {
    abstract = {
      text: fm.abstract,
      keywords: fm.keywords,
    };
  }

  const ctx: TransformContext = {
    references,
    footnoteIds: new Map(),
    footnoteDefs: new Map(),
    baseDir: options.baseDir,
    tableCount: 0,
    figureCount: 0,
  };

  collectFootnotes(mdast, ctx);
  attachCaptions(mdast);

  const citeKeys = collectCitationKeys(mdast);
  const citedRefs = collectCitedReferences(citeKeys, references);

  // Walk mdast and build body elements
  const body: BodyElement[] = [];

  visit(mdast, (node) => {
    if (node.type === "yaml") return;

    if (node.type === "heading") {
      const heading = node as Heading;
      const text = extractText(heading);

      // References section is auto-generated from frontmatter — skip heading and everything after
      if (isReferencesHeading(text)) {
        return;
      }

      const apaLevel = mapHeadingLevel(heading.depth);
      body.push({ type: "heading", level: apaLevel, text });
      return;
    }

    if (node.type === "paragraph") {
      const figure = tryBuildFigure(node as MdastParagraph, ctx);
      if (figure) {
        body.push(figure);
        return;
      }

      const runs = processInline(node as MdastParagraph, ctx);
      body.push({ type: "paragraph", runs });
      return;
    }

    if (node.type === "blockquote") {
      const children = processBlockChildren(node, ctx);
      body.push({ type: "block_quote", children });
      // SKIP: children were consumed above; descending again would duplicate them
      return SKIP;
    }

    if (node.type === "list") {
      const list = node as List;
      const ordered = list.ordered ?? false;
      const items = list.children.map((li: ListItem) => processBlockChildren(li, ctx));
      if (ordered) {
        body.push({
          type: "ordered_list",
          start: list.start ?? 1,
          items,
        });
      } else {
        body.push({ type: "bullet_list", items });
      }
      return SKIP;
    }

    if (node.type === "thematicBreak") {
      body.push({ type: "page_break" });
      return;
    }

    if (node.type === "table") {
      body.push(buildTableElement(node as MdastTable, ctx));
      return SKIP;
    }

    if (node.type === "code") {
      body.push({ type: "code_block", text: (node as Code).value });
      return;
    }

    if (node.type === "footnoteDefinition") {
      // Content is collected into docx footnotes via collectFootnotes()
      return SKIP;
    }
  });

  const footnotes: FootnoteNote[] = [];
  for (const [identifier, id] of ctx.footnoteIds) {
    const def = ctx.footnoteDefs.get(identifier);
    if (def) {
      footnotes.push({ id, content: processBlockChildren(def, ctx) });
    }
  }

  return {
    meta: fm,
    titlePage,
    abstract,
    body,
    references: citedRefs,
    footnotes,
  };
}

// --- Footnotes ---

function collectFootnotes(mdast: Root, ctx: TransformContext): void {
  const defs = new Map<string, FootnoteDefinition>();
  visit(mdast, "footnoteDefinition", (node) => {
    const def = node as FootnoteDefinition;
    defs.set(def.identifier, def);
  });

  // Number footnotes by order of first reference in the text
  visit(mdast, "footnoteReference", (node) => {
    const identifier = (node as { identifier: string }).identifier;
    if (defs.has(identifier) && !ctx.footnoteIds.has(identifier)) {
      ctx.footnoteIds.set(identifier, ctx.footnoteIds.size + 1);
    }
  });

  ctx.footnoteDefs = defs;
}

// --- Table/figure captions and notes ---

// Convention: a paragraph line starting with ": " adjacent to a table or
// image-only paragraph is its caption; one starting with "Note:" is its note.
// Both work before or after the table/figure they describe.
function attachCaptions(mdast: Root): void {
  const top = mdast.children;
  const consumed = new Set<number>();
  for (let i = 0; i < top.length; i++) {
    const node = top[i];
    if (node.type !== "paragraph" || consumed.has(i)) continue;
    const text = extractText(node).trim();

    const noteMatch = text.match(/^Note:\s*(.+)$/i);
    const captionMatch = text.match(/^:\s*(.+)$/);
    if (!noteMatch && !captionMatch) continue;

    const targetIdx = [i - 1, i + 1].find(
      (j) =>
        j >= 0 &&
        j < top.length &&
        !consumed.has(j) &&
        (top[j].type === "table" ||
          (top[j].type === "paragraph" && isImageOnly(top[j] as MdastParagraph))),
    );
    if (targetIdx === undefined) continue;

    const extra = top[targetIdx] as unknown as Record<string, unknown>;
    if (noteMatch) extra.note ??= noteMatch[1];
    else extra.caption ??= captionMatch![1];
    consumed.add(i);
  }

  if (consumed.size > 0) {
    mdast.children = top.filter((_, i) => !consumed.has(i));
  }
}

function isImageOnly(node: MdastParagraph): boolean {
  return getImageOnly(node) !== null;
}
function getImageOnly(node: MdastParagraph): Image | null {
  const meaningful = (node.children ?? []).filter(
    (c) => !(c.type === "text" && c.value.trim() === ""),
  );
  if (meaningful.length === 1 && meaningful[0].type === "image") {
    return meaningful[0] as Image;
  }
  return null;
}

function tryBuildFigure(node: MdastParagraph, ctx: TransformContext): BodyElement | null {
  const img = getImageOnly(node);
  if (!img) return null;

  const payload = loadImagePayload(img, ctx);
  if (!payload) return null;

  ctx.figureCount++;
  const extra = node as unknown as Record<string, unknown>;
  return {
    type: "figure",
    number: ctx.figureCount,
    caption: (extra.caption as string | undefined) ?? img.title ?? img.alt ?? undefined,
    note: extra.note as string | undefined,
    image: payload,
  };
}

function loadImagePayload(img: Image, ctx: TransformContext): ImagePayload | null {
  try {
    return loadImage(img.url, ctx.baseDir);
  } catch (err) {
    throw new Error(
      `Failed to load image "${img.url}": ${err instanceof Error ? err.message : err}`,
      { cause: err },
    );
  }
}

function imagePlaceholder(img: Image): Run[] {
  const label = img.title ?? img.alt ?? img.url;
  return [{ text: `[Image: ${label}]` }];
}

// --- Tables ---

function buildTableElement(node: MdastTable, ctx: TransformContext): BodyElement {
  const ctxExtra = node as unknown as Record<string, unknown>;
  const rows = (node.children as MdastTableRow[]).map((row) =>
    (row.children as MdastTableCell[]).map(
      (cell): TableCellRuns => processInline(cell, ctx),
    ),
  );
  const [header = [], ...rest] = rows;

  ctx.tableCount++;
  return {
    type: "table",
    number: ctx.tableCount,
    caption: ctxExtra.caption as string | undefined,
    note: ctxExtra.note as string | undefined,
    header,
    rows: rest,
  };
}

function isReferencesHeading(text: string): boolean {
  const lower = text.toLowerCase().trim();
  return lower === "references" || lower === "reference";
}

function mapHeadingLevel(mdDepth: number): 1 | 2 | 3 | 4 | 5 {
  if (mdDepth <= 1) return 1;
  if (mdDepth === 2) return 2;
  if (mdDepth === 3) return 3;
  if (mdDepth === 4) return 4;
  return 5;
}

type TextLike = Heading | MdastParagraph | PhrasingContent;

function extractText(node: TextLike): string {
  if (node.type === "text") return (node as Text).value;
  if ("children" in node && node.children) {
    return (node.children as PhrasingContent[])
      .map((child) => extractText(child))
      .join("");
  }
  if ("value" in node && typeof node.value === "string") return node.value;
  return "";
}

function processInline(
  node: { children?: PhrasingContent[] },
  ctx: TransformContext,
): Run[] {
  const runs: Run[] = [];

  for (const child of node.children ?? []) {
    if (child.type === "text") {
      const textRuns = expandCitations(child.value, ctx.references);
      runs.push(...textRuns);
    } else if (child.type === "strong") {
      const inner = processInline(child, ctx).map((r) => ({
        ...r,
        bold: true,
      }));
      runs.push(...inner);
    } else if (child.type === "emphasis") {
      const inner = processInline(child, ctx).map((r) => ({
        ...r,
        italic: true,
      }));
      runs.push(...inner);
    } else if (child.type === "delete") {
      const inner = processInline(child, ctx).map((r) => ({
        ...r,
        strike: true,
      }));
      runs.push(...inner);
    } else if (child.type === "link") {
      // Links: render as "text (url)" since APA doesn't use hyperlinks in body
      const linkText = extractText(child);
      runs.push({ text: linkText });
      if (child.url) {
        runs.push({ text: ` (${child.url})` });
      }
    } else if (child.type === "inlineCode") {
      runs.push({ text: child.value });
    } else if (child.type === "break") {
      runs.push({ text: "\n" });
    } else if (child.type === "footnoteReference") {
      const id = ctx.footnoteIds.get(child.identifier);
      if (id !== undefined) {
        runs.push({ text: "", footnoteId: id });
      } else {
        // Unreferenced footnote definition — keep the marker visible as text
        runs.push({ text: `[^${child.identifier}]` });
      }
    } else if (child.type === "image") {
      const img = child as Image;
      const payload = loadImagePayload(img, ctx);
      if (payload) {
        runs.push({ text: "", image: payload });
      } else {
        runs.push(...imagePlaceholder(img));
      }
    }
  }

  return runs;
}

function expandCitations(
  text: string,
  references: Record<string, ReferenceEntry>,
): Run[] {
  const runs: Run[] = [];
  const regex = /\[@([\w;@.\s-]+?)\]|@(\w+)(?:\[([^\]]*)\])?/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      runs.push({ text: text.slice(lastIndex, match.index) });
    }

    if (match[1] !== undefined) {
      // Parenthetical: [@key1; @key2]
      const keys = match[1].split(";").map((k) => k.trim().replace(/^@/, ""));
      runs.push(...formatParentheticalCitation(keys, match, references));
    } else if (match[2] !== undefined) {
      // Narrative: @key
      const key = match[2];
      const ref = references[key];
      const location = match[3] ?? undefined;

      if (ref) {
        runs.push(...formatNarrativeCitation(ref, location));
      } else {
        runs.push({ text: `@${key}`, italic: true });
      }
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    runs.push({ text: text.slice(lastIndex) });
  }

  return runs;
}

function formatParentheticalCitation(
  keys: string[],
  _match: RegExpExecArray,
  references: Record<string, ReferenceEntry>,
): Run[] {
  const runs: Run[] = [];
  runs.push({ text: "(" });

  const sortedKeys = [...keys].sort((a, b) => {
    const refA = references[a];
    const refB = references[b];
    const authorA = refA ? getSortKey(refA) : a;
    const authorB = refB ? getSortKey(refB) : b;
    return authorA.localeCompare(authorB);
  });

  for (let i = 0; i < sortedKeys.length; i++) {
    const key = sortedKeys[i];
    const ref = references[key];

    if (i > 0) runs.push({ text: "; " });

    if (ref) {
      const authorStr = formatAuthorCitation(ref, "parenthetical");
      runs.push({ text: `${authorStr}, ${formatYear(ref)}` });
    } else {
      runs.push({ text: key, italic: true });
    }
  }

  runs.push({ text: ")" });
  return runs;
}

function formatNarrativeCitation(ref: ReferenceEntry, location?: string): Run[] {
  const runs: Run[] = [];
  const authorStr = formatAuthorCitation(ref, "narrative");
  runs.push({ text: authorStr });
  runs.push({ text: ` (${formatYear(ref)}` });

  if (location) {
    runs.push({ text: `, ${location}` });
  }

  runs.push({ text: ")" });
  return runs;
}

function formatAuthorCitation(
  ref: ReferenceEntry,
  mode: "narrative" | "parenthetical",
): string {
  const authors = ref.author;
  const connector = mode === "parenthetical" ? "&" : "and";

  if (authors.length === 1) {
    return getAuthorName(authors[0]);
  }

  if (authors.length === 2) {
    return `${getAuthorName(authors[0])} ${connector} ${getAuthorName(authors[1])}`;
  }

  return `${getAuthorName(authors[0])} et al.`;
}

function getAuthorName(author: AuthorEntry): string {
  if (typeof author === "string") return author;
  return author.organization;
}

function formatYear(ref: ReferenceEntry): string {
  if (typeof ref.year === "number") return String(ref.year);
  return ref.year; // "n.d." or "in press"
}

// --- Reference formatting ---

export function collectCitationKeys(mdast: Root): Set<string> {
  const keys = new Set<string>();
  visit(mdast, "text", (node: Text) => {
    const regex = /@(\w+)/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(node.value)) !== null) {
      keys.add(match[1]);
    }
  });
  // Also check parenthetical citations: [@key1; @key2]
  visit(mdast, "text", (node: Text) => {
    const regex = /\[@([\w;@.\s-]+?)\]/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(node.value)) !== null) {
      match[1].split(";").forEach((k) => {
        keys.add(k.trim().replace(/^@/, ""));
      });
    }
  });
  return keys;
}

function collectCitedReferences(
  citedKeys: Set<string>,
  references: Record<string, ReferenceEntry>,
): FormattedReference[] {
  const formatted: FormattedReference[] = [];

  for (const key of Object.keys(references)) {
    const ref = references[key];
    const sortKey = getSortKey(ref);
    const runs = formatReferenceEntry(key, ref);
    formatted.push({ key, runs, sortKey });
  }

  formatted.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
  return formatted;
}

function getSortKey(ref: ReferenceEntry): string {
  const firstAuthor = ref.author[0];
  const lastName =
    typeof firstAuthor === "string"
      ? firstAuthor.includes(",")
        ? firstAuthor.split(",")[0].trim()
        : firstAuthor
      : firstAuthor.organization;
  return `${lastName.toLowerCase()}, ${ref.year}`;
}

function formatReferenceEntry(key: string, ref: ReferenceEntry): Run[] {
  switch (ref.type) {
    case "journal_article":
      return formatJournalArticle(ref as JournalArticleRef);
    case "book":
      return formatBook(ref as BookRef);
    case "edited_book":
      return formatEditedBook(ref as EditedBookRef);
    case "book_chapter":
      return formatBookChapter(ref as BookChapterRef);
    case "web_page":
      return formatWebPage(ref as WebPageRef);
    case "conference_presentation":
      return formatConferencePresentation(ref as ConferencePresentationRef);
    case "dissertation":
      return formatDissertation(ref as DissertationRef);
    case "technical_report":
      return formatTechnicalReport(ref as TechnicalReportRef);
    default:
      return [{ text: `[Unknown reference type: ${(ref as ReferenceEntry).type}]` }];
  }
}

function formatAuthorList(ref: ReferenceEntry): Run[] {
  const runs: Run[] = [];
  const authors = ref.author;

  if (authors.length === 1) {
    runs.push({ text: getAuthorName(authors[0]) });
  } else if (authors.length === 2) {
    const first = getAuthorName(authors[0]);
    const second = getAuthorName(authors[1]);
    runs.push({ text: `${first}, & ${second}` });
  } else if (authors.length <= 20) {
    for (let i = 0; i < authors.length; i++) {
      const name = getAuthorName(authors[i]);
      if (i === authors.length - 1) {
        runs.push({ text: `, & ${name}` });
      } else {
        runs.push({ text: i === 0 ? name : `, ${name}` });
      }
    }
  } else {
    for (let i = 0; i < 19; i++) {
      const name = getAuthorName(authors[i]);
      runs.push({ text: i === 0 ? name : `, ${name}` });
    }
    const last = getAuthorName(authors[authors.length - 1]);
    runs.push({ text: `, . . . , ${last}` });
  }

  return runs;
}

function formatJournalArticle(ref: JournalArticleRef): Run[] {
  const runs: Run[] = [];

  runs.push(...formatAuthorList(ref));
  runs.push({ text: ` (${ref.year}). ` });
  runs.push({ text: toSentenceCase(ref.title) });
  runs.push({ text: `. ` });

  // Journal name and volume in italics
  runs.push({ text: ref.journal, italic: true });

  if (ref.volume !== undefined) {
    runs.push({ text: `, `, italic: true });
    runs.push({ text: String(ref.volume), italic: true });
  }

  if (ref.issue !== undefined) {
    runs.push({ text: `(${ref.issue})` });
  }

  if (ref.pages) {
    runs.push({ text: `, ${ref.pages}` });
  }

  runs.push({ text: "." });

  if (ref.doi) {
    runs.push({ text: ` https://doi.org/${ref.doi}` });
  } else if (ref.url) {
    runs.push({ text: ` ${ref.url}` });
  }

  return runs;
}

function formatBook(ref: BookRef): Run[] {
  const runs: Run[] = [];

  runs.push(...formatAuthorList(ref));
  runs.push({ text: ` (${ref.year}). ` });
  runs.push({ text: ref.title, italic: true });

  if (ref.edition) {
    runs.push({ text: ` (${ordinal(ref.edition)} ed.)` });
  }

  runs.push({ text: `. ${ref.publisher}.` });

  if (ref.doi) {
    runs.push({ text: ` https://doi.org/${ref.doi}` });
  } else if (ref.url) {
    runs.push({ text: ` ${ref.url}` });
  }

  return runs;
}

function formatEditedBook(ref: EditedBookRef): Run[] {
  const runs: Run[] = [];

  runs.push(...formatAuthorList(ref));
  runs.push({ text: ` (${ref.year}). ` });
  runs.push({ text: ref.title, italic: true });

  if (ref.edition) {
    runs.push({ text: ` (${ordinal(ref.edition)} ed.)` });
  }

  runs.push({ text: `. ${ref.publisher}.` });

  if (ref.doi) {
    runs.push({ text: ` https://doi.org/${ref.doi}` });
  }

  return runs;
}

function formatBookChapter(ref: BookChapterRef): Run[] {
  const runs: Run[] = [];

  runs.push(...formatAuthorList(ref));
  runs.push({ text: ` (${ref.year}). ` });
  runs.push({ text: toSentenceCase(ref.title) });
  runs.push({ text: `. In ` });

  const editors = ref.editor;
  if (editors.length === 1) {
    const ed = getAuthorName(editors[0]);
    runs.push({ text: `${ed} (Ed.), ` });
  } else {
    for (let i = 0; i < editors.length; i++) {
      const name = getAuthorName(editors[i]);
      if (i === editors.length - 1) {
        runs.push({ text: `& ${name} (Eds.), ` });
      } else if (i === 0) {
        runs.push({ text: name });
      } else {
        runs.push({ text: `, ${name}` });
      }
    }
  }

  runs.push({ text: ref.book_title, italic: true });

  if (ref.edition) {
    runs.push({ text: ` (${ordinal(ref.edition)} ed.)` });
  }

  runs.push({ text: ` (pp. ${ref.pages})` });
  runs.push({ text: `. ${ref.publisher}.` });

  if (ref.doi) {
    runs.push({ text: ` https://doi.org/${ref.doi}` });
  }

  return runs;
}

function formatWebPage(ref: WebPageRef): Run[] {
  const runs: Run[] = [];

  runs.push(...formatAuthorList(ref));
  runs.push({ text: ` (${ref.year}). ` });
  runs.push({ text: toSentenceCase(ref.title) });
  runs.push({ text: `. ` });

  if (ref.website) {
    runs.push({ text: ref.website, italic: true });
    runs.push({ text: `. ` });
  }

  if (ref.retrieval_date) {
    runs.push({ text: `Retrieved ${ref.retrieval_date}, from ` });
  }

  runs.push({ text: ref.url });

  return runs;
}

function formatConferencePresentation(ref: ConferencePresentationRef): Run[] {
  const runs: Run[] = [];

  runs.push(...formatAuthorList(ref));
  runs.push({ text: ` (${ref.year}). ` });
  runs.push({ text: toSentenceCase(ref.title) });
  runs.push({ text: `. ` });

  runs.push({ text: ref.conference });
  if (ref.location) {
    runs.push({ text: `, ${ref.location}` });
  }
  runs.push({ text: `. ` });

  if (ref.url) {
    runs.push({ text: ref.url });
  }

  return runs;
}

function formatDissertation(ref: DissertationRef): Run[] {
  const runs: Run[] = [];

  runs.push(...formatAuthorList(ref));
  runs.push({ text: ` (${ref.year}). ` });
  runs.push({ text: ref.title, italic: true });
  runs.push({ text: ` [Doctoral dissertation, ${ref.institution}]` });

  if (ref.database && ref.database_id) {
    runs.push({ text: `. ${ref.database}` });
    runs.push({ text: ` (${ref.database_id})` });
  }

  runs.push({ text: "." });

  if (ref.url) {
    runs.push({ text: ` ${ref.url}` });
  }

  return runs;
}

function formatTechnicalReport(ref: TechnicalReportRef): Run[] {
  const runs: Run[] = [];

  runs.push(...formatAuthorList(ref));
  runs.push({ text: ` (${ref.year}). ` });
  runs.push({ text: ref.title, italic: true });

  if (ref.report_number) {
    runs.push({ text: ` (Report No. ${ref.report_number})` });
  }

  runs.push({ text: `. ${ref.publisher}.` });

  if (ref.url) {
    runs.push({ text: ` ${ref.url}` });
  }

  return runs;
}

function toSentenceCase(title: string): string {
  // APA sentence case: capitalize first word, first word after colon, proper nouns
  // We only handle the first-word and colon rules; proper nouns must be capitalized by the user
  const result = title.charAt(0).toUpperCase() + title.slice(1).toLowerCase();

  // Capitalize first word after colon
  return result.replace(
    /: ([a-z])/g,
    (_match: string, letter: string) => `: ${letter.toUpperCase()}`,
  );
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function processBlockChildren(
  node: { children: RootContent[] },
  ctx: TransformContext,
): BodyElement[] {
  const elements: BodyElement[] = [];

  for (const child of node.children) {
    if (child.type === "paragraph") {
      const figure = tryBuildFigure(child, ctx);
      if (figure) {
        elements.push(figure);
        continue;
      }
      const runs = processInline(child, ctx);
      elements.push({ type: "paragraph", runs });
    } else if (child.type === "heading") {
      elements.push({
        type: "heading",
        level: mapHeadingLevel(child.depth),
        text: extractText(child),
      });
    } else if (child.type === "blockquote") {
      const children = processBlockChildren(child, ctx);
      elements.push({ type: "block_quote", children });
    } else if (child.type === "list") {
      const items = child.children.map((li: ListItem) => processBlockChildren(li, ctx));
      if (child.ordered) {
        elements.push({
          type: "ordered_list",
          start: child.start ?? 1,
          items,
        });
      } else {
        elements.push({ type: "bullet_list", items });
      }
    } else if (child.type === "thematicBreak") {
      elements.push({ type: "page_break" });
    } else if (child.type === "table") {
      elements.push(buildTableElement(child as MdastTable, ctx));
    } else if (child.type === "code") {
      elements.push({ type: "code_block", text: (child as Code).value });
    }
  }

  return elements;
}
