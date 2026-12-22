import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, {
  Circle,
  Marker,
  Polygon as MapPolygon,
  Polyline,
  type LatLng as MapLatLng,
} from 'react-native-maps';

import { holeGeometry, type Polygon } from '../geo/courseGeometry';
import {
  bearingDeg,
  fitHole,
  holePath,
  mapOrigin,
  metresPerPointToFit,
  placeTarget,
  planTargets,
  shiftOnScreen,
  trimLine,
  type HoleFit,
  type PlacedTarget,
} from '../geo/holeMap';
import { distanceM, yardsBetween, type LatLng } from '../geo/math';
import { useActiveRound } from '../hooks/useActiveRound';
import { useRoundGeo } from '../hooks/useRoundGeo';
import type { Shot, StartPosition } from '../types/domain';
import { colors, hitSize, mapOverlay, radii, sizes, spacing, typography } from '../theme';
import { tapFeedback } from './shot-entry/feedback';

type HoleMapProps = {
  holeNumber: number;
  /** Points of the map covered by controls, which the hole is framed clear of. */
  insetTop: number;
  insetBottom: number;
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
export function HoleMap({ holeNumber, insetTop, insetBottom }: HoleMapProps) {
  const { round, dispatch } = useActiveRound();
  const { fix, geometry } = useRoundGeo();
  const mapRef = useRef<MapView>(null);

  const hole = round?.holes[holeNumber];
  const geo = holeGeometry(geometry, holeNumber);
  const green = hole?.green ?? geo?.greenCentre ?? null;
  const path = useMemo(() => holePath(geo, green), [geo, green]);
  const origin = mapOrigin(fix, geo, green);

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
    placed: mine.placed,
    layUp: mine.layUp,
  });
  const { targets } = plan;
  const moveTarget = (index: number, point: LatLng) =>
    setChoices({ ...mine, placed: placeTarget(plan, index, point) });
  /** A tap moves whichever target is nearer it. */
  const dropTarget = (point: LatLng) => {
    tapFeedback();
    const [first, second] = targets;
    moveTarget(first && second && distanceM(second, point) < distanceM(first, point) ? 1 : 0, point);
  };
  const layingUp = targets.length > 1;
  const toggleLayUp = () => {
    tapFeedback();
    setChoices({ ...mine, layUp: { on: !layingUp, fromM: plan.fromM } });
  };

  // --- framing -------------------------------------------------------------------
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState<View2D | null>(null);
  /** The golfer has moved the map, so nothing but a new hole or Reset may move it back. */
  const [moved, setMoved] = useState(false);
  const scale = useRef(METRES_PER_POINT_PER_ALTITUDE);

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
    async (fit: HoleFit) => {
      const map = mapRef.current;
      if (!map) return;
      const run = ++frameRun.current;
      const window = {
        width: size.width - 2 * spacing.xl,
        height: size.height - insetTop - insetBottom - 2 * spacing.lg,
      };
      const wanted = metresPerPointToFit(fit, window);
      const windowMiddle = { x: size.width / 2, y: insetTop + spacing.lg + window.height / 2 };
      const turn = { heading: fit.heading, metresPerPoint: wanted };

      // Guess, measure, correct. `centreAt` is where the map puts its camera's centre —
      // not the middle of the view, because of the padding — and is only known by asking.
      let centreAt = { x: size.width / 2, y: size.height / 2 };
      for (let pass = 0; pass < 3; pass++) {
        const center = shiftOnScreen(fit.middle, centreAt.x - windowMiddle.x, centreAt.y - windowMiddle.y, turn);
        const altitude = wanted / scale.current;
        map.setCamera({ center: toMap(center), heading: fit.heading, pitch: 0, altitude });
        const seen = await measureAt(center, run);
        if (!seen || run !== frameRun.current) return;
        const off = Math.hypot(seen.centreAt.x - centreAt.x, seen.centreAt.y - centreAt.y);
        const zoomOff = Math.abs(seen.metresPerPoint / wanted - 1) * window.height;
        scale.current = seen.metresPerPoint / altitude;
        centreAt = seen.centreAt;
        setView({ heading: seen.heading, metresPerPoint: seen.metresPerPoint });
        if (off < FRAME_TOLERANCE_PT && zoomOff < FRAME_TOLERANCE_PT) return;
      }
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
  useEffect(() => {
    if (!ready || !fit || size.height === 0 || insetBottom === 0) return;
    // A new hole always frames; so does this hole's outline arriving late.
    const key = `${holeNumber}:${path ? 'mapped' : 'loose'}`;
    const fresh = framedHole.current !== key;
    if (!fresh && moved) return;
    framedHole.current = key;
    if (fresh) setMoved(false);
    void frame(fit);
  }, [ready, fit, frame, holeNumber, path, size.height, insetBottom, moved]);

  const reset = () => {
    tapFeedback();
    setChoices(noChoices(holeNumber));
    setMoved(false);
    if (fit) void frame(fit);
  };

  // --- drawing them ----------------------------------------------------------------
  const ringM = (sizes.mapTarget / 2) * (view?.metresPerPoint ?? 0);
  // Golfer → target(s) → green, a leg at a time. A target on the green ends it there.
  const stops = [...(origin ? [origin.point] : []), ...targets];
  const last = targets[targets.length - 1];
  const onGreen = Boolean(last && green && distanceM(last, green) < 1);
  if (last && green && !onGreen) stops.push(green);
  const legs = stops.slice(1).map((to, i) => {
    const from = stops[i] as LatLng;
    const isTarget = (p: LatLng) => targets.includes(p);
    return {
      key: `leg-${i}`,
      line: trimLine(from, to, isTarget(from) ? ringM : 0, isTarget(to) ? ringM : 0),
      middle: { lat: (from.lat + to.lat) / 2, lng: (from.lng + to.lng) / 2 },
      yards: yardsBetween(from, to),
      // The shot in hand is solid; the ones after it are still plans.
      now: i === 0 && origin !== null,
    };
  });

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
        style={StyleSheet.absoluteFill}
        mapType="satellite"
        // Keeps Apple's logo and legal link, which have to stay visible, off the dock.
        mapPadding={{ top: insetTop, right: 0, bottom: insetBottom, left: 0 }}
        onMapReady={() => setReady(true)}
        showsUserLocation
        showsCompass={false}
        showsPointsOfInterests={false}
        pitchEnabled={false}
        toolbarEnabled={false}
        onPress={(e) => dropTarget(fromMap(e.nativeEvent.coordinate))}
        onPanDrag={() => setMoved(true)}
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

        {legs.map((leg) =>
          leg.line ? (
            <Polyline
              // Keyed by style: a line can't stop being dashed once drawn.
              key={`${leg.key}-${leg.now ? 'now' : 'next'}`}
              coordinates={leg.line.map(toMap)}
              strokeColor={leg.now ? mapOverlay.playLine : mapOverlay.nextLine}
              strokeWidth={sizes.mapStroke}
              lineDashPattern={leg.now ? undefined : sizes.mapDash}
            />
          ) : null,
        )}
        {view ? targets.map((point, i) => <TargetRing key={`target-${i}`} at={point} radius={ringM} view={view} />) : null}

        {legs.map((leg) => (
          <Marker key={leg.key} coordinate={toMap(leg.middle)} anchor={{ x: 0.5, y: 0.5 }} tappable={false}>
            <View style={styles.legLabel}>
              <Text style={styles.legYards}>{leg.yards}</Text>
            </View>
          </Marker>
        ))}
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

      {view
        ? targets.map((point, i) => (
            <TargetHandle
              key={`handle-${i}`}
              map={mapRef}
              at={point}
              view={view}
              label={layingUp ? (i === 0 ? 'First target' : 'Layup target') : 'Target'}
              onMove={(to) => moveTarget(i, to)}
            />
          ))
        : null}

      <View style={[styles.foot, { bottom: insetBottom + spacing.xs }]} pointerEvents="box-none">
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
        {/* ODbL: the map has to say where its outlines came from (A1). */}
        {mapped ? (
          <View style={styles.attribution} pointerEvents="none">
            <Text style={styles.attributionText}>© OpenStreetMap</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** A target: a see-through ring and a crosshair with a clear middle, to read the ground by. */
function TargetRing({ at, radius, view }: { at: LatLng; radius: number; view: View2D }) {
  const arms = ([[0, -1], [0, 1], [-1, 0], [1, 0]] as const).map(([x, y]) =>
    [sizes.mapTargetGap, sizes.mapTarget / 2].map((r) => toMap(shiftOnScreen(at, x * r, y * r, view))),
  );
  return (
    <>
      <Circle
        center={toMap(at)}
        radius={radius}
        strokeColor={mapOverlay.targetRing}
        fillColor={mapOverlay.targetFill}
        strokeWidth={sizes.mapStroke}
      />
      {arms.map((coordinates, i) => (
        <Polyline
          key={i}
          coordinates={coordinates}
          strokeColor={mapOverlay.targetRing}
          strokeWidth={sizes.ruleWidth}
        />
      ))}
    </>
  );
}

/**
 * What a finger takes hold of. The ring is a map overlay and can't take a touch, so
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
}: {
  map: RefObject<MapView | null>;
  at: LatLng;
  view: View2D;
  label: string;
  onMove: (to: LatLng) => void;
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

  const latest = useRef({ at, view, onMove });
  latest.current = { at, view, onMove };
  const start = useRef<{ at: LatLng; view: View2D } | null>(null);
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = { at: latest.current.at, view: latest.current.view };
        tapFeedback();
      },
      onPanResponderMove: (_, g) => {
        // A touch that hasn't travelled is a touch, not a placement.
        if (!start.current || Math.hypot(g.dx, g.dy) < 2) return;
        latest.current.onMove(shiftOnScreen(start.current.at, g.dx, g.dy, start.current.view));
      },
      onPanResponderRelease: () => {
        start.current = null;
        tapFeedback();
      },
      onPanResponderTerminate: () => {
        start.current = null;
      },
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

  legLabel: {
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: mapOverlay.labelScrim,
  },
  legYards: { ...typography.figure, color: colors.textInverse },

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
  pillText: { ...typography.label, color: colors.textInverse },
  pressed: { opacity: 0.6 },
  attribution: {
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: mapOverlay.attributionScrim,
  },
  attributionText: { ...typography.count, color: colors.textInverse },
});
