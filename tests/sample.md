---
title: "Effects of Sleep Deprivation on Cognitive Performance"
author: "Jane Doe"
affiliation: "University of California, Berkeley"
course: "PSY 301: Cognitive Psychology"
instructor: "Dr. Robert Williams"
date: "May 3, 2026"
running_head: "SLEEP DEPRIVATION AND COGNITION"
paper_type: "student"
abstract: |
  This study examined the effects of 24-hour sleep deprivation on attention, working memory, and decision-making in 120 undergraduate students. Results indicated significant impairments across all cognitive domains, supporting the hypothesis that even brief periods of sleep loss produce measurable cognitive decline.
keywords: [sleep deprivation, cognitive performance, attention, working memory]
references:
  smith2023:
    type: journal_article
    author: ["Smith, J.", "Jones, A. R.", "Lee, C."]
    year: 2023
    title: Effects of sleep deprivation on cognitive performance
    journal: Journal of Sleep Research
    volume: 45
    issue: 3
    pages: 123-145
    doi: 10.1234/jsr.2023.045
  jones2024:
    type: book
    author: ["Jones, A. R."]
    year: 2024
    title: The science of sleep and cognition
    publisher: Academic Press
  brown2022:
    type: journal_article
    author: ["Brown, M.", "Davis, K. L."]
    year: 2022
    title: Decision-making under fatigue
    journal: Cognitive Psychology Reports
    volume: 12
    pages: 78-95
    doi: 10.5678/cpr.2022.012
  williams2021:
    type: web_page
    author: ["Williams, T."]
    year: 2021
    title: Sleep deprivation screening tools
    website: National Sleep Foundation
    url: https://www.sleepfoundation.org/screening-tools
  apa2020:
    type: book
    author: [{ organization: "American Psychological Association" }]
    year: 2020
    title: Publication manual of the American Psychological Association
    edition: 7
    publisher: American Psychological Association
---

Sleep is essential for cognitive functioning (@smith2023). As demonstrated by @jones2024, even partial sleep deprivation measurably impairs decision-making ability. Multiple studies have replicated these findings [@smith2023; @brown2022].

# Method

## Participants

A total of 120 undergraduate students were recruited from the university participant pool. Screening criteria followed @williams2021[Table 2]. All participants reported normal sleep patterns prior to the study.

## Procedure

Participants were randomly assigned to either a sleep-deprived condition (24 hours awake) or a control condition (normal sleep). Cognitive assessments were administered the following morning, measuring attention, working memory, and decision-making.

> This study employed a between-subjects design to minimize carryover effects from sleep deprivation, ensuring that cognitive performance measures were independent across conditions.

---

# Results

Performance differed significantly between groups [@smith2023; @brown2022]. The sleep-deprived group showed a 35% reduction in attention scores and a 28% decline in working memory capacity.[^method-note]

Table 1 summarizes the descriptive statistics for both groups.

: Descriptive statistics by experimental condition

| Measure | Sleep-deprived | Control |
| ------- | -------------- | ------- |
| Attention | 62.4 | 96.1 |
| Working memory | 11.2 | 15.6 |
| Decision accuracy | 0.71 | 0.89 |

Note: Scores are means across 60 participants per condition.

The mean attention scores for both conditions are shown in the figure below.

![Mean attention scores by condition](fixtures/figure.png)

: Mean attention scores by experimental condition

The analysis pipeline used for scoring is reproduced below.

```
import pandas as pd
scores = pd.read_csv("scores.csv")
print(scores.groupby("condition").mean())
```

The ~~preliminary~~ final analyses confirmed all three hypotheses. Study materials included the following:

- Attention battery (three subtests)
- Working memory span tasks
  - Digit span forward
  - Digit span backward
    - Complex span with arithmetic loading
- Decision-making scenarios

# Discussion

These findings align with prior work on sleep and cognition (@smith2023; @jones2024). The observed impairments in attention and working memory are consistent with the guidelines outlined by @apa2020.

[^method-note]: The 24-hour deprivation period began at 08:00 on the day of testing, following @jones2024. Participants remained in the laboratory throughout.
