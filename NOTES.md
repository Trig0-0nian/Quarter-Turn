# Notes & Proofs

The same content, with live figures, is in the app under *Notes & Proofs*.

## 1. What a table can feel

Floor heights under the feet, going round: `hA hB hC hD`. Three feet always touch. The fourth touches only if both diagonals have the same height in the middle. So a table reports one signed number:

```
w = (hA + hC) − (hB + hD)
```

`w > 0`: it pivots on A–C, and B or D is `w` in the air. `w < 0`: it pivots on B–D.
Slopes give `w = 0`. Round bowls give `w = 0`. Only a saddle is felt.

## 2. Why a quarter turn is enough

Turn a square table by 90° about its centre. Each foot lands where the next one stood, so

```
f(θ + 90°) = −f(θ)
```

On a floor without steps `f` is continuous, goes from `w` to `−w`, and must cross zero.

For a rectangle, let `G(θ)` be the height sum at two opposite points of the circle through the feet, and `β` the angle between the diagonals. `f(θ) = G(θ) − G(θ + β)`. `G` repeats every half turn, so both terms have the same mean over a half turn, `f` has mean zero, and a continuous function with mean zero has a zero.

This treats the feet as points on a circle seen from above, which is accurate for small slopes. The full theorem, for tables with legs of any length on ground no steeper than arctan(1/√2), about 35°, is in Baritompa, Löwen, Polster and Ross (2005).

## 3. From a swing to a gap

With feet `W` by `D`, a loose foot is `d = W·D / √(W² + D²)` from the pivot diagonal. A full swing of `Φ` lifts it by `gap = Φ·d`.

1. Average the quiet samples and subtract them.
2. Find the axis shared by all swings.
3. Integrate the rate from the middle of one rest to the middle of the next. Bounces cancel.
4. Average up-swings and down-swings separately, then together. A leftover offset has opposite effects and drops out.
5. The axis gives the pivot diagonal. The last swing gives the leg that is up.

Browsers have disagreed about the order of alpha, beta and gamma. A table cannot spin while it rocks, so the quiet channel is the vertical one.

## 4. Why not the tilt

The W3C specification limits pages to steps of 0.1 m/s² and 0.1 °/s. One step of acceleration is 0.58° of tilt. A 2 mm gap on a café table is a swing of 0.27°. A rocking table turns at several degrees a second, so the same rounding hardly touches the rate.

`npm run bench`, 1,200 simulated floors per table, seed 2026:

| Table | Swing method, median and 95% | Tilt method, median and 95% | Right diagonal |
| --- | --- | --- | --- |
| Café | 0.08 mm, 0.31 mm | 0.37 mm, 1.10 mm | 100% |
| Bistro | 0.06 mm, 0.21 mm | 0.25 mm, 0.77 mm | 100% |
| Dining | 0.10 mm, 0.41 mm | 0.55 mm, 1.60 mm | 100% |
| Washing machine | 0.07 mm, 0.24 mm | 0.30 mm, 0.89 mm | 100% |

## 5. Learning the floor

The floor is a Gaussian process with two squared-exponential layers (4.6 mm at 0.95 m, 1.0 mm at 0.38 m). A reading `hA − hB + hC − hD` is linear in the heights, so it conditions the process exactly. Two readings share sixteen kernel terms with signs. The overall roughness is re-estimated from the readings by empirical Bayes.

The next turn maximises the chance of a gap under 0.3 mm, with small costs for leftover and for long turns. Share of café tables that stand after 1 to 5 turns, with hands that are off by about 1° and 8 mm:

| Floor | 1 | 2 | 3 | 4 | 5 |
| --- | --- | --- | --- | --- | --- |
| Street terrace | 5% | 73% | 93% | 97% | 98% |
| Poured slab | 14% | 76% | 97% | 100% | 100% |
| Cellar with a drain | 21% | 84% | 99% | 100% | 100% |
| Garden lawn | 3% | 52% | 74% | 84% | 89% |
| Old floorboards | 9% | 45% | 55% | 68% | 76% |
| Loose tiles | 9% | 40% | 50% | 57% | 63% |

The last two have steps, where the theorem does not hold. Filling the gap is the better fix there.

## 6. The rocking

```
s'' = (m g H / I) s − c s' + τ / I
```

An upside-down pendulum between two stops, restitution 0.28, step 0.25 ms. Water in the glass: `ω² = g k tanh(k h)`, `k = 1.8412 / R`.

## 7. The newer tools

**Sculpt.** On a floor without steps `f(θ + 90°) = −f(θ)`, so still spots repeat every 90° and the nearest one, looking both ways, is at most 45° off. 900 random hand-made floors: none without a still spot, furthest turn 44.99°. A cut lets `f` jump over zero. One random cut on a hilly floor beats the table 30% of the time.

**Level.** Two readings with the phone turned end for end: `r1 = s + e`, `r2 = −s + e`, so `s = (r1 − r2) / 2`. Simulated washing machines, own error 0.3° on each axis, angles rounded to 0.1°:

| | Feet apart, median | 95% |
| --- | --- | --- |
| Before | 3.10 mm | |
| One reading | 3.68 mm | |
| Two readings | 0.25 mm | 0.48 mm |

**Shake.** Welch spectrum of the acceleration, divided by `2πf`, summed to a speed in mm/s. A firm machine beats once a turn: spin speed within 0.2 turns a minute (median). A machine with a foot in the air is a driven inverted pendulum and often beats at a half or a third of the drum. The tool shows the strongest beat and does not call it the spin.

**Bank cards.** ISO/IEC 7810 gives 0.76 ± 0.08 mm. With k cards under one leg, `w = w0 + a · 0.76 k`. Four readings with the simulated phone: typical miss 0.15 mm, 95% under 0.28 mm.

**Busy hour.** Each elbow is 35 to 120 N near the edge for 0.25 to 0.9 s, run through the rocking equation and the slosh equation of a cup filled to 6 mm from the rim. Same guests before and after.

**Foot pads.** A disc as thick as the gap, rounded to 0.2 mm layers, with a 2.2 mm rim. Each part of the STL is a closed surface; a unit test counts the edges.

**By hand.** No sensor and no numbers. Mark the loose corner and after each turn answer: the marked corner moves (same sign of `w`), its neighbour moves (other sign), or neither. Turn 30° at a time until the sign changes, then halve. Truthful answers, floors without steps: square table, 393 of 393 stood, median 4 looks, worst 7. Long table, 409 floors: 98.5% stood, the rest ended within 1° of the spot, worst 8 looks.

**Drinks.** Each vessel has its own first slosh mode, `ω² = g k tanh(k h)`, `k = 1.8412 / R`, from its radius and depth.

## 8. What testing changed

1. **Tilt was dropped.** See the table in section 4.
2. **Slow starts were thrown away.** Every gap came out about 6% small. Swings are now cut in the middle of each rest.
3. **The top of a bounce looked like a rest.** A rest now has to outlast a bounce.
4. **The ± was too confident.** The truth was inside it 62% of the time. Adding the error of the unseen knock between two samples brought that to about 90%.
5. **The planner got stuck** on angles that were decent but not still: 82% of tables on terraces ended up standing. Going for the best chance instead: 99% in the same test.
6. **Slow screens gave wrong readings.** At 20 frames a second a 5.0 mm gap read as 6.0. The physics now takes its own steps.
7. **The room planner was too shy.** After three rounds 54% of the corner café still rocked. Letting it ask questions: 28%.
8. **It could answer "stay"** on a table that rocks. A unit test caught it.
9. **The first level made things worse.** One reading left the feet 3.7 mm apart where they had started 3.1 mm apart. Turning the phone end for end: 0.25 mm.
10. **The shake meter read a third of the spin speed.** Not a mistake in the code: a loose foot really does beat at a third. The label was wrong, not the number.
11. **Undo counted as a try in Sculpt.** Nobody could keep an honest score.
12. **The search could rock for ever** with a gap close to 0.3 mm. A browser test hung on it. It now adds each rocking to the last and decides after three. In 300 searches all of them end, 97% of them on a gap under 0.3 mm.

13. **Words sat on words on a real phone.** The heading on Sculpt ran into the reading. Tests had only looked for sideways scrolling; one now measures the words on five screen sizes.
14. **The covered floor could be heard.** In Blind turn a chime played when the table happened to stand. Only a rocking that was asked for is heard now.
15. **A run of days never ended.** "Days in a row" kept counting after a missed day.
16. **A tablet held sideways hid the headline.** At 1024 wide the switches over the picture sat on the words. They now stand in a column there, and a test checks four such sizes.

Items 5 and 7 were measured with exact turns and slides. The tables above add clumsy hands.

## 9. Limits

- All numbers are from simulated floors and a simulated phone. Phone, Check does it with bank cards on a real one.
- Steps break the promise. The app says so and offers to fill the gap.
- Loose joints and soft tops look like a gap.
- The table is assumed to turn on the spot. Drift costs little on smooth floors and a lot on lawns.
- A table that stands is not always level. Use Level for that.
- Not for ladders, scaffolds or anything people stand on.

## References

- B. Baritompa, R. Löwen, B. Polster, M. Ross, *Mathematical table turning revisited*, 2005, arXiv:math/0511490
- R. Fenn, *The table theorem*, Bull. London Math. Soc. 2, 1970
- A. Gournay, *Balancing non-rectangular tables*, 2020, arXiv:2004.09260
- W3C, *Device Orientation and Motion*, https://www.w3.org/TR/orientation-event/
- G. W. Housner, *The behavior of inverted pendulum structures during earthquakes*, Bull. Seism. Soc. Am. 53, 1963
- C. E. Rasmussen, C. K. I. Williams, *Gaussian Processes for Machine Learning*, MIT Press, 2006
- ISO/IEC 7810, *Identification cards, physical characteristics*
- P. D. Welch, *The use of fast Fourier transform for the estimation of power spectra*, IEEE Trans. Audio Electroacoust. 15, 1967
- Coin thickness: US Mint, European Central Bank, Royal Mint
