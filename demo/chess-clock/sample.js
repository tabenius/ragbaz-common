// Sample markdoc-ragbaz document exercising every notation plugin.
export const SAMPLE = `# Notation sampler

Everything here is plain text. Inline marks work too: water is \`chem: H2O\`
and the knight's jump is \`san: Nf3\`.

## Chess

A diagram from a move list; the last move is highlighted.

\`\`\`chess
@caption Sicilian Najdorf, after 5…a6.
e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6
\`\`\`

A whole game, validated move by move. A comment holding only \`#\` places a diagram.

\`\`\`pgn
[Event "Paris opera house"]
[Date "1858"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[Result "1-0"]
1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7
8. Nc3 c6 9. Bg5 b5 10. Nxb5 $1 {Two pawns and the initiative for a knight.} cxb5
11. Bxb5+ Nbd7 12. O-O-O Rd8 {#} 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7
16. Qb8+ $3 Nxb8 17. Rd8# 1-0
\`\`\`

## Chemistry

\`\`\`chem
2H2 + O2 -> 2H2O
N2 + 3H2 <=> 2NH3
CaCO3 ->[Δ] CaO + CO2
Fe^3+ + 3OH^- -> Fe(OH)3(s)
CuSO4*5H2O
\`\`\`

## Guitar chords

\`\`\`chords
Am x02210 x02310
C x32010 x32010
G 320003 210003
F 133211 134211
Bm7 x24232 x13121
\`\`\`

## Drum beat

\`\`\`drums
@bpm 96
@caption Straight eighths with a ghosted snare pickup.
HH | x-x-x-x-x-x-o-x- |
SD | ----X-------X--g |
BD | X-----X-X-----X- |
\`\`\`

## Melody

\`\`\`staff
@time 4/4
C4 D4 E4 F4 | G4:2 G4:2 | A4 A4 A4 A4 | G4:1 ||
\`\`\`

## Graph

\`\`\`graph
Agent A -> Clock : move
Agent B -> Clock : move
Clock -> Scoresheet : record
Scoresheet -> Typesetter : pgn fence
Clock <-> Bridge
\`\`\`

## Subtitles

\`\`\`srt
1
00:00:00,800 --> 00:00:02,600
The clock is running.

2
00:00:02,900 --> 00:00:05,200
<i>Agent B</i> thinks for two seconds…

3
00:00:05,400 --> 00:00:06,800
…and presses.
\`\`\`

## Comic

\`\`\`comic
> 23:14, the server room.
Agent A: e4. Your move.
Agent B: (Again with e4.)
---
[The clock ticks. A fan hums.]
Agent B: c5.
Agent A: Sicilian. Bold.
---
> Forty moves later.
Arbiter: Seal it.
\`\`\`
`;
