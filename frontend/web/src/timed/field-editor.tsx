// The player sets his own field (docs/adr/0106): nine men, dragged on a map of the ground or moved with the
// arrow keys. What is allowed is decided in @arena/cricket-physics, not here.
import {
  FIELD_LIMITS,
  FIELD_PLANS,
  fieldProblem,
  isDeep,
  placedAt,
  placeName,
} from '@arena/cricket-physics';
import { Button } from '@arena/ui';
import { useRef, useState } from 'react';

export type Place = { aim: number; far: number };
export type Plan = keyof typeof FIELD_PLANS;
const PLAN_WORDS: Record<Plan, string> = {
  BALANCED: 'Balanced',
  ATTACK: 'Attacking',
  DEFEND: 'Defensive',
};
export const planOf = (plan: Plan): Place[] =>
  FIELD_PLANS[plan].map(({ aim, far }) => ({ aim, far }));

/** The bat is 8.56 metres from the middle of the pitch; the map looks down, the bowler's end up. */
const BAT = 8.56;
/** From the batter's off and leg to left and right on the map: turned round for a left-hander. */
export const onMap = (p: Place, flip: boolean): readonly [number, number] => {
  const a = ((flip ? -p.aim : p.aim) * Math.PI) / 180;
  return [Math.sin(a) * p.far, BAT - Math.cos(a) * p.far];
};
export const fromMap = (x: number, y: number, flip: boolean): Place =>
  placedAt(flip ? -x : x, BAT - y);

const KEEP = 'arena.timed.field';
/** The field he set last on this device. */
export function savedField(): Place[] | null {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(KEEP) ?? 'null');
    if (!Array.isArray(x)) return null;
    const men = x.map((m) => ({ aim: Number(m?.aim), far: Number(m?.far) }));
    return fieldProblem(men) ? null : men;
  } catch {
    return null;
  }
}
const keep = (men: Place[]) => {
  try {
    localStorage.setItem(KEEP, JSON.stringify(men));
  } catch {
    // Only a convenience.
  }
};

export function FieldEditor({
  men: before,
  flip,
  onDone,
  onCancel,
}: {
  men: readonly Place[];
  flip: boolean;
  onDone: (men: Place[]) => void;
  onCancel: () => void;
}) {
  const [men, setMen] = useState<Place[]>(() => before.map(({ aim, far }) => ({ aim, far })));
  const [held, setHeld] = useState(0);
  const map = useRef<SVGSVGElement>(null);
  const finger = useRef<{ id: number; no: number } | null>(null);
  const move = (no: number, to: Place) => setMen((all) => all.map((m, i) => (i === no ? to : m)));
  const problem = fieldProblem(men);
  /** No room for his name beside another's. */
  const crowded = (no: number) => {
    const [x, y] = onMap(men[no] as Place, flip);
    return men.some((m, i) => {
      const [a, b] = onMap(m, flip);
      return i !== no && Math.abs(a - x) < 16 && Math.abs(b - y) < 7 && (i === held || i < no);
    });
  };
  const chosen = men[held] as Place;
  const point = (e: { clientX: number; clientY: number }) => {
    const box = map.current?.getBoundingClientRect();
    if (!box) return null;
    return [
      ((e.clientX - box.left) / box.width) * 132 - 66,
      ((e.clientY - box.top) / box.height) * 132 - 66,
    ] as const;
  };
  return (
    <section
      aria-label="Set your field"
      data-testid="field-editor"
      className="pointer-events-auto absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-night-950/97 p-3"
    >
      <h2 className="text-lg font-black">Set your field</h2>
      <fieldset className="grid w-full max-w-md grid-cols-3 gap-2">
        <legend className="sr-only">Ready-made fields</legend>
        {(Object.keys(PLAN_WORDS) as Plan[]).map((plan) => (
          <Button
            key={plan}
            variant="secondary"
            className="px-1!"
            onClick={() => setMen(planOf(plan))}
          >
            {PLAN_WORDS[plan]}
          </Button>
        ))}
      </fieldset>
      {/* biome-ignore lint/a11y/useSemanticElements: a group of men on a drawing, not of form fields */}
      <svg
        ref={map}
        viewBox="-66 -66 132 132"
        className="aspect-square w-[min(92vw,56vh)] cursor-grab touch-none select-none"
        role="group"
        aria-label="The ground from above. Drag a man, or move him with the arrow keys."
        onPointerDown={(e) => {
          const p = point(e);
          if (!p) return;
          // The nearest man, within a finger's width.
          const near = men
            .map((m, no) => {
              const [x, y] = onMap(m, flip);
              return { no, d: Math.hypot(x - p[0], y - p[1]) };
            })
            .sort((a, b) => a.d - b.d)[0];
          if (!near || near.d > 13) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          finger.current = { id: e.pointerId, no: near.no };
          setHeld(near.no);
          map.current?.querySelectorAll<SVGElement>('[role=button]')[near.no]?.focus();
        }}
        // Or the press would take the keys away from him again.
        onMouseDown={(e) => e.preventDefault()}
        onPointerMove={(e) => {
          const p = finger.current?.id === e.pointerId ? point(e) : null;
          if (p && finger.current) move(finger.current.no, fromMap(p[0], p[1], flip));
        }}
        onPointerUp={() => {
          finger.current = null;
        }}
        onPointerCancel={() => {
          finger.current = null;
        }}
      >
        <circle r="62" className="fill-emerald-800 stroke-white" strokeWidth="1.5" />
        <circle
          r="27"
          fill="none"
          className="stroke-white/70"
          strokeWidth="0.7"
          strokeDasharray="1 3"
        />
        <rect x="-1.7" y="-11" width="3.4" height="22" className="fill-amber-200" />
        <circle cx="0" cy={BAT} r="2" className="fill-gold-300" />
        <text x="0" y={BAT + 9} textAnchor="middle" fontSize="5" className="fill-white font-bold">
          Batter
        </text>
        <text x="0" y="-14" textAnchor="middle" fontSize="5" className="fill-white font-bold">
          Bowler
        </text>
        {men.map((m, no) => {
          const [x, y] = onMap(m, flip);
          const on = no === held;
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: nine men, always the same nine
            <g key={no} transform={`translate(${x} ${y})`}>
              {/* biome-ignore lint/a11y/useSemanticElements: there is no button in an SVG */}
              <circle
                r={on ? 4.4 : 3.6}
                role="button"
                tabIndex={0}
                aria-label={`${placeName(m.aim, m.far)}, ${m.far} metres`}
                // The nearest man is found above: of two close together the chosen one is not in the other's way.
                className={`${on ? '' : 'pointer-events-none'} stroke-night-950 focus-visible:outline-3 focus-visible:outline-gold-300 ${
                  on ? 'fill-gold-400' : isDeep({ name: '', ...m }) ? 'fill-sky-200' : 'fill-white'
                }`}
                strokeWidth="1"
                onFocus={() => setHeld(no)}
                onKeyDown={(e) => {
                  const step = {
                    ArrowUp: [0, -3],
                    ArrowDown: [0, 3],
                    ArrowLeft: [-3, 0],
                    ArrowRight: [3, 0],
                  }[e.key];
                  if (!step) return;
                  e.preventDefault();
                  e.stopPropagation();
                  move(no, fromMap(x + (step[0] ?? 0), y + (step[1] ?? 0), flip));
                }}
              />
              {on || !crowded(no) ? (
                <text
                  y={y > 48 ? -6 : 9}
                  textAnchor="middle"
                  fontSize="4.2"
                  className="pointer-events-none fill-white font-semibold"
                >
                  {placeName(m.aim, m.far)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <p className="text-center" aria-live="polite" data-testid="field-words">
        <span className="font-bold text-gold-300">
          {placeName(chosen.aim, chosen.far)}, {chosen.far} m
        </span>
        <span className={`block ${problem ? 'font-bold text-bad' : 'text-ink-muted'}`}>
          {problem ??
            `Drag a man to his place. At most ${FIELD_LIMITS.deep} deep, ${FIELD_LIMITS.legBehind} behind square on the leg side.`}
        </span>
      </p>
      <div className="flex gap-2">
        <Button
          disabled={problem !== null}
          onClick={() => {
            keep(men);
            onDone(men);
          }}
        >
          Use this field
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
