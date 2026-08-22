import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, sizes, spacing, typography } from '../../theme';
import { CLUB_LABELS, CLUB_LONG_LABELS, type Club } from '../../types/domain';
import type { Metric } from '../../types/stats';
import { EyebrowRule } from '../EyebrowRule';
import { barFraction, hasValue, metricText } from './statsDisplay';

type ClubRowsProps<T> = {
  title: string;
  /** Right-hand slot on the eyebrow rule — "busiest first". */
  count?: string | null;
  /** Ordered by the RPC — busiest club first, which is the useful default. */
  items: T[];
  clubOf: (item: T) => Club;
  /** The rate the bar draws. */
  metricOf: (item: T) => Metric;
  attemptsOf: (item: T) => number;
  /** The ramp colour for this club's bar — usually keyed off how good the rate is. */
  colorOf: (item: T) => string;
  /** A short trailing note, e.g. this club's dominant miss. */
  noteOf?: (item: T) => string | null;
  /** What the bar's percentage measures — used in the row's spoken label. */
  measureLabel: string;
  /** The detail revealed when a row is opened. Omit to make rows inert. */
  renderDetail?: (item: T) => ReactNode;
  /** Shown in place of everything when no club data exists at all. */
  empty: ReactNode;
  /** Rows shown before "Show all". The rest are one tap away. */
  initialCount?: number;
};

/**
 * The club breakdown on the Driving and Approach tabs (§19, §20), as rows.
 *
 * This used to be one card per club behind a dropdown: a golfer with a full bag got
 * ten near-identical blocks and read none of them, so the default showed one at a
 * time and the comparison — which is the entire point of a club breakdown — was
 * hidden behind a modal.
 *
 * Rows put the whole bag in the space one card took, and comparison is back to being
 * free. Nothing was dropped to get there: tapping a row opens that club's full detail
 * in place, so proximity, miss tendency and the error rates are still one tap away
 * rather than one modal away.
 *
 * Both tabs share this, so picking a club on Driving and finding a different
 * interaction on Approach can't happen.
 */
export function ClubRows<T>({
  title,
  count = 'busiest first',
  items,
  clubOf,
  metricOf,
  attemptsOf,
  colorOf,
  noteOf,
  measureLabel,
  renderDetail,
  empty,
  initialCount = 5,
}: ClubRowsProps<T>) {
  const [expanded, setExpanded] = useState(false);
  const [openClub, setOpenClub] = useState<Club | null>(null);

  if (items.length === 0) {
    return (
      <View>
        <EyebrowRule title={title} />
        {empty}
      </View>
    );
  }

  const shown = expanded ? items : items.slice(0, initialCount);
  const hidden = items.length - shown.length;

  return (
    <View>
      <EyebrowRule title={title} count={count} />
      <View style={styles.list}>
        {shown.map((item) => {
          const club = clubOf(item);
          const metric = metricOf(item);
          const open = openClub === club;
          const note = noteOf?.(item) ?? null;
          const fraction = barFraction(metric);

          return (
            <View key={club}>
              <Pressable
                disabled={!renderDetail}
                onPress={() => setOpenClub(open ? null : club)}
                accessibilityRole={renderDetail ? 'button' : undefined}
                accessibilityState={renderDetail ? { expanded: open } : undefined}
                accessibilityLabel={[
                  CLUB_LONG_LABELS[club],
                  `${measureLabel} ${metricText(metric)}`,
                  `${attemptsOf(item)} shots`,
                  note,
                ]
                  .filter(Boolean)
                  .join(', ')}
                accessibilityHint={renderDetail ? 'Opens this club’s full breakdown' : undefined}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <Text style={styles.badge} numberOfLines={1}>
                  {CLUB_LABELS[club]}
                </Text>
                <View style={styles.track}>
                  {fraction === null ? null : (
                    <View
                      style={[
                        styles.fill,
                        {
                          width: `${Math.max(0, Math.min(1, fraction)) * 100}%`,
                          backgroundColor: colorOf(item),
                        },
                      ]}
                    />
                  )}
                </View>
                <Text style={[styles.value, !hasValue(metric) && styles.valueEmpty]}>
                  {metricText(metric)}
                </Text>
                <Text style={styles.count}>{attemptsOf(item)}</Text>
                {noteOf ? (
                  <Text style={styles.note} numberOfLines={1}>
                    {note ?? ''}
                  </Text>
                ) : null}
              </Pressable>
              {open && renderDetail ? (
                <View style={styles.detail}>{renderDetail(item)}</View>
              ) : null}
            </View>
          );
        })}
      </View>

      {hidden > 0 || expanded ? (
        <Pressable
          onPress={() => setExpanded((prev) => !prev)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.more, pressed && styles.pressed]}
        >
          <Text style={styles.moreText}>
            {expanded ? 'Show fewer' : `Show all ${items.length} clubs`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderTopWidth: sizes.ruleWidth, borderTopColor: colors.border },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    height: 30,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  badge: { ...typography.figure, color: colors.text, width: 34, textTransform: 'uppercase' },
  track: {
    flex: 1,
    height: sizes.barTrack - 1,
    borderRadius: 2,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden',
  },
  fill: { height: '100%', borderRadius: 2 },
  value: { ...typography.figure, color: colors.text, width: 40, textAlign: 'right' },
  valueEmpty: { color: colors.borderStrong },
  count: { ...typography.count, color: colors.textMuted, width: 22, textAlign: 'right' },
  note: {
    ...typography.count,
    color: colors.badInk,
    width: 62,
    textAlign: 'right',
    textTransform: 'uppercase',
  },
  detail: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surfaceAlt,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
    gap: spacing.md,
  },
  more: {
    paddingTop: spacing.sm,
    minHeight: 34,
    justifyContent: 'center',
  },
  moreText: { ...typography.count, color: colors.textMuted, textTransform: 'uppercase' },
  pressed: { opacity: 0.6 },
});
