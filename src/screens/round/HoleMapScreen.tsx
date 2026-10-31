import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polygon as MapPolygon, Polyline, type Camera, type LatLng as MapLatLng } from 'react-native-maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Board } from '../../components/Board';
import { tapFeedback } from '../../components/shot-entry/feedback';
import { holeGeometry, type Polygon } from '../../geo/courseGeometry';
import {
  bearingDeg,
  hazardsOnLine,
  holeCamera,
  holePath,
  mapOrigin,
  measuredHoleYards,
  suggestedTarget,
  targetDistances,
  type HazardOnLine,
} from '../../geo/holeMap';
import { distanceM, type LatLng } from '../../geo/math';
import { greenYardages } from '../../geo/yardage';
import { useActiveRound } from '../../hooks/useActiveRound';
import { useRoundGeo } from '../../hooks/useRoundGeo';
import type { RoundStackParamList } from '../../navigation/types';
import type { Shot, StartPosition } from '../../types/domain';
import { colors, hitSize, mapOverlay, radii, sizes, spacing, typography } from '../../theme';

type Props = NativeStackScreenProps<RoundStackParamList, 'HoleMap'>;

const toMap = (p: LatLng): MapLatLng => ({ latitude: p.lat, longitude: p.lng });
const fromMap = (p: MapLatLng): LatLng => ({ lat: p.latitude, lng: p.longitude });
const ringsToMap = (poly: Polygon) => ({
  outer: (poly[0] ?? []).map(toMap),
  holes: poly.slice(1).map((ring) => ring.map(toMap)),
});

const HAZARD_LABEL: Record<HazardOnLine['kind'], string> = { BUNKER: 'BUNKER', WATER: 'WATER' };
const SIDE_LABEL: Record<HazardOnLine['side'], string> = { LEFT: 'LEFT', RIGHT: 'RIGHT', CENTRE: 'ACROSS' };
/** Rows of hazards the board has room for before it starts covering the hole. */
const MAX_HAZARD_ROWS = 4;

/**
 * The hole the way a yardage book draws it: tee at the bottom, green at the top, the
 * whole hole in view. Only an unmapped hole (no hole line, so no tee) falls back to
 * framing the golfer and the green.
 */
function cameraFor(path: LatLng[] | null, from: LatLng | null, to: LatLng | null): Camera | null {
  if (path) {
    const { center, heading, altitude } = holeCamera(path);
    return { center: toMap(center), heading, pitch: 0, altitude, zoom: 17 };
  }
  return shotCamera(from, to);
}

/** Heading-up from the golfer to the green, for a hole with no mapped line. */
function shotCamera(from: LatLng | null, to: LatLng | null): Camera | null {
  const a = from ?? to;
  const b = to ?? from;
  if (!a || !b) return null;
  const length = distanceM(a, b);
  return {
    center: toMap({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 }),
    heading: from && to ? bearingDeg(from, to) : 0,
    pitch: 0,
    // Apple Maps frames by altitude. The map is the space above the board, about
    // two thirds of a portrait phone, and 2.4× the shot's length fits it there with
    // a margin at both ends (measured on an iPhone 17 Pro simulator).
    altitude: Math.max(300, length * 2.4),
    zoom: 17,
  };
}

/**
 * The hole map (gps-and-social-spec.md A3, Phase 13): satellite, the OSM features in
 * the Yardage Book ramp, a target to drag, and the bunkers and water on the way.
 *
 * It opens over the tracker and closes back to it, and the tracker underneath comes
 * back exactly as it was left. The one write this screen makes is a dragged shot dot
 * (Phase 14), which corrects that shot's position and nothing else.
 */
export function HoleMapScreen({ navigation, route }: Props) {
  const { holeNumber } = route.params;
  const { round, dispatch } = useActiveRound();
  const { fix, geometry } = useRoundGeo();
  const insets = useSafeAreaInsets();
  const mapRef = useRef<MapView>(null);

  const hole = round?.holes[holeNumber];
  const geo = holeGeometry(geometry, holeNumber);
  const green = hole?.green ?? geo?.greenCentre ?? null;
  const path = holePath(geo, green);
  // The card's yardage when the tee set has one; otherwise the mapped hole, measured.
  const holeYards = hole?.yardage ?? measuredHoleYards(path);
  // A target the golfer placed. Until they do, the suggestion stands in for it.
  const [placedTarget, setPlacedTarget] = useState<LatLng | null>(null);

  useLayoutEffect(() => {
    navigation.setOptions({ title: `Hole ${holeNumber}` });
  }, [navigation, holeNumber]);

  const origin = mapOrigin(fix, geo, green);
  const suggested = suggestedTarget({
    par: hole?.par ?? 4,
    path,
    green,
    // From the tee, the suggestion is the tee shot; from the fairway, the next one.
    origin: origin && !origin.fromTee ? origin.point : null,
    fairways: geo?.fairways ?? [],
  });
  const target = placedTarget ?? suggested;
  const yardages = greenYardages(
    origin?.point ?? null,
    green,
    green?.source === 'OSM' ? geo?.greenPolygons ?? [] : [],
  );
  // You → (target →) green: the line every figure on the board is measured along.
  const playPath: LatLng[] = origin ? [origin.point, ...(target ? [target] : []), ...(green ? [green] : [])] : [];
  const hazards =
    origin && playPath.length >= 2
      ? hazardsOnLine(origin.point, playPath, [
          { kind: 'BUNKER', polygons: geo?.bunkers ?? [] },
          { kind: 'WATER', polygons: geo?.water ?? [] },
        ])
      : [];
  const toTarget = origin && target ? targetDistances(origin.point, target, green) : null;

  // Frame the hole once, as soon as there is something to frame. Never again: the
  // golfer may have panned, and yanking the map back on the next GPS fix is hostile.
  const [initialCamera] = useState(() =>
    cameraFor(path, origin?.point ?? null, green ?? geo?.holeLine?.[geo.holeLine.length - 1] ?? null),
  );
  // Framed by the hole line when there is one, so a camera made before the course
  // map arrived (golfer → green) is replaced once, by the tee-at-the-bottom view.
  const framedByHole = useRef(initialCamera !== null && path !== null);
  const framed = useRef(initialCamera !== null);
  useEffect(() => {
    if (framedByHole.current || (framed.current && !path)) return;
    const camera = cameraFor(path, origin?.point ?? null, green ?? null);
    if (!camera) return;
    framed.current = true;
    framedByHole.current = path !== null;
    mapRef.current?.setCamera(camera);
  }, [path, origin, green]);

  const onSetTarget = (p: LatLng) => {
    tapFeedback();
    setPlacedTarget(p);
  };

  // Each leg's yardage, drawn halfway along it.
  const legs =
    origin && target
      ? [
          { key: 'to-target', a: origin.point, b: target, yards: toTarget?.carry ?? null },
          // A target on the green has no second leg to label.
          ...(green && (toTarget?.remaining ?? 0) > 0
            ? [{ key: 'to-green', a: target, b: green, yards: toTarget?.remaining ?? null }]
            : []),
        ]
      : [];

  // Shots played from a known spot, as numbered dots. Dragging one is the only way a
  // position is corrected (A4) — the shot's own fields are untouched, and the shot
  // before it gets a new distance for free, since distances are derived.
  const placed = (hole?.shots ?? []).filter(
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
    <View style={styles.container}>
      {/* The map gets the space above the board rather than running under it: a
          camera centres on the whole map view, so anything under the board, the
          golfer's end of the shot included, would be framed and then hidden. */}
      <View style={styles.mapArea}>
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFill}
          mapType="satellite"
          initialCamera={initialCamera ?? undefined}
          showsUserLocation
          showsCompass={false}
          showsPointsOfInterests={false}
          pitchEnabled={false}
          toolbarEnabled={false}
          onPress={(e) => onSetTarget(fromMap(e.nativeEvent.coordinate))}
        >
          {geo?.fairways.map((poly, i) => (
            <MapPolygon
              key={`fw-${i}`}
              coordinates={ringsToMap(poly).outer}
              holes={ringsToMap(poly).holes}
              strokeColor={mapOverlay.fairwayStroke}
              fillColor={mapOverlay.fairwayFill}
              strokeWidth={sizes.mapStroke}
            />
          ))}
          {geo?.tees.map((poly, i) => (
            <MapPolygon
              key={`tee-${i}`}
              coordinates={ringsToMap(poly).outer}
              strokeColor={mapOverlay.teeStroke}
              fillColor={mapOverlay.teeFill}
              strokeWidth={sizes.mapStroke}
            />
          ))}
          {geo?.water.map((poly, i) => (
            <MapPolygon
              key={`water-${i}`}
              coordinates={ringsToMap(poly).outer}
              holes={ringsToMap(poly).holes}
              strokeColor={mapOverlay.waterStroke}
              fillColor={mapOverlay.waterFill}
              strokeWidth={sizes.mapStroke}
            />
          ))}
          {geo?.bunkers.map((poly, i) => (
            <MapPolygon
              key={`bunker-${i}`}
              coordinates={ringsToMap(poly).outer}
              strokeColor={mapOverlay.bunkerStroke}
              fillColor={mapOverlay.bunkerFill}
              strokeWidth={sizes.mapStroke}
            />
          ))}
          {geo?.greenPolygons.map((poly, i) => (
            <MapPolygon
              key={`green-${i}`}
              coordinates={ringsToMap(poly).outer}
              strokeColor={mapOverlay.greenStroke}
              fillColor={mapOverlay.greenFill}
              strokeWidth={sizes.mapStroke}
            />
          ))}
          {geo?.holeLine ? (
            <Polyline
              coordinates={geo.holeLine.map(toMap)}
              strokeColor={mapOverlay.holeLine}
              strokeWidth={sizes.mapStroke}
            />
          ) : null}
          {origin && target ? (
            <Polyline
              coordinates={[toMap(origin.point), toMap(target)]}
              strokeColor={mapOverlay.playLine}
              strokeWidth={sizes.mapStroke}
            />
          ) : null}
          {target && green && (toTarget?.remaining ?? 0) > 0 ? (
            <Polyline
              coordinates={[toMap(target), toMap(green)]}
              strokeColor={mapOverlay.nextLine}
              strokeWidth={sizes.mapStroke}
              lineDashPattern={sizes.mapDash}
            />
          ) : null}
          {legs.map((leg) =>
            leg.yards === null ? null : (
              <Marker
                // Keyed by value: a marker's image is a snapshot, so new text needs a new marker.
                key={`${leg.key}-${leg.yards}`}
                coordinate={toMap({ lat: (leg.a.lat + leg.b.lat) / 2, lng: (leg.a.lng + leg.b.lng) / 2 })}
                anchor={{ x: 0.5, y: 0.5 }}
                tracksViewChanges={false}
                tappable={false}
              >
                <View style={styles.legLabel}>
                  <Text style={styles.legYards}>{leg.yards}</Text>
                </View>
              </Marker>
            ),
          )}
          {green && green.source !== 'OSM' ? (
            // A centre with no outline — pin, crowd or the golfer's own mark — still
            // gets drawn, so the line has somewhere visible to end.
            <Marker coordinate={toMap(green)} anchor={{ x: 0.5, y: 0.5 }} tracksViewChanges={false}>
              <View style={styles.greenDot} />
            </Marker>
          ) : null}
          {placed.map((shot) => (
            <Marker
              key={shot.id}
              coordinate={toMap(shot.startPosition)}
              anchor={{ x: 0.5, y: 0.5 }}
              draggable
              onDragEnd={(e) => moveShot(shot, fromMap(e.nativeEvent.coordinate))}
              tracksViewChanges={false}
              accessibilityLabel={`Shot ${shot.shotNumber}. Drag to correct where it was played from.`}
            >
              <View style={styles.targetHit}>
                <View style={styles.shotDot}>
                  <Text style={styles.shotNumber}>{shot.shotNumber}</Text>
                </View>
              </View>
            </Marker>
          ))}
          {target ? (
            <Marker
              coordinate={toMap(target)}
              anchor={{ x: 0.5, y: 0.5 }}
              draggable
              // Live while dragging, so both legs' yardages follow the finger.
              onDrag={(e) => setPlacedTarget(fromMap(e.nativeEvent.coordinate))}
              onDragEnd={(e) => onSetTarget(fromMap(e.nativeEvent.coordinate))}
              tracksViewChanges={false}
              accessibilityLabel="Target. Drag to move it."
            >
              <View style={styles.targetHit}>
                <View style={styles.target} />
              </View>
            </Marker>
          ) : null}
        </MapView>

        {/* The hole's length, up top, the way a yardage book page is headed. */}
        <View style={styles.holeChip} pointerEvents="none">
          <Text style={styles.holeChipLabel}>{`HOLE ${holeNumber} · PAR ${hole?.par ?? '—'}`}</Text>
          <Text style={styles.holeChipYards}>{holeYards === null ? '—' : `${holeYards}Y`}</Text>
        </View>

        {/* ODbL: the map has to say where its outlines came from (A1). */}
        {mapped ? (
          <View style={styles.attribution} pointerEvents="none">
            <Text style={styles.attributionText}>© OpenStreetMap contributors</Text>
          </View>
        ) : null}
      </View>

      <Board style={StyleSheet.flatten([styles.board, { marginBottom: Math.max(insets.bottom, spacing.md) }])}>
        <View style={styles.row}>
          <Text style={styles.boardLabel}>
            {origin ? (origin.fromTee ? 'FROM THE TEE' : 'FROM YOU') : 'NO POSITION'}
          </Text>
          <View style={styles.figures}>
            {yardages.front !== null ? <Figure label="F" value={yardages.front} /> : null}
            <Figure label="M" value={yardages.middle} emphasis />
            {yardages.back !== null ? <Figure label="B" value={yardages.back} /> : null}
          </View>
        </View>

        {toTarget ? (
          // Always a full touch-target tall, so RESET appearing doesn't grow the board
          // and shrink (and so re-frame) the map above it.
          <View style={[styles.row, styles.targetRow]}>
            <Text style={styles.boardLabel}>{placedTarget ? 'TARGET' : 'SUGGESTED'}</Text>
            <View style={styles.figures}>
              <Figure label="TO IT" value={toTarget.carry} />
              <Figure label="THEN" value={toTarget.remaining} />
              {placedTarget ? (
                <Pressable
                  onPress={() => {
                    tapFeedback();
                    setPlacedTarget(null);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Back to the suggested target"
                  hitSlop={spacing.sm}
                  style={styles.clear}
                >
                  <Text style={styles.clearText}>RESET</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}
        <Text style={styles.hint}>Drag the target to move it, or tap the map to drop it there.</Text>

        {hazards.length > 0 ? (
          <View style={styles.hazards}>
            {hazards.slice(0, MAX_HAZARD_ROWS).map((h, i) => (
              <View key={`${h.kind}-${i}`} style={styles.row}>
                <Text style={[styles.boardLabel, h.kind === 'WATER' ? styles.water : styles.bunker]}>
                  {`${HAZARD_LABEL[h.kind]} · ${SIDE_LABEL[h.side]}`}
                </Text>
                <View style={styles.figures}>
                  <Figure label="REACH" value={h.reach} />
                  <Figure label="CARRY" value={h.carry} />
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {placed.length > 0 ? (
          <Text style={styles.hint}>Drag a numbered dot to fix where that shot was played from.</Text>
        ) : null}

        {!mapped && !green ? (
          <Text style={styles.hint}>This hole isn’t mapped yet. Mark its green from the tracker once you’re on it.</Text>
        ) : null}
      </Board>
    </View>
  );
}

function Figure({ label, value, emphasis = false }: { label: string; value: number | null; emphasis?: boolean }) {
  return (
    <View style={styles.figure}>
      <Text style={styles.figureLabel}>{label}</Text>
      <Text style={[emphasis ? styles.figureLg : styles.figureValue, value === null && styles.missing]}>
        {value === null ? '—' : value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surfaceInverse },
  mapArea: { flex: 1 },

  board: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  row: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.md },
  targetRow: { minHeight: hitSize.min, alignItems: 'center' },
  figures: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.lg },
  figure: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs },
  boardLabel: { ...typography.label, color: colors.textInverseMuted },
  figureLabel: { ...typography.count, color: colors.textInverseMuted },
  figureValue: { ...typography.figure, color: colors.textInverse },
  figureLg: { ...typography.figureLg, color: colors.textInverse },
  missing: { color: colors.textInverseMuted },
  hint: { ...typography.caption, color: colors.textInverseMuted },
  hazards: {
    gap: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: sizes.ruleWidth,
    borderTopColor: colors.textInverseMuted,
  },
  bunker: { color: colors.badOnInk },
  water: { color: colors.disasterOnInk },
  clear: { minHeight: hitSize.min, justifyContent: 'center' },
  clearText: { ...typography.label, color: colors.textInverse },

  holeChip: {
    position: 'absolute',
    left: spacing.sm,
    top: spacing.sm,
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: mapOverlay.labelScrim,
  },
  holeChipLabel: { ...typography.label, color: colors.textInverseMuted },
  holeChipYards: { ...typography.figureLg, color: colors.textInverse },
  legLabel: {
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: mapOverlay.labelScrim,
  },
  legYards: { ...typography.figure, color: colors.textInverse },

  // Top-right, across from the hole chip: the bottom is the tee, where the golfer's
  // own dot sits, and a credit there covers it.
  attribution: {
    position: 'absolute',
    right: spacing.sm,
    top: spacing.sm,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.sm,
    backgroundColor: mapOverlay.attributionScrim,
  },
  attributionText: { ...typography.count, color: colors.textInverse },

  // The drawn dot is small; the touchable square around it is a full hit target, so
  // dragging it does not need a steady hand.
  targetHit: { width: hitSize.min, height: hitSize.min, alignItems: 'center', justifyContent: 'center' },
  target: {
    width: sizes.mapDot,
    height: sizes.mapDot,
    borderRadius: radii.pill,
    backgroundColor: mapOverlay.markerFill,
    borderWidth: sizes.mapDotRing,
    borderColor: mapOverlay.markerRing,
  },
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
  greenDot: {
    width: sizes.mapDot,
    height: sizes.mapDot,
    borderRadius: radii.pill,
    borderWidth: sizes.mapDotRing,
    borderColor: mapOverlay.greenStroke,
    backgroundColor: mapOverlay.greenFill,
  },
});
