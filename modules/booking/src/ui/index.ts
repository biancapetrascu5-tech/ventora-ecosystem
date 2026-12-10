// Lot B.1-UI: the screens of the booking module (ARCHITECTURE §3, modules/<app>/src/ui), built only
// from @ventora/ui. Client code only: the server contract stays in '@ventora/booking'.
export {
  BookingServicesView,
  type BookingServicesViewProps,
  type ScreenMode,
  type CategoryGroup,
  type ArchivedServiceRow,
  type ArchivedCategoryRow,
} from './services/BookingServicesView';
export {
  ServiceFormDrawer,
  NEW_CATEGORY,
  type ServiceFormDrawerProps,
} from './services/ServiceFormDrawer';
export {
  CategoryDialog,
  CategoryOrderDialog,
  ArchiveServiceDialog,
  CategoryBlockedDialog,
  FrameOverlay,
  type OrderItem,
} from './services/ServiceDialogs';
export {
  BookingSettingsHeader,
  ServicesToast,
  SettingsToast,
  SETTINGS_TABS,
  type SettingsTab,
} from './services/BookingSettingsHeader';
export { useServiceTexts, type ServiceRow } from './services/texts';
export {
  validateServiceForm,
  emptyServiceForm,
  formFromService,
  findNameClash,
  matchesQuery,
  moveItem,
  membersOf,
  membersOfCategory,
  termsForm,
  type MemberTermsForm,
  type MemberTermsInput,
  type ServiceForm,
  type FormErrors,
  type ServiceInput,
  type TeamMember,
} from './services/format';
export { ServiceMembers, type ServiceMembersProps } from './services/ServiceMembers';
export { default as servicesStyles } from './services/services.module.css';
// Lot B.2-UI: EasyBook · Setări · „Programul echipei” (BookingTeamSchedule, S124)
export {
  BookingTeamView,
  type BookingTeamViewProps,
  type TeamMemberRow,
  type RemovedMemberRow,
  type LeftWithBookings,
} from './team/BookingTeamView';
export {
  StaffScheduleDrawer,
  type StaffScheduleDrawerProps,
  type OverrideRow,
  type TimeOffRow,
} from './team/StaffScheduleDrawer';
export { ExceptionDialog, TimeOffDialog, type BookingsInRange } from './team/TeamDialogs';
export { useTeamTexts, type StaffNextData } from './team/team-texts';
export {
  businessOf,
  dayForm,
  dayInput,
  leaveDays,
  minToTime,
  timeToMin,
  validateDay,
  validateTimeOff,
  validateWeek,
  weekdayOfDate,
  weekText,
  WEEKDAYS,
  type BusinessDayData,
  type DayError,
  type DayForm,
  type IntervalData,
  type WeekForm,
} from './team/team-format';
// Lot B.6a: BookingCalendar (day, week, resources)
export {
  BookingCalendarView,
  type BookingCalendarViewProps,
  type FirstFreeResult,
  type StaffOption,
} from './calendar/BookingCalendarView';
export { FirstFreeDialog, type FirstFreeDialogProps } from './calendar/FirstFreeDialog';
export { useCalendarTexts, type CalendarTexts } from './calendar/calendar-texts';
export {
  activeCount,
  addDays,
  dayColumn,
  gridHours,
  scheduleStatus,
  stepDate,
  toEvents,
  weekDays,
  weekdayOf,
  weekStart,
  type CalendarAppointment,
  type CalendarAppointmentStatus,
  type CalendarBlock,
  type CalendarView,
} from './calendar/calendar-format';
// Lot B.6b: BookingToday („Azi”)
export {
  ATTENTION_MAX,
  BookingTodayView,
  type BookingTodayViewProps,
  type TodayActions,
  type TodayAttention,
  type TodayCurrent,
  type TodayNext,
} from './today/BookingTodayView';
// Lot B.6c: BookingNew („Programare nouă”)
export {
  BookingNewView,
  BookingNewBar,
  useNewTexts,
  type BookingNewViewProps,
  type NewClientOption,
} from './new/BookingNewView';
export {
  validateNew,
  hasErrors,
  effectiveTerms,
  serviceTerms,
  spanOf,
  differs,
  durationFor,
  dayText,
  type NewForm,
  type NewErrors,
  type NewService,
  type NewStaff,
  type NewMemberTerms,
  type NewCurrency,
  type NewPriceKind,
  type Terms,
} from './new/new-format';
// Lot B.6a / S116 f: BookingDetail + BookingStatuses (the drawer, the 7 states, the dialogs)
export {
  BookingDetailDrawer,
  type BookingDetailDrawerProps,
  type DetailButton,
  type DetailMenuItem,
} from './detail/BookingDetailDrawer';
export {
  CancelAppointmentDialog,
  MoveAppointmentDialog,
  CorrectStatusDialog,
} from './detail/DetailDialogs';
export {
  STATUS_LOOK,
  FINAL,
  CORRECT_WINDOW_MS,
  actionsFor,
  correctTarget,
  historyLine,
  type ActionContext,
  type DetailAction,
  type DetailStatus,
  type HistoryRow,
} from './detail/detail-format';
// BookingList (Decision 7, screen 4)
export {
  BookingListView,
  type BookingListViewProps,
  type ListRow,
  type ListPeriod,
  type ListStateFilter,
} from './list/BookingListView';
// BookingStates: the states that complete the screens, with the approved copy
export {
  EmptyDay,
  NothingToDo,
  LoadError,
  CalendarHint,
  ListEmptyFiltered,
  ListEmptyAll,
  OtherDaysNotice,
  BulkCancelDialog,
  UnsavedDialog,
} from './states/BookingStates';
// Lot B.14b: EasyBook · Setări · „Mesaje” (BookingMessageTemplates, S127)
export {
  BookingMessagesView,
  type BookingMessagesViewProps,
  type MessageChannel,
  type MessageId,
  type MessageRow,
} from './messages/BookingMessagesView';
export {
  MessageEditorDrawer,
  SmsPreview,
  smsLength,
  type MessageEditorDrawerProps,
  type WhenOption,
} from './messages/MessageEditorDrawer';
export { EmailPreview, type EmailPreviewData } from './messages/EmailPreview';
export {
  SETTINGS_TABS_APP,
  SETTINGS_TABS_S127,
  SETTINGS_TABS_S150,
} from './services/BookingSettingsHeader';
export {
  TEMPLATE_LIMITS,
  TEMPLATE_VARS,
  unknownVariables,
  type TemplateKind,
} from '../server/template-text';
// BookingClientCard (Decision 7, screen 4): the client card
export {
  BookingClientCardView,
  ClearRiskDialog,
  HealthLocked,
  type BookingClientCardViewProps,
  type ClientHistoryItem,
} from './client/BookingClientCardView';
// Lot B.14c: the limits of „Când pleacă” (pure, the same numbers as the server)
export { SEND_TIMING_LIMITS, THANKS_WHEN, type ThanksWhen } from '../server/send-timing';
// B.22b: the deposit of a service (pure: „Avans {amount}”, the example of the percentage)
export {
  DEPOSIT_LIMITS,
  DEPOSIT_MINIMUM_MINOR,
  depositAmount,
  // B.22c: the fees (pure: the example of the percentage, „se reține {suma}”)
  FEE_LIMITS,
  feeAmount,
  type DepositCurrency,
  type DepositRule,
} from '../server/deposit-amount';
// BookingMoney (B.21, S127; Decision 7, screen 5): „Plată” in the detail, „Încasează”, refunds
export {
  MoneyBlock,
  MoneyPill,
  MoneyInfo,
  CollectDialog,
  RefundDialog,
  NoShowFeeDialog,
  FeesSection,
  ClientBalance,
  type MoneyMethod,
  type MoneyHistoryRow,
  type FeeRule,
  type ClientPaymentRow,
} from './money/BookingMoney';
// BookingPayments (S116 d): Setări · „Plăți și avans” (server: B.22)
export {
  BookingPaymentsView,
  DisconnectStripeDialog,
  type BookingPaymentsViewProps,
  type DepositForm,
  type PaymentsTab,
  type StripeState,
} from './payments/BookingPaymentsView';
// The public booking page and BookingDeposit (S116 b; server: B.11, B.22)
export {
  PublicShell,
  PublicSummary,
  PublicActions,
  type PublicBusiness,
} from './public/PublicShell';
export {
  DepositPayStep,
  DepositResultView,
  type DepositPayState,
  type DepositResult,
} from './public/BookingDepositView';
export {
  minorOf,
  amountInput,
  refundMax,
  checkCollect,
  type CollectCheck,
} from './money/money-format';
// BookingPublic (S116 a) and BookingClientManage (B.11 / B.11b, S125, S146): the public pages
export {
  PublicServiceStep,
  PublicMemberStep,
  PublicTimeStep,
  PublicDetailsStep,
  PublicVerifyStep,
  PublicDone,
  PublicDayPicker,
  PublicCaptcha,
  type PublicFrame,
  type PublicServiceOption,
  type PublicMemberOption,
  type PublicDay,
  type PublicDetailsForm,
  type PublicDetailsErrors,
} from './public/BookingPublicView';
export {
  ManageOverview,
  ManageMove,
  ManageCancel,
  ManageStop,
  ManageFinal,
  ManageLink,
  ManageSummary,
  type ManagePolicy,
  type ManageStopKind,
} from './public/BookingClientManageView';
export { brandStyle, shade, type PublicBrand } from './public/brand';
export {
  PublicQuestions,
  PublicLocationStep,
  PublicSessions,
  PublicHealthFields,
  seatsKey,
  type PublicHealthField,
  type PublicQuestion,
  type PublicAnswer,
  type PublicPhoto,
  type PublicLocation,
  type PublicSession,
} from './public/PublicExtras';
// BookingClients (S149, Lot B.7c): the list of clients
export {
  BookingClientsView,
  CLIENTS_PAGE_SIZE,
  defaultDir,
  type BookingClientsViewProps,
  type ClientsCounts,
  type ClientsFilter,
  type ClientsRow,
  type ClientsSort,
} from './clients/BookingClientsView';
// BookingCustomForms (S127, S146; server B.12): Setări › Rezervări online › „Întrebări la rezervare”
export {
  BookingFormsView,
  FORM_KINDS,
  toServerKind,
  fromServerKind,
  type BookingFormsViewProps,
  type FormKind,
  type QuestionRow,
} from './forms/BookingFormsView';
export {
  FormQuestionDrawer,
  emptyQuestion,
  isChoice,
  validateQuestion,
  type FormQuestionDrawerProps,
  type QuestionErrors,
  type QuestionForm,
} from './forms/FormQuestionDrawer';
// BookingLocations / BookingClosures (S150; screen 7, lot C): Setări › Locații and „Zile libere”
export {
  BookingLocationsView,
  LocationDrawer,
  type BookingLocationsViewProps,
  type LocationDayForm,
  type LocationDrawerProps,
  type LocationErrors,
  type LocationForm,
  type LocationsRow,
} from './locations/BookingLocationsView';
export {
  BookingClosuresView,
  ClosureDialog,
  RemoveClosureDialog,
  CLOSURE_REASON_MAX,
  useClosureTexts,
  type BookingClosuresViewProps,
  type ClosureDialogProps,
  type ClosureForm,
  type ClosureFormError,
  type ClosureRow,
} from './locations/BookingClosuresView';

// BookingOnlineSettings (S146; Decision 7, screen 8): Setări › „Rezervări online”
export {
  BookingOnlineSettingsView,
  ONLINE_MESSAGE_MAX,
  type BookingOnlineSettingsViewProps,
  type OnlineDeposit,
  type OnlineRisk,
  type OnlineServiceRow,
  type OnlineSetupSteps,
} from './online/BookingOnlineSettingsView';
// BookingSettings · „General” + BookingBehaviorNote (S139; Decision 7, screen 9)
export {
  BookingGeneralView,
  BehaviorNoteSection,
  BehaviorOnDialog,
  type BehaviorRule,
  type BookingGeneralViewProps,
  type GeneralRules,
} from './general/BookingGeneralView';
// BookingResources (S124; Decision 7, screen 10): Setări › „Resurse”
export {
  BookingResourcesView,
  ResourceDrawer,
  ResourceArchiveDialog,
  useServicesText,
  RESOURCE_KINDS,
  RESOURCE_ICON,
  RESOURCE_UNITS_MAX,
  RESOURCE_NAME_MAX,
  type BookingResourcesViewProps,
  type ResourceDrawerProps,
  type ResourceErrors,
  type ResourceForm,
  type ResourceKindUi,
  type ResourceRow,
  type ResourceServiceOptionGroup,
} from './resources/BookingResourcesView';
