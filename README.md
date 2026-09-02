# markdown-apa7th-docx

Convert Markdown documents with YAML frontmatter into APA 7th edition formatted DOCX files.

> This project is created with AI assistance. All code have been reviewed by human.

## Install

```bash
npm install
npm run build
```

## Usage

```bash
npm run cli -- input.md output.docx
```

Or after installing globally:

```bash
md2apa input.md output.docx
```

### Input Format

Write your paper in Markdown with a YAML frontmatter header:

```markdown
---
title: "Effects of Sleep Deprivation on Cognitive Performance"
author: "Jane Doe"
affiliation: "University of California, Berkeley"
course: "PSY 301"
instructor: "Dr. Robert Williams"
date: "May 3, 2026"
running_head: "SLEEP DEPRIVATION AND COGNITION"
paper_type: student
abstract: |
  This study examined the effects of sleep deprivation...
keywords: [sleep deprivation, cognitive performance, attention]
references:
  smith2023:
    type: journal_article
    author: [Smith, J., Jones, A. R.]
    year: 2023
    title: Effects of sleep deprivation on cognitive performance
    journal: Journal of Sleep Research
    volume: 45
    issue: 3
    pages: 123-145
    doi: 10.1234/jsr.2023.045
---

## Introduction

Sleep deprivation affects cognitive performance @smith2023.

Previous research [@smith2023; @jones2024] has demonstrated...
```

### Citations

| Syntax | Meaning |
|--------|---------|
| `@key` | Narrative citation |
| `[@key]` | Parenthetical citation |
| `[@key1; @key2]` | Multiple parenthetical citations |
| `@key[p. 45]` | Narrative with locator |
| `[@key p. 45]` | Parenthetical with locator |
| `[@key, p. 45]` | Parenthetical with locator (pandoc style) |
| `[@key1; p. 45]` | Locator continuing the previous key |

### Reference Types

`journal_article`, `book`, `edited_book`, `book_chapter`, `web_page`, `conference_presentation`, `dissertation`, `technical_report`

### Tables

GFM pipe tables are rendered as APA tables (bold "Table N" label, italic title, horizontal borders only). Add an italic caption with a `: ...` line before or after the table, and a note with a `Note: ...` line (the note may directly follow the caption line):

```markdown
Table 1 summarizes the results.

: Descriptive statistics by condition

| Measure | Deprived | Control |
| ------- | -------- | ------- |
| Attention | 62.4 | 96.1 |

Note: Scores are means across 60 participants.
```

Column alignment markers in the delimiter row (`:---`, `:---:`, `---:`) set body-cell alignment; the header row stays centered per APA.

### Figures

An image alone in a paragraph becomes an APA figure (bold "Figure N" label, italic caption, embedded image). Local images are resolved relative to the input file; PNG, JPEG, GIF, and BMP are supported. Remote-URL images cannot be embedded — the figure keeps its label/caption/note around a `[Image: ...]` text placeholder and the CLI prints a warning:

```markdown
![Mean scores by condition](figures/scores.png)

: Mean scores by experimental condition
```

### Footnotes

GFM footnotes become real Word footnotes at the bottom of the page:

```markdown
Sleep deprivation impaired attention.[^1]

[^1]: The deprivation period began at 08:00.
```

### Other Markdown

- Headings map 1:1 to APA heading levels 1–5; levels 4–5 are run-in (merged into the following paragraph, APA 2.27)
- `---` creates a page break
- `> blockquote` renders as an indented APA block quote; nested quotes and lists inside quotes are supported
- Bullet and numbered lists: bullet/numeral replaces the 0.5" first-line indent, wrapped lines flush to the margin, nested levels +0.25"
- ```` ``` ```` code fences render in Courier New, 10pt
- `~~strikethrough~~`, `**bold**`, `*italic*`, inline code (Courier New 10pt), and hard line breaks are supported
- YAML author lists must quote names containing commas: `author: ["Smith, J."]` — unquoted `[Smith, J.]` splits into two authors (a validation warning catches this)

### Paper Types

Set `paper_type` to `student` (default) or `professional` in frontmatter. Student papers include course, instructor, and date; professional papers include a running head.

## Development

```bash
npm run build          # Compile TypeScript
npm run lint           # Type-check + ESLint
npm run format         # Format with Prettier
npm run format:check   # Check formatting
npm run test           # Run tests
```
