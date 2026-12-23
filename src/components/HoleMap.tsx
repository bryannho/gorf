import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import MapView, {
  Circle,
  Marker,
  Polygon as MapPolygon,
  Polyline,
  type LatLng as MapLatLng,
} from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { holeGeometry, type Polygon } from '../geo/courseGeometry';
import {
  atGreen,
  bearingDeg,
  dotsAlong,
  fitHole,
  fitShotInHand,
  holePath,
  mapOrigin,
  metresPerPointToFit,
  openLine,
  placeTarget,
  planTargets,
  shiftOnScreen,
  snapToGreen,
  type HoleFit,
  type LineEnd,
  type PlacedTarget,
} from '../geo/holeMap';
import { playsLike } from '../geo/elevation';
import { gridUnder } from '../geo/greenSurface';
import { distanceM, yardsBetween, type LatLng } from '../geo/math';
import { shotRange } from '../geo/shotRange';
import { useActiveRound } from '../hooks/useActiveRound';
import { useClubBag } from '../hooks/useClubBag';
import { useRoundGeo } from '../hooks/useRoundGeo';
import type { Shot, StartPosition } from '../types/domain';
import { colors, hitSize, mapOverlay, radii, sizes, spacing, typography } from '../theme';
import { Icon } from './Icon';
import { bracketCorners, LegLabel, PlanOverlay, type PlanLeg, type ScreenAnchor } from './PlanOverlay';
import { tapFeedback } from './shot-entry/feedback';

type HoleMapProps = {
  holeNumber: number;
  /** Points of the map covered by controls, which the hole is framed clear of. */
  insetTop: number;
  insetBottom: number;
  /** Opens the green's heatmap. Offered only on a hole that has one. */
  onOpenGreen: (holeNumber: number) => void;
};

const toMap = (p: LatLng): MapLatLng => ({ latitude: p.lat, longitude: p.lng });
const fromMap = (p: MapLatLng): LatLng => ({ lat: p.latitude, lng: p.longitude });
const ringsToMap = (poly: Polygon) => ({
  outer: (poly[0] ?? []).map(toMap),
  holes: poly.slice(1).map((ring) => ring.map(toMap)),
});

/** The view as last measured: which way is up, and how much ground a point covers. */
type View2D = { heading: number; metresPerPoint: number };

/**
 * Apple Maps zooms by altitude and doesn't say how that maps to ground on screen, so
 * the first framing starts from this guess, measures, and corrects. Later ones start
 * from what was measured.
 */
const METRES_PER_POINT_PER_ALTITUDE = 0.0012;
/** Close enough that correcting again would be a flicker, not an improvement. */
const FRAME_TOLERANCE_PT = 4;
/** A camera set on the map is not the camera it reports until a frame or two later. */
const SETTLE_MS = 32;
/** Generous: it returns as soon as it settles, and a map still loading is slow to. */
const SETTLE_TRIES = 60;

/** Long enough to follow where the map went, short enough not to wait for. */
const GLIDE_MS = 280;
/** One hole off, the next on. */
const SWIPE_MS = 240;
/** A hole that still isn't framed by now is shown anyway. */
const SWIPE_WAIT_MS = 500;
/** Left alone this long on a hole, the spare map gets the next one ready. */
const PRELOAD_MS = 400;
/** When a map's first framing is looked at again: opening the round moves its safe area. */
const RECHECK_MS = [300, 900];
/** How long the dragged drawing stays up while the map puts its own back underneath. */
const HANDOVER_MS = 250;

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Choices = {
  holeNumber: number;
  placed: (PlacedTarget | null)[];
  layUp: { on: boolean; fromM: number } | null;
};
const noChoices = (holeNumber: number): Choices => ({ holeNumber, placed: [], layUp: null });

/** A hole with no mapped line: frame the golfer and the green, whichever exist. */
function fitShot(from: LatLng | null, to: LatLng | null): HoleFit | null {
  const a = from ?? to;
  const b = to ?? from;
  if (!a || !b) return null;
  return {
    heading: from && to ? bearingDeg(from, to) : 0,
    middle: { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 },
    alongM: Math.max(150, distanceM(a, b) * 1.2),
    acrossM: 0,
  };
}

/**
 * The hole's map, and a second one behind it holding the hole that comes next, so changing
 * hole is a swipe between two finished pictures. With one map there is a gap while its
 * camera moves, then grey squares until the imagery arrives.
 */
export function HoleMap({ holeNumber, insetTop, insetBottom, onOpenGreen }: HoleMapProps) {
  const { round } = useActiveRound();
  const { width } = useWindowDimensions();
  const holes = round?.holes;
  const [slots, setSlots] = useState<[number | null, number | null]>([holeNumber, null]);
  const [front, setFront] = useState<0 | 1>(0);
  /** The hole each map has finished framing. */
  const [framed, setFramed] = useState<[number | null, number | null]>([null, null]);
  const x = useRef([new Animated.Value(0), new Animated.Value(width)] as const).current;
  const sliding = useRef(false);
  /** Which way the golfer last went: the hole to have ready is the next one that way. */
  const way = useRef(1);

  useEffect(() => {
    if (sliding.current) return; // Looked at again when it lands.
    const back = front === 0 ? 1 : 0;
    const showing = slots[front];
    const give = (hole: number) => setSlots(back === 0 ? [hole, slots[1]] : [slots[0], hole]);

    if (showing === holeNumber || showing === null) {
      const ahead = holeNumber + way.current;
      if (framed[front] !== holeNumber || slots[back] === ahead || !holes?.[ahead]) return;
      const timer = setTimeout(() => give(ahead), PRELOAD_MS);
      return () => clearTimeout(timer);
    }

    if (slots[back] !== holeNumber) {
      give(holeNumber);
      return;
    }
    const swipe = () => {
      sliding.current = true;
      way.current = holeNumber > showing ? 1 : -1;
      x[back].setValue(way.current * width);
      const to = (value: Animated.Value, toValue: number) =>
        Animated.timing(value, {
          toValue,
          duration: SWIPE_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        });
      Animated.parallel([to(x[front], -way.current * width), to(x[back], 0)]).start(() => {
        sliding.current = false;
        setFront(back);
      });
    };
    if (framed[back] === holeNumber) {
      swipe();
      return;
    }
    const timer = setTimeout(swipe, SWIPE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [holeNumber, slots, front, framed, holes, width, x]);

  const onFramed = useCallback((slot: 0 | 1, hole: number) => {
    setFramed((f) => (f[slot] === hole ? f : slot === 0 ? [hole, f[1]] : [f[0], hole]));
  }, []);

  return (
    <View style={StyleSheet.absoluteFill}>
      {([0, 1] as const).map((slot) => {
        const hole = slots[slot];
        const inFront = slot === front;
        return hole === null ? null : (
          <Animated.View
            key={slot}
            style={[StyleSheet.absoluteFill, { transform: [{ translateX: x[slot] }] }]}
            pointerEvents={inFront ? 'auto' : 'none'}
            accessibilityElementsHidden={!inFront}
            importantForAccessibility={inFront ? 'auto' : 'no-hide-descendants'}
          >
            <OneHole
              slot={slot}
              holeNumber={hole}
              insetTop={insetTop}
              insetBottom={insetBottom}
              onOpenGreen={onOpenGreen}
              onFramed={onFramed}
            />
          </Animated.View>
        );
      })}
    </View>
  );
}

type OneHoleProps = HoleMapProps & { slot: 0 | 1; onFramed: (slot: 0 | 1, holeNumber: number) => void };

/**
 * The hole, edge to edge (gps-and-social-spec.md A3): satellite, the OSM outlines, and
 * where to aim — one target, or two when laying up — with a line and a yardage for each
 * leg from the golfer to the green.
 *
 * This is a layer, not a screen. The round (`HoleTrackerScreen`) keeps it mounted
 * underneath shot entry, so going between the two never reloads the map, and changing
 * hole re-frames it in place.
 *
 * Everything that has to sit exactly on the line of play — the target's circle and
 * crosshair — is drawn as map geometry rather than as a `Marker`: a marker's custom
 * view is centred from a stale first layout on iOS and lands several points off. The
 * one write this makes is a dragged shot dot (Phase 14).
 */
function OneHole({ slot, holeNumber, insetTop, insetBottom, onOpenGreen, onFramed }: OneHoleProps) {
  const { round, dispatch } = useActiveRound();
  const { fix, geometry, elevation, greens } = useRoundGeo();
  const { clubs } = useClubBag();
  const range = useMemo(() => shotRange(clubs), [clubs]);
  const mapRef = useRef<MapView>(null);
  const safe = useSafeAreaInsets();

  const hole = round?.holes[holeNumber];
  const geo = holeGeometry(geometry, holeNumber);
  const green = hole?.green ?? geo?.greenCentre ?? null;
  const path = useMemo(() => holePath(geo, green), [geo, green]);
  const origin = mapOrigin(fix, geo, green);
  const hasGreenMap = useMemo(() => gridUnder(greens, geo?.greenPolygons ?? []) !== null, [greens, geo]);

  // --- the targets ---------------------------------------------------------------
  // What the golfer has decided, remembered with its hole so the next hole starts
  // fresh. Whatever they haven't, `planTargets` suggests.
  const [choices, setChoices] = useState<Choices>(noChoices(holeNumber));
  const mine = choices.holeNumber === holeNumber ? choices : noChoices(holeNumber);
  const plan = planTargets({
    par: hole?.par ?? 4,
    path,
    green,
    // From the tee, the first target is the tee shot; from the fairway, the next one.
    origin: origin && !origin.fromTee ? origin.point : null,
    fairways: geo?.fairways ?? [],
    tees: geo?.tees ?? [],
    range,
    placed: mine.placed,
    layUp: mine.layUp,
  });
  const { targets } = plan;
  /** Dropped or dragged near the middle of the green, a target lands on it, with a tick. */
  const moveTarget = (index: number, to: LatLng) => {
    const point = snapToGreen(to, green, view?.metresPerPoint ?? 0);
    const was = targets[index];
    if (atGreen(point, green) && was && !atGreen(was, green)) tapFeedback();
    setChoices({ ...mine, placed: placeTarget(plan, index, point) });
  };
  /** A tap moves whichever target is nearer it. */
  const dropTarget = (point: LatLng) => {
    tapFeedback();
    const [first, second] = targets;
    moveTarget(first && second && distanceM(second, point) < distanceM(first, point) ? 1 : 0, point);
  };
  const layingUp = targets.length > 1;
  const toggleLayUp = () => {
    tapFeedback();
    // A first target on the green leaves nothing to lay up to, so asking for one takes it off.
    const [first] = targets;
    const goingForIt = !layingUp && first !== undefined && atGreen(first, green);
    setChoices({ ...mine, placed: goingForIt ? [] : mine.placed, layUp: { on: !layingUp, fromM: plan.fromM } });
  };

  // --- framing -------------------------------------------------------------------
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View2D | null>(null);
  /** The golfer has moved the map, so nothing but a new hole or Reset may move it back. */
  const [moved, setMoved] = useState(false);
  const scale = useRef(METRES_PER_POINT_PER_ALTITUDE);
  const lastCentreAt = useRef<{ x: number; y: number } | null>(null);

  /** Where the map's middle and scale really are, asked of the map itself. */
  const measure = useCallback(async () => {
    const map = mapRef.current;
    if (!map) return null;
    const camera = await map.getCamera();
    const centre = fromMap(camera.center);
    const heading = camera.heading ?? 0;
    const ahead = shiftOnScreen(centre, 0, -100, { heading, metresPerPoint: 1 });
    const [a, b] = await Promise.all([map.pointForCoordinate(toMap(centre)), map.pointForCoordinate(toMap(ahead))]);
    const points = Math.hypot(b.x - a.x, b.y - a.y);
    if (!Number.isFinite(points) || points < 1) return null;
    return { heading, metresPerPoint: 100 / points, centre, centreAt: a };
  }, []);

  /**
   * Measures once the map is really showing `centre` — there, and reading the same twice
   * running. The altitude it reports can't be used to tell: it isn't the one it was set.
   */
  const frameRun = useRef(0);
  const measureAt = useCallback(
    async (centre: LatLng, run: number) => {
      let last = 0;
      for (let i = 0; i < SETTLE_TRIES; i++) {
        await pause(SETTLE_MS);
        if (run !== frameRun.current) return null;
        const seen = await measure().catch(() => null);
        if (!seen || distanceM(seen.centre, centre) > 5) continue;
        if (Math.abs(seen.metresPerPoint / last - 1) < 0.005) return seen;
        last = seen.metresPerPoint;
      }
      return null;
    },
    [measure],
  );

  const frame = useCallback(
    async (fit: HoleFit, glide = false): Promise<number> => {
      const run = ++frameRun.current;
      const map = mapRef.current;
      if (!map) return run;
      const window = {
        width: size.width - 2 * spacing.xl,
        height: size.height - insetTop - insetBottom - 2 * spacing.lg,
      };
      const wanted = metresPerPointToFit(fit, window);
      const windowMiddle = { x: size.width / 2, y: insetTop + spacing.lg + window.height / 2 };
      const turn = { heading: fit.heading, metresPerPoint: wanted };

      // Guess, measure, correct. `centreAt` is where the map puts its camera's centre —
      // not the middle of the view, because of the padding — and is only known by asking.
      let centreAt = lastCentreAt.current ?? { x: size.width / 2, y: size.height / 2 };
      if (glide) {
        // Mid-flight is where a change of scale goes unseen, so marks take their new size
        // then — and not before, because redrawing them first would hold the move up.
        setTimeout(() => {
          if (run === frameRun.current) setView(turn);
        }, SETTLE_MS);
      }
      for (let pass = 0; pass < 3; pass++) {
        const center = shiftOnScreen(fit.middle, centreAt.x - windowMiddle.x, centreAt.y - windowMiddle.y, turn);
        const altitude = wanted / scale.current;
        const camera = { center: toMap(center), heading: fit.heading, pitch: 0, altitude };
        if (glide) {
          map.animateCamera(camera, { duration: GLIDE_MS });
          await pause(GLIDE_MS);
        } else {
          map.setCamera(camera);
        }
        const seen = await measureAt(center, run);
        if (!seen || run !== frameRun.current) return run;
        const off = Math.hypot(seen.centreAt.x - centreAt.x, seen.centreAt.y - centreAt.y);
        const zoomOff = Math.abs(seen.metresPerPoint / wanted - 1) * window.height;
        scale.current = seen.metresPerPoint / altitude;
        centreAt = seen.centreAt;
        lastCentreAt.current = centreAt;
        setView({ heading: seen.heading, metresPerPoint: seen.metresPerPoint });
        if (off < FRAME_TOLERANCE_PT && zoomOff < FRAME_TOLERANCE_PT) return run;
      }
      return run;
    },
    [insetBottom, insetTop, measureAt, size.height, size.width],
  );

  const fit = useMemo(
    () => (path ? fitHole(path) : fitShot(origin?.point ?? null, green)),
    // An unmapped hole is framed once per hole, not on every GPS fix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [path, green, holeNumber, origin === null],
  );

  const framedHole = useRef<string | null>(null);
  const checked = useRef(false);
  useEffect(() => {
    if (!ready || !fit || size.height === 0 || insetBottom === 0) return;
    // A new hole always frames; so does this hole's outline arriving late.
    const key = `${holeNumber}:${path ? 'mapped' : 'loose'}`;
    const fresh = framedHole.current !== key;
    if (!fresh && moved) return;
    framedHole.current = key;
    if (fresh) setMoved(false);
    void frame(fit).then(async (run) => {
      onFramed(slot, holeNumber);
      for (const wait of checked.current ? [] : RECHECK_MS) {
        await pause(wait);
        if (run !== frameRun.current) return;
        run = await frame(fit);
      }
      checked.current = true;
    });
  }, [ready, fit, frame, holeNumber, path, size.height, insetBottom, moved, onFramed, slot]);

  const reset = () => {
    tapFeedback();
    setChoices(noChoices(holeNumber));
    setMoved(false);
    if (fit) void frame(fit, true);
  };

  // --- drawing them ----------------------------------------------------------------
  // Golfer → target(s) → green, a leg at a time. A target on the green ends it there.
  const stops = [...(origin ? [origin.point] : []), ...targets];
  const last = targets[targets.length - 1];
  const onGreen = Boolean(last && atGreen(last, green));
  if (last && green && !onGreen) stops.push(green);
  /** The green's middle, unless a target is already marking it. */
  const greenDot = green && !onGreen ? green : null;
  const markAt = (p: LatLng): LineEnd => {
    if (targets.includes(p)) return { half: sizes.mapTargetHalf, square: true };
    if (p === greenDot) return { half: sizes.mapGreenDot / 2 };
    return origin && !origin.fromTee ? { half: sizes.mapYouDot / 2 } : null;
  };
  const legs: PlanLeg[] = !view
    ? [] // The gaps in a line are measured on screen, so nothing until the scale is known.
    : stops.slice(1).map((to, i) => {
        const from = stops[i] as LatLng;
        const plays = playsLike(elevation, from, to);
        const height = sizes.mapYardsHeight + (plays && plays.change !== 0 ? sizes.mapPlaysHeight : 0);
        const { lines, labelAt } = openLine(
          from,
          to,
          { start: markAt(from), end: markAt(to) },
          {
            label: { width: sizes.mapYardsWidth, height },
            stub: sizes.mapStub,
            clear: sizes.mapLineGap,
            gap: sizes.mapLineGap,
          },
          view,
        );
        // The shot in hand is solid; the ones after it are still plans.
        const now = i === 0 && origin !== null;
        return {
          key: `leg-${i}`,
          yards: yardsBetween(from, to),
          plays,
          height,
          labelAt,
          lines: now ? lines : [],
          dots: now ? [] : lines.flatMap((line) => dotsAlong(line, sizes.mapPlanDotPitch * view.metresPerPoint)),
        };
      });

  // While a target is dragged the plan is drawn over the map instead of in it, because the
  // map flickers when its lines change. On letting go both are up for a moment, one exactly
  // on the other, so the handover doesn't show.
  const [held, setHeld] = useState<{ anchor: ScreenAnchor; dragging: boolean } | null>(null);
  const handover = useRef<ReturnType<typeof setTimeout> | null>(null);
  const grab = (anchor: ScreenAnchor) => {
    if (handover.current) clearTimeout(handover.current);
    setHeld({ anchor, dragging: true });
  };
  const drop = () => {
    setHeld((h) => h && { ...h, dragging: false });
    if (handover.current) clearTimeout(handover.current);
    handover.current = setTimeout(() => setHeld(null), HANDOVER_MS);
  };
  useEffect(
    () => () => {
      if (handover.current) clearTimeout(handover.current);
    },
    [],
  );
  const inMap = view && !held?.dragging ? view : null;

  /**
   * Frames the shot in hand: golfer, targets and green, whatever has been dragged or
   * zoomed since. Keeps the targets, which is what sets it apart from RESET. Counts as the
   * golfer's own view, so nothing moves it until they do or the hole changes.
   */
  const recentre = () => {
    const shot = fitShotInHand(stops) ?? fit;
    if (!shot) return;
    void frame(shot, true);
    tapFeedback();
    setMoved(true);
  };
  // On touching down, not letting go: it is harmless to press, and the wait shows. A screen
  // reader presses without touching, so `onPress` still answers when nothing touched down.
  const touched = useRef(false);

  // Shots played from a known spot, as numbered dots. Dragging one is the only way a
  // position is corrected (A4) — the shot's own fields are untouched, and the shot
  // before it gets a new distance for free, since distances are derived.
  const dots = (hole?.shots ?? []).filter(
    (s): s is Shot & { startPosition: StartPosition } => Boolean(s.startPosition),
  );
  const moveShot = (shot: Shot, to: LatLng) => {
    tapFeedback();
    dispatch({
      type: 'UPDATE_SHOT',
      holeNumber,
      shotId: shot.id,
      // Accuracy 0: placed by hand, so the fix's own accuracy no longer describes it.
      shot: { ...shot, startPosition: { lat: to.lat, lng: to.lng, accuracyM: 0 } },
    });
  };

  const mapped = Boolean(geo && (geo.greenPolygons.length > 0 || geo.holeLine));

  return (
    <View
      style={StyleSheet.absoluteFill}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setSize((s) => (s.width === width && s.height === height ? s : { width, height }));
      }}
    >
      <MapView
        ref={mapRef}
        // Stops short of the safe area, behind the dock, or iOS adds that to the padding too.
        style={[StyleSheet.absoluteFill, { bottom: safe.bottom }]}
        mapType="satellite"
        // Keeps Apple's logo and legal link, which have to stay visible, off the dock and
        // level with the OpenStreetMap credit.
        mapPadding={{
          top: insetTop,
          right: 0,
          bottom: Math.max(0, insetBottom - safe.bottom - sizes.mapLogoDrop),
          left: 0,
        }}
        onMapReady={() => setReady(true)}
        showsUserLocation
        showsCompass={false}
        showsPointsOfInterests={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        onPress={(e) => dropTarget(fromMap(e.nativeEvent.coordinate))}
        onPanDrag={() => {
          frameRun.current++; // The golfer has it now: stop any framing still going.
          setMoved(true);
        }}
        onRegionChangeComplete={() => {
          void measure()
            .then((seen) => seen && setView({ heading: seen.heading, metresPerPoint: seen.metresPerPoint }))
            .catch(() => undefined);
        }}
      >
        {geo?.fairways.map((poly, i) => (
          <MapPolygon
            key={`fw-${holeNumber}-${i}`}
            coordinates={ringsToMap(poly).outer}
            holes={ringsToMap(poly).holes}
            strokeColor={mapOverlay.fairwayStroke}
            fillColor={mapOverlay.fairwayFill}
            strokeWidth={sizes.mapStroke}
          />
        ))}
        {geo?.tees.map((poly, i) => (
          <MapPolygon
            key={`tee-${holeNumber}-${i}`}
            coordinates={ringsToMap(poly).outer}
            strokeColor={mapOverlay.teeStroke}
            fillColor={mapOverlay.teeFill}
            strokeWidth={sizes.mapStroke}
          />
        ))}
        {geo?.water.map((poly, i) => (
          <MapPolygon
            key={`water-${holeNumber}-${i}`}
            coordinates={ringsToMap(poly).outer}
            holes={ringsToMap(poly).holes}
            strokeColor={mapOverlay.waterStroke}
            fillColor={mapOverlay.waterFill}
            strokeWidth={sizes.mapStroke}
          />
        ))}
        {geo?.bunkers.map((poly, i) => (
          <MapPolygon
            key={`bunker-${holeNumber}-${i}`}
            coordinates={ringsToMap(poly).outer}
            strokeColor={mapOverlay.bunkerStroke}
            fillColor={mapOverlay.bunkerFill}
            strokeWidth={sizes.mapStroke}
          />
        ))}
        {geo?.greenPolygons.map((poly, i) => (
          <MapPolygon
            key={`green-${holeNumber}-${i}`}
            coordinates={ringsToMap(poly).outer}
            strokeColor={mapOverlay.greenStroke}
            fillColor={mapOverlay.greenFill}
            strokeWidth={sizes.mapStroke}
          />
        ))}

        {inMap
          ? legs.map((leg) => (
              <Fragment key={leg.key}>
                {leg.lines.map((line, i) => (
                  <Polyline
                    key={`line-${i}`}
                    coordinates={line.map(toMap)}
                    strokeColor={mapOverlay.playLine}
                    strokeWidth={sizes.mapStroke}
                    lineCap="round"
                  />
                ))}
                {/* Dots of our own: the map's dashes stretch with its zoom and end anywhere. */}
                {leg.dots.map((dot, i) => (
                  <Circle
                    key={`dot-${i}`}
                    center={toMap(dot)}
                    radius={(sizes.mapPlanDot / 2) * inMap.metresPerPoint}
                    strokeColor={colors.transparent}
                    fillColor={mapOverlay.playLine}
                    strokeWidth={0}
                  />
                ))}
                <Marker
                  // A marker is centred from its first layout, so a new height is a new marker.
                  key={`label-${leg.height}`}
                  coordinate={toMap(leg.labelAt)}
                  anchor={{ x: 0.5, y: 0.5 }}
                  tappable={false}
                >
                  <LegLabel leg={leg} />
                </Marker>
              </Fragment>
            ))
          : null}
        {inMap ? targets.map((point, i) => <TargetBrackets key={`target-${i}`} at={point} view={inMap} />) : null}
        {green && green.source !== 'OSM' ? (
          // A centre with no outline — pin, crowd or the golfer's own mark — still
          // gets drawn, so the line has somewhere visible to end.
          <Circle
            center={toMap(green)}
            radius={Math.max(3, (sizes.mapDot / 2) * (view?.metresPerPoint ?? 0))}
            strokeColor={mapOverlay.greenStroke}
            fillColor={mapOverlay.greenFill}
            strokeWidth={sizes.mapStroke}
          />
        ) : null}
        {inMap && greenDot ? <MapDot at={greenDot} size={sizes.mapGreenDot} view={inMap} /> : null}
        {dots.map((shot) => (
          <Marker
            key={shot.id}
            coordinate={toMap(shot.startPosition)}
            anchor={{ x: 0.5, y: 0.5 }}
            draggable
            onDragEnd={(e) => moveShot(shot, fromMap(e.nativeEvent.coordinate))}
            tracksViewChanges={false}
            accessibilityLabel={`Shot ${shot.shotNumber}. Drag to correct where it was played from.`}
          >
            <View style={styles.shotDot}>
              <Text style={styles.shotNumber}>{shot.shotNumber}</Text>
            </View>
          </Marker>
        ))}
      </MapView>

      {held ? <PlanOverlay anchor={held.anchor} legs={legs} targets={targets} greenDot={greenDot} /> : null}

      {view
        ? targets.map((point, i) => (
            <TargetHandle
              key={`handle-${i}`}
              map={mapRef}
              at={point}
              view={view}
              label={layingUp ? (i === 0 ? 'First target' : 'Layup target') : 'Target'}
              onMove={(to) => moveTarget(i, to)}
              onGrab={grab}
              onDrop={drop}
            />
          ))
        : null}

      <View style={[styles.foot, { bottom: insetBottom + spacing.xs }]} pointerEvents="box-none">
        {hasGreenMap ? (
          <Pressable
            onPress={() => {
              tapFeedback();
              onOpenGreen(holeNumber);
            }}
            accessibilityRole="button"
            accessibilityLabel="Green slopes"
            style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
          >
            <Text style={styles.pillText}>GREEN</Text>
          </Pressable>
        ) : null}
        {plan.canLayUp ? (
          <Pressable
            onPress={toggleLayUp}
            accessibilityRole="switch"
            accessibilityState={{ checked: layingUp }}
            accessibilityLabel="Lay up: plan with a second target"
            style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
          >
            <Text style={styles.pillText}>{layingUp ? '− LAYUP' : '+ LAYUP'}</Text>
          </Pressable>
        ) : null}
        {mine.placed.some(Boolean) || mine.layUp || moved ? (
          <Pressable
            onPress={reset}
            accessibilityRole="button"
            accessibilityLabel="Back to the suggested targets and the whole hole"
            style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
          >
            <Text style={styles.pillText}>RESET</Text>
          </Pressable>
        ) : null}
        {stops.length > 0 ? (
          <Pressable
            onPressIn={() => {
              touched.current = true;
              recentre();
            }}
            onPress={() => {
              if (!touched.current) recentre();
              touched.current = false;
            }}
            onPressOut={() => setTimeout(() => (touched.current = false), 0)}
            accessibilityRole="button"
            accessibilityLabel="Re-center on you, your target and the green"
            style={({ pressed }) => [styles.pill, styles.iconPill, pressed && styles.pressed]}
          >
            <Icon name="recentre" color={colors.textInverse} />
          </Pressable>
        ) : null}
        {/* Where the round's next-hole button sits (`HoleTrackerScreen`), clear of these. */}
        <View style={styles.stepRoom} pointerEvents="none" />
        {/* ODbL: the map has to say where its outlines came from (A1). */}
        <View style={styles.credit} pointerEvents="none">
          {mapped ? (
            <View style={styles.attribution}>
              <Text style={styles.attributionText}>{elevation ? '© OpenStreetMap · USGS' : '© OpenStreetMap'}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** A light dot with a dark edge, `size` points across. */
function MapDot({ at, size, view }: { at: LatLng; size: number; view: View2D }) {
  return (
    <Circle
      center={toMap(at)}
      radius={(size / 2) * view.metresPerPoint}
      strokeColor={mapOverlay.halo}
      fillColor={mapOverlay.target}
      strokeWidth={sizes.ruleWidth}
    />
  );
}

/** A target: four corner brackets and a dot, open in between to read the ground by. */
function TargetBrackets({ at, view }: { at: LatLng; view: View2D }) {
  const corners = bracketCorners().map((c) => c.map(([dx, dy]) => toMap(shiftOnScreen(at, dx, dy, view))));
  const strokes = [
    { color: mapOverlay.halo, width: sizes.mapHalo },
    { color: mapOverlay.target, width: sizes.mapStroke },
  ];
  return (
    <>
      {strokes.flatMap(({ color, width }, layer) =>
        corners.map((coordinates, i) => (
          <Polyline
            key={`${layer}-${i}`}
            coordinates={coordinates}
            strokeColor={color}
            strokeWidth={width}
            lineCap="round"
            lineJoin="round"
          />
        )),
      )}
      <MapDot at={at} size={sizes.mapTargetDot} view={view} />
    </>
  );
}

/**
 * What a finger takes hold of. The target is a map overlay and can't take a touch, so
 * this sits invisibly on it. It moves the target by how far the finger has moved, not
 * to the finger, so the target stays visible beside it — and it needs no long press,
 * unlike a draggable marker.
 */
function TargetHandle({
  map,
  at,
  view,
  label,
  onMove,
  onGrab,
  onDrop,
}: {
  map: RefObject<MapView | null>;
  at: LatLng;
  view: View2D;
  label: string;
  onMove: (to: LatLng) => void;
  /** The drag has begun: where the target was, on the ground and on screen. */
  onGrab: (anchor: ScreenAnchor) => void;
  onDrop: () => void;
}) {
  const [spot, setSpot] = useState<{ x: number; y: number } | null>(null);
  const { lat, lng } = at;
  useEffect(() => {
    let live = true;
    map.current
      ?.pointForCoordinate({ latitude: lat, longitude: lng })
      .then((p) => live && setSpot(p))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [map, view, lat, lng]);

  const latest = useRef({ at, view, spot, onMove, onGrab, onDrop });
  latest.current = { at, view, spot, onMove, onGrab, onDrop };
  const start = useRef<ScreenAnchor | null>(null);
  const dragging = useRef(false);
  const letGo = () => {
    start.current = null;
    if (dragging.current) latest.current.onDrop();
    dragging.current = false;
  };
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { at, view, spot } = latest.current;
        start.current = spot && { at, view, ...spot };
        tapFeedback();
      },
      onPanResponderMove: (_, g) => {
        // A touch that hasn't travelled is a touch, not a placement.
        if (!start.current || (!dragging.current && Math.hypot(g.dx, g.dy) < 2)) return;
        if (!dragging.current) {
          dragging.current = true;
          latest.current.onGrab(start.current);
        }
        latest.current.onMove(shiftOnScreen(start.current.at, g.dx, g.dy, start.current.view));
      },
      onPanResponderRelease: () => {
        letGo();
        tapFeedback();
      },
      onPanResponderTerminate: letGo,
    }),
  ).current;

  if (!spot) return null;
  return (
    <View
      {...pan.panHandlers}
      accessible
      accessibilityLabel={`${label}. Drag to move it.`}
      style={[styles.handle, { left: spot.x - sizes.mapTargetHit / 2, top: spot.y - sizes.mapTargetHit / 2 }]}
    />
  );
}

const styles = StyleSheet.create({
  handle: { position: 'absolute', width: sizes.mapTargetHit, height: sizes.mapTargetHit },

  shotDot: {
    width: sizes.mapDot,
    height: sizes.mapDot,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: mapOverlay.markerRing,
    borderWidth: sizes.mapDotRing,
    borderColor: mapOverlay.markerFill,
  },
  shotNumber: { ...typography.count, color: colors.text },

  foot: { position: 'absolute', right: spacing.sm, alignItems: 'flex-end', gap: spacing.sm },
  pill: {
    minHeight: hitSize.min,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: mapOverlay.labelScrim,
  },
  iconPill: { width: hitSize.min, paddingHorizontal: 0, alignItems: 'center' },
  pillText: { ...typography.label, color: colors.textInverse },
  pressed: { opacity: 0.6 },
  stepRoom: { height: hitSize.panelButton },
  credit: { height: sizes.mapCreditHeight, justifyContent: 'flex-end' },
  attribution: {
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: mapOverlay.attributionScrim,
  },
  attributionText: { ...typography.count, color: colors.textInverse },
});
