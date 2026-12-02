import { Platform, useWindowDimensions } from 'react-native';

/**
 * The web version on a computer's screen (author's screenshot, 2 December
 * 2026: on a 2000 px window the search bar, the panels and Settings ran from
 * edge to edge). From `WIDE_MIN_PX` wide, they become a column on the left,
 * `SIDE_COLUMN_PX` wide, with the map beside it — as Google Maps on a
 * computer. A phone, in either orientation, keeps its layout.
 */
export const WIDE_MIN_PX = 900;
export const SIDE_COLUMN_PX = 440;

export function useWideScreen(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= WIDE_MIN_PX;
}
