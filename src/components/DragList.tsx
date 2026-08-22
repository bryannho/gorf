import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  PanResponder,
  StyleSheet,
  View,
  type GestureResponderHandlers,
} from 'react-native';

export type DragHandleProps = {
  /** Spread onto the handle — a drag starts here and nowhere else. */
  handlers: GestureResponderHandlers;
  /** Spread onto the same element — makes the handle usable without a drag. */
  a11y: {
    accessible: true;
    accessibilityRole: 'adjustable';
    accessibilityLabel: string;
    accessibilityHint: string;
    accessibilityActions: { name: 'increment' | 'decrement' }[];
    onAccessibilityAction: (event: { nativeEvent: { actionName: string } }) => void;
  };
};

type DragListProps<T> = {
  data: T[];
  keyOf: (item: T) => string;
  /**
   * Every row is exactly this tall. The drag is index arithmetic rather than
   * measurement, which is what keeps this a hundred lines instead of a dependency.
   */
  rowHeight: number;
  /** Fired once, on drop, with the settled order. */
  onReorder: (next: T[]) => void;
  /**
   * Raised while a row is under the finger. Callers **must** use it to switch off
   * any enclosing ScrollView: on iOS the scroll view's native pan is outside the JS
   * responder system, so capturing the touch is not enough to stop it — the list
   * scrolls out from under the row instead of reordering it.
   */
  onDragChange?: (dragging: boolean) => void;
  /** Spoken name of a row, for the handle's accessibility label. */
  labelOf: (item: T) => string;
  renderItem: (args: {
    item: T;
    index: number;
    dragging: boolean;
    handle: DragHandleProps;
  }) => ReactNode;
};

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value));
}

/** Pull `from` out and drop it at `to`, shifting everything between. */
function moveItem<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [lifted] = next.splice(from, 1);
  if (lifted === undefined) return items;
  next.splice(to, 0, lifted);
  return next;
}

/**
 * How far a settled row slides while another is being dragged over it. The dragged
 * row stays in the layout at its original index and moves under the finger, so every
 * row it passes has to step out of the way by exactly one slot.
 */
function shiftSlots(index: number, from: number, to: number): number {
  if (from < to) return index > from && index <= to ? -1 : 0;
  if (from > to) return index >= to && index < from ? 1 : 0;
  return 0;
}

/**
 * A vertical drag-to-reorder list, hand-rolled on RN's own `PanResponder`.
 *
 * Reordering used to be a pair of ↑/↓ buttons per row, which costs one round trip per
 * step — moving a wedge up six places was six taps and six writes. A drag is one
 * gesture and one write.
 *
 * No dependency: `react-native-draggable-flatlist` would also pull in
 * `react-native-gesture-handler` and `reanimated`, which is a lot of surface for one
 * screen (plan §2.1 — "can we hand-roll this in 40 lines?"). Fixed row heights make
 * the maths trivial, and this list is a dozen rows on a settings screen, never long.
 *
 * **The handle is also an `adjustable` control.** A drag says nothing to a screen
 * reader, so VoiceOver swipe-up/swipe-down moves the row a slot at a time — the
 * capability the arrow buttons provided is kept, it just stopped being the only way.
 */
export function DragList<T>({
  data,
  keyOf,
  rowHeight,
  onReorder,
  onDragChange,
  labelOf,
  renderItem,
}: DragListProps<T>) {
  const [items, setItems] = useState<T[]>(data);
  /** `from` is fixed for the gesture; `to` is where the finger currently hovers. */
  const [drag, setDrag] = useState<{ key: string; from: number; to: number } | null>(null);

  const translateY = useRef(new Animated.Value(0)).current;

  // Everything the gesture closures read lives in a ref, so a PanResponder built
  // once stays correct as props and order change under it.
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const keyOfRef = useRef(keyOf);
  keyOfRef.current = keyOf;
  const onReorderRef = useRef(onReorder);
  onReorderRef.current = onReorder;
  const rowHeightRef = useRef(rowHeight);
  rowHeightRef.current = rowHeight;
  const onDragChangeRef = useRef(onDragChange);
  onDragChangeRef.current = onDragChange;
  const dragRef = useRef<{ key: string; from: number; to: number } | null>(null);

  // An add, a remove or a reset lands here — but never mid-gesture, or the row under
  // the finger would change identity halfway through the drag.
  useEffect(() => {
    if (dragRef.current === null) setItems(data);
  }, [data]);

  const commit = useCallback(() => {
    const active = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    translateY.setValue(0);
    onDragChangeRef.current?.(false);
    if (!active || active.to === active.from) return;

    const next = moveItem(itemsRef.current, active.from, active.to);
    setItems(next);
    onReorderRef.current(next);
  }, [translateY]);

  /** One responder per row, built once and reused — rebuilding mid-gesture drops it. */
  const responders = useRef(new Map<string, GestureResponderHandlers>());
  const handlersFor = useCallback(
    (key: string): GestureResponderHandlers => {
      const existing = responders.current.get(key);
      if (existing) return existing;

      const created = PanResponder.create({
        // The handle owns the gesture outright; the row underneath stays tappable.
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        // …and it has to *capture*, or the enclosing ScrollView wins the vertical
        // pan and the list scrolls out from under the row instead of reordering it.
        // Capture claims the touch on the way down, before the scroll view sees it.
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        // Nothing may take the gesture back mid-drag — the scroll view asks. This
        // covers Android; iOS needs `onDragChange` to disable the scroll view too.
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          const from = itemsRef.current.findIndex((item) => keyOfRef.current(item) === key);
          if (from < 0) return;
          translateY.setValue(0);
          dragRef.current = { key, from, to: from };
          setDrag({ key, from, to: from });
          onDragChangeRef.current?.(true);
        },
        onPanResponderMove: (_event, gesture) => {
          const active = dragRef.current;
          if (!active) return;
          // The lifted row follows the finger without a re-render…
          translateY.setValue(gesture.dy);
          // …and the rest of the list only re-renders when a slot boundary is crossed.
          const to = clamp(
            active.from + Math.round(gesture.dy / rowHeightRef.current),
            0,
            itemsRef.current.length - 1,
          );
          if (to !== active.to) {
            dragRef.current = { ...active, to };
            setDrag({ ...active, to });
          }
        },
        onPanResponderRelease: commit,
        onPanResponderTerminate: commit,
      }).panHandlers;

      responders.current.set(key, created);
      return created;
    },
    [commit, translateY],
  );

  /** Used by both the keyboard/VoiceOver path and, indirectly, the drag. */
  const moveByOne = useCallback((key: string, direction: -1 | 1) => {
    const from = itemsRef.current.findIndex((item) => keyOfRef.current(item) === key);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= itemsRef.current.length) return;
    const next = moveItem(itemsRef.current, from, to);
    setItems(next);
    onReorderRef.current(next);
  }, []);

  return (
    <View>
      {items.map((item, index) => {
        const key = keyOf(item);
        const dragging = drag?.key === key;
        const shift = drag && !dragging ? shiftSlots(index, drag.from, drag.to) * rowHeight : 0;

        const handle: DragHandleProps = {
          handlers: handlersFor(key),
          a11y: {
            accessible: true,
            accessibilityRole: 'adjustable',
            accessibilityLabel: `Reorder ${labelOf(item)}, position ${index + 1} of ${items.length}`,
            accessibilityHint: 'Swipe up or down to move this club',
            accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
            onAccessibilityAction: (event) => {
              // "Increment" is swipe-up, which should move the club *earlier* in the
              // bag — up the list, not up the index.
              moveByOne(key, event.nativeEvent.actionName === 'increment' ? -1 : 1);
            },
          },
        };

        return (
          <Animated.View
            key={key}
            style={[
              styles.row,
              { height: rowHeight },
              dragging
                ? [styles.lifted, { transform: [{ translateY }] }]
                : { transform: [{ translateY: shift }] },
            ]}
          >
            {renderItem({ item, index, dragging, handle })}
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { justifyContent: 'center' },
  // Above its neighbours on both platforms while it is under the finger.
  lifted: { zIndex: 2, elevation: 2 },
});
