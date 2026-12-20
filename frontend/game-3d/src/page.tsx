// The 3D feasibility test's page (ROADMAP P6-01; docs/adr/0054). A batter and a bowler in a test
// room on the server (or a batter against the AI), or a demo over played in the browser to measure
// the frame rate on a phone. Development only: the live modes need the server's DEV_SPIKE=1.

import type { SpikeServerMessage } from '@arena/contracts';
import { SHOTS, SPIKE_TIMING } from '@arena/cricket-physics';
import { useEffect, useRef, useState } from 'react';
import { type FrameReport, FrameStats } from './fps';
import { aimFromPointer, meterPosition, meterZones, pickFromMap } from './hud-math';
import { connectLive, DEMO_BALLS, demoLink, type SpikeLink } from './net';
import { type LiveState, SpikeScene } from './scene';

type Mode = 'DEMO' | 'SOLO' | 'BAT' | 'BOWL';
const MODE_WORDS: Record<Mode, string> = {
  DEMO: 'Demo over (no server: measure the frame rate)',
  SOLO: 'Batter against the AI bowler',
  BAT: 'Batter (a friend bowls)',
  BOWL: 'Bowler (a friend bats)',
};
const OVER = 6;

export default function SpikePage() {
  const [mode, setMode] = useState<Mode>('DEMO');
  const [room, setRoom] = useState('test');
  const [lag, setLag] = useState(0);
  const [jitter, setJitter] = useState(0);
  const [link, setLink] = useState<SpikeLink | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function start() {
    setProblem(null);
    try {
      const l = mode === 'DEMO' ? demoLink(Date.now() % 1000) : await connectLive({ lag, jitter });
      setLink(l);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'could not start');
    }
  }

  if (link)
    return (
      <Play
        link={link}
        mode={mode}
        room={room}
        onLeave={() => {
          link.close();
          setLink(null);
        }}
      />
    );
  return (
    <main className="mx-auto flex max-w-lg flex-col gap-4 p-6 text-ink" data-testid="spike-setup">
      <h1 className="text-2xl font-bold">3D feasibility test</h1>
      <p className="text-sm text-ink-muted">
        A test page for one live delivery (development only). Not part of a league; nothing here is
        saved.
      </p>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Play as</legend>
        {(Object.keys(MODE_WORDS) as Mode[]).map((m) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
            {MODE_WORDS[m]}
          </label>
        ))}
      </fieldset>
      {mode !== 'DEMO' ? (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-sm">Test room (both players use the same name)</span>
            <input
              value={room}
              onChange={(e) => setRoom(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
              className="min-h-11 rounded-xl bg-night-800 px-3 ring-1 ring-night-600"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm">Artificial lag (round trip)</span>
            <select
              value={lag}
              onChange={(e) => setLag(Number(e.target.value))}
              className="min-h-11 rounded-xl bg-night-800 px-3 ring-1 ring-night-600"
            >
              {[0, 30, 80, 150, 220, 300].map((x) => (
                <option key={x} value={x}>
                  {x} ms
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm">Jitter</span>
            <select
              value={jitter}
              onChange={(e) => setJitter(Number(e.target.value))}
              className="min-h-11 rounded-xl bg-night-800 px-3 ring-1 ring-night-600"
            >
              {[0, 10, 30].map((x) => (
                <option key={x} value={x}>
                  {x} ms
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      {problem ? (
        <p role="alert" className="text-red-300">
          {problem === 'not signed in' ? 'Sign in first, then come back to this page.' : problem}
        </p>
      ) : null}
      <button
        type="button"
        onClick={() => void start()}
        className="min-h-11 rounded-xl bg-gold-400 px-4 font-semibold text-night-950"
      >
        Start
      </button>
    </main>
  );
}

function Play({
  link,
  mode,
  room,
  onLeave,
}: {
  link: SpikeLink;
  mode: Mode;
  room: string;
  onLeave: () => void;
}) {
  const live = useRef<LiveState>({
    serverNow: () => link.serverNow(),
    delivery: null,
    result: null,
    pressAt: null,
    stats: new FrameStats(),
    recording: false,
  }).current;
  const batting = mode !== 'BOWL';
  const [score, setScore] = useState({ runs: 0, wickets: 0, balls: 0 });
  const [status, setStatus] = useState('Joining…');
  const [last, setLast] = useState<Extract<SpikeServerMessage, { t: 'result' }> | null>(null);
  const [delivery, setDelivery] = useState<LiveState['delivery']>(null);
  const [picking, setPicking] = useState<{ no: number; deadline: number } | null>(null);
  const [report, setReport] = useState<FrameReport | null>(null);
  const [renderer, setRenderer] = useState('');
  const [shot, setShot] = useState<(typeof SHOTS)[number]>('DRIVE');
  const [aim, setAim] = useState(20);
  const [pick, setPick] = useState({ lineCm: 0, lengthM: 6, paceKph: 138, movementCm: 0 });
  const pressed = useRef<number>(0);
  const overResults = useRef(0);

  useEffect(() => {
    const off = link.onMessage((m) => {
      if (m.t === 'joined') {
        setScore(m.score);
        setStatus('Waiting for the next ball');
      }
      if (m.t === 'peer')
        setStatus(m.bat && m.bowl ? 'Both players are here' : 'Waiting for the other player');
      if (m.t === 'waiting') setStatus(batting ? 'The bowler is picking…' : 'Waiting…');
      if (m.t === 'pick_now') {
        setPicking({ no: m.deliveryNo, deadline: m.deadline });
        setStatus('Pick your ball on the pitch map, then Bowl');
      }
      if (m.t === 'delivery') {
        live.delivery = {
          no: m.deliveryNo,
          releaseAt: m.releaseAt,
          contactAt: m.contactAt,
          path: m.path,
        };
        live.pressAt = null;
        setDelivery(live.delivery);
        setPicking(null);
        setStatus(batting ? 'Ball coming: time your shot' : 'Ball bowled');
        if (!live.recording && !report) {
          live.stats.reset();
          live.recording = true;
          overResults.current = 0;
        }
      }
      if (m.t === 'result') {
        live.result = { ...m, no: m.deliveryNo };
        setLast(m);
        setScore(m.score);
        setStatus('Next ball soon');
        if (live.recording && ++overResults.current >= OVER) {
          live.recording = false;
          setReport(live.stats.report());
        }
      }
      if (m.t === 'error') setStatus(`Server: ${m.message}`);
    });
    link.onClose((reason) => setStatus(`Disconnected: ${reason}`));
    link.send({
      t: 'join',
      room: mode === 'DEMO' ? 'demo' : room,
      role: mode === 'DEMO' ? 'SOLO' : mode,
    });
    return off;
  }, [link, live, mode, room, batting, report]);

  function swing() {
    const d = live.delivery;
    if (!batting || !d || pressed.current === d.no) return;
    const now = link.serverNow();
    if (now < d.releaseAt) return;
    pressed.current = d.no;
    live.pressAt = now;
    link.send({ t: 'press', deliveryNo: d.no, stampedAt: now, shot, aimDeg: aim });
  }
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        swing();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });

  return (
    <div className="fixed inset-0 overflow-hidden bg-night-950 text-ink" data-testid="spike-play">
      <SpikeScene live={live} onRenderer={setRenderer} />
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col gap-1 p-3 text-sm">
        <div className="flex items-center justify-between">
          <p
            className="rounded-lg bg-night-900/80 px-3 py-1 text-lg font-bold"
            data-testid="spike-score"
          >
            {score.runs}/{score.wickets}{' '}
            <span className="text-sm font-normal">({score.balls} balls)</span>
          </p>
          <button
            type="button"
            onClick={onLeave}
            className="pointer-events-auto rounded-lg bg-night-800 px-3 py-1"
          >
            Leave
          </button>
        </div>
        <p className="rounded-lg bg-night-900/80 px-3 py-1" data-testid="spike-status">
          {status}
          {link.rttMs ? ` · round trip ${link.rttMs} ms` : ''}
        </p>
        {last ? (
          <p className="rounded-lg bg-night-900/80 px-3 py-1" data-testid="spike-result">
            Ball {last.deliveryNo}: {last.judgement}
            {last.deltaMs !== null ? ` (${last.deltaMs > 0 ? '+' : ''}${last.deltaMs} ms)` : ''} ·{' '}
            {last.out
              ? `OUT (${last.how?.toLowerCase()})`
              : `${last.runs} ${last.runs === 1 ? 'run' : 'runs'}`}
          </p>
        ) : null}
      </div>
      {report ? (
        <OverReport
          report={report}
          renderer={renderer}
          onAgain={() => {
            setReport(null);
            if (mode === 'DEMO') onLeave();
          }}
        />
      ) : null}
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-center gap-3 p-3">
        {batting ? (
          <>
            <div className="flex flex-col gap-2">
              <fieldset className="flex flex-wrap gap-1">
                <legend className="sr-only">Shot</legend>
                {SHOTS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={shot === s}
                    onClick={() => setShot(s)}
                    className={`rounded-lg px-2 py-1 text-xs ${shot === s ? 'bg-gold-400 text-night-950' : 'bg-night-800/90'}`}
                  >
                    {s.toLowerCase()}
                  </button>
                ))}
              </fieldset>
              <TimingMeter live={live} delivery={delivery} />
            </div>
            <AimRadar aim={aim} onAim={setAim} />
            <button
              type="button"
              onPointerDown={swing}
              className="h-20 w-20 rounded-full bg-gold-400 text-lg font-bold text-night-950 shadow-lg"
              data-testid="spike-swing"
            >
              Swing
            </button>
          </>
        ) : (
          <>
            <PitchMap pick={pick} onPick={(x) => setPick({ ...pick, ...x })} />
            <div className="flex flex-col gap-2 rounded-xl bg-night-900/85 p-3 text-sm">
              <label className="flex flex-col">
                Pace {pick.paceKph} km/h
                <input
                  type="range"
                  min={70}
                  max={160}
                  value={pick.paceKph}
                  onChange={(e) => setPick({ ...pick, paceKph: Number(e.target.value) })}
                />
              </label>
              <label className="flex flex-col">
                Movement {pick.movementCm} cm
                <input
                  type="range"
                  min={-40}
                  max={40}
                  value={pick.movementCm}
                  onChange={(e) => setPick({ ...pick, movementCm: Number(e.target.value) })}
                />
              </label>
              <button
                type="button"
                disabled={!picking}
                onClick={() => picking && link.send({ t: 'pick', deliveryNo: picking.no, pick })}
                className="min-h-11 rounded-xl bg-gold-400 px-4 font-semibold text-night-950 disabled:opacity-40"
                data-testid="spike-bowl"
              >
                Bowl
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The marker moves with requestAnimationFrame and a CSS transform, never React state. */
function TimingMeter({ live, delivery }: { live: LiveState; delivery: LiveState['delivery'] }) {
  const bar = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let id = 0;
    const tick = () => {
      const d = live.delivery;
      const w = bar.current?.clientWidth ?? 0;
      const x = d ? meterPosition(live.serverNow(), d.releaseAt, d.contactAt) : 0;
      if (marker.current) marker.current.style.transform = `translateX(${x * w}px)`;
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [live]);
  const z = delivery ? meterZones(delivery.releaseAt, delivery.contactAt, SPIKE_TIMING) : null;
  return (
    <div
      ref={bar}
      className="relative h-6 w-64 overflow-hidden rounded-full bg-night-800/90"
      title="Timing meter"
    >
      {z ? (
        <>
          <div
            className="absolute inset-y-0 bg-sky-700/70"
            style={{ left: `${z.good[0] * 100}%`, width: `${(z.good[1] - z.good[0]) * 100}%` }}
          />
          <div
            className="absolute inset-y-0 bg-emerald-500/80"
            style={{
              left: `${z.perfect[0] * 100}%`,
              width: `${(z.perfect[1] - z.perfect[0]) * 100}%`,
            }}
          />
        </>
      ) : null}
      <div ref={marker} className="absolute inset-y-0 left-0 w-1 bg-white" />
    </div>
  );
}

/** The 360° radar: tap or drag to aim; the cone shows where the shot goes. */
function AimRadar({ aim, onAim }: { aim: number; onAim: (deg: number) => void }) {
  const set = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    onAim(aimFromPointer(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2));
  };
  const a = (aim * Math.PI) / 180;
  const cone = (off: number) => `${50 + 46 * Math.sin(a + off)},${50 - 46 * Math.cos(a + off)}`;
  return (
    <label className="relative">
      <span className="sr-only">Aim, in degrees (0: straight back past the bowler)</span>
      <input
        type="range"
        min={0}
        max={359}
        value={aim}
        onChange={(e) => onAim(Number(e.target.value))}
        className="sr-only"
      />
      <svg
        viewBox="0 0 100 100"
        className="h-28 w-28 touch-none rounded-full bg-night-900/85"
        onPointerDown={set}
        onPointerMove={(e) => e.buttons && set(e)}
        aria-hidden="true"
      >
        <circle cx="50" cy="50" r="46" fill="#1b5e20" stroke="#e8f5e9" strokeWidth="1" />
        <circle cx="50" cy="50" r="18" fill="none" stroke="#e8f5e9" strokeOpacity="0.4" />
        <polygon points={`50,50 ${cone(-0.2)} ${cone(0.2)}`} fill="#ffd54f" fillOpacity="0.8" />
        <rect x="48.5" y="44" width="3" height="12" fill="#c8b27d" />
      </svg>
    </label>
  );
}

/** The bowler's pitch map: the batter's stumps at the top, 12 m of pitch, 2.4 m across. */
function PitchMap({
  pick,
  onPick,
}: {
  pick: { lineCm: number; lengthM: number };
  onPick: (p: { lineCm: number; lengthM: number }) => void;
}) {
  return (
    <div
      className="relative h-60 w-28 cursor-crosshair rounded-lg bg-[#c8b27d]"
      role="application"
      aria-label="Pitch map: tap where the ball should pitch"
      data-testid="spike-pitch-map"
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onPick(pickFromMap(e.clientX - r.left, e.clientY - r.top, r.width, r.height));
      }}
    >
      <div className="absolute inset-x-0 top-0 h-1 bg-white" />
      <div className="absolute left-1/2 top-0 h-3 w-4 -translate-x-1/2 bg-[#f5ecd7]" />
      <div
        className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-red-600 ring-2 ring-white"
        style={{
          left: `${((pick.lineCm + 120) / 240) * 100}%`,
          top: `${(pick.lengthM / 12) * 100}%`,
        }}
      />
      <p className="absolute bottom-1 w-full text-center text-[10px] text-night-950">
        {pick.lengthM} m, {pick.lineCm} cm
      </p>
    </div>
  );
}

function OverReport({
  report,
  renderer,
  onAgain,
}: {
  report: FrameReport;
  renderer: string;
  onAgain: () => void;
}) {
  const text = [
    `Over report (${OVER} balls, ${report.seconds.toFixed(1)} s, ${report.frames} frames)`,
    `Average ${report.avgFps.toFixed(1)} fps; slowest 1% ${report.worst1PctFps.toFixed(1)} fps; frames over 20 ms: ${report.over20ms}`,
    `GPU: ${renderer || 'unknown'}`,
    `Screen ${screen.width}x${screen.height} @${devicePixelRatio}x; ${navigator.userAgent}`,
  ].join('\n');
  const pass = report.avgFps >= 58 && report.worst1PctFps >= 45;
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  return (
    <div
      className="absolute inset-x-3 top-32 mx-auto max-w-md rounded-xl bg-night-900/95 p-4 text-sm"
      data-testid="spike-report"
    >
      <h2 className="mb-2 text-lg font-bold">
        {pass ? 'Held 60 fps for the over' : 'Did not hold 60 fps'}
      </h2>
      <pre className="whitespace-pre-wrap text-xs">{text}</pre>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          className="rounded-lg bg-gold-400 px-3 py-1 text-night-950"
          onClick={() => void copyText(text).then((ok) => setCopied(ok ? 'yes' : 'no'))}
        >
          {copied === 'yes' ? 'Copied' : 'Copy report'}
        </button>
        <button type="button" className="rounded-lg bg-night-800 px-3 py-1" onClick={onAgain}>
          Close
        </button>
      </div>
      <p className="mt-2 text-xs text-ink-muted">
        {copied === 'no'
          ? 'This browser would not copy. Take a screenshot of the report instead.'
          : `Demo over: ${DEMO_BALLS} balls. Send the copied report to the developer.`}
      </p>
    </div>
  );
}

/**
 * Copies the report. The clipboard API needs a secure page (https or localhost); a phone opening
 * the Mac's dev server over Wi-Fi uses plain http, so fall back to the older copy command there.
 */
async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to the older way
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
