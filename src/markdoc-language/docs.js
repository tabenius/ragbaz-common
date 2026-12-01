// Editor documentation for every dialect tag and notation plugin. Kept beside
// the renderer registries (which are hashed into frozen outputs) rather than
// inside them; tests/markdoc-language-docs.test.mjs fails when a registered tag
// or plugin lacks an entry, or when an example does not validate cleanly.
// `docs` is a short plain-text page: paragraphs separated by blank lines;
// lines starting with two spaces are shown as code.

export const TAG_DOCS = Object.freeze({
  callout: {
    summary: 'A highlighted aside: a note, warning or tip set apart from the text.',
    docs: 'Renders as <aside>. Use for remarks a reader may skip without losing the argument.\n\nAttributes: kind (for example note, warning, tip) and an optional title.',
    examples: [{ title: 'Note', source: '{% callout kind="note" title="Before you start" %}\nThe example uses synthetic data.\n{% /callout %}\n' }],
  },
  aside: {
    summary: 'A side remark, rendered as <aside>.',
    docs: 'Like callout, without a kind. Keep it short; long digressions belong in their own section.\n\nAttribute: optional title.',
    examples: [{ title: 'Aside', source: '{% aside title="A digression" %}\nThis paragraph can be skipped.\n{% /aside %}\n' }],
  },
  source: {
    summary: 'An inline reference to a source, by id.',
    docs: 'Self-closing. Place it right after the claim it supports; the reader resolves ref against the document sources.\n\nAttribute: ref (required in practice).',
    examples: [{ title: 'Inline source', source: 'Tides follow the moon {% source ref="newton-1687" /%}.\n' }],
  },
  figure: {
    summary: 'A figure with a title, rendered as <figure>.',
    docs: 'Wrap an image, table or notation block to give it a title that readers and the outline can refer to.\n\nAttribute: optional title.',
    examples: [{ title: 'Figure', source: '{% figure title="Opening position" %}\n\n```chess\n@caption Start\n```\n\n{% /figure %}\n' }],
  },
  example: {
    summary: 'A worked example in a plan, rendered as <section>.',
    docs: 'Plan dialect. Shows a concrete case of the surrounding rule or decision.\n\nAttribute: optional title.',
    examples: [{ title: 'Example', source: '{% example title="A small pilot" %}\nTen pieces, one reader, one week.\n{% /example %}\n' }],
  },
  milestone: {
    summary: 'A plan milestone with a status, rendered as <section>.',
    docs: 'Plan dialect. One deliverable that can be checked.\n\nAttributes: title and status (for example planned, active, done).',
    examples: [{ title: 'Milestone', source: '{% milestone title="M1 core" status="done" %}\nSchema, analysis and completion with tests.\n{% /milestone %}\n' }],
  },
  decision: {
    summary: 'A recorded decision with its status, rendered as <section>.',
    docs: 'Plan dialect. State what was decided and why; keep superseded decisions with status superseded.\n\nAttributes: title and status.',
    examples: [{ title: 'Decision', source: '{% decision title="Editor" status="accepted" %}\nCodeMirror first; other editors reuse the same core.\n{% /decision %}\n' }],
  },
  lab: {
    summary: "A host-installed interactive laboratory with static explanatory fallback.",
    docs: "Labs dialect (labs@1). The authored document names an installed adapter, not a script or URL. The renderer must receive a host-owned allowlist for the reference. Missing adapters are refused; the prose remains available. Interactive state is not a runtime observation.\n\nAttributes: ref (required), title (optional).",
    examples: [{ title: 'Interactive lab', source: "{% lab ref=\"cas\" title=\"Chunk experiment\" %}\nCompare repeated content in two versions.\n{% /lab %}\n" }],
  },
  model: {
    summary: 'A reference to a model, rendered as a <section> placeholder.',
    docs: 'Models dialect. Self-closing; the host resolves ref to a model it trusts.\n\nAttribute: ref.',
    examples: [{ title: 'Model', source: '{% model ref="pricing-v1" /%}\n' }],
  },
  view: {
    summary: 'A reference to a view of a model, rendered as a <section> placeholder.',
    docs: 'Models dialect. Self-closing; the host resolves ref to a view it trusts.\n\nAttribute: ref.',
    examples: [{ title: 'View', source: '{% view ref="pricing-v1/summary" /%}\n' }],
  },
});

export const NOTATION_DOCS = Object.freeze({
  chess: {
    summary: 'Chess diagrams (FEN) and validated games (PGN) in figurine notation.',
    docs: 'Fence chess for a position, pgn for a game. Every move is replayed; the first illegal move stops validation visibly.\n\nAttribute lines (before the body): @fen, @flip, @highlight, @caption for chess; @fen, @final, @caption for pgn. Inline: `san: Nf3`.',
    examples: [
      { title: 'Game', source: '```pgn\n@caption A short game\n1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 *\n```\n' },
      { title: 'Position', source: '```chess\n@fen rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1\n@caption After 1. e4\n```\n' },
    ],
  },
  chem: {
    summary: 'Chemical formulas and equations.',
    docs: 'One equation or formula per line. Counts as digits, charges as ^2+, hydrate dot as *, arrows -> and <=>, conditions ->[Δ].\n\nAttribute line: @caption. Inline: `chem: H2SO4`.',
    examples: [{ title: 'Equation', source: '```chem\n@caption Combustion of methane\nCH4 + 2O2 -> CO2 + 2H2O\n```\n' }],
  },
  chords: {
    summary: 'Guitar chord diagrams.',
    docs: 'One chord per line: name, frets (x for muted), optional fingering. Use the comma form for frets above 9.\n\nAttribute lines: @strings, @caption.',
    examples: [{ title: 'Chords', source: '```chords\n@caption Two open chords\nAm x02210 x02310\nC x32010\n```\n' }],
  },
  drums: {
    summary: 'Drum grooves as a step grid, with optional playback.',
    docs: 'One instrument per line: name, then bars of steps between |. Strokes: x hit, X accent, g ghost, o open, f flam, - rest.\n\nAttribute lines: @bpm, @resolution, @signature, @caption.',
    examples: [{ title: 'Groove', source: '```drums\n@bpm 96\n@caption Basic rock beat\nHH | x-x-x-x-x-x-x-x- |\nSD | ----x-------x--- |\nBD | x-------x-x----- |\n```\n' }],
  },
  staff: {
    summary: 'A single melodic line on a staff.',
    docs: 'Notes as letter, accidental and octave with an optional duration (C4, F#4:8, Bb3:2.); r for rests; | bar lines, || final bar. No beams, ties or key signatures.\n\nAttribute lines: @clef, @time, @caption.',
    examples: [{ title: 'Melody', source: '```staff\n@clef treble\n@time 4/4\n@caption Opening\nC4 D4 E4 F4 | G4:2 G4:2 ||\n```\n' }],
  },
  graph: {
    summary: 'Small labelled relationship graphs.',
    docs: 'One edge per line: A -> B, A <-> B or A -- B, with an optional : label. Up to 40 nodes; use the cytoscape visualization profile for data graphs.\n\nAttribute line: @caption.',
    examples: [{ title: 'Graph', source: '```graph\n@caption Who reads what\nAuthor -> Draft : writes\nDraft -> Reader : shared with\nReader -- Author\n```\n' }],
  },
  subtitles: {
    summary: 'Timed subtitles (SRT or WebVTT) as a checked table.',
    docs: 'Fence srt, vtt or subtitles. Overlaps and reading speed above the limit are flagged; only <i>, <b> and <u> survive in cue text.\n\nAttribute lines: @max-cps, @caption.',
    examples: [{ title: 'Cues', source: '```srt\n@caption Two cues\n1\n00:00:01,000 --> 00:00:03,000\nHello there.\n\n2\n00:00:03,500 --> 00:00:06,000\nWelcome to the piece.\n```\n' }],
  },
  comic: {
    summary: 'Comic panels as text: scenes, captions, dialogue and thoughts.',
    docs: 'Lines: > caption, [scene], Name: line, Name: (thought); --- between panels. Text only.\n\nAttribute lines: @columns, @caption.',
    examples: [{ title: 'Two panels', source: '```comic\n@caption A short exchange\n[A kitchen at dawn]\nAda: Is the draft ready?\n---\nBo: (Almost.)\n> Later that morning\n```\n' }],
  },
});
