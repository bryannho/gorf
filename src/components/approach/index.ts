/** Approach analytics pieces (§9, §20). Shared by the Approach tab and its drill-down. */
export { ApproachClubCard } from './ApproachClubCard';
export { ApproachMatrixGrid } from './ApproachMatrixGrid';
export { DirectionalityStrip, type DirectionalitySet } from './DirectionalityStrip';
export { ErrorMix } from './ErrorMix';
export {
  countLabel,
  formatFeet,
  formatShare,
  isEmpty,
  proximitySampleLabel,
  sampleLabel,
} from './format';
export {
  cellAccessibilityLabel,
  cellSampleLabel,
  cellStatus,
  heatEnabled,
  heatLevel,
  HEAT_FULL_SHARE,
  HEAT_LEGEND,
  MATRIX_ROWS,
  MIN_HEAT_ATTEMPTS,
  type CellStatus,
  type HeatLevel,
} from './matrixHeat';
