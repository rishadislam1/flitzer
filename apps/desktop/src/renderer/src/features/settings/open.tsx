import { openDialog } from '@/store/dialogs'
import { SettingsDialog, type SettingsSection } from './SettingsDialog'

export const showSettings = (section: SettingsSection = 'general') =>
  openDialog((close) => <SettingsDialog section={section} close={close} />)
