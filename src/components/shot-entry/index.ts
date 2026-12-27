/** Shot-entry primitives (§6.2). Check here before writing another picker or chip. */
export { BucketPicker } from './BucketPicker';
export { ClubPicker } from './ClubPicker';
export { shortGameClubOrder } from './clubOrder';
export { Disclosure } from './Disclosure';
export { EntryPanel } from './EntryPanel';
export { Matrix3x3 } from './Matrix3x3';
export { MissReasonChoices } from './MissQuestion';
export { OptionRow, type Option, type OptionTone } from './OptionRow';
export { ProximityField } from './ProximityField';
export { PurposeSwitcher } from './PurposeSwitcher';
export { QuickScorePanel } from './QuickScorePanel';
export { ShotFlagsBar } from './ShotFlagsBar';
export { ShotList } from './ShotList';
export { Stepper } from './Stepper';
export { ToggleChip } from './ToggleChip';
export { commitFeedback, tapFeedback, warnFeedback } from './feedback';
// Lives in the domain layer so screens outside shot-entry can use it too.
export { describeShot, shotClubLabel } from '../../round/shotDescription';
export { ApproachPanel } from './panels/ApproachPanel';
export { PuttPanel } from './panels/PuttPanel';
export { RecoveryPanel } from './panels/RecoveryPanel';
export { ShortGamePanel } from './panels/ShortGamePanel';
export { TeePanel } from './panels/TeePanel';
