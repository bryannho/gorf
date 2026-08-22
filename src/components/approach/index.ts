/** Approach analytics pieces (§9, §20). Shared by the Approach tab and its drill-down. */
export { ApproachClubCard } from './ApproachClubCard';
export { ApproachMatrixGrid, describeCentroid } from './ApproachMatrixGrid';
export { DirectionalityStrip, type DirectionalitySet } from './DirectionalityStrip';
export { ErrorMix } from './ErrorMix';
export {
  countLabel,
  formatFeet,
  formatShare,
  isEmpty,
  proximitySampleLabel,
  proximitySampleShort,
} from './format';
export {
  cellAccessibilityLabel,
  cellSampleLabel,
  cellStatus,
  heatLevel,
  HEAT_FULL_SHARE,
  HEAT_LEGEND,
  MATRIX_ROWS,
  type CellStatus,
  type HeatLevel,
} from './matrixHeat';
