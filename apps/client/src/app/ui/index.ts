// Shared UI building blocks (D18). Build screens from these; style only with theme tokens.
export { UiBadge, type BadgeTone } from './badge';
export { UiButton, type ButtonVariant } from './button';
export { UiButtonGroup } from './button-group';
export { UiCard } from './card';
export { ColorPicker } from './color-picker';
export { UiDialog } from './dialog';
export { UiField } from './field';
export { UiFileButton } from './file-button';
export { UiHintBar } from './hint-bar';
export { Icon } from './icon';
export { UiNotice } from './notice';
export { UiPanel } from './panel';
export { UiToast } from './toast';
export { UiToolbar } from './toolbar';

import { UiBadge } from './badge';
import { UiButton } from './button';
import { UiButtonGroup } from './button-group';
import { UiCard } from './card';
import { ColorPicker } from './color-picker';
import { UiDialog } from './dialog';
import { UiField } from './field';
import { UiFileButton } from './file-button';
import { UiHintBar } from './hint-bar';
import { Icon } from './icon';
import { UiNotice } from './notice';
import { UiPanel } from './panel';
import { UiToast } from './toast';
import { UiToolbar } from './toolbar';

/** Everything at once, for a component's `imports`. */
export const UI = [
  UiBadge,
  UiButton,
  UiButtonGroup,
  UiCard,
  ColorPicker,
  UiDialog,
  UiField,
  UiFileButton,
  UiHintBar,
  Icon,
  UiNotice,
  UiPanel,
  UiToast,
  UiToolbar,
] as const;
