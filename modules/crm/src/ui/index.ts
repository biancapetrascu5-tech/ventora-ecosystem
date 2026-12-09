// Lot CR.13b: the screens of ClientDesk (ARCHITECTURE §3, modules/<app>/src/ui), built only from
// @ventora/ui. Client code only: the server contract stays in '@ventora/crm'.
export {
  CrmAutomationsView,
  CRM_TIME_ZONE,
  useAutomationTexts,
  type CrmAutomationsViewProps,
} from './automations/CrmAutomationsView';
export {
  AutomationDrawer,
  type AutomationDrawerProps,
  type AutomationErrors,
  type AutomationForm,
} from './automations/AutomationDrawer';
export {
  CrmAutomationRunsView,
  type CrmAutomationRunsViewProps,
  type RunFilter,
} from './automations/CrmAutomationRunsView';
export {
  AUTOMATION_ORDER,
  toAutomationItem,
  toAutomationRunItem,
  type AutomationCode,
  type AutomationItem,
  type AutomationRunItem,
  type AutomationRunResult,
  type AutomationSettingsView,
  type Member,
  type ScreenMode,
} from './automations/automations-format';
