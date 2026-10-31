import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { groupLink, groupShareLink, type GroupCard } from '../api/groups';
import { standingsWithGuests, withLocalRound } from '../group/standings';
import { useGroupCard } from '../hooks/useGroupCard';
import { useSafetyActions } from '../hooks/useSafetyActions';
import { formatToPar } from '../round/scoring';
import type { ActiveRound } from '../round/types';
import { colors, hitSize, sizes, spacing, typography } from '../theme';
import { Board, BoardCaption } from './Board';
import { Button } from './Button';
import { ErrorText } from './ErrorText';
import { EyebrowRule } from './EyebrowRule';
import { GroupScorecardGrid, type GroupColumn } from './GroupScorecardGrid';
import { LoadingView } from './LoadingView';
import { QrCode } from './QrCode';
import { toParTone } from './shotTone';

type GroupCardViewProps = {
  groupId: string;
  /** The round on this phone, when it is in the group — its column comes from local state. */
  round: ActiveRound | null;
  myUserId: string | null;
  /** Rendered under the card — guest entry, leave button. */
  children?: (card: GroupCard) => ReactNode;
};

/**
 * The live group card (B3), shared by the in-round screen and Round Detail.
 *
 * The board is the leaderboard — position, golfer, to par, thru — because that is the
 * question a group asks between shots. The full card sits under it, holes down the
 * side and a column each. While the group is open the code, the QR and the link are
 * on the card too, so the fourth player can join from the first tee.
 */
export function GroupCardView({ groupId, round, myUserId, children }: GroupCardViewProps) {
  const { card: serverCard, loading, error } = useGroupCard(groupId);
  const { confirmBlock, report } = useSafetyActions();

  const card = useMemo(() => (serverCard ? withLocalRound(serverCard, round) : null), [serverCard, round]);
  const table = useMemo(() => (card ? standingsWithGuests(card, myUserId) : []), [card, myUserId]);

  if (loading && !card) return <LoadingView label="Loading the group" />;
  if (!card) return <ErrorText message={error ?? 'The group card could not be read.'} />;

  // Holes and pars from any member — everyone shares the course; tees can differ, and
  // a hole's par almost never does.
  const holeMap = new Map<number, number>();
  card.members.forEach((m) => m.holes.forEach((h) => holeMap.set(h.holeNumber, h.par)));
  const holes = [...holeMap.entries()]
    .sort(([a], [b]) => a - b)
    .map(([holeNumber, par]) => ({ holeNumber, par }));

  const memberColumns: GroupColumn[] = card.members.map((m) => ({
    key: m.roundId,
    label: m.userId === myUserId ? 'You' : (m.username ?? m.name ?? 'Golfer'),
    // An unfinished hole stays blank on the card, never a "1" for the tee shot.
    scores: Object.fromEntries(m.holes.map((h) => [h.holeNumber, h.complete ? h.score : null])),
  }));
  // Guests go last, after everyone who keeps their own round (B4).
  const guestColumns: GroupColumn[] = card.guests.map((g) => ({
    key: g.id,
    label: g.name,
    guest: true,
    scores: Object.fromEntries(g.holes.map((h) => [h.holeNumber, h.strokes])),
  }));
  const columns = [...memberColumns, ...guestColumns];

  function onMember(userId: string, username: string | null) {
    const person = { userId, username };
    Alert.alert(username ? `@${username}` : 'Golfer', undefined, [
      { text: 'Report', onPress: () => report(person) },
      { text: 'Block', style: 'destructive', onPress: () => confirmBlock(person) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  return (
    <View>
      <Board>
        {table.map((row, index) => (
          <View key={row.key} style={styles.standing}>
            <Text style={styles.position}>{row.toPar === null ? '–' : index + 1}</Text>
            <Text style={[styles.player, row.isMe && styles.me]} numberOfLines={1}>
              {row.label}
            </Text>
            <Text style={styles.thru}>{row.finished ? 'F' : `THRU ${row.thru}`}</Text>
            <Text style={[styles.toPar, { color: toParTone(row.toPar, { onInk: true }) }]}>
              {formatToPar(row.toPar)}
            </Text>
          </View>
        ))}
        <BoardCaption>
          {card.members.length} of {card.maxMembers}
          {card.guests.length > 0 ? ` + ${card.guests.length} ${card.guests.length === 1 ? 'guest' : 'guests'}` : ''}
          {' · each phone keeps its own round · updates as phones sync'}
        </BoardCaption>
      </Board>

      {error ? <ErrorText message={error} /> : null}

      {card.open ? (
        <>
          <EyebrowRule title="Join code" count={`${card.members.length} of ${card.maxMembers}`} />
          <View style={styles.invite}>
            <Text style={styles.code} selectable>
              {card.joinCode}
            </Text>
            <QrCode value={groupLink(card.joinCode)} size={sizes.qrCode} />
            <Button
              title="Share link"
              variant="secondary"
              size="sm"
              onPress={() =>
                void Share.share({
                  message: `Join my group on gorf — code ${card.joinCode}\n${groupShareLink(card.joinCode)}`,
                })
              }
            />
          </View>
        </>
      ) : null}

      <EyebrowRule title="Card" count={`${columns.length} ${columns.length === 1 ? 'player' : 'players'}`} />
      <GroupScorecardGrid holes={holes} columns={columns} />

      <EyebrowRule title="Players" />
      {card.members.map((m) => {
        const mine = m.userId === myUserId;
        return (
          <Pressable
            key={m.roundId}
            disabled={mine}
            onPress={() => onMember(m.userId, m.username)}
            accessibilityRole="button"
            accessibilityLabel={mine ? 'You' : `@${m.username ?? 'golfer'}. Report or block.`}
            style={({ pressed }) => [styles.playerRow, pressed && styles.pressed]}
          >
            <Text style={styles.playerName}>{mine ? 'You' : `@${m.username ?? 'golfer'}`}</Text>
            <Text style={styles.playerTees}>{m.teeSetName.toUpperCase()} TEES</Text>
            {mine ? null : <Text style={styles.playerAction}>···</Text>}
          </Pressable>
        );
      })}

      {children ? children(card) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  standing: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  position: { ...typography.figure, color: colors.textInverseMuted, width: spacing.lg },
  player: { ...typography.itemTitle, color: colors.textInverseMuted, flex: 1 },
  me: { color: colors.textInverse },
  thru: { ...typography.label, color: colors.textInverseMuted },
  toPar: { ...typography.statValueSm, minWidth: spacing.xxxl, textAlign: 'right' },
  invite: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
  code: { ...typography.statValue, color: colors.text, letterSpacing: spacing.xs },
  playerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: hitSize.min,
    borderBottomWidth: sizes.ruleWidth,
    borderBottomColor: colors.border,
  },
  pressed: { backgroundColor: colors.surfaceAlt },
  playerName: { ...typography.bodyStrong, color: colors.text, flex: 1 },
  playerTees: { ...typography.label, color: colors.textMuted },
  playerAction: { ...typography.figure, color: colors.textMuted },
});
