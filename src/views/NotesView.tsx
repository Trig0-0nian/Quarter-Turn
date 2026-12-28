import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Floor } from '../core/floor';
import { TABLES } from '../core/table';
import { stillSpots, wobble } from '../core/wobble';
import { degrees } from '../core/units';
import { createRng } from '../core/rng';
import { BROWSER_PHONE, PhoneSensor, recordRocking } from '../core/phone';
import { href, useLocation } from '../state/router';
import { useMedia } from '../state/useSim';
import { Eq, In } from '../ui/MathML';
import { Range } from '../ui/kit';

const PARTS: readonly { id: string; title: string }[] = [
  { id: 'feel', title: 'What a table can feel' },
  { id: 'turn', title: 'Why a quarter turn is enough' },
  { id: 'hand', title: 'The same proof, done by hand' },
  { id: 'gauge', title: 'From a swing to a gap' },
  { id: 'blur', title: 'Why not just use the tilt' },
  { id: 'learn', title: 'Learning the floor' },
  { id: 'rock', title: 'The rocking itself' },
  { id: 'fill', title: 'What to put under the leg' },
  { id: 'sculpt', title: 'How to beat the table' },
  { id: 'level', title: 'Level, with a crooked phone' },
  { id: 'shake', title: 'Why a loose foot beats slowly' },
  { id: 'cards', title: 'Testing a phone with bank cards' },
  { id: 'hour', title: 'The busy hour' },
  { id: 'changed', title: 'What testing changed' },
  { id: 'limits', title: 'Limits' },
  { id: 'source', title: 'Source and credits' },
  { id: 'refs', title: 'References' },
];

export default function NotesView() {
  const loc = useLocation();
  // On a narrow screen the list folds away under the title, so the page starts with its name.
  const narrow = useMedia('(max-width: 1020px)');
  useEffect(() => {
    if (!loc.section) return;
    const id = window.setTimeout(() => document.getElementById(`n-${loc.section}`)?.scrollIntoView({ block: 'start' }), 60);
    return () => window.clearTimeout(id);
  }, [loc.section, loc.raw]);

  const toc = (
      <nav className="toc" aria-label="On this page">
        <ol>
          {PARTS.map((p) => (
            <li key={p.id}>
              <a href={href('notes', undefined, p.id)} aria-current={loc.section === p.id ? 'true' : undefined}>
                {p.title}
              </a>
            </li>
          ))}
        </ol>
        <a href={href('bench')}>Open the bench test</a>
      </nav>
  );

  return (
    <div className="notes">
      {narrow ? null : toc}
      <article className="page prose">
        <header className="page-head">
          <h1>Notes &amp; Proofs</h1>
          <p>How Quarter Turn gets from a knock on a table to a number of millimetres, and where it can go wrong.</p>
        </header>
        {narrow ? (
          <details className="toc-fold">
            <summary>On this page</summary>
            {toc}
          </details>
        ) : null}

        <Part id="feel">
          <p>
            Call the floor heights under the four feet <In>{'h_A'}</In> to <In>{'h_D'}</In>, going round. Three feet always touch. A fourth can only touch if the two diagonals meet at the same height in the middle. So everything a table can say about a floor is one signed number:
          </p>
          <Eq say="w equals h A plus h C minus h B minus h D">{'w = ( h_A + h_C ) − ( h_B + h_D )'}</Eq>
          <p>
            If <In>{'w'}</In> is positive, the table pivots on A and C, and B or D is in the air by exactly <In>{'w'}</In>. If it is negative, it pivots on B and D. The size is the gap. The sign is which pair of legs to look at.
          </p>
          <p>
            Put a slope into that formula and it gives zero. Put a round bowl in and it gives zero again. The only smooth shape that survives is a saddle: up along one diagonal, down along the other. Try it.
          </p>
          <FeelFigure />
        </Part>

        <Part id="turn">
          <p>
            Turn a square table by 90° on the spot. Each foot lands where the next one stood, so A and C trade places with B and D, and <In>{'w'}</In> changes sign:
          </p>
          <Eq say="f of theta plus 90 degrees equals minus f of theta">{'f ( θ + 90° ) = − f ( θ )'}</Eq>
          <p>
            If the floor has no steps, <In>{'f'}</In> changes smoothly from <In>{'w'}</In> to <In>{'− w'}</In>, so it has to pass through zero on the way. At that angle all four feet touch. The table may slope there. It will not rock.
          </p>
          <TurnFigure />
          <p>
            For a longer table the same turn does not swap the feet. Write <In>{'G ( θ )'}</In> for the height sum at two opposite points of the circle through the feet, and <In>{'β'}</In> for the angle between the diagonals. Then <In>{'f ( θ ) = G ( θ ) − G ( θ + β )'}</In>. Both terms have the same average over a half turn, so <In>{'f'}</In> averages to zero there, and a smooth function that averages to zero has to cross it. Hence half a turn for any rectangle.
          </p>
          <p>
            This treats the feet as points on a circle seen from above, which is accurate for the small slopes of real floors. Baritompa, Löwen, Polster and Ross proved the full version, for tables of any height, on ground that never rises more steeply than about 35°.
          </p>
        </Part>

        <Part id="hand">
          <p>
            The proof needs only the sign of <In>{'w'}</In>, and a hand can feel a sign. Mark the loose corner. After a turn, either the marked corner still moves, which is the same sign, or its neighbour moves, which is the other sign, or nothing moves. Turn 30° at a time until the neighbour takes over. A still spot now lies between the last two angles, so turn to the middle and ask again. Each answer halves what is left.
          </p>
          <p>
            With truthful answers on 393 simulated floors without steps, a square table stood every time, after four looks in the middle case and seven at most. A long table, on 409 floors, stood 98.5% of the time after at most eight looks, and ended within a degree of the spot the rest of the time.
          </p>
        </Part>

        <Part id="gauge">
          <p>
            Rock the table and it swings between two stops. With <In>{'d'}</In> the distance from a loose foot to the diagonal it pivots on, a swing of angle <In>{'Φ'}</In> lifts that foot by
          </p>
          <Eq say="gap equals phi times d, with d equal to W times D over the square root of W squared plus D squared">{'"gap" = Φ d ,   d = frac(W D;sqrt(W^2 + D^2))'}</Eq>
          <p>
            For a café table with feet 60 cm apart, <In>{'d'}</In> is 42 cm, and a 2 mm gap is a swing of 0.27°. The phone reports how fast it turns, sixty times a second. Adding that up from one rest to the next gives <In>{'Φ'}</In>. Bounces cancel, because after a bounce the table returns to the same stop.
          </p>
          <p>
            The rate has a small constant error. It makes each up-swing look bigger and each down-swing smaller, by the same amount. Averaging the two kinds separately and then together removes it. The direction of the swing gives the pivot diagonal, and the direction of the last swing says which of the two loose feet is up at the end.
          </p>
        </Part>

        <Part id="blur">
          <p>
            The first idea was simpler: read the tilt with the table resting on one side, read it on the other, and subtract. On paper that is enough. In a browser it is not. To stop sites from recognising a phone by tiny sensor faults, the W3C specification limits what pages may see: 0.1 m/s² for acceleration and 0.1° a second for rotation. One step of 0.1 m/s² is 0.58° of tilt, twice the whole swing of a 2 mm gap.
          </p>
          <BlurFigure />
          <p>
            The same rounding does little harm to a swing, because a rocking table turns at several degrees a second. The faster you rock, the less the rounding matters. You can compare both methods on the <a href={href('bench')}>bench test</a>.
          </p>
        </Part>

        <Part id="learn">
          <p>
            One reading says nothing about other angles. Two or three say a lot, because floors are smooth. The app treats the unknown floor as a random surface whose heights at two points are more alike the closer they are:
          </p>
          <Eq say="k of p and q equals the sum over layers i of sigma i squared times e to the minus distance squared over two l i squared">{'k ( p , q ) = "Σ"_i σ_i^2 e^{− | p − q |^2 / 2 ℓ_i^2}'}</Eq>
          <p>
            That is a Gaussian process with two layers: 4.6 mm at 95 cm for the big bends, and 1.0 mm at 38 cm for the small ones. A reading is <In>{'h_A − h_B + h_C − h_D'}</In>, a plain sum of heights, so it fits the method exactly. The covariance of two readings is sixteen of those terms with signs. Solving one small set of equations gives, for any position and angle, the expected gap and how sure that is. The overall roughness is re-estimated from the readings each time.
          </p>
          <p>
            The next turn is the angle with the best chance of a gap under 0.3 mm, with a mild preference for small leftovers and short turns. The first turn is really a question to the floor. The second is usually the answer.
          </p>
          <p>
            In a room, all tables share one floor, so each reading also says something about the tables around it. The planner is given only the readings. The view called “Check against the floor” is there so you can judge it.
          </p>
        </Part>

        <Part id="rock">
          <p>
            A table balanced on two feet is a pendulum standing on its head, with a stop on each side. With <In>{'s'}</In> for the slope across the pivot, <In>{'H'}</In> for the height of the centre of mass and <In>{'I'}</In> for the inertia about the pivot:
          </p>
          <Eq say="s double dot equals m g H over I times s, minus c s dot, plus torque over I">{'ddot(s) = frac(m g H;I) s − c dot(s) + frac(τ;I)'}</Eq>
          <p>
            The plus sign in front of the first term is why the table falls to one side instead of floating in between. At each stop the speed is cut to 28% and turned round, which gives the double knock you hear. The equation runs in steps of a quarter of a millisecond, whatever the speed of the screen.
          </p>
          <p>
            The water follows the first sideways mode of a round glass, <In>{'ω^2 = g k "tanh" ( k h )'}</In> with <In>{'k = 1.84 / R'}</In>. For a drinking glass that is about 3.8 swings a second.
          </p>
        </Part>

        <Part id="fill">
          <p>
            The stack is found by trying every combination of up to four things from the chosen pocket, with or without one folded sheet of paper. The score is the distance to the gap, plus a little for each extra piece, and stacks that are too thin cost slightly more than stacks that are too thick.
          </p>
          <p>
            Coins use the thickness published by the US Mint, the European Central Bank and the Royal Mint. A bank card is 0.76 mm by standard. Ordinary printer paper is taken as 0.10 mm and doubles with each fold. A beer mat is taken as 1.4 mm, but they vary, so add your own if you know better.
          </p>
          <p>For a screw foot, the number of turns is the gap divided by the rise of the thread, rounded to an eighth.</p>
        </Part>

        <Part id="sculpt">
          <p>
            In Sculpt you can push the floor into any shape. As long as it has no step, <In>{'f'}</In> changes sign within a quarter turn. The same spot comes back every 90°, so looking both ways the nearest one is at most 45° off. No amount of pushing gets past that line.
          </p>
          <p>
            A cut is different. On a step, <In>{'f'}</In> can jump from above zero to below it without ever being zero. That is the one loophole in the proof, and one careless cut finds it about three times in ten. Some floors in real life have it too: loose tiles, and old boards.
          </p>
          <p>
            The blue lines on the floor are all the places where <In>{'f'}</In> is zero at the present angle. Put the middle of the table on one and it stands. Turn the table and the lines sweep over the floor. The proof says that within a quarter turn, some line has to pass over every point.
          </p>
        </Part>

        <Part id="level">
          <p>
            A phone does not lie flat. The camera bump and the way it was made tilt it by a few tenths of a degree, and it cannot know that. So the level takes two readings, with the phone turned end for end in between. The slope of the table changes sign as the phone sees it. The phone’s own error does not:
          </p>
          <Eq say="reading one is slope plus own error, reading two is minus slope plus own error">{'r_1 = e + s "and" r_2 = e − s'}</Eq>
          <Eq say="so the slope is half the difference">{'s = frac(r_1 − r_2;2)'}</Eq>
          <p>Surveyors have checked their levels this way for centuries. With the slope known, each foot is wound out by its distance below the highest one. A foot that hangs in the air gets its gap on top, so one round of winding cures the slope and the wobble together.</p>
        </Part>

        <Part id="shake">
          <p>
            Shake is given as a speed, in millimetres a second, because that is how engineers judge machines. The acceleration is split into its beats with overlapping windowed Fourier transforms, and each beat is divided by <In>{'2 π f'}</In>.
          </p>
          <p>
            A machine that stands firm trembles once for each turn of the drum. With a foot in the air it becomes the upside-down pendulum from before, pushed by the drum. It is often still falling when the next push comes, and only knocks every second or third turn. On the practice machine at 1200 turns a minute a slow beat at 400 appears, and it goes when the foot is wound out.
          </p>
        </Part>

        <Part id="cards">
          <p>
            Bank cards are made to one thickness everywhere: 0.76 mm, give or take 0.08, in the standard ISO/IEC 7810. That makes them a gauge that most people carry. With <In>{'k'}</In> cards under leg A, the wobble goes up by <In>{'0.76 k'}</In>, whatever the floor was like before:
          </p>
          <Eq say="w equals floor plus scale times 0.76 k">{'w_k = w_0 + a × 0.76 k'}</Eq>
          <p>
            A straight line through the readings gives the floor’s own wobble and the phone’s scale. The distance of each reading from the true thickness is the honest answer to “how good is it?”. A correction is stored only when the scale is off by more than twice its own uncertainty.
          </p>
        </Part>

        <Part id="hour">
          <p>
            The guests in Room are made up, but their effect is worked out. Each elbow is a force of 35 to 120 newtons near the edge, for a quarter to nine tenths of a second. It goes through the rocking equation above, and the motion goes through the slosh equation of a cup filled to 6 mm from the rim. A spill is counted when the wave passes the rim. The same guests come both times, so the only thing that changes is the floor under the feet.
          </p>
        </Part>

        <Part id="changed">
          <p>These are the changes that came out of running the tests, in order, with the numbers that caused them.</p>
          <ol className="changes">
            <li>
              <strong>Tilt was dropped.</strong> Comparing two tilts missed by 0.37 mm on half of the café tables and by more than 1.1 mm on one in twenty. Adding up the swing misses by 0.08 mm and 0.31 mm.
            </li>
            <li>
              <strong>Slow starts were being thrown away.</strong> Swings were cut where the rate dropped below the noise, and every gap came out about 6% small. They are now cut in the middle of each rest.
            </li>
            <li>
              <strong>The top of a bounce looked like a rest.</strong> The table stops there for a moment too. A rest now has to last longer than a bounce.
            </li>
            <li>
              <strong>The ± was too confident.</strong> The true gap fell inside it only 62% of the time. The knock falls between two samples, and that error had been left out. It is now inside about 90% of the time.
            </li>
            <li>
              <strong>The planner got stuck.</strong> It went for the smallest expected gap and then refused to leave a decent angle. On terraces 82% of café tables ended up standing. It now goes for the best chance of standing, and that rose to 99% in the same test.
            </li>
            <li>
              <strong>Slow screens gave wrong readings.</strong> The physics moved once per drawn frame, so at 20 frames a second a 5.0 mm gap was read as 6.0. It now takes its own small steps.
            </li>
            <li>
              <strong>The room planner was too shy.</strong> It only moved a table when it was already sure. After three rounds of moves 54% of the corner café still rocked. Letting it ask questions brought that to 28%.
            </li>
            <li>
              <strong>It could answer “stay”.</strong> With a small gap the best angle was sometimes 0°, on a table that rocks. A unit test caught it, and standing still is no longer an allowed answer.
            </li>
            <li>
              <strong>The first level made things worse.</strong> It took one reading. On simulated washing machines the feet started 3.1 mm apart and ended 3.7 mm apart, because the phone’s own error went straight into them. Turning the phone end for end brought that to 0.25 mm.
            </li>
            <li>
              <strong>The shake meter read a third of the spin speed.</strong> It looked like a mistake in the code. It was the machine: with a foot in the air it really does beat at a third. The tool now shows the strongest beat and does not call it the spin.
            </li>
            <li>
              <strong>Undo counted as a try in Sculpt.</strong> Nobody could keep an honest score. Only strokes count now.
            </li>
            <li>
              <strong>The search could rock for ever.</strong> With a gap close to 0.3 mm the phone was never quite sure, and each new rocking threw the last one away. A browser test hung on it. It now adds each rocking to what it felt before, and decides after three. In 300 searches all of them end, and 97% end on a gap under 0.3 mm.
            </li>
            <li>
              <strong>Words sat on words on a real phone.</strong> On the Sculpt page the heading ran into the reading. The tests had only checked for sideways scrolling. A browser test now measures the words on five screen sizes and fails if two lines touch.
            </li>
            <li>
              <strong>The covered floor could be heard.</strong> In Blind turn a chime played when the table happened to stand, so the spot could be found by ear without spending a rock. Now only a rocking that was asked for can be heard.
            </li>
            <li>
              <strong>A run of days never ended.</strong> “Days in a row” kept counting after a missed day. It now starts again, and the last seven days are shown.
            </li>
            <li>
              <strong>A tablet held sideways hid the headline.</strong> At 1024 wide the switches over the picture sat on the words. They now stand in a column there, and a browser test checks four such sizes.
            </li>
          </ol>
          <p>Items 5 and 7 were measured with exact turns and slides. The bench test adds clumsy hands, so its shares are a little lower.</p>
        </Part>

        <Part id="limits">
          <ul className="plain">
            <li>
              <strong>Everything above was tested on made-up floors with a made-up phone.</strong> The noise, offset, scale error, rounding and timing are modelled on real parts, but it is still a model. To check a real phone, open Phone, then Check. It takes four readings with bank cards and tells you how far off they were.
            </li>
            <li>
              <strong>Steps break the promise.</strong> Loose tiles and cupped boards can jump past zero. The app then says so and offers to fill the gap instead.
            </li>
            <li>
              <strong>Loose joints and soft tops look like a gap.</strong> If the leg moves in its socket, tighten it first. If the top bends when you press, press closer to the leg.
            </li>
            <li>
              <strong>Turning needs room, and the pivot drifts.</strong> The app assumes the table turns on the spot. A few millimetres of drift cost little on a smooth floor and a lot on a lawn.
            </li>
            <li>
              <strong>Three legs never rock.</strong> They can still tip. A table that stands is not always level. Use Level for that.
            </li>
            <li>
              <strong>Do not use this for ladders, scaffolds or anything people stand on.</strong>
            </li>
          </ul>
        </Part>

        <Part id="source">
          <p>
            Quarter Turn is free under the MIT licence. The mathematics lives in <code>src/core</code> and has no dependencies on the page, so it can be tested and reused by itself. <code>README.md</code> has the commands, and <code>docs/PRODUCTION.md</code> says what a hosted version with accounts would need.
          </p>
          <p>
            It is built with React, Vite, TypeScript, three.js, Zod, Zustand, TanStack Query and uqr. The typefaces are Hepta Slab and Public Sans, both under the SIL Open Font License. The table, glass, textures and sounds are generated by the code. No images or recordings are used.
          </p>
          <p>
            The phone link passes through public MQTT relays. The address on the QR code holds a random key after the # sign, which browsers do not send to servers. Messages are encrypted with that key, so the relays see only noise. No other data leaves your device.
          </p>
        </Part>

        <Part id="refs">
          <ol className="refs">
            <li>
              B. Baritompa, R. Löwen, B. Polster, M. Ross. <a href="https://arxiv.org/abs/math/0511490">Mathematical table turning revisited</a>, 2005.
            </li>
            <li>R. Fenn. The table theorem. Bulletin of the London Mathematical Society 2, 1970.</li>
            <li>
              A. Gournay. <a href="https://arxiv.org/abs/2004.09260">Balancing non-rectangular tables</a>, 2020.
            </li>
            <li>
              W3C. <a href="https://www.w3.org/TR/orientation-event/">Device Orientation and Motion</a>. Precision limits and axes.
            </li>
            <li>G. W. Housner. The behavior of inverted pendulum structures during earthquakes. Bulletin of the Seismological Society of America 53, 1963.</li>
            <li>C. E. Rasmussen, C. K. I. Williams. Gaussian Processes for Machine Learning. MIT Press, 2006.</li>
            <li>
              ISO/IEC 7810. Identification cards, physical characteristics. Thickness of the ID-1 card.
            </li>
            <li>P. D. Welch. The use of fast Fourier transform for the estimation of power spectra. IEEE Transactions on Audio and Electroacoustics 15, 1967.</li>
            <li>
              Coin sizes: <a href="https://www.usmint.gov/learn/coin-and-medal-programs/coin-specifications">US Mint</a>, <a href="https://www.ecb.europa.eu/euro/coins/common">European Central Bank</a>, <a href="https://www.royalmint.com/discover/uk-coins/coin-design-and-specifications/">Royal Mint</a>.
            </li>
          </ol>
        </Part>
      </article>
    </div>
  );
}

function Part({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section className="page-part" id={`n-${id}`}>
      <h2>{PARTS.find((p) => p.id === id)?.title}</h2>
      {children}
    </section>
  );
}

/** Mix a slope, a bowl and a saddle, and see which of them reaches the table. */
function FeelFigure() {
  const [slope, setSlope] = useState(6);
  const [bowl, setBowl] = useState(12);
  const [saddle, setSaddle] = useState(0);
  const h = (x: number, y: number): number => slope * x + bowl * (x * x + y * y) - saddle * 4 * x * y;
  const w = wobble(h, { footW: 0.6, footD: 0.6 }, { x: 0, y: 0, a: 0 });
  const lines = useMemo(() => {
    const f = (x: number, y: number): number => slope * x + bowl * (x * x + y * y) - saddle * 4 * x * y;
    const P = (x: number, y: number): string => {
      const z = f(x, y) * 7;
      const u = (x - y) * 150;
      const v = (x + y) * -72 - z;
      return `${u.toFixed(1)} ${v.toFixed(1)}`;
    };
    const n = 12;
    const out: string[] = [];
    for (let i = 0; i <= n; i++) {
      const a = -0.6 + (1.2 * i) / n;
      out.push(`M${Array.from({ length: 25 }, (_, k) => P(a, -0.6 + (1.2 * k) / 24)).join('L')}`);
      out.push(`M${Array.from({ length: 25 }, (_, k) => P(-0.6 + (1.2 * k) / 24, a)).join('L')}`);
    }
    const feet = (
      [
        [-0.3, 0.3],
        [0.3, 0.3],
        [0.3, -0.3],
        [-0.3, -0.3],
      ] as const
    ).map(([x, y]) => P(x, y).split(' ').map(Number));
    return { d: out.join(''), feet };
  }, [slope, bowl, saddle]);
  return (
    <figure className="fig two-fig">
      <svg viewBox="-190 -190 380 300" role="img" aria-label={`A floor made of a slope, a bowl and a saddle. The gap is ${Math.abs(w).toFixed(1)} millimetres`}>
        <path d={lines.d} fill="none" stroke="var(--accent-primary)" strokeOpacity="0.55" strokeWidth="1" />
        {lines.feet.map(([x, y], i) => (
          <g key={i}>
            <circle cx={x} cy={y} r="10" fill={Math.abs(w) > 0.3 && (w > 0 ? i % 2 === 1 : i % 2 === 0) ? 'var(--status-rock)' : 'var(--accent-primary)'} />
            <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="780" fill="var(--text-on-accent)" fontFamily="var(--font-display)">
              {'ABCD'[i]}
            </text>
          </g>
        ))}
      </svg>
      <div className="fig-side">
        <p className={`fig-num num ${Math.abs(w) < 0.3 ? 'still-text' : 'rock-text'}`}>{Math.abs(w) < 0.3 ? 'Still' : `${Math.abs(w).toFixed(1)} mm`}</p>
        <Range label="Slope" min={-14} max={14} step={1} value={slope} text={`${slope} mm a metre`} onChange={setSlope} />
        <Range label="Bowl" min={-20} max={20} step={1} value={bowl} text={String(bowl)} onChange={setBowl} />
        <Range label="Saddle" min={-10} max={10} step={1} value={saddle} text={String(saddle)} onChange={setSaddle} />
      </div>
    </figure>
  );
}

function TurnFigure() {
  const { path, zeros, w0, max } = useMemo(() => {
    const f = new Floor('terrace', 11);
    const h = (x: number, y: number): number => f.h(x, y);
    const s = TABLES.cafe;
    const pts = Array.from({ length: 181 }, (_, i) => ({ d: i / 2, w: wobble(h, s, { x: 0, y: 0, a: (i / 2 / 180) * Math.PI }) }));
    const m = Math.max(...pts.map((p) => Math.abs(p.w))) * 1.15;
    const X = (d: number): number => 40 + (d / 90) * 540;
    const Y = (v: number): number => 110 - (v / m) * 90;
    return { path: `M${pts.map((p) => `${X(p.d).toFixed(1)} ${Y(p.w).toFixed(1)}`).join('L')}`, zeros: stillSpots(h, s, 0, 0, 0, Math.PI / 2).map((z) => degrees(z.a)), w0: pts[0].w, max: m };
  }, []);
  const X = (d: number): number => 40 + (d / 90) * 540;
  const Y = (v: number): number => 110 - (v / max) * 90;
  return (
    <figure className="fig">
      <svg viewBox="0 0 620 240" role="img" aria-label={`The wobble over a quarter turn starts at ${w0.toFixed(1)} and ends at ${(-w0).toFixed(1)} millimetres, crossing zero at ${zeros.map((z) => z.toFixed(0)).join(' and ')} degrees`}>
        <line x1="40" x2="580" y1="110" y2="110" stroke="var(--border-strong)" />
        {[0, 15, 30, 45, 60, 75, 90].map((d) => (
          <text key={d} x={X(d)} y="222" textAnchor="middle" fontSize="13" fill="var(--text-secondary)">
            {d}°
          </text>
        ))}
        <path d={path} fill="none" stroke="var(--text-primary)" strokeWidth="2.5" />
        {[
          [0, w0],
          [90, -w0],
        ].map(([d, v]) => (
          <g key={d}>
            <circle cx={X(d)} cy={Y(v)} r="6" fill="var(--status-rock)" />
            <text x={X(d) + (d ? -12 : 12)} y={Y(v) + (v < 0 ? 24 : 28)} textAnchor={d ? 'end' : 'start'} fontSize="14" fontWeight="650" fill="var(--text-primary)">
              {v.toFixed(1)} mm
            </text>
          </g>
        ))}
        {zeros.map((z) => (
          <g key={z}>
            <circle cx={X(z)} cy="110" r="7" fill="var(--accent-primary)" />
            <text x={X(z) + 14} y="134" fontSize="14" fontWeight="650" fill="var(--text-primary)">
              still at {z.toFixed(0)}°
            </text>
          </g>
        ))}
      </svg>
      <figcaption>The café terrace from the first page, from the real calculation. Whatever happens in between, the two ends are always opposite.</figcaption>
    </figure>
  );
}

/** One recording, seen both ways. */
function BlurFigure() {
  const { tilt, swing, true: real } = useMemo(() => {
    const h = (x: number, y: number): number => (2 / 0.36) * x * y;
    const spec = TABLES.cafe;
    const rng = createRng(5);
    const sensor = new PhoneSensor({ ...BROWSER_PHONE, accBias: 0.03 }, rng, 0);
    const run = recordRocking(h, spec, { x: 0, y: 0, a: 0 }, sensor, rng, 6);
    const clean = recordRocking(h, spec, { x: 0, y: 0, a: 0 }, new PhoneSensor({ ...BROWSER_PHONE, gyroNoise: 0, gyroBias: 0, gyroScale: 0, accNoise: 0, accBias: 0, roundRate: 0, roundAcc: 0, jitter: 0 }, createRng(5), 0), createRng(5), 6);
    const d = (v: number): number => (Math.asin(Math.max(-1, Math.min(1, v / 9.81))) * 180) / Math.PI;
    const mid = (v: { v: number }[]): number => v.reduce((a, b) => a + b.v, 0) / v.length;
    const a = run.samples.map((s) => ({ t: s.t, v: d((s.ax - s.ay) / Math.SQRT2) }));
    const c = clean.samples.map((s) => ({ t: s.t, v: d((s.ax - s.ay) / Math.SQRT2) }));
    let th = 0;
    const rate = run.samples.map((s) => (s.rx + s.ry) / Math.SQRT2);
    const rest = rate.filter((v) => Math.abs(v) < 0.35);
    const zero = rest.reduce((q, v) => q + v, 0) / Math.max(1, rest.length);
    const g = run.samples.map((s, i) => {
      if (i) th += (rate[i] - zero) * (s.t - run.samples[i - 1].t);
      return { t: s.t, v: th };
    });
    const ma = mid(a);
    const mc = mid(c);
    const mg = mid(g);
    const same = g.reduce((q, p, i) => q + (p.v - mg) * ((c[i]?.v ?? mc) - mc), 0) >= 0 ? 1 : -1;
    return { tilt: a.map((p) => ({ t: p.t, v: p.v - ma })), swing: g.map((p) => ({ t: p.t, v: (p.v - mg) * same })), true: c.map((p) => ({ t: p.t, v: p.v - mc })) };
  }, []);
  const end = real[real.length - 1]?.t ?? 1;
  const X = (t: number): number => 46 + (t / end) * 540;
  const draw = (pts: { t: number; v: number }[], y0: number): string => `M${pts.map((p) => `${X(p.t).toFixed(1)} ${(y0 - p.v * 105).toFixed(1)}`).join('L')}`;
  return (
    <figure className="fig">
      <svg viewBox="0 0 620 300" role="img" aria-label="The same five seconds of rocking. The tilt from the accelerometer jumps between rounding steps. The added-up turning rate follows the true motion.">
        {[
          { y: 84, pts: tilt, name: 'Tilt, as a page sees it' },
          { y: 222, pts: swing, name: 'Turning rate, added up' },
        ].map((r) => (
          <g key={r.name}>
            <path d={draw(real, r.y)} fill="none" stroke="var(--border-strong)" strokeWidth="5" strokeLinejoin="round" />
            <path d={draw(r.pts, r.y)} fill="none" stroke="var(--accent-primary)" strokeWidth="1.8" strokeLinejoin="round" />
            <text x="46" y={r.y - 62} fontSize="14" fontWeight="650" fill="var(--text-primary)">
              {r.name}
            </text>
          </g>
        ))}
        <text x="586" y="292" textAnchor="end" fontSize="13" fill="var(--text-secondary)">
          {end.toFixed(0)} seconds
        </text>
      </svg>
      <figcaption>A 2 mm gap, simulated. Grey is the true motion, blue is what each method recovers from the same recording.</figcaption>
    </figure>
  );
}
