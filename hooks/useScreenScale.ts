import { useWindowDimensions } from "react-native";

/**
 * Screen height (in dp) the entry screen was designed against. Phones at or
 * above this height get scale 1, so nothing changes for them.
 */
const REFERENCE_HEIGHT = 800;

/** Never shrink spacing and text below 75% of the designed size. */
const MIN_SCALE = 0.75;

/**
 * Returns a 0.75 to 1 scale factor based on the window height, so components
 * can shrink their text and spacing on short phones instead of being pushed
 * down onto the controls below them. Uses useWindowDimensions, so it also
 * updates on rotation, foldables and split screen.
 */
export function useScreenScale() {
  const { width, height } = useWindowDimensions();
  const scale = Math.min(1, Math.max(MIN_SCALE, height / REFERENCE_HEIGHT));
  return { width, height, scale };
}
