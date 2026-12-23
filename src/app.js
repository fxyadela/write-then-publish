const CANVAS_WIDTH = 864;
const CANVAS_HEIGHT = 1152;
const CANVAS_RENDER_SCALE = 2;
const CARD_PREVIEW_MAX_WIDTH = 4095;
const OUTPUT_CANVAS_WIDTH = CANVAS_WIDTH * CANVAS_RENDER_SCALE;
const OUTPUT_CANVAS_HEIGHT = CANVAS_HEIGHT * CANVAS_RENDER_SCALE;
// 实况成片固定 1080x1440，服务端 ffmpeg 也按这个尺寸缩放卡片。
const LIVE_PAGE_WIDTH = 1080;
const LIVE_PAGE_HEIGHT = 1440;
const CARD_SIDE_PADDING = 42;
const CARD_CONTENT_WIDTH = CANVAS_WIDTH - CARD_SIDE_PADDING * 2;
const CARD_MAX_IMAGE_HEIGHT = CANVAS_HEIGHT - CARD_SIDE_PADDING - 62;
const DEFAULT_CARD_IMAGE_MARGIN_TOP = 16;
const DEFAULT_CARD_IMAGE_MARGIN_BOTTOM = 16;
const DEFAULT_ARTICLE_IMAGE_MARGIN_TOP = 14;
const DEFAULT_ARTICLE_IMAGE_MARGIN_BOTTOM = 14;
const DEFAULT_CARD_FONT_SIZE = 35;
const DEFAULT_CARD_LINE_HEIGHT = 1.85;
const UNDERLINE_GAP = 15;
const CARD_BODY_FONT_WEIGHT = 400;
const CARD_BODY_STROKE_WIDTH = 0;
const EXPORT_IMAGE_MIME = "image/png";
const DEFAULT_DISPLAY_NAME = "捏捏番茄";
const DEFAULT_HANDLE = "全网 60 万订阅的创作者";
const EXPORT_IMAGE_EXTENSION = ".png";
const EXPORT_ZIP_COMPRESSION = "STORE";
const LIVE_PHOTO_API_BASE = window.location.protocol === "file:" ? "http://127.0.0.1:5173" : "";
const LIVE_PHOTO_LOCAL_GUIDE_URL = "https://github.com/fxyadela/write-then-publish#本地运行";
const OBSIDIAN_VAULT_DB = "writeThenPublishObsidianVault";
const OBSIDIAN_VAULT_STORE = "settings";
const OBSIDIAN_VAULT_KEY = "directoryHandle";
const LIVE_MEDIA_DB = "writeThenPublishLiveMedia";
const LIVE_MEDIA_STORE = "videos";
const IMAGE_MEDIA_STORE = "images";
const STORAGE_KEY = "graphicTextLayoutState.v1";
const PROJECTS_STORAGE_KEY = "graphicTextLayoutProjects.v1";
const AUTHOR_PROFILE_STORAGE_KEY = "writeThenPublishAuthorProfile.v1";
const CUSTOM_COLOR_PALETTE_STORAGE_KEY = "writeThenPublishCustomColorPalette.v1";
const PANEL_LAYOUT_STORAGE_KEY = "writeThenPublishPanelLayout.v1";
const ONBOARDING_STORAGE_KEY = "writeThenPublishOnboarding.v1";
const ENTRY_MODE_SESSION_KEY = "writeThenPublishEntryMode.v1";
const LAST_ACCOUNT_EMAIL_KEY = "writeThenPublishLastAccountEmail.v1";
const ACCOUNT_SESSIONS_STORAGE_KEY = "writeThenPublishAccountSessions.v1";
const MAX_STORED_ACCOUNT_SESSIONS = 6;
const GOOGLE_OAUTH_PENDING_SESSION_KEY = "writeThenPublishGoogleOauthPending.v1";
const ACCOUNT_ADD_PENDING_SESSION_KEY = "writeThenPublishAccountAddPending.v1";
const EXPERIENCE_VERSION = "2026.08";
const WELCOME_BACK_STORAGE_KEY = "writeThenPublishWelcomeBackVersion.v1";
const WHATS_NEW_STORAGE_KEY = "writeThenPublishWhatsNewVersion.v1";
const FEEDBACK_EMAIL = "heyfxyadela@gmail.com";
const FEEDBACK_ENDPOINT = `https://formsubmit.co/ajax/${FEEDBACK_EMAIL}`;
const FEEDBACK_VERSION = "20261102-feedback-obsidian";
const FEEDBACK_MAX_FILES = 3;
const FEEDBACK_MAX_FILE_BYTES = 5 * 1024 * 1024;
const FEEDBACK_MAX_TOTAL_BYTES = 8 * 1024 * 1024;
const FEEDBACK_ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const LOCAL_DEPLOYMENT_MODE = document.documentElement.dataset.writeThenPublishLocalMode === "true";
const MIGRATION_END_AT = Date.parse("2026-11-01T00:00:00+08:00");
const MIGRATION_DEADLINE_NOTICE = "请在 10 月 31 日结束前完成迁移，并妥善保留 ZIP 原稿。";
let ACCOUNT_MAINTENANCE = Date.now() < MIGRATION_END_AT;
const MAINTENANCE_WELCOME_KEY = "writeThenPublishMaintenanceWelcome.v4";
const MIGRATION_AUTH_PENDING_KEY = "writeThenPublishMigrationAuthPending.v1";
const MIGRATION_RECEIPTS_KEY = "writeThenPublishMigrationReceipts.v1";
const MIGRATION_TEST_MODE = !LOCAL_DEPLOYMENT_MODE;
let activeStorageScope = "guest";
let migrationTestAuthMode = "signin";

function isMigrationTestUser(user) {
  return MIGRATION_TEST_MODE && ACCOUNT_MAINTENANCE && Boolean(user?.id) && user.is_anonymous !== true;
}

async function resolveAccountPolicy() {
  if (LOCAL_DEPLOYMENT_MODE) return;
  let remaining = MIGRATION_END_AT - Date.now();
  let timeout;
  try {
    const policy = await Promise.race([
      cloudApi()?.getAccountPolicy(),
      new Promise((_, reject) => { timeout = window.setTimeout(() => reject(new Error("账号服务暂不可达")), 5000); }),
    ]);
    if (typeof policy?.migration_open === "boolean") ACCOUNT_MAINTENANCE = policy.migration_open;
    const serverTime = Date.parse(policy?.server_time);
    if (Number.isFinite(serverTime)) remaining = MIGRATION_END_AT - serverTime;
  } catch { /* 服务暂不可达时，后端权限仍负责截止时间。 */ }
  finally { window.clearTimeout(timeout); }
  const localPreview = ["localhost", "127.0.0.1"].includes(window.location.hostname)
    && new URLSearchParams(window.location.search).get("account-preview") === "profile";
  if (localPreview) ACCOUNT_MAINTENANCE = false;
  if (ACCOUNT_MAINTENANCE) {
    window.setTimeout(() => {
      saveState();
      window.location.reload();
    }, Math.max(1000, Math.min(2147483647, remaining + 1000)));
  }
}

function scopedStorageKey(baseKey, scope = activeStorageScope) {
  return scope === "local" ? baseKey : `${baseKey}.${scope}`;
}

function storageForScope() {
  return localStorage;
}

function livePhotoApiUrl(path) {
  return `${LIVE_PHOTO_API_BASE}${path}`;
}

function cloudLivePhotoAvailable() {
  // 迁移期不创建新的云端任务或上传原视频。
  return false;
}

function needsLivePhotoStaticFallback() {
  // 浏览器自己能合成实况时，既不需要本机服务也不需要云端，不该再提示“无法生成实况”。
  if (window.WriteThenPublishBrowserLivePhoto?.supported()) return false;
  const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
  if (window.location.protocol === "file:") return true;
  return /^https?:$/.test(window.location.protocol)
    && !localHosts.has(window.location.hostname)
    && !cloudLivePhotoAvailable();
}
const MAX_PROJECTS = 24;
const MAX_SAVED_CUSTOM_COLORS = 12;
const BUILT_IN_PROJECT_PREFIX = "guide_";
const GUIDE_CARDS_PROJECT_ID = `${BUILT_IN_PROJECT_PREFIX}cards`;
const GUIDE_ARTICLE_PROJECT_ID = `${BUILT_IN_PROJECT_PREFIX}article`;
const PANEL_LIMITS = {
  history: { min: 210, max: 380, fallback: 260 },
  editor: { min: 360, fallbackRatio: 0.42 },
};
const COMPACT_WORKSPACE_QUERY = "(max-width: 1240px), (any-pointer: coarse) and (max-width: 1366px)";

const $ = (selector) => document.querySelector(selector);

const els = {
  workspace: $(".workspace"),
  content: $("#contentInput"),
  pages: $("#pages"),
  pageCount: $("#pageCount"),
  status: $("#statusText"),
  exportProgress: $("#exportProgress"),
  exportProgressTitle: $("#exportProgressTitle"),
  exportProgressDetail: $("#exportProgressDetail"),
  exportProgressPercent: $("#exportProgressPercent"),
  exportProgressMeta: $("#exportProgressMeta"),
  exportProgressBar: $("#exportProgressBar"),
  exportProgressFill: $("#exportProgressFill"),
  historySidebar: $("#historySidebar"),
  historyToggle: $("#historyToggleBtn"),
  newProject: $("#newProjectBtn"),
  portableImportOpen: $("#portableImportOpenBtn"),
  projectHistory: $("#projectHistory"),
  historyFilterButtons: document.querySelectorAll("[data-history-filter]"),
  panelResizers: document.querySelectorAll("[data-panel-resize]"),
  modeButtons: document.querySelectorAll(".mode-switch [data-app-mode]"),
  convertMode: $("#convertModeBtn"),
  headerModeToggle: $("#headerModeToggleBtn"),
  themeToggle: $("#themeToggleBtn"),
  account: $("#accountBtn"),
  accountLabel: $("#accountButtonLabel"),
  accountDock: $("#accountDock"),
  accountMenu: $("#accountMenu"),
  accountMenuTitle: $("#accountMenuTitle"),
  accountMenuDescription: $("#accountMenuDescription"),
  accountMenuLogin: $("#accountMenuLoginBtn"),
  accountMenuManage: $("#accountMenuManageBtn"),
  accountMenuSwitch: $("#accountMenuSwitchBtn"),
  accountMenuSignOut: $("#accountMenuSignOutBtn"),
  accountMenuWhatsNew: $("#accountMenuWhatsNewBtn"),
  portableExport: $("#portableExportBtn"),
  portableImportModal: $("#portableImportModal"),
  portableImportClose: $("#portableImportCloseBtn"),
  portableImportDropzone: $("#portableImportDropzone"),
  portableImportStatus: $("#portableImportStatus"),
  portableImportPreview: $("#portableImportPreview"),
  portableImportChoice: $("#portableImportChoice"),
  portableImportChoiceSelect: $("#portableImportChoiceSelect"),
  portableImportName: $("#portableImportName"),
  portableImportDetails: $("#portableImportDetails"),
  portableImportConfirm: $("#portableImportConfirmBtn"),
  portableImportZip: $("#portableImportZipBtn"),
  portableImportFolder: $("#portableImportFolderBtn"),
  portableImportZipInput: $("#portableImportZipInput"),
  portableImportFolderInput: $("#portableImportFolderInput"),
  cloudMigration: $("#cloudMigrationBtn"),
  cloudMigrationModal: $("#cloudMigrationModal"),
  cloudMigrationClose: $("#cloudMigrationCloseBtn"),
  cloudMigrationRefresh: $("#cloudMigrationRefreshBtn"),
  cloudMigrationAll: $("#cloudMigrationAllBtn"),
  cloudMigrationBrowserDownload: $("#cloudMigrationBrowserDownloadBtn"),
  cloudMigrationAllLabel: $("#cloudMigrationAllLabel"),
  cloudMigrationProgress: $("#cloudMigrationProgress"),
  cloudMigrationProgressLabel: $("#cloudMigrationProgressLabel"),
  cloudMigrationProgressPercent: $("#cloudMigrationProgressPercent"),
  cloudMigrationProgressTrack: $("#cloudMigrationProgressTrack"),
  cloudMigrationProgressFill: $("#cloudMigrationProgressFill"),
  cloudMigrationProgressDetail: $("#cloudMigrationProgressDetail"),
  cloudMigrationStatus: $("#cloudMigrationStatus"),
  cloudMigrationList: $("#cloudMigrationList"),
  migrationTestModal: $("#migrationTestModal"),
  migrationTestClose: $("#migrationTestCloseBtn"),
  migrationTestGoogle: $("#migrationTestGoogleBtn"),
  migrationTestSignInMode: $("#migrationTestSignInModeBtn"),
  migrationTestSignUpMode: $("#migrationTestSignUpModeBtn"),
  migrationTestEmailForm: $("#migrationTestEmailForm"),
  migrationTestEmail: $("#migrationTestEmail"),
  migrationTestPassword: $("#migrationTestPassword"),
  migrationTestEmailSignIn: $("#migrationTestEmailSignInBtn"),
  migrationTestNotice: $("#migrationTestNotice"),
  migrationTestControls: $("#migrationTestControls"),
  migrationTestOpen: $("#migrationTestOpenBtn"),
  migrationTestSignOut: $("#migrationTestSignOutBtn"),
  accountMenuSwitchSection: $("#accountMenuSwitchSection"),
  accountMenuAccountList: $("#accountMenuAccountList"),
  accountMenuAdd: $("#accountMenuAddBtn"),
  accountMenuHint: $("#accountMenuHint"),
  accountModal: $("#accountModal"),
  accountClose: $("#accountCloseBtn"),
  accountConfigNotice: $("#accountConfigNotice"),
  accountGuestFallback: $("#accountGuestFallbackBtn"),
  accountResendConfirmation: $("#accountResendConfirmationBtn"),
  accountOauth: $("#accountOauth"),
  accountGoogle: $("#accountGoogleBtn"),
  accountForgotPassword: $("#accountForgotPasswordBtn"),
  accountNewPasswordField: $("#accountNewPasswordField"),
  accountNewPassword: $("#accountNewPasswordInput"),
  accountAuthForm: $("#accountAuthForm"),
  accountEmail: $("#accountEmailInput"),
  accountPassword: $("#accountPasswordInput"),
  accountPasswordToggle: $("#accountPasswordToggleBtn"),
  accountPasswordConfirmField: $("#accountPasswordConfirmField"),
  accountPasswordConfirm: $("#accountPasswordConfirmInput"),
  accountSignInMode: $("#accountSignInModeBtn"),
  accountSignIn: $("#accountSignInBtn"),
  accountSignUp: $("#accountSignUpBtn"),
  accountSignedIn: $("#accountSignedIn"),
  accountAvatar: $("#accountAvatar"),
  accountDisplayName: $("#accountDisplayName"),
  accountEmailLabel: $("#accountEmail"),
  accountSyncStatus: $("#accountSyncStatus"),
  accountModalAccountList: $("#accountModalAccountList"),
  accountAddAnother: $("#accountAddAnotherBtn"),
  accountImportLocal: $("#accountImportLocalBtn"),
  accountSignOut: $("#accountSignOutBtn"),
  entryChoiceModal: $("#entryChoiceModal"),
  entryChoiceLoading: $("#entryChoiceLoading"),
  entryChoiceContent: $("#entryChoiceContent"),
  entryChoiceNotice: $("#entryChoiceNotice"),
  entryChoiceReturningHint: $("#entryChoiceReturningHint"),
  chooseGuest: $("#chooseGuestBtn"),
  chooseLogin: $("#chooseLoginBtn"),
  maintenanceWelcome: $("#maintenanceWelcomeModal"),
  maintenanceWelcomeStart: $("#maintenanceWelcomeStartBtn"),
  maintenanceWelcomeMigrate: $("#maintenanceWelcomeMigrateBtn"),
  maintenanceWelcomeAccount: $("#maintenanceWelcomeAccountBtn"),
  maintenanceAnnouncement: $(".maintenance-announcement"),
  maintenanceWelcomeGuide: $(".maintenance-welcome-guide"),
  entryChoiceMigration: $("#entryChoiceMigrationBtn"),
  welcomeBackModal: $("#welcomeBackModal"),
  welcomeBackClose: $("#welcomeBackCloseBtn"),
  welcomeBackAccountState: $("#welcomeBackAccountState"),
  welcomeBackDirect: $("#welcomeBackDirectBtn"),
  welcomeBackTour: $("#welcomeBackTourBtn"),
  feedback: $("#feedbackBtn"),
  feedbackModal: $("#feedbackModal"),
  feedbackClose: $("#feedbackCloseBtn"),
  feedbackCancel: $("#feedbackCancelBtn"),
  feedbackForm: $("#feedbackForm"),
  feedbackMessage: $("#feedbackMessageInput"),
  feedbackMessageCount: $("#feedbackMessageCount"),
  feedbackContact: $("#feedbackContactInput"),
  feedbackImageInput: $("#feedbackImageInput"),
  feedbackUploadDropzone: $("#feedbackUploadDropzone"),
  feedbackImageList: $("#feedbackImageList"),
  feedbackNotice: $("#feedbackNotice"),
  feedbackSubmit: $("#feedbackSubmitBtn"),
  feedbackEmail: $("#feedbackEmailLink"),
  feedbackCopy: $("#feedbackCopyBtn"),
  downloadZip: $("#downloadZipBtn"),
  downloadArticle: $("#downloadArticleBtn"),
  downloadMenu: $("#downloadMenu"),
  exportNameDialog: $("#exportNameDialog"),
  exportNameForm: $("#exportNameForm"),
  exportNameInput: $("#exportNameInput"),
  exportNameExtension: $("#exportNameExtension"),
  exportNameDescription: $("#exportNameDescription"),
  exportNameError: $("#exportNameError"),
  exportNameClose: $("#exportNameCloseBtn"),
  exportNameCancel: $("#exportNameCancelBtn"),
  copyWechat: $("#copyWechatBtn"),
  syncWechat: $("#syncWechatBtn"),
  articleSettings: $("#articleSettings"),
  articleThemeButtons: document.querySelectorAll("[data-article-theme]"),
  articleFontButtons: document.querySelectorAll("[data-article-font]"),
  articleSizeButtons: document.querySelectorAll("[data-article-size]"),
  articleColorButtons: document.querySelectorAll("[data-article-color]"),
  contentImage: $("#contentImageInput"),
  copyPlainText: $("#copyPlainTextBtn"),
  emojiMenu: $("#emojiMenu"),
  emojiGrid: $("#emojiGrid"),
  contentVideo: $("#contentVideoInput"),
  obsidianImportMenu: $("#obsidianImportMenu"),
  connectObsidianVault: $("#connectObsidianVaultBtn"),
  syncObsidianVault: $("#syncObsidianVaultBtn"),
  obsidianVaultFolder: $("#obsidianVaultFolderInput"),
  obsidianVaultStatus: $("#obsidianVaultStatus"),
  inlineColor: $("#inlineColorInput"),
  inlineBgColor: $("#inlineBgColorInput"),
  colorMenu: $("#colorMenu"),
  bgColorMenu: $("#bgColorMenu"),
  underlineMenu: $("#underlineMenu"),
  colorTool: $(".color-tool"),
  bgColorTool: $(".bg-color-tool"),
  selectionToolbar: $("#selectionToolbar"),
  selectionColorBtn: $("#selectionColorBtn"),
  selectionBgColorBtn: $("#selectionBgColorBtn"),
  selectionUnderlineBtn: $("#selectionUnderlineBtn"),
  selectionColorPalette: $("#selectionColorPalette"),
  selectionBgPalette: $("#selectionBgPalette"),
  selectionUnderlinePalette: $("#selectionUnderlinePalette"),
  selectionColorSwatches: $("#selectionColorSwatches"),
  selectionBgSwatches: $("#selectionBgSwatches"),
  selectionCustomColor: $("#selectionCustomColorInput"),
  selectionCustomBg: $("#selectionCustomBgInput"),
  selectionColorDot: $("#selectionColorDot"),
  selectionBgColorDot: $("#selectionBgColorDot"),
  find: $("#findInput"),
  replace: $("#replaceInput"),
  searchMenu: $("#searchMenu"),
  findMatchCount: $("#findMatchCount"),
  findNext: $("#findNextBtn"),
  replaceOne: $("#replaceOneBtn"),
  replaceAll: $("#replaceAllBtn"),
  avatarInput: $("#avatarInput"),
  avatarPreview: $("#avatarPreview"),
  cropAvatar: $("#cropAvatarBtn"),
  imageList: $("#imageList"),
  imageWidthPercent: $("#imageWidthPercentInput"),
  applyImageWidth: $("#applyImageWidthBtn"),
  fixedImageWidth: $("#fixedImageWidthInput"),
  fixedImageHeight: $("#fixedImageHeightInput"),
  applyFixedImageSize: $("#applyFixedImageSizeBtn"),
  displayName: $("#displayNameInput"),
  handle: $("#handleInput"),
  textColor: $("#textColorInput"),
  accentColor: $("#accentColorInput"),
  bgColor: $("#bgColorInput"),
  fontSize: $("#fontSizeInput"),
  lineHeight: $("#lineHeightInput"),
  zhFont: $("#zhFontInput"),
  enFont: $("#enFontInput"),
  imageHeight: $("#imageHeightInput"),
  imageMarginTop: $("#imageMarginTopInput"),
  imageMarginBottom: $("#imageMarginBottomInput"),
  articleImageMarginTop: $("#articleImageMarginTopInput"),
  articleImageMarginBottom: $("#articleImageMarginBottomInput"),
  pairModal: $("#pairModal"),
  pairClose: $("#pairCloseBtn"),
  pairCanvasLeft: $("#pairCanvasLeft"),
  pairCanvasRight: $("#pairCanvasRight"),
  pairCropLeft: $("#pairCropLeftBtn"),
  pairCropRight: $("#pairCropRightBtn"),
  pairDropLeft: $("#pairDropLeftBtn"),
  pairDropRight: $("#pairDropRightBtn"),
  pairSwap: $("#pairSwapBtn"),
  pairDone: $("#pairDoneBtn"),
  pairRatioButtons: document.querySelectorAll("[data-pair-ratio]"),
  cropModal: $("#cropModal"),
  cropCanvas: $("#cropCanvas"),
  cropTitle: $("#cropTitle"),
  cropSubtitle: $("#cropSubtitle"),
  cropClose: $("#cropCloseBtn"),
  cropApply: $("#cropApplyBtn"),
  cropReset: $("#cropResetBtn"),
  ratioButtons: document.querySelectorAll("[data-ratio]"),
  wechatModal: $("#wechatModal"),
  wechatClose: $("#wechatCloseBtn"),
  wechatCancel: $("#wechatCancelBtn"),
  wechatConfirm: $("#wechatConfirmBtn"),
  wechatTitle: $("#wechatTitleInput"),
  wechatAuthor: $("#wechatAuthorInput"),
  wechatCover: $("#wechatCoverInput"),
  wechatCoverPreview: $("#wechatCoverPreview"),
  wechatCoverHint: $("#wechatCoverHint"),
  wechatServiceStatus: $("#wechatServiceStatus"),
  txtCardToolbarBtn: $("#txtCardToolbarBtn"),
  livePhotoModal: $("#livePhotoModal"),
  livePhotoModalCard: $("#livePhotoModal .live-photo-modal-card"),
  livePhotoClose: $("#livePhotoCloseBtn"),
  livePhotoCancel: $("#livePhotoCancelBtn"),
  livePhotoForm: $("#livePhotoForm"),
  livePhotoModeButtons: document.querySelectorAll("[data-live-mode]"),
  livePhotoModeHint: $("#livePhotoModeHint"),
  livePhotoSingleVideoSection: $("#livePhotoSingleVideoSection"),
  livePhotoGridVideoSection: $("#livePhotoGridVideoSection"),
  livePhotoGridCountMeta: $("#livePhotoGridCountMeta"),
  livePhotoGridBatchInput: $("#livePhotoGridBatchInput"),
  livePhotoSlotFileInput: $("#livePhotoSlotFileInput"),
  livePhotoGridSlots: $("#livePhotoGridSlots"),
  livePhotoGridOverviewWrap: $("#livePhotoGridOverviewWrap"),
  livePhotoGridOverviewHint: $("#livePhotoGridOverviewHint"),
  livePhotoGridOverviewCanvas: $("#livePhotoGridOverviewCanvas"),
  livePhotoActiveCropHeader: $("#livePhotoActiveCropHeader"),
  livePhotoActiveCropTitle: $("#livePhotoActiveCropTitle"),
  livePhotoPreview: $("#livePhotoPreview"),
  livePhotoVideo: $("#livePhotoVideo"),
  livePhotoCropCanvas: $("#livePhotoCropCanvas"),
  livePhotoEmpty: $("#livePhotoEmpty"),
  livePhotoVideoInput: $("#livePhotoVideoInput"),
  livePhotoFileLabel: $("#livePhotoFileLabel"),
  livePhotoFileSwap: $("#livePhotoFileSwap"),
  livePhotoVideoMeta: $("#livePhotoVideoMeta"),
  livePhotoDurationButtons: document.querySelectorAll("[data-live-duration]"),
  livePhotoSpeedButtons: document.querySelectorAll("[data-live-speed]"),
  livePhotoSpeedHint: $("#livePhotoSpeedHint"),
  livePhotoAspectHeading: $("#livePhotoAspectHeading"),
  livePhotoAspectSubhint: $("#livePhotoAspectSubhint"),
  livePhotoRatioButtons: document.querySelectorAll("[data-live-ratio]"),
  livePhotoCustomRatioRow: $("#livePhotoCustomRatioRow"),
  livePhotoCustomRatio: $("#livePhotoCustomRatioInput"),
  livePhotoCustomRatioOutput: $("#livePhotoCustomRatioOutput"),
  livePhotoDurationHint: $("#livePhotoDurationHint"),
  livePhotoStart: $("#livePhotoStartInput"),
  livePhotoEnd: $("#livePhotoEndInput"),
  livePhotoCover: $("#livePhotoCoverInput"),
  livePhotoSound: $("#livePhotoSoundInput"),
  livePhotoSoundHint: $("#livePhotoSoundHint"),
  livePhotoTrimRow: $("#livePhotoTrimRow"),
  livePhotoTrimLabel: $("#livePhotoTrimLabel"),
  livePhotoTrimOutput: $("#livePhotoTrimOutput"),
  livePhotoTrimHint: $("#livePhotoTrimHint"),
  livePhotoTrimTrack: $("#livePhotoTrimTrack"),
  livePhotoTrimStrip: $("#livePhotoTrimStrip"),
  livePhotoTrimWindow: $("#livePhotoTrimWindow"),
  livePhotoTrimStartNum: $("#livePhotoTrimStartNum"),
  livePhotoTrimEndNum: $("#livePhotoTrimEndNum"),
  livePhotoTrimMatchBtn: $("#livePhotoTrimMatchBtn"),
  livePhotoFillNamesBtn: $("#livePhotoFillNamesBtn"),
  livePhotoLabelPosButtons: document.querySelectorAll("[data-live-label-pos]"),
  livePhotoSingleLabelRow: $("#livePhotoSingleLabelRow"),
  livePhotoSingleLabelInput: $("#livePhotoSingleLabelInput"),
  livePhotoGridLabelsRow: $("#livePhotoGridLabelsRow"),
  livePhotoSlotLabelInputs: document.querySelectorAll("[data-slot-label]"),
  livePhotoOverallBadgeInput: $("#livePhotoOverallBadgeInput"),
  livePhotoTxtEnable: $("#livePhotoTxtEnableInput"),
  livePhotoTxtPanel: $("#livePhotoTxtPanel"),
  livePhotoTxtFileInput: $("#livePhotoTxtFileInput"),
  livePhotoTxtFileLabel: $("#livePhotoTxtFileLabel"),
  livePhotoTxtNameInput: $("#livePhotoTxtNameInput"),
  livePhotoTxtTagInput: $("#livePhotoTxtTagInput"),
  livePhotoTxtShowPreview: $("#livePhotoTxtShowPreviewInput"),
  livePhotoTxtContentField: $("#livePhotoTxtContentField"),
  livePhotoTxtContentInput: $("#livePhotoTxtContentInput"),
  livePhotoTxtRemarkInput: $("#livePhotoTxtRemarkInput"),
  livePhotoTxtPresetButtons: document.querySelectorAll("[data-txt-remark-preset]"),
  livePhotoServiceStatus: $("#livePhotoServiceStatus"),
  livePhotoGenerate: $("#livePhotoGenerateBtn"),
  txtCardModal: $("#txtCardModal"),
  txtCardClose: $("#txtCardCloseBtn"),
  txtCardCancel: $("#txtCardCancelBtn"),
  txtCardForm: $("#txtCardForm"),
  txtCardPreviewCanvas: $("#txtCardPreviewCanvas"),
  txtCardFileInput: $("#txtCardFileInput"),
  txtCardFileLabel: $("#txtCardFileLabel"),
  txtCardNameInput: $("#txtCardNameInput"),
  txtCardTagInput: $("#txtCardTagInput"),
  txtCardShowPreview: $("#txtCardShowPreviewInput"),
  txtCardContentField: $("#txtCardContentField"),
  txtCardContentInput: $("#txtCardContentInput"),
  txtCardRemarkInput: $("#txtCardRemarkInput"),
  txtCardPresetButtons: document.querySelectorAll("[data-standalone-txt-preset]"),
  txtCardApplyLabel: $("#txtCardApplyLabel"),
  livePhotoHandoffModal: $("#livePhotoHandoffModal"),
  livePhotoHandoffTitle: $("#livePhotoHandoffTitle"),
  livePhotoHandoffClose: $("#livePhotoHandoffCloseBtn"),
  livePhotoHandoffReveal: $("#livePhotoHandoffRevealBtn"),
  livePhotoHandoffAirdrop: $("#livePhotoHandoffAirdropBtn"),
  livePhotoHandoffDownload: $("#livePhotoHandoffDownloadBtn"),
  livePhotoHandoffSummary: $("#livePhotoHandoffSummary"),
  livePhotoHandoffPreview: $("#livePhotoHandoffPreview"),
  livePhotoHandoffPreviewHint: $("#livePhotoHandoffPreviewHint"),
  livePhotoHandoffThumbnails: $("#livePhotoHandoffThumbnails"),
  livePhotoHandoffDevice: $("#livePhotoHandoffDevice"),
  livePhotoHandoffDeviceLabel: $("#livePhotoHandoffDeviceLabel"),
  livePhotoHandoffCount: $("#livePhotoHandoffCount"),
  livePhotoHandoffDetail: $("#livePhotoHandoffDetail"),
  livePhotoHandoffFiles: $("#livePhotoHandoffFiles"),
  livePhotoHandoffHint: $("#livePhotoHandoffHint"),
  livePhotoHandoffProgress: $("#livePhotoHandoffProgress"),
  livePhotoHandoffProgressTitle: $("#livePhotoHandoffProgressTitle"),
  livePhotoHandoffProgressDetail: $("#livePhotoHandoffProgressDetail"),
  livePhotoHandoffProgressPercent: $("#livePhotoHandoffProgressPercent"),
  livePhotoHandoffProgressMeta: $("#livePhotoHandoffProgressMeta"),
  livePhotoHandoffProgressBar: $("#livePhotoHandoffProgressBar"),
  livePhotoHandoffProgressFill: $("#livePhotoHandoffProgressFill"),
  livePhotoHandoffProgressSteps: $("#livePhotoHandoffProgressSteps"),
  livePhotoHandoffCancel: $("#livePhotoHandoffCancelBtn"),
  onboardingTour: $("#onboardingTour"),
  onboardingFocus: $("#onboardingFocus"),
  onboardingTooltip: $("#onboardingTooltip"),
  onboardingTitle: $("#onboardingTitle"),
  onboardingBody: $("#onboardingBody"),
  onboardingProgress: $("#onboardingProgress"),
  onboardingAction: $("#onboardingActionBtn"),
  onboardingSkip: $("#onboardingSkipBtn"),
  onboardingNext: $("#onboardingNextBtn"),
  featureBadges: document.querySelectorAll("[data-feature-badge]"),
  importModeTabButtons: document.querySelectorAll("[data-import-tab]"),
  importTabLinkPanel: $("#importTabLinkPanel"),
  importTabMarkdownPanel: $("#importTabMarkdownPanel"),
  importTabZipPanel: $("#importTabZipPanel"),
  feishuAdaptWorkbench: $("#feishuAdaptWorkbench"),
  feishuLinkInput: $("#feishuLinkInput"),
  feishuLinkFetchBtn: $("#feishuLinkFetchBtn"),
  feishuLinkStatus: $("#feishuLinkStatus"),
  markdownFileInput: $("#markdownFileInput"),
  markdownFileLabel: $("#markdownFileLabel"),
  feishuRawPasteInput: $("#feishuRawPasteInput"),
  feishuResetRulesBtn: $("#feishuResetRulesBtn"),
  feishuRuleTitleMode: $("#feishuRuleTitleMode"),
  feishuRuleHeadingCap: $("#feishuRuleHeadingCap"),
  feishuRuleCalloutMode: $("#feishuRuleCalloutMode"),
  feishuRuleLinkMode: $("#feishuRuleLinkMode"),
  feishuRuleKeepHighlight: $("#feishuRuleKeepHighlight"),
  feishuRuleKeepColor: $("#feishuRuleKeepColor"),
  feishuRuleKeepUnderline: $("#feishuRuleKeepUnderline"),
  feishuRuleTodoEmoji: $("#feishuRuleTodoEmoji"),
  feishuRuleCompactBlank: $("#feishuRuleCompactBlank"),
  feishuCustomReplaceInput: $("#feishuCustomReplaceInput"),
  feishuAdaptStats: $("#feishuAdaptStats"),
  feishuAdaptedPreviewInput: $("#feishuAdaptedPreviewInput"),
  feishuInsertAtCursorBtn: $("#feishuInsertAtCursorBtn"),
  feishuImportNewDraftBtn: $("#feishuImportNewDraftBtn"),
};

const sampleAvatar = "data:image/webp;base64,UklGRiAsAABXRUJQVlA4IBQsAADwqACdASrwAPAAPlEgjUSjoiEUye74OAUEsYBfuXrLuLru28urkPypBPdUPjepLcS+bPblevJ9FLy5v23+Jj9xce3kktT9gX4/CI6x8yftSne/yPCngKZEdydcT0EfBPmc/j+dX279gPy+8OL8V/2fYM/TXrIf8XmH/bPUY6Z/pAIYB1OTnELwtrgEe8ZIkR5Oej+aQHFtTJz2yDNDwW4OYoC2+Ek6h7KK35XYJKN4mRlOAsABloBQtISrKVS2tL/k3dNvaJWYfJoJZ5pz0vhyK392w+gBtVj4uOQhu5DkJBiEqNSKOZECYDOioxN3/TXI6meIg1WEp/lf4T1T0UfyqY1E8Y5ub7/BlPZuciaqCZ2i13JPlrrgXDVy+uc71yyfToL2ppCavDQjrZcIkE4+PRKaJybkKaOX8+6V38xgCK/fIWa1eEGEObMBJK8uIqEMj2hnzcRXnbUuP8BEW2e3rFrpVK0oye7gbi/dNiQuS1W45o9c9zDhd4BepyvgiZuvEVqTxX+RXC8JqZiHOASJnycHuF25+yhsMUCTCv3xDLkiog3R4Ou6/LjQwdPeHXj6rmmQ0BgIlT2gTVJGG+h3FdzFlU5ACJ3en813/CtP9zq5QhCl94wcmQCpK1JshSJHMQWK1L8Im8vgV57rfFWmQtx0U/219VFP1x6FIXQ+IP3fgNuitD9QhMv7BUcuLWj5aQnZyzComYgqHFMLlSDgNMxRKRNgkxG3tWkc+uiLjIXYpuIceyTCOi89ARWjJ3k+QbLISTfzYngHkmPLdPAS101AgFK9vjfLnQyDi5h2un8P99Xg8ArtnVz23G9GmYh+GwstHrI1rbzslB65BGVNLkIpb0ugi/zByX7btjduzDgxTtsbvOGec4v9KePUfSUzu5b2RqD7ElxqpTuSzYphWcVLk2Allm7+sfmo+W81KHkQ4EyVUEOOiTgMmR5pTjYZw5dSHd5/u1rw+IMdsGGlIpTr6CMKcT5cQ9KUVY2XVieS5o2Azy9V7CZ9fiGq2E8DIhTHnpz/D6OMG8ETClOhGhhqPOsRi3IuBqTGD6R1Yfep/S3U6nwcfKj9x6LaHcAM/XvsjhOIz0tSiViEgBAghumWTxun7TmrD/VNftSApyOJpwb5rFcuvyu4Q+IgW1IF/bbqY5YNrmRkvkA46mBSGJxZBtTgMVx1JYb4eQNZGyAKqFmYIYiRT0rM0pBJ0iq9EPao98fZWqyTaUgXvEYyX8Rwpm+JlU9+Uz5j91hGTojHznilK4iU9E0p14e0SyLN85sNX+Ds7dE5iTjMDTDGnepPP2yaPCoX9dg9PFM2n7/attVS9ls28+4MJ1eXqihT39HTh0DDpNPrDpuxY91C9pWtq5c7Em9Dun8kUkKqTSXhTvar6q3qx7dA3yRKqeqvl1OSz3PDWTFxETrG3+51vpCFUhE5RwR3XjZ4Z8AojyhMwojFDed9GTGz0p6hRbc+tOJl+JcKPto2g3/VYVEWL5TtyrcyGNGOEah+7I3/xcMIPF7tzL8yBLSS5D6Pl+/bS62ff0ojLDBkKetQQ4gG+Se2dSWMoreaBUcTBggiLX2SUUEXtmXIAlN9Q+hZph1H/PHlWNncYeYa/39DI/2M8oethPTqndh/E7NeMAJykFBDYi+sgDGxzF6Qe7k3WOKm9l+8ahF51LUj8tQQZBuLAmvt+CifwlydYC4CT6BJsfPkQay82cyCUjbscKOy5vrp/S7M3ULpyiDTmKbY0LJciBi6E3Qlrg2Pm/mTfTuGB8PfQl0HboGJzP3dsZoMYV9Uh3dadkYNxETGKed5ZU3AAP7ZCQ0rf0M//Hn/KJim494bpp+9biXQnGfK5tGKHhWCjc/0tuCEYz/YLvvK0G2lyxwDromrdujd5ElqpvXrBbGYwWVwJCMJIT/L8o1445QWN1Yg/cT/kOwXpb/XIP8zTSYTc0CSlTm48ay8Bh75l2G6LmYGCY0nh/YxqRryTBUvv5evaAFJIp6HaYSbU/vrY5qqfxHQVobFE0dxYwSKjYPPCFpEYGCUqlZaDnJmeGpKqw3Zj6X/kctX/XoY2tLy9LUEhTZwdy/IaE4Q8lYNUBRP1MQqUXbqsPbc4fnPwS5J06/LSoV23nCVCU24WuTC7vBYJsLDtWf9TrH9BERW2u/VzIfcpftaTo4rlfF3DNCp6RvwB6fZlMPqefXvquFsZDf2csl27S99s74vEbK1S/600GHS5/5JgNTy3Mg7Jz+H+xKCeY1CkGVNdG6PB/k6Y4mCgd62/g8PodL8XtR0eHregWNgYIlpYMc+W1LnlXB4Jbu5U835YTP6G9s+x78ka+24vVZ0MxM70UwUqe3tiO+emDzJ9X8PaHU++4t6wZCQ3sPB0hlkJC/rRQzCRAT+Z9KH3hbBMmufOlRL+svCGWu1XBfbKxU7mqA9TLsjM7L8dRscGBoHpX4iUcK2y9dG6RejBEfDfkFDXZBU0cR65X/vhnqs8+ZFG90z6jUA0JzAD3J2AFrjYHfnbSfa1S4pEi85Nrm98a/k3jUXxkRB036n8w+GIKk7pFbkTb3TAR5jvZfcyuU/9pm3X5oKflVaSKfOUT63jM8aD6Sb0qcMxG3MV6/EgRXxbm+fIkFxbd81mLTF68xrbf6gM5I3SrD3JobYu60j7Dg0OzZ2o4CoOHcjy9+YaH7DnJwN8JwQo/pRT73NlG2xtOXbuvYZwxHVhwy7BBvO9FhuTIeUfy1BiPc2gfsdcI9ba13N1x9wBj43zUQTnnea5/anyJLIsajO0WrZkkpC6Ab32VJCIDeVaOuLxAHAcbUQ61VTlFhYklep4r9Y0VLy+44Ay2GDxmUID+WQ/hqOt0ZqZNtzjoOa44xyRuWe4TkJvSEQi/6DFIs2lbnOBdGTuT6AFyg4FOeUBWao9PPNzOys7tAaHHqg+up1SL4tXmbu8HQl3PmKDhdK3GDfA/EFs+GagPDK9b3loAdhjw6GJvZh6FQSYNN4ZXlUG9HY7fFCiI6f4PnjStVXRuhbf/qhHx7IQoDUxGZZorrXyOv/eWIkEaENoXfgKUrhB2jkzRxnd5MQZhoG7jrx0GHgyoa+kXFBYOnzGtCAyKT6HCIDyEmKO6xMSaSZH6yW+Ut5mEWRKBaKe+3aV3t+mmKIq2Hki2kUkWoOnaiZIxIXaXsAfgPRU1sR6XM46OC4luyRHIm92mECimOFJGn8Tf7crtR+t2GRUh8jDVyMDp5bmRExxfJgYgoBKKG0CDOdK04C4P457YoK55hqPwjuqPhIxYrsoUoHNahGRODQLBSvHPyX1xfGPA2zE7h0e2bZwfnriGBeJDyukSljPXuJp3wM3y7CuMf83u1vRWZiTRyGl7c66s0sI8Y841gZ1P6EqMYbDroAvvvDWLwb+3V7VyZVkeBcZARy9EWFiOWbHa/oZz0PUMxnI1EYd6iKMmMQGFeCCA8StO6nxQcUA+aH2EkWYdPI5WvXPOF/gfgn55evBk35pDfD0YsVvSy/yU1PjNMutaCi1bBAnzFyZVvwiJK4y1zVDN+1tJjCWX/53R2Da7nUTeQYAZV2tFBie/X5uaAsZBF06OYDwY7FvlShqh42xzplpo63mExyNiSRt9QrGLujwHYsTOgW0ctyxmlm3Yyyt+HWVGp8GiPa+g4FK21+kJqSQsFqHiJcqJgCQ//XrSyExJk5xi+J80/WjHKfJaLHPVY3TzZhodI3IRcmi3QzjvXejArJRYk4IdvcBTHKFSQqtsphpNKTaXiobR/dXgNu/j7WUfZGOqg6bxKH/cb7qkA5t0sv8r8qWj5oAwex7GDb3o/h2QJBa1+20oEXOIq4DQHOO8mQ98LSbRgbPa7Jq2fmC+RQmXwUBlyuTUtVyb545mg0uyCrA2fmbp+fmZR8XtpBJq3TnOh1PdNgBunRkbTFtaLBvcrObNaY4JX8twHvvRNYJkuCECtTfLKozNGNjgMUKyVD9jCijC8NfrYpyAIwto9UjJL5Cp4SwfgVZk3DsSJHXaxGDYA1x9Yl7m4WmSm2FOsTex3ZMmpVgglWNJ6xJHE3LB4nYy6cJmgqSA5h1gAdwE2A1Pm8oe0vDP9JNgDF0lIDAJYAo14MG32mFnaUcKu20sZ3KiZoCFimeejdq/mVZ2CHpH6e4qPoxKR7BzK4+Qxnn43uhoWkcAMkMWz/fg4IA2Mm7r3v9i73Q2TmpPFGnz8atBmpkBh4zk0HDeXq0hTNy8S7OaNODBWjwqQ/VUBKnBy+ZAJZageUO+6lNHp6u7Cl+Ubz78OytBJySEP4Mjx9wjed6cKPyGA/KnW7UHaDgM+Q35uP2nu5f+XdydOvNN23xsgOh2hOKajRbYL53MvTMamOscppkBfqm0y/O0ikpnW2n7QPKGBZc1zpQucNloSAO25f68CH24tqK1zizbIoVPyqnaPcp7lvI1XwrAJZTI71Ex0xflf43buhM1zBE1F+7YjAhOcFP7iaHBZbPfqyAPcdpNE/2Z5HB49OtU6N7erJGoboTf3jwEAXgpGufdKFFO8K5lThu9oKpRp29gMRq/sdDFR6r6xHSEOavaGUr56KQczLv+0tLsp9TiP9MBHv48YadUDnCCCnStsql+UjZLgw8vA63yCwUFo7/7gkQvUO4I7X1ZRsX6zUldpqVDeWATVImL4SHe8sEsFIwp3nI1uYNIyJlhkoo1fkDc2C+Sr95BUZGbdDh7DyxbJFHONkLQvBOsqDtnaiw9a/sdgi0+1uLNDYeVM7ggRBE9m5M6I7bPSB5PNnRL7H69wE0k01UFFiJdhZImB/lpQRjKr7e7pCYN/cX3rAMtz6U5pRf/piZVCj0xBYMV2bqlVhxxWY4r4JGG/sq2wVF8MU3mdS6KjimzceBlYyydlxTCyaC8TJPQntFY9tbDxO7dw2zP3aKN5/tNwKiIAyW+faA7NeAe2FYH7fJ/2856W0cNZTj0fd+VxCEKPnu58GfGzbrzV7kBcI2rsglyWPR0baS009jMc47DXKSoRds29OXBpEK6b0dmJOWsH4CwpHViwwu816m8dhVd+87O9mLsldWS5+7jG4npQRlksXWPDIjcjt4h3X74SCGyOVaWs8WJGCBlC0UxxlUYHie7RILe8Gv5BIbp8z7gS677qSZKirvpgPbqrt7K5FhMsOPCOS8+oCv7+mOXuXbxyBtLVf+v6FxXc5jJj9fMFcXT36i+LbzOeCzfEgzRwfL/mODY13Ppowf7yLJizc2i66N7cfgvPRjd7IKfmHrzg2Ho6EdiJWZiRupAlcgdiKAg56VJ2Tdt4/ZDd+gk1Lmojgzno3F734xUjWCmOVaTePrbl9CcdSkB8xyfuzsclLie9U5uDQ7/9h5d9uiWV/f/9n8aQl19fDf/nbyq+93KZQwv9ffxA7ifeSERi8BWaXqwo2uMNWuN5r1zQFDTaDIp5VISx8RhrN9z32rxnIgf6ikl44zWWlqsugOF35nMEGFYi2VwFtTs77Ta7mcSLOItVJLOkPZ+x4SaEiaOOq5Zy5CJn/O0IC7AxAebCLi/d/ty8INfRt+X/WhmgOZgLVY9SqybxD7qg8+li64X/vbIcywvXqghMMoWKIgL8Mx9UDqCGG20OEYf4tuUX3cQF+D7huuvFlPv8VFknv8pNslGd0RBbgas8C9PzUDZMcsM+ehq48fE+ch+IDotD7ugQdJyWwG7JKdD4cee8SbL3NWixGgmYSoasMRAMpa+XOcwI8onOXHISHYcyWfklS8MJdf+RbFZl7eDKduvCa/e7Kuq0cOnzCOVUW0NVGfDNWPMgINn3Sgidwfx27p/fJFpqG5V9M+8WRGgNa/xr+qQh3IS0FzVy7v04I1179a/1Yzdto0AtsLL9v1XodcgWIEvQDAvqirE+lsWXFc/4BBtUR5arFdu0BHHbO0j6xMVDWwA6buYkco6H9yuvPnvTjpzqaiKKib9Of7nZX2qbGbIZgAjQ6xIFlm2Zv8addM4sY+Cqdlq0CSJdZkWvggQxv/d1fPw8STaG4QMOAwf/2um1PMXtSKYeniAmUpe3ldP6eXUChOHHA6dZ9u+cEfzCocpo4X7yaa5GVdE6w7hln30dK1Sco3KQgHpoXyJ/t9lY1zKcNWCJukSC2g/krP8R9UsEvZJfhJXf+QfvfLiraS2RgJg+ocpkVqbrs4D98erqNYlBxxW9A7i79pUIJbpYSlXiOBZ8beXQamdBJjL+GL379kVnpmQ7Mry+LdmnLPRndhu7t4KQCJt50AFJ0P44YdgUUf1SjIVXD5D6iLGXSweDp478NXZ2ZjgZjWG6dRza7eT8KVRzdadFcmkqfzJEIB/PtwEN6L45oPKQJ6sbdmUgZsNTRCfx5xyBb6x8sxlNXCd8+87lswpruw07lm/sLZEuMF4PijizvbDKe9fofkEne5AbfwYh+8BQ/GCK2m9yEu+DMzWwc83aERL1pv2zugRJSIKirGLpe90ubCq4DlfgFE3J6jW3ZAqqcI0onVJCDJlyzI1NiAAjqo0bT3af+MHuDRXpXRv/OFnALDDH74vdEn1Vse/XvzR2LwdBeoVSWLfZzH6fNn7xiPSeiYEH684OVzA0BTkriEoJ691YsC82O/bOYheVZTM5/fHVVTf5iRbC6Ko1ccX1skGDFsfOKuqrG/XQSsBhsMln2+p6CkhghqAfQ5uzwsDDTlFl0vQLTof95Bz3LE0+i4pVZE+kh1pWTuab0zATMBCf0oE4LXj1nYLeSuqtYyb00gFHhd2slO14iv9dR8QlnTKerOBWUDpnCqVx3/LvvHE+r7RZ5tUB97uwkni3vtZmQLizfRhDdzSortoRPoaMqymWArGZOzLchu9Gy7kpg0WCG2PGrkiWp2HILQZWIyTK+x7cP+pvUhBjP1+LmJMcAQ/cQaqNhbQDIls7FhzGm9yCqL4rRAmjNvvtJ6KBL7cB1sZAlPDb8eLUK2rphyhtMML7qmhF53lnqzl9pIEES2Lh+9ivZDQT2hXqxi1Qcn22czkmSRWiPGzW0SdiOU3kKi75DeRp/KFVXVXM28Y5g0OLjk8xYDqcl2gaVxwfDvXo9jiEne76v7td0Z3UeFAVlmtvDoy8zt3EPZEW/KOjD60Nyyniqn0n87fjHX5nGfvgPaegJi+xSv7TbYkJqa+wKxykN0aHxtPevfzM+XamM2HEbRwzfAptMtdPDCaTnoKoNVr54f+Lk1cABmpU/XFm8LzrdPZFmYFgo03lki834mkfVRK4aikSyuQlpC9illCH/DujaRQ2XJ9fJbe1U/idznWWwEU8Dq0d/BiBcth7QaGHM2oGUhHIrdU8xZTB2sOa/YIZ0mg/BRwzy9MGadmtcovrYXhtOVSThYnGsPK5gRrMvbWwc2UOKyip10LXU5DVNT+ev9QFDTeveCRfNPK5UUiUT1759tvyLvOMl+5HcOUhdQCvHNjKWQdAFDCtLavfjnhw99SgQ8ev8g7GcI6j+rOcBESVAaFkyaM69rUl/uMvv9vHqj+tcD148yUaa62J1X6l0XBCTElkgWVIudkDJjImdm7p4Gz6YIFc2asoHMMLcrROxrOVy1DSL10xcq3HPGhkTwnceX4/G58nH9ez1FXckhkCOCLtkqjCmCaN7RYF+BbxVz/uykLoGbfnY67zAabYu8xbTGZnzmIuS+Jum4mb1nNPGa/+NpYBz2as90XwpoLp8LzkvQBOzoLhG9dcWKrMBW6Cc98fd8AJixaYtWwk98QZ0E9XAwRDRFVClRdpwPKAiEV8MZgNn8avHhgfx6cw2b97mOUlusclQIy+01mMTDwn7Uo4C2QwIENRBS7ls/e29fWDyLHKngXEhGfbdSBtm1ENpmgF9achRZW/YwzzK6R3HCml40kYncszjBvbm+fCtldiz70aGHHPsjHXEPGv/16RTsXGjF4kjimGRphisVnNivnJ2A0LDpKGKqIDyvLjrOkzLvvP5Ya8aqaM3hIkOnfe7u3JPdM3AhCh5Qj8EUuESL2xskvUpQ1UqugNofaQKIY4UGk58arn6aPisAN5mjN6j4gCAQZb+SvA5wlaUTI3jOxUb19j+0Y5TaU/ibkhrac7/4qthES8yRYq83N+STfsDyqkAfYq0HOHLFv/CXv6WMQ6rdkCFcAvY9Fn7n/ZeZnvEjX8iKlJ3zKN2tHWu2gAxiuZXNObsNebkemAH/0vJsNaqy0eFj4IKvfrYpTCNzoNFrnjZZJxde8yvvYXlNgggq26yCvhNGPA/UmcevZySQlph1Ak5vg3bL7OkR0dHZ9/AC7aj7+odnrRtV93x4xmW/ZY9/3/I+EWrcVkb2VYc68d+YFpeZwXjFowug9KOYtGYPgViL3s1M9kEk1oaGErxl1Sb2Ux8R+bq61xHiymjmm0EeHLVwWs5sTh0cG7dHxJY/RKAPpImFqki2vn0GvgQKqQj+lcix3JFRlDQTPd033a8/paulUgmFwha1M5m4AyllK0gn9fsEMzkNPDsaEH2Kwi9skurODUdyyI9LSFl7CFdCMpmIRS+nL5lxvw+X15rKxYJSdbfXIom6TRO4ZR4XJTt5rxo4yvZRmOpvDg0LtDAzBf9jrzzNx44Xnb8urTFksZEwlmAPhQARCjcnuFyRvfWQQN/EyKSAXx8vRiSml/YHAu4UQtzX8mjQ7o5uNauBxjST7kU9OchN1eRPUpJgFdwntFxw8pv8wiRquUDPpJl9vzp4D9gECZmxrE/IQcZsw0Q3TTJssG6do/ibgQuGtSVmerXZQknfBMM/bNvq5WYICiON5xQXXjJ+a3Gc6UOI9wLEP0teruIRJcLxRn/eNq1Ez/i+PhKORG20G7T3JVr2vWbR9/OlpqNaM0Wvhk0LzNYCvC27Voxd7HyZsYbx+uYGdquE2nl6HNrnOT/rVaGUsWgEDmp2vAFRKSTcTl0yCj+4nJTyXnfpTxy/BsT+C8uTiXUDrY0Lh0fX+inLF9cx3JYRrPNGiMHlo08TsFvy7PTwk8VIMNmQ181/eBF4rK/D61UWX+2LnZcw8qUT6qQw0EmGEz+UHaxpg+dWyVU2R5aaX/wc//zzoB+bC6ygDDubtU+3pgrBuWiofbpQ0ZnJBeMh3M5KWVMmAo9BJJHbNP33JCC/lJzBOkFe8S8qJs5x7EeAbM+HPjBZ5u0dudAA67PvM4TNa5jBvUrJRZqg2gfRd/GL+aCDibNGWhmHYx+GUqoS6aZl8Dbf9+8gTofE1d4lonVxYY6EZ5vUXXkqQWK4Oix3wYBK0wxCwMUUaBganxtAJBpFs6jGLjkiAyb8FjSPdG6VwW3FS76v9Q99Cof3BCUNFtgQNY2ykDD323ngksznRQpy2vS/K9GTh7D2eI+tgDPBnjXOO1Uf/cpl/CnIRgApurtHYMp3Od6C9+hgmJBjpsUtZOsqUPww+qq+SNoMvOuvqFUdzxrMTipzxuBudLuOME7Fby6FY4/f+ARAqkT9zoFdCzq+J0DZYUxA22O6W3LmsMkkC0i76Zc+tscmNldqFHWG9VuUD3Rb9H/7XRp8vk4E3j1LVBZaEylpa2QHXdERXBTTBq69Z+6mgEUq2pzDzsdTT8L9HQNVRvmUlJn4PBGm9mp3USlKowr5qkkR/UpR/PDWsljjd4NVU6okSh5Ooa2BVIQx+VdJX6UAUVhlk0vHSIxbO9cD+yZwkRJXELKogXT4/99JO9v+7z9NnfGsDRsV3OtCwIz94fX5+gC5HMvCNVmGNfC+iJf8FYJse0k8VlFLYDVV471odX5IpwUS6Au/V37bsoGaaDZGEXxsRkfrHI3xVNulW5h5fXYTlem/Crn+k+Bfuc6hXNSKeHmUuAP4W9KClapYvjL8maf2+iRLqz83R94WJvGft75EoLjc9aVxXaPmRzATvH3P+Lz6TPVFZ/KuMfAWUlmUAcfHk7Gi2fkM0Dn5y1lzZbMVkH5sy66NSzJp25NQkxCOht6ZQO2edGFjoWeLQCLTf+INPG0LXW+LavFqM97/51+LHGE/kUQkRLgUllmNfJq3RqyC6fWrmUSvgHKXhdPr4GDiPt6WOIXP2XGY+UiRd7y9ULxG+UALt6GNigoS6P+u18CQbtNm+L8H6jsnvCiwPNNAAmHbYqDu7q2F+jvf/uK8AnBdtX+CzPma6NT0SjOOk8vcXHGX+f7Csw6C+OjuRsHaiD1M2g+ylYkyrPUteqY590bU1yKyTkzTj9v1Pji2JqLbxM2Pk/SphSMGYBf1s+fm339H/vab7EIPrhU5IoP0fAC9leqnymKwqIHyyjRYaqEMOwAOSRpbvOQjROLOssRAKvqZZWgxyM+YeXCTnz76fTfL2WhFOptvCN7juNkz2hoFmXotphlxDb7LsDNxxPVCA4MduCbOftmoJVaGjx9dRnoEHIkVizA2+7eS1GojTv5FnkUbjA04RYnUrpUq4ThYT2/zN++WKsRTQtx+62Frp3JJck40R1CY2YNPxqoDlh1owuJRscV1hQJl+UURZ+1DbDTrzEKcNt9LBCqtaPpysgFwMAcjsK62CUAnOKM+x3+uLRvikU4QdPNphviGhMp95MyQuS0ZVl1yfHPjNf4enXntKEYiirQ8GVq9+V6eVp1fNWJEA0IaP70ZM3nxDobcZUPMi7PmJlt/LhL6990LXW3SUOR7cOcm8bhJGXy35Fdi73wXLjoXsEwsMdoOVTQNQ7xaYocVXEI2XNtS47NgPuJpn/Q9EcyYF3p2SgnCs6EoY6WKnF9pPaKKHWEvQofvjK6KheaMaz3MJdb6J/9r7uShQOmQ37YXCYH6H67nspC7m+e0MrTSbKB+r+xv5OMZdi57+MPX+6SxFGMZlKiYstzq1hU4hNiG4Iei0qZCFNvK+WbEVO5MfJzqVEfcSBdQHlZB63L99XfDmoE+iGTe6HDfXMc/T8ZUrOVBMh+qx23ZPh4C1UxAI3rU+l3UrCbk8u1ZfXuV3VpdlfrVFzxekEub3/YymmE1lsV7VBKe8wiB0LsQ+juLWUqVcuf5NyjpLMnYadmiy538eo7i04xRQUxSCBgNaO+R2KHwiOwxqn7F5mqazOkOwJRmhGgcgmtl8h2NDlknqKqk24NdkVZ5S1hTaZ8sY/OhPKJThgf/UHNCR7mr0usKhiMo59NbGhZcbSIgoPrVH9n80GxEigwtE6l6aewzjgMf1RA3Be9oVzZMmF9IXJ1mvy2/1L0IG/lv4VgyAPq3CWjwFz6c0CCLLrFifqBvtCGGGFLA4sBqGpO7jGfwlw/dhRcc0ocQATlNcPm9l8mpuhMWelhu3P2KdoiJRcvV8nt4xqkKIzhPU3tsPKfu+eLAqvUTNG+yJDAfaWsRJ3RH5BlZS0prJZSULtlSuzI10s3zOk42KuggKuIirNBk6hRkYOss4qw6Y/62jma0kVho3a0iKI47pT+fOO5KJAksUokdG323Kfhz07YepPHzKeHRdAFOm97VPSN8Bg7zpAzsJQ9x8TV8RvY3Miff7Fox7FthOCQ3hXStYdS6MB5QrpoXgeeGU8GTThlFg0Wqoi8TLIfD33MLtjXfhdiMz/YWY1UJKN/wOxZC16dWFWgCdsdbSxCfl+ptjiD46vJk64ElfMI8rJDkbFycR65ZSx1yuiMr6ema1h1f9hpdOU+ZuIRe57GmIGo5O//iYaG87io3lSGyN2hoUe9Otk+LCqYdsJ3jfvM19VdAvdtmJuZuGqm03iMdfw29O8daGnYvnwPDsVY19BOYX0R31RD1LjANkhIrAc8CaoLS+Ef0E1rzeCHUnJaG3QQF0S3INhwcHNzCkCJUJPl8vB/Nm+qOZj1kG9ZV4H69+/hzaCwP85jH6BphRZDDE6trFFg8DNcv6212t5rmKq8f8F6NnLiD6JqG5GPsAwQ2xpqM73MejyoWtyPV+SPiMokTLjbbhIFegGt6Emx2cwLGhSCGG09PybhK/IiEcOcG6tRrcpjhs+HtyRgp76wadEbWfWkKCqUlanwMtMbHozES9nhA9bS1XKa9551W6l9ZNrjpgRKwC7yDBTB05DUh3mh1LzB5mKzdaR5KDqQAz9LUkt6FdWYPSeO5pKc1gy5JNt3iwWYepCuJY2XPERjVTbzptPZ92LA+DV5WB2CM+dK5NsGWd5m+VGRikWDArVStpb6k8lZeQUGPSYkW7nJ6maf+knGqvjP0AKpFZCKVll+QcXDo2UqFtDBrQHKhVG1EvVSVXH5tolaSks4RF3Nk3PhtaqbQzsPxUlzfmmo3swOA39ke0Y1GTPlw0HTsR32uMubdYvnbIdQ6kFcQGQEDfCO3gMoHGvVhydoXEUk2yAjURge4CIYVPFR3r991COjHuE/03GFL68itpqy7xhnc6+SyHk8gCgyDDJtoz7yGvaCvE20k/1uG5cSH+FF165x2HYC5XmeyxJKbxGhxHqoCXo3RGNlhGj43tSaKng7nDSRt6w0+psjbP7zTNwrtsz6oH4G2vHxb3byuL5n09UFB1AC1F8FVP4yzKp37+SpuXLwU7AwVzti3hg5ZDZ0FEzO84JEnicQ9A/5YLv74pWjao1iZ7qsOY5lI2qo+tq7w1yc/qAjei+ekOBuFHs8T2J5pHVTQpW8IIdG9eGljsPz+Lyt2n/J6AKiRArJ5HLgx69xKJwWtYhIBLFnkTU/QTrJvJIGKD03wiSLPFrBYwuCg6MTqxavYEGHacbMLjOU4rNBj1AFm4XSfAzwHcbq5TGACUPzaQJKKNXBbV0DRGmOyOxY5PikTxk+9Ihs2xgKLIzkkpyulJlboyjMAVDydX9f1d+DSwRPnzdNwcCjiT6gOZy7bIPkaFUg2NVttZut5mlK5Z9j+/0wZgRZd2H3yFvqGfFuObU1rWncV7X6ZD3RVV5eNJuIe0ZwrBXpDIYdCiNUpw3+X9oj4cUhtXMcDeZ7Hpt9lN7+FkLNSXbErmRYlqbgdcWaHRcmJKyMyq4jFxmpaku8Shl9byY9rFpMwsShRlCYUmaIq3xmgFkTcUkEznyLZ3de7w8tW72/r6XyELR+yFNTo3tsoqjUNLMQ/YU+nopTkEFplRkG5MK+fjSHpwyTSrIcj5CociT4SzljgH2W1QZxuLKmNf5aIT6EexK+4+dbBLGq+cP05awkE1ro4L+lCuHwWOKwItzpyFpgyGSPLcBbfsywr4dsFeteQgIWIVOYcb86LaLR2076FalOGISIY2DffYbum+qGXZuP0QC8VXLd8aeoz6WG7O2I7TJzBFf+S/EgGvbzofidfTlrhzK7t3bZUfoWkcxPW2QpHJ1b/FSIymKeu16FxITTlDF65ekCEIJj7mRqIvPM161UzqGh4DN8CUi/o1nvEm9GMCos7qtyBHutCzKwSvgED24h5wpgpJFWnfZ++nlqFKn85O+/yjQPSMTAm4oYjpW/76M8ZwkYLJdyZ5ZTvlXhZ1rROyFLIz8JQQ96OBLCz8BawJC48FUrZLTjsoqRlzRxMp+Y9z4IQNJPZZvZ/M4xWDyl5f75ug3iZmgoD7DHOBjdZv/3+vVQ4/E8hXHr+PxsBzudXwB0OkiGd/goHqX5ylGekZdQ3J8sAVTxHerfoVfG2TbaJOKLELfZTJYYzE9akg3uOLipbhdTQTOof/msLFCNEGbDqGQG8I2jbZPolvrQUR7JXCj7ev4gQo+4m6IfR+vMM4izMXyZn596KIonJOfPr6Y21IC8zKnhkNhsTBCBtInTIcQXRkuq3uGYR43H4yt/usW/xFU/RNg0Ad0Vr1AAIhVlW3D6DGrw1WyqfEUNkjpUFXP6QBPKNBGntGIzL+sicMZJuWUiiH+uuf9W0umwfDjCFJp9bcUG6bcvNpfaEF+z0u92sp2rF54FSTz3Jx++Gbnma6YcAnQLPBg8NcwX90GC+aJeknWExVeDr9WomqHYchaDbTjzNznP3nLhTXtdOrkjiLsU4w2974NiNBOim573iMDOaQdYPIivEHTknpeBJPzYCp1gajUedCJUoeaNQDIdJFXARLagFmKVVgf/Qbv3T+HZRD7fJrdYW9sb898IiD3vFco+b427t9Z0NZ4w0a4aILc+PChYlQY1IOibqR5MiUWHZ+mdMTMbrahrUzYbfvhiZj7IKLejQwbDVkA8e8280qit0lQYeMW2pCmZdE7Ee/MkRUqYixFjAaYujlFPnlpDweBGUbspXPNYOgE3v2hY71mNQ98t0uVJ6jl3+MDmGD6EiOLG9c5aFgucvmFlAYqbx7WoNIdg8WDIrhY/3K8kDwEnN7Kj7bTzMd23swFv1aE16ByNz3yPYEpG67l1IoiV+z/24DdmDbYky4YCeOPZuoyw5wWgQnZRKu+QYY8GdOO2i0AxmQamwuVTA6nqWiuRf8AJnxaViPsNbzMrRWMjZp5m9XNv5S22FpMSjx2wSpB2w2LZXFjp0pspmMk8KG6vLEifa23mS+TirH9PJWaM87MfJo/hyfDnBhM0bALHxIPMfGBOTRJmfQnyMHlO77BAt1iQjfOq8z6Iukt9gvssq5UZdDS3y6aGNfSXoTirEuND80l9/c2iIbT6xOTJJ9AGLnYBxnENAf26Vf71HPhN69nEXSwDSQBHl1EFJ6S41dSQaGHDtyORh8rtFGn0qsartTNurnBzacaAySeI6q63zy4GzJ9VipBAMpOCUwT3w0qRIayrDTluqxrV9lwOXHgYqxPSEYD5MWo/pM2c/BjXhR5KDatlvbtPtDKUvnOfVaKMMOuMVaqXGpXFJ+YMXfldJeQ6h0GiyOSWSawUU+f2iPWmtdcjXX/CtQkcV3kFhqIT4VvkSaoQkaVpqWjSIqgsjAiGEfT6i15+UI4cqEPtH0dKQfauqTkTXYzQiLD14c6ACUTubAfDtE5Lr0QxjHinGq5YfqUFSfvrqJXT2RvGWzqvcUThEFxnfEzfbFUueOMNgmNaFuCtBQ2DzZ7Ykp6llFcxK5T1FzEq8xbxPpftALT7c797IZ6TNwJVtIHwh4NGWh1NSCBfr4kqU7zZ3V/eWNfsXFBhfj0Wsk+Fd3HVU1+DexmHfc/bs03rerbE9W9wsHrbEiojrmQAx8RO8PgqFtEQbpnAtKKO3zN6JaPOrSzBAvnTs44nPZlC0NZeAAAA";

const sampleImage =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="650" viewBox="0 0 1200 650">
  <defs>
    <linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
      <stop offset="0" stop-color="#f3efe6"/>
      <stop offset="0.48" stop-color="#d9e8e0"/>
      <stop offset="1" stop-color="#efc8a2"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="650" fill="url(#g)"/>
  <rect x="95" y="95" width="1010" height="460" rx="34" fill="#ffffff" opacity=".45"/>
  <circle cx="735" cy="305" r="132" fill="#222831"/>
  <circle cx="735" cy="230" r="62" fill="#f5d8c9"/>
  <path d="M605 502c23-111 234-113 260 0" fill="#111827"/>
  <rect x="210" y="318" width="305" height="25" rx="12" fill="#243447"/>
  <circle cx="538" cy="331" r="45" fill="#111827"/>
  <path d="M190 420h370" stroke="#ffffff" stroke-width="9" opacity=".65"/>
  <path d="M190 462h330" stroke="#ffffff" stroke-width="9" opacity=".65"/>
  <text x="600" y="598" text-anchor="middle" font-size="36" fill="#ffffff" font-family="Arial, sans-serif">Image placeholder</text>
</svg>`);

const GUIDE_STATIC_IMAGE_SRC = "docs/guide-assets/guide-static-image.jpg";
const GUIDE_LIVE_POSTER_SRC = "docs/guide-assets/guide-live-poster.jpg";
const GUIDE_LIVE_VIDEO_SRC = "docs/guide-assets/guide-live-demo.mp4";

const verifiedBadgeSrc =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(`
<svg xmlns="http://www.w3.org/2000/svg" width="112" height="112" viewBox="0 0 112 112">
  <g fill="#1d9bf0">
    <circle cx="56" cy="56" r="34"/>
    <circle cx="56" cy="25" r="18"/>
    <circle cx="78" cy="34" r="18"/>
    <circle cx="87" cy="56" r="18"/>
    <circle cx="78" cy="78" r="18"/>
    <circle cx="56" cy="87" r="18"/>
    <circle cx="34" cy="78" r="18"/>
    <circle cx="25" cy="56" r="18"/>
    <circle cx="34" cy="34" r="18"/>
  </g>
  <path d="M34 55.5 48.5 70 79 36" fill="none" stroke="#fff" stroke-width="11" stroke-linecap="square" stroke-linejoin="miter"/>
</svg>`);

const FONT_STACKS = {
  "zh-system": '"PingFang SC", "Hiragino Sans GB", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif',
  "zh-song": '"Songti SC", SimSun, "Noto Serif CJK SC", serif',
  "zh-kai": '"Kaiti SC", KaiTi, STKaiti, serif',
  "zh-hei": 'STHeiti, "Heiti SC", "Microsoft YaHei", sans-serif',
  "en-system": '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
  "en-serif": 'Georgia, "Times New Roman", Times, serif',
  "en-rounded": '"Arial Rounded MT Bold", "Avenir Next", Arial, sans-serif',
  "en-mono": '"SFMono-Regular", Menlo, Consolas, monospace',
};

const UI_THEMES = ["light", "dark"];

const UI_THEME_LABELS = {
  light: "白色",
  dark: "黑色",
};

const CARD_THEME_COLORS = {
  light: {
    textColor: "#202938",
    accentColor: "#17202f",
    bgColor: "#ffffff",
  },
  dark: {
    textColor: "#ffffff",
    accentColor: "#ffffff",
    bgColor: "#050505",
  },
};

const defaultText = `[[image:sample]]

她说，如果你无聊的时候，不想只是刷手机，可以让 AI 做一件事：

“请你从某个领域里，选择一个研究生水平的概念。然后写一个寓言故事，用间接的方式把这个概念讲清楚。不要一开始就说答案，尽量到故事快结束的时候，才让人意识到原来讲的是这个概念。故事结束后，再解释这个概念，以及故事里的隐喻分别对应什么。”

## 你可以继续补充你的长文本

系统会根据每一页能容纳的行数自动切割，保留大标题、小标题、加粗、斜体、颜色和图片。`;

const state = {
  avatar: sampleAvatar,
  avatarCrop: null,
  images: {
    sample: {
      src: sampleImage,
      name: "sample",
    },
  },
  canvases: [],
  lastFindIndex: -1,
  uiTheme: "light",
  headerMode: "every",
  appMode: "cards",
  articleTheme: "wechat",
  articleFont: "sans",
  articleSize: "normal",
  articleColor: "#0f766e",
  obsidianNotePath: null,
  currentProjectId: null,
  projects: [],
  historyFilter: "all",
  panelLayout: {
    history: PANEL_LIMITS.history.fallback,
    editorRatio: PANEL_LIMITS.editor.fallbackRatio,
  },
};

const textHistory = {
  stack: [],
  index: -1,
  timer: null,
  restoring: false,
  max: 80,
};

const cropper = {
  target: null,
  image: null,
  rect: null,
  aspect: null,
  display: null,
  drag: null,
};

let imageEditDrag = null;
let previewImageDrag = null;
let previewImageSelection = null;
let wechatCoverData = "";
let wechatServiceReady = false;
let wechatSyncing = false;
let feedbackFiles = [];
let feedbackPreviewUrls = [];
let feedbackReturnFocus = null;
let feedbackSending = false;
let feedbackAbortController = null;
let feedbackSubmissionAccepted = false;
let feedbackCurrentId = "";
let portableImportCandidate = null;
let portableImportOptions = [];
let portableImportSelectionId = 0;
let portableImportReturnFocus = null;
let portableImportApplying = false;
const livePhotoState = {
  mode: "single",
  file: null,
  objectUrl: "",
  sourceDuration: 0,
  sourceWidth: 0,
  sourceHeight: 0,
  singleEnd: null,
  singleLabel: "",
  labelPosition: "top-left",
  overallBadge: "",
  activeSlot: 0,
  pendingSlotPick: -1,
  slots: [],
  overviewFrame: 0,
  overviewCellRects: [],
  txtCard: {
    enabled: false,
    fileName: "视频生成提示词.txt",
    rawText: "",
    byteSize: 0,
    charCount: 0,
    showPreview: true,
    tagText: "提示词文档",
    remarkText: "需要完整提示词 TXT 文档可评论或私信，我私发给你",
  },
  durationMode: "fixed",
  duration: 5,
  speed: 1,
  aspect: "original",
  customAspect: 0.75,
  localReady: false,
  serviceMode: "none",
  generating: false,
  editingId: "",
  crop: null,
  savedCrop: null,
  cropDisplay: null,
  cropDrag: null,
  previewFrame: 0,
};
const txtCardModalState = {
  editingId: "",
  byteSize: 0,
  charCount: 0,
};
const liveMediaFiles = new Map();
const livePhotoHandoffState = {
  liveResults: [],
  staticPages: [],
  staticPackage: null,
  onlineFallback: false,
  onlineEntries: [],
  selectedJobId: "",
  selectedPageIndex: -1,
  items: [],
  isBatch: false,
  batch: null,
  batchPreparing: null,
  pendingEntries: [],
  prepared: false,
};
const livePhotoPrewarmState = {
  jobs: new Map(),
  timer: 0,
};
const exportProgressState = {
  main: { active: false, startedAt: 0, timer: 0, hideTimer: 0, current: null, total: null, value: 0 },
  handoff: { active: false, startedAt: 0, timer: 0, hideTimer: 0, current: null, total: null, value: 0 },
};
const cloudState = {
  session: null,
  user: null,
  profileAvatarUrl: "",
  loadingWorkspace: false,
  syncingProfile: false,
  profileTimer: 0,
  pendingAvatarUpload: false,
  localImportProjects: [],
  legacyProjects: [],
  legacyProjectsStatus: "idle",
  migrationReceipts: {},
  migrationBusy: false,
  initialized: false,
  loadingUserId: "",
  signingOut: false,
  switchingAccount: false,
};
const entryState = {
  mode: "pending",
  resolved: false,
  returning: false,
};
let onboardingStepIndex = 0;
let onboardingMode = "first-run";
const obsidianVault = {
  handle: null,
  fileLookup: null,
  writable: false,
  loading: false,
  importing: false,
  syncing: false,
};

function defaultFormState() {
  return {
    content: defaultText,
    displayName: DEFAULT_DISPLAY_NAME,
    handle: DEFAULT_HANDLE,
    textColor: "#202938",
    accentColor: "#2563eb",
    bgColor: "#ffffff",
    fontSize: String(DEFAULT_CARD_FONT_SIZE),
    lineHeight: String(DEFAULT_CARD_LINE_HEIGHT),
    zhFont: "zh-system",
    enFont: "en-system",
    imageHeight: String(CARD_MAX_IMAGE_HEIGHT),
    imageMarginTop: String(DEFAULT_CARD_IMAGE_MARGIN_TOP),
    imageMarginBottom: String(DEFAULT_CARD_IMAGE_MARGIN_BOTTOM),
    headerMode: "every",
    appMode: "cards",
    articleTheme: "wechat",
    articleFont: "sans",
    articleSize: "normal",
    articleColor: "#0f766e",
    articleImageMarginTop: String(DEFAULT_ARTICLE_IMAGE_MARGIN_TOP),
    articleImageMarginBottom: String(DEFAULT_ARTICLE_IMAGE_MARGIN_BOTTOM),
    obsidianNotePath: null,
    uiTheme: "light",
    avatar: sampleAvatar,
    avatarCrop: null,
    images: defaultImages(),
  };
}

function blankFormState() {
  const profile = loadStoredAuthorProfile();
  return {
    ...defaultFormState(),
    ...(profile || {}),
    content: "",
    images: {},
  };
}

const cardsGuideText = `# 图文卡片说明书

这是一份内置说明书，用来直接体验图文卡片、普通图片、实况图片和 Obsidian 同步。它不会被修改，也不能删除。

## 第一步：创建自己的内容

点击左上角“+”新建内容，再粘贴 Markdown 或普通文本。图文卡片适合小红书图文、X 长帖截图、知识卡片和长文拆条。

## 第二步：插入普通图片

点击工具栏的图片按钮，上传后选择裁剪比例和画面范围。

[[image:guide_static]]

上面是普通图片示例。在右侧可以拖动图片调整段落位置，也可以修改宽度、对齐和裁剪。

编辑框里的 \`[[image:图片编号]]\` 就是图片位置，把整行移动到其他段落之间即可重新排版。

## 第三步：制作实况图片

点击工具栏的视频按钮，上传 MP4、MOV 或 WebM。选择发布平台和画面比例后，拖动裁剪框决定保留区域，再插入图文。

[[image:guide_live]]

上面是可播放的内置实况演示。新建内容后请换成自己的视频；右侧下载会自动识别实况页，直接在本机浏览器里合成完整 Live Photo 发布包，原视频不会上传。本地版还可以直接打开 Finder 和 AirDrop。

混合批量下载会保持原始顺序：普通页面保留为高清 PNG，实况页面保留为完整 \`.pvt\`。在线版下载 ZIP 后，在 Finder 中把整个 \`.pvt\` AirDrop 到 iPhone。

## 第四步：连接 Obsidian

点击工具栏的 Obsidian 按钮，选择仓库根目录。之后直接粘贴 Obsidian Markdown，页面会读取 \`![[图片.png]]\` 和标准 Markdown 图片。

修改完成后点击“同步回 Obsidian”。浏览器允许写入时会保存到仓库的“写了就发”文件夹；无法直写时会下载 ZIP 导入包。

## 第五步：排版与导出

使用 H1、H2、加粗、斜体、引用、颜色和文字背景色整理重点。

选择“每页头像”或“仅首页头像”，在右侧检查自动分页，再下载单张或批量导出。

如果某一页太满，优先拆短段落，而不是一味缩小字号。空行会被保留，可以主动控制卡片节奏。

## 常用 Markdown

- \`# 标题\`：大标题
- \`## 标题\`：段落标题
- \`**文字**\`：加粗
- \`*文字*\`：斜体
- \`> 内容\`：引用块`;

function cardsGuideImages() {
  return {
    guide_static: {
      src: GUIDE_STATIC_IMAGE_SRC,
      name: "普通图片示例",
      layout: { widthPercent: 100, align: "center" },
    },
    guide_live: {
      kind: "live",
      src: GUIDE_LIVE_POSTER_SRC,
      previewVideoSrc: GUIDE_LIVE_VIDEO_SRC,
      videoKey: "guide_live",
      videoName: "guide-live-demo.mp4",
      name: "实况图片示例",
      demoOnly: true,
      layout: { widthPercent: 100, align: "center" },
      liveSettings: {
        duration: 5,
        speed: 1,
        aspect: "1.777778",
        start: 0,
        coverOffset: 0.2,
        focusX: 50,
        focusY: 50,
      },
    },
  };
}

const articleGuideText = `# 长文说明书

这是一份内置说明书，用来快速看懂长文模式。它不会被修改，也不能删除。

长文模式适合把内容整理成完整文章，而不是拆成多张图。

## 适合什么内容

- 公众号文章草稿
- Markdown 长文
- 方法论文章
- 产品介绍
- 图文内容沉淀

## 基本流程

1. 切换到“长文”。
2. 在左侧输入 Markdown 内容。
3. 在右侧查看长文预览。
4. 调整主题、字体、字号和主题色。
5. 需要拆成图文时，点击“转图文”。

## 推荐结构

# 主标题

开头先讲清楚这篇文章解决什么问题。

## 第一部分

用短段落展开观点。每段尽量只讲一件事。

> 可以用引用块放关键判断、金句或提醒。

## 第二部分

中间可以插入图片，辅助说明复杂内容。

## 结尾

最后做总结，给读者一个明确动作。

## Markdown 写法

- \`#\` 一级标题
- \`##\` 二级标题
- \`###\` 三级标题
- \`**文字**\` 加粗
- \`*文字*\` 斜体
- \`> 内容\` 引用
- \`- 内容\` 列表
- \`[[image:img_xxxxx]]\` 图片

## 和图文模式互转

长文没写完也可以转图文。

图文没排完也可以转长文。

转换只改变排版方式，不会替你重写内容。`;

function builtInGuideProjects() {
  const cardsData = migrateStoredState({
    ...defaultFormState(),
    content: cardsGuideText,
    appMode: "cards",
    headerMode: "every",
    images: cardsGuideImages(),
  });
  const articleData = migrateStoredState({
    ...defaultFormState(),
    content: articleGuideText,
    appMode: "article",
    images: {},
  });
  return [
    {
      id: GUIDE_CARDS_PROJECT_ID,
      title: "图文卡片说明书",
      updatedAt: 0,
      data: cardsData,
      builtIn: true,
    },
    {
      id: GUIDE_ARTICLE_PROJECT_ID,
      title: "长文说明书",
      updatedAt: 0,
      data: articleData,
      builtIn: true,
    },
  ];
}

function isBuiltInProjectId(projectId) {
  return String(projectId || "").startsWith(BUILT_IN_PROJECT_PREFIX);
}

function isBuiltInProject(project) {
  return Boolean(project?.builtIn || isBuiltInProjectId(project?.id));
}

const GUIDE_DOWNLOAD_MESSAGE = "内置说明书仅供预览，请先点击左上角“+”新建自己的内容再下载。";

function blockBuiltInGuideDownload() {
  if (!isBuiltInProjectId(state.currentProjectId)) return false;
  els.status.textContent = GUIDE_DOWNLOAD_MESSAGE;
  return true;
}

function allHistoryProjects() {
  // 草稿在加入时置顶，之后的编辑与切换沿用列表顺序。
  return [...state.projects, ...builtInGuideProjects()];
}

function findHistoryProject(projectId) {
  return allHistoryProjects().find((project) => project.id === projectId) || null;
}

function syncGuideReadOnlyMode() {
  const readOnly = isBuiltInProjectId(state.currentProjectId);
  document.body.dataset.guideReadonly = readOnly ? "true" : "false";
  els.content.readOnly = readOnly;
  els.content.setAttribute("aria-readonly", readOnly ? "true" : "false");

  document
    .querySelectorAll(
      ".mode-switch button, #convertModeBtn, #headerModeToggleBtn, #themeToggleBtn, .editor-controls button, .editor-controls input, .editor-controls select, .editor-controls summary",
    )
    .forEach((control) => {
      if (control instanceof HTMLDetailsElement) return;
      if ("disabled" in control) control.disabled = readOnly;
      control.setAttribute("aria-disabled", readOnly ? "true" : "false");
      if (readOnly) {
        control.dataset.previousTabIndex = control.getAttribute("tabindex") || "";
        control.setAttribute("tabindex", "-1");
      } else {
        const previousTabIndex = control.dataset.previousTabIndex;
        if (previousTabIndex) {
          control.setAttribute("tabindex", previousTabIndex);
        } else {
          control.removeAttribute("tabindex");
        }
        delete control.dataset.previousTabIndex;
      }
    });

  if (readOnly) {
    document.querySelectorAll(".editor-controls details[open]").forEach((details) => details.removeAttribute("open"));
    hideSelectionToolbar();
  }
  syncExportBusyState();
}

function readForm() {
  return {
    content: els.content.value,
    displayName: els.displayName.value.trim() || "未命名作者",
    handle: normalizeHandle(els.handle.value),
    textColor: els.textColor.value,
    accentColor: els.accentColor.value,
    bgColor: els.bgColor.value,
    fontSize: clamp(Number(els.fontSize.value) || DEFAULT_CARD_FONT_SIZE, 24, 40),
    lineHeight: clamp(Number(els.lineHeight.value) || DEFAULT_CARD_LINE_HEIGHT, 1, 2.4),
    zhFont: FONT_STACKS[els.zhFont.value] ? els.zhFont.value : "zh-system",
    enFont: FONT_STACKS[els.enFont.value] ? els.enFont.value : "en-system",
    imageHeight: clamp(Number(els.imageHeight.value) || CARD_MAX_IMAGE_HEIGHT, 220, CARD_MAX_IMAGE_HEIGHT),
    imageMarginTop: normalizeCardImageMargin(els.imageMarginTop?.value, DEFAULT_CARD_IMAGE_MARGIN_TOP),
    imageMarginBottom: normalizeCardImageMargin(els.imageMarginBottom?.value, DEFAULT_CARD_IMAGE_MARGIN_BOTTOM),
    headerMode: ["first", "none"].includes(state.headerMode) ? state.headerMode : "every",
    appMode: state.appMode === "article" ? "article" : "cards",
    articleTheme: normalizeArticleTheme(state.articleTheme),
    articleFont: normalizeArticleFont(state.articleFont),
    articleSize: normalizeArticleSize(state.articleSize),
    articleColor: normalizeArticleColor(state.articleColor),
    articleImageMarginTop: normalizeArticleImageMargin(els.articleImageMarginTop?.value, DEFAULT_ARTICLE_IMAGE_MARGIN_TOP),
    articleImageMarginBottom: normalizeArticleImageMargin(els.articleImageMarginBottom?.value, DEFAULT_ARTICLE_IMAGE_MARGIN_BOTTOM),
    obsidianNotePath: state.obsidianNotePath,
    uiTheme: state.uiTheme,
    avatar: state.avatar,
    avatarCrop: state.avatarCrop,
    images: state.images,
  };
}

function normalizeAuthorProfile(data = {}) {
  const savedName = String(data.displayName || "").trim().slice(0, 40);
  const savedHandle = normalizeHandle(data.handle);
  // 更新旧模板署名；其他创作者自己保存的昵称继续保留。
  const displayName = !savedName || ["Leo说科技", "捏捏番茄（AI图文版）"].includes(savedName)
    ? DEFAULT_DISPLAY_NAME
    : savedName;
  const avatarCrop = data.avatarCrop && typeof data.avatarCrop === "object"
    ? {
        x: finiteNumber(data.avatarCrop.x, 0),
        y: finiteNumber(data.avatarCrop.y, 0),
        width: finiteNumber(data.avatarCrop.width, 0),
        height: finiteNumber(data.avatarCrop.height, 0),
      }
    : null;
  return {
    displayName,
    // 留空是合法状态：清掉之后不要再被默认值顶回来。
    handle: ["@X: iamcora13", "@iamcora13", "@heytomato"].includes(savedHandle) ? DEFAULT_HANDLE : savedHandle,
    avatar: typeof data.avatar === "string" && data.avatar ? data.avatar : sampleAvatar,
    avatarCrop,
  };
}

// 头像、昵称和草稿都在当前浏览器保留；游客与各账号仍使用不同的键。
function authorProfileStorage() {
  return localStorage;
}

function loadStoredAuthorProfile() {
  try {
    const key = scopedStorageKey(AUTHOR_PROFILE_STORAGE_KEY);
    // 兼容改动前存在 sessionStorage 里的游客资料
    const raw = authorProfileStorage().getItem(key)
      || (activeStorageScope === "guest" ? sessionStorage.getItem(key) : null);
    return raw ? normalizeAuthorProfile(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function saveAuthorProfile(data = readForm()) {
  if (isBuiltInProjectId(state.currentProjectId)) return false;
  try {
    authorProfileStorage().setItem(scopedStorageKey(AUTHOR_PROFILE_STORAGE_KEY), JSON.stringify(normalizeAuthorProfile(data)));
    scheduleCloudProfileSync();
    return true;
  } catch {
    els.status.textContent = "头像文件过大，作者资料暂时无法写入本机缓存";
    return false;
  }
}

function applyForm(data) {
  const projectProfile = normalizeAuthorProfile(data);
  const profile = isBuiltInProjectId(state.currentProjectId)
    ? projectProfile
    : loadStoredAuthorProfile() || projectProfile;
  els.content.value = data.content ?? defaultText;
  els.displayName.value = profile.displayName;
  els.handle.value = profile.handle;
  els.textColor.value = data.textColor ?? "#202938";
  els.accentColor.value = data.accentColor ?? "#2563eb";
  els.bgColor.value = data.bgColor ?? "#ffffff";
  els.fontSize.value = data.fontSize ?? String(DEFAULT_CARD_FONT_SIZE);
  els.lineHeight.value = data.lineHeight ?? String(DEFAULT_CARD_LINE_HEIGHT);
  els.zhFont.value = FONT_STACKS[data.zhFont] ? data.zhFont : "zh-system";
  els.enFont.value = FONT_STACKS[data.enFont] ? data.enFont : "en-system";
  const storedImageHeight = String(data.imageHeight ?? CARD_MAX_IMAGE_HEIGHT);
  els.imageHeight.value = ["380", "520"].includes(storedImageHeight)
    ? String(CARD_MAX_IMAGE_HEIGHT)
    : storedImageHeight;
  if (els.imageMarginTop) {
    els.imageMarginTop.value = String(normalizeCardImageMargin(data.imageMarginTop, DEFAULT_CARD_IMAGE_MARGIN_TOP));
  }
  if (els.imageMarginBottom) {
    els.imageMarginBottom.value = String(normalizeCardImageMargin(data.imageMarginBottom, DEFAULT_CARD_IMAGE_MARGIN_BOTTOM));
  }
  state.headerMode = ["first", "none"].includes(data.headerMode) ? data.headerMode : "every";
  state.appMode = data.appMode === "article" ? "article" : "cards";
  state.articleTheme = normalizeArticleTheme(data.articleTheme);
  state.articleFont = normalizeArticleFont(data.articleFont);
  state.articleSize = normalizeArticleSize(data.articleSize);
  state.articleColor = normalizeArticleColor(data.articleColor);
  if (els.articleImageMarginTop) {
    els.articleImageMarginTop.value = String(normalizeArticleImageMargin(data.articleImageMarginTop, DEFAULT_ARTICLE_IMAGE_MARGIN_TOP));
  }
  if (els.articleImageMarginBottom) {
    els.articleImageMarginBottom.value = String(normalizeArticleImageMargin(data.articleImageMarginBottom, DEFAULT_ARTICLE_IMAGE_MARGIN_BOTTOM));
  }
  state.obsidianNotePath = normalizeObsidianNotePath(data.obsidianNotePath);
  updateAppMode();
  updateHeaderModeButton();
  updateArticleControls();
  setUiTheme(data.uiTheme || "light", false, false);
  state.avatar = profile.avatar;
  state.avatarCrop = profile.avatarCrop;
  state.images = normalizeImagesForContent(data.content, data.images);
  updateAvatarPreview();
  document.documentElement.style.setProperty("--brush-color", els.inlineColor.value);
  document.documentElement.style.setProperty("--text-bg-brush-color", els.inlineBgColor.value);
  updateImageList();
}

function setUiTheme(theme, announce = false, syncCard = false) {
  const normalizedTheme = theme === "ink" ? "dark" : theme === "paper" ? "light" : theme;
  const nextTheme = UI_THEMES.includes(normalizedTheme) ? normalizedTheme : "light";
  state.uiTheme = nextTheme;
  document.documentElement.dataset.uiTheme = nextTheme;
  if (syncCard) syncCardColorsToTheme(nextTheme);
  if (els.themeToggle) {
    const label = UI_THEME_LABELS[nextTheme];
    els.themeToggle.title = `切换黑白主题：当前 ${label}`;
    els.themeToggle.setAttribute("aria-label", `切换黑白主题，当前 ${label}`);
  }
  if (announce) {
    els.status.textContent = `已切换为${UI_THEME_LABELS[nextTheme]}主题`;
  }
}

function syncCardColorsToTheme(theme) {
  const colors = CARD_THEME_COLORS[theme] || CARD_THEME_COLORS.light;
  els.textColor.value = colors.textColor;
  els.accentColor.value = colors.accentColor;
  els.bgColor.value = colors.bgColor;
}

async function toggleUiTheme() {
  const index = UI_THEMES.indexOf(state.uiTheme);
  const nextTheme = UI_THEMES[(index + 1) % UI_THEMES.length];
  setUiTheme(nextTheme, false, true);
  await render();
  els.status.textContent = `已切换为${UI_THEME_LABELS[nextTheme]}主题`;
}

function updateHeaderModeButton() {
  if (!els.headerModeToggle) return;
  const visible = state.headerMode !== "none";
  els.headerModeToggle.setAttribute("role", "switch");
  els.headerModeToggle.setAttribute("aria-checked", String(visible));
  els.headerModeToggle.title = visible ? "隐藏每页头像" : "显示每页头像";
  els.headerModeToggle.setAttribute("aria-label", "每页头像");
  els.headerModeToggle.innerHTML = '<span class="preview-switch-thumb" aria-hidden="true"></span>';
}

async function toggleHeaderMode() {
  state.headerMode = state.headerMode === "none" ? "every" : "none";
  updateHeaderModeButton();
  await render();
  els.status.textContent = state.headerMode === "none" ? "已隐藏卡片头像" : "每张卡片显示头像";
}

function updateAppMode() {
  document.body.dataset.appMode = state.appMode;
  els.modeButtons.forEach((button) => {
    const active = button.dataset.appMode === state.appMode;
    button.classList.toggle("active", active);
  });
  const targetMode = state.appMode === "article" ? "cards" : "article";
  const targetLabel = targetMode === "article" ? "转长文" : "转图文";
  els.convertMode.dataset.targetMode = targetMode;
  els.convertMode.setAttribute("aria-label", targetLabel);
  els.convertMode.setAttribute("title", targetMode === "article" ? "将当前内容转为长文" : "将当前内容自动分页为图文卡片");
  els.convertMode.querySelector("span").textContent = targetLabel;
  els.articleSettings.hidden = state.appMode !== "article";
  els.downloadZip.hidden = state.appMode === "article";
  els.downloadArticle.hidden = state.appMode !== "article";
  els.copyWechat.hidden = state.appMode !== "article";
  // 草稿箱同步整体还不完善，先全站下线；功能做好后把这里改回按 appMode 判断即可。
  els.syncWechat.hidden = true;
  els.headerModeToggle.hidden = false;
  els.headerModeToggle.disabled = state.appMode === "article" || isBuiltInProjectId(state.currentProjectId);
}

async function setAppMode(mode) {
  const nextMode = mode === "article" ? "article" : "cards";
  if (state.appMode === nextMode) return;
  state.appMode = nextMode;
  updateAppMode();
  await render();
}

async function convertCurrentMode() {
  const nextMode = state.appMode === "article" ? "cards" : "article";
  await setAppMode(nextMode);
  els.status.textContent = nextMode === "article" ? "已转为长文" : "已转为图文卡片，并自动分页排版";
}

function updateArticleControls() {
  els.articleThemeButtons.forEach((button) => button.classList.toggle("active", button.dataset.articleTheme === state.articleTheme));
  els.articleFontButtons.forEach((button) => button.classList.toggle("active", button.dataset.articleFont === state.articleFont));
  els.articleSizeButtons.forEach((button) => button.classList.toggle("active", button.dataset.articleSize === state.articleSize));
  els.articleColorButtons.forEach((button) => button.classList.toggle("active", button.dataset.articleColor?.toLowerCase() === state.articleColor.toLowerCase()));
}

async function setArticleOption(type, value) {
  if (type === "theme") state.articleTheme = normalizeArticleTheme(value);
  if (type === "font") state.articleFont = normalizeArticleFont(value);
  if (type === "size") state.articleSize = normalizeArticleSize(value);
  if (type === "color") state.articleColor = normalizeArticleColor(value);
  updateArticleControls();
  await render();
}

function normalizeHandle(value) {
  // 不再强制补「@」，也不给默认值：这一栏留空即可，由用户自由填写。
  return (value || "").trim();
}

/** 浏览器自带 WebCodecs 就能本地合成实况，不用云端也不用本机中继。 */
function livePhotoBrowserRenderSupported() {
  return Boolean(window.WriteThenPublishBrowserLivePhoto?.supported());
}

/** 本机版跑在 localhost / 127.0.0.1 上，只有它才有本机中继可用。 */
function isLocalHostSite() {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(window.location.hostname)
    || window.location.protocol === "file:";
}

function normalizeArticleTheme(value) {
  return ["classic", "elegant", "clean", "wechat", "colorful"].includes(value) ? value : "wechat";
}

function normalizeArticleFont(value) {
  return ["sans", "serif", "mono"].includes(value) ? value : "sans";
}

function normalizeArticleSize(value) {
  return ["small", "normal", "large"].includes(value) ? value : "normal";
}

function normalizeArticleColor(value) {
  return /^#[0-9a-fA-F]{6}$/.test(String(value || "")) ? value : "#0f766e";
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function loadPanelLayout() {
  try {
    const stored = JSON.parse(localStorage.getItem(PANEL_LAYOUT_STORAGE_KEY) || "{}");
    state.panelLayout.history = clamp(Number(stored.history) || PANEL_LIMITS.history.fallback, PANEL_LIMITS.history.min, PANEL_LIMITS.history.max);
    // 旧版只记像素宽度。首次升级使用自适应比例，之后保留用户拖动的比例。
    state.panelLayout.editorRatio = clamp(Number(stored.editorRatio) || PANEL_LIMITS.editor.fallbackRatio, 0.2, 0.8);
  } catch {
    state.panelLayout.history = PANEL_LIMITS.history.fallback;
    state.panelLayout.editorRatio = PANEL_LIMITS.editor.fallbackRatio;
  }
}

function savePanelLayout() {
  localStorage.setItem(PANEL_LAYOUT_STORAGE_KEY, JSON.stringify(state.panelLayout));
}

function applyPanelLayout() {
  els.workspace?.style.setProperty("--history-width", `${Math.round(state.panelLayout.history)}px`);
  const ratio = state.panelLayout.editorRatio;
  els.workspace?.style.setProperty("--editor-share", `${ratio * 100}fr`);
  els.workspace?.style.setProperty("--preview-share", `${(1 - ratio) * 100}fr`);
}

function startPanelResize(event) {
  const target = event.currentTarget.dataset.panelResize;
  if (!["history", "editor"].includes(target)) return;
  if (window.matchMedia("(max-width: 760px)").matches) return;

  event.preventDefault();
  if (target === "history" && !els.historySidebar?.classList.contains("open")) {
    setHistoryOpen(true);
  }

  const startX = event.clientX;
  const editorWidth = els.workspace.querySelector(".editor-panel").getBoundingClientRect().width;
  const previewWidth = els.workspace.querySelector(".preview-panel").getBoundingClientRect().width;
  const panelPairWidth = editorWidth + previewWidth;
  const workspaceRect = els.workspace.getBoundingClientRect();
  const resizeHandle = event.currentTarget;
  resizeHandle.classList.add("active");
  document.body.classList.add("resizing-panels");
  resizeHandle.setPointerCapture?.(event.pointerId);

  const move = (moveEvent) => {
    if (target === "history") {
      const nextHistory = moveEvent.clientX - workspaceRect.left;
      state.panelLayout.history = clamp(nextHistory, PANEL_LIMITS.history.min, PANEL_LIMITS.history.max);
    } else {
      const nextEditor = editorWidth + moveEvent.clientX - startX;
      const previewMin = window.matchMedia("(max-width: 1240px), (any-pointer: coarse) and (max-width: 1366px)").matches ? 320 : 360;
      const width = clamp(nextEditor, PANEL_LIMITS.editor.min, panelPairWidth - previewMin);
      state.panelLayout.editorRatio = clamp(width / panelPairWidth, 0.2, 0.8);
    }
    applyPanelLayout();
  };

  const stop = (upEvent) => {
    resizeHandle.classList.remove("active");
    document.body.classList.remove("resizing-panels");
    resizeHandle.releasePointerCapture?.(upEvent.pointerId);
    savePanelLayout();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
}

function debounce(fn, wait = 140) {
  let id;
  return (...args) => {
    window.clearTimeout(id);
    id = window.setTimeout(() => fn(...args), wait);
  };
}

function saveState() {
  try {
    const data = readForm();
    if (isBuiltInProjectId(state.currentProjectId)) {
      updateProjectHistory();
      return true;
    }
    saveAuthorProfile(data);

    const now = Date.now();
    let current = state.projects.find((project) => project.id === state.currentProjectId);
    if (!current) {
      current = createProject(data);
      state.currentProjectId = current.id;
      state.projects.unshift(current);
    }
    current.data = data;
    current.title = projectTitleFromData(data);
    current.updatedAt = now;
    storageForScope().setItem(
      scopedStorageKey(STORAGE_KEY),
      JSON.stringify(withExternalizedImages(data, current.id)),
    );
    saveProjectStore();
    updateProjectHistory();
    return true;
  } catch {
    els.status.textContent = "草稿暂未保存到本机，请先下载可编辑原稿，再整理浏览器存储。";
    return false;
  }
}

function loadState() {
  const store = loadProjectStore();
  state.projects = store.projects;
  state.currentProjectId = store.activeId || store.projects[0]?.id || GUIDE_CARDS_PROJECT_ID;
  const data = findHistoryProject(state.currentProjectId)?.data || findHistoryProject(GUIDE_CARDS_PROJECT_ID)?.data || defaultFormState();
  if (!isBuiltInProjectId(state.currentProjectId) && !loadStoredAuthorProfile()) {
    saveAuthorProfile(data);
  }
  return data;
}

function cloudApi() {
  return window.WriteThenPublishCloud || null;
}

function cloudIsReady() {
  return Boolean(cloudApi()?.configured && cloudState.user)
    && (!ACCOUNT_MAINTENANCE || isMigrationTestUser(cloudState.user));
}

function accountScope(userId) {
  return `user_${String(userId || "").replace(/[^a-z0-9_-]/gi, "")}`;
}

function loadProjectStoreForScope(scope) {
  const previousScope = activeStorageScope;
  activeStorageScope = scope;
  const store = loadProjectStore();
  activeStorageScope = previousScope;
  return store;
}

// 云端超出免费额度时 Supabase 直接返回一段英文的 402 说明，用户看不懂也无从下手。
// 所有账号相关提示都经过 setAccountNotice，在这里统一换成中文并给出游客入口。
const CLOUD_RESTRICTED_NOTICE = "账号服务暂时不可用。你仍可使用游客模式排版，本地草稿保存在当前浏览器；重要内容请另存 ZIP 原稿。";

function isCloudRestrictedMessage(message) {
  const text = String(message || "");
  return text === CLOUD_RESTRICTED_NOTICE || /service for this project is restricted|exceed_\w*quota/i.test(text);
}

function setAccountNotice(message = "", tone = "") {
  if (!els.accountConfigNotice) return;
  const restricted = isCloudRestrictedMessage(message);
  const text = restricted ? CLOUD_RESTRICTED_NOTICE : message;
  els.accountConfigNotice.hidden = !text;
  els.accountConfigNotice.textContent = text;
  // 维护中不是用户的错，用中性样式，不标红
  els.accountConfigNotice.className = `account-notice${!restricted && tone ? ` ${tone}` : ""}`;
  if (els.accountGuestFallback) els.accountGuestFallback.hidden = !restricted;
}

let accountAuthMode = "signin";
let accountAuthAddMode = false;
let pendingConfirmationEmail = "";

function accountSessionSnapshot(session) {
  const user = session?.user;
  const accessToken = String(session?.access_token || "").trim();
  const refreshToken = String(session?.refresh_token || "").trim();
  if (!user?.id || !accessToken || !refreshToken) return null;
  const metadata = user.user_metadata || {};
  return {
    userId: String(user.id),
    email: String(user.email || ""),
    displayName: String(metadata.full_name || metadata.name || metadata.user_name || ""),
    avatarUrl: String(metadata.avatar_url || metadata.picture || ""),
    accessToken,
    refreshToken,
    expiresAt: Number(session.expires_at || 0),
    expiresIn: Number(session.expires_in || 0),
    tokenType: String(session.token_type || "bearer"),
    lastUsedAt: Date.now(),
  };
}

function readStoredAccountSessions() {
  try {
    const raw = JSON.parse(localStorage.getItem(ACCOUNT_SESSIONS_STORAGE_KEY) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item) => item && item.userId && item.accessToken && item.refreshToken)
      .map((item) => ({
        userId: String(item.userId),
        email: String(item.email || ""),
        displayName: String(item.displayName || ""),
        avatarUrl: String(item.avatarUrl || ""),
        accessToken: String(item.accessToken),
        refreshToken: String(item.refreshToken),
        expiresAt: Number(item.expiresAt || 0),
        expiresIn: Number(item.expiresIn || 0),
        tokenType: String(item.tokenType || "bearer"),
        lastUsedAt: Number(item.lastUsedAt || 0),
      }))
      .sort((a, b) => b.lastUsedAt - a.lastUsedAt);
  } catch {
    return [];
  }
}

function writeStoredAccountSessions(sessions) {
  try {
    localStorage.setItem(ACCOUNT_SESSIONS_STORAGE_KEY, JSON.stringify(sessions.slice(0, MAX_STORED_ACCOUNT_SESSIONS)));
  } catch {
    // 浏览器禁用本地存储时不影响当前账号继续使用，只关闭多账号记忆。
  }
}

function rememberAccountSession(session) {
  const snapshot = accountSessionSnapshot(session);
  if (!snapshot) return null;
  const sessions = readStoredAccountSessions().filter((item) => item.userId !== snapshot.userId);
  writeStoredAccountSessions([snapshot, ...sessions]);
  return snapshot;
}

function removeStoredAccountSession(userId) {
  if (!userId) return;
  writeStoredAccountSessions(readStoredAccountSessions().filter((item) => item.userId !== String(userId)));
}

function availableAccountSessions() {
  const sessions = readStoredAccountSessions();
  const current = accountSessionSnapshot(cloudState.session);
  if (current && !sessions.some((item) => item.userId === current.userId)) sessions.unshift(current);
  return sessions;
}

function accountSessionName(snapshot) {
  return snapshot.displayName || snapshot.email?.split("@")[0] || "已登录账号";
}

function accountSessionInitial(snapshot) {
  const value = accountSessionName(snapshot).trim();
  return Array.from(value).slice(0, 2).join("").toUpperCase() || "云";
}

function renderAccountSessionList(container) {
  if (!container) return;
  container.replaceChildren();
  const currentUserId = cloudState.user?.id || "";
  availableAccountSessions().forEach((snapshot) => {
    const isCurrent = snapshot.userId === currentUserId;
    const option = document.createElement("button");
    option.type = "button";
    option.className = `account-session-option${isCurrent ? " is-active" : ""}`;
    option.disabled = isCurrent;
    option.setAttribute("aria-label", isCurrent ? `${accountSessionName(snapshot)}，当前账号` : `切换到 ${accountSessionName(snapshot)}`);
    if (isCurrent) option.setAttribute("aria-current", "true");

    const avatar = document.createElement("span");
    avatar.className = "account-session-avatar";
    if (snapshot.avatarUrl) {
      const image = document.createElement("img");
      image.src = snapshot.avatarUrl;
      image.alt = "";
      image.addEventListener("error", () => {
        image.remove();
        avatar.textContent = accountSessionInitial(snapshot);
      }, { once: true });
      avatar.append(image);
    } else {
      avatar.textContent = accountSessionInitial(snapshot);
    }

    const copy = document.createElement("span");
    copy.className = "account-session-copy";
    const name = document.createElement("strong");
    name.textContent = accountSessionName(snapshot);
    const email = document.createElement("span");
    email.textContent = snapshot.email || "本机已保存的账号";
    copy.append(name, email);

    const state = document.createElement("span");
    state.className = "account-session-state";
    state.textContent = isCurrent ? "当前使用" : "切换";
    option.append(avatar, copy, state);
    if (!isCurrent) option.addEventListener("click", () => void switchToStoredAccount(snapshot.userId));
    container.append(option);
  });
}

function setPendingConfirmation(email = "") {
  pendingConfirmationEmail = String(email || "").trim();
}

function markGoogleOAuthPending() {
  try {
    sessionStorage.setItem(GOOGLE_OAUTH_PENDING_SESSION_KEY, "1");
  } catch {
    // 关闭存储时仍可照常跳转；仅少了返回后恢复提示这一层保护。
  }
}

function takeGoogleOAuthPending() {
  try {
    const pending = sessionStorage.getItem(GOOGLE_OAUTH_PENDING_SESSION_KEY) === "1";
    sessionStorage.removeItem(GOOGLE_OAUTH_PENDING_SESSION_KEY);
    return pending;
  } catch {
    return false;
  }
}

function markAccountAddPending() {
  if (!accountAuthAddMode) return;
  try {
    sessionStorage.setItem(ACCOUNT_ADD_PENDING_SESSION_KEY, "1");
  } catch {
    // OAuth 回跳仍可完成，只是回跳后不显示“已添加账号”的专门提示。
  }
}

function takeAccountAddPending() {
  try {
    const pending = sessionStorage.getItem(ACCOUNT_ADD_PENDING_SESSION_KEY) === "1";
    sessionStorage.removeItem(ACCOUNT_ADD_PENDING_SESSION_KEY);
    return pending;
  } catch {
    return false;
  }
}

function clearAccountAddPending() {
  try {
    sessionStorage.removeItem(ACCOUNT_ADD_PENDING_SESSION_KEY);
  } catch {
    // ignore
  }
}

function restoreCancelledGoogleOAuth() {
  const pending = takeGoogleOAuthPending();
  if (LOCAL_DEPLOYMENT_MODE || cloudState.user || !pending) return false;
  clearAccountAddPending();
  setAccountBusy(false);
  if (!els.accountModal?.classList.contains("hidden")) {
    setAccountAuthMode("signin", { keepNotice: true });
    setAccountNotice(GOOGLE_OAUTH_CANCELLED_MESSAGE);
  }
  return true;
}

function setAccountPasswordVisible(visible) {
  if (!els.accountPassword || !els.accountPasswordToggle) return;
  els.accountPassword.type = visible ? "text" : "password";
  els.accountPasswordToggle.title = visible ? "隐藏密码" : "显示密码";
  els.accountPasswordToggle.setAttribute("aria-label", visible ? "隐藏密码" : "显示密码");
  const icon = els.accountPasswordToggle.querySelector("[data-lucide]");
  if (icon) icon.setAttribute("data-lucide", visible ? "eye-off" : "eye");
  if (window.lucide) window.lucide.createIcons();
}

const GOOGLE_OAUTH_CANCELLED_MESSAGE = "已取消 Google 登录。你可以重新选择账号，或改用邮箱登录。";

function authRedirectStatus() {
  const rawParams = [window.location.search.slice(1), window.location.hash.slice(1)].filter(Boolean);
  for (const raw of rawParams) {
    const params = new URLSearchParams(raw);
    const errorCode = (params.get("error_code") || "").toLowerCase();
    const providerError = (params.get("error") || "").toLowerCase();
    const code = errorCode || providerError;
    if (!code && !params.get("error_description")) continue;
    if (errorCode === "access_denied" || providerError === "access_denied") {
      return { message: GOOGLE_OAUTH_CANCELLED_MESSAGE, tone: "", cancelled: true };
    }
    if (code === "otp_expired") {
      return { message: "这封确认邮件已经失效。请重新发送确认邮件，并只点击最新收到的那一封。", tone: "error", cancelled: false };
    }
    return { message: params.get("error_description") || "登录确认失败，请重新尝试。", tone: "error", cancelled: false };
  }
  return null;
}

function setAccountAuthMode(mode, { keepNotice = false } = {}) {
  accountAuthMode = ["signup", "reset"].includes(mode) ? mode : "signin";
  const signingUp = accountAuthMode === "signup";
  const resetting = accountAuthMode === "reset";
  // 改密码时把登录/注册那一套整个藏起来，只留「设置新密码」一个输入框。
  els.accountAuthForm?.classList.toggle("is-resetting", resetting);
  if (els.accountNewPasswordField) els.accountNewPasswordField.hidden = !resetting;
  if (els.accountNewPassword) {
    els.accountNewPassword.required = resetting;
    if (!resetting) els.accountNewPassword.value = "";
  }
  if (els.accountForgotPassword) {
    els.accountForgotPassword.hidden = resetting || signingUp || Boolean(cloudState.user) || !cloudApi()?.configured;
  }
  if (resetting) {
    if (els.accountSignIn) els.accountSignIn.textContent = "保存新密码";
    if (els.accountResendConfirmation) els.accountResendConfirmation.hidden = true;
    setAccountPasswordVisible(false);
    if (!keepNotice && cloudApi()?.configured) setAccountNotice("");
    return;
  }
  els.accountSignInMode?.classList.toggle("is-active", !signingUp);
  els.accountSignInMode?.setAttribute("aria-selected", String(!signingUp));
  els.accountSignUp?.classList.toggle("is-active", signingUp);
  els.accountSignUp?.setAttribute("aria-selected", String(signingUp));
  if (els.accountPasswordConfirmField) els.accountPasswordConfirmField.hidden = !signingUp;
  if (els.accountPasswordConfirm) {
    els.accountPasswordConfirm.required = signingUp;
    if (!signingUp) els.accountPasswordConfirm.value = "";
  }
  if (els.accountPassword) els.accountPassword.autocomplete = signingUp ? "new-password" : "current-password";
  if (els.accountSignIn) els.accountSignIn.textContent = signingUp ? "注册" : "登录";
  if (els.accountResendConfirmation) {
    els.accountResendConfirmation.hidden = signingUp || Boolean(cloudState.user) || !cloudApi()?.configured || !pendingConfirmationEmail;
  }
  setAccountPasswordVisible(false);
  if (!keepNotice && cloudApi()?.configured) setAccountNotice("");
  void refreshGoogleSignInVisibility();
}

function accountAuthErrorMessage(error, mode) {
  const code = String(error?.code || "").toLowerCase();
  const message = String(error?.message || "").toLowerCase();
  if (mode === "signin") {
    if (code === "invalid_credentials" || message.includes("invalid login credentials")) {
      return "登录失败：邮箱尚未注册，或密码不正确。第一次使用请先切换到“注册”。";
    }
    if (code === "email_not_confirmed" || message.includes("email not confirmed")) {
      return "账号已经创建，但邮箱还没有确认。请先打开确认邮件，再回来登录。";
    }
    return error?.message || "登录失败，请检查邮箱和密码。";
  }
  if (code === "user_already_exists" || message.includes("already registered")) {
    return "这个邮箱已经注册过，请切换到“登录”并输入原密码。";
  }
  if (code === "email_address_not_authorized" || message.includes("email address not authorized")) {
    // 这个不是「稍后再试」能解决的：说明站点还没接自定义 SMTP，
    // Supabase 内置发信只发给项目团队成员。
    return "这个站点的邮件服务还没配置好，暂时发不出确认邮件。可以先用游客模式，或者联系作者。";
  }
  if (code === "over_email_send_rate_limit" || message.includes("rate limit")) {
    return "刚刚注册的人有点多，发信排队了。请等几分钟再点一次「重新发送」。";
  }
  return error?.message || "注册失败，请稍后再试。";
}

function setAccountBusy(busy) {
  [
    els.accountEmail,
    els.accountPassword,
    els.accountPasswordToggle,
    els.accountPasswordConfirm,
    els.accountSignInMode,
    els.accountSignIn,
    els.accountSignUp,
    els.accountGoogle,
    els.accountResendConfirmation,
    els.accountSignOut,
    els.accountImportLocal,
  ]
    .filter(Boolean)
    .forEach((element) => {
      element.disabled = busy;
    });
}

function updateAccountUi() {
  const api = cloudApi();
  const configured = Boolean(api?.configured);
  const signedIn = Boolean(cloudState.user);
  const showingAddAccountForm = signedIn && accountAuthAddMode;
  els.account?.classList.toggle("is-online", signedIn && !ACCOUNT_MAINTENANCE);
  els.account?.classList.toggle("is-guest", entryState.mode === "guest" && !signedIn);
  if (els.accountLabel) {
    els.accountLabel.textContent = signedIn
      ? "已登录" : "登录 / 注册";
  }
  if (els.accountMenuTitle) {
    els.accountMenuTitle.textContent = signedIn
      ? els.displayName.value.trim() || "已登录"
      : entryState.mode === "guest"
        ? "游客模式"
        : "账号";
  }
  if (els.accountMenuDescription) {
    els.accountMenuDescription.textContent = signedIn
      ? "只同步头像昵称；请下载 ZIP 保留原稿"
      : "草稿保存在当前浏览器，可从左侧切换";
  }
  if (els.accountMenuLogin) els.accountMenuLogin.hidden = signedIn;
  if (els.accountMenuManage) els.accountMenuManage.hidden = !signedIn;
  if (els.accountMenuSwitch) els.accountMenuSwitch.hidden = !signedIn;
  if (els.accountMenuSignOut) els.accountMenuSignOut.hidden = !signedIn;
  if (els.cloudMigration) els.cloudMigration.hidden = true;
  if (els.accountSignUp) els.accountSignUp.hidden = false;
  if (els.entryChoiceMigration) els.entryChoiceMigration.hidden = !ACCOUNT_MAINTENANCE;
  if (els.maintenanceAnnouncement) els.maintenanceAnnouncement.hidden = !ACCOUNT_MAINTENANCE;
  if (els.maintenanceWelcomeGuide) els.maintenanceWelcomeGuide.hidden = !ACCOUNT_MAINTENANCE;
  if (els.accountMenuSwitchSection) els.accountMenuSwitchSection.hidden = !signedIn;
  if (els.accountMenuHint) {
    els.accountMenuHint.textContent = signedIn
      ? "点击已登录账号即可切换；账号凭证只保存在这台浏览器。"
      : "继续使用游客模式无需操作，点击菜单外即可关闭。";
  }
  if (els.accountAuthForm) els.accountAuthForm.hidden = signedIn && !showingAddAccountForm;
  if (els.accountSignedIn) els.accountSignedIn.hidden = !signedIn || showingAddAccountForm;
  if (els.accountResendConfirmation) {
    els.accountResendConfirmation.hidden = signedIn || !configured || accountAuthMode === "signup" || !pendingConfirmationEmail;
  }

  renderAccountSessionList(els.accountMenuAccountList);
  renderAccountSessionList(els.accountModalAccountList);

  if (!configured) {
    setAccountNotice(api?.configurationError || "Supabase 尚未配置。", "");
    [els.accountEmail, els.accountPassword, els.accountPasswordConfirm, els.accountSignInMode, els.accountSignIn, els.accountSignUp]
      .filter(Boolean)
      .forEach((element) => {
      element.disabled = true;
      });
  } else if (!signedIn && els.accountConfigNotice?.textContent?.includes("Supabase")) {
    setAccountNotice("");
  }

  if (signedIn) {
    els.accountAvatar.src = els.avatarPreview?.src || state.avatar || sampleAvatar;
    els.accountDisplayName.textContent = els.displayName.value.trim() || "未命名作者";
    els.accountEmailLabel.textContent = cloudState.user.email || "";
    const localCount = cloudState.localImportProjects.length;
    els.accountImportLocal.hidden = localCount < 1 || !ACCOUNT_MAINTENANCE;
    if (localCount) els.accountImportLocal.innerHTML = `<i data-lucide="folder-input"></i>导入 ${localCount} 条游客 / 旧本机草稿到此账号`;
  }
  if (!ACCOUNT_MAINTENANCE) els.accountSignedIn?.querySelector(".account-sync-card strong")?.replaceChildren("账号资料");
  updateFeatureBadges();
  updateMigrationTestUi();
  if (window.lucide) window.lucide.createIcons();
}

function updateMigrationTestUi() {
  if (!els.migrationTestControls) return;
  els.migrationTestControls.hidden = !ACCOUNT_MAINTENANCE || LOCAL_DEPLOYMENT_MODE;
  if (els.migrationTestControls.hidden) return;
  const signedIn = isMigrationTestUser(cloudState.user);
  els.migrationTestControls.hidden = false;
  const count = cloudState.legacyProjects.length;
  const saved = savedMigrationCount();
  const written = writtenMigrationCount();
  const incomplete = incompleteMigrationCount();
  const detail = cloudState.legacyProjectsStatus === "ready"
    ? (written ? `已保存 ${saved + written}/${count} 篇` : saved ? `已核对 ${saved}/${count} 篇` : packagedMigrationCount() ? `待核对 ${packagedMigrationCount()}/${count} 篇` : incomplete ? `未完成 ${incomplete}/${count} 篇` : `${count} 篇`)
    : cloudState.legacyProjectsStatus === "error" ? "读取失败" : "读取中";
  els.migrationTestOpen.innerHTML = signedIn
    ? `<i data-lucide="folder-down"></i>迁移旧稿 <small>${detail} · 10/31 截止</small>`
    : '<i data-lucide="folder-down"></i>迁移旧稿 <small>10/31 截止</small>';
}

function migrationReceiptsStorageKey(userId) {
  return `${MIGRATION_RECEIPTS_KEY}.${String(userId || "").replace(/[^a-z0-9_-]/gi, "")}`;
}

function loadMigrationReceipts(userId) {
  try {
    const value = JSON.parse(localStorage.getItem(migrationReceiptsStorageKey(userId)) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function migrationReceiptFor(project) {
  const receipt = cloudState.migrationReceipts[project.id];
  return receipt && receipt.updatedAt === project.updatedAt ? receipt : null;
}

function savedMigrationCount() {
  return cloudState.legacyProjects.filter((project) => {
    const receipt = migrationReceiptFor(project);
    return receipt && (receipt.state === "saved" || !receipt.state);
  }).length;
}

function incompleteMigrationCount() {
  return cloudState.legacyProjects.filter((project) => migrationReceiptFor(project)?.state === "incomplete").length;
}

function packagedMigrationCount() {
  return cloudState.legacyProjects.filter((project) => migrationReceiptFor(project)?.state === "packaged").length;
}

function writtenMigrationCount() {
  return cloudState.legacyProjects.filter((project) => migrationReceiptFor(project)?.state === "written").length;
}

function recordMigrationPackage(project, archiveName) {
  if (["saved", "written"].includes(migrationReceiptFor(project)?.state)) return true;
  cloudState.migrationReceipts[project.id] = {
    state: "packaged", updatedAt: project.updatedAt, archiveName, packagedAt: new Date().toISOString(),
  };
  return persistMigrationReceipts();
}

function recordMigrationFolderSave(project, folderName, archiveName) {
  if (migrationReceiptFor(project)?.state === "saved") return true;
  cloudState.migrationReceipts[project.id] = {
    state: "written", updatedAt: project.updatedAt, folderName, archiveName, writtenAt: new Date().toISOString(),
  };
  return persistMigrationReceipts();
}

function persistMigrationReceipts() {
  try {
    localStorage.setItem(migrationReceiptsStorageKey(cloudState.user?.id), JSON.stringify(cloudState.migrationReceipts));
    return true;
  } catch {
    return false;
  }
}

function recordMigrationReceipt(project, folderName) {
  cloudState.migrationReceipts[project.id] = {
    state: "saved",
    updatedAt: project.updatedAt,
    folderName,
    savedAt: new Date().toISOString(),
  };
  return persistMigrationReceipts();
}

function recordMigrationFailure(project, message) {
  if (["saved", "written"].includes(migrationReceiptFor(project)?.state)) return true;
  cloudState.migrationReceipts[project.id] = {
    state: "incomplete",
    updatedAt: project.updatedAt,
    error: String(message || "保存未完成").slice(0, 300),
    attemptedAt: new Date().toISOString(),
  };
  return persistMigrationReceipts();
}

function openAccountModal() {
  if (LOCAL_DEPLOYMENT_MODE) return;
  closeAccountMenu();
  els.entryChoiceModal?.classList.add("hidden");
  els.maintenanceWelcome?.classList.add("hidden");
  els.accountModal.classList.remove("hidden");
  updateAccountUi();
  if (!cloudState.user || accountAuthAddMode) setAccountAuthMode(accountAuthMode, { keepNotice: true });
  if ((!cloudState.user || accountAuthAddMode) && cloudApi()?.configured) requestAnimationFrame(() => els.accountEmail.focus());
}

function closeAccountModal() {
  els.accountModal.classList.add("hidden");
  accountAuthAddMode = false;
  updateAccountUi();
  if (!entryState.resolved) showEntryChoice();
  if (guestGuideResumeAfterAccount) {
    guestGuideResumeAfterAccount = false;
    showOnboardingStep(0);
  }
}

function setFeedbackNotice(message, type = "") {
  if (!els.feedbackNotice) return;
  els.feedbackNotice.textContent = message;
  els.feedbackNotice.classList.toggle("is-error", type === "error");
  els.feedbackNotice.classList.toggle("is-success", type === "success");
  els.feedbackNotice.classList.toggle("is-activation", type === "activation");
}

function defaultFeedbackNotice() {
  return "不会读取或上传当前草稿。";
}

function markFeedbackChanged() {
  if (!feedbackSubmissionAccepted) return;
  feedbackSubmissionAccepted = false;
  feedbackCurrentId = "";
  setFeedbackNotice(defaultFeedbackNotice());
  setFeedbackSending(false);
}

function formatFeedbackFileSize(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function feedbackFilesTotalBytes() {
  return feedbackFiles.reduce((total, file) => total + file.size, 0);
}

function clearFeedbackPreviewUrls() {
  feedbackPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
  feedbackPreviewUrls = [];
}

function renderFeedbackFiles() {
  if (!els.feedbackImageList) return;
  updateFeedbackEmailLink();
  clearFeedbackPreviewUrls();
  els.feedbackImageList.replaceChildren();

  feedbackFiles.forEach((file, index) => {
    const item = document.createElement("div");
    item.className = "feedback-image-item";
    const image = document.createElement("img");
    const previewUrl = URL.createObjectURL(file);
    feedbackPreviewUrls.push(previewUrl);
    image.src = previewUrl;
    image.alt = `反馈截图 ${index + 1}`;

    const label = document.createElement("span");
    label.textContent = `${file.name} · ${formatFeedbackFileSize(file.size)}`;

    const remove = document.createElement("button");
    remove.type = "button";
    remove.title = `移除 ${file.name}`;
    remove.setAttribute("aria-label", `移除截图 ${index + 1}`);
    remove.disabled = feedbackSending;
    remove.innerHTML = '<i data-lucide="x"></i>';
    remove.addEventListener("click", () => {
      if (feedbackSending) return;
      markFeedbackChanged();
      feedbackFiles.splice(index, 1);
      renderFeedbackFiles();
      if (feedbackFiles.length) {
        setFeedbackNotice(`已选择 ${feedbackFiles.length} 张图片，共 ${formatFeedbackFileSize(feedbackFilesTotalBytes())}。`);
      } else {
        setFeedbackNotice(defaultFeedbackNotice());
      }
    });

    item.append(image, label, remove);
    els.feedbackImageList.append(item);
  });
  if (window.lucide) window.lucide.createIcons();
}

function addFeedbackFiles(fileList) {
  if (LOCAL_DEPLOYMENT_MODE || feedbackSending) return;
  const incoming = Array.from(fileList || []);
  let error = "";
  let added = 0;
  const seen = new Set(feedbackFiles.map((file) => `${file.name}:${file.size}:${file.lastModified}`));

  for (const file of incoming) {
    const signature = `${file.name}:${file.size}:${file.lastModified}`;
    if (seen.has(signature)) continue;
    if (!FEEDBACK_ALLOWED_IMAGE_TYPES.has(file.type)) {
      error = "只支持 PNG、JPG、WebP 或 GIF 图片。";
      continue;
    }
    if (file.size > FEEDBACK_MAX_FILE_BYTES) {
      error = `${file.name} 超过 5MB，请压缩后再上传。`;
      continue;
    }
    if (feedbackFiles.length >= FEEDBACK_MAX_FILES) {
      error = "最多只能上传 3 张图片。";
      break;
    }
    if (feedbackFilesTotalBytes() + file.size > FEEDBACK_MAX_TOTAL_BYTES) {
      error = "图片总大小不能超过 8MB，请移除或压缩后再试。";
      break;
    }
    feedbackFiles.push(file);
    seen.add(signature);
    added += 1;
    markFeedbackChanged();
  }

  if (els.feedbackImageInput) els.feedbackImageInput.value = "";
  renderFeedbackFiles();
  if (!added && !error && feedbackSubmissionAccepted) return;
  if (error) {
    setFeedbackNotice(error, "error");
  } else if (feedbackFiles.length) {
    setFeedbackNotice(`已选择 ${feedbackFiles.length} 张图片，共 ${formatFeedbackFileSize(feedbackFilesTotalBytes())}。`);
  }
}

function updateFeedbackMessageCount() {
  if (els.feedbackMessageCount && els.feedbackMessage) {
    els.feedbackMessageCount.textContent = String(els.feedbackMessage.value.length);
  }
}

function handleFeedbackFieldInput() {
  markFeedbackChanged();
  updateFeedbackMessageCount();
  updateFeedbackEmailLink();
}

function feedbackEmailDraft() {
  const feedbackId = feedbackCurrentId || createFeedbackId();
  feedbackCurrentId = feedbackId;
  const message = els.feedbackMessage?.value.trim() || "";
  const contact = els.feedbackContact?.value.trim() || "未填写";
  const attachments = feedbackFiles.length
    ? `\n\n截图（请在邮件中手动添加）：\n${feedbackFiles.map((file) => file.name).join("\n")}`
    : "";
  return {
    subject: `【写了就发】问题反馈 ${feedbackId}`,
    body: `反馈编号：${feedbackId}\n\n问题描述：\n${message}\n\n联系方式：${contact}\n页面版本：${FEEDBACK_VERSION}${attachments}`,
  };
}

function updateFeedbackEmailLink() {
  if (!els.feedbackEmail) return;
  const draft = feedbackEmailDraft();
  els.feedbackEmail.href = `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`;
  els.feedbackEmail.textContent = `直接发邮件到 ${FEEDBACK_EMAIL}`;
}

async function copyFeedbackEmailDraft() {
  const draft = feedbackEmailDraft();
  const text = `收件人：${FEEDBACK_EMAIL}\n主题：${draft.subject}\n\n${draft.body}`;
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    els.feedbackModal.append(helper);
    helper.select();
    copied = document.execCommand("copy");
    helper.remove();
  }
  setFeedbackNotice(copied
    ? "已复制反馈内容，尚未发送。请粘贴到邮件中发送；截图需手动添加。"
    : "复制未成功，请手动复制问题描述后发邮件。", copied ? "" : "error");
}

function setFeedbackSending(sending) {
  feedbackSending = Boolean(sending);
  [els.feedbackMessage, els.feedbackContact, els.feedbackImageInput]
    .filter(Boolean)
    .forEach((input) => {
      input.disabled = feedbackSending;
    });
  if (els.feedbackSubmit) {
    els.feedbackSubmit.disabled = feedbackSending || feedbackSubmissionAccepted;
    els.feedbackSubmit.classList.toggle("is-sending", feedbackSending);
    els.feedbackSubmit.innerHTML = feedbackSending
      ? '<i data-lucide="loader-circle"></i>正在发送…'
      : feedbackSubmissionAccepted
        ? '<i data-lucide="circle-check"></i>已受理'
        : '<i data-lucide="send"></i>发送反馈';
  }
  els.feedbackImageList?.querySelectorAll("button").forEach((button) => {
    button.disabled = feedbackSending;
  });
  if (els.feedbackCancel) els.feedbackCancel.textContent = feedbackSending ? "停止等待" : "取消";
  if (window.lucide) window.lucide.createIcons();
}

function feedbackModalIsOpen() {
  return Boolean(els.feedbackModal && !els.feedbackModal.classList.contains("hidden"));
}

function setDialogBackgroundInert(inert) {
  [els.workspace, document.querySelector(".site-footer")].filter(Boolean).forEach((element) => {
    element.inert = inert;
  });
}

function trapModalFocus(event, modal) {
  if (modal?.classList.contains("hidden") || event.key !== "Tab") return false;
  const focusable = Array.from(modal.querySelectorAll(
    'button:not([disabled]), input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
  )).filter((element) => element.getClientRects().length > 0);
  if (!focusable.length) {
    event.preventDefault();
    modal.focus();
    return true;
  }
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
  return true;
}

function openFeedbackModal() {
  if (LOCAL_DEPLOYMENT_MODE || !els.feedbackModal) return;
  closeAccountMenu();
  feedbackReturnFocus = document.activeElement;
  setDialogBackgroundInert(true);
  els.feedbackModal.classList.remove("hidden");
  updateFeedbackMessageCount();
  updateFeedbackEmailLink();
  requestAnimationFrame(() => els.feedbackMessage?.focus());
}

function closeFeedbackModal() {
  if (!els.feedbackModal) return;
  if (feedbackSending) feedbackAbortController?.abort();
  els.feedbackModal.classList.add("hidden");
  setDialogBackgroundInert(false);
  els.feedbackUploadDropzone?.classList.remove("is-dragging");
  const returnFocus = feedbackReturnFocus;
  feedbackReturnFocus = null;
  if (returnFocus instanceof HTMLElement) requestAnimationFrame(() => returnFocus.focus());
}

function resetFeedbackForm() {
  els.feedbackForm?.reset();
  feedbackFiles = [];
  feedbackCurrentId = "";
  feedbackSubmissionAccepted = false;
  renderFeedbackFiles();
  updateFeedbackMessageCount();
}

function createFeedbackId() {
  const timestamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const suffix = typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 6)
    : Math.random().toString(36).slice(2, 8);
  return `WTP-${timestamp}-${suffix.toUpperCase()}`;
}

async function submitFeedback(event) {
  event.preventDefault();
  if (LOCAL_DEPLOYMENT_MODE || feedbackSending) return;
  const message = els.feedbackMessage?.value.trim() || "";
  if (message.length < 5) {
    setFeedbackNotice("请至少写 5 个字，方便判断具体问题。", "error");
    els.feedbackMessage?.focus();
    return;
  }
  if (feedbackFiles.length > FEEDBACK_MAX_FILES || feedbackFilesTotalBytes() > FEEDBACK_MAX_TOTAL_BYTES) {
    setFeedbackNotice("图片数量或总大小超过限制，请调整后再发送。", "error");
    return;
  }

  const feedbackId = feedbackCurrentId || createFeedbackId();
  feedbackCurrentId = feedbackId;
  const contact = els.feedbackContact?.value.trim() || "";
  const payload = new FormData();
  payload.append("_subject", `【写了就发】问题反馈 ${feedbackId}`);
  payload.append("_template", "table");
  payload.append("_honey", els.feedbackForm?.elements?._honey?.value || "");
  payload.append("反馈编号", feedbackId);
  payload.append("问题描述", message);
  payload.append("联系方式", contact || "未填写");
  payload.append("页面版本", FEEDBACK_VERSION);
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact)) payload.append("email", contact);
  feedbackFiles.forEach((file, index) => payload.append(`attachment${index + 1}`, file, file.name));

  feedbackAbortController = new AbortController();
  const timeoutMs = Math.min(
    120000,
    Math.max(60000, 30000 + Math.ceil(feedbackFilesTotalBytes() / (128 * 1024)) * 1000),
  );
  const timeout = window.setTimeout(() => feedbackAbortController?.abort(), timeoutMs);
  setFeedbackSending(true);
  setFeedbackNotice("正在上传反馈和图片，请不要关闭页面。");

  try {
    const response = await fetch(FEEDBACK_ENDPOINT, {
      method: "POST",
      headers: { Accept: "application/json" },
      body: payload,
      signal: feedbackAbortController.signal,
    });
    const raw = await response.text();
    let result = null;
    try {
      result = raw ? JSON.parse(raw) : null;
    } catch {
      result = null;
    }
    const activationRequired = /activat|confirm(?:ation)? email|verify your email/i.test(`${result?.message || ""} ${raw}`);
    if (activationRequired) {
      feedbackSubmissionAccepted = false;
      setFeedbackNotice(
        `反馈邮件通道暂不可用，需要作者处理。内容和编号 ${feedbackId} 已保留，请用下方“直接发邮件”或“复制反馈内容”继续反馈。`,
        "activation",
      );
      return;
    }
    const accepted = response.ok && result && (result.success === true || result.success === "true");
    if (!accepted) {
      const failure = new Error(result?.message || `邮件服务暂时不可用（${response.status}）`);
      failure.confirmedFailure = true;
      throw failure;
    }

    feedbackSubmissionAccepted = true;
    setFeedbackNotice(
      `邮件服务已受理反馈，编号 ${feedbackId}。感谢你帮助改进写了就发。`,
      "success",
    );
  } catch (error) {
    const aborted = error?.name === "AbortError";
    feedbackSubmissionAccepted = false;
    if (aborted || !error?.confirmedFailure) {
      setFeedbackNotice(
        `发送结果未确认，邮件服务可能已收到。内容和编号 ${feedbackId} 已保留，请稍后重试，或用下方备用入口反馈。`,
        "activation",
      );
    } else {
      setFeedbackNotice(`发送失败：${error?.message || "请检查网络后重试。"} 内容已保留，也可以用下方备用入口反馈。`, "error");
    }
  } finally {
    window.clearTimeout(timeout);
    feedbackAbortController = null;
    setFeedbackSending(false);
  }
}

function startAddingAccount() {
  if (LOCAL_DEPLOYMENT_MODE || !cloudApi()?.configured) return;
  closeAccountMenu();
  els.entryChoiceModal?.classList.add("hidden");
  els.accountModal.classList.remove("hidden");
  accountAuthAddMode = true;
  els.accountEmail.value = "";
  els.accountPassword.value = "";
  els.accountPasswordConfirm.value = "";
  setAccountAuthMode("signin", { keepNotice: true });
  setAccountNotice("登录另一个账号后会立即切换；当前账号会保留在切换列表中。", "success");
  updateAccountUi();
  requestAnimationFrame(() => els.accountEmail.focus());
}

async function waitForCloudSyncBeforeAccountSwitch() {
  const deadline = Date.now() + 120000;
  const hasPendingProfile = Boolean(cloudState.profileTimer || cloudState.pendingAvatarUpload);
  window.clearTimeout(cloudState.profileTimer);
  cloudState.profileTimer = 0;
  while (cloudState.syncingProfile && Date.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 50));
  }
  if (cloudState.syncingProfile) {
    throw new Error("当前账号资料仍在同步，请稍后再切换。");
  }
  if (hasPendingProfile || cloudState.pendingAvatarUpload) await flushCloudProfileSync();
  if (cloudState.pendingAvatarUpload || cloudState.syncingProfile) {
    throw new Error("当前账号资料仍未同步，请稍后再切换。");
  }
}

// Supabase 的 refresh token 是一次性的：轮换之后再拿旧 token 换登录态，
// 服务端会回 Invalid Refresh Token: Already Used / Not Found 这类错误。
function accountSessionTokenIsStale(error) {
  const text = `${error?.code || ""} ${error?.message || ""}`.toLowerCase();
  return text.includes("refresh token")
    || text.includes("refresh_token")
    || text.includes("already used")
    || text.includes("invalid_grant");
}

async function switchToStoredAccount(userId) {
  const targetId = String(userId || "");
  if (!targetId || targetId === cloudState.user?.id) {
    closeAccountMenu();
    return;
  }
  const snapshot = readStoredAccountSessions().find((item) => item.userId === targetId);
  if (!snapshot) {
    setAccountNotice("这个账号的本机登录记录不存在，请重新登录一次。", "error");
    openAccountModal();
    return;
  }
  if (!cloudApi()?.setSession) {
    setAccountNotice("当前版本还不支持账号切换，请刷新页面后重试。", "error");
    openAccountModal();
    return;
  }

  closeAccountMenu();
  setAccountBusy(true);
  cloudState.switchingAccount = true;
  els.status.textContent = `正在切换到 ${accountSessionName(snapshot)}…`;
  try {
    await waitForCloudSyncBeforeAccountSwitch();
    // 离开当前账号前，把它此刻真实的 token 存回本机，避免下次切回来时用到旧的。
    const currentSession = await cloudApi().getSession().catch(() => null);
    if (currentSession?.user && currentSession.user.id !== targetId) {
      rememberAccountSession(currentSession);
    }
    const result = await cloudApi().setSession({
      access_token: snapshot.accessToken,
      refresh_token: snapshot.refreshToken,
    });
    if (!result?.session?.user) throw new Error("账号切换失败，请重新登录这个账号。");
    rememberAccountSession(result.session);
    await handleCloudSession(result.session);
    localStorage.setItem(LAST_ACCOUNT_EMAIL_KEY, snapshot.email || "");
    sessionStorage.removeItem(ENTRY_MODE_SESSION_KEY);
    entryState.mode = "account";
    entryState.resolved = true;
    updateAccountUi();
    closeAccountModal();
    els.status.textContent = `已切换到 ${accountSessionName(snapshot)} 的本机工作区`;
  } catch (error) {
    console.error("账号切换失败", error);
    // 登录状态已失效时，本机这条记录已经没用了；留着只会让用户反复撞同一个错。
    const staleToken = accountSessionTokenIsStale(error);
    if (staleToken) {
      removeStoredAccountSession(targetId);
      localStorage.setItem(LAST_ACCOUNT_EMAIL_KEY, snapshot.email || "");
    }
    if (staleToken && cloudState.user) {
      startAddingAccount();
      els.accountEmail.value = snapshot.email || "";
    } else {
      openAccountModal();
    }
    setAccountNotice(
      staleToken
        ? `${accountSessionName(snapshot)} 的本机登录状态已过期，请重新登录一次这个账号。`
        : error?.message || "账号切换失败，请重新登录这个账号。",
      "error",
    );
  } finally {
    cloudState.switchingAccount = false;
    setAccountBusy(false);
    updateAccountUi();
  }
}

function accountMenuIsOpen() {
  return Boolean(els.accountMenu && !els.accountMenu.classList.contains("hidden"));
}

function openAccountMenu() {
  if (LOCAL_DEPLOYMENT_MODE) return;
  updateAccountUi();
  els.accountMenu?.classList.remove("hidden");
  els.account?.setAttribute("aria-expanded", "true");
}

function closeAccountMenu() {
  els.accountMenu?.classList.add("hidden");
  els.account?.setAttribute("aria-expanded", "false");
}

function toggleAccountMenu() {
  if (!cloudState.user) { openAccountModal(); return; }
  if (accountMenuIsOpen()) closeAccountMenu();
  else openAccountMenu();
}

function experienceSubject() {
  return cloudState.user?.id ? accountScope(cloudState.user.id) : "guest";
}

function experienceStorageKey(baseKey) {
  return `${baseKey}.${experienceSubject()}`;
}

function experienceVersionIsStored(baseKey) {
  try {
    return localStorage.getItem(experienceStorageKey(baseKey)) === EXPERIENCE_VERSION;
  } catch {
    return false;
  }
}

function storeExperienceVersion(baseKey) {
  try {
    localStorage.setItem(experienceStorageKey(baseKey), EXPERIENCE_VERSION);
  } catch {
    // The experience continues even if version memory is unavailable.
  }
}

function experiencePreviewMode() {
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("welcome") === "1") return "welcome";
    if (params.get("whatsnew") === "1") return "whats-new";
  } catch {
    // Ignore malformed preview URLs.
  }
  return "";
}

function firstRunTourIsForced() {
  try {
    return new URLSearchParams(window.location.search).get("tour") === "1";
  } catch {
    return false;
  }
}

function workspaceHasReturningData() {
  if (state.projects.length) return true;
  try {
    if (localStorage.getItem(ONBOARDING_STORAGE_KEY) === "completed") return true;
  } catch {
    // Continue with project-store checks.
  }
  return loadProjectStoreForScope("guest").projects.length > 0
    || loadProjectStoreForScope("local").projects.length > 0;
}

function loadAuthorProfileForScope(scope) {
  const previousScope = activeStorageScope;
  activeStorageScope = scope;
  const profile = loadStoredAuthorProfile();
  activeStorageScope = previousScope;
  return profile;
}

async function activateGuestWorkspace({ restoreLegacy = true } = {}) {
  const guestStore = loadProjectStoreForScope("guest");
  const legacyStore = loadProjectStoreForScope("local");
  if (restoreLegacy && !guestStore.projects.length && legacyStore.projects.length) {
    const legacyProfile = loadAuthorProfileForScope("local");
    const profileRow = legacyProfile
      ? {
          display_name: legacyProfile.displayName,
          handle: legacyProfile.handle,
          avatar_url: legacyProfile.avatar,
          avatar_crop: legacyProfile.avatarCrop,
        }
      : null;
    await activateWorkspaceScope("guest", legacyStore.projects, profileRow);
    return;
  }
  await activateWorkspaceScope("guest");
}

function updateFeatureBadges() {
  const acknowledged = experienceVersionIsStored(WHATS_NEW_STORAGE_KEY);
  els.featureBadges.forEach((badge) => {
    const accountOnly = badge.dataset.featureBadge === "account";
    badge.hidden = !entryState.resolved || acknowledged || (accountOnly && Boolean(cloudState.user));
  });
}

function welcomeBackIsOpen() {
  return Boolean(els.welcomeBackModal && !els.welcomeBackModal.classList.contains("hidden"));
}

function openWelcomeBack() {
  closeAccountMenu();
  finishOnboarding({ remember: false });
  if (els.welcomeBackAccountState) {
    els.welcomeBackAccountState.textContent = cloudState.user ? "已开启" : "可选开启";
  }
  els.welcomeBackModal?.classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();
}

function closeWelcomeBack({ startTour = false } = {}) {
  if (!welcomeBackIsOpen() && !startTour) return;
  storeExperienceVersion(WELCOME_BACK_STORAGE_KEY);
  els.welcomeBackModal?.classList.add("hidden");
  updateFeatureBadges();
  if (startTour) window.setTimeout(startWhatsNewTour, 120);
}

async function showGuideProjectForDemo() {
  const guideProject = findHistoryProject(GUIDE_CARDS_PROJECT_ID);
  if (!guideProject) return;
  state.currentProjectId = guideProject.id;
  applyForm(guideProject.data);
  syncGuideReadOnlyMode();
  resetTextHistory();
  updateProjectHistory();
  await render();
  els.status.textContent = "演示模式：正在展示内置《图文卡片说明书》";
}

async function presentPostEntryExperience() {
  if (document.documentElement.dataset.siteView === "home") return;
  if (document.getElementById("site-home") && !LOCAL_DEPLOYMENT_MODE && !firstRunTourIsForced() && !experiencePreviewMode()) return;
  if (!entryState.resolved) return;
  if (ACCOUNT_MAINTENANCE) return;
  const previewMode = experiencePreviewMode();
  updateFeatureBadges();
  if (firstRunTourIsForced()) {
    await showGuideProjectForDemo();
    onboardingMode = "first-run";
    showOnboardingStep(0);
    return;
  }
  if (previewMode === "whats-new") {
    await showGuideProjectForDemo();
    startWhatsNewTour();
    return;
  }
  if (previewMode === "welcome" || (entryState.returning && !experienceVersionIsStored(WELCOME_BACK_STORAGE_KEY))) {
    if (previewMode === "welcome") await showGuideProjectForDemo();
    openWelcomeBack();
    return;
  }
  if (!entryState.returning) maybeStartOnboarding();
}

function setEntryChoiceNotice(message = "", tone = "") {
  if (!els.entryChoiceNotice) return;
  els.entryChoiceNotice.hidden = !message;
  els.entryChoiceNotice.textContent = message;
  els.entryChoiceNotice.className = `entry-choice-notice${tone ? ` ${tone}` : ""}`;
}

function showEntryChoice(message = "", tone = "") {
  if (document.getElementById("site-home") && !LOCAL_DEPLOYMENT_MODE) {
    return activateGuestWorkspace().then(() => finishEntryChoice("guest"));
  }
  closeAccountMenu();
  entryState.mode = "pending";
  entryState.resolved = false;
  document.body.classList.add("entry-choice-pending");
  els.entryChoiceModal?.classList.add("hidden");
  els.maintenanceWelcome?.classList.remove("hidden");
  if (els.entryChoiceLoading) els.entryChoiceLoading.hidden = true;
  if (els.entryChoiceContent) els.entryChoiceContent.hidden = false;
  setEntryChoiceNotice(message, tone);
  const lastEmail = localStorage.getItem(LAST_ACCOUNT_EMAIL_KEY) || "";
  if (els.entryChoiceReturningHint) {
    els.entryChoiceReturningHint.hidden = !lastEmail;
    els.entryChoiceReturningHint.textContent = lastEmail ? `上次登录：${lastEmail}` : "";
  }
  updateAccountUi();
  if (window.lucide) window.lucide.createIcons();
}

function finishEntryChoice(mode, { returning = null } = {}) {
  entryState.mode = mode;
  entryState.resolved = true;
  entryState.returning = returning == null ? workspaceHasReturningData() : Boolean(returning);
  els.entryChoiceModal?.classList.add("hidden");
  els.maintenanceWelcome?.classList.add("hidden");
  els.accountModal?.classList.add("hidden");
  document.body.classList.remove("entry-choice-pending", "cloud-session-checking");
  updateAccountUi();
  window.setTimeout(() => void presentPostEntryExperience(), 180);
}

function clearRememberedAccountIdentity() {
  for (const [storage, keys] of [
    [localStorage, [ACCOUNT_SESSIONS_STORAGE_KEY, LAST_ACCOUNT_EMAIL_KEY]],
    [sessionStorage, [GOOGLE_OAUTH_PENDING_SESSION_KEY, ACCOUNT_ADD_PENDING_SESSION_KEY, MIGRATION_AUTH_PENDING_KEY]],
  ]) {
    for (const key of keys) {
      try { storage.removeItem(key); }
      catch { /* 隐私模式可能禁止写入本机存储。 */ }
    }
  }
  pendingConfirmationEmail = "";
  accountAuthAddMode = false;
  accountAuthMode = "signin";
  migrationTestAuthMode = "signin";
  for (const input of [els.accountEmail, els.accountPassword, els.accountPasswordConfirm, els.accountNewPassword,
    els.migrationTestEmail, els.migrationTestPassword]) {
    if (input) input.value = "";
  }
}

async function chooseGuestMode() {
  if (cloudState.user) {
    cloudState.signingOut = true;
    try {
      await cloudApi().signOutLocal();
      await handleCloudSession(null);
    } finally { cloudState.signingOut = false; }
  }
  clearRememberedAccountIdentity();
  sessionStorage.setItem(ENTRY_MODE_SESSION_KEY, "guest");
  await activateGuestWorkspace();
  finishEntryChoice("guest");
  els.status.textContent = "游客模式：草稿保存在当前浏览器，可从左侧切换；请定期保存 ZIP 原稿。";
}

function hasSeenMaintenanceWelcome() {
  try { return localStorage.getItem(MAINTENANCE_WELCOME_KEY) === "seen"; }
  catch { return false; }
}

function showMaintenanceWelcomeOnce() {
  if (!ACCOUNT_MAINTENANCE || LOCAL_DEPLOYMENT_MODE || !els.maintenanceWelcome) return false;
  try {
    const preview = ["localhost", "127.0.0.1"].includes(window.location.hostname)
      && new URLSearchParams(window.location.search).get("welcome-preview") === "1";
    if (!preview && hasSeenMaintenanceWelcome()) return false;
  } catch {
    // 私密浏览窗口可能禁用本地存储；仍然先展示重要公告。
  }
  els.entryChoiceModal?.classList.add("hidden");
  els.maintenanceWelcome.classList.remove("hidden");
  els.maintenanceWelcomeStart?.focus();
  return true;
}

function finishMaintenanceWelcome() {
  els.maintenanceWelcome?.classList.add("hidden");
  try {
    localStorage.setItem(MAINTENANCE_WELCOME_KEY, "seen");
  } catch {
    // 无法持久记住时，下次访问会再次展示公告。
  }
}

function setMigrationTestNotice(message = "", error = false) {
  if (!els.migrationTestNotice) return;
  els.migrationTestNotice.hidden = !message;
  els.migrationTestNotice.textContent = message;
  els.migrationTestNotice.classList.toggle("is-error", error);
}

async function refreshMigrationTestGoogle() {
  if (!MIGRATION_TEST_MODE || !els.migrationTestGoogle) return;
  const api = cloudApi();
  const available = await api?.googleSignInAvailable(true);
  els.migrationTestGoogle.hidden = migrationTestAuthMode === "signup" || !available;
  if (api?.isServiceRestricted?.() && !els.migrationTestNotice.textContent) {
    setMigrationTestNotice("云端服务目前受存储额度限制，暂时无法登录。", true);
  }
}

function setMigrationTestAuthMode(mode) {
  migrationTestAuthMode = mode === "signup" ? "signup" : "signin";
  const signingUp = migrationTestAuthMode === "signup";
  els.migrationTestSignInMode?.classList.toggle("is-active", !signingUp);
  els.migrationTestSignInMode?.setAttribute("aria-selected", String(!signingUp));
  els.migrationTestSignUpMode?.classList.toggle("is-active", signingUp);
  els.migrationTestSignUpMode?.setAttribute("aria-selected", String(signingUp));
  els.migrationTestEmailSignIn.textContent = signingUp ? "注册" : "邮箱登录";
  els.migrationTestPassword.hidden = signingUp;
  els.migrationTestPassword.required = !signingUp;
  els.migrationTestGoogle.hidden = true;
  setMigrationTestNotice(signingUp ? "此入口用于迁移旧记录。新用户请通过「登录 / 注册」创建账号。" : "");
  if (!signingUp) void refreshMigrationTestGoogle();
}

function openMigrationTestLogin() {
  if (LOCAL_DEPLOYMENT_MODE) return;
  if (!ACCOUNT_MAINTENANCE) {
    els.status.textContent = "迁移期已结束，请从左上角导入保存的 ZIP 原稿。";
    return;
  }
  closeAccountMenu();
  els.entryChoiceModal?.classList.add("hidden");
  els.maintenanceWelcome?.classList.add("hidden");
  els.accountModal?.classList.add("hidden");
  if (isMigrationTestUser(cloudState.user)) {
    openCloudMigrationModal();
    return;
  }
  els.migrationTestEmail.value = "";
  els.migrationTestPassword.value = "";
  setMigrationTestAuthMode("signin");
  els.migrationTestModal.classList.remove("hidden");
  requestAnimationFrame(() => els.migrationTestEmail.focus());
}

function closeMigrationTestLogin() {
  els.migrationTestModal?.classList.add("hidden");
  if (!entryState.resolved) showEntryChoice();
}

function setMigrationTestBusy(busy) {
  [els.migrationTestGoogle, els.migrationTestEmail, els.migrationTestPassword,
    els.migrationTestEmailSignIn, els.migrationTestSignInMode, els.migrationTestSignUpMode]
    .filter(Boolean).forEach((element) => { element.disabled = busy; });
}

async function finishMigrationTestLogin(session, { openMigration = true } = {}) {
  if (!isMigrationTestUser(session?.user)) {
    if (session?.user) {
      try { await cloudApi().signOutLocal(); } catch { /* 无效或已过期的迁移会话不能进入旧稿工作区。 */ }
    }
    throw new Error("旧稿迁移期已结束；请使用登录 / 注册入口同步账号资料。");
  }
  await loadCloudWorkspace(session);
  finishEntryChoice("account", { returning: true });
  closeMigrationTestLogin();
  if (openMigration) {
    openCloudMigrationModal();
  }
  updateMigrationTestUi();
}

async function signInMigrationTestWithEmail(event) {
  event.preventDefault();
  const email = els.migrationTestEmail.value.trim().toLowerCase();
  if (migrationTestAuthMode === "signup") {
    setMigrationTestNotice("此入口用于迁移旧记录。新用户请通过「登录 / 注册」创建账号。", true);
    return;
  }
  const password = els.migrationTestPassword.value;
  if (!password) return;
  setMigrationTestBusy(true);
  setMigrationTestNotice("正在登录旧账号…");
  try {
    const result = await cloudApi().signIn(email, password);
    await finishMigrationTestLogin(result.session);
    els.migrationTestPassword.value = "";
  } catch (error) {
    setMigrationTestNotice(
      isCloudRestrictedMessage(error?.message)
        ? "云端服务目前受存储额度限制，暂时无法登录。"
        : error?.message || "登录失败，请检查原密码。",
      true,
    );
  } finally {
    setMigrationTestBusy(false);
  }
}

async function signInMigrationTestWithGoogle() {
  setMigrationTestBusy(true);
  setMigrationTestNotice("正在跳转到 Google…");
  try {
    sessionStorage.setItem(MIGRATION_AUTH_PENDING_KEY, "1");
    await cloudApi().signInWithGoogle(true);
    setMigrationTestNotice("正在跳转，完成后会回到迁移页面。");
    setMigrationTestBusy(false);
  } catch (error) {
    sessionStorage.removeItem(MIGRATION_AUTH_PENDING_KEY);
    setMigrationTestNotice(error?.message || "Google 登录暂时不可用。", true);
    setMigrationTestBusy(false);
  }
}

async function signOutMigrationTest() {
  if (!isMigrationTestUser(cloudState.user)) return;
  await signOutAccount();
}

function chooseLoginMode() {
  if (cloudState.user) {
    finishEntryChoice("account", { returning: true });
    return;
  }
  if (!cloudApi()?.configured) {
    openAccountModal();
    setAccountNotice(cloudApi()?.configurationError || "站点管理员尚未启用登录功能。", "");
    return;
  }
  openAccountModal();
}

function cloudProjectFromRow(row) {
  const updatedAt = Date.parse(row.updated_at) || Date.now();
  return normalizeProject({
    id: row.id,
    title: row.title,
    updatedAt,
    data: row.data,
  });
}

/** blob: 链接刷新即失效（旧版本本机缓存里的云端图片全是这种），当作没有。 */
function isPersistableImageSource(src) {
  return typeof src === "string" && src.length > 0 && !src.startsWith("blob:");
}

/** 把云端素材补到本机，返回没下载成功的数量。 */
async function hydrateCloudProject(project) {
  const api = cloudApi();
  const images = project?.data?.images;
  if (!api?.configured || !images || typeof images !== "object") return 0;
  let failed = 0;
  await Promise.all(
    Object.entries(images).map(async ([id, image]) => {
      if (!image || typeof image !== "object") return;
      try {
        if (image.storagePath && !isPersistableImageSource(image.src)) {
          // 本机 IndexedDB 里已有就直接用，不花云端流量
          const local = image.srcKey ? await readImageSource(image.srcKey).catch(() => null) : null;
          if (local) {
            image.src = local;
          } else {
            // 存成 data URL 而不是 blob 链接：saveProjectStore 会把它写进 IndexedDB，刷新后还在
            const blob = await api.downloadProjectAsset(image.storagePath);
            image.src = await readFileAsDataURL(blob);
          }
        }
        if (image.kind === "live" && image.videoStoragePath) {
          const key = String(image.videoKey || id);
          // 本机内存或 IndexedDB 里已经有这段原视频就直接用，不再从云端下：
          // 之前这里无条件下载，每次登录都会把整段视频重新拉一遍，流量额度就是这么耗光的。
          const cached = liveMediaFiles.get(key)?.blob || await readLiveMediaBlob(key).catch(() => null);
          if (cached) {
            if (!liveMediaFiles.get(key)?.blob) replaceLiveMediaCache(key, cached, image.videoName || "video.mov");
          } else {
            const videoBlob = await api.downloadProjectAsset(image.videoStoragePath);
            await writeLiveMediaBlob(key, videoBlob);
            replaceLiveMediaCache(key, videoBlob, image.videoName || "video.mov");
          }
        }
      } catch (error) {
        failed += 1;
        console.error("云端素材读取失败", error);
      }
    }),
  );
  return failed;
}

// 新稿只存在本机；旧云端稿仅在用户选择具体项目时读取素材。
// 同一项目的素材下载去重。
const hydratingCloudProjects = new Map();

function hydrateCloudProjectOnce(project) {
  const key = project?.id;
  if (!key) return hydrateCloudProject(project);
  if (!hydratingCloudProjects.has(key)) {
    hydratingCloudProjects.set(
      key,
      hydrateCloudProject(project).finally(() => hydratingCloudProjects.delete(key)),
    );
  }
  return hydratingCloudProjects.get(key);
}

/** 本地草稿入口不依赖云端迁移期限，也不要求登录。 */
function syncHistoryAvailability() {
  document.body.classList.remove("history-disabled");
}

async function activateWorkspaceScope(scope, projects = null, profile = null) {
  cloudState.loadingWorkspace = true;
  activeStorageScope = scope;
  syncHistoryAvailability();
  buildSelectionSwatches("color");
  buildSelectionSwatches("bg");
  try {
    if (profile) {
      const localProfile = loadStoredAuthorProfile();
      const normalizedProfile = normalizeAuthorProfile({
        displayName: profile.display_name,
        handle: localProfile?.handle,
        avatar: profile.avatar_url || localProfile?.avatar || sampleAvatar,
        avatarCrop: localProfile?.avatarCrop,
      });
      cloudState.profileAvatarUrl = profile.avatar_url || "";
      authorProfileStorage().setItem(scopedStorageKey(AUTHOR_PROFILE_STORAGE_KEY), JSON.stringify(normalizedProfile));
    } else {
      cloudState.profileAvatarUrl = "";
    }

    if (Array.isArray(projects)) {
      const list = projects.filter(Boolean);
      state.projects = list;
      state.currentProjectId = state.projects[0]?.id || GUIDE_CARDS_PROJECT_ID;
      saveProjectStore();
    } else {
      const store = loadProjectStore();
      state.projects = store.projects;
      state.currentProjectId = store.activeId || store.projects[0]?.id || GUIDE_CARDS_PROJECT_ID;
    }

    const data = findHistoryProject(state.currentProjectId)?.data || findHistoryProject(GUIDE_CARDS_PROJECT_ID)?.data || defaultFormState();
    applyForm(data);
    syncGuideReadOnlyMode();
    resetTextHistory();
    updateProjectHistory();
    setHistoryOpen(false);
    await render();
  } finally {
    cloudState.loadingWorkspace = false;
  }
}

async function loadCloudWorkspace(session) {
  const api = cloudApi();
  const user = session?.user;
  if (!api?.configured || !user) return;
  if (cloudState.loadingUserId === user.id) return;
  cloudState.loadingUserId = user.id;
  cloudState.session = session;
  cloudState.user = user;
  cloudState.legacyProjects = [];
  cloudState.legacyProjectsStatus = ACCOUNT_MAINTENANCE ? "loading" : "closed";
  cloudState.migrationReceipts = loadMigrationReceipts(user.id);
  const guestProjects = loadProjectStoreForScope("guest").projects;
  const legacyProjects = loadProjectStoreForScope("local").projects;
  cloudState.localImportProjects = [...guestProjects, ...legacyProjects]
    .filter((project, index, projects) => projects.findIndex((item) => item.id === project.id) === index);
  setAccountBusy(true);
  if (els.accountSyncStatus) els.accountSyncStatus.textContent = "正在读取账号数据…";
  updateAccountUi();
  try {
    const [profileResult, projectsResult] = await Promise.allSettled([
      api.getProfile(), ACCOUNT_MAINTENANCE ? api.listProjects() : Promise.resolve([]),
    ]);
    if (cloudState.user?.id !== user.id) return;
    if (projectsResult.status === "fulfilled") {
      try {
        cloudState.legacyProjects = projectsResult.value.map(cloudProjectFromRow).filter(Boolean);
        cloudState.legacyProjectsStatus = ACCOUNT_MAINTENANCE ? "ready" : "closed";
      } catch (error) {
        cloudState.legacyProjectsStatus = "error";
        throw error;
      }
    } else {
      cloudState.legacyProjectsStatus = "error";
    }
    renderCloudMigrationList();
    updateMigrationAllButton();
    updateCloudMigrationStatus();
    updateAccountUi();
    if (profileResult.status === "rejected") throw profileResult.reason;
    let resolvedProfile = profileResult.value;
    if (!resolvedProfile) {
      const cached = loadStoredAuthorProfile() || normalizeAuthorProfile({
        displayName: user.user_metadata?.full_name || user.email?.split("@")[0] || "未命名作者",
        handle: "",
      });
      resolvedProfile = await api.upsertProfile(cached);
    }
    // 本机稿独立打开；云端旧稿留在迁移清单，避免登录时自动拉取全部素材。
    await activateWorkspaceScope(accountScope(user.id), null, resolvedProfile);
    if (projectsResult.status === "rejected") throw projectsResult.reason;
    els.accountSyncStatus.textContent = "仅头像、昵称同步到账号；文章和素材只保存在本机，请保留 ZIP 原稿。";
    setAccountNotice("");
  } catch (error) {
    console.error(error);
    if (activeStorageScope !== accountScope(user.id)) {
      await activateWorkspaceScope(accountScope(user.id));
    }
    setAccountNotice(error?.message || "云端数据读取失败，请检查数据库初始化是否完成。", "error");
    els.accountSyncStatus.textContent = !ACCOUNT_MAINTENANCE
      ? "头像昵称暂未同步；文章和素材仍保存在本机。"
      : cloudState.legacyProjectsStatus === "ready"
      ? `已找到 ${cloudState.legacyProjects.length} 篇云端旧稿；账号资料未加载完成`
      : isCloudRestrictedMessage(error?.message) ? "云端同步维护中，本机草稿照常可用" : "旧稿清单读取失败，请刷新重试";
  } finally {
    cloudState.loadingUserId = "";
    setAccountBusy(false);
    updateAccountUi();
  }
}

async function handleCloudSession(session) {
  const nextUserId = session?.user?.id || "";
  if (session?.user) rememberAccountSession(session);
  if (nextUserId && cloudState.user?.id === nextUserId && activeStorageScope === accountScope(nextUserId)) {
    cloudState.session = session;
    updateAccountUi();
    return;
  }
  if (session?.user) {
    await loadCloudWorkspace(session);
    return;
  }

  cloudState.session = null;
  cloudState.user = null;
  cloudState.profileAvatarUrl = "";
  cloudState.localImportProjects = [];
  cloudState.legacyProjects = [];
  cloudState.legacyProjectsStatus = "idle";
  cloudState.migrationReceipts = {};
  closeCloudMigrationModal();
  updateAccountUi();
}

async function initializeCloudAccount() {
  await resolveAccountPolicy();
  if (LOCAL_DEPLOYMENT_MODE) {
    document.body.classList.add("local-deployment");
    document.body.classList.remove("cloud-session-checking");
    cloudState.initialized = true;
    activeStorageScope = "local";
    const returning = workspaceHasReturningData();
    await activateWorkspaceScope("local");
    finishEntryChoice("local", { returning });
    els.status.textContent = "本地版：草稿只保存在这台电脑当前浏览器中";
    return;
  }
  document.body.classList.toggle("migration-period", ACCOUNT_MAINTENANCE);
  const api = cloudApi();
  const redirectStatus = authRedirectStatus();
  const googleOAuthWasPending = takeGoogleOAuthPending();
  const accountAddWasPending = takeAccountAddPending();
  const migrationWasPending = sessionStorage.getItem(MIGRATION_AUTH_PENDING_KEY) === "1";
  const recoveringPassword = new URLSearchParams(window.location.search).has("reset");
  sessionStorage.removeItem(MIGRATION_AUTH_PENDING_KEY);
  document.body.classList.toggle("cloud-session-checking", Boolean(api?.configured));
  updateAccountUi();
  cloudState.initialized = true;
  if (experiencePreviewMode() || firstRunTourIsForced()) {
    document.body.classList.remove("cloud-session-checking");
    activeStorageScope = "guest";
    await showGuideProjectForDemo();
    finishEntryChoice("guest", { returning: true });
    return;
  }
  if (!api?.configured) {
    document.body.classList.remove("cloud-session-checking");
    if (sessionStorage.getItem(ENTRY_MODE_SESSION_KEY) === "guest" || hasSeenMaintenanceWelcome()) {
      await chooseGuestMode();
    } else if (experiencePreviewMode() || workspaceHasReturningData()) {
      sessionStorage.setItem(ENTRY_MODE_SESSION_KEY, "guest");
      await chooseGuestMode();
    } else {
      await showEntryChoice();
    }
    showMaintenanceWelcomeOnce();
    return;
  }
  api.onAuthStateChange((event, session) => {
    // 点重置邮件回来时 supabase-js 会先给一个临时会话再抛这个事件，
    // 这里必须把界面切到「设置新密码」，否则用户只是莫名其妙被登录了。
    if (event === "PASSWORD_RECOVERY") {
      window.setTimeout(() => {
        openAccountModal();
        setAccountAuthMode("reset");
        setAccountNotice("请设置一个新密码，保存后即可用它登录。");
      }, 0);
      return;
    }
    // Supabase 每次自动刷新都会轮换 refresh token 并作废旧的。不接住这个事件，
    // 本机快照会一直停在最初那个已作废的 token，之后切回这个账号必然失败。
    if (event === "TOKEN_REFRESHED") {
      if (session?.user) rememberAccountSession(session);
      return;
    }
    if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED"].includes(event)) return;
    if (event === "SIGNED_OUT") {
      if (!cloudState.signingOut && !cloudState.switchingAccount && entryState.mode === "account") {
        window.setTimeout(async () => {
          await handleCloudSession(null);
          await activateWorkspaceScope("guest");
          sessionStorage.removeItem(ENTRY_MODE_SESSION_KEY);
          await showEntryChoice("登录状态已结束，请重新选择使用方式。");
        }, 0);
      }
      return;
    }
    window.setTimeout(async () => {
      await handleCloudSession(session);
      if (!session?.user) return;
      if (accountAuthAddMode) {
        accountAuthAddMode = false;
        entryState.mode = "account";
        entryState.resolved = true;
        closeAccountModal();
        els.status.textContent = "已添加账号并切换到对应的本机工作区";
        return;
      }
      if (entryState.mode === "account" && entryState.resolved) return;
      finishEntryChoice("account");
    }, 0);
  });
  try {
    const session = await api.getSession();
    if (session?.user) {
      await handleCloudSession(session);
      if (accountAddWasPending) {
        entryState.mode = "account";
        entryState.resolved = true;
        entryState.returning = true;
        els.entryChoiceModal?.classList.add("hidden");
        els.accountModal?.classList.add("hidden");
        document.body.classList.remove("entry-choice-pending", "cloud-session-checking");
        updateAccountUi();
        els.status.textContent = "已添加账号并切换到对应的本机工作区";
      } else {
        finishEntryChoice("account");
      }
      if (migrationWasPending && ACCOUNT_MAINTENANCE) openCloudMigrationModal();
    } else if (migrationWasPending) {
      await showEntryChoice();
      openMigrationTestLogin();
      setMigrationTestNotice(redirectStatus?.message || GOOGLE_OAUTH_CANCELLED_MESSAGE, Boolean(redirectStatus?.tone === "error"));
    } else if (redirectStatus) {
      const lastEmail = localStorage.getItem(LAST_ACCOUNT_EMAIL_KEY) || "";
      setPendingConfirmation(lastEmail);
      await showEntryChoice();
      window.setTimeout(() => {
        openAccountModal();
        setAccountAuthMode("signin", { keepNotice: true });
        setAccountNotice(redirectStatus.message, redirectStatus.tone);
      }, 0);
    } else if (googleOAuthWasPending) {
      await showEntryChoice();
      window.setTimeout(() => {
        openAccountModal();
        setAccountAuthMode("signin", { keepNotice: true });
        setAccountNotice(GOOGLE_OAUTH_CANCELLED_MESSAGE);
      }, 0);
    } else if (sessionStorage.getItem(ENTRY_MODE_SESSION_KEY) === "guest" || hasSeenMaintenanceWelcome()) {
      await chooseGuestMode();
    } else if (experiencePreviewMode() || workspaceHasReturningData()) {
      sessionStorage.setItem(ENTRY_MODE_SESSION_KEY, "guest");
      await chooseGuestMode();
    } else {
      await showEntryChoice();
    }
  } catch (error) {
    setAccountNotice(error?.message || "登录状态读取失败。", "error");
    if (experiencePreviewMode() || firstRunTourIsForced()) {
      sessionStorage.setItem(ENTRY_MODE_SESSION_KEY, "guest");
      await activateGuestWorkspace();
      finishEntryChoice("guest", { returning: true });
    } else {
      await showEntryChoice(
        isCloudRestrictedMessage(error?.message) ? CLOUD_RESTRICTED_NOTICE : "暂时无法检查登录状态，你仍可先使用游客模式。",
        "error",
      );
    }
  } finally {
    document.body.classList.remove("cloud-session-checking");
    if (ACCOUNT_MAINTENANCE && !migrationWasPending && !recoveringPassword && !redirectStatus && !googleOAuthWasPending) showMaintenanceWelcomeOnce();
  }
}

async function signInAccount() {
  const email = els.accountEmail.value.trim();
  const password = els.accountPassword.value;
  if (!email || password.length < 8) {
    setAccountNotice("请输入邮箱和至少 8 位密码。", "error");
    return;
  }
  setAccountBusy(true);
  setAccountNotice("正在登录…");
  const addingAccount = accountAuthAddMode;
  try {
    const result = await cloudApi().signIn(email, password);
    await handleCloudSession(result.session);
    localStorage.setItem(LAST_ACCOUNT_EMAIL_KEY, email);
    setPendingConfirmation("");
    sessionStorage.removeItem(ENTRY_MODE_SESSION_KEY);
    if (addingAccount) {
      accountAuthAddMode = false;
      entryState.mode = "account";
      entryState.resolved = true;
      closeAccountModal();
      els.status.textContent = "已添加账号并切换到对应的本机工作区";
    } else {
      finishEntryChoice("account");
    }
    els.accountPassword.value = "";
    if (!addingAccount) setAccountNotice("登录成功，已切换到你的本机工作区。", "success");
  } catch (error) {
    setAccountNotice(accountAuthErrorMessage(error, "signin"), "error");
  } finally {
    setAccountBusy(false);
  }
}

async function signUpAccount() {
  const email = els.accountEmail.value.trim();
  const password = els.accountPassword.value;
  if (!email || password.length < 8) {
    setAccountNotice("请输入邮箱和至少 8 位密码。", "error");
    return;
  }
  if (password !== els.accountPasswordConfirm.value) {
    setAccountNotice("两次输入的密码不一致，请重新确认。", "error");
    els.accountPasswordConfirm.focus();
    return;
  }
  setAccountBusy(true);
  setAccountNotice("正在创建账号…");
  const addingAccount = accountAuthAddMode;
  try {
    const result = await cloudApi().signUp(email, password);
    localStorage.setItem(LAST_ACCOUNT_EMAIL_KEY, email);
    if (result.session) {
      await handleCloudSession(result.session);
      localStorage.setItem(LAST_ACCOUNT_EMAIL_KEY, email);
      sessionStorage.removeItem(ENTRY_MODE_SESSION_KEY);
      if (addingAccount) {
        accountAuthAddMode = false;
        entryState.mode = "account";
        entryState.resolved = true;
        closeAccountModal();
        els.status.textContent = "已创建账号并切换到对应的本机工作区";
      } else {
        finishEntryChoice("account");
        setAccountNotice("注册成功，已登录。", "success");
      }
    } else {
      setPendingConfirmation(email);
      setAccountNotice("注册成功，请到邮箱点击确认链接后再登录。", "success");
      setAccountAuthMode("signin", { keepNotice: true });
    }
    els.accountPassword.value = "";
    els.accountPasswordConfirm.value = "";
  } catch (error) {
    setAccountNotice(accountAuthErrorMessage(error, "signup"), "error");
  } finally {
    setAccountBusy(false);
  }
}

async function resendAccountConfirmation() {
  const email = pendingConfirmationEmail || els.accountEmail.value.trim();
  if (!email) {
    setAccountNotice("请先输入注册时使用的邮箱。", "error");
    els.accountEmail.focus();
    return;
  }
  setAccountBusy(true);
  setAccountNotice("正在重新发送确认邮件…");
  try {
    await cloudApi().resendSignUp(email);
    localStorage.setItem(LAST_ACCOUNT_EMAIL_KEY, email);
    setPendingConfirmation(email);
    setAccountAuthMode("signin", { keepNotice: true });
    setAccountNotice("新的确认邮件已经发送。请只点击最新收到的那一封。", "success");
  } catch (error) {
    const message = String(error?.message || "").toLowerCase();
    setAccountNotice(
      message.includes("rate limit")
        ? "发送得太频繁，请稍等一会儿再试。"
        : error?.message || "确认邮件发送失败，请稍后再试。",
      "error",
    );
  } finally {
    setAccountBusy(false);
  }
}

/** Google 登录只在真的连得上 Google 时才露出来，探测结果由 cloud 层缓存。 */
async function refreshGoogleSignInVisibility() {
  if (!els.accountOauth) return;
  const api = cloudApi();
  if (!api?.configured || (cloudState.user && !accountAuthAddMode) || accountAuthMode === "reset") {
    els.accountOauth.hidden = true;
    return;
  }
  els.accountOauth.hidden = !(await api.googleSignInAvailable());
  if (api.isServiceRestricted?.()) setAccountNotice(CLOUD_RESTRICTED_NOTICE);
}

async function signInWithGoogleAccount() {
  markAccountAddPending();
  markGoogleOAuthPending();
  setAccountBusy(true);
  setAccountNotice("正在跳转到 Google…");
  try {
    // 成功的话浏览器会直接跳走，下面这行不会执行到。
    await cloudApi().signInWithGoogle();
    // 若 SDK 没有发起浏览器跳转，不能让界面永久停在“正在跳转”。
    setAccountBusy(false);
    setAccountNotice("正在跳转，完成后会回到你的工作区。");
  } catch (error) {
    takeGoogleOAuthPending();
    clearAccountAddPending();
    setAccountNotice(error?.message || "跳转 Google 登录失败，请稍后再试。", "error");
    setAccountBusy(false);
  }
}

async function requestPasswordReset() {
  const email = els.accountEmail.value.trim() || localStorage.getItem(LAST_ACCOUNT_EMAIL_KEY) || "";
  if (!email) {
    setAccountNotice("请先填写注册时使用的邮箱。", "error");
    els.accountEmail.focus();
    return;
  }
  setAccountBusy(true);
  setAccountNotice("正在发送重置邮件…");
  try {
    await cloudApi().sendPasswordReset(email);
    localStorage.setItem(LAST_ACCOUNT_EMAIL_KEY, email);
    setAccountNotice(`重置邮件已发送到 ${email}，点击邮件里的链接就能设置新密码。`, "success");
  } catch (error) {
    setAccountNotice(accountAuthErrorMessage(error, "signup"), "error");
  } finally {
    setAccountBusy(false);
  }
}

async function applyNewPassword() {
  const password = els.accountNewPassword.value;
  if (password.length < 8) {
    setAccountNotice("新密码至少 8 位。", "error");
    els.accountNewPassword.focus();
    return;
  }
  setAccountBusy(true);
  setAccountNotice("正在保存新密码…");
  try {
    await cloudApi().updatePassword(password);
    els.accountNewPassword.value = "";
    setAccountAuthMode("signin", { keepNotice: true });
    setAccountNotice("新密码已保存，下次可以直接用它登录。", "success");
  } catch (error) {
    setAccountNotice(error?.message || "密码保存失败，请重新发一次重置邮件。", "error");
  } finally {
    setAccountBusy(false);
  }
}

async function submitAccountAuth(event) {
  event.preventDefault();
  if (accountAuthMode === "reset") await applyNewPassword();
  else if (accountAuthMode === "signup") await signUpAccount();
  else await signInAccount();
}

async function signOutAccount() {
  closeAccountMenu();
  setAccountBusy(true);
  cloudState.signingOut = true;
  try {
    document.body.classList.add("entry-choice-pending");
    await cloudApi().signOutLocal();
    await handleCloudSession(null);
    clearRememberedAccountIdentity();
    await activateWorkspaceScope("guest");
    sessionStorage.removeItem(ENTRY_MODE_SESSION_KEY);
    closeAccountModal();
    showEntryChoice("已退出登录。请选择登录或游客模式继续使用。");
  } catch (error) {
    document.body.classList.remove("entry-choice-pending");
    setAccountNotice(error?.message || "退出登录失败。", "error");
  } finally {
    cloudState.signingOut = false;
    setAccountBusy(false);
  }
}

function scheduleCloudProfileSync(options = {}) {
  if (!cloudIsReady() || cloudState.loadingWorkspace) return;
  cloudState.pendingAvatarUpload ||= Boolean(options.uploadAvatar);
  window.clearTimeout(cloudState.profileTimer);
  cloudState.profileTimer = window.setTimeout(() => {
    cloudState.profileTimer = 0;
    void flushCloudProfileSync();
  }, 700);
}

async function flushCloudProfileSync() {
  if (!cloudIsReady() || cloudState.loadingWorkspace || cloudState.syncingProfile) return;
  cloudState.syncingProfile = true;
  const shouldUploadAvatar = cloudState.pendingAvatarUpload;
  cloudState.pendingAvatarUpload = false;
  try {
    let avatarUrl = cloudState.profileAvatarUrl || (String(state.avatar).startsWith("http") ? state.avatar : "");
    if (shouldUploadAvatar) {
      await updateAvatarPreview();
      const renderedAvatar = els.avatarPreview?.src || state.avatar;
      if (renderedAvatar) avatarUrl = await cloudApi().uploadAvatar(renderedAvatar);
      cloudState.profileAvatarUrl = avatarUrl;
    }
    const profile = await cloudApi().upsertProfile({
      displayName: els.displayName.value.trim() || "未命名作者",
      avatarUrl: avatarUrl || undefined,
    });
    cloudState.profileAvatarUrl = profile.avatar_url || avatarUrl || "";
    updateAccountUi();
  } catch (error) {
    console.error(error);
    cloudState.pendingAvatarUpload ||= shouldUploadAvatar;
    els.status.textContent = error?.message || "账号资料同步失败，本机资料仍已保存";
  } finally {
    cloudState.syncingProfile = false;
  }
}

async function importLocalProjectsToAccount() {
  if (!cloudState.user || !cloudState.localImportProjects.length) return;
  // 草稿改为本机保存后，导入就是并进这个账号在本机的历史记录，不经过云端。
  // 图片缓存键只跟项目和图片编号有关，不分作用域，直接复用。
  const existing = new Set(state.projects.map((project) => project.id));
  const incoming = cloudState.localImportProjects.filter((project) => !existing.has(project.id));
  if (state.projects.length + incoming.length > MAX_PROJECTS) {
    setAccountNotice(`合并后超过 ${MAX_PROJECTS} 篇本地草稿，请先备份并整理旧稿，再导入。`, "error");
    return;
  }
  state.projects = [...incoming, ...state.projects.filter((project) => !isBuiltInProject(project))];
  saveProjectStore();
  updateProjectHistory();
  cloudState.localImportProjects = [];
  setAccountNotice(`已把 ${incoming.length} 条游客 / 本机草稿加进这个账号的本地草稿，原数据仍然保留。`, "success");
  updateAccountUi();
}

function migrateStoredState(data) {
  const oldBoldQuote =
    "**“请你从某个领域里，选择一个研究生水平的概念。然后写一个寓言故事，用间接的方式把这个概念讲清楚。不要一开始就说答案，尽量到故事快结束的时候，才让人意识到原来讲的是这个概念。故事结束后，再解释这个概念，以及故事里的隐喻分别对应什么。”**";
  if (typeof data.content !== "string") data.content = defaultText;
  data.content = data.content.replace(
    oldBoldQuote,
    "“请你从某个领域里，选择一个研究生水平的概念。然后写一个寓言故事，用间接的方式把这个概念讲清楚。不要一开始就说答案，尽量到故事快结束的时候，才让人意识到原来讲的是这个概念。故事结束后，再解释这个概念，以及故事里的隐喻分别对应什么。”",
  );
  if (["380", "520"].includes(String(data.imageHeight))) data.imageHeight = String(CARD_MAX_IMAGE_HEIGHT);
  if (data.handle === "@heytomato") data.handle = DEFAULT_HANDLE;
  if (!Number.isFinite(Number(data.fontSize)) || Math.abs(Number(data.fontSize) - 31) < 0.001) {
    data.fontSize = String(DEFAULT_CARD_FONT_SIZE);
  }
  if (!Number.isFinite(Number(data.lineHeight)) || Math.abs(Number(data.lineHeight) - 1.65) < 0.001) {
    data.lineHeight = String(DEFAULT_CARD_LINE_HEIGHT);
  }
  delete data.underlineGap;
  data.headerMode = ["first", "none"].includes(data.headerMode) ? data.headerMode : "every";
  data.appMode = data.appMode === "article" ? "article" : "cards";
  data.articleTheme = normalizeArticleTheme(data.articleTheme);
  data.articleFont = normalizeArticleFont(data.articleFont);
  data.articleSize = normalizeArticleSize(data.articleSize);
  data.articleColor = normalizeArticleColor(data.articleColor);
  data.imageMarginTop = String(normalizeCardImageMargin(data.imageMarginTop, DEFAULT_CARD_IMAGE_MARGIN_TOP));
  data.imageMarginBottom = String(normalizeCardImageMargin(data.imageMarginBottom, DEFAULT_CARD_IMAGE_MARGIN_BOTTOM));
  data.articleImageMarginTop = String(normalizeArticleImageMargin(data.articleImageMarginTop, DEFAULT_ARTICLE_IMAGE_MARGIN_TOP));
  data.articleImageMarginBottom = String(normalizeArticleImageMargin(data.articleImageMarginBottom, DEFAULT_ARTICLE_IMAGE_MARGIN_BOTTOM));
  data.images = normalizeImagesForContent(data.content, data.images);
  return data;
}

function defaultImages() {
  return {
    sample: {
      src: sampleImage,
      name: "sample",
    },
  };
}

function normalizeImagesForContent(content, images) {
  const nextImages = images && typeof images === "object" ? { ...images } : {};
  Object.entries(nextImages).forEach(([id, image]) => {
    if (!image || typeof image !== "object" || image.kind !== "live") return;
    nextImages[id] = {
      ...image,
      kind: "live",
      videoKey: String(image.videoKey || id),
      liveSettings: normalizeLiveMediaSettings({
        ...(image.liveSettings || {}),
        aspect: image.liveSettings?.aspect ?? "0.75",
      }),
    };
  });
  if (String(content || "").includes("[[image:sample]]") && !nextImages.sample) {
    nextImages.sample = defaultImages().sample;
  }
  return nextImages;
}

function createProject(data = defaultFormState()) {
  const normalized = migrateStoredState({ ...defaultFormState(), ...data });
  const now = Date.now();
  return {
    id: `project_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    title: projectTitleFromData(normalized),
    createdAt: now,
    updatedAt: now,
    data: normalized,
  };
}

function projectCreatedAt(project) {
  if (project?.createdAtUnknown === true) return null;
  const explicit = typeof project?.createdAt === "string" ? Date.parse(project.createdAt) : Number(project?.createdAt);
  if (Number.isFinite(explicit) && explicit >= Date.UTC(2020, 0, 1) && explicit <= Date.now() + 86400000) return explicit;
  const match = /^project_([0-9a-z]+)_[0-9a-z]{5}$/.exec(String(project?.id || ""));
  if (!match) return null;
  const inferred = Number.parseInt(match[1], 36);
  return Number.isFinite(inferred) && inferred >= Date.UTC(2020, 0, 1) && inferred <= Date.now() + 86400000
    ? inferred : null;
}

function projectFolderName(project) {
  const createdAt = projectCreatedAt(project);
  if (!createdAt) return `unknown-created_${String(project.id || "project").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40)}`;
  const date = new Date(createdAt);
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

function migrateGuestDraftsFromSession() {
  const key = scopedStorageKey(PROJECTS_STORAGE_KEY, "guest");
  let merged = null;
  try {
    const previous = JSON.parse(sessionStorage.getItem(key) || "null");
    if (!Array.isArray(previous?.projects) || !previous.projects.length) return null;
    const current = JSON.parse(localStorage.getItem(key) || "{}");
    const projects = new Map();
    for (const project of [...(current.projects || []), ...previous.projects]) {
      if (!project?.id) continue;
      const existing = projects.get(project.id);
      if (!existing || (Number(project.updatedAt) || 0) > (Number(existing.updatedAt) || 0)) projects.set(project.id, project);
    }
    merged = {
      activeId: previous.activeId || current.activeId,
      projects: [...projects.values()],
    };
    localStorage.setItem(key, JSON.stringify(merged));
    // 只有持久保存成功才移走旧会话索引；素材仍复用已有 IndexedDB 记录。
    sessionStorage.removeItem(key);
  } catch { /* 写入失败时保留旧会话，并尽量让当前页继续读取它。 */ }
  return merged;
}

function loadProjectStore() {
  try {
    const migrated = activeStorageScope === "guest" ? migrateGuestDraftsFromSession() : null;
    const raw = migrated ? JSON.stringify(migrated) : storageForScope().getItem(scopedStorageKey(PROJECTS_STORAGE_KEY));
    if (raw) {
      const parsed = JSON.parse(raw);
      const projects = Array.isArray(parsed.projects)
        ? parsed.projects.map(normalizeProject).filter(Boolean)
        : [];
      const activeId = isBuiltInProjectId(parsed.activeId)
        ? parsed.activeId
        : projects.some((project) => project.id === parsed.activeId)
          ? parsed.activeId
          : projects[0]?.id || GUIDE_CARDS_PROJECT_ID;
      return { activeId, projects };
    }

    const legacyRaw = activeStorageScope === "local" ? localStorage.getItem(STORAGE_KEY) : null;
    if (!legacyRaw) return { activeId: GUIDE_CARDS_PROJECT_ID, projects: [] };

    const legacyData = JSON.parse(legacyRaw);
    const project = createProject(legacyData);
    return { activeId: project.id, projects: [project] };
  } catch {
    return { activeId: GUIDE_CARDS_PROJECT_ID, projects: [] };
  }
}

function normalizeProject(project) {
  if (!project || typeof project !== "object") return null;
  if (isBuiltInProjectId(project.id)) return null;
  const data = migrateStoredState({ ...defaultFormState(), ...(project.data || {}) });
  const updatedAt = Number(project.updatedAt) || Date.now();
  return {
    id: project.id || `project_${updatedAt.toString(36)}`,
    title: project.title || projectTitleFromData(data),
    createdAt: projectCreatedAt(project),
    createdAtUnknown: project.createdAtUnknown === true,
    updatedAt,
    data,
  };
}

function saveProjectStore(projects = state.projects, activeId = state.currentProjectId) {
  storageForScope().setItem(
    scopedStorageKey(PROJECTS_STORAGE_KEY),
    JSON.stringify({
      activeId,
      projects: projects
        .filter((project) => !isBuiltInProject(project))
        .map((project) => ({ ...project, data: withExternalizedImages(project.data, project.id) })),
    }),
  );
}

function projectTitleFromData(data) {
  const contentLine = String(data.content || "")
    .split("\n")
    .map((line) => line.replace(/^\s*#+\s*/, "").trim())
    .find((line) => line && !line.startsWith("[[image:"));
  return (contentLine || data.displayName || "未命名图文").slice(0, 24);
}

function formatProjectTime(time) {
  const date = new Date(time);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function projectType(project) {
  return project?.data?.appMode === "article" ? "article" : "cards";
}

function projectTypeLabel(type) {
  return type === "article" ? "长文" : "图文";
}

function updateProjectHistory() {
  if (!els.projectHistory) return;
  els.projectHistory.innerHTML = "";
  els.historyFilterButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.historyFilter === state.historyFilter);
  });

  const visibleProjects = allHistoryProjects().filter((project) => {
    if (state.historyFilter === "all") return true;
    return projectType(project) === state.historyFilter;
  });

  if (!visibleProjects.length) {
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = state.historyFilter === "article" ? "暂无长文草稿" : state.historyFilter === "cards" ? "暂无图文草稿" : "暂无本地草稿";
    els.projectHistory.append(empty);
    return;
  }

  for (const project of visibleProjects) {
    const type = projectType(project);
    const builtIn = isBuiltInProject(project);
    const item = document.createElement("div");
    item.className = "history-item";
    item.classList.toggle("built-in", builtIn);
    item.classList.toggle("active", project.id === state.currentProjectId);
    item.dataset.projectType = type;
    item.dataset.projectId = project.id;
    item.innerHTML = `
      <button type="button" class="history-open">
        <span>${escapeHtml(project.title || "未命名图文")}</span>
        <small><b>${builtIn ? "说明" : projectTypeLabel(type)}</b>${builtIn ? projectTypeLabel(type) : formatProjectTime(project.updatedAt)}</small>
      </button>
      ${
        builtIn
          ? '<span class="history-lock" title="内置说明书不可修改"><i data-lucide="lock"></i></span>'
          : `<button type="button" class="history-delete" title="删除本地草稿" aria-label="删除 ${escapeHtml(project.title || "未命名图文")}">
              <i data-lucide="trash-2"></i>
            </button>`
      }
    `;
    item.querySelector(".history-open").addEventListener("click", () => openProject(project.id));
    item.querySelector(".history-delete")?.addEventListener("click", () => deleteProject(project.id));
    els.projectHistory.append(item);
  }
  if (window.lucide) window.lucide.createIcons();
}

function setHistoryFilter(filter) {
  state.historyFilter = ["all", "cards", "article"].includes(filter) ? filter : "all";
  updateProjectHistory();
}

function historyEnabled() {
  return !document.body.classList.contains("history-disabled");
}

function setHistoryOpen(open, { userInitiated = false } = {}) {
  if (!els.historySidebar) return;
  if (open && !historyEnabled()) return;
  // 窄窗口优先保留编辑空间，只有用户主动打开时才展开草稿列表。
  if (open && !userInitiated && window.matchMedia(COMPACT_WORKSPACE_QUERY).matches) open = false;
  const returnFocus = !open && els.historySidebar.contains(document.activeElement);
  els.historySidebar.classList.toggle("open", open);
  els.historySidebar.inert = !open;
  els.historySidebar.setAttribute("aria-hidden", String(!open));
  if (returnFocus) els.historyToggle?.focus({ preventScroll: true });
  els.workspace?.classList.toggle("history-open", open);
  els.historyToggle?.setAttribute("aria-label", open ? "收起本地草稿" : "打开本地草稿");
  els.historyToggle?.setAttribute("title", open ? "收起本地草稿" : "打开本地草稿");
  els.historyToggle?.setAttribute("aria-expanded", String(open));
}

function toggleHistory() {
  setHistoryOpen(!els.historySidebar?.classList.contains("open"), { userInitiated: true });
}

async function openProject(projectId) {
  if (!projectId || projectId === state.currentProjectId) return;
  if (saveState() === false) return;
  const project = findHistoryProject(projectId);
  if (!project) return;
  // 后台预载可能还没轮到这个项目：打开前把缺的云端素材补齐（幂等，已就绪时立即返回）
  if (cloudIsReady() && !isBuiltInProject(project)) {
    await hydrateCloudProjectOnce(project).catch(() => undefined);
  }
  state.currentProjectId = project.id;
  applyForm(project.data);
  syncGuideReadOnlyMode();
  if (isBuiltInProject(project)) saveProjectStore();
  resetTextHistory();
  updateProjectHistory();
  await render();
  els.status.textContent = isBuiltInProject(project) ? `已打开内置说明书：${project.title}` : `已打开：${project.title || "未命名图文"}`;
}

async function deleteProject(projectId) {
  if (isBuiltInProjectId(projectId)) {
    els.status.textContent = "内置说明书不可删除";
    return;
  }
  const project = state.projects.find((item) => item.id === projectId);
  if (!project) return;
  const liveKeys = Object.entries(project.data?.images || {})
    .filter(([, image]) => image?.kind === "live")
    .map(([id, image]) => String(image.videoKey || id));
  await Promise.all(
    liveKeys.map(async (key) => {
      const cached = liveMediaFiles.get(key);
      if (cached?.url) URL.revokeObjectURL(cached.url);
      liveMediaFiles.delete(key);
      try {
        await deleteLiveMediaBlob(key);
      } catch {
        // The project can still be deleted when browser media cleanup is unavailable.
      }
    }),
  );
  const deletingCurrent = project.id === state.currentProjectId;
  state.projects = state.projects.filter((item) => item.id !== project.id);

  if (!state.projects.length) {
    const guideProject = findHistoryProject(GUIDE_CARDS_PROJECT_ID);
    state.currentProjectId = GUIDE_CARDS_PROJECT_ID;
    applyForm(guideProject?.data || defaultFormState());
    syncGuideReadOnlyMode();
    resetTextHistory();
    saveProjectStore();
    updateProjectHistory();
    await render();
    els.status.textContent = "已删除全部草稿，已回到图文卡片说明书";
    return;
  }

  if (deletingCurrent) {
    const nextProject = state.projects[0];
    state.currentProjectId = nextProject.id;
    applyForm(nextProject.data);
    syncGuideReadOnlyMode();
    resetTextHistory();
    saveProjectStore();
    updateProjectHistory();
    await render();
    els.status.textContent = `已删除并打开：${nextProject.title || "未命名图文"}`;
    return;
  }

  saveProjectStore();
  updateProjectHistory();
  els.status.textContent = `已删除：${project.title || "未命名图文"}`;
}

async function createNewProject() {
  if (saveState() === false) return;
  if (state.projects.length >= MAX_PROJECTS) {
    setHistoryOpen(true);
    els.status.textContent = `本地草稿已达 ${MAX_PROJECTS} 篇，请先下载原稿并整理旧稿，再新建。`;
    return;
  }
  const project = createProject(blankFormState());
  state.projects = [project, ...state.projects.filter((item) => item.id !== project.id)];
  state.currentProjectId = project.id;
  applyForm(project.data);
  syncGuideReadOnlyMode();
  resetTextHistory();
  updateProjectHistory();
  await render();
  els.status.textContent = "已新建图文，上一条已保存在左侧本地草稿。";
}

let guestGuideResumeAfterAccount = false;
const FIRST_RUN_ONBOARDING_STEPS = [
  {
    target: ".reference-author",
    panel: "settings",
    placement: "left",
    title: "先设置个人信息",
    body: "默认以游客身份使用，无需注册。在这里上传头像、填写昵称和账号信息，并选择是否每页显示头像。",
  },
  {
    target: ".reference-typography",
    panel: "settings",
    placement: "left",
    title: "调整文字与卡片样式",
    body: "在这里调整字号和行距。下方还能设置主题底色、字体、文字色和强调色，右侧预览会同步更新。",
  },
  {
    target: "#contentInput",
    fallbackTarget: "#pages",
    placement: "right",
    title: "在编辑区整理正文",
    body: () => document.body.dataset.creationMode === "immersive"
      ? "沉浸写作直接在卡片上修改正文。上方保留完整工具栏，可以设置标题、加粗、插入图片和实况，也可以导入已有文稿。"
      : "在左侧输入或粘贴 Markdown 正文。上方工具栏可以设置标题、加粗、插入图片和实况，也可以导入已有文稿。",
  },
  {
    target: "#pages",
    placement: "left",
    title: "在预览区查看排版",
    body: "正文会实时生成排版效果，内容变长后自动续页。文字、图片、拼图和实况一起排好；画布底部的缩放滑条只改变预览大小。",
  },
  {
    target: "#appModeSwitch",
    title: "选择文章排版",
    body: "“图文卡片”将内容排成多张 3:4 图片；“公众号长文”排成适合阅读的长文，并支持复制公众号格式。两种排版共用同一份正文。",
  },
  {
    target: "#referenceWritingTrigger",
    title: "选择创作方式",
    body: "“经典模式”在左侧写 Markdown、右侧预览；“沉浸写作”直接在卡片上修改，写满自动续页。创作方式决定在哪里写，与文章排版独立选择。",
  },
  {
    target: "#downloadMenu > summary",
    title: "完成后，从这里下载",
    body: "单张普通卡片直接下载图片，多张或多个文件才打包。下载时可以重命名，也能保存可编辑原稿，下次导入后继续写。",
  },
  {
    target: "#obsidianImportMenu > summary",
    title: "更多功能：Obsidian 双向同步",
    body: "从这里连接自己的 Obsidian 笔记库。导入笔记时读取图片，写完后同步修改；无法直写时可下载原稿 ZIP。暂不连接也能正常创作。",
  },
];

const WHATS_NEW_ONBOARDING_STEPS = [
  {
    target: "#accountBtn",
    title: "账户同步",
    body: () => cloudState.user
      ? "你已经登录。头像和昵称会跟着账号同步；请下载 ZIP 保留原稿，以后可从左上角导入。"
      : "登录后可同步头像和昵称。需要保留原稿时，请下载 ZIP；以后可重新导入编辑。",
    actionLabel: () => cloudState.user ? "查看账号资料" : "登录 / 注册",
    action: () => {
      if (cloudState.user) {
        openAccountMenu();
        return;
      }
      finishOnboarding({ remember: false });
      openAccountModal();
    },
  },
  {
    target: "#livePhotoToolbarBtn",
    title: "实况图片",
    body: "从这里选择视频、裁剪画面并插入图文。导出时会自动识别实况页，单张和批量都按对应格式处理。",
  },
  {
    target: ".preview-image-box",
    fallbackTarget: "#previewPanel",
    title: "拖动图片调整位置",
    body: "直接按住右侧预览中的图片，拖到蓝色落点线后松手。图片会移动到对应段落，左侧 Markdown 顺序也会同步更新。",
  },
  {
    target: "#obsidianImportMenu",
    title: "连接 Obsidian",
    body: "连接仓库后，可以读取笔记里的图片并同步修改后的 Markdown。暂不连接也不会影响普通编辑。",
  },
];

function onboardingSteps() {
  return onboardingMode === "whats-new" ? WHATS_NEW_ONBOARDING_STEPS : FIRST_RUN_ONBOARDING_STEPS;
}

function onboardingIsOpen() {
  return Boolean(els.onboardingTour && !els.onboardingTour.classList.contains("hidden"));
}

function onboardingShouldStart() {
  try {
    return firstRunTourIsForced() || (!state.projects.length && localStorage.getItem(ONBOARDING_STORAGE_KEY) !== "completed");
  } catch {
    return !state.projects.length;
  }
}

// Resolve the visible control after the reference layout moves controls.
// A collapsed popover is present in the DOM but must never become a 0x0 anchor.
function onboardingTarget(step) {
  for (const selector of [step?.target, step?.fallbackTarget].filter(Boolean)) {
    const node = document.querySelector(selector);
    if (!node) continue;
    const box = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    if (box.width > 1 && box.height > 1 && style.visibility !== "hidden" && style.opacity !== "0") return node;
  }
  return null;
}

let onboardingPreviousStylesOpen = null;
function positionOnboardingStep() {
  if (!onboardingIsOpen()) return;
  const step = onboardingSteps()[onboardingStepIndex];
  if (document.body.classList.contains("reference-workspace")) {
    document.body.classList.toggle("reference-styles-open", step?.panel === "settings");
  }
  const target = onboardingTarget(step);
  const tooltip = els.onboardingTooltip;
  const arrow = tooltip.querySelector(".onboarding-arrow");
  const viewport = window.visualViewport;
  const vx = viewport?.offsetLeft || 0, vy = viewport?.offsetTop || 0;
  const width = viewport?.width || innerWidth, height = viewport?.height || innerHeight;
  const margin = 16, gap = 18;
  if (!target) {
    els.onboardingFocus.hidden = true;
    if (arrow) arrow.hidden = true;
    const box = tooltip.getBoundingClientRect();
    tooltip.style.left = `${vx + Math.max(margin, (width - box.width) / 2)}px`;
    tooltip.style.top = `${vy + Math.max(margin, (height - box.height) / 2)}px`;
    return;
  }
  let box = target.getBoundingClientRect();
  if (box.bottom <= vy + 4 || box.top >= vy + height - 4 || box.right <= vx + 4 || box.left >= vx + width - 4) {
    target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    box = target.getBoundingClientRect();
  }
  // Spotlight only the visible portion of a scrollable editor or canvas.
  const rect = { left: Math.max(vx + 4, box.left), top: Math.max(vy + 4, box.top), right: Math.min(vx + width - 4, box.right), bottom: Math.min(vy + height - 4, box.bottom) };
  for (let parent = target.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent), clip = parent.getBoundingClientRect();
    if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) { rect.left = Math.max(rect.left, clip.left); rect.right = Math.min(rect.right, clip.right); }
    if (/(auto|scroll|hidden|clip)/.test(style.overflowY)) { rect.top = Math.max(rect.top, clip.top); rect.bottom = Math.min(rect.bottom, clip.bottom); }
  }
  rect.width = Math.max(0, rect.right - rect.left); rect.height = Math.max(0, rect.bottom - rect.top);
  els.onboardingFocus.hidden = rect.width < 1 || rect.height < 1;
  const padding = 7;
  const leftEdge = Math.max(vx + 4, rect.left - padding), topEdge = Math.max(vy + 4, rect.top - padding);
  els.onboardingFocus.style.left = `${leftEdge}px`;
  els.onboardingFocus.style.top = `${topEdge}px`;
  els.onboardingFocus.style.width = `${Math.max(0, Math.min(vx + width - 4, rect.right + padding) - leftEdge)}px`;
  els.onboardingFocus.style.height = `${Math.max(0, Math.min(vy + height - 4, rect.bottom + padding) - topEdge)}px`;

  const tip = tooltip.getBoundingClientRect();
  const x = clamp(rect.left + rect.width / 2 - tip.width / 2, vx + margin, Math.max(vx + margin, vx + width - tip.width - margin));
  const y = clamp(rect.top + rect.height / 2 - tip.height / 2, vy + margin, Math.max(vy + margin, vy + height - tip.height - margin));
  const candidates = {
    bottom: { left: x, top: rect.bottom + gap },
    top: { left: x, top: rect.top - tip.height - gap },
    left: { left: rect.left - tip.width - gap, top: y },
    right: { left: rect.right + gap, top: y },
  };
  const order = [...new Set([step.placement, "bottom", "top", "right", "left"].filter(Boolean))];
  const fits = ({left, top}) => left >= vx + margin && top >= vy + margin && left + tip.width <= vx + width - margin && top + tip.height <= vy + height - margin;
  const placement = order.find(side => fits(candidates[side])) || (height - rect.bottom + vy >= rect.top - vy ? "bottom" : "top");
  const candidate = candidates[placement];
  const left = clamp(candidate.left, vx + margin, Math.max(vx + margin, vx + width - tip.width - margin));
  const top = clamp(candidate.top, vy + margin, Math.max(vy + margin, vy + height - tip.height - margin));
  tooltip.dataset.placement = placement;
  tooltip.style.left = `${left}px`; tooltip.style.top = `${top}px`;
  if (arrow) {
    arrow.hidden = els.onboardingFocus.hidden;
    const vertical = placement === "left" || placement === "right";
    arrow.style.left = vertical ? "" : `${clamp(rect.left + rect.width / 2 - left - 6, 18, tip.width - 30)}px`;
    arrow.style.top = vertical ? `${clamp(rect.top + rect.height / 2 - top - 6, 18, tip.height - 30)}px` : "";
  }
}

function showOnboardingStep(index) {
  const steps = onboardingSteps();
  onboardingStepIndex = clamp(index, 0, steps.length - 1);
  const step = steps[onboardingStepIndex];
  if (onboardingPreviousStylesOpen === null) onboardingPreviousStylesOpen = document.body.classList.contains("reference-styles-open");
  closeAccountMenu();
  document.body.classList.toggle("onboarding-account-step", onboardingMode === "whats-new" && step.target === "#accountBtn");
  els.onboardingTitle.textContent = step.title;
  els.onboardingBody.textContent = typeof step.body === "function" ? step.body() : step.body;
  els.onboardingProgress.textContent = `${onboardingStepIndex + 1} / ${steps.length}`;
  els.onboardingNext.textContent = onboardingStepIndex === steps.length - 1
    ? onboardingMode === "whats-new" ? "完成" : "开始创作"
    : "下一步";
  if (els.onboardingAction) {
    const actionLabel = typeof step.actionLabel === "function" ? step.actionLabel() : step.actionLabel;
    els.onboardingAction.hidden = !actionLabel;
    els.onboardingAction.textContent = actionLabel || "";
    els.onboardingAction.onclick = actionLabel && step.action ? step.action : null;
  }
  els.onboardingTour.classList.remove("hidden");
  positionOnboardingStep();
  window.requestAnimationFrame(positionOnboardingStep);
}

function finishOnboarding({ remember = true } = {}) {
  els.onboardingTour.classList.add("hidden");
  document.body.classList.remove("onboarding-account-step");
  if (onboardingPreviousStylesOpen !== null) {
    document.body.classList.toggle("reference-styles-open", onboardingPreviousStylesOpen);
    onboardingPreviousStylesOpen = null;
  }
  closeAccountMenu();
  if (els.onboardingAction) {
    els.onboardingAction.hidden = true;
    els.onboardingAction.onclick = null;
  }
  if (!remember) return;
  try {
    if (onboardingMode === "whats-new") {
      storeExperienceVersion(WHATS_NEW_STORAGE_KEY);
      updateFeatureBadges();
    } else {
      localStorage.setItem(ONBOARDING_STORAGE_KEY, "completed");
    }
  } catch {
    // The guide still closes when storage is unavailable.
  }
}

let onboardingExitBusy = false;
async function exitOnboardingToBlank() {
  if (onboardingExitBusy || !onboardingIsOpen()) return;
  if (onboardingMode !== "first-run") { finishOnboarding(); return; }
  onboardingExitBusy = true;
  els.onboardingNext.disabled = true;
  els.onboardingSkip.disabled = true;
  try {
    const previousId = state.currentProjectId;
    finishOnboarding();
    await createNewProject();
    if (state.currentProjectId !== previousId) {
      setHistoryOpen(false);
      els.content.focus({ preventScroll: true });
      els.status.textContent = "已为你新建空白稿，可以开始创作。";
    }
  } finally {
    onboardingExitBusy = false;
    els.onboardingNext.disabled = false;
    els.onboardingSkip.disabled = false;
  }
}

async function advanceOnboarding() {
  const steps = onboardingSteps();
  if (onboardingStepIndex >= steps.length - 1) {
    await exitOnboardingToBlank();
    return;
  }
  showOnboardingStep(onboardingStepIndex + 1);
}

function maybeStartOnboarding() {
  if (!onboardingShouldStart()) return;
  onboardingMode = "first-run";
  showOnboardingStep(0);
}

function startWhatsNewTour() {
  storeExperienceVersion(WELCOME_BACK_STORAGE_KEY);
  els.welcomeBackModal?.classList.add("hidden");
  onboardingMode = "whats-new";
  showOnboardingStep(0);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]);
}

function getTextSnapshot() {
  return {
    value: els.content.value,
    selectionStart: els.content.selectionStart,
    selectionEnd: els.content.selectionEnd,
  };
}

function resetTextHistory() {
  window.clearTimeout(textHistory.timer);
  textHistory.timer = null;
  textHistory.stack = [getTextSnapshot()];
  textHistory.index = 0;
}

function commitTextHistory() {
  if (textHistory.restoring) return;
  window.clearTimeout(textHistory.timer);
  textHistory.timer = null;

  const snapshot = getTextSnapshot();
  const current = textHistory.stack[textHistory.index];
  if (current?.value === snapshot.value) {
    textHistory.stack[textHistory.index] = snapshot;
    return;
  }

  if (textHistory.index < textHistory.stack.length - 1) {
    textHistory.stack = textHistory.stack.slice(0, textHistory.index + 1);
  }

  textHistory.stack.push(snapshot);
  if (textHistory.stack.length > textHistory.max) {
    textHistory.stack.shift();
  } else {
    textHistory.index += 1;
  }
}

function scheduleTextHistoryCommit() {
  if (textHistory.restoring) return;
  window.clearTimeout(textHistory.timer);
  textHistory.timer = window.setTimeout(commitTextHistory, 260);
}

function restoreTextSnapshot(snapshot) {
  textHistory.restoring = true;
  els.content.value = snapshot.value;
  els.content.focus();
  els.content.setSelectionRange(snapshot.selectionStart, snapshot.selectionEnd);
  textHistory.restoring = false;
  requestRender();
}

function undoTextChange() {
  commitTextHistory();
  if (textHistory.index <= 0) return;
  textHistory.index -= 1;
  restoreTextSnapshot(textHistory.stack[textHistory.index]);
}

function redoTextChange() {
  commitTextHistory();
  if (textHistory.index >= textHistory.stack.length - 1) return;
  textHistory.index += 1;
  restoreTextSnapshot(textHistory.stack[textHistory.index]);
}

function handleTextShortcut(event) {
  const key = event.key.toLowerCase();
  const isModifierShortcut = (event.metaKey || event.ctrlKey) && !event.altKey;
  if (!isModifierShortcut) return;

  if (key === "b" && !event.shiftKey) {
    event.preventDefault();
    wrapSelection("bold");
    return;
  }

  if (key === "i" && !event.shiftKey) {
    event.preventDefault();
    wrapSelection("italic");
    return;
  }

  const isUndoKey = key === "z";
  if (!isUndoKey) return;
  event.preventDefault();
  if (event.shiftKey) {
    redoTextChange();
  } else {
    undoTextChange();
  }
}

function insertAtSelection(textarea, value, selectOffset = null) {
  return insertAtRange(textarea, value, textarea.selectionStart, textarea.selectionEnd, selectOffset);
}

function insertAtRange(textarea, value, start, end = start, selectOffset = null) {
  commitTextHistory();
  // 点工具栏按钮时编辑框已经失焦，这里再 focus() 会让浏览器把滚动条甩到末尾，
  // 所以和加粗那条路径一样，先记下视口再还原。
  const viewport = captureTextareaViewport(textarea);
  const current = textarea.value;
  const safeStart = clamp(Number(start) || 0, 0, current.length);
  const safeEnd = clamp(Number(end) || safeStart, safeStart, current.length);
  textarea.value = `${current.slice(0, safeStart)}${value}${current.slice(safeEnd)}`;
  const cursor = selectOffset === null ? safeStart + value.length : safeStart + selectOffset;
  restoreTextareaSelection(textarea, cursor, cursor, viewport);
  commitTextHistory();
  requestRender();
  return cursor;
}

function normalizeTextRemovalRanges(ranges) {
  const sorted = ranges
    .filter((range) => range.end > range.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const merged = [];
  for (const range of sorted) {
    const previous = merged[merged.length - 1];
    if (previous && range.start <= previous.end) {
      previous.end = Math.max(previous.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

function removeTextRanges(value, ranges) {
  let nextValue = value;
  for (const range of [...ranges].sort((a, b) => b.start - a.start)) {
    nextValue = `${nextValue.slice(0, range.start)}${nextValue.slice(range.end)}`;
  }
  return nextValue;
}

function mapPositionAfterTextRemovals(position, ranges) {
  let removed = 0;
  for (const range of ranges) {
    if (position <= range.start) break;
    removed += Math.min(position, range.end) - range.start;
    if (position <= range.end) break;
  }
  return position - removed;
}

// 一组够日常写作用的常用表情；不做搜索和分类，点一下就插到光标处。
const BASIC_EMOJI = [
  "😀", "😄", "😊", "🙂", "😉", "😍", "🤩", "😘", "😜", "🤔",
  "😅", "😂", "🥹", "😭", "😳", "😱", "😤", "🙃", "😏", "🥰",
  "👍", "👎", "👏", "🙌", "🙏", "💪", "👀", "🤝", "✌️", "🫶",
  "❤️", "💔", "✨", "⭐", "🌟", "🔥", "💡", "⚡", "🎉", "🎁",
  "🏆", "🥇", "✅", "❌", "⚠️", "❗", "❓", "💯", "🚀", "📌",
  "🔗", "📝", "📖", "📊", "📈", "📉", "⏰", "🔍", "🔔", "💬",
  "🍀", "🌸", "🌈", "☀️", "🌙", "☕", "🍰", "🎵", "🐶", "🐱",
];

// 微信自带表情是图片，复制出来只剩 [微笑] 这种占位文字，图片根本没进剪贴板。
// 这里按名字换成最接近的 Unicode 表情；微信原创、没有对应字符的一律不动。
const WECHAT_EMOTICONS = {
  微笑: "😊", 撇嘴: "😒", 色: "😍", 发呆: "😳", 得意: "😎", 流泪: "😢", 害羞: "☺️",
  闭嘴: "🤐", 睡: "😴", 大哭: "😭", 尴尬: "😅", 发怒: "😠", 调皮: "😜", 呲牙: "😁",
  惊讶: "😮", 难过: "🙁", 囧: "😖", 抓狂: "😫", 吐: "🤮", 偷笑: "🤭", 愉快: "😄",
  白眼: "🙄", 翻白眼: "🙄", 傲慢: "😤", 困: "😪", 惊恐: "😱", 憨笑: "😀", 悠闲: "😌",
  咒骂: "🤬", 疑问: "😕", 嘘: "🤫", 晕: "😵", 衰: "😩", 骷髅: "💀", 敲打: "🔨",
  再见: "👋", 擦汗: "😓", 鼓掌: "👏", 坏笑: "😏", 右哼哼: "😤", 左哼哼: "😤",
  鄙视: "😒", 委屈: "🥺", 快哭了: "😢", 阴险: "😏", 亲亲: "😘", 可怜: "🥺",
  笑脸: "😄", 生病: "🤒", 破涕为笑: "🥲", 吐舌: "😝", 脸红: "😊", 恐惧: "😨",
  失望: "😞", 无语: "😑", 嘿哈: "😆", 捂脸: "🤦", 奸笑: "😏", 机智: "🤓",
  皱眉: "😟", 耶: "✌️", 吃瓜: "🍉", 加油: "💪", 汗: "😰", 天啊: "😱", 社会社会: "😎",
  旺柴: "🐶", 好的: "👌", 打脸: "😣", 哇: "😲", 让我看看: "👀", 叹气: "😮‍💨",
  苦涩: "😖", 裂开: "😵", 嘴唇: "💋", 爱心: "❤️", 心碎: "💔", 拥抱: "🤗",
  强: "👍", 弱: "👎", 差劲: "👎", 握手: "🤝", 胜利: "✌️", 抱拳: "🙏", 合十: "🙏",
  勾引: "👈", 拳头: "✊", OK: "👌", 菜刀: "🔪", 西瓜: "🍉", 啤酒: "🍺", 咖啡: "☕",
  猪头: "🐷", 玫瑰: "🌹", 凋谢: "🥀", 蛋糕: "🎂", 炸弹: "💣", 便便: "💩",
  月亮: "🌙", 太阳: "☀️", 礼物: "🎁", 红包: "🧧", 發: "💰", 福: "🧧",
  烟花: "🎆", 爆竹: "🧨", 庆祝: "🎉", 转圈: "💫", 发抖: "🥶", 怄火: "😡",
  磕头: "🙇", 投降: "🏳️", 激动: "🤩", 献吻: "😘", 爱你: "❤️", 跳跳: "🤸",
  鸡: "🐔", 象: "🐘", 恭喜发财: "🤑", 皮卡: "⚡",
};

function convertWechatEmoticons(text) {
  let converted = 0;
  const unknown = new Set();
  // 半角和全角方括号都收；排除 [[image:…]] 引用（含冒号）和 Markdown 链接（右括号后跟左圆括号）
  const next = String(text || "").replace(/[\[［]([^\[\]［］\n:]{1,8})[\]］](?!\()/g, (whole, rawName) => {
    const name = rawName.trim();
    const emoji = WECHAT_EMOTICONS[name];
    if (emoji) {
      converted += 1;
      return emoji;
    }
    // 只把「短且含中文」的当成可能的表情名记下来，避免把 [TODO]、a[0] 也算进去
    if (/[\u4e00-\u9fa5]/.test(name) && name.length <= 6) unknown.add(name);
    return whole;
  });
  return { text: next, converted, unknown: [...unknown] };
}

function buildEmojiGrid() {
  if (!els.emojiGrid || els.emojiGrid.childElementCount) return;
  for (const emoji of BASIC_EMOJI) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "emoji-button";
    button.textContent = emoji;
    button.title = `插入 ${emoji}`;
    button.setAttribute("aria-label", `插入表情 ${emoji}`);
    button.addEventListener("click", () => insertEmoji(emoji));
    els.emojiGrid.append(button);
  }
}

function insertEmoji(emoji) {
  // 面板打开时编辑框已失焦，selectionStart 仍停在用户上次的位置。
  const cursor = els.content.selectionStart ?? els.content.value.length;
  insertAtRange(els.content, emoji, cursor, els.content.selectionEnd ?? cursor);
  if (els.emojiMenu) els.emojiMenu.open = false;
  els.status.textContent = `已插入 ${emoji}`;
}

// 复制模式：把正文转成纯文本——去掉图片、星号、颜色/背景/下划线标记
// 和标题、引用前缀，适合粘贴到不认 Markdown 的正文区。
function plainTextForCopy(content) {
  let text = String(content || "").replace(/\r\n/g, "\n");

  // 整行图片（含拼图与 Obsidian / Markdown 图片语法）
  text = text
    .split("\n")
    .filter((line) => {
      const trimmed = line.trim();
      if (!trimmed) return true;
      if (/^\[\[image:[\w-]+(?:\|[\w-]+){0,2}\]\]$/.test(trimmed)) return false;
      return !isMarkdownImageBlock(trimmed);
    })
    .join("\n");

  // 行内图片引用
  text = text.replace(/\[\[image:[\w-]+(?:\|[\w-]+){0,2}\]\]/g, "");

  // 颜色 / 背景 / 下划线标记：保留内文，循环剥掉嵌套
  let previous;
  do {
    previous = text;
    text = text.replace(/\{\{(?:color|bg|underline):[^|{}]*\|([\s\S]*?)\}\}/g, "$1");
  } while (text !== previous);

  // 加粗 / 斜体星号
  do {
    previous = text;
    text = text.replace(/\*{1,3}([^*\n]+)\*{1,3}/g, "$1");
  } while (text !== previous);

  // 标题与引用前缀
  text = text.replace(/^(\s*)#{1,6}\s+/gm, "$1").replace(/^(\s*)>\s?/gm, "$1");

  // 与预览共用行内解析，去掉 Obsidian 的 span 包装，保留正文与代码示例。
  text = parseInline(text).map((token) => token.text || "").join("");

  // 删图片行留下的连续空行收敛为一个空行
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

async function copyPlainTextToClipboard() {
  const text = plainTextForCopy(els.content.value);
  if (!text) {
    els.status.textContent = "正文还是空的，没有可复制的内容";
    return;
  }
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const helper = document.createElement("textarea");
    helper.value = text;
    helper.style.position = "fixed";
    helper.style.opacity = "0";
    document.body.append(helper);
    helper.select();
    copied = document.execCommand("copy");
    helper.remove();
  }
  els.status.textContent = copied
    ? "已复制全文纯文本（图片与格式已去除）"
    : "复制失败，请手动全选复制";
}

// 跨行选区的加粗/斜体：星号对不能跨行生效（解析按行进行），
// 所以逐行分别包裹或取消，块前缀（标题/引用/列表）留在标记外面。
function toggleMultilineInlineStyle(kind) {
  const textarea = els.content;
  const viewport = captureTextareaViewport(textarea);
  const value = textarea.value;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const delimiter = kind === "bold" ? "**" : "*";
  const label = kind === "bold" ? "加粗" : "斜体";

  const parts = value.slice(start, end).split("\n").map((line) => {
    const match = line.match(/^(\s*)((?:#{1,6}\s+)|(?:>\s+)|(?:[-*+]\s+)|(?:\d+[.)]\s+))?([\s\S]*)$/);
    const lead = (match[1] || "") + (match[2] || "");
    const body = match[3] || "";
    const skip = !body.trim() || isMarkdownImageBlock(body.trim()) || body.trimStart().startsWith("|");
    if (skip) return { line, skip: true };
    const open = body.match(/^\*+/)?.[0].length || 0;
    const close = body.match(/\*+$/)?.[0].length || 0;
    const runCount = body.replace(/\*/g, "").trim() ? Math.min(open, close) : 0;
    const wrapped = kind === "bold" ? runCount >= 2 : runCount % 2 === 1;
    return { line, skip: false, lead, body, runCount, wrapped };
  });

  const formattable = parts.filter((part) => !part.skip);
  if (!formattable.length) return false;
  const removing = formattable.every((part) => part.wrapped);

  const nextLines = parts.map((part) => {
    if (part.skip) return part.line;
    if (removing) {
      const removeCount = kind === "bold"
        ? part.runCount >= 4
          ? part.runCount - (part.runCount % 2)
          : 2
        : 1;
      return part.lead + part.body.slice(removeCount, part.body.length - removeCount);
    }
    if (part.wrapped) return part.line;
    return `${part.lead}${delimiter}${part.body}${delimiter}`;
  });

  const next = nextLines.join("\n");
  commitTextHistory();
  textarea.value = `${value.slice(0, start)}${next}${value.slice(end)}`;
  restoreTextareaSelection(textarea, start, start + next.length, viewport);
  commitTextHistory();
  requestRender();
  els.status.textContent = removing ? `已取消${label}` : `已按行应用${label}`;
  return true;
}

function toggleMarkdownInlineStyle(kind) {
  const textarea = els.content;
  const viewport = captureTextareaViewport(textarea);
  const value = textarea.value;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const delimiter = kind === "bold" ? "**" : "*";
  const label = kind === "bold" ? "加粗" : "斜体";

  if (start !== end && value.slice(start, end).includes("\n")) {
    return toggleMultilineInlineStyle(kind);
  }

  if (start === end) {
    const placeholder = "文字";
    const nextValue = `${value.slice(0, start)}${delimiter}${placeholder}${delimiter}${value.slice(end)}`;
    commitTextHistory();
    textarea.value = nextValue;
    restoreTextareaSelection(textarea, start + delimiter.length, start + delimiter.length + placeholder.length, viewport);
    commitTextHistory();
    requestRender();
    els.status.textContent = `已应用${label}`;
    return true;
  }

  const wrappers = collectInlineFormattingWrappers(value, start, end);
  const activeStarRuns = wrappers.starRuns.filter((run) => (
    kind === "bold" ? run.count >= 2 : run.count % 2 === 1
  ));

  if (activeStarRuns.length) {
    const removals = normalizeTextRemovalRanges(activeStarRuns.flatMap((run) => {
      // 旧版本连续按加粗会产生 ****文字****。关闭加粗时一并移除
      // 所有成对的粗体星号；若还有单个星号，则保留为斜体。
      const removeCount = kind === "bold"
        ? run.count >= 4
          ? run.count - (run.count % 2)
          : 2
        : 1;
      return [
        { start: run.open, end: run.open + removeCount },
        { start: run.close, end: run.close + removeCount },
      ];
    }));
    const nextValue = removeTextRanges(value, removals);
    const selectFrom = mapPositionAfterTextRemovals(wrappers.visible.start, removals);
    const selectTo = mapPositionAfterTextRemovals(wrappers.visible.end, removals);
    commitTextHistory();
    textarea.value = nextValue;
    restoreTextareaSelection(textarea, selectFrom, selectTo, viewport);
    commitTextHistory();
    requestRender();
    els.status.textContent = `已取消${label}`;
    return true;
  }

  const selected = value.slice(start, end);
  const nextValue = `${value.slice(0, start)}${delimiter}${selected}${delimiter}${value.slice(end)}`;
  const wrappedStart = start + delimiter.length;
  const visible = unwrapInlineStyleBounds(nextValue, wrappedStart, wrappedStart + selected.length);
  commitTextHistory();
  textarea.value = nextValue;
  restoreTextareaSelection(textarea, visible.start, visible.end, viewport);
  commitTextHistory();
  requestRender();
  els.status.textContent = `已应用${label}`;
  return true;
}

function wrapSelection(kind) {
  if (kind === "underline-none") {
    removeUnderlineFromSelection();
    return;
  }
  if (kind === "underline-solid" || kind === "underline-dashed") {
    applyUnderlineToSelection(kind === "underline-dashed" ? "dashed" : "solid");
    return;
  }
  if (kind === "h1" || kind === "h2" || kind === "quote") {
    applyBlockStyleToSelection(kind);
    return;
  }
  if (kind === "bold" || kind === "italic") toggleMarkdownInlineStyle(kind);
}

function captureTextareaViewport(textarea) {
  return {
    scrollTop: textarea.scrollTop,
    scrollLeft: textarea.scrollLeft,
    windowX: window.scrollX,
    windowY: window.scrollY,
  };
}

function restoreTextareaSelection(textarea, start, end, viewport) {
  const restore = () => {
    textarea.scrollTop = viewport.scrollTop;
    textarea.scrollLeft = viewport.scrollLeft;
    window.scrollTo(viewport.windowX, viewport.windowY);
  };
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(start, end);
  restore();
  requestAnimationFrame(restore);
}

function applyBlockStyleToSelection(kind) {
  const prefix = kind === "h1" ? "# " : kind === "h2" ? "## " : "> ";
  const label = kind === "h1" ? "标题 1" : kind === "h2" ? "标题 2" : "引用";
  const textarea = els.content;
  const viewport = captureTextareaViewport(textarea);
  const value = textarea.value;
  const selectionStart = textarea.selectionStart;
  const selectionEnd = textarea.selectionEnd;
  const lineStart = value.lastIndexOf("\n", Math.max(0, selectionStart - 1)) + 1;
  const endsAtNextLine = selectionEnd > selectionStart && value[selectionEnd - 1] === "\n";
  const effectiveEnd = endsAtNextLine ? selectionEnd - 1 : selectionEnd;
  const nextLineBreak = value.indexOf("\n", effectiveEnd);
  const lineEnd = nextLineBreak === -1 ? value.length : nextLineBreak;
  const block = value.slice(lineStart, lineEnd);
  const edits = [];
  let offset = 0;

  const transformed = block.split("\n").map((line) => {
    const indent = line.match(/^\s*/)?.[0] || "";
    const afterIndent = line.slice(indent.length);
    const marker = afterIndent.match(/^(?:#{1,6}|>)\s+/)?.[0] || "";
    const content = afterIndent.slice(marker.length);
    const isActiveEmptyLine = selectionStart === selectionEnd
      && selectionStart >= lineStart + offset
      && selectionStart <= lineStart + offset + line.length;
    const replacement = content.length || isActiveEmptyLine ? prefix : "";
    edits.push({
      start: lineStart + offset + indent.length,
      end: lineStart + offset + indent.length + marker.length,
      replacementLength: replacement.length,
    });
    offset += line.length + 1;
    return `${indent}${replacement}${content}`;
  }).join("\n");

  const mapPosition = (position) => {
    let delta = 0;
    for (const edit of edits) {
      if (position < edit.start) break;
      if (position <= edit.end) return edit.start + delta + edit.replacementLength;
      delta += edit.replacementLength - (edit.end - edit.start);
    }
    return position + delta;
  };

  commitTextHistory();
  textarea.value = `${value.slice(0, lineStart)}${transformed}${value.slice(lineEnd)}`;
  restoreTextareaSelection(textarea, mapPosition(selectionStart), mapPosition(selectionEnd), viewport);
  commitTextHistory();
  requestRender();
  els.status.textContent = `已应用${label}；仍可叠加粗体、斜体、颜色和下划线`;
}

const TEXT_COLOR_PRESETS = ["#ef4444", "#f97316", "#eab308", "#22c55e", "#3b82f6", "#8b5cf6", "#ec4899", "#111827"];
const BG_COLOR_PRESETS = ["#fee2e2", "#ffedd5", "#fef9c3", "#dcfce7", "#dbeafe", "#ede9fe", "#fce7f3", "#f3f4f6"];

function colorPaletteKind(kind) {
  return kind === "color" ? "color" : "bg";
}

function builtInColorsForKind(kind) {
  return colorPaletteKind(kind) === "color" ? TEXT_COLOR_PRESETS : BG_COLOR_PRESETS;
}

function normalizePaletteColor(color) {
  const normalized = String(color || "").trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(normalized) ? normalized : "";
}

function normalizeCustomColorPalette(value) {
  const normalized = { color: [], bg: [] };
  for (const kind of ["color", "bg"]) {
    const seen = new Set();
    const builtIn = new Set(builtInColorsForKind(kind));
    const colors = Array.isArray(value?.[kind]) ? value[kind] : [];
    for (const color of colors) {
      const next = normalizePaletteColor(color);
      if (!next || builtIn.has(next) || seen.has(next)) continue;
      seen.add(next);
      normalized[kind].push(next);
      if (normalized[kind].length >= MAX_SAVED_CUSTOM_COLORS) break;
    }
  }
  return normalized;
}

function loadCustomColorPalette() {
  try {
    const key = scopedStorageKey(CUSTOM_COLOR_PALETTE_STORAGE_KEY);
    const stored = storageForScope().getItem(key);
    const raw = stored || (activeStorageScope === "guest" ? sessionStorage.getItem(key) : null);
    const palette = normalizeCustomColorPalette(raw ? JSON.parse(raw) : null);
    if (!stored && raw) saveCustomColorPalette(palette);
    return palette;
  } catch {
    return { color: [], bg: [] };
  }
}

function saveCustomColorPalette(palette) {
  try {
    storageForScope().setItem(
      scopedStorageKey(CUSTOM_COLOR_PALETTE_STORAGE_KEY),
      JSON.stringify(normalizeCustomColorPalette(palette)),
    );
    return true;
  } catch {
    return false;
  }
}

function rememberCustomColor(kind, color) {
  const paletteKind = colorPaletteKind(kind);
  const normalized = normalizePaletteColor(color);
  if (!normalized || builtInColorsForKind(paletteKind).includes(normalized)) return false;
  const palette = loadCustomColorPalette();
  palette[paletteKind] = [
    normalized,
    ...palette[paletteKind].filter((item) => item !== normalized),
  ].slice(0, MAX_SAVED_CUSTOM_COLORS);
  if (!saveCustomColorPalette(palette)) {
    els.status.textContent = "颜色已选择，但暂时无法保存到本机色板";
    return false;
  }
  buildSelectionSwatches(paletteKind);
  return true;
}

function clearSavedCustomColors(kind) {
  const paletteKind = colorPaletteKind(kind);
  const palette = loadCustomColorPalette();
  if (!palette[paletteKind].length) return;
  palette[paletteKind] = [];
  if (!saveCustomColorPalette(palette)) {
    els.status.textContent = "保存的颜色暂时无法清空";
    return;
  }
  buildSelectionSwatches(paletteKind);
  els.status.textContent = paletteKind === "color" ? "已清空保存的字体颜色" : "已清空保存的背景色";
}

function setCurrentTextColor(color) {
  const normalized = normalizePaletteColor(color) || color;
  els.inlineColor.value = normalized;
  if (els.selectionCustomColor) els.selectionCustomColor.value = normalized;
  document.documentElement.style.setProperty("--brush-color", normalized);
  if (els.selectionColorDot) els.selectionColorDot.style.background = normalized;
}

function setCurrentBgColor(color) {
  const normalized = normalizePaletteColor(color) || color;
  els.inlineBgColor.value = normalized;
  if (els.selectionCustomBg) els.selectionCustomBg.value = normalized;
  document.documentElement.style.setProperty("--text-bg-brush-color", normalized);
  if (els.selectionBgColorDot) els.selectionBgColorDot.style.background = normalized;
}

function findMatchingMarkerClose(value, open) {
  const pipe = value.indexOf("|", open);
  if (pipe === -1) return -1;
  let depth = 0;
  for (let i = pipe + 1; i < value.length; i += 1) {
    if (value.startsWith("{{", i)) {
      depth += 1;
      i += 1;
    } else if (value.startsWith("}}", i)) {
      if (depth === 0) return i + 2;
      depth -= 1;
      i += 1;
    }
  }
  return -1;
}

function flattenMarkerKind(text, marker) {
  const openToken = `{{${marker}:`;
  let out = "";
  let i = 0;
  while (i < text.length) {
    if (text.startsWith(openToken, i)) {
      const close = findMatchingMarkerClose(text, i);
      if (close !== -1) {
        const pipe = text.indexOf("|", i) + 1;
        out += flattenMarkerKind(text.slice(pipe, close - 2), marker);
        i = close;
        continue;
      }
    }
    out += text[i];
    i += 1;
  }
  return out;
}

function countStarsBefore(value, position, limit = 0) {
  let count = 0;
  for (let index = position - 1; index >= limit && value[index] === "*"; index -= 1) count += 1;
  return count;
}

function countStarsAfter(value, position, limit = value.length) {
  let count = 0;
  for (let index = position; index < limit && value[index] === "*"; index += 1) count += 1;
  return count;
}

function starRunAroundBounds(value, start, end) {
  const count = Math.min(countStarsBefore(value, start), countStarsAfter(value, end));
  if (!count) return null;
  return { open: start - count, close: end, count };
}

function findExactInlineMarkerWrapper(value, start, end) {
  const candidates = ["color", "bg", "underline"].map((marker) => {
    const target = findEnclosingMarker(value, start, end, marker);
    if (!target) return null;
    const innerStart = value.indexOf("|", target.open) + 1;
    if (innerStart !== start || target.close - 2 !== end) return null;
    return { ...target, marker };
  }).filter(Boolean);
  return candidates.sort((a, b) => b.open - a.open)[0] || null;
}

function collectInlineFormattingWrappers(value, start, end) {
  const visible = unwrapInlineStyleBounds(value, start, end);
  const starRuns = [];
  let outerStart = visible.start;
  let outerEnd = visible.end;

  // 选区通常只覆盖最里层可见文字。逐层向外穿过 Markdown 星号与
  // 自定义颜色标记，才能判断当前样式究竟已开启还是尚未开启。
  for (let guard = 0; guard < 32; guard += 1) {
    const stars = starRunAroundBounds(value, outerStart, outerEnd);
    if (stars) {
      starRuns.push(stars);
      outerStart = stars.open;
      outerEnd = stars.close + stars.count;
      continue;
    }

    const marker = findExactInlineMarkerWrapper(value, outerStart, outerEnd);
    if (!marker) break;
    outerStart = marker.open;
    outerEnd = marker.close;
  }

  return { visible, starRuns };
}

function unwrapInlineStyleBounds(value, start, end) {
  let innerStart = start;
  let innerEnd = end;

  // 颜色与其他行内格式可以彼此嵌套。重新上色时，选区通常只覆盖最里层
  // 的文字，而不是外层标记本身；逐层剥开完整包住选区的格式，才能识别
  // 这其实是在“换色”，而不是再包一层同类标记。
  while (innerStart < innerEnd) {
    const colorMatch = matchInlineMarker(value, innerStart, "color");
    const bgMatch = colorMatch ? null : matchInlineMarker(value, innerStart, "bg");
    const underlineMatch = colorMatch || bgMatch ? null : matchUnderlineMarker(value, innerStart);
    const inlineMatch = colorMatch || bgMatch || underlineMatch;

    if (inlineMatch && inlineMatch.end === innerEnd) {
      innerStart = inlineMatch.innerStart;
      innerEnd = inlineMatch.innerEnd;
      continue;
    }

    const starCount = Math.min(
      countStarsAfter(value, innerStart, innerEnd),
      countStarsBefore(value, innerEnd, innerStart),
    );
    if (starCount && innerStart + starCount <= innerEnd - starCount) {
      innerStart += starCount;
      innerEnd -= starCount;
      continue;
    }

    break;
  }

  return { start: innerStart, end: innerEnd };
}

function findRecolorableMarker(value, start, end, marker) {
  const openToken = `{{${marker}:`;
  let searchFrom = start;
  let fallback = null;
  let recolor = null;
  while (searchFrom >= 0) {
    const open = value.lastIndexOf(openToken, searchFrom);
    if (open === -1) break;
    searchFrom = open - 1;
    const close = findMatchingMarkerClose(value, open);
    if (close === -1) continue;

    // 保留原有的“直接选中标记”行为；常规划词则必须覆盖该标记的全部
    // 可见文本，避免把只选中的一小段误判为整段换色。
    if (open === start && end <= close) fallback = { open, close };
    if (open > start || close < end) continue;

    const innerStart = value.indexOf("|", open) + 1;
    const visible = unwrapInlineStyleBounds(value, innerStart, close - 2);
    // 继续向外查找，而不是命中最内层就退出：旧版本已经产生的同类嵌套
    // 需要一次换色就被扁平化清理掉。
    if (visible.start === start && visible.end === end) recolor = { open, close };
    else if (close === end || close === end + 2) fallback = { open, close };
  }
  return recolor || fallback;
}

function findEnclosingMarker(value, start, end, marker) {
  const openToken = `{{${marker}:`;
  let searchFrom = start;
  while (searchFrom >= 0) {
    const open = value.lastIndexOf(openToken, searchFrom);
    if (open === -1) return null;
    searchFrom = open - 1;
    const close = findMatchingMarkerClose(value, open);
    if (close === -1) continue;
    const innerStart = value.indexOf("|", open) + 1;
    if (innerStart <= start && end <= close - 2) return { open, close };
  }
  return null;
}

function underlineStyleForMarker(value, marker) {
  if (!marker) return "";
  return value.slice(marker.open).match(/^\{\{underline:(solid|dashed)\|/)?.[1] || "";
}

function applyColorToSelection(kind, color) {
  const textarea = els.content;
  const viewport = captureTextareaViewport(textarea);
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  if (start === end) return false;
  const marker = kind === "color" ? "color" : "bg";
  const markerOpen = `{{${marker}:${color}|`;
  const value = textarea.value;
  const selected = value.slice(start, end);
  commitTextHistory();
  let nextValue;
  let selectFrom;
  let keepSelected = selected;
  const recolor = findRecolorableMarker(value, start, end, marker);
  if (recolor) {
    const innerStart = value.indexOf("|", recolor.open) + 1;
    const inner = flattenMarkerKind(value.slice(innerStart, recolor.close - 2), marker);
    nextValue = `${value.slice(0, recolor.open)}${markerOpen}${inner}}}`.concat(value.slice(recolor.close));
    const nextInnerStart = recolor.open + markerOpen.length;
    const visible = unwrapInlineStyleBounds(nextValue, nextInnerStart, nextInnerStart + inner.length);
    selectFrom = visible.start;
    keepSelected = nextValue.slice(visible.start, visible.end);
  } else {
    nextValue = `${value.slice(0, start)}${markerOpen}${selected}}}`.concat(value.slice(end));
    selectFrom = start + markerOpen.length;
  }
  textarea.value = nextValue;
  restoreTextareaSelection(textarea, selectFrom, selectFrom + keepSelected.length, viewport);
  commitTextHistory();
  requestRender();
  els.status.textContent = kind === "color" ? `已应用字体颜色 ${color}` : `已应用背景色 ${color}`;
  return true;
}

function removeColorFromSelection(kind) {
  const textarea = els.content;
  const viewport = captureTextareaViewport(textarea);
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const marker = colorPaletteKind(kind);
  const label = marker === "color" ? "字体颜色" : "背景色";
  if (start === end) {
    els.status.textContent = `请先选中要清除${label}的文字`;
    return false;
  }

  const value = textarea.value;
  const target = findRecolorableMarker(value, start, end, marker)
    || findEnclosingMarker(value, start, end, marker);
  if (!target) {
    els.status.textContent = `选中内容没有${label}`;
    return false;
  }

  const innerStart = value.indexOf("|", target.open) + 1;
  const inner = flattenMarkerKind(value.slice(innerStart, target.close - 2), marker);
  const nextValue = `${value.slice(0, target.open)}${inner}${value.slice(target.close)}`;
  const visible = unwrapInlineStyleBounds(nextValue, target.open, target.open + inner.length);
  commitTextHistory();
  textarea.value = nextValue;
  restoreTextareaSelection(textarea, visible.start, visible.end, viewport);
  commitTextHistory();
  requestRender();
  els.status.textContent = `已清除${label}`;
  return true;
}

function applyUnderlineToSelection(style) {
  const underlineStyle = style === "dashed" ? "dashed" : "solid";
  const textarea = els.content;
  const viewport = captureTextareaViewport(textarea);
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const value = textarea.value;
  const selected = value.slice(start, end) || "文字";
  const markerOpen = `{{underline:${underlineStyle}|`;
  const existing = start === end
    ? null
    : findRecolorableMarker(value, start, end, "underline")
      || findEnclosingMarker(value, start, end, "underline");
  if (existing && underlineStyleForMarker(value, existing) === underlineStyle) {
    return removeUnderlineFromSelection(existing, viewport);
  }
  commitTextHistory();
  let nextValue;
  let selectFrom;
  let keepSelected = selected;
  const rewrite = start === end ? null : findRecolorableMarker(value, start, end, "underline");
  if (rewrite) {
    const innerStart = value.indexOf("|", rewrite.open) + 1;
    const inner = flattenMarkerKind(value.slice(innerStart, rewrite.close - 2), "underline");
    nextValue = `${value.slice(0, rewrite.open)}${markerOpen}${inner}}}`.concat(value.slice(rewrite.close));
    const nextInnerStart = rewrite.open + markerOpen.length;
    const visible = unwrapInlineStyleBounds(nextValue, nextInnerStart, nextInnerStart + inner.length);
    selectFrom = visible.start;
    keepSelected = nextValue.slice(visible.start, visible.end);
  } else {
    nextValue = `${value.slice(0, start)}${markerOpen}${selected}}}`.concat(value.slice(end));
    selectFrom = start + markerOpen.length;
  }
  textarea.value = nextValue;
  restoreTextareaSelection(textarea, selectFrom, selectFrom + keepSelected.length, viewport);
  commitTextHistory();
  requestRender();
  els.status.textContent = `已应用${underlineStyle === "dashed" ? "虚线" : "实线"}下划线`;
  return true;
}

function removeUnderlineFromSelection(target = null, capturedViewport = null) {
  const textarea = els.content;
  const viewport = capturedViewport || captureTextareaViewport(textarea);
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  if (start === end) {
    els.status.textContent = "请先选中要取消下划线的文字";
    return false;
  }
  const value = textarea.value;
  const underline = target
    || findRecolorableMarker(value, start, end, "underline")
    || findEnclosingMarker(value, start, end, "underline");
  if (!underline) {
    els.status.textContent = "选中内容没有下划线";
    return false;
  }

  const innerStart = value.indexOf("|", underline.open) + 1;
  const inner = flattenMarkerKind(value.slice(innerStart, underline.close - 2), "underline");
  const nextValue = `${value.slice(0, underline.open)}${inner}${value.slice(underline.close)}`;
  const visible = unwrapInlineStyleBounds(nextValue, underline.open, underline.open + inner.length);
  commitTextHistory();
  textarea.value = nextValue;
  restoreTextareaSelection(textarea, visible.start, visible.end, viewport);
  commitTextHistory();
  requestRender();
  els.status.textContent = "已取消下划线";
  return true;
}

function customColorIsAvailable(kind, color) {
  const paletteKind = colorPaletteKind(kind);
  const normalized = normalizePaletteColor(color);
  if (!normalized) return false;
  return builtInColorsForKind(paletteKind).includes(normalized)
    || loadCustomColorPalette()[paletteKind].includes(normalized);
}

function applyCustomColorChoice(kind, shouldSave) {
  const color = kind === "color" ? els.inlineColor.value : els.inlineBgColor.value;
  if (shouldSave) rememberCustomColor(kind, color);
  const saved = shouldSave && customColorIsAvailable(kind, color);
  if (applyColorToSelection(kind, color)) {
    if (kind === "color") {
      els.colorMenu.open = false;
    } else {
      els.bgColorMenu.open = false;
    }
    setSelectionPalette(null, false);
    els.status.textContent = shouldSave
      ? saved
        ? "已应用颜色，并保存到个人色板"
        : "已应用颜色，但暂时无法保存到色板"
      : "已应用颜色，仅本次使用";
  } else {
    els.status.textContent = saved
      ? "颜色已保存到个人色板；请先选中文字再使用"
      : "请先在文本框选中要上色的文字";
  }
}

function updatePendingCustomColor(kind, color) {
  if (kind === "color") setCurrentTextColor(color);
  else setCurrentBgColor(color);
  refreshSelectionToolbarColors();
  els.status.textContent = "颜色已选择，请选择仅本次或保存并使用";
}

let selectionToolbarTimer = null;
let selectionMirror = null;
let selectionTouchTimer = null;
let textareaOwnsSelection = false;
let touchSelectionGraceUntil = 0;
let selectionToolbarInteractionUntil = 0;

function textareaHasActionableSelection() {
  const textarea = els.content;
  return Boolean(
    textarea
    && textarea.selectionStart !== textarea.selectionEnd
    && document.body.getAttribute("data-guide-readonly") !== "true"
  );
}

function textareaSelectionCanShowToolbar() {
  return textareaHasActionableSelection()
    && (document.activeElement === els.content || textareaOwnsSelection);
}

function claimTextareaSelection({ touch = false } = {}) {
  textareaOwnsSelection = true;
  if (touch) touchSelectionGraceUntil = Date.now() + 3000;
}

function releaseTextareaSelection() {
  textareaOwnsSelection = false;
  touchSelectionGraceUntil = 0;
  selectionToolbarInteractionUntil = 0;
  if (selectionTouchTimer !== null) {
    clearTimeout(selectionTouchTimer);
    selectionTouchTimer = null;
  }
  hideSelectionToolbar();
}

function handleSelectionInteractionStart(event) {
  const target = event.target;
  if (target === els.content) {
    claimTextareaSelection({ touch: event.type === "touchstart" || event.pointerType === "touch" });
    return;
  }
  if (els.selectionToolbar?.contains(target)) {
    selectionToolbarInteractionUntil = Date.now() + 2000;
    return;
  }
  releaseTextareaSelection();
}

function finishTouchSelection() {
  claimTextareaSelection({ touch: true });
  if (selectionTouchTimer !== null) clearTimeout(selectionTouchTimer);
  // Safari 会在 touchend 之后才最终写入 selectionStart / selectionEnd。
  selectionTouchTimer = window.setTimeout(() => {
    selectionTouchTimer = null;
    scheduleSelectionToolbar();
  }, 180);
}

function setSelectionPalette(kind, open) {
  const palettes = {
    color: els.selectionColorPalette,
    bg: els.selectionBgPalette,
    underline: els.selectionUnderlinePalette,
  };
  Object.entries(palettes).forEach(([name, palette]) => {
    if (!palette) return;
    const visible = Boolean(open && name === kind);
    palette.hidden = !visible;
    if (!visible) {
      palette.querySelectorAll(".selection-custom-color-disclosure").forEach((details) => {
        details.open = false;
      });
    }
  });
  if (open && palettes[kind]) {
    window.requestAnimationFrame(() => {
      if (!els.selectionToolbar?.hidden && textareaSelectionCanShowToolbar()) showSelectionToolbar();
    });
  }
}

function selectionPaletteIsOpen() {
  return !els.selectionColorPalette?.hidden
    || !els.selectionBgPalette?.hidden
    || !els.selectionUnderlinePalette?.hidden;
}

function refreshSelectionToolbarColors() {
  if (els.selectionColorDot) els.selectionColorDot.style.background = els.inlineColor.value;
  if (els.selectionBgColorDot) els.selectionBgColorDot.style.background = els.inlineBgColor.value;
}

function keepTextareaSelection(event) {
  event.preventDefault();
}

function appendSelectionSwatchSection(container, kind, label, colors, { saved = false } = {}) {
  if (!colors.length) return;
  const section = document.createElement("section");
  section.className = "selection-swatch-section";
  const heading = document.createElement("div");
  heading.className = "selection-swatch-heading";
  const title = document.createElement("span");
  title.textContent = label;
  heading.appendChild(title);

  if (saved) {
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "selection-swatch-clear";
    clear.textContent = "清空";
    clear.title = "清空保存的颜色";
    clear.setAttribute("aria-label", `清空保存的${kind === "color" ? "字体" : "背景"}颜色`);
    clear.addEventListener("mousedown", keepTextareaSelection);
    clear.addEventListener("click", () => clearSavedCustomColors(kind));
    heading.appendChild(clear);
  }

  const grid = document.createElement("div");
  grid.className = "selection-swatch-grid";
  for (const color of colors) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "selection-swatch";
    button.title = saved ? `已保存：${color}` : color;
    button.setAttribute("aria-label", `${saved ? "应用已保存颜色" : "应用颜色"} ${color}`);
    button.style.background = color;
    button.addEventListener("mousedown", keepTextareaSelection);
    button.addEventListener("click", () => {
      applyColorToSelection(kind, color);
      if (kind === "color") setCurrentTextColor(color);
      else setCurrentBgColor(color);
      setSelectionPalette(kind, false);
      refreshSelectionToolbarColors();
    });
    grid.appendChild(button);
  }

  section.append(heading, grid);
  container.appendChild(section);
}

function buildSelectionSwatches(kind) {
  const paletteKind = colorPaletteKind(kind);
  const container = paletteKind === "color" ? els.selectionColorSwatches : els.selectionBgSwatches;
  if (!container) return;
  const saved = loadCustomColorPalette()[paletteKind];
  container.replaceChildren();
  appendSelectionSwatchSection(container, paletteKind, "已保存", saved, { saved: true });
  appendSelectionSwatchSection(container, paletteKind, "默认", builtInColorsForKind(paletteKind));
}

function ensureSelectionMirror() {
  if (selectionMirror) return selectionMirror;
  const mirror = document.createElement("div");
  mirror.setAttribute("aria-hidden", "true");
  mirror.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;overflow:hidden;pointer-events:none;z-index:-1;white-space:pre-wrap;";
  document.body.appendChild(mirror);
  selectionMirror = mirror;
  return mirror;
}

function measureSelectionInTextarea(textarea) {
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  if (start === end) return null;
  const mirror = ensureSelectionMirror();
  const cs = window.getComputedStyle(textarea);
  const taRect = textarea.getBoundingClientRect();
  const props = [
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "wordSpacing",
    "textIndent", "textTransform", "tabSize", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "boxSizing",
    "wordBreak", "overflowWrap", "textAlign", "borderRadius",
  ];
  for (const prop of props) mirror.style[prop] = cs[prop];
  mirror.style.left = `${taRect.left - textarea.scrollLeft}px`;
  mirror.style.top = `${taRect.top - textarea.scrollTop}px`;
  mirror.style.width = `${textarea.offsetWidth}px`;
  mirror.style.height = `${textarea.offsetHeight}px`;
  mirror.replaceChildren();
  const startMarker = document.createElement("span");
  startMarker.textContent = "\u200b";
  const selectedText = document.createElement("span");
  selectedText.textContent = textarea.value.slice(start, end) || "\u200b";
  const endMarker = document.createElement("span");
  endMarker.textContent = "\u200b";
  mirror.append(
    document.createTextNode(textarea.value.slice(0, start)),
    startMarker,
    selectedText,
    endMarker,
    document.createTextNode(textarea.value.slice(end)),
  );
  const startRect = startMarker.getBoundingClientRect();
  const endRect = endMarker.getBoundingClientRect();
  if (!startRect.width && !startRect.height) return null;
  const visibleTop = Math.max(taRect.top, 0);
  const visibleBottom = Math.min(taRect.bottom, window.innerHeight);
  const visibleSelectionRects = Array.from(selectedText.getClientRects()).filter((rect) => (
    rect.bottom >= visibleTop
    && rect.top <= visibleBottom
    && rect.right >= taRect.left
    && rect.left <= taRect.right
  ));
  const anchorRect = textarea.selectionDirection === "backward"
    ? visibleSelectionRects[0]
    : visibleSelectionRects[visibleSelectionRects.length - 1];
  if (anchorRect) {
    return {
      left: anchorRect.left,
      top: anchorRect.top,
      bottom: anchorRect.bottom,
      height: anchorRect.height,
      width: anchorRect.width,
    };
  }
  return {
    left: startRect.left,
    top: startRect.top,
    bottom: startRect.bottom,
    height: startRect.height,
    width: Math.max(0, endRect.left - startRect.left),
  };
}

function hideSelectionToolbar() {
  if (selectionToolbarTimer !== null) {
    clearTimeout(selectionToolbarTimer);
    selectionToolbarTimer = null;
  }
  if (els.selectionToolbar) els.selectionToolbar.hidden = true;
  setSelectionPalette(null, false);
}

function showSelectionToolbar() {
  selectionToolbarTimer = null;
  const textarea = els.content;
  if (!textareaSelectionCanShowToolbar()) return;
  const measuredRect = measureSelectionInTextarea(textarea);
  const rect = measuredRect || (() => {
    const taRect = textarea.getBoundingClientRect();
    if (!taRect.width || !taRect.height) return null;
    return {
      left: taRect.left + 12,
      top: taRect.top + 12,
      bottom: taRect.top + 34,
      height: 22,
      width: Math.max(0, Math.min(180, taRect.width - 24)),
    };
  })();
  if (!rect) return;
  const toolbar = els.selectionToolbar;
  refreshSelectionToolbarColors();
  const useTouchToolbarLayout = window.matchMedia("(max-width: 1240px), (any-pointer: coarse) and (max-width: 1366px)").matches;
  if (useTouchToolbarLayout) {
    toolbar.style.maxWidth = `${Math.min(500, textarea.getBoundingClientRect().width)}px`;
  } else {
    toolbar.style.removeProperty("max-width");
  }
  toolbar.hidden = false;
  const toolbarWidth = toolbar.offsetWidth || 160;
  const toolbarHeight = toolbar.offsetHeight || 44;
  const visualViewport = window.visualViewport;
  const viewportLeft = visualViewport?.offsetLeft || 0;
  const viewportTop = visualViewport?.offsetTop || 0;
  const viewportWidth = visualViewport?.width || window.innerWidth;
  const viewportHeight = visualViewport?.height || window.innerHeight;
  const viewportRight = viewportLeft + viewportWidth;
  const viewportBottom = viewportTop + viewportHeight;
  let left = rect.left + rect.width / 2 - toolbarWidth / 2;
  left = Math.max(viewportLeft + 8, Math.min(left, viewportRight - toolbarWidth - 8));
  let top = rect.top - toolbarHeight - 8;
  if (top < viewportTop + 8) top = rect.bottom + 8;
  top = Math.max(viewportTop + 8, Math.min(top, viewportBottom - toolbarHeight - 8));
  toolbar.style.left = `${Math.round(left)}px`;
  toolbar.style.top = `${Math.round(top)}px`;
}

function scheduleSelectionToolbar() {
  // 打开颜色面板后，部分浏览器仍会补发一次 selectionchange。
  // 这不是新的选区；若在这里先隐藏工具栏，面板只会闪一下就被关掉。
  if (selectionPaletteIsOpen() && !els.selectionToolbar?.hidden) return;
  hideSelectionToolbar();
  if (!textareaSelectionCanShowToolbar()) return;
  selectionToolbarTimer = window.setTimeout(showSelectionToolbar, 140);
}

function rescheduleSelectionToolbar() {
  window.setTimeout(scheduleSelectionToolbar, 0);
}

function countFindMatches() {
  const needle = els.find.value;
  if (!needle) return 0;
  const haystack = els.content.value;
  let count = 0;
  let from = 0;
  for (;;) {
    const index = haystack.indexOf(needle, from);
    if (index === -1) break;
    count += 1;
    from = index + needle.length;
  }
  return count;
}

function updateFindMatchCount() {
  const countEl = els.findMatchCount;
  if (!countEl) return;
  const needle = els.find.value;
  if (!needle) {
    countEl.textContent = "";
    return;
  }
  const count = countFindMatches();
  countEl.textContent = count > 0 ? `找到 ${count} 处` : "没有匹配文本";
}

function findNext() {
  const needle = els.find.value;
  if (!needle) return;
  const haystack = els.content.value;
  const from = Math.max(els.content.selectionEnd, state.lastFindIndex + needle.length, 0);
  let index = haystack.indexOf(needle, from);
  let wrapped = false;
  if (index === -1) {
    index = haystack.indexOf(needle, 0);
    wrapped = index !== -1;
  }
  updateFindMatchCount();
  if (index === -1) {
    els.status.textContent = "没有找到匹配文本";
    return;
  }
  state.lastFindIndex = index;
  els.content.focus();
  els.content.setSelectionRange(index, index + needle.length);
  const count = countFindMatches();
  els.status.textContent = wrapped
    ? `已循环到开头：第 ${index + 1} 个字符处（共 ${count} 处）`
    : `已选中第 ${index + 1} 个字符处（共 ${count} 处）`;
}

function replaceCurrent() {
  const needle = els.find.value;
  if (!needle) return;
  let start = els.content.selectionStart;
  let end = els.content.selectionEnd;
  let selected = els.content.value.slice(start, end);
  if (selected !== needle) {
    findNext();
    start = els.content.selectionStart;
    end = els.content.selectionEnd;
    selected = els.content.value.slice(start, end);
    if (selected !== needle) return;
  }
  insertAtSelection(els.content, els.replace.value);
  state.lastFindIndex = start;
  els.status.textContent = "已替换当前匹配";
  findNext();
}

function replaceAll() {
  const needle = els.find.value;
  if (!needle) return;
  const replacement = els.replace.value;
  const pieces = els.content.value.split(needle);
  const count = pieces.length - 1;
  if (count < 1) {
    updateFindMatchCount();
    els.status.textContent = "没有找到匹配文本";
    return;
  }
  commitTextHistory();
  els.content.value = pieces.join(replacement);
  els.content.focus();
  els.content.setSelectionRange(0, 0);
  commitTextHistory();
  state.lastFindIndex = -1;
  updateFindMatchCount();
  els.status.textContent = `已替换 ${count} 处`;
  requestRender();
}

async function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function openLiveMediaDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("当前浏览器不支持保存视频素材。"));
      return;
    }
    const request = window.indexedDB.open(LIVE_MEDIA_DB, 2);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(LIVE_MEDIA_STORE)) {
        database.createObjectStore(LIVE_MEDIA_STORE);
      }
      if (!database.objectStoreNames.contains(IMAGE_MEDIA_STORE)) {
        database.createObjectStore(IMAGE_MEDIA_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("视频素材数据库无法打开。"));
  });
}

async function writeLiveMediaBlob(key, blob) {
  const database = await openLiveMediaDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(LIVE_MEDIA_STORE, "readwrite");
      transaction.objectStore(LIVE_MEDIA_STORE).put(blob, key);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("视频素材保存失败。"));
      transaction.onabort = () => reject(transaction.error || new Error("视频素材保存已取消。"));
    });
  } finally {
    database.close();
  }
}

async function readLiveMediaBlob(key) {
  const database = await openLiveMediaDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(LIVE_MEDIA_STORE, "readonly");
      const request = transaction.objectStore(LIVE_MEDIA_STORE).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("视频素材读取失败。"));
    });
  } finally {
    database.close();
  }
}

async function deleteLiveMediaBlob(key) {
  const database = await openLiveMediaDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(LIVE_MEDIA_STORE, "readwrite");
      transaction.objectStore(LIVE_MEDIA_STORE).delete(key);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("视频素材删除失败。"));
    });
  } finally {
    database.close();
  }
}

// 图片的 base64 会把 localStorage 顶爆（单张手机照片约 1.5MB，配额只有 5MB），
// 所以正文只在 localStorage 留元数据，画面本体和实况视频一样放 IndexedDB。
async function writeImageSource(key, src) {
  const database = await openLiveMediaDatabase();
  try {
    await new Promise((resolve, reject) => {
      const transaction = database.transaction(IMAGE_MEDIA_STORE, "readwrite");
      transaction.objectStore(IMAGE_MEDIA_STORE).put(src, key);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error || new Error("图片素材保存失败。"));
      transaction.onabort = () => reject(transaction.error || new Error("图片素材保存已取消。"));
    });
  } finally {
    database.close();
  }
}

async function readImageSource(key) {
  const database = await openLiveMediaDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(IMAGE_MEDIA_STORE, "readonly");
      const request = transaction.objectStore(IMAGE_MEDIA_STORE).get(key);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => reject(request.error || new Error("图片素材读取失败。"));
    });
  } finally {
    database.close();
  }
}

function imageSourceKey(projectId, imageId) {
  return `${projectId || "current"}::${imageId}`;
}

/** 只有内容图会外置；示例图和 http 图保持原样，避免给内置说明书也建索引。 */
function isExternalizableImageSource(src) {
  return typeof src === "string" && src.startsWith("data:") && src.length > 4096;
}

/** 写入前把 images[].src 换成占位，交给 IndexedDB 保存，localStorage 只留元数据。 */
function withExternalizedImages(data, projectId) {
  const images = data?.images;
  if (!images || typeof images !== "object") return data;
  let changed = false;
  const nextImages = {};
  for (const [id, image] of Object.entries(images)) {
    if (image && typeof image === "object" && isExternalizableImageSource(image.src)) {
      const { src, ...rest } = image;
      nextImages[id] = { ...rest, src: "", srcKey: imageSourceKey(projectId, id) };
      changed = true;
      void writeImageSource(imageSourceKey(projectId, id), src).catch(() => undefined);
    } else {
      nextImages[id] = image;
    }
  }
  return changed ? { ...data, images: nextImages } : data;
}

/** 读回时把外置的画面填回内存，渲染和云端上传都仍然拿得到 src。 */
async function hydrateImageSourcesForState() {
  const pending = Object.entries(state.images).filter(
    ([, image]) => image && typeof image === "object" && !image.src && image.srcKey,
  );
  if (!pending.length) return;
  await Promise.all(
    pending.map(async ([, image]) => {
      try {
        const src = await readImageSource(image.srcKey);
        if (src) image.src = src;
      } catch {
        // 画面丢失时保持占位，导出会提示重新上传。
      }
    }),
  );
}

function replaceLiveMediaCache(key, blob, name = "video.mov") {
  const previous = liveMediaFiles.get(key);
  if (previous?.url) URL.revokeObjectURL(previous.url);
  const url = URL.createObjectURL(blob);
  const cached = { blob, url, name: name || "video.mov", type: blob.type || "video/quicktime" };
  liveMediaFiles.set(key, cached);
  return cached;
}

async function hydrateLiveMediaForState() {
  const liveImages = Object.entries(state.images).filter(([, image]) => image?.kind === "live");
  const hydrateKey = async (key, fallbackName) => {
    if (!key || liveMediaFiles.has(key)) return;
    try {
      const blob = await readLiveMediaBlob(key);
      if (blob) replaceLiveMediaCache(key, blob, fallbackName || "video.mov");
    } catch {
      // Keep the saved cover visible. Export will explain that the source video is missing.
    }
  };
  await Promise.all(
    liveImages.map(async ([id, image]) => {
      if (image.previewVideoSrc) return;
      await hydrateKey(String(image.videoKey || id), image.videoName || "video.mov");
      const cells = Array.isArray(image.liveSettings?.cells) ? image.liveSettings.cells : [];
      await Promise.all(
        cells.map((cell, index) => hydrateKey(
          String(cell?.videoKey || ""),
          cell?.videoName || `video-${index + 1}.mp4`,
        )),
      );
    }),
  );
}

function portableMediaExtension(blob, name, video = false) {
  const byType = {
    "image/gif": "gif", "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp",
    "image/avif": "avif", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm",
  };
  return byType[blob.type] || String(name || "").match(video ? /\.(mov|mp4|m4v|webm)$/i : /\.(gif|png|jpe?g|webp|avif)$/i)?.[1]?.toLowerCase() || "bin";
}

async function portableCloudBlob(path, label) {
  try {
    return await cloudApi().downloadProjectAsset(path);
  } catch (error) {
    throw new Error(`${label} 读取失败：${error?.message || "请稍后重试。"}`);
  }
}

async function portableCoverBlob(image) {
  const src = image.src || (image.srcKey ? await readImageSource(image.srcKey) : "");
  if (src) {
    try {
      const response = await fetch(src);
      if (response.ok) return await response.blob();
    } catch {
      // An expired blob URL may still have a cloud backup.
    }
  }
  if (image.storagePath && cloudApi()?.downloadProjectAsset) {
    return portableCloudBlob(image.storagePath, `图片/GIF ${image.name || "未命名素材"}`);
  }
  throw new Error(`图片或 GIF 原件缺失：${image.name || "未命名素材"}`);
}

async function portableVideoBlob(image, id) {
  const key = String(image.videoKey || id);
  const local = liveMediaFiles.get(key)?.blob || await readLiveMediaBlob(key).catch(() => null);
  if (local) return local;
  if (image.videoStoragePath && cloudApi()?.downloadProjectAsset) {
    return portableCloudBlob(image.videoStoragePath, `实况原视频 ${image.videoName || image.name || id}`);
  }
  throw new Error(`实况原视频缺失：${image.videoName || image.name || id}`);
}

function referencedProjectImages(project) {
  const images = project?.data?.images || {};
  const content = convertObsidianImageReferences(project?.data?.content, images).content;
  const referenced = new Set();
  for (const [, left, right] of content.matchAll(/\[\[image:([\w-]+)(?:\|([\w-]+)(?:\|[\w-]+)?)?\]\]/g)) {
    referenced.add(left);
    if (right) referenced.add(right);
  }
  return Object.fromEntries(Object.entries(images).filter(([id]) => referenced.has(id)));
}

function portableProjectImages(project) {
  const images = project?.data?.images || {};
  if (images.sample?.name !== "sample" || referencedProjectImages(project).sample) return images;
  // 旧稿可能残留已删除云端原件的默认示例图。只从导出副本中排除未使用的示例，
  // 真实附件和正文引用的示例仍须完整保存，不能忽略素材缺失错误。
  const exported = { ...images };
  delete exported.sample;
  return exported;
}

function portableProjectMigrationUnits(project) {
  return 1 + Object.values(portableProjectImages(project)).reduce((count, image) => {
    if (!image || typeof image !== "object") return count;
    if (image.kind !== "live") return count + 1;
    const extraCells = Array.isArray(image.liveSettings?.cells) && image.liveSettings.cells.length > 1
      ? image.liveSettings.cells.length - 1
      : 0;
    return count + 2 + extraCells;
  }, 0);
}

async function writePortableProject(project, writeFile, fromCloud = false, onProgress = null) {
  if (fromCloud && !cloudIsReady()) throw new Error("账号连接已断开，请重新登录后再迁移。");
  const migrationUserId = fromCloud ? cloudState.user.id : "";
  if (!project || isBuiltInProject(project)) throw new Error("请先新建并编辑自己的稿件，再保存原稿。");
  const images = portableProjectImages(project);
  const copy = JSON.parse(JSON.stringify({ ...project, data: { ...project.data, images } }));
  copy.createdAt = projectCreatedAt(project);
  const media = [];
  const readablePaths = new Map();
  for (const [index, [id, image]] of Object.entries(images).entries()) {
    if (!image || typeof image !== "object") continue;
    if (fromCloud && cloudState.user?.id !== migrationUserId) throw new Error("账号已切换，请重新选择旧稿。");
    onProgress?.({ type: "reading", label: `图片/GIF「${image.name || id}」` });
    const cover = fromCloud && image.storagePath
      ? await portableCloudBlob(image.storagePath, `图片/GIF ${image.name || id}`)
      : await portableCoverBlob(image);
    const stem = String(index + 1).padStart(3, "0");
    const coverPath = `media/${stem}.${portableMediaExtension(cover, image.name)}`;
    await writeFile(coverPath, cover);
    onProgress?.({ type: "written", label: `图片/GIF「${image.name || id}」` });
    media.push({ path: coverPath, size: cover.size, type: cover.type || "application/octet-stream" });
    readablePaths.set(id, coverPath);
    const saved = copy.data.images[id];
    saved.src = "";
    delete saved.srcKey;
    delete saved.storagePath;
    saved.portableSrcPath = coverPath;
    if (image.kind === "live") {
      onProgress?.({ type: "reading", label: `实况原视频「${image.videoName || id}」` });
      const video = fromCloud && image.videoStoragePath
        ? await portableCloudBlob(image.videoStoragePath, `实况原视频 ${image.videoName || id}`)
        : await portableVideoBlob(image, id);
      const videoPath = `media/${stem}-video.${portableMediaExtension(video, image.videoName, true)}`;
      await writeFile(videoPath, video);
      onProgress?.({ type: "written", label: `实况原视频「${image.videoName || id}」` });
      media.push({ path: videoPath, size: video.size, type: video.type || "application/octet-stream" });
      delete saved.videoStoragePath;
      delete saved.previewVideoSrc;
      saved.portableVideoPath = videoPath;
      if (Array.isArray(image.liveSettings?.cells) && image.liveSettings.cells.length > 1 && Array.isArray(saved.liveSettings?.cells)) {
        for (let cellIndex = 0; cellIndex < image.liveSettings.cells.length; cellIndex += 1) {
          const rawCell = image.liveSettings.cells[cellIndex];
          const savedCell = saved.liveSettings.cells[cellIndex];
          if (!rawCell || !savedCell) continue;
          if (cellIndex === 0) {
            savedCell.portableVideoPath = videoPath;
            delete savedCell.videoKey;
            continue;
          }
          const cellKey = String(rawCell.videoKey || "");
          onProgress?.({ type: "reading", label: `拼图原视频「${rawCell.videoName || `${id}-${cellIndex + 1}`}」` });
          const cellBlob = (cellKey && (liveMediaFiles.get(cellKey)?.blob || await readLiveMediaBlob(cellKey).catch(() => null))) || null;
          if (!cellBlob) throw new Error(`实况拼图第 ${cellIndex + 1} 段原视频缺失：${rawCell.videoName || id}`);
          const cellVideoPath = `media/${stem}-video-${cellIndex + 1}.${portableMediaExtension(cellBlob, rawCell.videoName, true)}`;
          await writeFile(cellVideoPath, cellBlob);
          onProgress?.({ type: "written", label: `拼图原视频「${rawCell.videoName || `${id}-${cellIndex + 1}`}」` });
          media.push({ path: cellVideoPath, size: cellBlob.size, type: cellBlob.type || "application/octet-stream" });
          savedCell.portableVideoPath = cellVideoPath;
          delete savedCell.videoKey;
        }
      }
    }
  }
  const markdown = String(project.data.content || "").replace(/\[\[image:([^\]]+)\]\]/g, (marker, id) => {
    const path = readablePaths.get(id);
    return path ? `![${project.data.images[id]?.name || "图片"}](${path})` : marker;
  });
  await writeFile("content.md", markdown);
  await writeFile("project.json", JSON.stringify(copy));
  if (fromCloud && cloudState.user?.id !== migrationUserId) throw new Error("账号已切换，请重新选择旧稿。");
  onProgress?.({ type: "reading", label: "原稿内容与清单" });
  // 清单最后写入；缺少清单的文件夹不会被识别成完整原稿。
  await writeFile("manifest.json", JSON.stringify({ format: "write-then-publish", version: 1, media }));
  onProgress?.({ type: "written", label: "原稿内容与清单" });
}

async function exportPortableProject(selectedProject = null) {
  closeAccountMenu();
  if (els.downloadMenu) els.downloadMenu.open = false;
  if (!selectedProject) saveState();
  const project = selectedProject || state.projects.find((item) => item.id === state.currentProjectId);
  if (!project || isBuiltInProject(project)) throw new Error("请先新建并编辑自己的稿件，再保存原稿。");
  if (!window.JSZip) throw new Error("ZIP 组件未加载，请刷新页面后重试。");
  const folderName = projectFolderName(project);
  const filename = selectedProject ? `${folderName}.zip` : await requestExportFilename(
    defaultExportFilename("zip", "-原稿", project), "ZIP 包含可编辑原稿及图片、GIF 和视频原件。",
  );
  if (!filename) return;
  const zip = new window.JSZip();
  const folder = zip.folder(folderName);
  els.status.textContent = "正在整理原稿与素材…";
  await writePortableProject(project, (path, data) => folder.file(path, data), Boolean(selectedProject));
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE", streamFiles: true });
  await saveBlob(blob, filename);
  els.status.textContent = `已交给浏览器下载 ${filename}；请检查下载目录并保留原稿。`;
}

async function inspectPortableProject(read, paths) {
  const manifest = JSON.parse(await (await read("manifest.json")).text());
  if (manifest?.format !== "write-then-publish" || manifest.version !== 1 || !Array.isArray(manifest.media)) {
    throw new Error("这不是受支持的写了就发原稿文件夹。");
  }
  const source = JSON.parse(await (await read("project.json")).text());
  if (!source?.data || typeof source.data.content !== "string" || !source.data.images
    || typeof source.data.images !== "object" || Array.isArray(source.data.images)) {
    throw new Error("原稿编辑数据不完整。");
  }
  const listed = new Map();
  for (const item of manifest.media) {
    if (!/^media\/[a-zA-Z0-9_.-]+$/.test(item?.path) || !Number.isSafeInteger(item.size) || item.size < 1 || listed.has(item.path)) {
      throw new Error("原稿素材清单无效。");
    }
    listed.set(item.path, item);
  }
  if (listed.size > 500 || paths.length > 510) throw new Error("原稿文件数量异常，请检查文件夹。");
  for (const path of listed.keys()) {
    if (!paths.includes(path)) throw new Error(`文件缺失：${path}`);
  }
  for (const [id, image] of Object.entries(source.data.images)) {
    if (["__proto__", "constructor", "prototype"].includes(id) || !image || typeof image !== "object") {
      throw new Error("原稿图片数据无效。");
    }
    if (!listed.has(image.portableSrcPath)) throw new Error(`素材缺失：${image.name || id}`);
    if (image.kind === "live" && !listed.has(image.portableVideoPath)) {
      throw new Error(`实况原视频缺失：${image.videoName || id}`);
    }
    if (image.kind === "live" && Array.isArray(image.liveSettings?.cells) && image.liveSettings.cells.length > 1) {
      for (const [cellIndex, cell] of image.liveSettings.cells.entries()) {
        const cellPath = cellIndex === 0 ? (cell?.portableVideoPath || image.portableVideoPath) : cell?.portableVideoPath;
        if (!listed.has(cellPath)) {
          throw new Error(`实况拼图第 ${cellIndex + 1} 段原视频缺失：${cell?.videoName || id}`);
        }
      }
    }
  }
  for (const item of listed.values()) {
    const file = await read(item.path);
    if (file.size !== item.size) throw new Error(`素材大小不符：${item.path}`);
  }
  return { read, source, listed };
}

async function importPortableProject({ read, source, listed }) {
  if (saveState() === false) throw new Error("当前草稿尚未保存，请先下载原稿，再导入。");
  if (state.projects.length >= MAX_PROJECTS) {
    throw new Error(`这台设备已有 ${MAX_PROJECTS} 篇稿件，请先备份并整理旧稿，再导入。`);
  }
  const imported = createProject(source.data);
  imported.title = String(source.title || imported.title).slice(0, 200);
  imported.createdAtUnknown = projectCreatedAt(source) === null;
  imported.createdAt = projectCreatedAt(source);
  for (const [id, image] of Object.entries(source.data.images)) {
    const coverInfo = listed.get(image.portableSrcPath);
    const cover = await read(coverInfo.path);
    if (cover.size !== coverInfo.size) throw new Error(`素材大小不符：${image.name || id}`);
    const coverBlob = new Blob([cover], { type: coverInfo.type || cover.type });
    const src = await readFileAsDataURL(coverBlob);
    const key = imageSourceKey(imported.id, id);
    await writeImageSource(key, src);
    const restored = { ...imported.data.images[id], src, srcKey: key };
    delete restored.portableSrcPath;
    delete restored.storagePath;
    if (image.kind === "live") {
      const videoInfo = listed.get(image.portableVideoPath);
      const video = await read(videoInfo.path);
      if (video.size !== videoInfo.size) throw new Error(`原视频大小不符：${image.videoName || id}`);
      const videoBlob = new Blob([video], { type: videoInfo.type || video.type });
      const videoKey = `${imported.id}::${id}::video`;
      await writeLiveMediaBlob(videoKey, videoBlob);
      replaceLiveMediaCache(videoKey, videoBlob, image.videoName || "video.mov");
      restored.videoKey = videoKey;
      delete restored.portableVideoPath;
      delete restored.videoStoragePath;
      delete restored.previewVideoSrc;
      if (Array.isArray(image.liveSettings?.cells) && image.liveSettings.cells.length > 1 && Array.isArray(restored.liveSettings?.cells)) {
        for (let cellIndex = 0; cellIndex < image.liveSettings.cells.length; cellIndex += 1) {
          const srcCell = image.liveSettings.cells[cellIndex];
          const dstCell = restored.liveSettings.cells[cellIndex];
          if (!srcCell || !dstCell) continue;
          if (cellIndex === 0 && (!srcCell.portableVideoPath || srcCell.portableVideoPath === image.portableVideoPath)) {
            dstCell.videoKey = videoKey;
            delete dstCell.portableVideoPath;
            continue;
          }
          const cellInfo = listed.get(srcCell.portableVideoPath);
          const cellBytes = await read(cellInfo.path);
          if (cellBytes.size !== cellInfo.size) throw new Error(`原视频大小不符：${srcCell.videoName || id}`);
          const cellBlob = new Blob([cellBytes], { type: cellInfo.type || cellBytes.type });
          const cellVideoKey = `${imported.id}::${id}::slot${cellIndex}::video`;
          await writeLiveMediaBlob(cellVideoKey, cellBlob);
          replaceLiveMediaCache(cellVideoKey, cellBlob, srcCell.videoName || `video-${cellIndex + 1}.mp4`);
          dstCell.videoKey = cellVideoKey;
          delete dstCell.portableVideoPath;
        }
      }
    }
    imported.data.images[id] = restored;
  }
  const projects = [imported, ...state.projects.filter((item) => !isBuiltInProject(item))];
  try {
    saveProjectStore(projects, imported.id);
  } catch {
    throw new Error("原稿未能保存到当前浏览器，请先备份并整理本地草稿，再导入。");
  }
  state.projects = projects;
  state.currentProjectId = imported.id;
  applyForm(imported.data);
  syncGuideReadOnlyMode();
  resetTextHistory();
  setHistoryFilter("all");
  if (els.projectHistory) els.projectHistory.scrollTop = 0;
  await render();
  els.status.textContent = `已导入原稿：${imported.title}`;
}

async function inspectPortableZip(file) {
  if (!window.JSZip || !file) throw new Error("ZIP 组件未加载，请刷新页面后重试。");
  if (file.size > 1024 * 1024 * 1024) throw new Error("ZIP 超过 1 GB，请选择迁移时生成的单个 ZIP 包。");
  const zip = await window.JSZip.loadAsync(file, { checkCRC32: true });
  const paths = Object.keys(zip.files).filter((path) => !zip.files[path].dir);
  const manifests = paths.filter((path) => /(?:^|\/)manifest\.json$/.test(path) && !path.startsWith("__MACOSX/"));
  if (!manifests.length || manifests.length > 200) throw new Error("ZIP 中没有可编辑原稿，或稿件数量超过 200 篇。");
  const options = [];
  for (const manifest of manifests) {
    const root = manifest.slice(0, -"manifest.json".length);
    if (root.split("/").some((part) => part === "..")) throw new Error("原稿文件路径无效。");
    const candidate = await inspectPortableProject(async (path) => {
      const entry = zip.file(root + path);
      if (!entry) throw new Error(`文件缺失：${path}`);
      return entry.async("blob");
    }, paths.filter((path) => path.startsWith(root)).map((path) => path.slice(root.length)));
    options.push({ candidate, name: root.split("/").filter(Boolean).at(-1) || file.name || "原稿" });
  }
  return options.length === 1 ? options[0].candidate : options;
}

async function inspectPortableFolder(files) {
  const selected = Array.from(files || [], (entry) => entry.file ? entry : { file: entry, path: entry.webkitRelativePath });
  const manifests = selected.filter((entry) => /(?:^|\/)manifest\.json$/.test(entry.path));
  if (!manifests.length) throw new Error("所选文件夹里没有可编辑原稿，请选择迁移总文件夹或其中一个日期文件夹。");
  if (manifests.length > 200) throw new Error("原稿数量过多，请分批选择日期文件夹。");
  const options = [];
  for (const manifest of manifests) {
    const root = manifest.path.slice(0, -"manifest.json".length);
    const scoped = selected.filter((entry) => entry.path.startsWith(root));
    const entries = new Map(scoped.map((entry) => [entry.path.slice(root.length), entry.file]));
    const candidate = await inspectPortableProject(async (path) => {
      const file = entries.get(path);
      if (!file) throw new Error(`文件缺失：${path}`);
      return file;
    }, [...entries.keys()]);
    const folderName = root.split("/").filter(Boolean).at(-1) || "原稿";
    options.push({ candidate, name: folderName });
  }
  options.sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
  return options.length === 1 ? options[0].candidate : options;
}

function recordImportedMigrationZip(loaded, fileName, userId) {
  if (!ACCOUNT_MAINTENANCE || !userId || cloudState.user?.id !== userId || cloudState.legacyProjectsStatus !== "ready") return 0;
  const projects = new Map(cloudState.legacyProjects.map((project) => [project.id, project]));
  const options = Array.isArray(loaded) ? loaded : [{ candidate: loaded }];
  const matched = new Set();
  for (const { candidate } of options) {
    const original = projects.get(candidate.source?.id);
    if (!original || original.updatedAt !== Number(candidate.source.updatedAt)) continue;
    recordMigrationReceipt(original, fileName);
    matched.add(original.id);
  }
  if (matched.size) {
    renderCloudMigrationList();
    updateCloudMigrationStatus();
    updateMigrationTestUi();
  }
  return matched.size;
}

function setPortableImportStatus(message, error = false) {
  els.portableImportStatus.textContent = message;
  els.portableImportStatus.classList.toggle("is-error", error);
}

/* ===== 飞书链接 / Markdown / 自定义格式适配工作台 ===== */

const FEISHU_RULES_STORAGE_KEY = "writeThenPublishFeishuRules.v1";

const FEISHU_TEXT_COLOR_MAP = {
  red: "#dc2626",
  "light-red": "#dc2626",
  "medium-red": "#dc2626",
  orange: "#d97706",
  "light-orange": "#d97706",
  "medium-orange": "#d97706",
  yellow: "#ca8a04",
  "light-yellow": "#ca8a04",
  "medium-yellow": "#ca8a04",
  green: "#15803d",
  "light-green": "#15803d",
  "medium-green": "#15803d",
  blue: "#2563eb",
  "light-blue": "#2563eb",
  "medium-blue": "#2563eb",
  purple: "#7c3aed",
  "light-purple": "#7c3aed",
  "medium-purple": "#7c3aed",
  gray: "#64748b",
  grey: "#64748b",
  "medium-gray": "#64748b",
};

const FEISHU_BG_COLOR_MAP = {
  yellow: "#fff3a3",
  "light-yellow": "#fff3a3",
  "medium-yellow": "#fde047",
  orange: "#ffedd5",
  "light-orange": "#ffedd5",
  "medium-orange": "#fed7aa",
  red: "#ffe4e6",
  "light-red": "#ffe4e6",
  "medium-red": "#fecdd3",
  green: "#dcfce7",
  "light-green": "#dcfce7",
  "medium-green": "#bbf7d0",
  blue: "#dbeafe",
  "light-blue": "#dbeafe",
  "medium-blue": "#bfdbfe",
  purple: "#f3e8ff",
  "light-purple": "#f3e8ff",
  "medium-purple": "#e9d5ff",
  gray: "#f1f5f9",
  grey: "#f1f5f9",
  "light-gray": "#f1f5f9",
  "medium-gray": "#e2e8f0",
};

const feishuImportState = {
  activeTab: "link",
  fetching: false,
  sourcePayload: null,
  pendingAssets: new Map(),
  pendingTxtCards: new Map(),
  localImageLookup: new Map(),
  previewDirtyByUser: false,
};

function defaultFeishuAdaptRules() {
  return {
    titleMode: "h1",
    headingCap: "keep",
    calloutMode: "quote",
    linkMode: "text",
    keepHighlight: true,
    keepColor: true,
    keepUnderline: true,
    todoEmoji: true,
    compactBlank: true,
    customReplacements: "",
  };
}

function normalizeFeishuAdaptRules(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    titleMode: ["h1", "shift", "strip"].includes(src.titleMode) ? src.titleMode : "h1",
    headingCap: ["keep", "all-h2"].includes(src.headingCap) ? src.headingCap : "keep",
    calloutMode: ["quote", "highlight", "plain"].includes(src.calloutMode) ? src.calloutMode : "quote",
    linkMode: ["text", "markdown", "append"].includes(src.linkMode) ? src.linkMode : "text",
    keepHighlight: src.keepHighlight !== false,
    keepColor: src.keepColor !== false,
    keepUnderline: src.keepUnderline !== false,
    todoEmoji: src.todoEmoji !== false,
    compactBlank: src.compactBlank !== false,
    customReplacements: String(src.customReplacements || "").slice(0, 4000),
  };
}

function loadStoredFeishuAdaptRules() {
  try {
    const raw = localStorage.getItem(FEISHU_RULES_STORAGE_KEY);
    return raw ? normalizeFeishuAdaptRules(JSON.parse(raw)) : defaultFeishuAdaptRules();
  } catch {
    return defaultFeishuAdaptRules();
  }
}

function saveStoredFeishuAdaptRules(rules) {
  try {
    localStorage.setItem(FEISHU_RULES_STORAGE_KEY, JSON.stringify(normalizeFeishuAdaptRules(rules)));
  } catch { /* ignore */ }
}

function applyFeishuRulesToUi(rules = loadStoredFeishuAdaptRules()) {
  const r = normalizeFeishuAdaptRules(rules);
  if (els.feishuRuleTitleMode) els.feishuRuleTitleMode.value = r.titleMode;
  if (els.feishuRuleHeadingCap) els.feishuRuleHeadingCap.value = r.headingCap;
  if (els.feishuRuleCalloutMode) els.feishuRuleCalloutMode.value = r.calloutMode;
  if (els.feishuRuleLinkMode) els.feishuRuleLinkMode.value = r.linkMode;
  if (els.feishuRuleKeepHighlight) els.feishuRuleKeepHighlight.checked = r.keepHighlight;
  if (els.feishuRuleKeepColor) els.feishuRuleKeepColor.checked = r.keepColor;
  if (els.feishuRuleKeepUnderline) els.feishuRuleKeepUnderline.checked = r.keepUnderline;
  if (els.feishuRuleTodoEmoji) els.feishuRuleTodoEmoji.checked = r.todoEmoji;
  if (els.feishuRuleCompactBlank) els.feishuRuleCompactBlank.checked = r.compactBlank;
  if (els.feishuCustomReplaceInput) els.feishuCustomReplaceInput.value = r.customReplacements;
}

function readFeishuRulesFromUi() {
  return normalizeFeishuAdaptRules({
    titleMode: els.feishuRuleTitleMode?.value,
    headingCap: els.feishuRuleHeadingCap?.value,
    calloutMode: els.feishuRuleCalloutMode?.value,
    linkMode: els.feishuRuleLinkMode?.value,
    keepHighlight: els.feishuRuleKeepHighlight?.checked,
    keepColor: els.feishuRuleKeepColor?.checked,
    keepUnderline: els.feishuRuleKeepUnderline?.checked,
    todoEmoji: els.feishuRuleTodoEmoji?.checked,
    compactBlank: els.feishuRuleCompactBlank?.checked,
    customReplacements: els.feishuCustomReplaceInput?.value || "",
  });
}

function parseCssColorToHex(value, isBackground = false) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw || raw === "transparent" || raw === "inherit" || raw === "initial" || raw === "none") return "";
  const namedMap = isBackground ? FEISHU_BG_COLOR_MAP : FEISHU_TEXT_COLOR_MAP;
  if (namedMap[raw]) return namedMap[raw];

  let r;
  let g;
  let b;
  let a = 1;
  const hex6 = raw.match(/^#([0-9a-f]{6})$/i);
  const hex3 = raw.match(/^#([0-9a-f]{3})$/i);
  const rgba = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*[,/]\s*([0-9.]+))?\s*\)$/);
  if (hex6) {
    r = Number.parseInt(hex6[1].slice(0, 2), 16);
    g = Number.parseInt(hex6[1].slice(2, 4), 16);
    b = Number.parseInt(hex6[1].slice(4, 6), 16);
  } else if (hex3) {
    r = Number.parseInt(hex3[1][0] + hex3[1][0], 16);
    g = Number.parseInt(hex3[1][1] + hex3[1][1], 16);
    b = Number.parseInt(hex3[1][2] + hex3[1][2], 16);
  } else if (rgba) {
    r = clamp(Number(rgba[1]), 0, 255);
    g = clamp(Number(rgba[2]), 0, 255);
    b = clamp(Number(rgba[3]), 0, 255);
    a = rgba[4] !== undefined ? clamp(Number(rgba[4]), 0, 1) : 1;
  } else {
    return "";
  }
  if (a < 0.08) return "";

  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;

  if (isBackground) {
    // 排除纯白或极浅页面底色；若带透明度（如飞书荧光笔 rgba(255, 246, 122, 0.8)），按白底混合出柔和实色
    if (a < 1) {
      r = Math.round(r * a + 255 * (1 - a));
      g = Math.round(g * a + 255 * (1 - a));
      b = Math.round(b * a + 255 * (1 - a));
    }
    const blendedLum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const blendedSat = Math.max(r, g, b) === 0 ? 0 : (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b);
    if (blendedLum > 0.97 && blendedSat < 0.06) return "";
  } else {
    // 排除飞书默认正文黑灰字（如 #1f2329 / rgb(31,35,41) / #000000），只保留真正着色的强调文字
    if (lum < 0.28 && (sat < 0.28 || maxC - minC <= 18)) return "";
  }

  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function unescapeFeishuMarkdownEscapes(text) {
  // 还原飞书导出或 lark-cli 转义的标点，但保留代码块原样
  const segments = String(text || "").split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return segments
    .map((segment, index) => {
      if (index % 2 === 1) return segment;
      return segment.replace(/\\([\\`*_\[\]$~<#+\->|!()])/g, "$1");
    })
    .join("");
}

function applyCustomReplacementLines(markdown, customRulesText) {
  const lines = String(customRulesText || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("//") && line.includes("=>"));
  let out = markdown;
  for (const line of lines) {
    const arrow = line.indexOf("=>");
    const rawPattern = line.slice(0, arrow).trim();
    const rawReplacement = line.slice(arrow + 2).replace(/^\s/, "").replace(/\\n/g, "\n");
    if (!rawPattern) continue;
    const regexMatch = rawPattern.match(/^\/(.+)\/([gimsuy]*)$/);
    if (regexMatch) {
      try {
        const flags = regexMatch[2].includes("g") ? regexMatch[2] : `${regexMatch[2]}g`;
        const re = new RegExp(regexMatch[1], flags);
        out = out.replace(re, rawReplacement);
      } catch {
        // Ignore invalid user regex while typing
      }
    } else {
      out = out.split(rawPattern).join(rawReplacement);
    }
  }
  return out;
}

function formatHeadingPrefix(level, rules, isDocTitle = false) {
  if (isDocTitle) {
    return rules.titleMode === "strip" ? "" : "# ";
  }
  if (rules.headingCap === "all-h2") return "## ";
  let effective = clamp(Number(level) || 2, 1, 6);
  if (rules.titleMode === "shift") effective = Math.min(6, effective + 1);
  if (effective === 1) return "# ";
  if (effective === 2) return "## ";
  return "### ";
}

function wrapWriteThenPublishInlineStyles(text, styleState, rules) {
  let out = String(text || "");
  if (!out || !out.trim()) return out;
  // 把首尾空格留在标记外部，防止 ** 文字 ** 失效
  const lead = out.match(/^\s*/)?.[0] || "";
  const trail = out.match(/\s*$/)?.[0] || "";
  let core = out.slice(lead.length, out.length - trail.length);
  if (!core) return out;

  if (styleState.code) {
    return `${lead}\`${core.replace(/`/g, "ˋ")}\`${trail}`;
  }
  if (styleState.bold) core = `**${core}**`;
  if (styleState.italic) core = `*${core}*`;
  if (styleState.underline && rules.keepUnderline) {
    core = `{{underline:solid|${core}}}`;
  }
  if (styleState.color && rules.keepColor) {
    core = `{{color:${styleState.color}|${core}}}`;
  }
  if (styleState.bgColor && rules.keepHighlight) {
    core = `{{bg:${styleState.bgColor}|${core}}}`;
  }
  return `${lead}${core}${trail}`;
}

function formatLinkByRule(label, href, rules) {
  const cleanLabel = String(label || "").trim();
  const cleanHref = String(href || "").trim();
  if (!cleanHref || cleanHref.startsWith("javascript:")) return cleanLabel;
  const display = cleanLabel || cleanHref;
  if (rules.linkMode === "text") return display;
  if (rules.linkMode === "append") {
    return display === cleanHref ? cleanHref : `${display} (${cleanHref})`;
  }
  return `[${display}](${cleanHref})`;
}

/**
 * 把飞书 DocxXML、飞书剪贴板富文本 HTML 或通用网页 HTML 适配成「写了就发」原生排版语法。
 */
function convertFeishuXmlOrHtmlToMarkdown(rawInput, rules, context = {}) {
  if (typeof DOMParser === "undefined") return String(rawInput || "");
  // 将自闭合的飞书扩展标签规范化，避免 HTML 解析器把后续兄弟节点吞进自闭合标签内部
  const normalizedXml = String(rawInput || "")
    .replace(/<(img|source|hr|br)\b([^>]*?)\/>/gi, "<$1$2>")
    .replace(/<(cite|whiteboard)\b([^>]*?)\/>/gi, "<$1$2></$1>");

  const parser = new DOMParser();
  const doc = parser.parseFromString(`<!doctype html><html><body>${normalizedXml}</body></html>`, "text/html");
  doc.querySelectorAll("script, style, noscript, svg, nav, footer").forEach((el) => el.remove());

  // 如果是完整网页 HTML，优先抽取正文容器
  const root = doc.querySelector("[data-lark-record-data], .lark-editor-core, article, main, [role='main']") || doc.body;
  let docTitleEmitted = false;
  const blocks = [];

  function extractInlineStyle(el, inherited = {}) {
    const next = { ...inherited };
    const tag = el.tagName?.toLowerCase() || "";
    if (tag === "b" || tag === "strong") next.bold = true;
    if (tag === "i" || tag === "em") next.italic = true;
    if (tag === "u" || tag === "ins") next.underline = true;
    if (tag === "code" && el.parentElement?.tagName?.toLowerCase() !== "pre") next.code = true;
    if (tag === "mark") next.bgColor = next.bgColor || "#fff3a3";

    const attrTextColor = el.getAttribute?.("text-color") || el.getAttribute?.("color") || "";
    if (attrTextColor) {
      const mapped = parseCssColorToHex(attrTextColor, false);
      if (mapped) next.color = mapped;
    }
    const attrBgColor = el.getAttribute?.("background-color") || "";
    if (attrBgColor) {
      const mappedBg = parseCssColorToHex(attrBgColor, true);
      if (mappedBg) next.bgColor = mappedBg;
    }

    const styleAttr = el.getAttribute?.("style") || "";
    if (styleAttr) {
      const fw = styleAttr.match(/font-weight\s*:\s*([a-z0-9]+)/i)?.[1];
      if (fw && (fw === "bold" || fw === "bolder" || Number(fw) >= 600)) next.bold = true;
      if (/font-style\s*:\s*italic/i.test(styleAttr)) next.italic = true;
      if (/text-decoration(?:-line)?\s*:[^;]*underline/i.test(styleAttr)) next.underline = true;
      const cssColor = styleAttr.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1];
      if (cssColor) {
        const mapped = parseCssColorToHex(cssColor, false);
        if (mapped) next.color = mapped;
      }
      const cssBg = styleAttr.match(/background(?:-color)?\s*:\s*([^;]+)/i)?.[1];
      if (cssBg) {
        const mappedBg = parseCssColorToHex(cssBg, true);
        if (mappedBg) next.bgColor = mappedBg;
      }
    }
    if (el.classList?.contains("lark-text-underline")) next.underline = true;
    return next;
  }

  function registerInlineImageDataUrl(src, alt) {
    if (!src) return "";
    if (src.startsWith("data:image/")) {
      const key = `feishu_paste_img_${feishuImportState.pendingAssets.size}`;
      feishuImportState.pendingAssets.set(key, { key, name: alt || "粘贴图片.png", dataUrl: src });
      return `\n\n[[image:${key}]]\n\n`;
    }
    const localHit = feishuImportState.localImageLookup.get(normalizeObsidianImagePath(src));
    if (localHit) {
      return `\n\n[[image:${localHit}]]\n\n`;
    }
    return alt ? `![${alt}](${src})` : "";
  }

  function serializeInline(node, styleState = {}) {
    if (!node) return "";
    if (node.nodeType === 3) {
      const text = node.nodeValue.replace(/\u00a0/g, " ");
      return wrapWriteThenPublishInlineStyles(text, styleState, rules);
    }
    if (node.nodeType !== 1) return "";
    const el = node;
    const tag = el.tagName.toLowerCase();

    if (tag === "br") return "\n";
    if (tag === "img") {
      const assetKey = el.getAttribute("data-import-asset");
      if (assetKey) return `\n\n[[image:${assetKey}]]\n\n`;
      const src = el.getAttribute("src") || el.getAttribute("href") || "";
      const alt = el.getAttribute("alt") || el.getAttribute("caption") || "";
      return registerInlineImageDataUrl(src, alt);
    }
    if (tag === "source") {
      const txtKey = el.getAttribute("data-import-txt");
      if (txtKey) return `\n\n[[image:${txtKey}]]\n\n`;
      const name = el.getAttribute("name") || "附件";
      return `📎 ${name}`;
    }
    if (tag === "latex") {
      return `\`${el.textContent.trim()}\``;
    }
    if (tag === "cite") {
      const text = el.textContent.trim();
      return text ? `《${text}》` : "";
    }
    if (tag === "a") {
      const href = el.getAttribute("href") || "";
      const nextStyle = extractInlineStyle(el, styleState);
      const inner = Array.from(el.childNodes).map((child) => serializeInline(child, nextStyle)).join("");
      return formatLinkByRule(inner || href, href, rules);
    }

    const nextStyle = extractInlineStyle(el, styleState);
    return Array.from(el.childNodes).map((child) => serializeInline(child, nextStyle)).join("");
  }

  function serializeTable(tableEl) {
    const rows = Array.from(tableEl.querySelectorAll("tr"));
    if (!rows.length) return "";
    const matrix = rows.map((tr) =>
      Array.from(tr.querySelectorAll(":scope > th, :scope > td")).map((cell) =>
        serializeInline(cell)
          .replace(/\s*\n+\s*/g, " ")
          .replace(/\|/g, "｜")
          .trim(),
      ),
    ).filter((r) => r.length > 0);
    if (!matrix.length) return "";
    const colCount = Math.max(...matrix.map((r) => r.length));
    if (colCount < 1) return "";
    const padRow = (r) => Array.from({ length: colCount }, (_, i) => r[i] || "");
    const header = padRow(matrix[0]);
    const divider = Array.from({ length: colCount }, () => "---");
    const body = matrix.slice(1).map(padRow);
    return [
      `| ${header.join(" | ")} |`,
      `| ${divider.join(" | ")} |`,
      ...body.map((r) => `| ${r.join(" | ")} |`),
    ].join("\n");
  }

  function serializeList(listEl) {
    const ordered = listEl.tagName.toLowerCase() === "ol";
    const startNum = Number(listEl.getAttribute("seq") || listEl.getAttribute("start")) || 1;
    const lines = [];
    let index = 0;
    for (const child of Array.from(listEl.children)) {
      if (child.tagName.toLowerCase() !== "li") continue;
      // 分离嵌套子列表
      const clone = child.cloneNode(true);
      const nestedLists = Array.from(clone.querySelectorAll(":scope > ul, :scope > ol"));
      nestedLists.forEach((n) => n.remove());
      const itemText = serializeInline(clone).replace(/\n+/g, " ").trim();
      const checkbox = child.querySelector?.(":scope > input[type='checkbox']");
      let prefix = ordered ? `${startNum + index}. ` : "- ";
      if (checkbox) {
        const done = checkbox.checked || checkbox.hasAttribute("checked");
        prefix = rules.todoEmoji ? `- ${done ? "✅" : "⬜"} ` : "- ";
      }
      if (itemText) lines.push(`${prefix}${itemText}`);
      for (const realNested of Array.from(child.querySelectorAll(":scope > ul, :scope > ol"))) {
        const sub = serializeList(realNested);
        if (sub) lines.push(sub);
      }
      index += 1;
    }
    return lines.join("\n");
  }

  function serializeCallout(calloutEl) {
    const emoji = calloutEl.getAttribute("emoji")
      || calloutEl.querySelector?.(".callout-block-emoji, [data-emoji]")?.textContent?.trim()
      || "💡";
    const bgAttr = calloutEl.getAttribute("background-color") || "";
    const bgHex = parseCssColorToHex(bgAttr, true) || "#fff3a3";
    const innerLines = [];
    for (const child of Array.from(calloutEl.childNodes)) {
      const text = (child.nodeType === 1 && ["ul", "ol"].includes(child.tagName.toLowerCase()))
        ? serializeList(child)
        : serializeInline(child);
      text.split("\n").map((l) => l.trim()).filter(Boolean).forEach((l) => {
        if (l !== emoji) innerLines.push(l);
      });
    }
    if (!innerLines.length) return "";
    const firstWithEmoji = innerLines[0].startsWith(emoji) ? innerLines[0] : `${emoji} ${innerLines[0]}`;
    const allLines = [firstWithEmoji, ...innerLines.slice(1)];

    if (rules.calloutMode === "quote") {
      return allLines.map((line) => `> ${line}`).join("\n");
    }
    if (rules.calloutMode === "highlight") {
      return allLines.map((line) => `{{bg:${bgHex}|${line}}}`).join("\n");
    }
    return allLines.join("\n");
  }

  function walkBlock(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      const t = node.nodeValue.trim();
      if (t) blocks.push(t);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node;
    const tag = el.tagName.toLowerCase();

    if (tag === "title") {
      const titleText = serializeInline(el).replace(/\s+/g, " ").trim();
      docTitleEmitted = true;
      const prefix = formatHeadingPrefix(1, rules, true);
      if (prefix && titleText) blocks.push(`${prefix}${titleText}`);
      return;
    }

    const headingMatch = tag.match(/^h([1-9])$/);
    if (headingMatch || el.classList?.contains("heading-block")) {
      const level = headingMatch ? Number(headingMatch[1]) : 2;
      const text = serializeInline(el).replace(/\s*\n+\s*/g, " ").trim();
      if (!text) return;
      const treatAsDocTitle = !docTitleEmitted && level === 1 && blocks.length === 0;
      if (treatAsDocTitle) docTitleEmitted = true;
      const prefix = formatHeadingPrefix(level, rules, treatAsDocTitle);
      if (prefix) blocks.push(`${prefix}${text}`);
      return;
    }

    if (tag === "callout" || el.classList?.contains("callout-block") || el.hasAttribute?.("data-callout")) {
      const rendered = serializeCallout(el);
      if (rendered) blocks.push(rendered);
      return;
    }

    if (tag === "checkbox" || el.classList?.contains("todo-block")) {
      const done = el.getAttribute("done") === "true" || Boolean(el.querySelector?.("input[checked]"));
      const text = serializeInline(el).replace(/\s*\n+\s*/g, " ").trim();
      if (text) {
        blocks.push(rules.todoEmoji ? `- ${done ? "✅" : "⬜"} ${text}` : `- ${text}`);
      }
      return;
    }

    if (tag === "blockquote" || el.classList?.contains("quote-container")) {
      const quoteLines = [];
      const text = serializeInline(el);
      text.split("\n").map((l) => l.trim()).filter(Boolean).forEach((l) => quoteLines.push(`> ${l}`));
      if (quoteLines.length) blocks.push(quoteLines.join("\n"));
      return;
    }

    if (tag === "pre") {
      const codeText = (el.querySelector("code") || el).textContent.replace(/\r\n/g, "\n").replace(/\n$/, "");
      const lang = el.getAttribute("lang") || "";
      blocks.push(`\`\`\`${lang}\n${codeText}\n\`\`\``);
      return;
    }

    if (tag === "table") {
      const tbl = serializeTable(el);
      if (tbl) blocks.push(tbl);
      return;
    }

    if (tag === "ul" || tag === "ol") {
      const lst = serializeList(el);
      if (lst) blocks.push(lst);
      return;
    }

    if (tag === "hr") {
      blocks.push("---");
      return;
    }

    if (tag === "img" || tag === "source") {
      const inlineMedia = serializeInline(el).trim();
      if (inlineMedia) blocks.push(inlineMedia);
      return;
    }

    if (tag === "grid") {
      Array.from(el.children).forEach((col) => {
        Array.from(col.childNodes).forEach(walkBlock);
      });
      return;
    }

    if (tag === "p" || el.classList?.contains("ace-line")) {
      const lineText = serializeInline(el).trim();
      if (lineText) blocks.push(lineText);
      return;
    }

    // 通用容器节点：如果有块级子元素就继续向下遍历，否则按段落合并行内元素
    const hasBlockChild = Array.from(el.children).some((c) =>
      /^(p|div|section|article|main|blockquote|callout|pre|ul|ol|table|h[1-9]|title|hr|grid|column|checkbox|figure)$/i.test(c.tagName),
    );
    if (hasBlockChild) {
      Array.from(el.childNodes).forEach(walkBlock);
    } else {
      const text = serializeInline(el).trim();
      if (text) blocks.push(text);
    }
  }

  if (context.externalTitle && !/<title\b/i.test(normalizedXml)) {
    docTitleEmitted = true;
    const prefix = formatHeadingPrefix(1, rules, true);
    if (prefix) blocks.push(`${prefix}${String(context.externalTitle).trim()}`);
  }

  Array.from(root.childNodes).forEach(walkBlock);
  return blocks.join("\n\n");
}

/**
 * 适配纯 Markdown / 飞书导出 Markdown（含 ==高亮==、<u>、<mark>、任务列表、标题映射、链接净化与本地图片关联）。
 */
function adaptMarkdownWithFeishuRules(rawMarkdown, rules, externalTitle = "") {
  let text = String(rawMarkdown || "").replace(/\r\n/g, "\n");

  // 剥离 YAML Frontmatter（提取其中的 title）
  let frontmatterTitle = "";
  const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n+/);
  if (fmMatch) {
    const titleLine = fmMatch[1].match(/^title\s*:\s*(.+)$/m);
    if (titleLine) frontmatterTitle = titleLine[1].trim().replace(/^["']|["']$/g, "");
    text = text.slice(fmMatch[0].length);
  }

  // 如果包含飞书 DocxXML 扩展块标签（如 <title>、<callout>、<checkbox>、<grid>），交给 XML/HTML AST 转换器处理
  if (/<(?:title|callout|checkbox|grid|table|blockquote)\b/i.test(text) && /<\/(?:title|callout|checkbox|grid|table|blockquote)>/i.test(text)) {
    return postProcessAdaptedMarkdown(
      convertFeishuXmlOrHtmlToMarkdown(text, rules, { externalTitle: frontmatterTitle || externalTitle }),
      rules,
    );
  }

  text = unescapeFeishuMarkdownEscapes(text);

  // 飞书 ::: callout 语法适配
  text = text.replace(/^:::\s*(?:callout|tip|info|warning|note)([^\n]*)\n([\s\S]*?)\n:::\s*$/gm, (_, meta, body) => {
    const emoji = meta.trim().match(/^\S+/)?.[0] || "💡";
    const lines = body.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return "";
    const all = [`${emoji} ${lines[0]}`, ...lines.slice(1)];
    if (rules.calloutMode === "quote") return all.map((l) => `> ${l}`).join("\n");
    if (rules.calloutMode === "highlight") return all.map((l) => `{{bg:#fff3a3|${l}}}`).join("\n");
    return all.join("\n");
  });

  // 按代码块切片，只在非代码块里转换行内标签和标题/链接/任务
  const parts = text.split(/(```[\s\S]*?```)/g);
  let firstH1Seen = false;

  if ((frontmatterTitle || externalTitle) && !/^#\s+/m.test(text)) {
    firstH1Seen = true;
    const prefix = formatHeadingPrefix(1, rules, true);
    if (prefix) parts.unshift(`${prefix}${frontmatterTitle || externalTitle}\n\n`);
  }

  const transformed = parts.map((chunk) => {
    if (chunk.startsWith("```")) return chunk;
    let seg = chunk;

    // <u>下划线</u>
    seg = seg.replace(/<u>([\s\S]*?)<\/u>/gi, (_, inner) =>
      rules.keepUnderline ? `{{underline:solid|${inner.trim()}}}` : inner,
    );
    // <mark>高亮</mark> 与 ==高亮==
    seg = seg.replace(/<mark[^>]*>([\s\S]*?)<\/mark>/gi, (_, inner) =>
      rules.keepHighlight ? `{{bg:#fff3a3|${inner.trim()}}}` : inner,
    );
    seg = seg.replace(/==([^=\n]+)==/g, (_, inner) =>
      rules.keepHighlight ? `{{bg:#fff3a3|${inner.trim()}}}` : inner,
    );
    // <span text-color="..." background-color="..." style="...">
    seg = seg.replace(/<(?:span|font)\b([^>]*)>([\s\S]*?)<\/(?:span|font)>/gi, (_, attrs, inner) => {
      let result = inner;
      const bgAttr = attrs.match(/background-color\s*=\s*"([^"]+)"/i)?.[1]
        || attrs.match(/background(?:-color)?\s*:\s*([^;"]+)/i)?.[1];
      const colorAttr = attrs.match(/(?:text-color|color)\s*=\s*"([^"]+)"/i)?.[1]
        || attrs.match(/(?:^|[;"])\s*color\s*:\s*([^;"]+)/i)?.[1];
      const cHex = parseCssColorToHex(colorAttr, false);
      const bHex = parseCssColorToHex(bgAttr, true);
      if (cHex && rules.keepColor) result = `{{color:${cHex}|${result}}}`;
      if (bHex && rules.keepHighlight) result = `{{bg:${bHex}|${result}}}`;
      return result;
    });

    // 本地随传图片引用匹配 ![alt](path) -> [[image:local_key]]
    seg = seg.replace(/!\[([^\]]*)\]\((?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)/g, (whole, _alt, p1, p2) => {
      const refPath = normalizeObsidianImagePath(p1 || p2 || "");
      const baseName = refPath.split("/").pop() || "";
      const hitKey = feishuImportState.localImageLookup.get(refPath) || feishuImportState.localImageLookup.get(baseName);
      return hitKey ? `[[image:${hitKey}]]` : whole;
    });

    // 普通超链接（负向前瞻排除图片 ![]()）
    seg = seg.replace(/(?<!!)\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) =>
      formatLinkByRule(label, url, rules),
    );

    // 逐行处理标题层级和待办勾选框
    seg = seg
      .split("\n")
      .map((line) => {
        const todo = line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.+)$/);
        if (todo) {
          const done = todo[2].toLowerCase() === "x";
          return rules.todoEmoji
            ? `${todo[1]}- ${done ? "✅" : "⬜"} ${todo[3]}`
            : `${todo[1]}- ${todo[3]}`;
        }
        const h = line.match(/^(#{1,6})\s+(.+)$/);
        if (h) {
          const level = h[1].length;
          const isDocTitle = !firstH1Seen && level === 1;
          if (isDocTitle) firstH1Seen = true;
          const prefix = formatHeadingPrefix(level, rules, isDocTitle);
          return prefix ? `${prefix}${h[2].trim()}` : "";
        }
        return line;
      })
      .join("\n");

    return seg;
  }).join("");

  return postProcessAdaptedMarkdown(transformed, rules);
}

function postProcessAdaptedMarkdown(markdown, rules) {
  let out = String(markdown || "").replace(/\r\n/g, "\n");
  out = applyCustomReplacementLines(out, rules.customReplacements);
  if (rules.compactBlank) {
    out = out.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n");
  }
  return out.trim();
}

function adaptCurrentImportSource() {
  const rules = readFeishuRulesFromUi();
  saveStoredFeishuAdaptRules(rules);
  const payload = feishuImportState.sourcePayload;
  if (!payload || !String(payload.content || "").trim()) {
    updateFeishuImportButtonsState();
    return "";
  }
  let adapted = "";
  if (payload.sourceType === "feishu-xml" || payload.sourceType === "feishu-html" || payload.sourceType === "html") {
    adapted = postProcessAdaptedMarkdown(
      convertFeishuXmlOrHtmlToMarkdown(payload.content, rules, { externalTitle: payload.title || "" }),
      rules,
    );
  } else {
    adapted = adaptMarkdownWithFeishuRules(payload.content, rules, payload.title || "");
  }
  if (els.feishuAdaptedPreviewInput) {
    els.feishuAdaptedPreviewInput.value = adapted;
  }
  feishuImportState.previewDirtyByUser = false;
  refreshFeishuAdaptStats();
  updateFeishuImportButtonsState();
  return adapted;
}

function refreshFeishuAdaptStats() {
  if (!els.feishuAdaptStats) return;
  const text = String(els.feishuAdaptedPreviewInput?.value || "").trim();
  if (!text) {
    els.feishuAdaptStats.textContent = "等待读取链接或粘贴内容…";
    return;
  }
  const plainChars = text.replace(/\[\[image:[^\]]+\]\]/g, "").replace(/\s+/g, "").length;
  const imgRefs = [...text.matchAll(/\[\[image:([\w-]+)\]\]/g)].map((m) => m[1]);
  const imgCount = imgRefs.filter((k) => feishuImportState.pendingAssets.has(k) || state.images[k]).length;
  const txtCount = imgRefs.filter((k) => feishuImportState.pendingTxtCards.has(k)).length;
  const parts = [`约 ${plainChars} 字`];
  if (imgCount) parts.push(`内嵌图片 ${imgCount} 张`);
  if (txtCount) parts.push(`TXT 附件展示卡 ${txtCount} 张`);
  els.feishuAdaptStats.textContent = `已适配为写了就发格式 · ${parts.join(" · ")}`;
}

function updateFeishuImportButtonsState() {
  const hasContent = Boolean(String(els.feishuAdaptedPreviewInput?.value || "").trim());
  const busy = feishuImportState.fetching;
  if (els.feishuInsertAtCursorBtn) {
    els.feishuInsertAtCursorBtn.disabled = !hasContent || busy || isBuiltInProjectId(state.currentProjectId);
  }
  if (els.feishuImportNewDraftBtn) {
    els.feishuImportNewDraftBtn.disabled = !hasContent || busy;
  }
}

function setFeishuLinkStatus(message, tone = "") {
  if (!els.feishuLinkStatus) return;
  els.feishuLinkStatus.textContent = message;
  els.feishuLinkStatus.classList.toggle("is-error", tone === "error");
  els.feishuLinkStatus.classList.toggle("is-ready", tone === "ready");
}

function switchImportModalTab(tab) {
  const nextTab = ["link", "markdown", "zip"].includes(tab) ? tab : "link";
  feishuImportState.activeTab = nextTab;
  els.importModeTabButtons.forEach((btn) => {
    const active = btn.dataset.importTab === nextTab;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", String(active));
  });
  if (els.importTabLinkPanel) els.importTabLinkPanel.hidden = nextTab !== "link";
  if (els.importTabMarkdownPanel) els.importTabMarkdownPanel.hidden = nextTab !== "markdown";
  if (els.importTabZipPanel) els.importTabZipPanel.hidden = nextTab !== "zip";
  if (els.feishuAdaptWorkbench) els.feishuAdaptWorkbench.hidden = nextTab === "zip";
}

async function probeLocalLinkImportService() {
  try {
    const response = await fetch(livePhotoApiUrl("/api/import/status"), { cache: "no-store" });
    if (response.ok) {
      const status = await response.json();
      if (status?.ok) {
        setFeishuLinkStatus(status.message, "ready");
        return true;
      }
    }
  } catch { /* standalone offline mode */ }
  if (window.location.protocol === "file:") {
    setFeishuLinkStatus(
      "当前为单文件直开模式：公开 .md 链接可直接读取；私密飞书文档可在飞书页面按 ⌘A → ⌘C 复制全文，切到「Markdown / 飞书粘贴」直接无损适配（或运行 npm start 启用 lark-cli 直连）。",
      "",
    );
  }
  return false;
}

async function fetchAndAdaptFromLink() {
  const url = String(els.feishuLinkInput?.value || "").trim();
  if (!url) {
    setFeishuLinkStatus("请先粘贴飞书链接或在线 Markdown 链接。", "error");
    els.feishuLinkInput?.focus();
    return;
  }
  if (!/^https?:\/\//i.test(url)) {
    setFeishuLinkStatus("请输入以 http:// 或 https:// 开头的有效链接。", "error");
    return;
  }
  feishuImportState.fetching = true;
  if (els.feishuLinkFetchBtn) els.feishuLinkFetchBtn.disabled = true;
  updateFeishuImportButtonsState();
  setFeishuLinkStatus("正在读取链接并解析飞书文档结构与图片…");

  try {
    let payload = null;
    try {
      const response = await fetch(livePhotoApiUrl("/api/import/link"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok || !json.ok) {
        throw new Error(json.error || `链接读取失败（HTTP ${response.status}）`);
      }
      payload = json;
    } catch (serviceError) {
      // 如果本机 server.py 没启动（例如单文件 HTML 直开），尝试纯前端直接请求允许 CORS 的公开 .md 链接
      const isNetworkRefused = /Failed to fetch|NetworkError|Load failed/i.test(String(serviceError?.message || ""));
      if (!isNetworkRefused) throw serviceError;
      try {
        const direct = await fetch(url);
        if (!direct.ok) throw new Error(`HTTP ${direct.status}`);
        const ct = (direct.headers.get("content-type") || "").toLowerCase();
        const rawText = await direct.text();
        payload = {
          ok: true,
          provider: "browser-direct",
          source_type: ct.includes("html") ? "html" : "markdown",
          title: "",
          content: rawText,
          assets: [],
          txt_attachments: [],
        };
      } catch {
        throw new Error(
          "浏览器无法跨域直连该飞书链接：你只需在飞书页面按 ⌘A → ⌘C 复制全文，切到上方「Markdown / 飞书粘贴」标签页按 ⌘V，即可完整适配飞书格式！（或在项目目录运行 npm start 启用 lark-cli 一键拉取）",
        );
      }
    }

    feishuImportState.pendingAssets.clear();
    feishuImportState.pendingTxtCards.clear();
    for (const asset of payload.assets || []) {
      if (asset?.key && asset?.dataUrl) {
        feishuImportState.pendingAssets.set(asset.key, asset);
      }
    }
    for (const txtItem of payload.txt_attachments || []) {
      if (txtItem?.key) {
        feishuImportState.pendingTxtCards.set(txtItem.key, txtItem);
      }
    }

    feishuImportState.sourcePayload = {
      sourceType: payload.source_type || "markdown",
      title: payload.title || "",
      content: payload.content || "",
    };
    adaptCurrentImportSource();
    const providerLabel = payload.provider === "lark-cli"
      ? "已通过本机 lark-cli 拉取飞书原文与内嵌素材"
      : payload.provider === "feishu-public"
        ? "已读取飞书公开文档内容"
        : "已读取链接内容并完成格式适配";
    setFeishuLinkStatus(`${providerLabel}；可在下方自定义规则或直接微调预览。`, "ready");
  } catch (error) {
    setFeishuLinkStatus(error?.message || "链接导入失败，请检查链接权限。", "error");
  } finally {
    feishuImportState.fetching = false;
    if (els.feishuLinkFetchBtn) els.feishuLinkFetchBtn.disabled = false;
    updateFeishuImportButtonsState();
  }
}

async function handleMarkdownFilesUpload(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length) return;
  const docFile = files.find((f) => /\.(?:md|markdown|txt)$/i.test(f.name) || /^text\//i.test(f.type));
  const imgFiles = files.filter((f) => f !== docFile && isImageFile(f));

  feishuImportState.pendingAssets.clear();
  feishuImportState.pendingTxtCards.clear();
  feishuImportState.localImageLookup.clear();

  for (const [idx, imgFile] of imgFiles.entries()) {
    const dataUrl = await readFileAsDataURL(imgFile);
    const key = `local_md_img_${idx}`;
    feishuImportState.pendingAssets.set(key, { key, name: imgFile.name || `图片-${idx + 1}`, dataUrl });
    const normFull = normalizeObsidianImagePath(imgFile.webkitRelativePath || imgFile.name);
    const normBase = normalizeObsidianImagePath(imgFile.name);
    if (normFull) feishuImportState.localImageLookup.set(normFull, key);
    if (normBase) feishuImportState.localImageLookup.set(normBase, key);
  }

  if (!docFile) {
    setFeishuLinkStatus("未找到 .md 或 .txt 文件，请选择 Markdown 文档。", "error");
    return;
  }

  const rawText = await docFile.text();
  if (els.markdownFileLabel) {
    els.markdownFileLabel.textContent = `已加载：${docFile.name}${imgFiles.length ? `（含 ${imgFiles.length} 张配图）` : ""}`;
  }
  if (els.feishuRawPasteInput) {
    els.feishuRawPasteInput.value = rawText;
  }
  feishuImportState.sourcePayload = {
    sourceType: "feishu-markdown",
    title: stripFileExtension(docFile.name),
    content: rawText,
  };
  switchImportModalTab("markdown");
  adaptCurrentImportSource();
}

function handleFeishuRawPasteEvent(event) {
  const htmlData = event.clipboardData?.getData("text/html") || "";
  const plainData = event.clipboardData?.getData("text/plain") || "";
  const looksRichFeishuOrHtml = Boolean(
    htmlData &&
    (/data-lark-record-data|ace-line|callout-block|lark-editor/i.test(htmlData) ||
      /<(?:h[1-6]|table|blockquote|mark|u|ul|ol|pre|strong|b|span)\b/i.test(htmlData)),
  );
  if (!looksRichFeishuOrHtml) return;
  // 保留文本框显示可读纯文本，但把底层适配源设为完整富文本 HTML，保留飞书高亮块、颜色、下划线和表格！
  event.preventDefault();
  if (els.feishuRawPasteInput) {
    els.feishuRawPasteInput.value = plainData || "（已读取剪贴板富文本内容）";
  }
  feishuImportState.pendingAssets.clear();
  feishuImportState.pendingTxtCards.clear();
  feishuImportState.sourcePayload = {
    sourceType: "feishu-html",
    title: "",
    content: htmlData,
  };
  adaptCurrentImportSource();
  if (els.feishuAdaptStats) {
    els.feishuAdaptStats.textContent = `${els.feishuAdaptStats.textContent}（已识别飞书富文本剪贴板）`;
  }
}

function materializePendingImportAssets(markdownText, targetImagesMap) {
  let finalMarkdown = String(markdownText || "");
  const keyToRealId = new Map();

  for (const [, matchKey] of finalMarkdown.matchAll(/\[\[image:([\w-]+)\]\]/g)) {
    if (keyToRealId.has(matchKey)) continue;
    if (feishuImportState.pendingAssets.has(matchKey)) {
      const asset = feishuImportState.pendingAssets.get(matchKey);
      const realId = createImportedImageId(keyToRealId.size);
      targetImagesMap[realId] = {
        src: asset.dataUrl,
        name: asset.name || "飞书导入图片",
        sourcePath: asset.name || "飞书导入图片",
        vaultPath: null,
        crop: null,
        layout: defaultNewImageLayout(),
      };
      keyToRealId.set(matchKey, realId);
    } else if (feishuImportState.pendingTxtCards.has(matchKey)) {
      const txtItem = feishuImportState.pendingTxtCards.get(matchKey);
      const realId = createImportedImageId(keyToRealId.size);
      const txtSettings = normalizeTxtCardSettings({
        enabled: true,
        fileName: txtItem.fileName || "提示词附件.txt",
        rawText: txtItem.rawText || "",
        byteSize: txtItem.byteSize || 0,
        showPreview: true,
        tagText: "提示词文档",
        remarkText: DEFAULT_TXT_REMARK,
      });
      targetImagesMap[realId] = {
        kind: "txt",
        src: renderTxtCardDataUrl(txtSettings),
        name: `${txtSettings.fileName} · 提示词展示卡`,
        txtSettings,
        crop: null,
        layout: defaultNewImageLayout(),
      };
      keyToRealId.set(matchKey, realId);
    }
  }

  for (const [tempKey, realId] of keyToRealId.entries()) {
    finalMarkdown = finalMarkdown.split(`[[image:${tempKey}]]`).join(`[[image:${realId}]]`);
  }
  return { content: finalMarkdown, importedMediaCount: keyToRealId.size };
}

async function importAdaptedContentAsNewDraft() {
  const rawPreview = String(els.feishuAdaptedPreviewInput?.value || "").trim();
  if (!rawPreview) return;
  if (saveState() === false) {
    setFeishuLinkStatus("当前草稿尚未保存，请先备份当前原稿后再导入新草稿。", "error");
    return;
  }
  if (state.projects.filter((item) => !isBuiltInProject(item)).length >= MAX_PROJECTS) {
    setFeishuLinkStatus(`本地草稿已满 ${MAX_PROJECTS} 篇，请先在左侧草稿栏备份清理旧稿后再新建导入。`, "error");
    return;
  }
  const nextImages = {};
  const { content, importedMediaCount } = materializePendingImportAssets(rawPreview, nextImages);
  const formData = {
    ...blankFormState(),
    appMode: state.appMode === "article" ? "article" : "cards",
    content,
    images: nextImages,
  };
  const created = createProject(formData);
  created.title = projectTitleFromData(formData);
  state.projects = [created, ...state.projects.filter((item) => !isBuiltInProject(item))];
  state.currentProjectId = created.id;
  saveProjectStore();
  applyForm(created.data);
  syncGuideReadOnlyMode();
  resetTextHistory();
  updateImageList();
  closePortableImportModal();
  await render();
  els.status.textContent = `已导入飞书/Markdown 新草稿「${created.title}」${importedMediaCount ? `（含 ${importedMediaCount} 项图片/附件）` : ""}`;
}

async function insertAdaptedContentAtCursor() {
  const rawPreview = String(els.feishuAdaptedPreviewInput?.value || "").trim();
  if (!rawPreview) return;
  if (isBuiltInProjectId(state.currentProjectId)) {
    await importAdaptedContentAsNewDraft();
    return;
  }
  const { content, importedMediaCount } = materializePendingImportAssets(rawPreview, state.images);
  const cursor = els.content.selectionStart ?? els.content.value.length;
  const end = els.content.selectionEnd ?? cursor;
  const prefix = cursor > 0 && !els.content.value.slice(0, cursor).endsWith("\n") ? "\n\n" : "";
  const suffix = end < els.content.value.length && !els.content.value.slice(end).startsWith("\n") ? "\n\n" : "";
  closePortableImportModal();
  insertAtRange(els.content, `${prefix}${content}${suffix}`, cursor, end);
  updateImageList();
  await render();
  els.status.textContent = `已将适配内容插入当前稿件${importedMediaCount ? `（含 ${importedMediaCount} 项图片/附件）` : ""}`;
}

function openPortableImportModal(initialTab = "link") {
  closeAccountMenu();
  if (els.downloadMenu) els.downloadMenu.open = false;
  portableImportReturnFocus = document.activeElement;
  portableImportCandidate = null;
  portableImportOptions = [];
  portableImportSelectionId += 1;
  els.portableImportChoice.hidden = true;
  els.portableImportPreview.hidden = true;
  els.portableImportConfirm.disabled = true;
  setPortableImportStatus("选择可编辑原稿 ZIP 或迁移 ZIP；多篇稿件可在包内选择。");
  applyFeishuRulesToUi();
  switchImportModalTab(typeof initialTab === "string" ? initialTab : "link");
  updateFeishuImportButtonsState();
  els.portableImportModal.classList.remove("hidden");
  setDialogBackgroundInert(true);
  if (window.lucide) window.lucide.createIcons();
  void probeLocalLinkImportService();
  requestAnimationFrame(() => {
    if (feishuImportState.activeTab === "zip") els.portableImportZip?.focus();
    else if (feishuImportState.activeTab === "markdown") els.feishuRawPasteInput?.focus();
    else els.feishuLinkInput?.focus();
  });
}

function closePortableImportModal() {
  if (portableImportApplying) return;
  portableImportSelectionId += 1;
  portableImportCandidate = null;
  portableImportOptions = [];
  els.portableImportModal.classList.add("hidden");
  els.portableImportDropzone.classList.remove("is-dragging");
  setDialogBackgroundInert(false);
  const returnFocus = portableImportReturnFocus;
  portableImportReturnFocus = null;
  if (returnFocus instanceof HTMLElement) requestAnimationFrame(() => returnFocus.focus());
}

function selectPortableImportOption(index) {
  const option = portableImportOptions[index];
  if (!option) return;
  portableImportCandidate = option.candidate;
  const images = Object.values(option.candidate.source.data.images);
  const gifs = Array.from(option.candidate.listed.values()).filter((item) => item.type === "image/gif" || /\.gif$/i.test(item.path)).length;
  const videos = images.filter((image) => image.kind === "live").length;
  els.portableImportName.textContent = option.candidate.source.title || option.name || "未命名原稿";
  els.portableImportDetails.textContent = `正文与编辑数据 ✓ · 图片 ${images.length} · GIF 原文件 ${gifs} · 实况原视频 ${videos}`;
  els.portableImportPreview.hidden = false;
  els.portableImportConfirm.disabled = false;
}

async function previewPortableImport(load, name, verifyZip = false) {
  const selectionId = ++portableImportSelectionId;
  const userId = cloudState.user?.id;
  portableImportCandidate = null;
  portableImportOptions = [];
  els.portableImportChoice.hidden = true;
  els.portableImportPreview.hidden = true;
  els.portableImportConfirm.disabled = true;
  setPortableImportStatus("正在检查原稿和素材…");
  try {
    const loaded = await load();
    if (selectionId !== portableImportSelectionId) return;
    const confirmed = verifyZip ? recordImportedMigrationZip(loaded, name, userId) : 0;
    portableImportOptions = Array.isArray(loaded) ? loaded : [{ candidate: loaded, name }];
    if (!portableImportOptions.length) throw new Error("没有找到可导入的原稿。");
    els.portableImportChoiceSelect.replaceChildren();
    if (portableImportOptions.length > 1) {
      for (const [index, option] of portableImportOptions.entries()) {
        const item = document.createElement("option");
        item.value = String(index);
        item.textContent = `${option.name} · ${option.candidate.source.title || "未命名原稿"}`;
        els.portableImportChoiceSelect.append(item);
      }
      els.portableImportChoice.hidden = false;
    }
    selectPortableImportOption(0);
    const status = portableImportOptions.length > 1
      ? `找到 ${portableImportOptions.length} 篇完整原稿，请选一篇继续编辑。`
      : "文件结构和素材大小已检查，可以打开编辑。";
    setPortableImportStatus(confirmed ? `${status} 其中 ${confirmed} 篇旧稿已核对保存。` : status);
  } catch (error) {
    if (selectionId !== portableImportSelectionId) return;
    setPortableImportStatus(error?.message || "原稿检查失败。", true);
  }
}

async function filesFromDroppedEntry(entry, prefix = "", files = []) {
  if (files.length > 10000) throw new Error("原稿文件数量异常，请分批选择日期文件夹。");
  const path = `${prefix}${entry.name}`;
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
    files.push({ path, file });
    return files;
  }
  const reader = entry.createReader();
  for (;;) {
    const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    for (const child of batch) await filesFromDroppedEntry(child, `${path}/`, files);
  }
  return files;
}

async function handlePortableImportDrop(event) {
  event.preventDefault();
  els.portableImportDropzone.classList.remove("is-dragging");
  const files = Array.from(event.dataTransfer?.files || []);
  if (files.length === 1 && /\.zip$/i.test(files[0].name)) {
    await previewPortableImport(() => inspectPortableZip(files[0]), files[0].name, true);
    return;
  }
  setPortableImportStatus("请拖入一个原稿 ZIP 或迁移 ZIP。", true);
}

async function confirmPortableImport() {
  if (!portableImportCandidate || portableImportApplying) return;
  portableImportApplying = true;
  els.portableImportConfirm.disabled = true;
  setPortableImportStatus("正在导入原稿，请不要关闭页面…");
  try {
    await importPortableProject(portableImportCandidate);
    portableImportApplying = false;
    closePortableImportModal();
  } catch (error) {
    setPortableImportStatus(error?.message || "导入失败，当前稿未替换。", true);
    els.portableImportConfirm.disabled = false;
  } finally {
    portableImportApplying = false;
  }
}

async function runPortableAction(button, action) {
  if (button) button.disabled = true;
  try {
    await action();
  } catch (error) {
    const message = error?.message || "原稿处理失败，请重试。";
    els.status.textContent = message;
    window.alert(message);
  } finally {
    if (button) button.disabled = false;
  }
}

function renderCloudMigrationList() {
  if (!els.cloudMigrationList) return;
  els.cloudMigrationList.replaceChildren();
  if (cloudState.legacyProjectsStatus !== "ready") {
    const message = document.createElement("p");
    message.textContent = cloudState.legacyProjectsStatus === "error"
      ? "旧稿清单读取失败，请点击「刷新清单」重试。"
      : "正在读取旧稿清单…";
    els.cloudMigrationList.append(message);
    return;
  }
  if (!cloudState.legacyProjects.length) {
    const empty = document.createElement("p");
    empty.textContent = "没有查到这个账号的云端旧稿。";
    els.cloudMigrationList.append(empty);
    return;
  }
  for (const project of cloudState.legacyProjects) {
    const row = document.createElement("article");
    row.className = "cloud-migration-row";
    const copy = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = project.title || "未命名图文";
    const detail = document.createElement("small");
    const createdAt = projectCreatedAt(project);
    detail.textContent = createdAt ? new Date(createdAt).toLocaleDateString("zh-CN") : "创建时间未知";
    copy.append(title, detail);
    row.dataset.cloudProjectId = project.id;
    const result = document.createElement("span");
    result.className = "cloud-migration-result";
    const receipt = migrationReceiptFor(project);
    const incomplete = receipt?.state === "incomplete";
    const packaged = receipt?.state === "packaged";
    const written = receipt?.state === "written";
    const saved = receipt && !incomplete && !packaged && !written;
    result.textContent = incomplete
      ? (/object not found/i.test(receipt.error || "") ? "素材缺失" : "未完成")
      : saved ? "已核对保存" : written ? "已保存到文件夹" : packaged ? "已打包待确认" : "待迁移";
    if (incomplete) result.title = receipt.error || "请重新迁移这一篇";
    if (written) result.title = `${receipt.folderName || "所选文件夹"}/${receipt.archiveName || "ZIP"}，建议导入抽查`;
    row.classList.toggle("is-saved", Boolean(saved || written));
    row.classList.toggle("is-incomplete", incomplete);
    row.append(copy, result);
    if (window.JSZip && incomplete) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "secondary-button";
      button.textContent = "重试这篇";
      button.disabled = cloudState.migrationBusy;
      button.dataset.cloudProjectId = project.id;
      row.append(button);
    }
    els.cloudMigrationList.append(row);
  }
}

function updateCloudMigrationStatus() {
  if (!els.cloudMigrationStatus) return;
  if (cloudState.legacyProjectsStatus === "loading") {
    els.cloudMigrationStatus.textContent = "正在读取旧稿…";
    return;
  }
  if (cloudState.legacyProjectsStatus === "error") {
    els.cloudMigrationStatus.textContent = "读取失败，请刷新清单。";
    return;
  }
  const total = cloudState.legacyProjects.length;
  const saved = savedMigrationCount();
  const written = writtenMigrationCount();
  const incomplete = incompleteMigrationCount();
  const packaged = packagedMigrationCount();
  const unknown = total - saved - written - incomplete - packaged;
  if (!total) {
    els.cloudMigrationStatus.textContent = "这个账号暂无云端旧稿。";
  } else {
    els.cloudMigrationStatus.textContent = `${total} 篇旧稿 · 已核对 ${saved} 篇${written ? ` · 已保存到文件夹 ${written} 篇` : ""}${packaged ? ` · 已打包待确认 ${packaged} 篇` : ""}${incomplete ? ` · 未完成 ${incomplete} 篇` : ""}${unknown ? ` · 待迁移 ${unknown} 篇` : ""}`;
  }
}

function updateMigrationAllButton() {
  if (!els.cloudMigrationAll) return;
  const supported = Boolean(window.JSZip);
  const total = cloudState.legacyProjects.length;
  els.cloudMigrationAll.disabled = !supported || !cloudIsReady() || cloudState.legacyProjectsStatus !== "ready" || !total || cloudState.migrationBusy;
  if (els.cloudMigrationAllLabel) els.cloudMigrationAllLabel.textContent = total && savedMigrationCount() + writtenMigrationCount() === total
    ? "再次保存全部 ZIP" : "一键迁移为 ZIP";
  els.cloudMigrationAll.title = supported ? "" : "ZIP 组件未加载，请刷新页面";
  if (els.cloudMigrationBrowserDownload) els.cloudMigrationBrowserDownload.disabled = els.cloudMigrationAll.disabled;
}

function setMigrationBusy(busy) {
  cloudState.migrationBusy = busy;
  els.cloudMigrationRefresh.disabled = busy;
  els.cloudMigrationClose.disabled = busy;
  els.cloudMigrationList.querySelectorAll("button[data-cloud-project-id]").forEach((button) => { button.disabled = busy; });
  updateMigrationAllButton();
  updateMigrationTestUi();
  if (window.lucide) window.lucide.createIcons();
}

function updateMigrationProgress(processed, total, label, detail, running = true) {
  const percent = processed >= total ? 100 : Math.floor((processed / total) * 100);
  els.cloudMigrationProgress.hidden = false;
  els.cloudMigrationProgress.classList.toggle("is-running", running);
  els.cloudMigrationProgressLabel.textContent = label;
  els.cloudMigrationProgressPercent.textContent = `${percent}%`;
  els.cloudMigrationProgressTrack.setAttribute("aria-valuenow", String(percent));
  els.cloudMigrationProgressFill.style.width = `${percent}%`;
  els.cloudMigrationProgressDetail.textContent = detail;
}

async function writePortableFileToDirectory(directory, path, content) {
  const segments = path.split("/");
  const name = segments.pop();
  let target = directory;
  for (const segment of segments) target = await target.getDirectoryHandle(segment, { create: true });
  const fileHandle = await target.getFileHandle(name, { create: true });
  const stream = await fileHandle.createWritable();
  try {
    await stream.write(content);
    await stream.close();
  } catch (error) {
    if (typeof stream.abort === "function") await stream.abort().catch(() => {});
    throw error;
  }
  const expectedSize = content instanceof Blob ? content.size : new Blob([content]).size;
  const savedSize = (await fileHandle.getFile()).size;
  if (savedSize !== expectedSize) throw new Error(`${path} 写入后大小不符。`);
}

async function inspectPortableDirectory(directory) {
  const read = async (path) => {
    if (!/^(?:manifest\.json|project\.json|content\.md|media\/[a-zA-Z0-9_.-]+)$/.test(path)) {
      throw new Error(`原稿文件路径无效：${path}`);
    }
    const segments = path.split("/");
    const name = segments.pop();
    let target = directory;
    for (const segment of segments) target = await target.getDirectoryHandle(segment);
    return (await target.getFileHandle(name)).getFile();
  };
  const manifest = JSON.parse(await (await read("manifest.json")).text());
  await read("content.md");
  return inspectPortableProject(read, ["manifest.json", "project.json", "content.md", ...manifest.media.map((item) => item.path)]);
}

async function migrationFailuresFromSummary(files) {
  const entries = Array.from(files || [], (entry) => entry.file ? entry : { file: entry, path: entry.webkitRelativePath });
  const summary = entries.find((entry) => /^[^/]+\/迁移说明\.txt$/.test(entry.path));
  if (!summary) return [];
  const report = await summary.file.text();
  const failureSection = report.split(/\r?\n未完成：\r?\n/)[1];
  if (!failureSection) return [];
  const projects = [...cloudState.legacyProjects].sort((a, b) => b.title.length - a.title.length);
  const failures = [];
  for (const line of failureSection.split(/\r?\n/)) {
    const project = projects.find((item) => line.startsWith(`${item.title}：`)
      && projects.filter((other) => other.title === item.title).length === 1);
    if (project) failures.push({ project, reason: line.slice(project.title.length + 1) });
  }
  return failures;
}

async function verifySavedMigrationFolder(files) {
  if (cloudState.migrationBusy || !cloudIsReady() || cloudState.legacyProjectsStatus !== "ready") return;
  const userId = cloudState.user.id;
  setMigrationBusy(true);
  els.cloudMigrationStatus.textContent = "正在核对已保存原稿与素材…";
  try {
    const inspected = await inspectPortableFolder(files);
    if (cloudState.user?.id !== userId) throw new Error("账号已变化，请重新选择文件夹。");
    const rootName = files[0]?.webkitRelativePath?.split("/")[0] || "日期文件夹";
    const options = Array.isArray(inspected) ? inspected : [{ candidate: inspected, name: rootName }];
    const current = new Map(cloudState.legacyProjects.map((project) => [project.id, project]));
    let matched = 0;
    let unremembered = 0;
    for (const option of options) {
      const source = option.candidate.source;
      const project = current.get(source.id);
      if (!project || Number(source.updatedAt) !== project.updatedAt) continue;
      if (!recordMigrationReceipt(project, option.name)) unremembered += 1;
      matched += 1;
    }
    const failures = await migrationFailuresFromSummary(files);
    for (const { project, reason } of failures) recordMigrationFailure(project, reason);
    renderCloudMigrationList();
    updateMigrationAllButton();
    updateMigrationTestUi();
    const incomplete = incompleteMigrationCount();
    els.cloudMigrationStatus.textContent = matched || incomplete
      ? `已核对 ${matched} 篇完整原稿${incomplete ? `，另有 ${incomplete} 篇未完成` : ""}；当前共记录已保存 ${savedMigrationCount()}/${cloudState.legacyProjects.length} 篇。请再从左上角导入一篇试用。${unremembered ? "浏览器未能记住部分状态，请保留文件夹。" : ""}`
      : "所选文件夹与当前账号的云端旧稿不匹配，保存状态没有更改。";
  } catch (error) {
    els.cloudMigrationStatus.textContent = `核对未完成：${error?.message || "请重新选择迁移文件夹。"}`;
  } finally {
    setMigrationBusy(false);
  }
}

async function migrateAllCloudProjects({ browserDownload = false } = {}) {
  if (!ACCOUNT_MAINTENANCE || cloudState.migrationBusy || !cloudIsReady() || cloudState.legacyProjectsStatus !== "ready" || !cloudState.legacyProjects.length) return;
  if (!window.JSZip) { els.cloudMigrationStatus.textContent = "ZIP 组件未加载，请刷新页面。"; return; }
  const migrationUserId = cloudState.user.id;
  let directory = null;
  if (!browserDownload) {
    if (els.cloudMigrationBrowserDownload) els.cloudMigrationBrowserDownload.hidden = true;
    if (typeof window.showDirectoryPicker !== "function") {
      if (els.cloudMigrationBrowserDownload) els.cloudMigrationBrowserDownload.hidden = false;
      els.cloudMigrationStatus.textContent = "当前浏览器不支持选择保存文件夹。可点击「改用浏览器下载」；保存位置由浏览器设置决定。";
      return;
    }
    try {
      // 文件夹选择必须直接由这次点击触发，不能先等待读取云端旧稿。
      directory = await window.showDirectoryPicker({ id: "write-then-publish-migration", mode: "readwrite", startIn: "downloads" });
    } catch (error) {
      if (error?.name === "AbortError") {
        els.cloudMigrationStatus.textContent = "已取消选择文件夹，尚未开始迁移。";
      } else {
        if (els.cloudMigrationBrowserDownload) els.cloudMigrationBrowserDownload.hidden = false;
        els.cloudMigrationStatus.textContent = `无法选择文件夹：${error?.message || "浏览器拒绝访问"}。可重试，或点击「改用浏览器下载」。`;
      }
      return;
    }
  }
  if (cloudState.user?.id !== migrationUserId || !ACCOUNT_MAINTENANCE) {
    els.cloudMigrationStatus.textContent = "账号连接或迁移权限已变化，尚未开始迁移。";
    return;
  }
  if (els.cloudMigrationBrowserDownload) els.cloudMigrationBrowserDownload.hidden = true;
  const projects = [...cloudState.legacyProjects];
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const batchName = `写了就发旧稿-${stamp}`;
  const totalUnits = projects.reduce((count, project) => count + portableProjectMigrationUnits(project), 0) + 1;
  const nameCounts = new Map(), failed = [], archives = [];
  let zip = new window.JSZip(), queued = [], bytes = 0;
  let processed = 0, attempted = 0, completed = 0, unremembered = false;
  const assertAccount = () => {
    if (cloudState.user?.id !== migrationUserId || !ACCOUNT_MAINTENANCE) throw new Error("账号连接或迁移权限已变化，迁移已停止。");
  };
  const flush = async () => {
    if (!queued.length) return;
    assertAccount();
    const archiveName = `${batchName}-${String(archives.length + 1).padStart(2, "0")}.zip`;
    zip.file("迁移说明.txt", `写了就发旧稿迁移\n本包包含 ${queued.length} 篇完整原稿。\n${MIGRATION_DEADLINE_NOTICE}\n左上角「导入原稿」直接选择本 ZIP，再选一篇继续编辑。\n正文、排版、GIF 和原视频均保留；请从左上角导入并抽查。\n云端原件未删除。\n${failed.length ? `\n未完成：\n${failed.join("\n")}\n请在截止前重试；以页面最终结果为准。` : ""}\n`);
    const blob = await zip.generateAsync({ type: "blob", compression: "STORE", streamFiles: true }, (metadata) => {
      updateMigrationProgress(processed, totalUnits, "正在生成 ZIP…", `${archiveName} · 打包 ${Math.floor(metadata.percent)}%`);
    });
    assertAccount();
    if (directory) await writePortableFileToDirectory(directory, archiveName, blob);
    else await saveBlob(blob, archiveName);
    for (const { project } of queued) {
      const remembered = directory
        ? recordMigrationFolderSave(project, directory.name, archiveName)
        : recordMigrationPackage(project, archiveName);
      if (!remembered) unremembered = true;
    }
    completed += queued.length;
    archives.push(archiveName);
    zip = new window.JSZip(); queued = []; bytes = 0;
    renderCloudMigrationList();
    updateMigrationTestUi();
  };
  setMigrationBusy(true);
  updateMigrationProgress(0, totalUnits, "准备迁移 ZIP…", `已处理 0/${projects.length} 篇`);
  try {
    for (const [index, project] of projects.entries()) {
      assertAccount();
      const label = `第 ${index + 1}/${projects.length} 篇：${project.title || "未命名原稿"}`;
      const units = portableProjectMigrationUnits(project);
      let written = 0;
      const files = new Map();
      let size = 0;
      try {
        await writePortableProject(project, async (path, value) => {
          files.set(path, value instanceof Blob ? value : new Blob([value]));
        }, true, ({ type, label: mediaLabel }) => {
          if (type === "written") { written += 1; processed += 1; }
          updateMigrationProgress(processed, totalUnits, label, `${type === "reading" ? "正在读取" : "已整理"}${mediaLabel}`);
        });
        await inspectPortableProject(async (path) => files.get(path), [...files.keys()]);
        size = [...files.values()].reduce((sum, file) => sum + file.size, 0);
        if (size > 1000 * 1024 * 1024) throw new Error("单篇原稿超过 1 GB，暂时无法生成可导入的 ZIP，请联系作者处理。");
      } catch (error) {
        assertAccount();
        processed += units - written;
        const reason = error?.message || "素材整理失败";
        failed.push(`${project.title || project.id}：${reason}`);
        recordMigrationFailure(project, reason);
        attempted += 1;
        updateMigrationProgress(processed, totalUnits, label, `已处理 ${attempted}/${projects.length} 篇 · 未完成 ${failed.length} 篇`);
        continue;
      }
      // 每个分包都能单独导入；保存失败时中断整批，不能当作某篇缺少素材。
      if (bytes + size > 128 * 1024 * 1024) await flush();
      const baseName = projectFolderName(project);
      const count = (nameCounts.get(baseName) || 0) + 1;
      nameCounts.set(baseName, count);
      const folderName = count === 1 ? baseName : `${baseName}_${count}`;
      for (const [path, file] of files) zip.file(`${folderName}/${path}`, file);
      queued.push({ project }); bytes += size;
      attempted += 1;
      updateMigrationProgress(processed, totalUnits, label, `已处理 ${attempted}/${projects.length} 篇 · 未完成 ${failed.length} 篇`);
    }
    await flush();
    processed = totalUnits;
    const destination = directory ? `已保存到「${directory.name}」文件夹` : "已交给浏览器下载，请检查浏览器下载目录";
    els.cloudMigrationStatus.textContent = `已生成 ${archives.length} 个 ZIP，包含 ${completed}/${projects.length} 篇完整原稿。${failed.length ? `${failed.length} 篇未完成，请在截止前重试。` : ""}${archives.length ? `${destination}，再从左上角「导入原稿」试打开。` : "请检查未完成原因并重试。"}${unremembered ? "浏览器未能记住保存状态，请妥善保留 ZIP。" : ""}`;
    updateMigrationProgress(processed, totalUnits, failed.length ? "处理结束：部分原稿未完成" : "ZIP 迁移处理完成", `成功 ${completed} 篇 · 未完成 ${failed.length} 篇 · ${archives.length} 个 ZIP`, false);
  } catch (error) {
    for (const { project } of queued) recordMigrationFailure(project, error?.message || "ZIP 保存失败");
    els.cloudMigrationStatus.textContent = `迁移中断：${error?.message || "ZIP 保存失败"}。已有 ${completed} 篇${directory ? "写入所选文件夹" : "交给浏览器下载"}，请核对已有 ZIP 后重试。`;
    updateMigrationProgress(processed, totalUnits, "迁移中断", els.cloudMigrationStatus.textContent, false);
  } finally {
    renderCloudMigrationList();
    setMigrationBusy(false);
    els.status.textContent = els.cloudMigrationStatus.textContent;
  }
}

async function refreshCloudMigrationList() {
  if (!ACCOUNT_MAINTENANCE) {
    els.cloudMigrationStatus.textContent = "旧稿迁移期已结束，请从左上角导入已保存的 ZIP 原稿。";
    return;
  }
  if (cloudState.migrationBusy) return;
  if (!cloudIsReady()) {
    els.cloudMigrationStatus.textContent = "账号尚未连接，请登录旧账号后重试。";
    return;
  }
  const userId = cloudState.user.id;
  els.cloudMigrationRefresh.disabled = true;
  cloudState.legacyProjectsStatus = "loading";
  renderCloudMigrationList();
  updateMigrationAllButton();
  updateCloudMigrationStatus();
  updateMigrationTestUi();
  try {
    const rows = await cloudApi().listProjects();
    if (cloudState.user?.id !== userId) return;
    cloudState.legacyProjects = rows.map(cloudProjectFromRow).filter(Boolean);
    cloudState.legacyProjectsStatus = "ready";
  } catch (error) {
    if (cloudState.user?.id !== userId) return;
    cloudState.legacyProjectsStatus = "error";
    console.error(error);
  } finally {
    els.cloudMigrationRefresh.disabled = false;
    if (cloudState.user?.id === userId) {
      renderCloudMigrationList();
      updateMigrationAllButton();
      updateCloudMigrationStatus();
      updateMigrationTestUi();
      if (window.lucide) window.lucide.createIcons();
    }
  }
}

function openCloudMigrationModal() {
  closeAccountMenu();
  if (!cloudIsReady()) return;
  els.cloudMigrationModal.classList.remove("hidden");
  els.cloudMigrationProgress.hidden = true;
  if (els.cloudMigrationBrowserDownload) els.cloudMigrationBrowserDownload.hidden = true;
  renderCloudMigrationList();
  updateMigrationAllButton();
  updateCloudMigrationStatus();
  if (["idle", "error"].includes(cloudState.legacyProjectsStatus)) void refreshCloudMigrationList();
  els.cloudMigrationClose.focus();
}

function closeCloudMigrationModal() {
  if (cloudState.migrationBusy) return;
  els.cloudMigrationModal.classList.add("hidden");
}

function finiteNumber(value, fallback) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

const LIVE_PHOTO_DURATIONS = [3, 5, 8];
const LIVE_PHOTO_MAX_ORIGINAL_DURATION = 60;
const LIVE_PHOTO_SPEEDS = [1, 1.5, 2, 3];
const LIVE_PHOTO_MODES = ["single", "grid-2x2", "grid-4x1"];
const LIVE_LABEL_POSITIONS = ["top-left", "bottom", "none"];
const DEFAULT_TXT_REMARK = "需要完整提示词 TXT 文档可评论或私信，我私发给你";

function normalizeNormalizedCropRect(rawCrop) {
  if (!rawCrop || typeof rawCrop !== "object") return null;
  const crop = {
    x: clamp(finiteNumber(rawCrop.x, 0), 0, 1),
    y: clamp(finiteNumber(rawCrop.y, 0), 0, 1),
    width: clamp(finiteNumber(rawCrop.width, 1), 0.01, 1),
    height: clamp(finiteNumber(rawCrop.height, 1), 0.01, 1),
  };
  crop.width = Math.min(crop.width, 1 - crop.x);
  crop.height = Math.min(crop.height, 1 - crop.y);
  return crop;
}

function normalizeTxtCardSettings(raw = {}) {
  const source = raw && typeof raw === "object" ? raw : {};
  const enabled = Boolean(source.enabled);
  const rawName = String(source.fileName || "").trim().slice(0, 80);
  const fileName = rawName || "视频生成提示词.txt";
  const rawText = String(source.rawText || "").replace(/\r\n/g, "\n").slice(0, 20000);
  const computedBytes = rawText ? new TextEncoder().encode(rawText).length : 0;
  const computedChars = rawText ? rawText.replace(/\s+/g, "").length : 0;
  const byteSize = Math.max(0, Math.round(finiteNumber(source.byteSize, computedBytes)));
  const charCount = Math.max(0, Math.round(finiteNumber(source.charCount, computedChars)));
  const showPreview = source.showPreview !== false;
  const tagText = String(source.tagText ?? "提示词文档").trim().slice(0, 18);
  const remarkText = String(
    source.remarkText !== undefined ? source.remarkText : DEFAULT_TXT_REMARK,
  ).trim().slice(0, 120);
  return {
    enabled,
    fileName,
    rawText,
    byteSize: byteSize || computedBytes,
    charCount: charCount || computedChars,
    showPreview,
    tagText,
    remarkText,
  };
}

function normalizeLiveGridCellSettings(cell = {}, index = 0, duration = 5) {
  const source = cell && typeof cell === "object" ? cell : {};
  const start = clamp(finiteNumber(source.start, 0), 0, 1800);
  const rawEnd = Number(source.end);
  const end = Number.isFinite(rawEnd) && rawEnd > start + 0.05
    ? clamp(rawEnd, start + 0.05, 1805)
    : null;
  return {
    slotIndex: clamp(Math.round(finiteNumber(source.slotIndex, index)), 0, 3),
    videoKey: String(source.videoKey || ""),
    videoName: String(source.videoName || "").slice(0, 140),
    videoType: String(source.videoType || "video/mp4"),
    videoDuration: Math.max(0, finiteNumber(source.videoDuration, duration)),
    videoWidth: Math.max(0, Math.round(finiteNumber(source.videoWidth, 0))),
    videoHeight: Math.max(0, Math.round(finiteNumber(source.videoHeight, 0))),
    start,
    end,
    label: String(source.label || "").trim().slice(0, 48),
    crop: normalizeNormalizedCropRect(source.crop),
    ...(source.portableVideoPath ? { portableVideoPath: String(source.portableVideoPath) } : {}),
  };
}

function normalizeLiveMediaSettings(settings = {}) {
  // 老数据只有 platform（小红书 5 秒 / 公众号 3 秒），按时长迁移过来。
  const legacyDuration = settings.platform === "wechat" ? 3 : 5;
  const durationMode = settings.durationMode === "original" ? "original" : "fixed";
  const rawDuration = Number(settings.duration);
  const duration = durationMode === "original"
    ? (Number.isFinite(rawDuration) && rawDuration >= 0.4
        ? clamp(Number(rawDuration.toFixed(2)), 0.5, LIVE_PHOTO_MAX_ORIGINAL_DURATION)
        : 5)
    : (LIVE_PHOTO_DURATIONS.includes(rawDuration) ? rawDuration : legacyDuration);
  const speed = LIVE_PHOTO_SPEEDS.includes(Number(settings.speed)) ? Number(settings.speed) : 1;
  const mode = LIVE_PHOTO_MODES.includes(String(settings.mode)) ? String(settings.mode) : "single";
  const allowedAspects = ["free", "original", "1", "1.333333", "1.777778", "0.75", "0.5625"];
  const aspect = allowedAspects.includes(String(settings.aspect)) ? String(settings.aspect) : "original";
  const start = clamp(finiteNumber(settings.start, 0), 0, 1800);
  const rawEnd = Number(settings.end);
  const end = Number.isFinite(rawEnd) && rawEnd > start + 0.05
    ? clamp(rawEnd, start + 0.05, 1805)
    : null;
  const crop = normalizeNormalizedCropRect(settings.crop);
  const labelPosition = LIVE_LABEL_POSITIONS.includes(String(settings.labelPosition))
    ? String(settings.labelPosition)
    : "top-left";
  const cells = Array.isArray(settings.cells)
    ? settings.cells.slice(0, 4).map((cell, idx) => normalizeLiveGridCellSettings(cell, idx, duration))
    : [];
  const txtCard = normalizeTxtCardSettings(settings.txtCard || { enabled: false });
  return {
    mode,
    durationMode,
    duration,
    speed,
    aspect,
    customAspect: clamp(finiteNumber(settings.customAspect, 0.75), 0.4, 2.5),
    start,
    end,
    coverOffset: clamp(finiteNumber(settings.coverOffset, 0.2), 0, duration - 0.05),
    focusX: clamp(finiteNumber(settings.focusX, 50), 0, 100),
    focusY: clamp(finiteNumber(settings.focusY, 50), 0, 100),
    // 实况本来就带声音，默认保留；四宫格默认静音，用户手动勾选后保留第 1 格声音。
    sound: mode === "single" ? settings.sound !== false : Boolean(settings.sound),
    crop,
    labelPosition,
    label: String(settings.label || "").trim().slice(0, 48),
    overallBadge: String(settings.overallBadge || "").trim().slice(0, 60),
    cells,
    txtCard,
  };
}

const imageCache = new Map();

function loadImage(src) {
  const cached = imageCache.get(src);
  if (cached) return cached;
  const promise = new Promise((resolve, reject) => {
    const img = new Image();
    try {
      const sourceUrl = new URL(String(src || ""), window.location.href);
      if (["http:", "https:"].includes(sourceUrl.protocol) && sourceUrl.origin !== window.location.origin) {
        img.crossOrigin = "anonymous";
        img.referrerPolicy = "no-referrer";
      }
    } catch {
      // data:、blob: 和内置 SVG 不需要跨域设置。
    }
    img.onload = () => resolve(img);
    img.onerror = () => { imageCache.delete(src); reject(new Error("图片无法以可导出的方式加载。")); };
    img.src = src;
  });
  imageCache.set(src, promise);
  return promise;
}

function isImageFile(file) {
  return file?.type?.startsWith("image/") || /\.(avif|bmp|gif|heic|jpe?g|png|svg|webp)$/i.test(file?.name || "");
}

function createImportedImageId(index = 0) {
  const random = window.crypto?.randomUUID?.().slice(0, 8) || Math.random().toString(36).slice(2, 10);
  return `img_${Date.now().toString(36)}_${index.toString(36)}_${random}`;
}

function sourcePathForFile(file) {
  return file.webkitRelativePath || file.name || "图片";
}

async function addImageFiles(files, sourcePaths = null) {
  const imageFiles = Array.from(files || []).filter(isImageFile);
  const tags = [];
  const ids = [];

  for (const [index, file] of imageFiles.entries()) {
    const src = await readFileAsDataURL(file);
    const id = createImportedImageId(index);
    state.images[id] = {
      src,
      name: file.name || "图片",
      sourcePath: sourcePaths?.get(file) || sourcePathForFile(file),
      vaultPath: sourcePaths?.get(file) || null,
      crop: null,
      layout: defaultNewImageLayout(),
    };
    ids.push(id);
    tags.push(`[[image:${id}]]`);
  }

  return { ids, tags, skipped: Array.from(files || []).length - imageFiles.length };
}

function insertImageTagsAtCursor(tags, cursor = els.content.selectionStart) {
  if (!tags.length) return;
  insertAtRange(els.content, `\n${tags.join("\n\n")}\n`, cursor, cursor);
  updateImageList();
}

async function handleContentImage(event) {
  const result = await addImageFiles(event.target.files);
  event.target.value = "";
  if (!result.tags.length) return;
  insertImageTagsAtCursor(result.tags);
  els.status.textContent = `已插入 ${result.tags.length} 张图片`;
}

function normalizeObsidianImagePath(value) {
  let path = String(value || "").trim().replace(/^<|>$/g, "");
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the original text when the reference contains an incomplete escape sequence.
  }
  return path
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/[?#].*$/, "")
    .replace(/^\/+/, "")
    .toLowerCase();
}

function imageReferenceKeys(reference) {
  const path = normalizeObsidianImagePath(reference);
  if (!path) return [];
  const name = path.split("/").filter(Boolean).pop();
  return name && name !== path ? [path, name] : [path];
}

function buildImageReferenceLookup(images) {
  const lookup = new Map();
  Object.entries(images || {}).forEach(([id, image]) => {
    imageReferenceKeys(image?.sourcePath || image?.name).forEach((key) => {
      if (!lookup.has(key)) lookup.set(key, []);
      lookup.get(key).push(id);
    });
  });
  return lookup;
}

function resolveObsidianImageReference(reference, lookup) {
  const keys = imageReferenceKeys(reference);
  for (const key of keys) {
    const ids = lookup.get(key) || [];
    if (ids.length === 1) return { id: ids[0] };
    if (ids.length > 1) return { ambiguous: true };
  }
  return { missing: true };
}

function convertObsidianImageReferences(markdown, images) {
  const lookup = buildImageReferenceLookup(images);
  const unresolved = new Set();
  let matched = 0;
  const replaceReference = (whole, reference) => {
    const target = String(reference || "").split("|")[0].trim();
    const result = resolveObsidianImageReference(target, lookup);
    if (result.id) {
      matched += 1;
      return `[[image:${result.id}]]`;
    }
    unresolved.add(`${result.ambiguous ? "重复文件名：" : "未找到："}${target}`);
    return whole;
  };

  let content = String(markdown || "").replace(/!\[\[([^\]\n]+)\]\]/g, replaceReference);
  content = content.replace(/!\[[^\]\n]*\]\((?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)/g, (whole, wrappedPath, plainPath) => {
    return replaceReference(whole, wrappedPath || plainPath);
  });
  return { content, matched, unresolved: Array.from(unresolved) };
}

function countMarkdownImageReferences(markdown) {
  const text = String(markdown || "");
  return (text.match(/!\[\[[^\]\n]+\]\]/g) || []).length + (text.match(/!\[[^\]\n]*\]\([^)]*\)/g) || []).length;
}

function openObsidianVaultDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("浏览器不支持本地仓库授权保存"));
      return;
    }
    const request = window.indexedDB.open(OBSIDIAN_VAULT_DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(OBSIDIAN_VAULT_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function readStoredObsidianVault() {
  const db = await openObsidianVaultDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OBSIDIAN_VAULT_STORE, "readonly");
    const request = transaction.objectStore(OBSIDIAN_VAULT_STORE).get(OBSIDIAN_VAULT_KEY);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error);
  });
}

async function saveObsidianVault(handle) {
  const db = await openObsidianVaultDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(OBSIDIAN_VAULT_STORE, "readwrite");
    transaction.objectStore(OBSIDIAN_VAULT_STORE).put(handle, OBSIDIAN_VAULT_KEY);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

function setObsidianVaultStatus(message, connected = false) {
  const statusText = String(message || "");
  if (statusText.startsWith("已连接：")) {
    els.obsidianVaultStatus.innerHTML = `已连接：<b>${escapeHtml(statusText.replace(/^已连接：/, ""))}</b>`;
  } else {
    els.obsidianVaultStatus.textContent = statusText;
  }
  els.obsidianVaultStatus.parentElement?.classList.toggle("is-connected", connected);
  els.obsidianImportMenu?.classList.toggle("is-vault-connected", hasConnectedObsidianVault());
  els.connectObsidianVault.innerHTML = connected
    ? '<i data-lucide="folder-cog"></i> 更换仓库'
    : '<i data-lucide="folder-open"></i> 连接仓库';
  if (window.lucide) window.lucide.createIcons();
}

function canUseDirectoryPickerSafely() {
  const userAgent = navigator.userAgent || "";
  const embeddedBrowser = /Electron|Codex|ChatGPT|OpenAI/i.test(userAgent);
  const localPage = ["localhost", "127.0.0.1", ""].includes(window.location.hostname) || window.location.protocol === "file:";
  return Boolean(window.showDirectoryPicker && window.isSecureContext && !embeddedBrowser && !localPage);
}

function hasConnectedObsidianVault() {
  return Boolean(obsidianVault.handle || obsidianVault.fileLookup);
}

function buildVaultFileLookup(files) {
  const lookup = new Map();
  Array.from(files || []).filter(isImageFile).forEach((file) => {
    imageReferenceKeys(sourcePathForFile(file)).forEach((key) => {
      if (!lookup.has(key)) lookup.set(key, []);
      lookup.get(key).push(file);
    });
  });
  return lookup;
}

function findFileInSelectedVault(reference) {
  if (!obsidianVault.fileLookup) return null;
  for (const key of imageReferenceKeys(reference)) {
    const files = obsidianVault.fileLookup.get(key) || [];
    if (files.length === 1) return files[0];
  }
  return null;
}

async function loadObsidianVaultConnection() {
  if (!canUseDirectoryPickerSafely()) {
    setObsidianVaultStatus("点击连接仓库后选择 Obsidian 文件夹");
    return;
  }
  try {
    const handle = await readStoredObsidianVault();
    if (!handle) return;
    obsidianVault.handle = handle;
    const readPermission = await handle.queryPermission({ mode: "read" });
    let writePermission = "prompt";
    try {
      writePermission = await handle.queryPermission({ mode: "readwrite" });
    } catch {
      // Some browsers can read a saved directory handle but do not expose write permission queries.
    }
    obsidianVault.writable = writePermission === "granted";
    setObsidianVaultStatus(readPermission === "granted" ? `已连接：${handle.name}` : `已记住：${handle.name}（首次使用时确认权限）`, readPermission === "granted");
  } catch {
    setObsidianVaultStatus("尚未连接仓库");
  }
}

async function connectObsidianVault() {
  if (!canUseDirectoryPickerSafely()) {
    els.obsidianVaultFolder?.click();
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: "read" });
    obsidianVault.handle = handle;
    obsidianVault.fileLookup = null;
    obsidianVault.writable = false;
    await saveObsidianVault(handle);
    setObsidianVaultStatus(`已连接：${handle.name}`, true);
    els.status.textContent = "仓库已连接。以后直接把 Obsidian Markdown 粘贴到正文编辑区即可。";
  } catch (error) {
    if (error?.name !== "AbortError") setObsidianVaultStatus("连接失败，请重新选择 Obsidian 仓库根目录。");
  }
}

function handleObsidianVaultFolder(event) {
  const files = Array.from(event.target.files || []);
  event.target.value = "";
  if (!files.length) return;
  const rootName = files[0]?.webkitRelativePath?.split("/")?.[0] || "已选择的仓库";
  obsidianVault.handle = null;
  obsidianVault.fileLookup = buildVaultFileLookup(files);
  obsidianVault.writable = false;
  setObsidianVaultStatus(`已连接：${rootName}`, true);
  els.status.textContent = "仓库已连接。以后直接把 Obsidian Markdown 粘贴到正文编辑区即可。";
}

async function ensureObsidianVaultPermission() {
  if (obsidianVault.fileLookup) return true;
  if (!obsidianVault.handle) return false;
  let permission = await obsidianVault.handle.queryPermission({ mode: "read" });
  if (permission !== "granted") permission = await obsidianVault.handle.requestPermission({ mode: "read" });
  const granted = permission === "granted";
  setObsidianVaultStatus(granted ? `已连接：${obsidianVault.handle.name}` : `需要允许读取：${obsidianVault.handle.name}`, granted);
  return granted;
}

async function ensureObsidianVaultWritePermission() {
  if (!obsidianVault.handle) return false;
  try {
    let permission = await obsidianVault.handle.queryPermission({ mode: "readwrite" });
    if (permission !== "granted") permission = await obsidianVault.handle.requestPermission({ mode: "readwrite" });
    obsidianVault.writable = permission === "granted";
    setObsidianVaultStatus(
      obsidianVault.writable ? `已连接：${obsidianVault.handle.name}` : `仓库只读：${obsidianVault.handle.name}`,
      true,
    );
    return obsidianVault.writable;
  } catch {
    obsidianVault.writable = false;
    return false;
  }
}

function normalizeObsidianNotePath(value) {
  const path = String(value || "")
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .split("/")
    .filter((part) => part && part !== "." && part !== "..")
    .join("/");
  if (!path) return null;
  return path.toLowerCase().endsWith(".md") ? path : `${path}.md`;
}

function safeObsidianFileName(value, fallback = "未命名笔记") {
  const name = String(value || "")
    .replace(/[\\/:*?"<>|\r\n]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/[. ]+$/g, "")
    .trim();
  return (name || fallback).slice(0, 80);
}

function currentObsidianNotePath() {
  if (state.obsidianNotePath) return state.obsidianNotePath;
  const title = projectTitleFromData(readForm());
  return `写了就发/${safeObsidianFileName(title)}.md`;
}

function imageExtensionFromSource(image, blob) {
  const nameMatch = String(image?.name || "").match(/\.(avif|bmp|gif|heic|jpe?g|png|svg|webp)$/i);
  if (nameMatch) return `.${nameMatch[1].toLowerCase().replace("jpeg", "jpg")}`;
  const mimeExtensions = {
    "image/avif": ".avif",
    "image/bmp": ".bmp",
    "image/gif": ".gif",
    "image/heic": ".heic",
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/svg+xml": ".svg",
    "image/webp": ".webp",
  };
  return mimeExtensions[blob?.type] || ".png";
}

async function imageBlobForObsidian(image) {
  const response = await fetch(image.src);
  if (!response.ok) throw new Error("图片读取失败");
  return response.blob();
}

async function buildObsidianExport() {
  const content = String(els.content.value || "");
  const imageIds = Array.from(content.matchAll(/\[\[image:([^\]\n]+)\]\]/g), (match) => match[1]);
  const references = new Map();
  const attachments = [];

  for (const imageId of new Set(imageIds)) {
    const image = state.images[imageId];
    if (!image) continue;
    if (image.vaultPath) {
      references.set(imageId, `![[${String(image.vaultPath).replace(/\\/g, "/")}]]`);
      continue;
    }
    const blob = await imageBlobForObsidian(image);
    const extension = imageExtensionFromSource(image, blob);
    const originalBase = String(image.name || "图片").replace(/\.[^.]+$/, "");
    const stableSuffix = imageId.replace(/[^a-z0-9_-]/gi, "").slice(-8) || "image";
    const fileName = `${safeObsidianFileName(originalBase, "图片")}-${stableSuffix}${extension}`;
    const path = `写了就发/附件/${fileName}`;
    attachments.push({ path, fileName, blob });
    references.set(imageId, `![[${path}]]`);
  }

  const markdown = content.replace(/\[\[image:([^\]\n]+)\]\]/g, (whole, imageId) => {
    return references.get(imageId) || `<!-- 缺失图片：${imageId} -->`;
  });

  return {
    markdown,
    notePath: currentObsidianNotePath(),
    attachments,
  };
}

async function getOrCreateVaultDirectory(root, parts) {
  let directory = root;
  for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
  return directory;
}

async function writeVaultFile(root, path, content) {
  const parts = String(path).split("/").filter(Boolean);
  const fileName = parts.pop();
  const directory = await getOrCreateVaultDirectory(root, parts);
  const fileHandle = await directory.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
}

async function writeObsidianExportToVault(exportData) {
  for (const attachment of exportData.attachments) {
    await writeVaultFile(obsidianVault.handle, attachment.path, attachment.blob);
  }
  await writeVaultFile(obsidianVault.handle, exportData.notePath, exportData.markdown);
}

async function downloadObsidianExportPackage(exportData) {
  if (!window.JSZip) throw new Error("ZIP 组件未加载");
  const zip = new window.JSZip();
  zip.file(exportData.notePath, exportData.markdown);
  exportData.attachments.forEach((attachment) => zip.file(attachment.path, attachment.blob));
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  const title = exportData.notePath.split("/").pop().replace(/\.md$/i, "");
  await saveBlob(blob, `${safeObsidianFileName(title)}-Obsidian.zip`);
}

async function syncCurrentNoteToObsidian() {
  if (obsidianVault.syncing) return;
  if (!hasConnectedObsidianVault()) {
    els.obsidianImportMenu.open = true;
    els.status.textContent = "请先连接 Obsidian 仓库";
    requestAnimationFrame(() => positionToolPopover(els.obsidianImportMenu));
    return;
  }

  obsidianVault.syncing = true;
  els.syncObsidianVault.disabled = true;
  els.status.textContent = "正在确认 Obsidian 写入权限…";
  try {
    const canWriteToVault = Boolean(
      obsidianVault.handle && (obsidianVault.writable || (await ensureObsidianVaultWritePermission())),
    );
    els.status.textContent = "正在整理 Markdown 和图片…";
    const exportData = await buildObsidianExport();
    if (canWriteToVault) {
      await writeObsidianExportToVault(exportData);
      state.obsidianNotePath = exportData.notePath;
      saveState();
      els.status.textContent = `已同步到 Obsidian：${exportData.notePath}`;
      closeObsidianImportMenu();
      return;
    }

    await downloadObsidianExportPackage(exportData);
    els.status.textContent = "当前浏览器只有仓库读取权限，已下载 Obsidian 导入包，未直接写入仓库";
    closeObsidianImportMenu();
  } catch (error) {
    console.error(error);
    els.status.textContent = "同步失败：没有写入仓库，请检查权限后重试";
  } finally {
    obsidianVault.syncing = false;
    els.syncObsidianVault.disabled = false;
  }
}

function extractMarkdownImageReferences(markdown) {
  const references = new Set();
  const text = String(markdown || "");
  for (const match of text.matchAll(/!\[\[([^\]\n]+)\]\]/g)) {
    references.add(match[1].split("|")[0].trim());
  }
  for (const match of text.matchAll(/!\[[^\]\n]*\]\((?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)/g)) {
    references.add((match[1] || match[2] || "").trim());
  }
  return Array.from(references).filter(Boolean);
}

function vaultReferenceParts(reference) {
  let path = String(reference || "").trim().replace(/^<|>$/g, "");
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the original text when the reference contains an incomplete escape sequence.
  }
  return path
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/[?#].*$/, "")
    .replace(/^\/+/, "")
    .split("/")
    .filter(Boolean);
}

async function findFileInObsidianVault(reference) {
  if (/^https?:/i.test(String(reference || ""))) return null;
  const parts = vaultReferenceParts(reference);
  if (!parts.length) return null;
  try {
    let directory = obsidianVault.handle;
    for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part);
    return await directory.getFileHandle(parts[parts.length - 1]);
  } catch {
    return findObsidianFileByName(obsidianVault.handle, parts[parts.length - 1]);
  }
}

async function findObsidianFileByName(directory, name) {
  if (!directory || !name) return null;
  for await (const [entryName, handle] of directory.entries()) {
    if (handle.kind === "file" && entryName.toLowerCase() === name.toLowerCase()) return handle;
    if (handle.kind === "directory" && ![".git", ".obsidian", "node_modules"].includes(entryName)) {
      const found = await findObsidianFileByName(handle, name);
      if (found) return found;
    }
  }
  return null;
}

function replaceEditorContent(content) {
  commitTextHistory();
  els.content.value = content;
  els.content.focus();
  els.content.setSelectionRange(0, 0);
  commitTextHistory();
  updateImageList();
  requestRender();
}

function closeObsidianImportMenu() {
  els.obsidianImportMenu.open = false;
}

function insertPastedMarkdown(markdown, cursor) {
  insertAtRange(els.content, markdown, cursor, cursor);
  updateImageList();
}

async function importMarkdownFromConnectedVault(markdown, cursor) {
  if (!hasConnectedObsidianVault() || obsidianVault.importing) return false;
  obsidianVault.importing = true;
  els.status.textContent = "正在从 Obsidian 仓库读取图片…";
  try {
    if (!(await ensureObsidianVaultPermission())) {
      insertPastedMarkdown(markdown, cursor);
      els.status.textContent = "未获得仓库读取权限，请重新连接后再试。";
      return true;
    }
    const lookup = buildImageReferenceLookup(state.images);
    const files = [];
    const sourcePaths = new Map();
    const missing = [];
    for (const reference of extractMarkdownImageReferences(markdown)) {
      if (resolveObsidianImageReference(reference, lookup).id) continue;
      const selectedFile = findFileInSelectedVault(reference);
      if (selectedFile) {
        files.push(selectedFile);
        sourcePaths.set(selectedFile, reference);
        continue;
      }
      const handle = obsidianVault.handle ? await findFileInObsidianVault(reference) : null;
      if (!handle) {
        missing.push(reference);
        continue;
      }
      const file = await handle.getFile();
      files.push(file);
      sourcePaths.set(file, reference);
    }
    if (missing.length) {
      const message = `仓库已连接，但没有找到 ${missing.length} 张图片：${missing.slice(0, 3).join("、")}。请确认选择的是包含这些路径的 Obsidian 仓库根目录。`;
      insertPastedMarkdown(markdown, cursor);
      els.obsidianImportMenu.open = true;
      els.status.textContent = message;
      return true;
    }
    const imported = await addImageFiles(files, sourcePaths);
    const converted = convertObsidianImageReferences(markdown, state.images);
    if (converted.unresolved.length) {
      insertPastedMarkdown(markdown, cursor);
      els.status.textContent = "发现重名图片，暂时无法自动判断该用哪一张。";
      return true;
    }
    insertPastedMarkdown(converted.content, cursor);
    els.status.textContent = `已从仓库自动读取 ${imported.ids.length} 张图片并插入光标位置`;
    closeObsidianImportMenu();
    return true;
  } catch (error) {
    console.error(error);
    insertPastedMarkdown(markdown, cursor);
    els.status.textContent = "读取 Obsidian 仓库失败，请重新连接仓库后再试。";
    return true;
  } finally {
    obsidianVault.importing = false;
  }
}

function readDroppedEntry(entry) {
  if (!entry) return Promise.resolve([]);
  if (entry.isFile) {
    return new Promise((resolve) => entry.file((file) => resolve([file]), () => resolve([])));
  }
  if (!entry.isDirectory) return Promise.resolve([]);
  const reader = entry.createReader();
  const readBatch = () => new Promise((resolve) => reader.readEntries(resolve, () => resolve([])));
  const readAll = async () => {
    const entries = [];
    let batch;
    do {
      batch = await readBatch();
      entries.push(...batch);
    } while (batch.length);
    return (await Promise.all(entries.map(readDroppedEntry))).flat();
  };
  return readAll();
}

async function getDroppedFiles(dataTransfer) {
  const entries = Array.from(dataTransfer?.items || [])
    .map((item) => item.webkitGetAsEntry?.())
    .filter(Boolean);
  if (entries.length) return (await Promise.all(entries.map(readDroppedEntry))).flat();
  return Array.from(dataTransfer?.files || []);
}

async function handleEditorPaste(event) {
  const cursor = event.currentTarget.selectionStart;
  const files = Array.from(event.clipboardData?.items || [])
    .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
    .map((item) => item.getAsFile())
    .filter(Boolean);
  if (!files.length) {
    const markdown = event.clipboardData?.getData("text/plain") || "";
    const references = countMarkdownImageReferences(markdown);
    if (!references) {
      // 微信自带表情复制出来只剩 [微笑] 这种占位文字，粘进来时直接换成 emoji。
      const wechat = convertWechatEmoticons(markdown);
      if (wechat.converted) {
        event.preventDefault();
        insertAtRange(els.content, wechat.text, cursor, event.currentTarget.selectionEnd ?? cursor);
        const notice = wechat.unknown.length
          ? `已把 ${wechat.converted} 个微信表情换成 emoji；这些还没收录：${wechat.unknown.slice(0, 6).map((name) => `[${name}]`).join("")}`
          : `已把 ${wechat.converted} 个微信表情换成 emoji`;
        // insertAtRange 会触发重排版，重排版结束时会改写状态栏；这里等它画完再写一次。
        els.status.textContent = notice;
        window.setTimeout(() => { els.status.textContent = notice; }, 400);
        return;
      }
      // 一个都没匹配上时，把疑似表情的名字报出来，方便补进对照表。
      if (wechat.unknown.length >= 2) {
        els.status.textContent = `这些表情还没收录，可以反馈给作者：${wechat.unknown.slice(0, 6).map((name) => `[${name}]`).join("")}`;
      }
      return;
    }
    event.preventDefault();
    if (hasConnectedObsidianVault()) {
      await importMarkdownFromConnectedVault(markdown, cursor);
      return;
    }
    insertPastedMarkdown(markdown, cursor);
    els.obsidianImportMenu.open = true;
    els.status.textContent = `已插入 ${references} 个图片引用；连接 Obsidian 仓库后可自动读取原图。`;
    requestAnimationFrame(() => positionToolPopover(els.obsidianImportMenu));
    return;
  }
  event.preventDefault();
  const imported = await addImageFiles(files);
  insertImageTagsAtCursor(imported.tags, cursor);
  els.status.textContent = `已粘贴 ${imported.tags.length} 张图片`;
}

function isVideoUploadFile(file) {
  return /^video\/(?:mp4|quicktime|webm)$/i.test(file?.type || "") || /\.(?:mp4|mov|webm)$/i.test(file?.name || "");
}

function isTxtUploadFile(file) {
  return /^text\/plain$/i.test(file?.type || "") || /\.(?:txt|prompt)$/i.test(file?.name || "");
}

function isMarkdownDocFile(file) {
  return /^text\/(?:markdown|x-markdown)$/i.test(file?.type || "") || /\.(?:md|markdown)$/i.test(file?.name || "");
}

async function handleEditorDrop(event) {
  const hasFiles = Array.from(event.dataTransfer?.types || []).includes("Files");
  if (!hasFiles) return;
  event.preventDefault();
  const files = await getDroppedFiles(event.dataTransfer);
  const videoFiles = files.filter(isVideoUploadFile);
  const txtFiles = files.filter(isTxtUploadFile);
  const mdFiles = files.filter(isMarkdownDocFile);
  if (videoFiles.length) {
    await openLivePhotoModalWithFiles(videoFiles, txtFiles[0] || null);
    return;
  }
  if (mdFiles.length) {
    openPortableImportModal("markdown");
    await handleMarkdownFilesUpload(files);
    return;
  }
  if (txtFiles.length && !files.some(isImageFile)) {
    await openTxtCardModalWithFile(txtFiles[0]);
    return;
  }
  if (!files.some(isImageFile)) return;
  const imported = await addImageFiles(files);
  insertImageTagsAtCursor(imported.tags);
  els.status.textContent = `已插入 ${imported.tags.length} 张图片`;
}

/** 头像在卡片上最大只画到 164px，压到 512px 以内足够清晰，体积降一两个数量级。 */
async function compressAvatarFile(file, maxEdge = 512) {
  const raw = await readFileAsDataURL(file);
  const img = await loadImage(raw).catch(() => null);
  if (!img) return raw;
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  if (scale >= 1 && raw.length < 300 * 1024) return raw;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  // PNG / WebP / GIF 可能带透明，保留 PNG；照片转 JPEG，先铺白底
  const keepAlpha = /png|webp|gif/i.test(file.type);
  if (!keepAlpha) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(keepAlpha ? "image/png" : "image/jpeg", 0.9);
}

async function handleAvatar(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  state.avatar = await compressAvatarFile(file);
  state.avatarCrop = null;
  updateAvatarPreview();
  updateImageList();
  requestRender();
  await openCropper("avatar");
  event.target.value = "";
}

async function updateAvatarPreview() {
  if (!els.avatarPreview) return;
  if (!state.avatarCrop) {
    els.avatarPreview.src = state.avatar;
    return;
  }

  try {
    const image = await loadImage(state.avatar);
    const crop = clampCropRect(state.avatarCrop, image);
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 160;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    drawSourceCoverImage(ctx, image, crop, 0, 0, canvas.width, canvas.height);
    els.avatarPreview.src = canvas.toDataURL("image/png");
  } catch {
    els.avatarPreview.src = state.avatar;
  }
}

function updateImageList() {
  if (!els.imageList) return;
  els.imageList.innerHTML = "";
  const entries = Object.entries(state.images);

  if (!entries.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "插入图片后可在这里裁剪";
    els.imageList.append(empty);
    return;
  }

  for (const [id, image] of entries) {
    const row = document.createElement("div");
    row.className = "image-row";
    row.classList.toggle("is-live", image.kind === "live");

    const thumb = document.createElement("img");
    thumb.className = "image-thumb";
    thumb.src = image.src;
    thumb.alt = image.name || id;

    const meta = document.createElement("div");
    meta.className = "image-meta";
    const name = document.createElement("strong");
    name.textContent = image.name || id;
    const status = document.createElement("span");
    const layout = normalizeImageLayout(image.layout);
    const widthLabel = layout.fixedWidth && layout.fixedHeight
      ? `固定框 ${Math.round(layout.fixedWidth)}x${Math.round(layout.fixedHeight)}`
      : layout.widthPercent
        ? `${Math.round(layout.widthPercent)}%`
        : "自适应";
    const isTxtCard = image.kind === "txt";
    const liveLabel = image.kind === "live"
      ? (() => {
          const live = normalizeLiveMediaSettings(image.liveSettings);
          const modeLabel = live.mode === "grid-2x2"
            ? "2×2 四宫格实况"
            : live.mode === "grid-4x1"
              ? "4×1 横向四联实况"
              : "实况";
          const txtSuffix = live.txtCard?.enabled ? " · 含 TXT 提示词卡" : "";
          const durText = Number(live.duration.toFixed(1));
          const durBadge = live.durationMode === "original" ? `原时长 ${durText} 秒` : `${durText} 秒`;
          return `${durBadge}${live.speed > 1 ? ` · ${live.speed}×` : ""} · ${livePhotoAspectLabel(image)} · ${modeLabel}${txtSuffix}`;
        })()
      : isTxtCard
        ? "TXT 提示词展示卡"
        : image.crop
          ? "已裁剪"
          : "原图比例";
    status.textContent = `${liveLabel} · ${widthLabel}`;
    meta.append(name, status);

    const actions = document.createElement("div");
    actions.className = "image-row-actions";
    const cropButton = document.createElement("button");
    cropButton.type = "button";
    cropButton.title = image.kind === "live" ? "编辑实况" : isTxtCard ? "编辑 TXT 展示卡" : "裁剪图片";
    cropButton.setAttribute("aria-label", `${image.kind === "live" ? "编辑实况" : isTxtCard ? "编辑 TXT 展示卡" : "裁剪"} ${image.name || id}`);
    cropButton.innerHTML = `<i data-lucide="${image.kind === "live" ? "aperture" : isTxtCard ? "file-text" : "crop"}"></i>`;
    cropButton.addEventListener("click", () => {
      if (image.kind === "live") openLivePhotoEditor(id);
      else if (isTxtCard) openTxtCardEditor(id);
      else openCropper("image", id);
    });

    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.title = "恢复原图";
    resetButton.setAttribute("aria-label", `恢复 ${image.name || id}`);
    resetButton.innerHTML = '<i data-lucide="rotate-ccw">';
    resetButton.innerHTML = '<i data-lucide="rotate-ccw"></i>';
    resetButton.disabled = image.kind === "live" || isTxtCard || !image.crop;
    resetButton.addEventListener("click", () => {
      image.crop = null;
      updateImageList();
      requestRender();
    });
    actions.append(cropButton, resetButton);

    row.append(thumb, meta, actions);
    els.imageList.append(row);
  }

  if (window.lucide) window.lucide.createIcons();
}

function defaultNewImageLayout() {
  const fixedWidth = normalizeFixedImageDimension(els.fixedImageWidth?.value, CARD_CONTENT_WIDTH);
  const fixedHeight = normalizeFixedImageDimension(els.fixedImageHeight?.value, CARD_MAX_IMAGE_HEIGHT);
  if (fixedWidth && fixedHeight) {
    return {
      fixedWidth,
      fixedHeight,
      align: "center",
    };
  }

  const percent = Number(els.imageWidthPercent?.value);
  if (!Number.isFinite(percent)) return null;
  return {
    widthPercent: clamp(percent, 25, 100),
    align: "center",
  };
}

function applyImageWidthToAll() {
  const entries = Object.entries(state.images);
  if (!entries.length) {
    els.status.textContent = "还没有插入图片";
    return;
  }

  const widthPercent = clamp(Number(els.imageWidthPercent?.value) || 100, 25, 100);
  if (els.imageWidthPercent) els.imageWidthPercent.value = String(Math.round(widthPercent));

  for (const [, image] of entries) {
    image.layout = {
      ...normalizeImageLayout(image.layout),
      widthPercent,
      fixedWidth: null,
      fixedHeight: null,
    };
  }

  updateImageList();
  saveState();
  render();
  els.status.textContent = `已将 ${entries.length} 张图片设置为 ${Math.round(widthPercent)}% 宽度`;
}

function applyFixedImageSizeToAll() {
  const entries = Object.entries(state.images);
  if (!entries.length) {
    els.status.textContent = "还没有插入图片";
    return;
  }

  const fixedWidth = normalizeFixedImageDimension(els.fixedImageWidth?.value, CARD_CONTENT_WIDTH);
  const fixedHeight = normalizeFixedImageDimension(els.fixedImageHeight?.value, CARD_MAX_IMAGE_HEIGHT);
  if (!fixedWidth || !fixedHeight) {
    els.status.textContent = "请输入固定宽度和固定高度";
    return;
  }

  if (els.fixedImageWidth) els.fixedImageWidth.value = String(Math.round(fixedWidth));
  if (els.fixedImageHeight) els.fixedImageHeight.value = String(Math.round(fixedHeight));

  for (const [, image] of entries) {
    image.layout = {
      ...normalizeImageLayout(image.layout),
      fixedWidth,
      fixedHeight,
      widthPercent: null,
    };
  }

  updateImageList();
  saveState();
  render();
  els.status.textContent = `已将 ${entries.length} 张图片设置为 ${Math.round(fixedWidth)}x${Math.round(fixedHeight)}`;
}

function normalizeFixedImageDimension(value, max) {
  const dimension = Number(value);
  if (!Number.isFinite(dimension) || dimension <= 0) return null;
  return clamp(dimension, 80, max);
}

async function openCropper(kind, id = null) {
  const targetImage = kind === "avatar" ? { src: state.avatar, name: "头像", crop: state.avatarCrop } : state.images[id];
  if (!targetImage?.src) return;

  cropper.image = await loadImage(targetImage.src).catch(() => null);
  if (!cropper.image) return;

  cropper.target = { kind, id };
  cropper.aspect = null;
  cropper.drag = null;
  cropper.rect = clampCropRect(targetImage.crop, cropper.image);
  els.cropTitle.textContent = kind === "avatar" ? "裁剪头像" : `裁剪 ${targetImage.name || id}`;
  els.cropSubtitle.textContent = kind === "avatar" ? "头像最终会显示为圆形，建议使用 1:1" : "不裁剪时会按原图比例放入页面";
  setActiveRatioButton("free");
  els.cropModal.classList.remove("hidden");
  drawCropper();
  if (window.lucide) window.lucide.createIcons();
}

function closeCropper() {
  els.cropModal.classList.add("hidden");
  cropper.target = null;
  cropper.image = null;
  cropper.rect = null;
  cropper.drag = null;
}

function applyCropper() {
  if (!cropper.target || !cropper.image || !cropper.rect) return;
  const crop = isFullCrop(cropper.rect, cropper.image)
    ? null
    : {
        x: Math.round(cropper.rect.x),
        y: Math.round(cropper.rect.y),
        width: Math.round(cropper.rect.width),
        height: Math.round(cropper.rect.height),
      };

  if (cropper.target.kind === "avatar") {
    state.avatarCrop = crop;
    updateAvatarPreview();
    scheduleCloudProfileSync({ uploadAvatar: true });
  } else if (state.images[cropper.target.id]) {
    state.images[cropper.target.id].crop = crop;
  }
  updateImageList();
  closeCropper();
  refreshPairEditor();
  requestRender();
}

function resetCropperTarget() {
  if (!cropper.target) return;
  if (cropper.target.kind === "avatar") {
    state.avatarCrop = null;
    updateAvatarPreview();
    scheduleCloudProfileSync({ uploadAvatar: true });
  } else if (state.images[cropper.target.id]) {
    state.images[cropper.target.id].crop = null;
  }
  updateImageList();
  closeCropper();
  refreshPairEditor();
  requestRender();
}

function setCropAspect(value) {
  if (!cropper.image || !cropper.rect) return;
  let aspect = null;
  if (value === "original") aspect = cropper.image.width / cropper.image.height;
  if (value !== "free" && value !== "original") aspect = Number(value);
  cropper.aspect = Number.isFinite(aspect) && aspect > 0 ? aspect : null;
  cropper.rect = fitRectToAspect(cropper.rect, cropper.image, cropper.aspect);
  setActiveRatioButton(value);
  drawCropper();
}

function setActiveRatioButton(value) {
  els.ratioButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.ratio === value);
  });
}

function fullCropRect(image) {
  return { x: 0, y: 0, width: image.width, height: image.height };
}

function clampCropRect(crop, image) {
  if (!crop) return fullCropRect(image);
  const width = clamp(Number(crop.width) || image.width, 20, image.width);
  const height = clamp(Number(crop.height) || image.height, 20, image.height);
  return {
    x: clamp(Number(crop.x) || 0, 0, image.width - width),
    y: clamp(Number(crop.y) || 0, 0, image.height - height),
    width,
    height,
  };
}

function isFullCrop(rect, image) {
  return rect.x <= 1 && rect.y <= 1 && Math.abs(rect.width - image.width) <= 1 && Math.abs(rect.height - image.height) <= 1;
}

function fitRectToAspect(rect, image, aspect) {
  if (!aspect) return clampCropRect(rect, image);
  const centerX = rect.x + rect.width / 2;
  const centerY = rect.y + rect.height / 2;
  let width = rect.width;
  let height = width / aspect;
  if (height > rect.height) {
    height = rect.height;
    width = height * aspect;
  }
  if (width > image.width) {
    width = image.width;
    height = width / aspect;
  }
  if (height > image.height) {
    height = image.height;
    width = height * aspect;
  }
  width = Math.max(20, width);
  height = Math.max(20, height);
  return {
    x: clamp(centerX - width / 2, 0, image.width - width),
    y: clamp(centerY - height / 2, 0, image.height - height),
    width,
    height,
  };
}

function getCropDisplay() {
  const canvas = els.cropCanvas;
  const image = cropper.image;
  const padding = 26;
  const scale = Math.min((canvas.width - padding * 2) / image.width, (canvas.height - padding * 2) / image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: (canvas.width - width) / 2,
    y: (canvas.height - height) / 2,
    width,
    height,
    scale,
  };
}

function sourceToCanvasRect(rect) {
  const display = cropper.display;
  return {
    x: display.x + rect.x * display.scale,
    y: display.y + rect.y * display.scale,
    width: rect.width * display.scale,
    height: rect.height * display.scale,
  };
}

function canvasPointFromEvent(event) {
  const bounds = els.cropCanvas.getBoundingClientRect();
  return {
    x: ((event.clientX - bounds.left) / bounds.width) * els.cropCanvas.width,
    y: ((event.clientY - bounds.top) / bounds.height) * els.cropCanvas.height,
  };
}

function sourcePointFromCanvas(point) {
  const display = cropper.display;
  return {
    x: clamp((point.x - display.x) / display.scale, 0, cropper.image.width),
    y: clamp((point.y - display.y) / display.scale, 0, cropper.image.height),
  };
}

function drawCropper() {
  if (!cropper.image || !cropper.rect) return;
  const canvas = els.cropCanvas;
  const ctx = canvas.getContext("2d");
  cropper.display = getCropDisplay();
  const display = cropper.display;
  const crop = sourceToCanvasRect(cropper.rect);

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#0b1020";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(cropper.image, display.x, display.y, display.width, display.height);

  ctx.fillStyle = "rgba(2, 6, 23, 0.58)";
  ctx.fillRect(display.x, display.y, display.width, crop.y - display.y);
  ctx.fillRect(display.x, crop.y + crop.height, display.width, display.y + display.height - crop.y - crop.height);
  ctx.fillRect(display.x, crop.y, crop.x - display.x, crop.height);
  ctx.fillRect(crop.x + crop.width, crop.y, display.x + display.width - crop.x - crop.width, crop.height);

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.strokeRect(crop.x, crop.y, crop.width, crop.height);

  ctx.strokeStyle = "rgba(255, 255, 255, 0.76)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 3; i += 1) {
    const gx = crop.x + (crop.width * i) / 3;
    const gy = crop.y + (crop.height * i) / 3;
    ctx.beginPath();
    ctx.moveTo(gx, crop.y);
    ctx.lineTo(gx, crop.y + crop.height);
    ctx.moveTo(crop.x, gy);
    ctx.lineTo(crop.x + crop.width, gy);
    ctx.stroke();
  }

  ctx.fillStyle = "#ffffff";
  const handles = [
    [crop.x, crop.y],
    [crop.x + crop.width, crop.y],
    [crop.x, crop.y + crop.height],
    [crop.x + crop.width, crop.y + crop.height],
  ];
  for (const [x, y] of handles) {
    ctx.fillRect(x - 5, y - 5, 10, 10);
  }
}

function detectCropHit(point) {
  const crop = sourceToCanvasRect(cropper.rect);
  const corners = {
    nw: [crop.x, crop.y],
    ne: [crop.x + crop.width, crop.y],
    sw: [crop.x, crop.y + crop.height],
    se: [crop.x + crop.width, crop.y + crop.height],
  };
  for (const [handle, [x, y]] of Object.entries(corners)) {
    if (Math.hypot(point.x - x, point.y - y) <= 20) return handle;
  }
  if (point.x >= crop.x && point.x <= crop.x + crop.width && point.y >= crop.y && point.y <= crop.y + crop.height) {
    return "move";
  }
  return "move-new";
}

function startCropDrag(event) {
  if (!cropper.image || !cropper.rect) return;
  event.preventDefault();
  cropper.display = getCropDisplay();
  const canvasPoint = canvasPointFromEvent(event);
  const display = cropper.display;
  const action = detectCropHit(canvasPoint);
  // 默认全图裁剪框的四个角柄正好压在图片显示区边缘，命中半径会伸到
  // 显示区外侧；先判角柄再做边界检查，否则点角柄偏外半格就被吞掉。
  const insideDisplay =
    canvasPoint.x >= display.x &&
    canvasPoint.x <= display.x + display.width &&
    canvasPoint.y >= display.y &&
    canvasPoint.y <= display.y + display.height;
  if (!insideDisplay && (action === "move" || action === "move-new")) {
    return;
  }

  const sourcePoint = sourcePointFromCanvas(canvasPoint);
  if (action === "move-new") {
    cropper.rect = clampMovedRect(
      {
        ...cropper.rect,
        x: sourcePoint.x - cropper.rect.width / 2,
        y: sourcePoint.y - cropper.rect.height / 2,
      },
      cropper.image,
    );
  }

  cropper.drag = {
    action: action === "move-new" ? "move" : action,
    startX: sourcePoint.x,
    startY: sourcePoint.y,
    startRect: { ...cropper.rect },
  };
  drawCropper();
}

function moveCropDrag(event) {
  if (!cropper.drag || !cropper.image) return;
  const point = sourcePointFromCanvas(canvasPointFromEvent(event));
  const drag = cropper.drag;

  if (drag.action === "move") {
    cropper.rect = clampMovedRect(
      {
        ...drag.startRect,
        x: drag.startRect.x + point.x - drag.startX,
        y: drag.startRect.y + point.y - drag.startY,
      },
      cropper.image,
    );
  } else {
    cropper.rect = resizeCropRect(drag.action, drag.startRect, point, cropper.image, cropper.aspect);
  }
  drawCropper();
}

function stopCropDrag() {
  cropper.drag = null;
}

function clampMovedRect(rect, image) {
  return {
    ...rect,
    x: clamp(rect.x, 0, image.width - rect.width),
    y: clamp(rect.y, 0, image.height - rect.height),
  };
}

function resizeCropRect(handle, startRect, point, image, aspect) {
  const anchorX = handle.includes("w") ? startRect.x + startRect.width : startRect.x;
  const anchorY = handle.includes("n") ? startRect.y + startRect.height : startRect.y;
  let width = Math.max(20, Math.abs(point.x - anchorX));
  let height = Math.max(20, Math.abs(point.y - anchorY));

  if (aspect) {
    const horizontalChange = Math.abs(width - startRect.width);
    const verticalChange = Math.abs(height - startRect.height) * aspect;
    if (horizontalChange >= verticalChange) height = width / aspect;
    else width = height * aspect;
  }

  if (aspect) {
    const maxWidth = Math.min(image.width, image.height * aspect);
    width = clamp(width, 20, maxWidth);
    height = width / aspect;
  } else {
    width = Math.min(width, image.width);
    height = Math.min(height, image.height);
  }
  let x = handle.includes("w") ? anchorX - width : anchorX;
  let y = handle.includes("n") ? anchorY - height : anchorY;

  if (x < 0) x = 0;
  if (y < 0) y = 0;
  if (x + width > image.width) x = image.width - width;
  if (y + height > image.height) y = image.height - height;
  return fitRectToAspect({ x, y, width, height }, image, aspect);
}

// [[image:a|b]] 双图拼图：两张图左右并排合成一块；
// 第三段是可选的整体比例，如 [[image:a|b|4x3]]
const PAIR_RATIOS = { "16x9": 16 / 9, "3x2": 3 / 2, "4x3": 4 / 3, "1x1": 1 };
const DEFAULT_PAIR_RATIO = "16x9";

function normalizePairRatio(value) {
  return PAIR_RATIOS[value] ? value : DEFAULT_PAIR_RATIO;
}

function resolveInternalImagePairBlock(line) {
  const pair = line.match(/^\[\[image:([\w-]+)\|([\w-]+)(?:\|([\w-]+))?\]\]$/);
  return pair ? { ids: [pair[1], pair[2]], ratio: normalizePairRatio(pair[3]) } : null;
}

function resolveMarkdownImageBlock(line, imageLookup) {
  const internal = line.match(/^\[\[image:([\w-]+)\]\]$/);
  if (internal) return internal[1];

  const obsidian = line.match(/^!\[\[([^\]\n]+)\]\]$/);
  if (obsidian) return resolveObsidianImageReference(obsidian[1].split("|")[0].trim(), imageLookup).id || null;

  const markdown = line.match(/^!\[[^\]\n]*\]\((?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\)$/);
  if (markdown) return resolveObsidianImageReference(markdown[1] || markdown[2], imageLookup).id || null;
  return null;
}

function isMarkdownImageBlock(line) {
  return /^\[\[image:[\w-]+\]\]$/.test(line)
    || /^!\[\[[^\]\n]+\]\]$/.test(line)
    || /^!\[[^\]\n]*\]\((?:<[^>]+>|[^\s)]+)(?:\s+[^)]*)?\)$/.test(line);
}

function collectMultilineInlineMarkers(text) {
  const markers = [];
  let searchFrom = 0;
  while (searchFrom < text.length) {
    const open = text.indexOf("{{underline:", searchFrom);
    if (open === -1) break;
    const marker = matchUnderlineMarker(text, open);
    if (marker && text.slice(marker.innerStart, marker.innerEnd).includes("\n")) {
      markers.push({
        ...marker,
        open,
        inlineStyle: { underline: marker.style },
        tokens: applyInlineStyle(
          parseInline(text.slice(marker.innerStart, marker.innerEnd), marker.innerStart),
          { underline: marker.style },
        ),
      });
    }
    searchFrom = open + 2;
  }

  const stack = [];
  for (const match of text.matchAll(inlineHtmlSpanPattern())) {
    if (match[1]) continue; // 反引号里的 HTML 是代码，不是排版标签。
    if (!/^<\//.test(match[0])) {
      stack.push({ open: match.index, innerStart: match.index + match[0].length, inlineStyle: inlineHtmlSpanStyle(match[0]) });
      continue;
    }
    const marker = stack.pop();
    if (!marker) continue;
    const inner = text.slice(marker.innerStart, match.index);
    if (!inner.includes("\n")) continue;
    markers.push({
      ...marker,
      innerEnd: match.index,
      end: match.index + match[0].length,
      tokens: applyInlineStyle(parseInline(inner, marker.innerStart), marker.inlineStyle),
    });
  }
  return markers;
}

function sliceInlineTokensBySourceRange(tokens, start, end) {
  const sliced = [];
  for (const token of tokens) {
    if (!Number.isFinite(token.sourceStart) || !Number.isFinite(token.sourceEnd)) continue;
    if (token.sourceEnd <= start || token.sourceStart >= end) continue;
    if (token.type === "image") {
      sliced.push({ ...token });
      continue;
    }
    const from = Math.max(start, token.sourceStart);
    const to = Math.min(end, token.sourceEnd);
    if (to <= from) continue;
    const textStart = from - token.sourceStart;
    const textEnd = to - token.sourceStart;
    const text = token.text.slice(textStart, textEnd);
    if (!text) continue;
    sliced.push({ ...token, text, sourceStart: from, sourceEnd: to });
  }
  return sliced;
}

function parseInlineSourceRange(source, start, end, multilineMarkers = []) {
  const safeStart = clamp(Number(start) || 0, 0, source.length);
  const safeEnd = clamp(Number(end) || safeStart, safeStart, source.length);
  const relevant = multilineMarkers.filter((marker) => marker.open < safeEnd && marker.end > safeStart);
  if (!relevant.length) return parseInline(source.slice(safeStart, safeEnd), safeStart);

  const syntaxRanges = relevant.flatMap((marker) => [
    { start: marker.open, end: marker.innerStart },
    { start: marker.innerEnd, end: marker.end },
  ]);
  const boundaries = new Set([safeStart, safeEnd]);
  for (const marker of relevant) {
    for (const boundary of [marker.open, marker.innerStart, marker.innerEnd, marker.end]) {
      if (boundary > safeStart && boundary < safeEnd) boundaries.add(boundary);
    }
  }

  const points = [...boundaries].sort((a, b) => a - b);
  const tokens = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const partStart = points[index];
    const partEnd = points[index + 1];
    if (partEnd <= partStart) continue;
    if (syntaxRanges.some((range) => range.start <= partStart && partEnd <= range.end)) continue;

    const active = relevant
      .filter((marker) => marker.innerStart <= partStart && partEnd <= marker.innerEnd)
      .sort((a, b) => (a.innerEnd - a.innerStart) - (b.innerEnd - b.innerStart));
    let partTokens = active.length
      ? sliceInlineTokensBySourceRange(active[0].tokens, partStart, partEnd)
      : parseInline(source.slice(partStart, partEnd), partStart);
    for (const marker of active) {
      partTokens = applyInlineStyle(partTokens, marker.inlineStyle);
    }
    tokens.push(...partTokens);
  }
  return tokens;
}

function parseBlocks(content, images = {}) {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const multilineMarkers = collectMultilineInlineMarkers(normalized);
  const imageLookup = buildImageReferenceLookup(images);
  const lineOffsets = [];
  let runningOffset = 0;
  lines.forEach((line) => {
    lineOffsets.push(runningOffset);
    runningOffset += line.length + 1;
  });
  const blocks = [];
  let paragraphLines = [];
  let paragraphStart = null;
  let paragraphEnd = null;
  let lastQuoteLineIndex = -2;
  let inCode = false;

  const flushParagraph = () => {
    if (!paragraphLines.length) return;
    blocks.push({ type: "p", lines: paragraphLines, sourceStart: paragraphStart, sourceEnd: paragraphEnd });
    paragraphLines = [];
    paragraphStart = null;
    paragraphEnd = null;
  };

  const appendParagraphLine = (tokens, index, line) => {
    if (!tokens.length) return;
    paragraphLines.push(tokens);
    if (paragraphStart === null) paragraphStart = lineOffsets[index];
    paragraphEnd = lineOffsets[index] + line.length;
  };

  const appendParagraphTokens = (tokens, index, line) => {
    let textTokens = [];
    for (const token of tokens) {
      if (token.type !== "image") {
        textTokens.push(token);
        continue;
      }
      appendParagraphLine(textTokens, index, line);
      flushParagraph();
      textTokens = [];
      if (images[token.imageId]) {
        blocks.push({
          type: "image",
          id: token.imageId,
          sourceStart: token.sourceStart,
          sourceEnd: token.sourceEnd,
        });
      }
    }
    appendParagraphLine(textTokens, index, line);
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const hasContentBeforeLine = blocks.length > 0 || paragraphLines.length > 0;
    const leading = line.match(/^\s*/)[0].length;
    const trailing = line.match(/\s*$/)[0].length;
    const trimmed = line.slice(leading, line.length - trailing);
    const trimmedStart = lineOffsets[index] + leading;

    if (trimmed.startsWith("```")) {
      flushParagraph();
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      appendParagraphLine([{ text: line, code: true, sourceStart: lineOffsets[index], sourceEnd: lineOffsets[index] + line.length }], index, line);
      continue;
    }

    if (trimmed) {
      const pairBlock = resolveInternalImagePairBlock(trimmed);
      const imageId = resolveMarkdownImageBlock(trimmed, imageLookup);
      if (pairBlock) {
        flushParagraph();
        const validIds = pairBlock.ids.filter((id) => images[id]);
        if (validIds.length > 1) {
          blocks.push({
            type: "imagePair",
            ids: validIds,
            ratio: pairBlock.ratio,
            sourceStart: lineOffsets[index],
            sourceEnd: lineOffsets[index] + line.length,
          });
        } else if (validIds.length === 1) {
          // 拼图里的一张图被删掉时降级为单图
          blocks.push({
            type: "image",
            id: validIds[0],
            sourceStart: lineOffsets[index],
            sourceEnd: lineOffsets[index] + line.length,
          });
        }
      } else if (isMarkdownImageBlock(trimmed)) {
        flushParagraph();
        if (imageId) {
          blocks.push({
            type: "image",
            id: imageId,
            sourceStart: lineOffsets[index],
            sourceEnd: lineOffsets[index] + line.length,
          });
        }
      } else if (isMarkdownTableHeader(trimmed, lines[index + 1])) {
        flushParagraph();
        const headerCells = splitMarkdownTableRow(trimmed);
        const rows = [];
        let rowIndex = index + 2;
        while (rowIndex < lines.length) {
          const cells = splitMarkdownTableRow(lines[rowIndex].trim());
          if (!cells || !cells.length) break;
          rows.push(cells.map((cell) => parseInline(cell)));
          rowIndex += 1;
        }
        const finalRowIndex = Math.max(index + 1, rowIndex - 1);
        blocks.push({
          type: "table",
          header: headerCells.map((cell) => parseInline(cell)),
          rows,
          sourceStart: lineOffsets[index],
          sourceEnd: lineOffsets[finalRowIndex] + lines[finalRowIndex].length,
        });
        index = rowIndex - 1;
      } else {
        const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
        const listMarker = trimmed.match(/^([-*+]\s+|\d+[.)]\s+)/);
        if (heading) {
          flushParagraph();
          const level = heading[1].length;
          const contentStart = trimmedStart + heading[0].length - heading[2].length;
          blocks.push({
            type: level === 1 ? "h1" : level === 2 ? "h2" : "h3",
            tokens: parseInlineSourceRange(
              normalized,
              contentStart,
              trimmedStart + trimmed.length,
              multilineMarkers,
            ),
            sourceStart: lineOffsets[index],
            sourceEnd: lineOffsets[index] + line.length,
          });
        } else if (trimmed.startsWith("> ")) {
          flushParagraph();
          const contentStart = trimmedStart + 2 + countLeadingSpaces(trimmed.slice(2));
          const quoteTokens = parseInlineSourceRange(
            normalized,
            contentStart,
            contentStart + trimmed.slice(2).trim().length,
            multilineMarkers,
          );
          // 连续的 > 行归入同一个引用块，每行仍各自换行；空行才断开
          const previousBlock = blocks[blocks.length - 1];
          if (lastQuoteLineIndex === index - 1 && previousBlock?.type === "quote") {
            previousBlock.lines.push(quoteTokens);
            previousBlock.sourceEnd = lineOffsets[index] + line.length;
          } else {
            blocks.push({
              type: "quote",
              lines: [quoteTokens],
              sourceStart: lineOffsets[index],
              sourceEnd: lineOffsets[index] + line.length,
            });
          }
          lastQuoteLineIndex = index;
        } else if (listMarker) {
          const itemStart = trimmedStart + listMarker[0].length;
          const itemTokens = parseInlineSourceRange(
            normalized,
            itemStart,
            trimmedStart + trimmed.length,
            multilineMarkers,
          );
          const bullet = {
            text: "• ",
            sourceStart: trimmedStart,
            sourceEnd: itemStart,
          };
          const bulletMarkers = multilineMarkers
            .filter((marker) => marker.innerStart <= trimmedStart && itemStart <= marker.innerEnd)
            .sort((a, b) => (a.innerEnd - a.innerStart) - (b.innerEnd - b.innerStart));
          const styledBullet = bulletMarkers.reduce((tokens, marker) => applyInlineStyle(tokens, marker.inlineStyle), [bullet]);
          appendParagraphTokens([...styledBullet, ...itemTokens], index, line);
        } else if (/^([-*_])(?:\s*\1){2,}\s*$/.test(trimmed)) {
          flushParagraph();
          blocks.push({ type: "spacer", sourceStart: lineOffsets[index], sourceEnd: lineOffsets[index] + line.length });
        } else {
          appendParagraphTokens(
            parseInlineSourceRange(
              normalized,
              trimmedStart,
              trimmedStart + trimmed.length,
              multilineMarkers,
            ),
            index,
            line,
          );
        }
      }
    } else {
      flushParagraph();
      if (hasContentBeforeLine) {
        blocks.push({ type: "spacer", sourceStart: lineOffsets[index], sourceEnd: lineOffsets[index] });
      }
    }
  }

  flushParagraph();
  return blocks;
}

function splitMarkdownTableRow(line) {
  const value = String(line || "").trim();
  if (!value.includes("|")) return null;
  const cells = value.replace(/^\|/, "").replace(/\|$/, "").split("|").map((cell) => cell.trim());
  return cells.length > 1 ? cells : null;
}

function isMarkdownTableDivider(line) {
  const cells = splitMarkdownTableRow(line);
  return Boolean(cells?.length) && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isMarkdownTableHeader(line, nextLine) {
  return Boolean(splitMarkdownTableRow(line)?.length) && isMarkdownTableDivider(nextLine);
}

function countLeadingSpaces(text) {
  return text.match(/^\s*/)[0].length;
}

function applyInlineStyle(tokens, style) {
  return tokens.map((token) => {
    const next = { ...token };
    for (const [key, value] of Object.entries(style)) {
      if (next[key] === undefined) next[key] = value;
    }
    return next;
  });
}

function matchInlineMarker(text, i, kind) {
  const head = `{{${kind}:`;
  if (!text.startsWith(head, i)) return null;
  const colorEnd = text.indexOf("|", i + head.length);
  if (colorEnd === -1) return null;
  const color = text.slice(i + head.length, colorEnd);
  if (!/^#[0-9a-fA-F]{3,8}$/.test(color)) return null;
  const close = findMatchingMarkerClose(text, i);
  if (close === -1) return null;
  return { color, innerStart: colorEnd + 1, innerEnd: close - 2, end: close };
}

function matchUnderlineMarker(text, i) {
  const match = text.slice(i).match(/^\{\{underline:(solid|dashed)\|/);
  if (!match) return null;
  const close = findMatchingMarkerClose(text, i);
  if (close === -1) return null;
  return {
    style: match[1],
    innerStart: i + match[0].length,
    innerEnd: close - 2,
    end: close,
  };
}

function inlineHtmlSpanPattern() {
  return /(`+)(?!`)[\s\S]*?\1(?!`)|<\/?span\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
}

const inlineHtmlColors = new Map();
let inlineHtmlColorContext = null;

function inlineHtmlColor(value) {
  const color = String(value || "").trim();
  if (!color || /(?:var|env|url)\(|^(?:inherit|initial|unset|revert|currentcolor)$/i.test(color)) return "";
  if (inlineHtmlColors.has(color)) return inlineHtmlColors.get(color);
  if (!CSS.supports("color", color)) return "";
  if (!inlineHtmlColorContext) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    inlineHtmlColorContext = canvas.getContext("2d", { willReadFrequently: true });
  }
  const context = inlineHtmlColorContext;
  if (!context) return "";
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const channels = Array.from(context.getImageData(0, 0, 1, 1).data);
  const normalized = `#${channels.slice(0, channels[3] === 255 ? 3 : 4).map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
  inlineHtmlColors.set(color, normalized);
  return normalized;
}

function decodeInlineHtmlEntity(entity) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
  const name = entity.slice(1, -1);
  if (Object.hasOwn(named, name)) return named[name];
  if (!/^#(?:x[\da-f]+|\d+)$/i.test(name)) return entity;
  const point = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : entity;
}

function inlineHtmlSpanStyle(tag) {
  // 只读取允许的文字样式；原始标签、事件、class 和其他 CSS 不进入页面。
  const match = tag.match(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
  if (!match) return {};
  const declaration = document.createElement("span").style;
  declaration.cssText = (match[1] ?? match[2] ?? match[3]).replace(/&(?:#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, decodeInlineHtmlEntity);
  const style = {};
  const color = inlineHtmlColor(declaration.color);
  const background = inlineHtmlColor(declaration.backgroundColor);
  if (color) style.color = color;
  if (background) style.bgColor = background;
  if (declaration.fontWeight) style.bold = /^(?:bold|bolder|[7-9]00|1000)$/.test(declaration.fontWeight);
  if (declaration.fontStyle) style.italic = /^(?:italic|oblique)/.test(declaration.fontStyle);
  if (declaration.textDecorationLine) {
    style.underline = declaration.textDecorationLine.includes("underline")
      ? declaration.textDecorationStyle === "dashed" ? "dashed" : "solid"
      : false;
  }
  return style;
}

function matchInlineHtmlSpan(text, start) {
  const pattern = inlineHtmlSpanPattern();
  pattern.lastIndex = start;
  const opening = pattern.exec(text);
  if (!opening || opening.index !== start || !/^<span\b/i.test(opening[0])) return null;
  let depth = 1;
  for (let match; (match = pattern.exec(text));) {
    if (match[1]) continue;
    depth += /^<\//.test(match[0]) ? -1 : 1;
    if (!depth) return {
      innerStart: start + opening[0].length,
      innerEnd: match.index,
      end: pattern.lastIndex,
      style: inlineHtmlSpanStyle(opening[0]),
    };
  }
  return null;
}

function parseInline(text, baseStart = 0) {
  const tokens = [];
  let i = 0;

  while (i < text.length) {
    const codeMatch = text.slice(i).match(/^(`+)(?!`)([\s\S]*?)\1(?!`)/);
    if (codeMatch) {
      tokens.push({ text: codeMatch[2], code: true, sourceStart: baseStart + i + codeMatch[1].length, sourceEnd: baseStart + i + codeMatch[0].length - codeMatch[1].length });
      i += codeMatch[0].length;
      continue;
    }

    const spanMatch = text[i] === "<" ? matchInlineHtmlSpan(text, i) : null;
    if (spanMatch) {
      tokens.push(...applyInlineStyle(
        parseInline(text.slice(spanMatch.innerStart, spanMatch.innerEnd), baseStart + spanMatch.innerStart),
        spanMatch.style,
      ));
      i = spanMatch.end;
      continue;
    }

    const entityMatch = text.slice(i).match(/^&(?:#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/i);
    if (entityMatch) {
      tokens.push({ text: decodeInlineHtmlEntity(entityMatch[0]), sourceStart: baseStart + i, sourceEnd: baseStart + i + entityMatch[0].length });
      i += entityMatch[0].length;
      continue;
    }

    const imageMatch = text.slice(i).match(/^\[\[image:([\w-]+)\]\]/);
    if (imageMatch) {
      tokens.push({
        type: "image",
        imageId: imageMatch[1],
        sourceStart: baseStart + i,
        sourceEnd: baseStart + i + imageMatch[0].length,
      });
      i += imageMatch[0].length;
      continue;
    }

    // [文字](链接)：从 Obsidian 等处粘贴过来的超链接，此前会把方括号和整条
    // URL 原样显示出来。这里解析成文字，链接留给长文的 <a> 用。
    const linkMatch = text.slice(i).match(/^\[([^\[\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))*)(?:\s+"[^"]*")?\)/);
    if (linkMatch) {
      const href = /^(?:https?:|mailto:)/i.test(linkMatch[2]) ? linkMatch[2] : "";
      const inner = parseInline(linkMatch[1], baseStart + i + 1);
      tokens.push(...(href ? applyInlineStyle(inner, { link: href }) : inner));
      i += linkMatch[0].length;
      continue;
    }

    const underlineMatch = matchUnderlineMarker(text, i);
    if (underlineMatch) {
      tokens.push(
        ...applyInlineStyle(
          parseInline(text.slice(underlineMatch.innerStart, underlineMatch.innerEnd), baseStart + underlineMatch.innerStart),
          { underline: underlineMatch.style },
        ),
      );
      i = underlineMatch.end;
      continue;
    }

    const colorMatch = matchInlineMarker(text, i, "color");
    if (colorMatch) {
      tokens.push(
        ...applyInlineStyle(
          parseInline(text.slice(colorMatch.innerStart, colorMatch.innerEnd), baseStart + colorMatch.innerStart),
          { color: colorMatch.color },
        ),
      );
      i = colorMatch.end;
      continue;
    }

    const bgMatch = matchInlineMarker(text, i, "bg");
    if (bgMatch) {
      tokens.push(
        ...applyInlineStyle(
          parseInline(text.slice(bgMatch.innerStart, bgMatch.innerEnd), baseStart + bgMatch.innerStart),
          { bgColor: bgMatch.color },
        ),
      );
      i = bgMatch.end;
      continue;
    }

    if (text.startsWith("***", i)) {
      const close = text.indexOf("***", i + 3);
      if (close !== -1) {
        tokens.push(
          ...applyInlineStyle(
            parseInline(text.slice(i + 3, close), baseStart + i + 3),
            { bold: true, italic: true },
          ),
        );
        i = close + 3;
        continue;
      }
    }

    if (text.startsWith("**", i)) {
      const close = text.indexOf("**", i + 2);
      if (close !== -1) {
        tokens.push(...applyInlineStyle(parseInline(text.slice(i + 2, close), baseStart + i + 2), { bold: true }));
        i = close + 2;
        continue;
      }
    }

    if (text.startsWith("*", i)) {
      const close = text.indexOf("*", i + 1);
      if (close !== -1) {
        tokens.push(...applyInlineStyle(parseInline(text.slice(i + 1, close), baseStart + i + 1), { italic: true }));
        i = close + 1;
        continue;
      }
    }

    const nextMarkers = ["<", "`", "&", "[[image:", "[", "{{underline:", "{{color:", "{{bg:", "***", "**", "*"]
      .map((marker) => text.indexOf(marker, i + 1))
      .filter((index) => index !== -1);
    const next = nextMarkers.length ? Math.min(...nextMarkers) : text.length;
    tokens.push({ text: text.slice(i, next), sourceStart: baseStart + i, sourceEnd: baseStart + next });
    i = next;
  }

  return tokens.filter((token) => token.type === "image" || token.text?.length > 0);
}

function styleForBlock(type, settings) {
  const baseSize = settings.fontSize;
  const fontSettings = {
    zhFont: settings.zhFont,
    enFont: settings.enFont,
  };
  if (type === "h1") {
    return {
      ...fontSettings,
      size: Math.round(baseSize * 1.36),
      lineHeight: 1.45,
      weight: 650,
      italic: false,
      marginTop: 22,
      marginBottom: 10,
      color: settings.textColor,
    };
  }
  if (type === "h2") {
    return {
      ...fontSettings,
      size: Math.round(baseSize * 1.12),
      lineHeight: 1.55,
      weight: 560,
      italic: false,
      marginTop: 20,
      marginBottom: 6,
      color: settings.textColor,
    };
  }
  if (type === "h3") {
    return {
      ...fontSettings,
      size: Math.round(baseSize * 1.02),
      lineHeight: 1.55,
      weight: 620,
      italic: false,
      marginTop: 16,
      marginBottom: 4,
      color: settings.textColor,
    };
  }
  if (type === "quote") {
    return {
      ...fontSettings,
      size: baseSize,
      lineHeight: settings.lineHeight,
      weight: CARD_BODY_FONT_WEIGHT,
      strokeWidth: CARD_BODY_STROKE_WIDTH,
      italic: false,
      marginTop: 18,
      marginBottom: 10,
      color: settings.textColor,
      quote: true,
    };
  }
  return {
    ...fontSettings,
    size: baseSize,
    lineHeight: settings.lineHeight,
    weight: CARD_BODY_FONT_WEIGHT,
    strokeWidth: CARD_BODY_STROKE_WIDTH,
    italic: false,
    marginTop: 16,
    marginBottom: 10,
    color: settings.textColor,
  };
}

function fontString(style, token = {}) {
  const italic = token.italic || style.italic ? "italic " : "";
  const weight = token.bold ? Math.max(700, Number(style.weight) || CARD_BODY_FONT_WEIGHT) : style.weight;
  return `${italic}${weight} ${style.size}px ${fontFamilyForText(token.text, style)}`;
}

function fontFamilyForText(text, settings) {
  const zhFont = FONT_STACKS[settings.zhFont] || FONT_STACKS["zh-system"];
  const enFont = FONT_STACKS[settings.enFont] || FONT_STACKS["en-system"];
  const emojiFont = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';
  return /[A-Za-z0-9_@#%+./:-]/.test(text || "") ? `${enFont}, ${zhFont}, ${emojiFont}` : `${zhFont}, ${enFont}, ${emojiFont}`;
}

function splitTokenText(token) {
  const text = token.text || "";
  const segments = graphemeSegments(text);
  const units = [];
  let word = null;

  function flushWord() {
    if (!word) return;
    units.push(word);
    word = null;
  }

  for (const segment of segments) {
    if (/^[A-Za-z0-9_@#%+./:-]$/.test(segment.text)) {
      if (!word) word = { text: "", start: segment.start, end: segment.end };
      word.text += segment.text;
      word.end = segment.end;
      continue;
    }
    flushWord();
    units.push(segment);
  }

  flushWord();
  return units;
}

const graphemeSegmenter = window.Intl?.Segmenter ? new Intl.Segmenter("zh", { granularity: "grapheme" }) : null;

function graphemeSegments(text) {
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), (part) => ({
      text: part.segment,
      start: part.index,
      end: part.index + part.segment.length,
    }));
  }

  const result = [];
  let index = 0;
  for (const char of Array.from(text)) {
    result.push({ text: char, start: index, end: index + char.length });
    index += char.length;
  }
  return result;
}

function isNoLineStartPunctuation(text) {
  return /^[,.;:!?，。！？；：、…）\])}】》〉」』”’"'、]+$/.test(text);
}

function isNoLineEndPunctuation(text) {
  return /^[（\[(【《〈「『“‘"']+$/.test(text);
}

function wrapTokens(ctx, tokens, style, maxWidth) {
  const lines = [];
  let line = [];
  let width = 0;

  function pushLine() {
    while (line.length && /^\s+$/.test(line[0].text)) {
      width -= measureToken(ctx, line[0], style);
      line.shift();
    }
    while (line.length && /^\s+$/.test(line[line.length - 1].text)) {
      width -= measureToken(ctx, line[line.length - 1], style);
      line.pop();
    }
    if (line.length) lines.push(line);
    line = [];
    width = 0;
  }

  for (const token of tokens) {
    for (const unit of splitTokenText(token)) {
      const part = {
        ...token,
        text: unit.text,
        sourceStart: token.sourceStart + unit.start,
        sourceEnd: unit.end === token.text.length ? token.sourceEnd : token.sourceStart + unit.end,
      };
      const measured = measureToken(ctx, part, style);
      const shouldStayWithPrevious = isNoLineStartPunctuation(unit.text);
      const previousText = line.length ? line[line.length - 1].text : "";
      const previousNeedsNext = isNoLineEndPunctuation(previousText);

      if (width + measured > maxWidth && line.length && !shouldStayWithPrevious && !previousNeedsNext) {
        pushLine();
      }
      if (!line.length && /^\s+$/.test(unit.text)) continue;
      if (!line.length && shouldStayWithPrevious && lines.length) {
        lines[lines.length - 1].push(part);
        continue;
      }
      line.push(part);
      width += measured;
    }
  }

  pushLine();
  return lines;
}

function wrapBlockLines(ctx, block, style, maxWidth) {
  if (!block.lines) return wrapTokens(ctx, block.tokens, style, maxWidth);
  const lines = [];
  for (const sourceLine of block.lines) {
    lines.push(...wrapTokens(ctx, sourceLine, style, maxWidth));
  }
  return lines;
}

function buildTableLayout(ctx, block, settings, maxWidth) {
  const columns = Math.max(1, block.header.length, ...block.rows.map((row) => row.length));
  const cellWidth = maxWidth / columns;
  const headerStyle = {
    ...styleForBlock("h3", settings),
    size: Math.max(18, Math.round(settings.fontSize * 0.76)),
    lineHeight: 1.35,
  };
  const bodyStyle = {
    ...styleForBlock("p", settings),
    size: Math.max(17, Math.round(settings.fontSize * 0.72)),
    lineHeight: 1.4,
  };
  const rowPadding = 10;
  const makeRow = (cells, style) => {
    const lines = Array.from({ length: columns }, (_, index) => wrapTokens(ctx, cells[index] || [], style, Math.max(34, cellWidth - rowPadding * 2)));
    const lineHeight = Math.ceil(style.size * style.lineHeight);
    return {
      cells: lines,
      style,
      lineHeight,
      height: Math.max(lineHeight, ...lines.map((cellLines) => cellLines.length * lineHeight)) + rowPadding * 2,
    };
  };
  const rows = [makeRow(block.header, headerStyle), ...block.rows.map((row) => makeRow(row, bodyStyle))];
  return {
    columns,
    cellWidth,
    rows,
    height: rows.reduce((total, row) => total + row.height, 0),
  };
}

function blankLineGap(settings) {
  return Math.max(18, Math.ceil(settings.fontSize * 0.8));
}

function tokenLetterSpacing(token, style) {
  if (!token?.text || /^\s+$/.test(token.text)) return 0;
  return Math.max(0.8, style.size * 0.025);
}

function glyphWidth(ctx, token, style) {
  ctx.font = fontString(style, token);
  return ctx.measureText(token.text).width;
}

function measureToken(ctx, token, style) {
  return glyphWidth(ctx, token, style) + tokenLetterSpacing(token, style);
}

function getImageSourceRect(image, crop) {
  return clampCropRect(crop, image);
}

function imageBlockSize(sourceRect, maxWidth, maxHeight, layout = null) {
  const normalized = normalizeImageLayout(layout);
  const aspect = sourceRect.width / sourceRect.height;
  const baseWidth = Math.min(maxWidth, maxHeight * aspect);
  const legacyMaxScale = baseWidth > 0 ? maxWidth / baseWidth : 1;
  const fixedWidth = normalized.fixedWidth && normalized.fixedHeight ? clamp(normalized.fixedWidth, 80, maxWidth) : null;
  const fixedHeight = normalized.fixedWidth && normalized.fixedHeight ? clamp(normalized.fixedHeight, 80, maxHeight) : null;
  let width = fixedWidth || (normalized.widthPercent
    ? maxWidth * (normalized.widthPercent / 100)
    : baseWidth * clamp(normalized.widthScale, 0.25, legacyMaxScale));
  let height = fixedHeight || width / aspect;
  const fitScale = Math.min(1, maxWidth / Math.max(1, width), maxHeight / Math.max(1, height));
  width *= fitScale;
  height *= fitScale;
  const maxOffset = Math.max(0, maxWidth - width);
  let offsetX = maxOffset / 2;

  if (normalized.align === "left") {
    offsetX = 0;
  } else if (normalized.align === "right") {
    offsetX = maxOffset;
  }

  return {
    width,
    height,
    offsetX,
    baseWidth,
    maxWidth,
    resizeMaxWidth: baseWidth,
  };
}

function normalizeImageLayout(layout = {}) {
  const value = layout || {};
  const align = ["left", "center", "right"].includes(value.align) ? value.align : "center";
  const rawPercent = Number(value.widthPercent);
  const widthPercent = Number.isFinite(rawPercent) && rawPercent > 0 ? clamp(rawPercent, 25, 100) : null;
  const rawFixedWidth = Number(value.fixedWidth);
  const rawFixedHeight = Number(value.fixedHeight);
  const fixedWidth = Number.isFinite(rawFixedWidth) && rawFixedWidth > 0 ? clamp(rawFixedWidth, 80, CARD_CONTENT_WIDTH) : null;
  const fixedHeight = Number.isFinite(rawFixedHeight) && rawFixedHeight > 0 ? clamp(rawFixedHeight, 80, CARD_MAX_IMAGE_HEIGHT) : null;
  return {
    widthScale: clamp(Number(value.widthScale) || 1, 0.25, 20),
    widthPercent,
    fixedWidth,
    fixedHeight,
    align,
  };
}

function imageMaxHeightForLayout(layout, fallbackMaxHeight, absoluteMaxHeight = fallbackMaxHeight) {
  const normalized = normalizeImageLayout(layout);
  if (!normalized.fixedHeight) return fallbackMaxHeight;
  return clamp(normalized.fixedHeight, 80, Math.max(80, absoluteMaxHeight));
}

function contentBoundsForHeader(showHeader) {
  return {
    left: CARD_SIDE_PADDING,
    right: CANVAS_WIDTH - CARD_SIDE_PADDING,
    top: showHeader ? 158 : CARD_SIDE_PADDING,
    bottom: CANVAS_HEIGHT - 62,
  };
}

function normalizeCardImageMargin(value, fallback) {
  if (value === "" || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? clamp(Math.round(parsed), 0, 120) : fallback;
}

function normalizeArticleImageMargin(value, fallback) {
  if (value === "" || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? clamp(Math.round(parsed), 0, 80) : fallback;
}

function isRenderableImageBlock(block, images) {
  if (!block) return false;
  if (block.type === "image") return Boolean(images?.[block.id]);
  if (block.type === "imagePair") return Boolean(block.ids?.some((id) => images?.[id]));
  return false;
}

function nextNonSpacerBlock(blocks, startIndex) {
  for (let index = startIndex; index < blocks.length; index += 1) {
    if (blocks[index]?.type !== "spacer") return blocks[index];
  }
  return null;
}

// 正文行框内文字基线偏下，上下内留白存在约 6px 的视觉差；
// 对图片下方正文做等量补偿，保证上下间距填相同数值时肉眼观感对称。
function cardBodyLeadingSkew(settings) {
  const size = settings.fontSize || DEFAULT_CARD_FONT_SIZE;
  const lineHeight = Math.ceil(size * (settings.lineHeight || DEFAULT_CARD_LINE_HEIGHT));
  const baseline = Math.round(lineHeight * 0.75);
  const topLeading = Math.max(0, baseline - size * 0.88);
  const bottomLeading = Math.max(0, lineHeight - (baseline + size * 0.12));
  return {
    skew: Math.round(topLeading - bottomLeading),
    maxComp: Math.floor(topLeading * 0.6),
  };
}

function cardImageBottomOffset(imageMarginTop, imageMarginBottom, nextContentBlock, settings) {
  if (isRenderableImageBlock(nextContentBlock, settings.images)) {
    return Math.max(imageMarginBottom, imageMarginTop);
  }
  if (nextContentBlock && (nextContentBlock.type === "p" || nextContentBlock.type === "quote")) {
    const { skew, maxComp } = cardBodyLeadingSkew(settings);
    return Math.max(-maxComp, imageMarginBottom - skew);
  }
  return imageMarginBottom;
}

async function buildPages(settings) {
  const measureCanvas = document.createElement("canvas");
  const ctx = measureCanvas.getContext("2d");
  const blocks = parseBlocks(settings.content, settings.images);
  const imageMarginTop = normalizeCardImageMargin(settings.imageMarginTop, DEFAULT_CARD_IMAGE_MARGIN_TOP);
  const imageMarginBottom = normalizeCardImageMargin(settings.imageMarginBottom, DEFAULT_CARD_IMAGE_MARGIN_BOTTOM);
  const avatar = await loadImage(settings.avatar).catch(() => null);
  const badge = await loadImage(verifiedBadgeSrc).catch(() => null);
  const imageCache = {};
  const pages = [];
  let page = createPage();
  const contentWidth = page.bounds.right - page.bounds.left;
  let y = page.bounds.top;
  let hasContent = false;
  let previousBlockType = null;

  function createPage() {
    const showHeader = settings.headerMode !== "none" && (settings.headerMode !== "first" || pages.length === 0);
    const bounds = contentBoundsForHeader(showHeader);
    return {
      avatar,
      badge,
      settings,
      showHeader,
      bounds,
      items: [],
    };
  }

  function finishPage() {
    if (page.items.length) {
      pages.push(page);
    }
    page = createPage();
    y = page.bounds.top;
    hasContent = false;
    previousBlockType = null;
  }

  function ensureSpace(height, topMargin = 0) {
    if (hasContent && y + topMargin + height > page.bounds.bottom) {
      finishPage();
    }
    if (!hasContent) topMargin = 0;
    y += topMargin;
  }

  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
    const block = blocks[blockIndex];
    if (block.type === "spacer") {
      // 图片前后紧邻的单个空行作为标准 Markdown 分隔符，不额外叠加默认空行高，
      // 让用户设置的“上间距 / 下间距”直接生效；连续多个空行仍保留完整空行高度。
      if (previousBlockType === "image") {
        previousBlockType = "imageSpacer";
        continue;
      }
      if (previousBlockType !== "imageSpacer" && isRenderableImageBlock(blocks[blockIndex + 1], settings.images)) {
        previousBlockType = "spacerBeforeImage";
        continue;
      }
      const spacerHeight = blankLineGap(settings);
      ensureSpace(spacerHeight, 0);
      y += spacerHeight;
      previousBlockType = "spacer";
      continue;
    }

    if (block.type === "table") {
      const table = buildTableLayout(ctx, block, settings, contentWidth);
      const topMargin = hasContent && !["spacer", "image", "imageSpacer"].includes(previousBlockType) ? 18 : 0;
      ensureSpace(table.height, topMargin);
      page.items.push({ type: "table", x: page.bounds.left, y, width: contentWidth, table, sourceStart: block.sourceStart, sourceEnd: block.sourceEnd });
      const followedByImage = isRenderableImageBlock(nextNonSpacerBlock(blocks, blockIndex + 1), settings.images);
      y += table.height + (followedByImage ? 0 : 18);
      hasContent = true;
      previousBlockType = "table";
      continue;
    }

    if (block.type === "imagePair") {
      const cells = [];
      for (const id of block.ids) {
        const data = settings.images[id];
        if (!data) continue;
        if (!imageCache[id]) {
          imageCache[id] = await loadImage(data.src).catch(() => null);
        }
        const img = imageCache[id];
        if (!img) continue;
        cells.push({ imageId: id, image: img, sourceRect: getImageSourceRect(img, data.crop) });
      }
      if (!cells.length) continue;
      // 拼图整体按 ratio 定高，两格等分，中缝露出卡片背景色；
      // 超过最大图高时保持比例缩小并水平居中
      const pairAspect = PAIR_RATIOS[normalizePairRatio(block.ratio)];
      let pairWidth = contentWidth;
      let pairHeight = Math.round(pairWidth / pairAspect);
      const pairMaxHeight = Math.min(settings.imageHeight, page.bounds.bottom - page.bounds.top);
      if (pairHeight > pairMaxHeight) {
        pairHeight = pairMaxHeight;
        pairWidth = Math.round(pairHeight * pairAspect);
      }
      const topMargin = hasContent && !["spacer", "image", "imageSpacer"].includes(previousBlockType) ? imageMarginTop : 0;
      ensureSpace(pairHeight, topMargin);
      page.items.push({
        type: "imagePair",
        cells,
        x: page.bounds.left + Math.round((contentWidth - pairWidth) / 2),
        y,
        width: pairWidth,
        height: pairHeight,
        gap: 5,
        radius: 13,
        sourceStart: block.sourceStart,
        sourceEnd: block.sourceEnd,
      });
      const nextContent = nextNonSpacerBlock(blocks, blockIndex + 1);
      y += pairHeight + cardImageBottomOffset(imageMarginTop, imageMarginBottom, nextContent, settings);
      hasContent = true;
      previousBlockType = "image";
      continue;
    }

    if (block.type === "image") {
      const data = settings.images[block.id];
      if (!data) continue;
      if (!imageCache[block.id]) {
        imageCache[block.id] = await loadImage(data.src).catch(() => null);
      }
      const img = imageCache[block.id];
      if (!img) continue;
      const sourceRect = getImageSourceRect(img, data.crop);
      const size = imageBlockSize(sourceRect, contentWidth, imageMaxHeightForLayout(data.layout, Math.min(settings.imageHeight, page.bounds.bottom - page.bounds.top), page.bounds.bottom - page.bounds.top), data.layout);
      const height = size.height;
      const topMargin = hasContent && !["spacer", "image", "imageSpacer"].includes(previousBlockType) ? imageMarginTop : 0;
      ensureSpace(height, topMargin);
      page.items.push({
        type: "image",
        imageId: block.id,
        image: img,
        sourceRect,
        baseWidth: size.baseWidth,
        maxWidth: size.maxWidth,
        x: page.bounds.left + size.offsetX,
        y,
        width: size.width,
        height,
        radius: 13,
        resizeMaxWidth: size.resizeMaxWidth,
        sourceStart: block.sourceStart,
        sourceEnd: block.sourceEnd,
      });
      const nextContent = nextNonSpacerBlock(blocks, blockIndex + 1);
      y += height + cardImageBottomOffset(imageMarginTop, imageMarginBottom, nextContent, settings);
      hasContent = true;
      previousBlockType = "image";
      continue;
    }

    const style = styleForBlock(block.type, settings);
    const lineHeight = Math.ceil(style.size * style.lineHeight);
    const textWidth = style.quote ? contentWidth - 28 : contentWidth;
    const lines = wrapBlockLines(ctx, block, style, textWidth);
    let firstLine = true;

    for (const line of lines) {
      const skipTopMargin = ["spacer", "image", "imageSpacer"].includes(previousBlockType);
      const topMargin = firstLine ? (hasContent && !skipTopMargin ? style.marginTop : 0) : 0;
      ensureSpace(lineHeight, topMargin);
      page.items.push({
        type: "text",
        blockType: block.type,
        line,
        style,
        x: page.bounds.left + (style.quote ? 28 : 0),
        y,
        lineHeight,
        quoteBlock: style.quote ? block : null,
        sourceStart: line.find((token) => Number.isFinite(token.sourceStart))?.sourceStart ?? block.sourceStart,
        sourceEnd: [...line].reverse().find((token) => Number.isFinite(token.sourceEnd))?.sourceEnd ?? block.sourceEnd,
      });
      y += lineHeight;
      firstLine = false;
      hasContent = true;
    }

    if (lines.length) {
      const followedByImage = isRenderableImageBlock(nextNonSpacerBlock(blocks, blockIndex + 1), settings.images);
      if (!followedByImage) {
        y += style.marginBottom;
      }
      previousBlockType = block.type;
    }
  }

  finishPage();
  return pages.length ? pages : [createPage()];
}

function renderPage(page, index, total) {
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT_CANVAS_WIDTH;
  canvas.height = OUTPUT_CANVAS_HEIGHT;
  canvas.dataset.page = String(index + 1);
  canvas._page = page;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.setTransform(CANVAS_RENDER_SCALE, 0, 0, CANVAS_RENDER_SCALE, 0, 0);
  drawPageToContext(ctx, page);
  canvas._imageHits = collectImageHits(page);
  canvas._imageDropTargets = collectImageDropTargets(page);
  return canvas;
}

function drawPageToContext(ctx, page) {
  drawBackground(ctx, page.settings);
  if (page.showHeader !== false) {
    drawHeader(ctx, page.settings, page.avatar, page.badge);
  }
  drawQuoteBars(ctx, page);

  for (const item of page.items) {
    if (item.type === "image") drawImageBlock(ctx, item, page.settings);
    if (item.type === "imagePair") drawImagePairBlock(ctx, item);
    if (item.type === "table") drawTableBlock(ctx, item, page.settings);
    if (item.type === "text") drawTextLine(ctx, item);
  }
}

// 同一引用块在本页的所有行共用一根竖条；跨页时每页各画一段
function drawQuoteBars(ctx, page) {
  const bars = new Map();
  for (const item of page.items) {
    if (item.type !== "text" || !item.quoteBlock) continue;
    const bar = bars.get(item.quoteBlock);
    if (bar) {
      bar.bottom = item.y + item.lineHeight;
    } else {
      bars.set(item.quoteBlock, { x: item.x, top: item.y, bottom: item.y + item.lineHeight });
    }
  }
  ctx.fillStyle = page.settings.accentColor;
  for (const bar of bars.values()) {
    roundedRect(ctx, bar.x - 28, bar.top + 7, 7, bar.bottom - bar.top - 13, 4);
    ctx.fill();
  }
}

function collectImageHits(page) {
  return page.items
    .filter((item) => item.type === "image" && item.imageId)
    .map((item) => ({
      imageId: item.imageId,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      baseWidth: item.baseWidth || item.width,
      maxWidth: item.maxWidth || CARD_CONTENT_WIDTH,
      resizeMaxWidth: item.resizeMaxWidth || item.baseWidth || item.width,
      sourceStart: item.sourceStart,
      sourceEnd: item.sourceEnd,
    }))
    .filter((hit) => hit.height > 0 && hit.width > 0);
}

function collectImageDropTargets(page) {
  return page.items
    .filter((item) => Number.isFinite(item.sourceStart) && Number.isFinite(item.sourceEnd))
    .map((item) => {
      const rawHeight = item.type === "table" ? item.table.height : item.type === "text" ? item.lineHeight : item.height;
      return {
        imageId: item.imageId || "",
        targetKind: item.type === "text" && item.blockType === "p" ? "text-line" : "block",
        y: item.y,
        height: rawHeight,
        sourceStart: item.sourceStart,
        sourceEnd: item.sourceEnd,
      };
    })
    .filter((target) => target.height > 0);
}

function drawBackground(ctx, settings) {
  ctx.fillStyle = settings.bgColor;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
}

function drawHeader(ctx, settings, avatar, badge) {
  const x = 42;
  const y = 38;
  const size = 82;
  const darkCard = isDarkHexColor(settings.bgColor);

  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.clip();
  if (avatar) {
    drawSourceCoverImage(ctx, avatar, getImageSourceRect(avatar, settings.avatarCrop), x, y, size, size);
  } else {
    ctx.fillStyle = "#d8edc0";
    ctx.fillRect(x, y, size, size);
  }
  ctx.restore();

  ctx.lineWidth = 2;
  ctx.strokeStyle = darkCard ? "rgba(255,255,255,.2)" : "rgba(32,41,56,.12)";
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.stroke();

  const textX = 152;
  ctx.fillStyle = settings.textColor;
  ctx.font = `650 30px ${fontFamilyForText(settings.displayName, settings)}`;
  ctx.textBaseline = "alphabetic";
  const name = clampText(ctx, settings.displayName, 430);
  ctx.fillText(name, textX, 72);

  const nameWidth = ctx.measureText(name).width;
  drawVerifiedBadge(ctx, badge, textX + nameWidth + 24, 59);

  ctx.fillStyle = darkCard ? "rgba(255,255,255,.72)" : "#6f7785";
  ctx.font = `400 29px ${fontFamilyForText(settings.handle, settings)}`;
  ctx.fillText(clampText(ctx, settings.handle, 480), textX, 113);

  ctx.fillStyle = darkCard ? "rgba(255,255,255,.5)" : "#9aa2af";
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(769 + i * 16, 79, 5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function isDarkHexColor(hex) {
  const match = String(hex || "").match(/^#?([0-9a-fA-F]{6})$/);
  if (!match) return false;
  const value = match[1];
  const red = Number.parseInt(value.slice(0, 2), 16);
  const green = Number.parseInt(value.slice(2, 4), 16);
  const blue = Number.parseInt(value.slice(4, 6), 16);
  return (red * 299 + green * 587 + blue * 114) / 1000 < 128;
}

function drawVerifiedBadge(ctx, badge, x, y) {
  ctx.save();
  if (badge) {
    const size = 34;
    ctx.drawImage(badge, x - size / 2, y - size / 2, size, size);
  } else {
    ctx.fillStyle = "#1d9bf0";
    ctx.beginPath();
    ctx.arc(x, y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4.7;
    ctx.lineCap = "square";
    ctx.lineJoin = "miter";
    ctx.beginPath();
    ctx.moveTo(x - 8.4, y - 0.7);
    ctx.lineTo(x - 2.2, y + 5.8);
    ctx.lineTo(x + 9.6, y - 8);
    ctx.stroke();
  }
  ctx.restore();
}

function drawImageBlock(ctx, item, pageSettings = null) {
  const imageData = pageSettings?.images?.[item.imageId] || null;
  if (imageData?.kind === "txt" && imageData.txtSettings) {
    drawVectorTxtCardBlock(ctx, item, imageData.txtSettings, pageSettings);
    return;
  }
  if (imageData?.kind === "live" && liveAssetNeedsCompositeChrome(imageData)) {
    drawEnhancedLiveImageBlock(ctx, item, imageData, pageSettings);
    return;
  }
  ctx.save();
  roundedRect(ctx, item.x, item.y, item.width, item.height, item.radius);
  ctx.clip();
  drawSourceCoverImage(ctx, item.image, item.sourceRect, item.x, item.y, item.width, item.height);
  ctx.restore();
}

// 双图拼图：外框整体圆角，内部左右两格 cover 裁剪，中缝露背景
function drawImagePairBlock(ctx, item) {
  ctx.save();
  roundedRect(ctx, item.x, item.y, item.width, item.height, item.radius);
  ctx.clip();
  const count = item.cells.length;
  const slotWidth = (item.width - item.gap * (count - 1)) / count;
  item.cells.forEach((cell, index) => {
    const x = item.x + index * (slotWidth + item.gap);
    drawSourceCoverImage(ctx, cell.image, cell.sourceRect, x, item.y, slotWidth, item.height);
  });
  ctx.restore();
}

function drawTableBlock(ctx, item, settings) {
  const { table } = item;
  let y = item.y;
  const darkCard = isDarkHexColor(settings.bgColor);
  ctx.save();
  for (const [rowIndex, row] of table.rows.entries()) {
    if (rowIndex === 0) {
      ctx.fillStyle = darkCard ? "rgba(255,255,255,.16)" : "rgba(43,127,216,.13)";
      ctx.fillRect(item.x, y, item.width, row.height);
    }
    for (let column = 0; column < table.columns; column += 1) {
      const x = item.x + column * table.cellWidth;
      ctx.strokeStyle = darkCard ? "rgba(255,255,255,.24)" : "rgba(32,41,56,.18)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, table.cellWidth, row.height);
      let lineY = y + 10;
      for (const line of row.cells[column]) {
        drawTextLine(ctx, {
          style: row.style,
          line,
          x: x + 10,
          y: lineY,
          lineHeight: row.lineHeight,
        });
        lineY += row.lineHeight;
      }
    }
    y += row.height;
  }
  ctx.restore();
}

function drawUnderlineRun(ctx, run, style, baseline) {
  if (!run || run.end <= run.start) return;
  ctx.save();
  ctx.strokeStyle = run.color;
  ctx.lineWidth = Math.max(2.4, Math.round(style.size * 0.07 * 10) / 10);
  ctx.lineCap = run.style === "dashed" ? "round" : "butt";
  if (run.style === "dashed") {
    const dash = Math.max(3, Math.round(style.size * 0.18));
    ctx.setLineDash([dash, Math.max(2, Math.round(dash * 0.72))]);
  }
  ctx.beginPath();
  ctx.moveTo(run.start, baseline + UNDERLINE_GAP);
  ctx.lineTo(run.end, baseline + UNDERLINE_GAP);
  ctx.stroke();
  ctx.restore();
}

function drawTextLine(ctx, item) {
  const { style, line, x, y, lineHeight } = item;
  let cursor = x;
  const baseline = y + Math.round(lineHeight * 0.75);
  let underlineRun = null;
  const flushUnderlineRun = () => {
    drawUnderlineRun(ctx, underlineRun, style, baseline);
    underlineRun = null;
  };
  for (const token of line) {
    ctx.font = fontString(style, token);
    const width = glyphWidth(ctx, token, style);
    if (token.bgColor) {
      ctx.fillStyle = token.bgColor;
      roundedRect(ctx, cursor - 3, y + Math.round(lineHeight * 0.14), width + 6, Math.round(lineHeight * 0.72), 7);
      ctx.fill();
    }
    const textColor = token.color || style.color;
    if (style.strokeWidth && !token.bold) {
      ctx.save();
      ctx.strokeStyle = textColor;
      ctx.lineWidth = style.strokeWidth;
      ctx.lineJoin = "round";
      ctx.strokeText(token.text, cursor, baseline);
      ctx.restore();
    }
    ctx.fillStyle = textColor;
    ctx.fillText(token.text, cursor, baseline);
    const nextCursor = cursor + width + tokenLetterSpacing(token, style);
    if (token.underline) {
      if (
        underlineRun
        && underlineRun.style === token.underline
        && underlineRun.color === textColor
        && underlineRun.end === cursor
      ) {
        underlineRun.end = nextCursor;
      } else {
        flushUnderlineRun();
        underlineRun = { style: token.underline, color: textColor, start: cursor, end: nextCursor };
      }
    } else {
      flushUnderlineRun();
    }
    cursor = nextCursor;
  }
  flushUnderlineRun();
}

function drawCoverImage(ctx, image, x, y, width, height) {
  const scale = Math.max(width / image.width, height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  const dx = x + (width - drawWidth) / 2;
  const dy = y + (height - drawHeight) / 2;
  ctx.drawImage(image, dx, dy, drawWidth, drawHeight);
}

function drawSourceImage(ctx, image, sourceRect, x, y, width, height) {
  ctx.drawImage(image, sourceRect.x, sourceRect.y, sourceRect.width, sourceRect.height, x, y, width, height);
}

function drawSourceCoverImage(ctx, image, sourceRect, x, y, width, height) {
  const sourceAspect = sourceRect.width / sourceRect.height;
  const destAspect = width / height;
  let sx = sourceRect.x;
  let sy = sourceRect.y;
  let sw = sourceRect.width;
  let sh = sourceRect.height;

  if (sourceAspect > destAspect) {
    sw = sourceRect.height * destAspect;
    sx = sourceRect.x + (sourceRect.width - sw) / 2;
  } else {
    sh = sourceRect.width / destAspect;
    sy = sourceRect.y + (sourceRect.height - sh) / 2;
  }
  ctx.drawImage(image, sx, sy, sw, sh, x, y, width, height);
}

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function clampText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && ctx.measureText(`${result}...`).width > maxWidth) {
    result = result.slice(0, -1);
  }
  return `${result}...`;
}

function renderArticlePreview(settings) {
  resetCardPreviews();
  state.canvases = [];
  els.pages.innerHTML = "";
  els.pages.className = "pages article-mode";
  els.articleSettings.hidden = false;

  const article = document.createElement("article");
  article.className = `article-preview article-theme-${settings.articleTheme} article-font-${settings.articleFont} article-size-${settings.articleSize}`;
  article.style.setProperty("--article-accent", settings.articleColor);
  article.style.setProperty("--article-underline-gap", `${UNDERLINE_GAP}px`);
  article.style.setProperty("--article-image-gap-top", `${normalizeArticleImageMargin(settings.articleImageMarginTop, DEFAULT_ARTICLE_IMAGE_MARGIN_TOP)}px`);
  article.style.setProperty("--article-image-gap-bottom", `${normalizeArticleImageMargin(settings.articleImageMarginBottom, DEFAULT_ARTICLE_IMAGE_MARGIN_BOTTOM)}px`);
  article.innerHTML = markdownToArticleHtml(settings.content, settings.images);
  hydrateArticleLiveMedia(article, settings.images);
  els.pages.append(article);

  const wordCount = settings.content.replace(/\s/g, "").length;
  els.pageCount.textContent = "长文";
  els.status.textContent = `已生成长文预览，约 ${wordCount} 字`;
  syncExportBusyState();
  if (window.lucide) window.lucide.createIcons();
}

function markdownToArticleHtml(markdown, images = {}) {
  const normalized = String(markdown || "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const lineOffsets = [];
  let runningOffset = 0;
  lines.forEach((line) => {
    lineOffsets.push(runningOffset);
    runningOffset += line.length + 1;
  });
  const multilineMarkers = collectMultilineInlineMarkers(normalized);
  const imageLookup = buildImageReferenceLookup(images);
  const html = [];
  let paragraph = [];
  let list = [];
  let quote = [];
  let code = [];
  let inCode = false;

  const renderSourceRange = (start, end) => renderArticleInlineTokens(
    parseInlineSourceRange(normalized, start, end, multilineMarkers),
  );

  const flushParagraph = () => {
    if (!paragraph.length) return;
    html.push(`<p>${renderSourceRange(paragraph[0].start, paragraph[paragraph.length - 1].end)}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!list.length) return;
    html.push(`<ul>${list.map((item) => `<li>${renderSourceRange(item.start, item.end)}</li>`).join("")}</ul>`);
    list = [];
  };
  // 连续的 > 行合成一个 blockquote，行与行之间保留换行
  const flushQuote = () => {
    if (!quote.length) return;
    html.push(`<blockquote>${quote.map((item) => renderSourceRange(item.start, item.end)).join("<br>")}</blockquote>`);
    quote = [];
  };
  const flushCode = () => {
    if (!code.length) return;
    html.push(`<pre><code>${escapeHtml(code.join("\n"))}</code></pre>`);
    code = [];
  };

  const flushTable = (header, rows) => {
    html.push(`<div class="article-table-wrap"><table><thead><tr>${header.map((cell) => `<th>${renderArticleInline(cell)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${header.map((_, index) => `<td>${renderArticleInline(row[index] || "")}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`);
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const leading = line.match(/^\s*/)?.[0].length || 0;
    const trailing = line.match(/\s*$/)?.[0].length || 0;
    const trimmed = line.trim();
    const trimmedStart = lineOffsets[index] + leading;
    const trimmedEnd = lineOffsets[index] + line.length - trailing;
    if (!trimmed.startsWith("> ")) flushQuote();
    if (trimmed.startsWith("```")) {
      if (inCode) {
        flushCode();
        inCode = false;
      } else {
        flushParagraph();
        flushList();
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      code.push(line);
      continue;
    }
    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    if (isMarkdownTableHeader(trimmed, lines[index + 1])) {
      flushParagraph();
      flushList();
      const header = splitMarkdownTableRow(trimmed);
      const rows = [];
      let rowIndex = index + 2;
      while (rowIndex < lines.length) {
        const row = splitMarkdownTableRow(lines[rowIndex].trim());
        if (!row) break;
        rows.push(row);
        rowIndex += 1;
      }
      flushTable(header, rows);
      index = rowIndex - 1;
      continue;
    }

    const imageId = resolveMarkdownImageBlock(trimmed, imageLookup);
    if (isMarkdownImageBlock(trimmed)) {
      flushParagraph();
      flushList();
      const image = images[imageId];
      if (image?.src && image.kind === "live") {
        html.push(
          `<figure class="article-live-figure" data-live-image-id="${escapeAttribute(imageId)}">` +
          `<div class="article-live-stage"><img src="${escapeAttribute(image.src)}" alt="${escapeAttribute(image.name || "实况图片")}" /></div>` +
          `</figure>`,
        );
      } else if (image?.src) {
        html.push(`<figure><img src="${escapeAttribute(image.src)}" alt="${escapeAttribute(image.name || "图片")}" /></figure>`);
      }
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flushParagraph();
      flushList();
      const level = Math.min(3, heading[1].length);
      const contentStart = trimmedStart + heading[0].length - heading[2].length;
      html.push(`<h${level}>${renderSourceRange(contentStart, trimmedEnd)}</h${level}>`);
      continue;
    }

    if (trimmed.startsWith("> ")) {
      flushParagraph();
      flushList();
      quote.push({ start: trimmedStart + 2, end: trimmedEnd });
      continue;
    }

    const listMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (listMatch) {
      flushParagraph();
      const markerLength = trimmed.length - listMatch[1].length;
      list.push({ start: trimmedStart + markerLength, end: trimmedEnd });
      continue;
    }

    paragraph.push({ start: trimmedStart, end: trimmedEnd });
  }

  flushParagraph();
  flushList();
  flushQuote();
  flushCode();
  return html.length ? html.join("") : '<p class="article-empty">在左侧输入 Markdown，右侧会生成长文预览。</p>';
}

function renderArticleInline(text) {
  return renderArticleInlineTokens(parseInline(String(text || "")));
}

function renderArticleInlineTokens(tokens) {
  return tokens
    .map((token) => {
      let inner = escapeHtml(token.text);
      if (token.code) inner = `<code>${inner}</code>`;
      if (token.bold) inner = `<strong>${inner}</strong>`;
      if (token.italic) inner = `<em>${inner}</em>`;
      if (token.link) {
        inner = `<a href="${escapeAttribute(token.link)}" style="color: inherit; text-decoration: none;">${inner}</a>`;
      }

      const styles = [];
      if (token.color) styles.push(`color: ${token.color}`);
      if (token.underline) {
        styles.push("text-decoration-line: underline");
        styles.push(`text-decoration-style: ${token.underline}`);
        styles.push("text-decoration-thickness: 2px");
        styles.push("text-underline-offset: var(--article-underline-gap, 15px)");
      }
      if (token.bgColor) {
        styles.push(`background-color: ${token.bgColor}`);
        // 微信深色模式只反转没有显式颜色的文字，却照样保留内联背景色：
        // 浅色高亮块上的字会被反成浅色而看不见。这里按底色明暗写死文字色。
        if (!token.color) styles.push(`color: ${isDarkHexColor(token.bgColor) ? "#ffffff" : "#1f2329"}`);
        styles.push("border-radius: 4px");
        styles.push("box-decoration-break: clone");
        styles.push("-webkit-box-decoration-break: clone");
        styles.push("padding: 0 3px");
      }

      return styles.length ? `<span style="${escapeAttribute(styles.join("; "))}">${inner}</span>` : inner;
    })
    .join("");
}

function escapeAttribute(value) {
  return escapeHtml(value).replace(/`/g, "&#96;");
}

function createLivePreviewVideo(image, imageId, className) {
  const media = liveMediaFiles.get(String(image.videoKey || imageId));
  const videoSource = media?.url || image.previewVideoSrc;
  if (!videoSource) return null;
  const settings = normalizeLiveMediaSettings(image.liveSettings);
  const video = document.createElement("video");
  video.className = className;
  video.src = videoSource;
  video.muted = true;
  video.loop = false;
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  if (settings.crop) {
    video.style.objectFit = "fill";
    video.style.width = `${100 / settings.crop.width}%`;
    video.style.height = `${100 / settings.crop.height}%`;
    video.style.left = `${(-settings.crop.x / settings.crop.width) * 100}%`;
    video.style.top = `${(-settings.crop.y / settings.crop.height) * 100}%`;
    video.style.right = "auto";
    video.style.bottom = "auto";
  } else {
    video.style.objectPosition = `${settings.focusX}% ${settings.focusY}%`;
  }
  video.addEventListener("loadedmetadata", () => {
    video.currentTime = Math.min(video.duration || settings.start, settings.start);
    video.playbackRate = settings.speed;
    video.play().catch(() => {});
  });
  video.addEventListener("timeupdate", () => {
    const span = settings.duration * settings.speed;
    if (video.currentTime >= settings.start + span) {
      video.currentTime = settings.start;
      video.play().catch(() => {});
    }
  });
  return video;
}

function hydrateArticleLiveMedia(article, images) {
  article.querySelectorAll("[data-live-image-id]").forEach((figure) => {
    const imageId = figure.dataset.liveImageId;
    const image = images[imageId];
    const stage = figure.querySelector(".article-live-stage");
    if (!image || !stage) return;
    stage.style.position = "relative";
    const wells = mountLivePreviewElementsIntoContainer(stage, image, imageId, "article-live-cell-well", "article-live-video");
    if (!wells) return;
    const badge = document.createElement("span");
    badge.className = "article-live-badge";
    badge.innerHTML = '<i data-lucide="aperture"></i>LIVE';
    stage.append(badge, buildArticleLiveActions(imageId));
  });
}

/** 长文预览里每段实况自带「编辑」入口，否则改这段实况只能先切回图文卡片。 */
function buildArticleLiveActions(imageId) {
  const actions = document.createElement("div");
  actions.className = "article-live-actions";

  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "article-live-action";
  edit.title = "编辑这段实况";
  edit.setAttribute("aria-label", "编辑这段实况");
  edit.innerHTML = '<i data-lucide="pencil"></i>';
  edit.addEventListener("click", (event) => {
    event.preventDefault();
    void openLivePhotoEditor(imageId);
  });

  actions.append(edit);
  return actions;
}

const WECHAT_STYLE_PROPERTIES = [
  "background-color",
  "border",
  "border-bottom",
  "border-left",
  "border-radius",
  "border-right",
  "border-top",
  "border-collapse",
  "box-decoration-break",
  "color",
  "display",
  "font-family",
  "font-size",
  "font-style",
  "font-weight",
  "letter-spacing",
  "line-height",
  "list-style-position",
  "list-style-type",
  "margin-bottom",
  "margin-left",
  "margin-right",
  "margin-top",
  "max-width",
  "overflow-wrap",
  "padding-bottom",
  "padding-left",
  "padding-right",
  "padding-top",
  "text-align",
  "text-decoration",
  "text-decoration-line",
  "text-decoration-style",
  "text-decoration-thickness",
  "text-underline-offset",
  "vertical-align",
  "white-space",
  "word-break",
];

function copyComputedWechatStyles(source, target) {
  const computed = window.getComputedStyle(source);
  const styles = WECHAT_STYLE_PROPERTIES.map((property) => {
    const value = computed.getPropertyValue(property);
    return value ? `${property}:${value}` : "";
  }).filter(Boolean);
  if (source.tagName === "IMG") {
    styles.push("display:block", "max-width:100%", "height:auto");
    target.removeAttribute("width");
    target.removeAttribute("height");
  }
  if (source.tagName === "H1") {
    styles.push(`border-bottom:2px solid ${readForm().articleColor}`);
  }
  target.setAttribute("style", styles.join(";"));
  target.removeAttribute("class");
  target.removeAttribute("id");
  for (const attribute of Array.from(target.attributes)) {
    if (attribute.name.startsWith("data-")) target.removeAttribute(attribute.name);
  }
}

function serializeArticleForWechat() {
  let article = els.pages.querySelector(".article-preview");
  if (!article || state.appMode !== "article") {
    state.appMode = "article";
    updateAppMode();
    renderArticlePreview(readForm());
    article = els.pages.querySelector(".article-preview");
  }
  if (!article || !readForm().content.trim()) {
    throw new Error("长文内容为空，请先输入正文。");
  }

  const clone = article.cloneNode(true);
  const sourceNodes = [article, ...article.querySelectorAll("*")];
  const cloneNodes = [clone, ...clone.querySelectorAll("*")];
  sourceNodes.forEach((source, index) => copyComputedWechatStyles(source, cloneNodes[index]));
  sourceNodes.forEach((source, index) => {
    if (source.matches?.("video, .article-live-badge, .article-live-actions")) cloneNodes[index]?.remove();
  });
  clone.querySelectorAll("[data-live-image-id]").forEach((node) => node.removeAttribute("data-live-image-id"));

  const section = document.createElement("section");
  const articleStyle = window.getComputedStyle(article);
  section.setAttribute(
    "style",
    [
      "margin:0 auto",
      "padding:0",
      `color:${articleStyle.color}`,
      `background-color:${articleStyle.backgroundColor}`,
      `font-family:${articleStyle.fontFamily}`,
      `font-size:${articleStyle.fontSize}`,
      `line-height:${articleStyle.lineHeight}`,
      `letter-spacing:${articleStyle.letterSpacing}`,
      "max-width:100%",
      "overflow-wrap:break-word",
    ].join(";"),
  );
  while (clone.firstChild) section.append(clone.firstChild);
  return {
    html: section.outerHTML,
    text: article.innerText.trim(),
    article,
  };
}

async function writeRichClipboard(html, text) {
  if (navigator.clipboard?.write && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([
        new window.ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([text], { type: "text/plain" }),
        }),
      ]);
      return;
    } catch {}
  }

  const holder = document.createElement("div");
  holder.contentEditable = "true";
  holder.style.position = "fixed";
  holder.style.left = "-10000px";
  holder.innerHTML = html;
  document.body.append(holder);
  const range = document.createRange();
  range.selectNodeContents(holder);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  const copied = document.execCommand("copy");
  selection.removeAllRanges();
  holder.remove();
  if (!copied) throw new Error("浏览器没有允许复制。");
}

async function copyArticleToWechat() {
  try {
    const serialized = serializeArticleForWechat();
    await writeRichClipboard(serialized.html, serialized.text);
    els.status.textContent = "已复制公众号富文本，可直接粘贴到公众号编辑器";
  } catch (error) {
    els.status.textContent = error?.message || "复制失败，请允许浏览器访问剪贴板。";
  }
}

function wechatTitleFromContent() {
  const line = String(els.content.value || "")
    .split("\n")
    .map((value) => value.trim())
    .find((value) => value && !isMarkdownImageBlock(value));
  const cleaned = String(line || "未命名长文")
    .replace(/^#{1,6}\s+/, "")
    .replace(/\{\{(?:color|bg):#[0-9a-fA-F]{6}\|([^}]+)\}\}/g, "$1")
    .replace(/[*_`>]/g, "")
    .trim();
  return cleaned.slice(0, 64) || "未命名长文";
}

function isWechatDataImage(source) {
  return /^data:image\/(?:png|jpe?g|webp|gif);base64,/i.test(String(source || ""));
}

function setWechatCover(source = "", label = "") {
  wechatCoverData = isWechatDataImage(source) ? source : "";
  els.wechatCoverPreview.innerHTML = "";
  if (wechatCoverData) {
    const image = document.createElement("img");
    image.src = wechatCoverData;
    image.alt = "公众号封面预览";
    els.wechatCoverPreview.append(image);
    els.wechatCoverHint.textContent = label || "已选择封面，同步时会保留原图数据。";
  } else {
    els.wechatCoverPreview.innerHTML = '<i data-lucide="image"></i><span>请选择封面</span>';
    els.wechatCoverHint.textContent = "正文没有可用图片，请单独上传一张封面。";
  }
  updateWechatConfirmState();
  if (window.lucide) window.lucide.createIcons();
}

function setWechatServiceMessage(message, type = "") {
  els.wechatServiceStatus.classList.toggle("ready", type === "ready");
  els.wechatServiceStatus.classList.toggle("error", type === "error");
  els.wechatServiceStatus.textContent = message;
}

function updateWechatConfirmState() {
  const complete = wechatServiceReady && Boolean(els.wechatTitle.value.trim()) && Boolean(wechatCoverData) && !wechatSyncing;
  els.wechatConfirm.disabled = !complete;
}

async function checkWechatService() {
  wechatServiceReady = false;
  setWechatServiceMessage("正在检查本机公众号同步服务…");
  updateWechatConfirmState();
  if (!/^https?:$/.test(window.location.protocol)) {
    setWechatServiceMessage("请用 npm start 打开本地版，直接打开 HTML 无法访问安全同步服务。", "error");
    return;
  }
  try {
    const response = await fetch("/api/wechat/status", { cache: "no-store" });
    if (!response.ok) throw new Error("服务不可用");
    const status = await response.json();
    wechatServiceReady = Boolean(status.ready);
    if (wechatServiceReady) {
      setWechatServiceMessage("本机同步服务已就绪。App Secret 仅保存在系统钥匙串中。", "ready");
    } else {
      setWechatServiceMessage(status.error || "本机公众号配置不完整，请检查 AppID、钥匙串和同步服务。", "error");
    }
  } catch {
    setWechatServiceMessage("当前页面未连接本机同步服务，请在项目目录执行 npm start 后重试。", "error");
  }
  updateWechatConfirmState();
}

async function openWechatModal() {
  let serialized;
  try {
    serialized = serializeArticleForWechat();
  } catch (error) {
    els.status.textContent = error?.message || "长文内容无法同步。";
    return;
  }
  els.wechatTitle.value = wechatTitleFromContent();
  els.wechatAuthor.value = "";
  els.wechatCover.value = "";
  const firstImage = serialized.article.querySelector("img[src]");
  setWechatCover(firstImage?.getAttribute("src") || "", firstImage ? "已默认使用正文第一张图片。" : "");
  els.wechatModal.classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();
  await checkWechatService();
  els.wechatTitle.focus();
  els.wechatTitle.select();
}

function closeWechatModal() {
  if (wechatSyncing) return;
  els.wechatModal.classList.add("hidden");
}

async function handleWechatCover(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!/^image\/(?:png|jpeg|webp|gif)$/i.test(file.type)) {
    setWechatServiceMessage("封面请使用 PNG、JPG、WebP 或 GIF。", "error");
    event.target.value = "";
    return;
  }
  const source = await readFileAsDataURL(file);
  setWechatCover(source, `已选择 ${file.name}，保留原图数据。`);
}

async function syncArticleToWechatDraft() {
  if (wechatSyncing) return;
  let serialized;
  try {
    serialized = serializeArticleForWechat();
  } catch (error) {
    setWechatServiceMessage(error?.message || "长文内容无法同步。", "error");
    return;
  }
  if (!wechatServiceReady || !els.wechatTitle.value.trim() || !wechatCoverData) {
    setWechatServiceMessage("请确认本机服务、文章标题和封面都已准备好。", "error");
    return;
  }

  wechatSyncing = true;
  updateWechatConfirmState();
  setWechatServiceMessage("正在上传正文图片并创建公众号草稿，请不要关闭页面…");
  try {
    const response = await fetch("/api/wechat/drafts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: els.wechatTitle.value.trim(),
        author: els.wechatAuthor.value.trim(),
        slug: state.currentProjectId || "write-then-publish",
        html: serialized.html,
        cover: wechatCoverData,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.error || "公众号草稿同步失败。");
    const statusLabel = {
      created: "已创建",
      updated: "已更新",
      recovered: "已恢复并更新",
      unchanged: "内容未变化",
    }[result.status] || "已同步";
    wechatSyncing = false;
    els.wechatModal.classList.add("hidden");
    els.status.textContent = `${statusLabel}公众号草稿：${result.title || els.wechatTitle.value.trim()}`;
  } catch (error) {
    wechatSyncing = false;
    setWechatServiceMessage(error?.message || "同步失败，未确认草稿写入。", "error");
    updateWechatConfirmState();
  }
}

/** 自由裁剪时选区的最小边长，按源视频像素算。 */
const LIVE_CROP_MIN_SIZE = 32;
const LIVE_GRID_SLOT_COUNT = 4;
const LIVE_SLOT_NUMERALS = ["①", "②", "③", "④"];

function stripFileExtension(name = "") {
  return String(name || "").replace(/\.[a-z0-9]{1,6}$/i, "").trim();
}

function formatTxtByteSize(bytes) {
  const n = Math.max(0, Number(bytes) || 0);
  if (!n) return "TXT 纯文本";
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(1)} KB`;
}

function extractTxtPreviewLines(rawText, maxLines = 2) {
  const lines = String(rawText || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return {
    lines: lines.slice(0, maxLines),
    hasMore: lines.length > maxLines,
  };
}

function clampSingleLineWithSuffix(ctx, text, maxWidth, preserveSuffix = "") {
  const raw = String(text || "").trim();
  if (!raw) return "";
  if (ctx.measureText(raw).width <= maxWidth) return raw;
  const suffix = preserveSuffix && raw.toLowerCase().endsWith(preserveSuffix.toLowerCase())
    ? raw.slice(raw.length - preserveSuffix.length)
    : "";
  const body = suffix ? raw.slice(0, raw.length - suffix.length) : raw;
  const tail = `…${suffix}`;
  if (ctx.measureText(tail).width >= maxWidth) return clampText(ctx, raw, maxWidth);
  let low = 0;
  let high = body.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${body.slice(0, mid)}${tail}`).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${body.slice(0, low)}${tail}`;
}

function wrapPlainTextLines(ctx, text, maxWidth, maxLines = 2) {
  const source = String(text || "").replace(/\s+/g, " ").trim();
  if (!source) return [];
  const result = [];
  let current = "";
  const chars = Array.from(source);
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const next = current + ch;
    if (ctx.measureText(next).width <= maxWidth || !current) {
      current = next;
    } else {
      if (result.length === maxLines - 1) {
        const remaining = current + chars.slice(i).join("");
        result.push(clampText(ctx, remaining, maxWidth));
        return result;
      }
      result.push(current);
      current = ch;
    }
  }
  if (current) {
    if (result.length >= maxLines) {
      result[maxLines - 1] = clampText(ctx, `${result[maxLines - 1]}${current}`, maxWidth);
    } else {
      result.push(current);
    }
  }
  return result;
}

/** 计算 780px 基准宽度下 TXT 提示词附件卡的逻辑高度，保证卡片排版与合成高度严丝合缝。 */
function measureTxtAttachmentCardHeight(rawTxtSettings, baseWidth = CARD_CONTENT_WIDTH) {
  const txt = normalizeTxtCardSettings({ ...(rawTxtSettings || {}), enabled: true });
  const s = baseWidth / CARD_CONTENT_WIDTH;
  const { lines } = extractTxtPreviewLines(txt.rawText, 2);
  const hasPreview = txt.showPreview && lines.length > 0;
  const hasRemark = Boolean(txt.remarkText || txt.tagText);
  let height = 94 * s;
  if (hasPreview) {
    height += (lines.length >= 2 ? 72 : 48) * s;
  }
  if (hasRemark) {
    height += 44 * s;
  }
  return Math.round(height);
}

/** 在任意 Canvas 上以纯矢量方式绘制仿真 TXT 文档附件展示卡（自适应浅色/深色卡片背景）。 */
function drawTxtAttachmentCardAtRect(ctx, rect, rawTxtSettings, pageSettings = null) {
  const txt = normalizeTxtCardSettings({ ...(rawTxtSettings || {}), enabled: true });
  const { x, y, width, height } = rect;
  if (width < 40 || height < 30) return;
  const s = width / CARD_CONTENT_WIDTH;
  const cardBg = pageSettings?.bgColor || "#ffffff";
  const dark = isDarkHexColor(cardBg);
  const accent = pageSettings?.accentColor || "#2563eb";
  const ink = dark ? "#f8fafc" : (pageSettings?.textColor || "#1e293b");
  const muted = dark ? "rgba(226, 232, 240, 0.72)" : "#64748b";
  const surface = dark ? "rgba(255, 255, 255, 0.07)" : "#f8fafc";
  const border = dark ? "rgba(255, 255, 255, 0.17)" : "#dce4ef";
  const snippetBg = dark ? "rgba(15, 23, 42, 0.56)" : "#ffffff";
  const snippetBorder = dark ? "rgba(255, 255, 255, 0.11)" : "#e2e8f0";
  const sysFont = `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif`;
  const monoFont = `"SFMono-Regular", "JetBrains Mono", Menlo, Consolas, "PingFang SC", monospace`;

  ctx.save();
  roundedRect(ctx, x, y, width, height, 14 * s);
  ctx.fillStyle = surface;
  ctx.fill();
  ctx.clip();

  // 左侧强调色装饰竖线
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, Math.max(3, 5 * s), height);

  // 外框描边
  roundedRect(ctx, x + 0.75 * s, y + 0.75 * s, width - 1.5 * s, height - 1.5 * s, 14 * s);
  ctx.lineWidth = Math.max(1, 1.5 * s);
  ctx.strokeStyle = border;
  ctx.stroke();

  const padX = 20 * s;
  const topY = y + 17 * s;

  // 仿真折角 TXT 文档图标
  const iconX = x + padX;
  const iconY = topY;
  const iconW = 48 * s;
  const iconH = 58 * s;
  const fold = 13 * s;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(iconX + 8 * s, iconY);
  ctx.lineTo(iconX + iconW - fold, iconY);
  ctx.lineTo(iconX + iconW, iconY + fold);
  ctx.lineTo(iconX + iconW, iconY + iconH - 8 * s);
  ctx.quadraticCurveTo(iconX + iconW, iconY + iconH, iconX + iconW - 8 * s, iconY + iconH);
  ctx.lineTo(iconX + 8 * s, iconY + iconH);
  ctx.quadraticCurveTo(iconX, iconY + iconH, iconX, iconY + iconH - 8 * s);
  ctx.lineTo(iconX, iconY + 8 * s);
  ctx.quadraticCurveTo(iconX, iconY, iconX + 8 * s, iconY);
  ctx.closePath();
  ctx.fillStyle = dark ? "rgba(255, 255, 255, 0.12)" : "#ffffff";
  ctx.fill();
  ctx.lineWidth = Math.max(1, 1.4 * s);
  ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.28)" : "#cbd5e1";
  ctx.stroke();

  // 折角三角形
  ctx.beginPath();
  ctx.moveTo(iconX + iconW - fold, iconY);
  ctx.lineTo(iconX + iconW - fold, iconY + fold);
  ctx.lineTo(iconX + iconW, iconY + fold);
  ctx.closePath();
  ctx.fillStyle = dark ? "rgba(255, 255, 255, 0.22)" : "#e2e8f0";
  ctx.fill();

  // 图标内模拟横线
  ctx.fillStyle = dark ? "rgba(255, 255, 255, 0.34)" : "#cbd5e1";
  ctx.fillRect(iconX + 9 * s, iconY + 17 * s, 20 * s, 2.5 * s);
  ctx.fillRect(iconX + 9 * s, iconY + 23 * s, 28 * s, 2.5 * s);

  // 底部 TXT 标签色块
  const pillY = iconY + iconH - 22 * s;
  roundedRect(ctx, iconX + 5 * s, pillY, iconW - 10 * s, 17 * s, 4.5 * s);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 ${Math.max(8, 11.5 * s)}px ${sysFont}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("TXT", iconX + iconW / 2, pillY + 8.8 * s);
  ctx.restore();

  // 右上角“附件展示”胶囊
  const statusText = "TXT 附件展示";
  ctx.font = `700 ${Math.max(9, 15 * s)}px ${sysFont}`;
  const statusW = ctx.measureText(statusText).width + 20 * s;
  const statusH = 26 * s;
  const statusX = x + width - padX - statusW;
  const statusY = topY + 3 * s;
  roundedRect(ctx, statusX, statusY, statusW, statusH, statusH / 2);
  ctx.fillStyle = dark ? "rgba(255, 255, 255, 0.12)" : "#eef2f7";
  ctx.fill();
  ctx.fillStyle = muted;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(statusText, statusX + statusW / 2, statusY + statusH / 2 + 0.5 * s);

  // 文件名 + 元信息
  const textLeft = iconX + iconW + 15 * s;
  const maxTitleWidth = Math.max(80 * s, statusX - textLeft - 12 * s);
  const cleanName = /\.[a-z0-9]{1,6}$/i.test(txt.fileName) ? txt.fileName : `${txt.fileName}.txt`;
  ctx.fillStyle = ink;
  ctx.font = `750 ${Math.max(11, 23 * s)}px ${sysFont}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const fittedName = clampSingleLineWithSuffix(ctx, cleanName, maxTitleWidth, ".txt");
  ctx.fillText(fittedName, textLeft, topY + 25 * s);

  const metaParts = ["纯文本文档"];
  if (txt.byteSize > 0) metaParts.push(formatTxtByteSize(txt.byteSize));
  if (txt.charCount > 0) metaParts.push(`共 ${txt.charCount} 字`);
  if (!txt.showPreview) metaParts.push("正文已折叠防剧透");
  ctx.fillStyle = muted;
  ctx.font = `500 ${Math.max(9, 17.5 * s)}px ${sysFont}`;
  ctx.fillText(clampText(ctx, metaParts.join(" · "), width - (textLeft - x) - padX), textLeft, topY + 51 * s);

  let cursorY = topY + iconH + 13 * s;

  // 可选：前 2 行提示词微缩预览
  const preview = extractTxtPreviewLines(txt.rawText, 2);
  if (txt.showPreview && preview.lines.length > 0) {
    const boxX = x + padX;
    const boxW = width - padX * 2;
    const innerMaxW = boxW - 24 * s;
    ctx.font = `450 ${Math.max(9, 18 * s)}px ${monoFont}`;
    const renderedLines = [];
    for (const rawLine of preview.lines) {
      const wrapped = wrapPlainTextLines(ctx, rawLine, innerMaxW, 2 - renderedLines.length);
      renderedLines.push(...wrapped);
      if (renderedLines.length >= 2) break;
    }
    if (preview.hasMore && renderedLines.length) {
      const lastIdx = renderedLines.length - 1;
      if (!renderedLines[lastIdx].endsWith("…")) {
        renderedLines[lastIdx] = clampText(ctx, `${renderedLines[lastIdx]} …`, innerMaxW);
      }
    }
    const lineH = 24 * s;
    const boxH = (renderedLines.length >= 2 ? 60 : 38) * s;
    roundedRect(ctx, boxX, cursorY, boxW, boxH, 9 * s);
    ctx.fillStyle = snippetBg;
    ctx.fill();
    ctx.lineWidth = Math.max(1, 1 * s);
    ctx.strokeStyle = snippetBorder;
    ctx.stroke();

    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    renderedLines.slice(0, 2).forEach((lineText, idx) => {
      ctx.fillStyle = idx === 1 ? muted : ink;
      ctx.fillText(lineText, boxX + 12 * s, cursorY + 24 * s + idx * lineH);
    });
    cursorY += boxH + 11 * s;
  }

  // 底部自定义备注 / 领取标记栏
  if (txt.remarkText || txt.tagText) {
    const barY = Math.min(cursorY, y + height - 34 * s);
    ctx.beginPath();
    ctx.moveTo(x + padX, barY - 4 * s);
    ctx.lineTo(x + width - padX, barY - 4 * s);
    ctx.lineWidth = Math.max(0.8, 1 * s);
    ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.1)" : "#e8eef6";
    ctx.stroke();

    let noteX = x + padX;
    const rowCenterY = barY + 14 * s;
    if (txt.tagText) {
      ctx.font = `750 ${Math.max(9, 15.5 * s)}px ${sysFont}`;
      const tagW = ctx.measureText(txt.tagText).width + 16 * s;
      const tagH = 24 * s;
      roundedRect(ctx, noteX, rowCenterY - tagH / 2, tagW, tagH, 6 * s);
      ctx.fillStyle = accent;
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(txt.tagText, noteX + tagW / 2, rowCenterY + 0.5 * s);
      noteX += tagW + 10 * s;
    }
    if (txt.remarkText) {
      ctx.fillStyle = dark ? "#e2e8f0" : "#334155";
      ctx.font = `650 ${Math.max(9, 17.5 * s)}px ${sysFont}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const availW = Math.max(40 * s, x + width - padX - noteX);
      ctx.fillText(clampText(ctx, txt.remarkText, availW), noteX, rowCenterY + 0.5 * s);
    }
  }

  ctx.restore();
}

function drawVectorTxtCardBlock(ctx, item, txtSettings, pageSettings) {
  drawTxtAttachmentCardAtRect(
    ctx,
    { x: item.x, y: item.y, width: item.width, height: item.height },
    txtSettings,
    pageSettings,
  );
}

function renderTxtCardDataUrl(txtSettings, pageSettings = null) {
  const settings = pageSettings || readForm();
  const baseW = CARD_CONTENT_WIDTH;
  const baseH = measureTxtAttachmentCardHeight(txtSettings, baseW);
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(baseW * scale);
  canvas.height = Math.round(baseH * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  drawTxtAttachmentCardAtRect(ctx, { x: 0, y: 0, width: baseW, height: baseH }, txtSettings, settings);
  return canvas.toDataURL("image/png");
}

function livePhotoCellNumericAspect(settings, fallbackAspect = 16 / 9) {
  const aspect = String(settings?.aspect || "original");
  if (aspect === "free") return clamp(finiteNumber(settings?.customAspect, 0.75), 0.4, 2.5);
  if (aspect === "original") return clamp(finiteNumber(fallbackAspect, 16 / 9), 0.35, 3.2);
  return clamp(finiteNumber(aspect, 0.75), 0.4, 2.5);
}

function liveAssetNeedsCompositeChrome(imageData) {
  if (!imageData || imageData.kind !== "live") return false;
  const s = normalizeLiveMediaSettings(imageData.liveSettings);
  return Boolean(
    s.mode !== "single" ||
    s.txtCard?.enabled ||
    s.overallBadge ||
    (s.label && s.labelPosition !== "none"),
  );
}

/**
 * 计算实况块在 780px 基准宽度下的完整几何结构（单视频 / 2×2 四宫格 / 4×1 横向四联 + 顶标/底标 + TXT 卡片）。
 * 所有子窗口同时给出归一化坐标 normX/normY/normW/normH，卡片缩放、网页动态预览、1080×1440 实况导出全部共用同一套坐标。
 */
function computeLiveCompositeLayout(rawSettings, fallbackPrimaryAspect = 4 / 3) {
  const s = normalizeLiveMediaSettings(rawSettings);
  const baseWidth = CARD_CONTENT_WIDTH;
  const mode = s.mode;
  const cellAspect = livePhotoCellNumericAspect(s, fallbackPrimaryAspect);
  const cols = mode === "grid-4x1" ? 4 : mode === "grid-2x2" ? 2 : 1;
  const rows = mode === "grid-2x2" ? 2 : 1;
  const slotCount = mode === "single" ? 1 : 4;
  const gap = mode === "grid-4x1" ? 8 : mode === "grid-2x2" ? 10 : 0;
  const cellRadius = mode === "grid-4x1" ? 10 : mode === "grid-2x2" ? 12 : 13;

  const slotLabels = Array.from({ length: slotCount }, (_, idx) => {
    if (mode === "single") return s.label || "";
    return s.cells[idx]?.label || "";
  });
  const hasAnyCellLabel = s.labelPosition !== "none" && slotLabels.some((item) => Boolean(item));
  const useTopLeftCellBadges = s.labelPosition === "top-left" && hasAnyCellLabel;
  const useBottomCaptions = s.labelPosition === "bottom" && hasAnyCellLabel;

  let cursorY = 0;
  let topHeaderRect = null;
  let gridOverlayBadge = "";
  if (s.overallBadge) {
    if (useTopLeftCellBadges) {
      topHeaderRect = { x: 0, y: 0, width: baseWidth, height: 36, text: s.overallBadge };
      cursorY += 36 + 10;
    } else {
      gridOverlayBadge = s.overallBadge;
    }
  }

  const gridTop = cursorY;
  const cellW = (baseWidth - gap * (cols - 1)) / cols;
  const cellH = Math.max(60, Math.round(cellW / cellAspect));
  const captionRowH = 32;
  const cells = [];
  const captionRects = [];

  for (let row = 0; row < rows; row += 1) {
    const rowY = cursorY;
    for (let col = 0; col < cols; col += 1) {
      const idx = row * cols + col;
      const cellX = col * (cellW + gap);
      const label = slotLabels[idx] || "";
      cells.push({
        index: idx,
        x: cellX,
        y: rowY,
        width: cellW,
        height: cellH,
        radius: cellRadius,
        topLeftLabel: s.labelPosition === "top-left" ? label : "",
        bottomLabel: s.labelPosition === "bottom" ? label : "",
      });
      if (useBottomCaptions && label) {
        captionRects.push({
          index: idx,
          x: cellX,
          y: rowY + cellH + 5,
          width: cellW,
          height: captionRowH - 5,
          text: label,
          compact: mode === "grid-4x1",
        });
      }
    }
    cursorY += cellH;
    if (useBottomCaptions) {
      const rowHasLabel = slotLabels.slice(row * cols, (row + 1) * cols).some(Boolean);
      if (rowHasLabel) cursorY += captionRowH;
    }
    if (row < rows - 1) cursorY += gap;
  }

  const gridBounds = {
    x: 0,
    y: gridTop,
    width: baseWidth,
    height: Math.max(cellH, cursorY - gridTop),
  };

  let txtRect = null;
  if (s.txtCard?.enabled) {
    cursorY += 14;
    const txtH = measureTxtAttachmentCardHeight(s.txtCard, baseWidth);
    txtRect = { x: 0, y: cursorY, width: baseWidth, height: txtH };
    cursorY += txtH;
  }

  const totalHeight = Math.max(60, Math.round(cursorY));
  for (const cell of cells) {
    cell.normX = cell.x / baseWidth;
    cell.normY = cell.y / totalHeight;
    cell.normW = cell.width / baseWidth;
    cell.normH = cell.height / totalHeight;
    cell.normRadius = cell.radius / baseWidth;
  }

  return {
    mode,
    baseWidth,
    totalHeight,
    topHeaderRect,
    gridBounds,
    gridOverlayBadge,
    cells,
    captionRects,
    txtRect,
  };
}

function drawLiveOverlayCornerPill(ctx, well, label, prominent = false, scaleHint = 1) {
  const raw = String(label || "").trim();
  if (!raw || well.width < 28 || well.height < 22) return;
  const sysFont = `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif`;
  const inset = clamp(Math.round(Math.min(well.width, well.height) * (prominent ? 0.035 : 0.045)), Math.round(5 * scaleHint), Math.round(14 * scaleHint));
  const fontSize = prominent
    ? clamp(Math.round(well.width * 0.032), Math.round(14 * scaleHint), Math.round(22 * scaleHint))
    : clamp(Math.round(well.width * 0.068), Math.round(12 * scaleHint), Math.round(19 * scaleHint));
  const padX = Math.round(fontSize * 0.58);
  const badgeH = Math.round(fontSize * 1.62);
  const maxW = Math.max(20, well.width - inset * 2);
  ctx.save();
  ctx.font = `700 ${fontSize}px ${sysFont}`;
  const fitted = clampText(ctx, raw, Math.max(10, maxW - padX * 2));
  if (!fitted) {
    ctx.restore();
    return;
  }
  const badgeW = Math.min(maxW, Math.ceil(ctx.measureText(fitted).width + padX * 2));
  const bx = well.x + inset;
  const by = well.y + inset;
  roundedRect(ctx, bx, by, badgeW, badgeH, Math.min(badgeH / 2, 8 * scaleHint));
  ctx.fillStyle = prominent ? "rgba(15, 23, 42, 0.84)" : "rgba(15, 23, 42, 0.72)";
  ctx.fill();
  ctx.lineWidth = Math.max(0.8, 1 * scaleHint);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.26)";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(fitted, bx + padX, by + badgeH / 2 + 0.5 * scaleHint);
  ctx.restore();
}

function drawCompositeStaticChrome(ctx, layout, originX, originY, scaleFactor, liveSettings, pageSettings) {
  const dark = isDarkHexColor(pageSettings?.bgColor || "#ffffff");
  const accent = pageSettings?.accentColor || "#2563eb";
  const ink = dark ? "#f8fafc" : (pageSettings?.textColor || "#1e293b");
  const sysFont = `"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, BlinkMacSystemFont, sans-serif`;

  if (layout.topHeaderRect) {
    const hRect = {
      x: originX + layout.topHeaderRect.x * scaleFactor,
      y: originY + layout.topHeaderRect.y * scaleFactor,
      width: layout.topHeaderRect.width * scaleFactor,
      height: layout.topHeaderRect.height * scaleFactor,
    };
    ctx.save();
    ctx.font = `750 ${Math.max(10, 18 * scaleFactor)}px ${sysFont}`;
    const padX = 14 * scaleFactor;
    const text = clampText(ctx, layout.topHeaderRect.text, hRect.width - padX * 2 - 14 * scaleFactor);
    const pillW = Math.min(hRect.width, ctx.measureText(text).width + padX * 2 + 12 * scaleFactor);
    roundedRect(ctx, hRect.x, hRect.y, pillW, hRect.height, hRect.height / 2);
    ctx.fillStyle = dark ? "rgba(255, 255, 255, 0.12)" : colorMixFallback(accent, dark);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(hRect.x + padX, hRect.y + hRect.height / 2, 4 * scaleFactor, 0, Math.PI * 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(text, hRect.x + padX + 11 * scaleFactor, hRect.y + hRect.height / 2 + 0.5 * scaleFactor);
    ctx.restore();
  }

  for (const cap of layout.captionRects) {
    const cx = originX + cap.x * scaleFactor;
    const cy = originY + cap.y * scaleFactor;
    const cw = cap.width * scaleFactor;
    const ch = cap.height * scaleFactor;
    ctx.save();
    roundedRect(ctx, cx, cy, cw, ch, 6 * scaleFactor);
    ctx.fillStyle = dark ? "rgba(255, 255, 255, 0.08)" : "#f1f5f9";
    ctx.fill();
    ctx.fillStyle = ink;
    const fontSize = Math.max(9, (cap.compact ? 15.5 : 17.5) * scaleFactor);
    ctx.font = `700 ${fontSize}px ${sysFont}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(clampText(ctx, cap.text, Math.max(16, cw - 12 * scaleFactor)), cx + cw / 2, cy + ch / 2 + 0.5 * scaleFactor);
    ctx.restore();
  }

  if (layout.txtRect && liveSettings.txtCard?.enabled) {
    drawTxtAttachmentCardAtRect(
      ctx,
      {
        x: originX + layout.txtRect.x * scaleFactor,
        y: originY + layout.txtRect.y * scaleFactor,
        width: layout.txtRect.width * scaleFactor,
        height: layout.txtRect.height * scaleFactor,
      },
      liveSettings.txtCard,
      pageSettings,
    );
  }
}

function colorMixFallback(hexColor, dark) {
  if (dark) return "rgba(255, 255, 255, 0.12)";
  const match = String(hexColor || "").match(/^#?([0-9a-fA-F]{6})$/);
  if (!match) return "#eff6ff";
  const v = match[1];
  const r = Number.parseInt(v.slice(0, 2), 16);
  const g = Number.parseInt(v.slice(2, 4), 16);
  const b = Number.parseInt(v.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, 0.11)`;
}

function primaryAspectForLiveImage(imageData, imgElement) {
  const s = normalizeLiveMediaSettings(imageData?.liveSettings);
  if (s.mode === "single") {
    const vw = Number(imageData?.videoWidth) || 0;
    const vh = Number(imageData?.videoHeight) || 0;
    if (vw > 0 && vh > 0) {
      if (s.crop) return (vw * s.crop.width) / Math.max(1, vh * s.crop.height);
      return vw / vh;
    }
  } else {
    const first = s.cells?.[0];
    if (first?.videoWidth > 0 && first?.videoHeight > 0) {
      return first.videoWidth / first.videoHeight;
    }
  }
  if (imgElement?.width && imgElement?.height) return imgElement.width / imgElement.height;
  return 4 / 3;
}

function drawEnhancedLiveImageBlock(ctx, item, imageData, pageSettings) {
  const live = normalizeLiveMediaSettings(imageData.liveSettings);
  const layout = computeLiveCompositeLayout(live, primaryAspectForLiveImage(imageData, item.image));
  const scaleFactor = item.width / layout.baseWidth;
  const imgW = item.image.width || 1;
  const imgH = item.image.height || 1;

  ctx.save();
  for (const cell of layout.cells) {
    const dx = item.x + cell.x * scaleFactor;
    const dy = item.y + cell.y * scaleFactor;
    const dw = cell.width * scaleFactor;
    const dh = cell.height * scaleFactor;
    const sx = cell.normX * imgW;
    const sy = cell.normY * imgH;
    const sw = cell.normW * imgW;
    const sh = cell.normH * imgH;
    ctx.save();
    roundedRect(ctx, dx, dy, dw, dh, cell.radius * scaleFactor);
    ctx.clip();
    ctx.drawImage(item.image, sx, sy, sw, sh, dx, dy, dw, dh);
    if (cell.topLeftLabel) {
      drawLiveOverlayCornerPill(ctx, { x: dx, y: dy, width: dw, height: dh }, cell.topLeftLabel, false, scaleFactor);
    }
    ctx.restore();
  }

  if (layout.gridOverlayBadge) {
    drawLiveOverlayCornerPill(
      ctx,
      {
        x: item.x + layout.gridBounds.x * scaleFactor,
        y: item.y + layout.gridBounds.y * scaleFactor,
        width: layout.gridBounds.width * scaleFactor,
        height: layout.gridBounds.height * scaleFactor,
      },
      layout.gridOverlayBadge,
      true,
      scaleFactor,
    );
  }

  drawCompositeStaticChrome(ctx, layout, item.x, item.y, scaleFactor, live, pageSettings);
  ctx.restore();
}

function createSingleCellLiveVideoElement(videoKey, fallbackSrc, cellTiming, crop, focusX, focusY, className) {
  const media = videoKey ? liveMediaFiles.get(String(videoKey)) : null;
  const videoSource = media?.url || fallbackSrc || "";
  if (!videoSource) return null;
  const video = document.createElement("video");
  video.className = className;
  video.src = videoSource;
  video.muted = true;
  video.loop = false;
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute("muted", "");
  video.setAttribute("playsinline", "");
  if (crop) {
    video.style.objectFit = "fill";
    video.style.width = `${100 / crop.width}%`;
    video.style.height = `${100 / crop.height}%`;
    video.style.left = `${(-crop.x / crop.width) * 100}%`;
    video.style.top = `${(-crop.y / crop.height) * 100}%`;
    video.style.right = "auto";
    video.style.bottom = "auto";
  } else {
    video.style.objectPosition = `${focusX ?? 50}% ${focusY ?? 50}%`;
  }
  const start = Math.max(0, Number(cellTiming.start) || 0);
  const nominalSpan = cellTiming.duration * cellTiming.speed;
  const hasExplicitEnd = Number.isFinite(Number(cellTiming.end)) && Number(cellTiming.end) > start + 0.05;
  const end = hasExplicitEnd ? Number(cellTiming.end) : start + nominalSpan;
  const clipSpan = Math.max(0.05, end - start);
  const effectiveSpeed = hasExplicitEnd && clipSpan > nominalSpan + 0.05
    ? clipSpan / cellTiming.duration
    : cellTiming.speed;

  video.addEventListener("loadedmetadata", () => {
    const safeStart = Math.min(Math.max(0, (video.duration || start) - 0.05), start);
    video.currentTime = safeStart;
    video.playbackRate = clamp(effectiveSpeed, 0.25, 8);
    video.play().catch(() => {});
  });
  video.addEventListener("timeupdate", () => {
    const limit = Math.min(video.duration || end, end);
    if (video.currentTime >= limit - 0.02) {
      video.currentTime = Math.min(Math.max(0, (video.duration || start) - 0.05), start);
      video.play().catch(() => {});
    }
  });
  return video;
}

function mountLivePreviewElementsIntoContainer(container, image, imageId, wellClass, videoClass, compact = false) {
  if (!container || !image || image.kind !== "live") return 0;
  const settings = normalizeLiveMediaSettings(image.liveSettings);
  if (!liveAssetNeedsCompositeChrome(image)) {
    const video = createLivePreviewVideo(image, imageId, videoClass);
    if (!video) return 0;
    container.append(video);
    return 1;
  }

  const layout = computeLiveCompositeLayout(settings, primaryAspectForLiveImage(image, null));
  let mountedCount = 0;
  for (const cell of layout.cells) {
    const cellConfig = settings.mode === "single"
      ? {
          videoKey: String(image.videoKey || imageId),
          fallbackSrc: image.previewVideoSrc,
          start: settings.start,
          end: settings.end,
          crop: settings.crop,
        }
      : {
          videoKey: String(settings.cells[cell.index]?.videoKey || (cell.index === 0 ? image.videoKey || imageId : "")),
          fallbackSrc: cell.index === 0 ? image.previewVideoSrc : "",
          start: settings.cells[cell.index]?.start ?? 0,
          end: settings.cells[cell.index]?.end ?? null,
          crop: settings.cells[cell.index]?.crop || null,
        };
    const video = createSingleCellLiveVideoElement(
      cellConfig.videoKey,
      cellConfig.fallbackSrc,
      { start: cellConfig.start, end: cellConfig.end, duration: settings.duration, speed: settings.speed },
      cellConfig.crop,
      settings.focusX,
      settings.focusY,
      videoClass,
    );
    if (!video) continue;
    const subWell = document.createElement("div");
    subWell.className = wellClass;
    subWell.style.left = `${cell.normX * 100}%`;
    subWell.style.top = `${cell.normY * 100}%`;
    subWell.style.width = `${cell.normW * 100}%`;
    subWell.style.height = `${cell.normH * 100}%`;
    subWell.style.borderRadius = `${Math.max(4, Math.round(cell.radius * 0.65))}px`;
    subWell.append(video);
    if (!compact && cell.topLeftLabel) {
      const tag = document.createElement("span");
      tag.className = "preview-live-corner-tag";
      tag.textContent = cell.topLeftLabel;
      subWell.append(tag);
    }
    container.append(subWell);
    mountedCount += 1;
  }

  if (!compact && layout.gridOverlayBadge && mountedCount > 0) {
    const overall = document.createElement("span");
    overall.className = "preview-live-corner-tag";
    overall.style.top = `${((layout.gridBounds.y + 10) / layout.totalHeight) * 100}%`;
    overall.style.left = "2.2%";
    overall.textContent = layout.gridOverlayBadge;
    container.append(overall);
  }
  return mountedCount;
}

function createEmptyLiveGridSlots() {
  return Array.from({ length: LIVE_GRID_SLOT_COUNT }, (_, index) => ({
    index,
    file: null,
    name: "",
    objectUrl: "",
    videoEl: null,
    sourceDuration: 0,
    sourceWidth: 0,
    sourceHeight: 0,
    crop: null,
    savedCrop: null,
    start: 0,
    end: null,
    label: "",
    existingVideoKey: "",
  }));
}

function releaseLiveGridSlotResources(slot) {
  if (!slot) return;
  if (slot.videoEl) {
    try {
      slot.videoEl.pause();
      slot.videoEl.removeAttribute("src");
      slot.videoEl.load();
    } catch { /* ignore */ }
    slot.videoEl.remove?.();
    slot.videoEl = null;
  }
  if (slot.objectUrl) {
    if (livePhotoState.objectUrl === slot.objectUrl) {
      livePhotoState.objectUrl = "";
    }
    URL.revokeObjectURL(slot.objectUrl);
    slot.objectUrl = "";
  }
}

function releaseAllLiveGridSlots() {
  for (const slot of livePhotoState.slots || []) {
    releaseLiveGridSlotResources(slot);
  }
  livePhotoState.slots = createEmptyLiveGridSlots();
}

function isLiveGridMode(mode = livePhotoState.mode) {
  return mode === "grid-2x2" || mode === "grid-4x1";
}

function isLiveOriginalDurationMode(durationMode = livePhotoState.durationMode) {
  return durationMode === "original";
}

function livePhotoDuration() {
  if (isLiveOriginalDurationMode()) {
    const speed = livePhotoSpeed();
    if (isLiveGridMode()) {
      let maxClip = 0;
      (livePhotoState.slots || []).forEach((slot, idx) => {
        if (!slot?.file || !(slot.sourceDuration > 0)) return;
        let sStart = slot.start || 0;
        let sEnd = Number.isFinite(slot.end) && slot.end > sStart + 0.05 ? slot.end : slot.sourceDuration;
        if (idx === livePhotoState.activeSlot && livePhotoState.sourceDuration > 0) {
          sStart = clamp(Number(els.livePhotoStart?.value) || 0, 0, Math.max(0, slot.sourceDuration - 0.1));
          const rawActiveEnd = Number(els.livePhotoEnd?.value);
          sEnd = Number.isFinite(rawActiveEnd) && rawActiveEnd > sStart + 0.05
            ? clamp(rawActiveEnd, Math.min(slot.sourceDuration, sStart + 0.1), slot.sourceDuration)
            : slot.sourceDuration;
        }
        maxClip = Math.max(maxClip, Math.max(0.2, sEnd - sStart));
      });
      if (maxClip > 0) {
        const resolved = clamp(Number((maxClip / speed).toFixed(2)), 0.5, LIVE_PHOTO_MAX_ORIGINAL_DURATION);
        livePhotoState.duration = resolved;
        return resolved;
      }
    } else if (livePhotoState.sourceDuration > 0) {
      const total = livePhotoState.sourceDuration;
      const curStart = clamp(Number(els.livePhotoStart?.value) || 0, 0, Math.max(0, total - 0.1));
      const rawEnd = Number(els.livePhotoEnd?.value);
      const curEnd = Number.isFinite(rawEnd) && rawEnd > curStart + 0.05
        ? clamp(rawEnd, Math.min(total, curStart + 0.1), total)
        : total;
      const clipSpan = Math.max(0.2, curEnd - curStart);
      const resolved = clamp(Number((clipSpan / speed).toFixed(2)), 0.5, LIVE_PHOTO_MAX_ORIGINAL_DURATION);
      livePhotoState.duration = resolved;
      return resolved;
    }
    return clamp(finiteNumber(livePhotoState.duration, 5), 0.5, LIVE_PHOTO_MAX_ORIGINAL_DURATION);
  }
  return LIVE_PHOTO_DURATIONS.includes(Number(livePhotoState.duration)) ? Number(livePhotoState.duration) : 5;
}

/** 倍速下成片时长不变，但要从原片里取用更长的一段。选区、起点都按这个算。 */
function livePhotoSourceSpan() {
  return livePhotoDuration() * livePhotoSpeed();
}

/** 这个「时长 × 倍速」要取用的原片长度，当前视频够不够。原时长模式与四宫格均不限制原片最短时长。 */
function livePhotoComboFits(duration, speed) {
  if (duration === "original" || isLiveOriginalDurationMode()) return true;
  if (isLiveGridMode()) return true;
  const total = livePhotoState.sourceDuration;
  if (!total) return true;
  if (Number.isFinite(livePhotoState.singleEnd) && livePhotoState.singleEnd > 0) return true;
  return Number(duration) * speed <= total + 0.03;
}

function livePhotoComboMessage(duration, speed) {
  const numericDuration = Number(duration) || livePhotoDuration();
  return `视频只有 ${formatLivePhotoDuration(livePhotoState.sourceDuration)}，${numericDuration} 秒${speed === 1 ? "" : ` × ${speed}×`} 需要 ${(numericDuration * speed).toFixed(1)} 秒素材。`;
}

function livePhotoSpeed() {
  return LIVE_PHOTO_SPEEDS.includes(livePhotoState.speed) ? livePhotoState.speed : 1;
}

function livePhotoAspectRatio() {
  if (livePhotoState.aspect === "free") return clamp(finiteNumber(livePhotoState.customAspect, 0.75), 0.4, 2.5);
  if (livePhotoState.aspect === "original") {
    if (livePhotoState.sourceWidth > 0 && livePhotoState.sourceHeight > 0) {
      return livePhotoState.sourceWidth / livePhotoState.sourceHeight;
    }
    return 0.75;
  }
  return clamp(finiteNumber(livePhotoState.aspect, 0.75), 0.4, 2.5);
}

function fitLivePhotoCropToAspect(ratio, preserveSize = false) {
  const source = livePhotoSourceBounds();
  if (!source.width || !source.height) return;
  const current = clampCropRect(livePhotoState.crop, source);
  if (preserveSize) {
    livePhotoState.crop = fitRectToAspect(current, source, ratio);
    return;
  }

  const centerX = current.x + current.width / 2;
  const centerY = current.y + current.height / 2;
  const largest = fitRectToAspect(fullCropRect(source), source, ratio);
  livePhotoState.crop = {
    x: clamp(centerX - largest.width / 2, 0, source.width - largest.width),
    y: clamp(centerY - largest.height / 2, 0, source.height - largest.height),
    width: largest.width,
    height: largest.height,
  };
}

function setLivePhotoAspect(value, options = {}) {
  const allowed = ["free", "original", "1", "1.333333", "1.777778", "0.75", "0.5625"];
  let nextAspect = allowed.includes(String(value)) ? String(value) : "original";
  if (isLiveGridMode() && nextAspect === "free") {
    nextAspect = livePhotoState.mode === "grid-4x1" ? "0.5625" : "1.777778";
  }
  livePhotoState.aspect = nextAspect;
  els.livePhotoRatioButtons.forEach((button) => {
    const isFree = button.dataset.liveRatio === "free";
    if (isFree) button.hidden = isLiveGridMode();
    button.classList.toggle("active", button.dataset.liveRatio === livePhotoState.aspect);
  });
  const customRatioVisible = !isLiveGridMode() && livePhotoState.aspect === "free";
  els.livePhotoCustomRatioRow.hidden = false;
  els.livePhotoCustomRatioRow.classList.toggle("is-visible", customRatioVisible);
  els.livePhotoCustomRatioRow.setAttribute("aria-hidden", customRatioVisible ? "false" : "true");
  if (customRatioVisible && !options.applyCustomRatio) {
    syncLivePhotoCustomAspect();
    drawLivePhotoCropper();
    return;
  }
  const ratio = livePhotoAspectRatio();
  els.livePhotoCustomRatioOutput.value = ratio.toFixed(2);
  fitLivePhotoCropToAspect(ratio, Boolean(options.preserveCropSize));
  if (isLiveGridMode()) {
    for (const slot of livePhotoState.slots) {
      if (!slot?.sourceWidth || !slot?.sourceHeight) continue;
      const bounds = { width: slot.sourceWidth, height: slot.sourceHeight };
      const slotRatio = livePhotoState.aspect === "original"
        ? (livePhotoState.slots.find((s) => s?.sourceWidth > 0)?.sourceWidth || slot.sourceWidth)
          / Math.max(1, livePhotoState.slots.find((s) => s?.sourceHeight > 0)?.sourceHeight || slot.sourceHeight)
        : ratio;
      if (slot.index === livePhotoState.activeSlot && livePhotoState.crop) {
        slot.crop = { ...livePhotoState.crop };
      } else if (!options.preserveCropSize || !slot.crop) {
        const cur = clampCropRect(slot.crop, bounds);
        const cx = cur.x + cur.width / 2;
        const cy = cur.y + cur.height / 2;
        const largest = fitRectToAspect(fullCropRect(bounds), bounds, slotRatio);
        slot.crop = {
          x: clamp(cx - largest.width / 2, 0, bounds.width - largest.width),
          y: clamp(cy - largest.height / 2, 0, bounds.height - largest.height),
          width: largest.width,
          height: largest.height,
        };
      }
    }
  }
  drawLivePhotoCropper();
  drawLivePhotoGridOverview();
}

function livePhotoAspectLabel(image) {
  const settings = normalizeLiveMediaSettings(image?.liveSettings);
  const labels = {
    original: "原视频",
    "1": "1:1",
    "1.333333": "4:3",
    "1.777778": "16:9",
    "0.75": "3:4",
    "0.5625": "9:16",
  };
  if (settings.aspect === "free") return `自由 ${settings.customAspect.toFixed(2)}`;
  return labels[settings.aspect] || "原视频";
}

function formatLivePhotoDuration(value) {
  const seconds = Math.max(0, Number(value) || 0);
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds - minutes * 60;
  return minutes ? `${minutes}:${remainder.toFixed(1).padStart(4, "0")}` : `${seconds.toFixed(1)} 秒`;
}

function formatLivePhotoFileSize(value) {
  const bytes = Math.max(0, Number(value) || 0);
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function setLivePhotoServiceMessage(message, type = "") {
  els.livePhotoServiceStatus.classList.toggle("ready", type === "ready");
  els.livePhotoServiceStatus.classList.toggle("error", type === "error");
  els.livePhotoServiceStatus.textContent = message;
}

function livePhotoSelectionIsValid() {
  if (isLiveGridMode()) {
    return (
      Array.isArray(livePhotoState.slots) &&
      livePhotoState.slots.length === LIVE_GRID_SLOT_COUNT &&
      livePhotoState.slots.every((slot) => Boolean(slot?.file && slot.sourceDuration > 0))
    );
  }
  if (!livePhotoState.file || !livePhotoState.sourceDuration) return false;
  const start = Number(els.livePhotoStart.value) || 0;
  const explicitEnd = Number(els.livePhotoEnd?.value);
  if (Number.isFinite(explicitEnd) && explicitEnd > start + 0.05) {
    return start >= 0 && explicitEnd <= livePhotoState.sourceDuration + 0.05;
  }
  return start >= 0 && start + livePhotoSourceSpan() <= livePhotoState.sourceDuration + 0.03;
}

function updateLivePhotoGenerateState() {
  els.livePhotoGenerate.disabled = !livePhotoSelectionIsValid() || livePhotoState.generating;
}

function updateLivePhotoPreview() {
  drawLivePhotoCropper();
  updateLivePhotoGenerateState();
}

function livePhotoSourceBounds() {
  return { width: livePhotoState.sourceWidth, height: livePhotoState.sourceHeight };
}

function livePhotoCropFromNormalized(crop) {
  const source = livePhotoSourceBounds();
  if (!source.width || !source.height || !crop) return null;
  return clampCropRect(
    {
      x: crop.x * source.width,
      y: crop.y * source.height,
      width: crop.width * source.width,
      height: crop.height * source.height,
    },
    source,
  );
}

function normalizedLivePhotoCrop() {
  const source = livePhotoSourceBounds();
  const crop = livePhotoState.crop;
  if (!source.width || !source.height || !crop) return null;
  return {
    x: clamp(crop.x / source.width, 0, 1),
    y: clamp(crop.y / source.height, 0, 1),
    width: clamp(crop.width / source.width, 0.01, 1),
    height: clamp(crop.height / source.height, 0.01, 1),
  };
}

function getLivePhotoCropDisplay() {
  const canvas = els.livePhotoCropCanvas;
  const source = livePhotoSourceBounds();
  const padding = 28;
  const scale = Math.min((canvas.width - padding * 2) / source.width, (canvas.height - padding * 2) / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  return {
    x: (canvas.width - width) / 2,
    y: (canvas.height - height) / 2,
    width,
    height,
    scale,
  };
}

function livePhotoSourceToCanvasRect(rect) {
  const display = livePhotoState.cropDisplay;
  return {
    x: display.x + rect.x * display.scale,
    y: display.y + rect.y * display.scale,
    width: rect.width * display.scale,
    height: rect.height * display.scale,
  };
}

function livePhotoCanvasPoint(event) {
  const canvas = els.livePhotoCropCanvas;
  const bounds = canvas.getBoundingClientRect();
  return {
    x: ((event.clientX - bounds.left) / bounds.width) * canvas.width,
    y: ((event.clientY - bounds.top) / bounds.height) * canvas.height,
  };
}

function livePhotoSourcePoint(point) {
  const source = livePhotoSourceBounds();
  const display = livePhotoState.cropDisplay;
  return {
    x: clamp((point.x - display.x) / display.scale, 0, source.width),
    y: clamp((point.y - display.y) / display.scale, 0, source.height),
  };
}

function drawLivePhotoCropper() {
  if (!els.livePhotoCropCanvas || !livePhotoState.sourceWidth || !livePhotoState.sourceHeight || !livePhotoState.crop) return;
  const canvas = els.livePhotoCropCanvas;
  const context = canvas.getContext("2d");
  livePhotoState.cropDisplay = getLivePhotoCropDisplay();
  const display = livePhotoState.cropDisplay;
  const crop = livePhotoSourceToCanvasRect(livePhotoState.crop);
  canvas.dataset.cropX = livePhotoState.crop.x.toFixed(3);
  canvas.dataset.cropY = livePhotoState.crop.y.toFixed(3);
  canvas.dataset.cropWidth = livePhotoState.crop.width.toFixed(3);
  canvas.dataset.cropHeight = livePhotoState.crop.height.toFixed(3);

  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#090d17";
  context.fillRect(0, 0, canvas.width, canvas.height);
  if (els.livePhotoVideo.readyState >= 2) {
    context.drawImage(els.livePhotoVideo, display.x, display.y, display.width, display.height);
  }
  context.fillStyle = "rgba(2, 6, 23, 0.62)";
  context.fillRect(display.x, display.y, display.width, Math.max(0, crop.y - display.y));
  context.fillRect(display.x, crop.y + crop.height, display.width, Math.max(0, display.y + display.height - crop.y - crop.height));
  context.fillRect(display.x, crop.y, Math.max(0, crop.x - display.x), crop.height);
  context.fillRect(crop.x + crop.width, crop.y, Math.max(0, display.x + display.width - crop.x - crop.width), crop.height);

  context.strokeStyle = "#fff";
  context.lineWidth = 3;
  context.strokeRect(crop.x, crop.y, crop.width, crop.height);
  context.strokeStyle = "rgba(255, 255, 255, 0.74)";
  context.lineWidth = 1;
  for (let i = 1; i < 3; i += 1) {
    context.beginPath();
    context.moveTo(crop.x + (crop.width * i) / 3, crop.y);
    context.lineTo(crop.x + (crop.width * i) / 3, crop.y + crop.height);
    context.moveTo(crop.x, crop.y + (crop.height * i) / 3);
    context.lineTo(crop.x + crop.width, crop.y + (crop.height * i) / 3);
    context.stroke();
  }
  // 自由模式下四条边也能拖，得把边手柄画出来，不然用户不知道存在。
  if (livePhotoState.aspect === "free") {
    const bar = Math.min(26, crop.width / 3, crop.height / 3);
    context.fillStyle = "rgba(255, 255, 255, 0.92)";
    [
      [crop.x + crop.width / 2 - bar / 2, crop.y - 2, bar, 4],
      [crop.x + crop.width / 2 - bar / 2, crop.y + crop.height - 2, bar, 4],
      [crop.x - 2, crop.y + crop.height / 2 - bar / 2, 4, bar],
      [crop.x + crop.width - 2, crop.y + crop.height / 2 - bar / 2, 4, bar],
    ].forEach(([x, y, w, h]) => context.fillRect(x, y, w, h));
  }

  context.fillStyle = "#fff";
  [[crop.x, crop.y], [crop.x + crop.width, crop.y], [crop.x, crop.y + crop.height], [crop.x + crop.width, crop.y + crop.height]].forEach(([x, y]) => {
    context.beginPath();
    context.arc(x, y, 9, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = "rgba(23, 32, 47, 0.62)";
    context.lineWidth = 2;
    context.stroke();
  });
}

function animateLivePhotoCropper() {
  drawLivePhotoCropper();
  if (!els.livePhotoVideo.paused && !els.livePhotoVideo.ended) {
    livePhotoState.previewFrame = requestAnimationFrame(animateLivePhotoCropper);
  } else {
    livePhotoState.previewFrame = 0;
  }
}

/** 自由模式下的裁剪：四角 + 四边都能拖，且不锁宽高比。
    锁比例时仍走 resizeCropRect —— 那条路径要维持比例，只认四角。 */
function resizeLiveCropRect(handle, startRect, point, source, aspect) {
  if (aspect) return resizeCropRect(handle, startRect, point, source, aspect);
  const min = LIVE_CROP_MIN_SIZE;
  let left = startRect.x;
  let top = startRect.y;
  let right = startRect.x + startRect.width;
  let bottom = startRect.y + startRect.height;
  if (handle.includes("w")) left = clamp(point.x, 0, right - min);
  if (handle.includes("e")) right = clamp(point.x, left + min, source.width);
  if (handle.includes("n")) top = clamp(point.y, 0, bottom - min);
  if (handle.includes("s")) bottom = clamp(point.y, top + min, source.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function detectLivePhotoCropHit(point) {
  const crop = livePhotoSourceToCanvasRect(livePhotoState.crop);
  // 手柄画出来才 r=11，之前却按 48 判定命中：裁剪框一小，四个角的判定区就连成一片，
  // 「移动」永远点不到，看起来就像框选失灵。所以既压半径，也按框自身尺寸再收一次。
  const reach = Math.max(10, Math.min(22, crop.width / 3, crop.height / 3));
  const spanX = point.x >= crop.x - reach && point.x <= crop.x + crop.width + reach;
  const spanY = point.y >= crop.y - reach && point.y <= crop.y + crop.height + reach;

  let handle = "";
  if (spanX && Math.abs(point.y - crop.y) <= reach) handle += "n";
  else if (spanX && Math.abs(point.y - (crop.y + crop.height)) <= reach) handle += "s";
  if (spanY && Math.abs(point.x - crop.x) <= reach) handle += "w";
  else if (spanY && Math.abs(point.x - (crop.x + crop.width)) <= reach) handle += "e";

  if (handle) {
    if (handle.length === 2 || livePhotoState.aspect === "free") return handle;
    // 锁比例时边手柄没法同时定住宽和高，把它补成离指针最近的那个角。
    const cornerX = point.x < crop.x + crop.width / 2 ? "w" : "e";
    const cornerY = point.y < crop.y + crop.height / 2 ? "n" : "s";
    return handle === "n" || handle === "s" ? handle + cornerX : cornerY + handle;
  }
  if (point.x >= crop.x && point.x <= crop.x + crop.width && point.y >= crop.y && point.y <= crop.y + crop.height) return "move";
  return "move-new";
}

const LIVE_CROP_CURSORS = {
  nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
  n: "ns-resize", s: "ns-resize", w: "ew-resize", e: "ew-resize",
  move: "grab", "move-new": "crosshair",
};

/** 不拖的时候也要让指针形状说明哪里能抓，否则手柄等于隐藏的。 */
function updateLivePhotoCropCursor(event) {
  if (livePhotoState.cropDrag || !livePhotoState.crop || !livePhotoState.sourceWidth) return;
  livePhotoState.cropDisplay = getLivePhotoCropDisplay();
  const hit = detectLivePhotoCropHit(livePhotoCanvasPoint(event));
  els.livePhotoCropCanvas.style.cursor = LIVE_CROP_CURSORS[hit] || "default";
}

function startLivePhotoCropDrag(event) {
  if (!livePhotoState.crop || !livePhotoState.sourceWidth) return;
  livePhotoState.cropDisplay = getLivePhotoCropDisplay();
  const canvasPoint = livePhotoCanvasPoint(event);
  const display = livePhotoState.cropDisplay;
  // 留一点余量：选区贴着画面边缘时，手柄的判定区有一半在画面外，卡死就抓不住了。
  const slack = 24;
  if (canvasPoint.x < display.x - slack || canvasPoint.x > display.x + display.width + slack
    || canvasPoint.y < display.y - slack || canvasPoint.y > display.y + display.height + slack) return;
  event.preventDefault();
  const sourcePoint = livePhotoSourcePoint(canvasPoint);
  const source = livePhotoSourceBounds();
  let action = detectLivePhotoCropHit(canvasPoint);
  if (action === "move-new") {
    livePhotoState.crop = clampMovedRect({
      ...livePhotoState.crop,
      x: sourcePoint.x - livePhotoState.crop.width / 2,
      y: sourcePoint.y - livePhotoState.crop.height / 2,
    }, source);
    action = "move";
  }
  livePhotoState.cropDrag = {
    action,
    startX: sourcePoint.x,
    startY: sourcePoint.y,
    startRect: { ...livePhotoState.crop },
    pointerId: event.pointerId,
  };
  els.livePhotoCropCanvas.setPointerCapture?.(event.pointerId);
  drawLivePhotoCropper();
}

function moveLivePhotoCropDrag(event) {
  if (!livePhotoState.cropDrag) return;
  event.preventDefault();
  const point = livePhotoSourcePoint(livePhotoCanvasPoint(event));
  const drag = livePhotoState.cropDrag;
  const source = livePhotoSourceBounds();
  if (drag.action === "move") {
    livePhotoState.crop = clampMovedRect({
      ...drag.startRect,
      x: drag.startRect.x + point.x - drag.startX,
      y: drag.startRect.y + point.y - drag.startY,
    }, source);
  } else {
    // 「自由」就要真的自由：这里以前照样传比例进去，于是四角拖动仍被滑杆锁死，
    // 自由模式实际只是「换一个固定比例」，用户根本框不出想要的形状。
    const locked = livePhotoState.aspect === "free" ? 0 : livePhotoAspectRatio();
    livePhotoState.crop = resizeLiveCropRect(drag.action, drag.startRect, point, source, locked);
    if (!locked) syncLivePhotoCustomAspect();
  }
  drawLivePhotoCropper();
}

/** 自由拖完之后，把滑杆和读数对回框的实际比例，两边才不会互相打架。 */
function syncLivePhotoCustomAspect() {
  const crop = livePhotoState.crop;
  if (!crop || !crop.height) return;
  livePhotoState.customAspect = clamp(crop.width / crop.height, 0.4, 2.5);
  els.livePhotoCustomRatio.value = String(livePhotoState.customAspect);
  els.livePhotoCustomRatioOutput.value = livePhotoState.customAspect.toFixed(2);
}

function stopLivePhotoCropDrag(event) {
  if (!livePhotoState.cropDrag) return;
  els.livePhotoCropCanvas.releasePointerCapture?.(livePhotoState.cropDrag.pointerId);
  livePhotoState.cropDrag = null;
  syncActiveGridSlotFromEditor();
  drawLivePhotoCropper();
  drawLivePhotoGridOverview();
}

function seekLivePhotoPreview(toCover = false) {
  if (!livePhotoState.sourceDuration) return;
  const start = Math.max(0, Number(els.livePhotoStart.value) || 0);
  const offset = toCover ? Math.max(0, Number(els.livePhotoCover.value) || 0) : 0;
  els.livePhotoVideo.currentTime = Math.min(livePhotoState.sourceDuration, start + offset);
}

function activeVideoClipEnd(totalDuration) {
  const start = Math.max(0, Number(els.livePhotoStart.value) || 0);
  const rawEnd = Number(els.livePhotoEnd?.value);
  const defaultSpan = livePhotoSourceSpan();
  if (Number.isFinite(rawEnd) && rawEnd > start + 0.05) {
    return clamp(rawEnd, Math.min(totalDuration, start + 0.1), totalDuration);
  }
  return Math.min(totalDuration, start + defaultSpan);
}

/**
 * 只要当前有加载视频，就展示双边柄时间轴和数字起止框，支持单独调每个视频的片段起落。
 */
function updateLivePhotoTrimUi(start, end, total) {
  if (!els.livePhotoTrimRow) return;
  const visible = total > 0.15;
  els.livePhotoTrimRow.hidden = !visible;
  if (!visible) return;
  const safeStart = clamp(start, 0, Math.max(0, total - 0.1));
  const safeEnd = clamp(end, Math.min(total, safeStart + 0.1), total);
  const clipSpan = Math.max(0.1, safeEnd - safeStart);
  const nominalSpan = livePhotoSourceSpan();
  const speed = livePhotoSpeed();

  if (els.livePhotoTrimLabel) {
    els.livePhotoTrimLabel.textContent = isLiveGridMode()
      ? `截取片段起落 · 视频 ${LIVE_SLOT_NUMERALS[livePhotoState.activeSlot]}`
      : "截取片段起落";
  }
  if (els.livePhotoTrimStartNum && document.activeElement !== els.livePhotoTrimStartNum) {
    els.livePhotoTrimStartNum.max = Math.max(0, safeEnd - 0.1).toFixed(1);
    els.livePhotoTrimStartNum.value = safeStart.toFixed(1);
  }
  if (els.livePhotoTrimEndNum && document.activeElement !== els.livePhotoTrimEndNum) {
    els.livePhotoTrimEndNum.min = Math.min(total, safeStart + 0.1).toFixed(1);
    els.livePhotoTrimEndNum.max = total.toFixed(1);
    els.livePhotoTrimEndNum.value = safeEnd.toFixed(1);
  }

  if (els.livePhotoTrimOutput) {
    const durFmt = Number(livePhotoDuration().toFixed(1));
    if (isLiveOriginalDurationMode()) {
      els.livePhotoTrimOutput.textContent = speed === 1
        ? `第 ${safeStart.toFixed(1)} – ${safeEnd.toFixed(1)} 秒（原时长 ${durFmt} 秒）`
        : `第 ${safeStart.toFixed(1)} – ${safeEnd.toFixed(1)} 秒 → ${speed}× 成片 ${durFmt} 秒`;
    } else if (clipSpan > nominalSpan + 0.08) {
      const autoSpeed = (clipSpan / livePhotoDuration()).toFixed(1);
      els.livePhotoTrimOutput.textContent = `第 ${safeStart.toFixed(1)} – ${safeEnd.toFixed(1)} 秒（自动 ${autoSpeed}× 收入 ${durFmt} 秒）`;
    } else if (clipSpan < nominalSpan - 0.08) {
      els.livePhotoTrimOutput.textContent = `第 ${safeStart.toFixed(1)} – ${safeEnd.toFixed(1)} 秒（播完定格末帧）`;
    } else {
      els.livePhotoTrimOutput.textContent = speed === 1
        ? `第 ${safeStart.toFixed(1)} – ${safeEnd.toFixed(1)} 秒`
        : `第 ${safeStart.toFixed(1)} – ${safeEnd.toFixed(1)} 秒 → 成片 ${durFmt} 秒`;
    }
  }
  if (els.livePhotoTrimMatchBtn) {
    els.livePhotoTrimMatchBtn.textContent = isLiveOriginalDurationMode() ? "铺满原片" : "对齐时长";
    els.livePhotoTrimMatchBtn.title = isLiveOriginalDurationMode()
      ? "恢复截取完整原视频首尾"
      : "按当前起点与实况时长对齐终点";
  }
  if (els.livePhotoTrimHint) {
    els.livePhotoTrimHint.textContent = `原视频共 ${formatLivePhotoDuration(total)} · 拖左右白柄分别调起点与终点，拖中间平移片段`;
  }
  if (els.livePhotoTrimWindow) {
    const widthPct = clamp((clipSpan / total) * 100, 3, 100);
    const leftPct = clamp((safeStart / total) * 100, 0, 100 - widthPct);
    els.livePhotoTrimWindow.style.width = `${widthPct}%`;
    els.livePhotoTrimWindow.style.left = `${leftPct}%`;
  }
  if (els.livePhotoTrimTrack) {
    els.livePhotoTrimTrack.setAttribute("aria-valuemin", "0");
    els.livePhotoTrimTrack.setAttribute("aria-valuemax", total.toFixed(1));
    els.livePhotoTrimTrack.setAttribute("aria-valuenow", safeStart.toFixed(1));
    els.livePhotoTrimTrack.setAttribute("aria-valuetext", `第 ${safeStart.toFixed(1)} 到 ${safeEnd.toFixed(1)} 秒`);
  }
}

/** 沿时间轴均匀抽几帧铺成缩略图条，让人一眼看出每一段是什么画面。 */
async function buildLivePhotoTrimStrip() {
  const strip = els.livePhotoTrimStrip;
  if (!strip || !livePhotoState.objectUrl || !livePhotoState.sourceDuration) return;
  const token = `${livePhotoState.objectUrl}:${livePhotoState.sourceDuration}`;
  if (strip.dataset.token === token) return;
  strip.dataset.token = token;
  strip.innerHTML = "";

  const total = livePhotoState.sourceDuration;
  const count = 8;
  const width = 96;
  const height = Math.round(width * (livePhotoState.sourceHeight || 16) / (livePhotoState.sourceWidth || 9));
  const probe = document.createElement("video");
  probe.src = livePhotoState.objectUrl;
  probe.muted = true;
  probe.playsInline = true;
  probe.preload = "auto";
  probe.style.cssText = "position:fixed;left:-9999px;width:2px;height:2px";
  document.body.appendChild(probe);
  try {
    await Promise.race([
      new Promise((resolve) => { probe.onloadeddata = resolve; }),
      new Promise((_, reject) => window.setTimeout(() => reject(new Error("timeout")), 6000)),
    ]);
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = Math.max(1, height);
    const context = canvas.getContext("2d");
    for (let index = 0; index < count; index += 1) {
      if (strip.dataset.token !== token) return;   // 期间换了视频就放弃这一轮
      const at = (total * (index + 0.5)) / count;
      await new Promise((resolve) => {
        let settled = false;
        probe.onseeked = () => { if (!settled) { settled = true; resolve(); } };
        probe.currentTime = Math.min(at, Math.max(0, total - 0.05));
        window.setTimeout(() => { if (!settled) { settled = true; resolve(); } }, 900);
      });
      context.drawImage(probe, 0, 0, canvas.width, canvas.height);
      const cell = document.createElement("span");
      cell.className = "live-photo-trim-cell";
      cell.style.backgroundImage = `url(${canvas.toDataURL("image/jpeg", 0.6)})`;
      strip.append(cell);
    }
  } catch {
    strip.dataset.token = "";   // 抽帧失败就留空条，不影响拖动
  } finally {
    probe.removeAttribute("src");
    probe.remove();
  }
}

/** 双边柄时间轴：左边柄调起点、右边柄调终点、中间拖动整段平移。 */
function bindLivePhotoTrimTrack() {
  const track = els.livePhotoTrimTrack;
  if (!track) return;
  let dragMode = "";
  let initialSpan = 0;
  let dragOffsetSeconds = 0;

  const pointerToSeconds = (clientX) => {
    const total = livePhotoState.sourceDuration;
    const rect = track.getBoundingClientRect();
    if (!total || !rect.width) return 0;
    return clamp(((clientX - rect.left) / rect.width) * total, 0, total);
  };

  const applyFromPointer = (clientX) => {
    const total = livePhotoState.sourceDuration;
    if (!total || total <= 0.15) return;
    const sec = pointerToSeconds(clientX);
    const minSpan = Math.min(0.3, total * 0.5);
    let curStart = Math.max(0, Number(els.livePhotoStart.value) || 0);
    let curEnd = activeVideoClipEnd(total);

    if (dragMode === "start") {
      curStart = clamp(sec, 0, Math.max(0, curEnd - minSpan));
      els.livePhotoStart.value = curStart.toFixed(1);
      if (els.livePhotoEnd) els.livePhotoEnd.value = curEnd.toFixed(1);
      livePhotoState.singleEnd = Number(curEnd.toFixed(1));
    } else if (dragMode === "end") {
      curEnd = clamp(sec, Math.min(total, curStart + minSpan), total);
      els.livePhotoStart.value = curStart.toFixed(1);
      if (els.livePhotoEnd) els.livePhotoEnd.value = curEnd.toFixed(1);
      livePhotoState.singleEnd = Number(curEnd.toFixed(1));
    } else {
      const span = initialSpan > 0.1 ? initialSpan : Math.max(minSpan, curEnd - curStart);
      const nextStart = clamp(sec - dragOffsetSeconds, 0, Math.max(0, total - span));
      const nextEnd = Math.min(total, nextStart + span);
      els.livePhotoStart.value = nextStart.toFixed(1);
      if (els.livePhotoEnd) els.livePhotoEnd.value = nextEnd.toFixed(1);
      livePhotoState.singleEnd = Number(nextEnd.toFixed(1));
    }
    normalizeLivePhotoTiming();
    syncActiveGridSlotFromEditor();
    seekLivePhotoPreview(dragMode === "end");
  };

  track.addEventListener("pointerdown", (event) => {
    const total = livePhotoState.sourceDuration;
    if (!total) return;
    const handle = event.target.closest?.("[data-trim-handle]")?.dataset?.trimHandle || "";
    const curStart = Math.max(0, Number(els.livePhotoStart.value) || 0);
    const curEnd = activeVideoClipEnd(total);
    initialSpan = Math.max(0.2, curEnd - curStart);
    if (handle === "start" || handle === "end") {
      dragMode = handle;
    } else {
      dragMode = "move";
      const clicked = pointerToSeconds(event.clientX);
      dragOffsetSeconds = clicked >= curStart && clicked <= curEnd
        ? clicked - curStart
        : initialSpan / 2;
    }
    track.setPointerCapture?.(event.pointerId);
    track.classList.add("is-dragging");
    applyFromPointer(event.clientX);
    event.preventDefault();
  });
  track.addEventListener("pointermove", (event) => {
    if (dragMode) applyFromPointer(event.clientX);
  });
  const stop = (event) => {
    if (!dragMode) return;
    dragMode = "";
    track.releasePointerCapture?.(event.pointerId);
    track.classList.remove("is-dragging");
    syncActiveGridSlotFromEditor();
  };
  track.addEventListener("pointerup", stop);
  track.addEventListener("pointercancel", stop);

  track.addEventListener("keydown", (event) => {
    const step = event.shiftKey ? 1 : 0.1;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    const total = livePhotoState.sourceDuration;
    if (!total) return;
    const curStart = Math.max(0, Number(els.livePhotoStart.value) || 0);
    const curEnd = activeVideoClipEnd(total);
    const span = Math.max(0.2, curEnd - curStart);
    const available = Math.max(0, total - span);
    const nextStart = clamp(curStart + (event.key === "ArrowRight" ? step : -step), 0, available);
    els.livePhotoStart.value = nextStart.toFixed(1);
    if (els.livePhotoEnd) els.livePhotoEnd.value = Math.min(total, nextStart + span).toFixed(1);
    normalizeLivePhotoTiming();
    syncActiveGridSlotFromEditor();
    seekLivePhotoPreview(false);
    event.preventDefault();
  });

  els.livePhotoTrimStartNum?.addEventListener("change", () => {
    const total = livePhotoState.sourceDuration;
    if (!total) return;
    const curEnd = activeVideoClipEnd(total);
    const nextStart = clamp(finiteNumber(els.livePhotoTrimStartNum.value, 0), 0, Math.max(0, curEnd - 0.1));
    els.livePhotoStart.value = nextStart.toFixed(1);
    if (els.livePhotoEnd) els.livePhotoEnd.value = curEnd.toFixed(1);
    livePhotoState.singleEnd = Number(curEnd.toFixed(1));
    normalizeLivePhotoTiming();
    syncActiveGridSlotFromEditor();
    seekLivePhotoPreview(false);
  });

  els.livePhotoTrimEndNum?.addEventListener("change", () => {
    const total = livePhotoState.sourceDuration;
    if (!total) return;
    const curStart = Math.max(0, Number(els.livePhotoStart.value) || 0);
    const nextEnd = clamp(finiteNumber(els.livePhotoTrimEndNum.value, curStart + livePhotoSourceSpan()), Math.min(total, curStart + 0.1), total);
    if (els.livePhotoEnd) els.livePhotoEnd.value = nextEnd.toFixed(1);
    livePhotoState.singleEnd = Number(nextEnd.toFixed(1));
    normalizeLivePhotoTiming();
    syncActiveGridSlotFromEditor();
    seekLivePhotoPreview(false);
  });

  els.livePhotoTrimMatchBtn?.addEventListener("click", () => {
    const total = livePhotoState.sourceDuration;
    if (!total) return;
    if (isLiveOriginalDurationMode()) {
      els.livePhotoStart.value = "0";
      if (els.livePhotoEnd) els.livePhotoEnd.value = total.toFixed(1);
      livePhotoState.singleEnd = Number(total.toFixed(1));
    } else {
      const curStart = Math.max(0, Number(els.livePhotoStart.value) || 0);
      const alignedEnd = Math.min(total, curStart + livePhotoSourceSpan());
      if (els.livePhotoEnd) els.livePhotoEnd.value = alignedEnd.toFixed(1);
      livePhotoState.singleEnd = Number(alignedEnd.toFixed(1));
    }
    normalizeLivePhotoTiming();
    syncActiveGridSlotFromEditor();
    seekLivePhotoPreview(false);
  });
}

function updateLivePhotoDurationHintText() {
  if (!els.livePhotoDurationHint) return;
  const duration = livePhotoDuration();
  const speed = livePhotoSpeed();
  const fmtDur = Number(duration.toFixed(1));
  if (isLiveOriginalDurationMode()) {
    const hasLoadedVideo = isLiveGridMode()
      ? (livePhotoState.slots || []).some((slot) => slot?.file && slot.sourceDuration > 0)
      : livePhotoState.sourceDuration > 0;
    if (!hasLoadedVideo) {
      els.livePhotoDurationHint.textContent = `按原视频完整时长导出（单张最长 ${LIVE_PHOTO_MAX_ORIGINAL_DURATION} 秒）`;
    } else if (duration >= LIVE_PHOTO_MAX_ORIGINAL_DURATION - 0.05) {
      els.livePhotoDurationHint.textContent = `按原片时长（已达上限 ${LIVE_PHOTO_MAX_ORIGINAL_DURATION} 秒）`;
    } else if (duration > 15) {
      els.livePhotoDurationHint.textContent = `按原片成片 ${fmtDur} 秒（注：部分平台实况建议 ≤15 秒）`;
    } else {
      els.livePhotoDurationHint.textContent = `按原片时长（成片 ${fmtDur} 秒）`;
    }
  } else {
    els.livePhotoDurationHint.textContent = `成片固定 ${fmtDur} 秒`;
  }
  if (els.livePhotoSpeedHint) {
    els.livePhotoSpeedHint.textContent = speed === 1
      ? "原速播放"
      : `取用原片 ${(duration * speed).toFixed(1)} 秒，压进 ${fmtDur} 秒（无声）`;
  }
}

function normalizeLivePhotoTiming() {
  const total = livePhotoState.sourceDuration;
  const origMode = isLiveOriginalDurationMode();
  const currentStart = Math.max(0, Number(els.livePhotoStart.value) || 0);
  const rawExplicitEnd = Number(els.livePhotoEnd?.value);
  const hasExplicitEnd = Number.isFinite(rawExplicitEnd) && rawExplicitEnd > 0;
  let normalizedStart;
  let normalizedEnd;

  if (total > 0) {
    if (origMode) {
      normalizedStart = clamp(currentStart, 0, Math.max(0, total - 0.1));
      normalizedEnd = hasExplicitEnd
        ? clamp(rawExplicitEnd, Math.min(total, normalizedStart + 0.1), total)
        : total;
      if (els.livePhotoEnd) els.livePhotoEnd.value = normalizedEnd.toFixed(1);
      livePhotoState.singleEnd = Number(normalizedEnd.toFixed(1));
    } else {
      const target = livePhotoSourceSpan();
      if (hasExplicitEnd || isLiveGridMode() || total < target) {
        normalizedStart = clamp(currentStart, 0, Math.max(0, total - 0.1));
        const fallbackEnd = Math.min(total, normalizedStart + target);
        normalizedEnd = hasExplicitEnd
          ? clamp(rawExplicitEnd, Math.min(total, normalizedStart + 0.1), total)
          : Math.max(Math.min(total, normalizedStart + 0.1), fallbackEnd);
        if (els.livePhotoEnd) els.livePhotoEnd.value = normalizedEnd.toFixed(1);
        livePhotoState.singleEnd = Number(normalizedEnd.toFixed(1));
      } else {
        const availableStart = Math.max(0, total - target);
        normalizedStart = Math.min(currentStart, availableStart);
        normalizedEnd = Math.min(total, normalizedStart + target);
      }
    }
  } else {
    normalizedStart = 0;
    normalizedEnd = livePhotoSourceSpan();
  }

  els.livePhotoStart.max = String(Math.max(0, total).toFixed(1));
  els.livePhotoStart.value = String(Number(normalizedStart.toFixed(1)));
  const resolvedDuration = livePhotoDuration();
  const latestCover = Math.max(0, resolvedDuration - 0.05);
  els.livePhotoCover.max = String(latestCover);
  const cover = Math.min(latestCover, Math.max(0, finiteNumber(els.livePhotoCover.value, 0.2)));
  els.livePhotoCover.value = String(Number(cover.toFixed(1)));
  updateLivePhotoDurationHintText();
  updateLivePhotoTrimUi(normalizedStart, normalizedEnd, total);

  const target = livePhotoSourceSpan();
  if (isLiveGridMode()) {
    const filled = (livePhotoState.slots || []).filter((slot) => slot?.file && slot.sourceDuration > 0).length;
    if (filled < LIVE_GRID_SLOT_COUNT) {
      setLivePhotoServiceMessage(
        `当前已选入 ${filled} / 4 段视频，请补齐其余 ${LIVE_GRID_SLOT_COUNT - filled} 个槽位即可插入四宫格实况。`,
        "",
      );
    } else {
      setLivePhotoServiceMessage(
        livePhotoBrowserRenderSupported()
          ? "4 段视频已就绪；点击「插入图文」后，右侧下载会在本机浏览器合成完整四宫格 Live Photo。"
          : "4 段视频已就绪；右侧下载时自动合成四宫格 Live Photo 发布包。",
        "ready",
      );
    }
  } else if (!origMode && livePhotoState.file && !hasExplicitEnd && total < target) {
    const speed = livePhotoSpeed();
    setLivePhotoServiceMessage(
      speed === 1
        ? `当前视频只有 ${formatLivePhotoDuration(total)}，不足 ${resolvedDuration} 秒；也可切换「原时长」或拖动终点滑块导出。`
        : `${speed}× 倍速的 ${resolvedDuration} 秒实况需要 ${target.toFixed(1)} 秒素材，当前视频只有 ${formatLivePhotoDuration(total)}。`,
      "error",
    );
  } else if (livePhotoState.file) {
    setLivePhotoServiceMessage(
      livePhotoBrowserRenderSupported()
        ? "设置会跟随视频插入图文；右侧下载时在本机浏览器里合成，原视频不会上传。"
        : needsLivePhotoStaticFallback()
          ? "设置会跟随视频插入图文；当前站点尚未连接云端实况服务。"
          : cloudLivePhotoAvailable() && !isLocalHostSite()
            ? "设置会跟随视频插入图文；右侧下载时会安全上传原视频并由云端 Mac 生成实况。"
            : "设置会跟随视频插入图文；右侧下载时自动生成 Live Photo 发布包。",
      "ready",
    );
  }
  if (els.livePhotoVideo && total > 0) {
    const clipSpan = Math.max(0.1, normalizedEnd - normalizedStart);
    const effSpeed = clipSpan > target + 0.05 ? clipSpan / resolvedDuration : livePhotoSpeed();
    els.livePhotoVideo.playbackRate = clamp(effSpeed, 0.25, 8);
  }
  updateLivePhotoGenerateState();
}

function setLivePhotoDuration(value) {
  if (value === "original") {
    livePhotoState.durationMode = "original";
    if (isLiveGridMode()) {
      (livePhotoState.slots || []).forEach((slot) => {
        if (slot?.file && slot.sourceDuration > 0) {
          slot.start = 0;
          slot.end = Number(slot.sourceDuration.toFixed(1));
        }
      });
      if (livePhotoState.sourceDuration > 0) {
        els.livePhotoStart.value = "0";
        if (els.livePhotoEnd) els.livePhotoEnd.value = livePhotoState.sourceDuration.toFixed(1);
        livePhotoState.singleEnd = Number(livePhotoState.sourceDuration.toFixed(1));
      }
      renderLivePhotoGridSlotsUi();
    } else if (livePhotoState.sourceDuration > 0) {
      els.livePhotoStart.value = "0";
      if (els.livePhotoEnd) els.livePhotoEnd.value = livePhotoState.sourceDuration.toFixed(1);
      livePhotoState.singleEnd = Number(livePhotoState.sourceDuration.toFixed(1));
    }
    livePhotoDuration();
    syncLivePhotoTimingUi();
    return;
  }

  const duration = LIVE_PHOTO_DURATIONS.includes(Number(value)) ? Number(value) : 5;
  const wasOriginal = isLiveOriginalDurationMode();
  if (!wasOriginal && !livePhotoComboFits(duration, livePhotoSpeed())) {
    setLivePhotoServiceMessage(livePhotoComboMessage(duration, livePhotoSpeed()), "error");
    return;
  }
  livePhotoState.durationMode = "fixed";
  livePhotoState.duration = duration;
  const speed = livePhotoSpeed();
  if (wasOriginal) {
    if (isLiveGridMode()) {
      (livePhotoState.slots || []).forEach((slot) => {
        if (slot?.file && slot.sourceDuration > 0) {
          slot.end = Number(Math.min(slot.sourceDuration, (slot.start || 0) + duration * speed).toFixed(1));
        }
      });
      if (livePhotoState.sourceDuration > 0) {
        const curStart = Math.max(0, Number(els.livePhotoStart.value) || 0);
        const aligned = Math.min(livePhotoState.sourceDuration, curStart + duration * speed);
        if (els.livePhotoEnd) els.livePhotoEnd.value = aligned.toFixed(1);
        livePhotoState.singleEnd = Number(aligned.toFixed(1));
      }
      renderLivePhotoGridSlotsUi();
    } else if (livePhotoState.sourceDuration > 0) {
      const total = livePhotoState.sourceDuration;
      const curStart = Math.max(0, Number(els.livePhotoStart.value) || 0);
      if (total >= duration * speed) {
        const safeStart = Math.min(curStart, Math.max(0, total - duration * speed));
        els.livePhotoStart.value = safeStart.toFixed(1);
        if (els.livePhotoEnd) els.livePhotoEnd.value = "";
        livePhotoState.singleEnd = null;
      } else {
        if (els.livePhotoEnd) els.livePhotoEnd.value = total.toFixed(1);
        livePhotoState.singleEnd = Number(total.toFixed(1));
      }
    }
  }
  syncLivePhotoTimingUi();
}

function setLivePhotoSpeed(value) {
  const speed = LIVE_PHOTO_SPEEDS.includes(Number(value)) ? Number(value) : 1;
  if (!isLiveOriginalDurationMode() && !livePhotoComboFits(livePhotoDuration(), speed)) {
    setLivePhotoServiceMessage(livePhotoComboMessage(livePhotoDuration(), speed), "error");
    return;
  }
  livePhotoState.speed = speed;
  syncLivePhotoTimingUi();
}

function syncLivePhotoTimingUi() {
  const origMode = isLiveOriginalDurationMode();
  const duration = livePhotoDuration();
  const speed = livePhotoSpeed();
  els.livePhotoDurationButtons.forEach((button) => {
    const rawVal = button.dataset.liveDuration;
    const isOrigBtn = rawVal === "original";
    const numVal = Number(rawVal);
    const fits = isOrigBtn ? true : (origMode ? (isLiveGridMode() || !livePhotoState.sourceDuration || numVal * speed <= livePhotoState.sourceDuration + 0.03) : livePhotoComboFits(numVal, speed));
    const isActive = isOrigBtn ? origMode : (!origMode && numVal === duration);
    button.classList.toggle("active", isActive);
    button.classList.toggle("is-unavailable", !fits);
    button.setAttribute("aria-disabled", fits ? "false" : "true");
    button.title = fits ? (isOrigBtn ? "按原视频或所截片段完整时长导出" : "") : livePhotoComboMessage(numVal, speed);
  });
  els.livePhotoSpeedButtons.forEach((button) => {
    const value = Number(button.dataset.liveSpeed);
    const fits = origMode ? true : livePhotoComboFits(duration, value);
    button.classList.toggle("active", value === speed);
    button.classList.toggle("is-unavailable", !fits);
    button.setAttribute("aria-disabled", fits ? "false" : "true");
    button.title = fits ? "" : livePhotoComboMessage(duration, value);
  });
  updateLivePhotoDurationHintText();
  els.livePhotoCover.max = String(Math.max(0, duration - 0.05));
  // 预览直接按倍速播，看到的就是成片的节奏。
  els.livePhotoVideo.playbackRate = speed;
  // 倍速下音频要重采样才能对上，成片一律静音，这里同步把开关置灰。
  if (els.livePhotoSound) els.livePhotoSound.disabled = speed !== 1;
  normalizeLivePhotoTiming();
  seekLivePhotoPreview(true);
}

function releaseLivePhotoObjectUrl() {
  if (!livePhotoState.objectUrl) return;
  const ownedBySlot = (livePhotoState.slots || []).some((slot) => slot?.objectUrl === livePhotoState.objectUrl);
  if (!ownedBySlot) {
    URL.revokeObjectURL(livePhotoState.objectUrl);
  }
  livePhotoState.objectUrl = "";
}

function validateUploadedVideoFile(file) {
  const canRenderLocally = Boolean(window.WriteThenPublishBrowserLivePhoto?.supported());
  const sizeLimit = canRenderLocally ? 1024 * 1024 * 1024 : 350 * 1024 * 1024;
  if (file.size > sizeLimit) {
    return canRenderLocally
      ? `视频「${file.name}」超过 1GB，请先裁短后再试。`
      : `视频「${file.name}」超过 350MB，请先裁短或压缩后再试。`;
  }
  if (!isVideoUploadFile(file)) {
    return `文件「${file.name}」不是 MP4、MOV 或 WebM 视频。`;
  }
  return "";
}

async function probeVideoFileIntoSlot(slot, file, options = {}) {
  releaseLiveGridSlotResources(slot);
  slot.file = file;
  slot.name = options.name || file.name || `视频-${slot.index + 1}.mp4`;
  slot.objectUrl = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.src = slot.objectUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.style.cssText = "position:fixed;left:-9999px;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(video);
  slot.videoEl = video;

  await Promise.race([
    new Promise((resolve, reject) => {
      video.onloadedmetadata = resolve;
      video.onerror = () => reject(new Error(`浏览器无法读取视频「${slot.name}」。`));
    }),
    new Promise((_, reject) => window.setTimeout(() => reject(new Error(`视频「${slot.name}」读取超时。`)), 10000)),
  ]);

  const duration = Number(video.duration) || 0;
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`视频「${slot.name}」时长无效，请转换为 MP4 或 MOV 后重试。`);
  }
  slot.sourceDuration = duration;
  slot.sourceWidth = Number(video.videoWidth) || 16;
  slot.sourceHeight = Number(video.videoHeight) || 9;
  const bounds = { width: slot.sourceWidth, height: slot.sourceHeight };
  const ratio = livePhotoAspectRatio();
  if (options.savedCrop) {
    slot.crop = clampCropRect({
      x: options.savedCrop.x * bounds.width,
      y: options.savedCrop.y * bounds.height,
      width: options.savedCrop.width * bounds.width,
      height: options.savedCrop.height * bounds.height,
    }, bounds);
  } else {
    slot.crop = fitRectToAspect(fullCropRect(bounds), bounds, ratio);
  }
  slot.start = clamp(finiteNumber(options.start, 0), 0, Math.max(0, duration - 0.1));
  const defaultEnd = isLiveOriginalDurationMode()
    ? duration
    : Math.min(duration, slot.start + livePhotoSourceSpan());
  slot.end = Number.isFinite(Number(options.end)) && Number(options.end) > slot.start + 0.05
    ? clamp(Number(options.end), Math.min(duration, slot.start + 0.1), duration)
    : Math.max(Math.min(duration, slot.start + 0.1), defaultEnd);
  if (options.label !== undefined) {
    slot.label = String(options.label || "").trim().slice(0, 48);
  }
  slot.existingVideoKey = options.existingVideoKey || "";

  video.addEventListener("timeupdate", () => {
    const sStart = slot.start || 0;
    const sEnd = slot.end || Math.min(slot.sourceDuration, sStart + livePhotoSourceSpan());
    if (video.currentTime >= sEnd - 0.02) {
      video.currentTime = sStart;
      video.play().catch(() => {});
    }
  });
  video.currentTime = slot.start;
  const clipSpan = Math.max(0.1, slot.end - slot.start);
  const effSpeed = clipSpan > livePhotoSourceSpan() + 0.05 ? clipSpan / livePhotoDuration() : livePhotoSpeed();
  video.playbackRate = clamp(effSpeed, 0.25, 8);
  video.play().catch(() => {});
}

function syncActiveGridSlotFromEditor() {
  if (!isLiveGridMode()) return;
  const slot = livePhotoState.slots?.[livePhotoState.activeSlot];
  if (!slot || !slot.file) return;
  if (livePhotoState.crop) {
    slot.crop = { ...livePhotoState.crop };
  }
  const curStart = clamp(Number(els.livePhotoStart.value) || 0, 0, Math.max(0, slot.sourceDuration - 0.1));
  const curEnd = activeVideoClipEnd(slot.sourceDuration);
  slot.start = curStart;
  slot.end = curEnd;
  if (isLiveOriginalDurationMode()) {
    updateLivePhotoDurationHintText();
  }
  if (slot.videoEl) {
    const clipSpan = Math.max(0.1, curEnd - curStart);
    const effSpeed = clipSpan > livePhotoSourceSpan() + 0.05 ? clipSpan / livePhotoDuration() : livePhotoSpeed();
    slot.videoEl.playbackRate = clamp(effSpeed, 0.25, 8);
  }
}

function renderLivePhotoGridSlotsUi() {
  if (!els.livePhotoGridSlots) return;
  if (!livePhotoState.slots?.length) livePhotoState.slots = createEmptyLiveGridSlots();
  const filledCount = livePhotoState.slots.filter((slot) => Boolean(slot?.file)).length;
  if (els.livePhotoGridCountMeta) {
    els.livePhotoGridCountMeta.textContent = `已添加 ${filledCount} / 4 段视频 · 点击槽位切换裁剪与片段起落`;
  }
  els.livePhotoGridSlots.innerHTML = "";
  livePhotoState.slots.forEach((slot, idx) => {
    const card = document.createElement("div");
    card.className = "live-photo-slot-card";
    card.classList.toggle("is-active", idx === livePhotoState.activeSlot);
    card.classList.toggle("is-empty", !slot.file);

    const badge = document.createElement("span");
    badge.className = "live-photo-slot-index";
    badge.textContent = String(idx + 1);

    const meta = document.createElement("div");
    meta.className = "live-photo-slot-meta";
    const title = document.createElement("strong");
    const sub = document.createElement("small");
    if (slot.file) {
      title.textContent = slot.label ? `${slot.label} · ${slot.name}` : slot.name;
      const endSec = Number.isFinite(slot.end) ? slot.end : Math.min(slot.sourceDuration, slot.start + livePhotoSourceSpan());
      sub.textContent = `${slot.start.toFixed(1)}–${endSec.toFixed(1)}s / 共 ${formatLivePhotoDuration(slot.sourceDuration)}`;
    } else {
      title.textContent = `槽位 ${LIVE_SLOT_NUMERALS[idx]} · 点击添加视频`;
      sub.textContent = "支持 MP4 / MOV / WebM";
    }
    meta.append(title, sub);

    const actions = document.createElement("div");
    actions.className = "live-photo-slot-actions";
    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.title = slot.file ? "更换此槽位视频" : "选择视频";
    pickBtn.innerHTML = `<i data-lucide="${slot.file ? "refresh-cw" : "plus"}"></i>`;
    pickBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      livePhotoState.pendingSlotPick = idx;
      els.livePhotoSlotFileInput?.click();
    });
    actions.append(pickBtn);

    if (slot.file && idx > 0) {
      const leftBtn = document.createElement("button");
      leftBtn.type = "button";
      leftBtn.title = "与前一格互换位置";
      leftBtn.innerHTML = '<i data-lucide="arrow-left-right"></i>';
      leftBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        swapLiveGridSlots(idx - 1, idx);
      });
      actions.append(leftBtn);
    }

    card.addEventListener("click", () => {
      if (!slot.file) {
        livePhotoState.pendingSlotPick = idx;
        els.livePhotoSlotFileInput?.click();
        return;
      }
      selectLivePhotoGridSlot(idx);
    });

    card.append(badge, meta, actions);
    els.livePhotoGridSlots.append(card);
  });
  if (els.livePhotoActiveCropTitle) {
    const active = livePhotoState.slots[livePhotoState.activeSlot];
    els.livePhotoActiveCropTitle.textContent = `单格画面取景 · 视频 ${LIVE_SLOT_NUMERALS[livePhotoState.activeSlot]}${active?.name ? `（${active.name}）` : ""}`;
  }
  if (window.lucide) window.lucide.createIcons();
}

function swapLiveGridSlots(indexA, indexB) {
  syncActiveGridSlotFromEditor();
  const slots = livePhotoState.slots;
  if (!slots[indexA] || !slots[indexB]) return;
  const temp = slots[indexA];
  slots[indexA] = slots[indexB];
  slots[indexB] = temp;
  slots[indexA].index = indexA;
  slots[indexB].index = indexB;
  els.livePhotoSlotLabelInputs.forEach((input) => {
    const idx = Number(input.dataset.slotLabel);
    input.value = slots[idx]?.label || "";
  });
  selectLivePhotoGridSlot(indexB, { skipSavePrevious: true });
}

function selectLivePhotoGridSlot(slotIndex, options = {}) {
  if (!options.skipSavePrevious) syncActiveGridSlotFromEditor();
  const idx = clamp(slotIndex, 0, LIVE_GRID_SLOT_COUNT - 1);
  livePhotoState.activeSlot = idx;
  const slot = livePhotoState.slots?.[idx];
  if (slot?.file && slot.objectUrl) {
    livePhotoState.file = slot.file;
    livePhotoState.objectUrl = slot.objectUrl;
    livePhotoState.sourceDuration = slot.sourceDuration;
    livePhotoState.sourceWidth = slot.sourceWidth;
    livePhotoState.sourceHeight = slot.sourceHeight;
    livePhotoState.crop = slot.crop ? { ...slot.crop } : fullCropRect({ width: slot.sourceWidth, height: slot.sourceHeight });
    els.livePhotoStart.value = String(Number((slot.start || 0).toFixed(1)));
    const endVal = Number.isFinite(slot.end) ? slot.end : Math.min(slot.sourceDuration, (slot.start || 0) + livePhotoSourceSpan());
    if (els.livePhotoEnd) els.livePhotoEnd.value = String(Number(endVal.toFixed(1)));
    livePhotoState.singleEnd = Number(endVal.toFixed(1));
    els.livePhotoPreview.classList.add("has-video");
    if (els.livePhotoVideo.src !== slot.objectUrl) {
      els.livePhotoVideo.src = slot.objectUrl;
      els.livePhotoVideo.load();
    } else {
      seekLivePhotoPreview(false);
    }
    normalizeLivePhotoTiming();
    void buildLivePhotoTrimStrip();
    drawLivePhotoCropper();
  } else {
    livePhotoState.file = null;
    livePhotoState.sourceDuration = 0;
    livePhotoState.sourceWidth = 0;
    livePhotoState.sourceHeight = 0;
    livePhotoState.crop = null;
    els.livePhotoPreview.classList.remove("has-video");
    if (els.livePhotoTrimRow) els.livePhotoTrimRow.hidden = true;
    normalizeLivePhotoTiming();
  }
  renderLivePhotoGridSlotsUi();
  drawLivePhotoGridOverview();
}

function readLivePhotoEditorSettingsDraft() {
  syncActiveGridSlotFromEditor();
  const slotLabels = [];
  els.livePhotoSlotLabelInputs.forEach((input) => {
    const idx = Number(input.dataset.slotLabel);
    const val = input.value.trim().slice(0, 48);
    slotLabels[idx] = val;
    if (livePhotoState.slots[idx]) livePhotoState.slots[idx].label = val;
  });
  livePhotoState.singleLabel = els.livePhotoSingleLabelInput?.value.trim().slice(0, 48) || "";
  livePhotoState.overallBadge = els.livePhotoOverallBadgeInput?.value.trim().slice(0, 60) || "";
  const rawTxt = els.livePhotoTxtContentInput?.value || "";
  livePhotoState.txtCard = normalizeTxtCardSettings({
    enabled: Boolean(els.livePhotoTxtEnable?.checked),
    fileName: els.livePhotoTxtNameInput?.value || "视频生成提示词.txt",
    tagText: els.livePhotoTxtTagInput?.value ?? "提示词文档",
    showPreview: els.livePhotoTxtShowPreview ? els.livePhotoTxtShowPreview.checked : true,
    rawText: rawTxt,
    remarkText: els.livePhotoTxtRemarkInput?.value ?? DEFAULT_TXT_REMARK,
  });

  return normalizeLiveMediaSettings({
    mode: livePhotoState.mode,
    durationMode: livePhotoState.durationMode,
    duration: livePhotoDuration(),
    speed: livePhotoState.speed,
    aspect: livePhotoState.aspect,
    customAspect: livePhotoState.customAspect,
    start: Number(els.livePhotoStart.value) || 0,
    end: Number(els.livePhotoEnd?.value) || null,
    coverOffset: Number(els.livePhotoCover.value) || 0.2,
    sound: els.livePhotoSound ? els.livePhotoSound.checked : false,
    crop: normalizedLivePhotoCrop(),
    labelPosition: livePhotoState.labelPosition,
    label: livePhotoState.singleLabel,
    overallBadge: livePhotoState.overallBadge,
    cells: (livePhotoState.slots || []).map((slot, idx) => ({
      slotIndex: idx,
      videoName: slot?.name || "",
      videoDuration: slot?.sourceDuration || 0,
      videoWidth: slot?.sourceWidth || 0,
      videoHeight: slot?.sourceHeight || 0,
      start: slot?.start || 0,
      end: slot?.end || null,
      label: slotLabels[idx] || slot?.label || "",
      crop: slot?.crop && slot.sourceWidth && slot.sourceHeight
        ? {
            x: clamp(slot.crop.x / slot.sourceWidth, 0, 1),
            y: clamp(slot.crop.y / slot.sourceHeight, 0, 1),
            width: clamp(slot.crop.width / slot.sourceWidth, 0.01, 1),
            height: clamp(slot.crop.height / slot.sourceHeight, 0.01, 1),
          }
        : null,
    })),
    txtCard: livePhotoState.txtCard,
  });
}

function drawLivePhotoGridOverview() {
  const canvas = els.livePhotoGridOverviewCanvas;
  if (!canvas || !isLiveGridMode() || els.livePhotoModal.classList.contains("hidden")) return;
  const draft = readLivePhotoEditorSettingsDraft();
  const firstSlot = livePhotoState.slots.find((s) => s?.sourceWidth > 0 && s?.sourceHeight > 0);
  const fallbackAspect = firstSlot ? firstSlot.sourceWidth / firstSlot.sourceHeight : (livePhotoState.mode === "grid-4x1" ? 9 / 16 : 16 / 9);
  const layout = computeLiveCompositeLayout(draft, fallbackAspect);
  const targetWidth = 780;
  const targetHeight = Math.max(180, Math.round(layout.totalHeight));
  if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
    canvas.width = targetWidth;
    canvas.height = targetHeight;
  }
  const ctx = canvas.getContext("2d");
  const pageSettings = readForm();
  ctx.fillStyle = pageSettings.bgColor || "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  livePhotoState.overviewCellRects = [];
  for (const cell of layout.cells) {
    const slot = livePhotoState.slots[cell.index];
    livePhotoState.overviewCellRects.push({ index: cell.index, x: cell.x, y: cell.y, width: cell.width, height: cell.height });
    ctx.save();
    roundedRect(ctx, cell.x, cell.y, cell.width, cell.height, cell.radius);
    ctx.clip();
    if (slot?.videoEl && slot.videoEl.readyState >= 2 && slot.sourceWidth > 0) {
      const crop = slot.crop || fullCropRect({ width: slot.sourceWidth, height: slot.sourceHeight });
      ctx.drawImage(
        slot.videoEl,
        crop.x,
        crop.y,
        crop.width,
        crop.height,
        cell.x,
        cell.y,
        cell.width,
        cell.height,
      );
    } else {
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(cell.x, cell.y, cell.width, cell.height);
      ctx.fillStyle = "#94a3b8";
      ctx.font = `700 20px "PingFang SC", -apple-system, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(`+ 视频 ${LIVE_SLOT_NUMERALS[cell.index]}`, cell.x + cell.width / 2, cell.y + cell.height / 2);
    }
    if (cell.topLeftLabel) {
      drawLiveOverlayCornerPill(ctx, cell, cell.topLeftLabel, false, 1);
    }
    ctx.restore();

    if (cell.index === livePhotoState.activeSlot) {
      ctx.save();
      roundedRect(ctx, cell.x + 1.5, cell.y + 1.5, cell.width - 3, cell.height - 3, Math.max(4, cell.radius - 1));
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#38bdf8";
      ctx.stroke();
      ctx.restore();
    }
  }

  if (layout.gridOverlayBadge) {
    drawLiveOverlayCornerPill(ctx, layout.gridBounds, layout.gridOverlayBadge, true, 1);
  }
  drawCompositeStaticChrome(ctx, layout, 0, 0, 1, draft, pageSettings);
}

function startLivePhotoOverviewLoop() {
  if (livePhotoState.overviewFrame) cancelAnimationFrame(livePhotoState.overviewFrame);
  const tick = () => {
    if (els.livePhotoModal.classList.contains("hidden") || !isLiveGridMode()) {
      livePhotoState.overviewFrame = 0;
      return;
    }
    drawLivePhotoGridOverview();
    livePhotoState.overviewFrame = requestAnimationFrame(tick);
  };
  livePhotoState.overviewFrame = requestAnimationFrame(tick);
}

function setLivePhotoMode(nextMode, options = {}) {
  const mode = LIVE_PHOTO_MODES.includes(String(nextMode)) ? String(nextMode) : "single";
  const previousMode = livePhotoState.mode;
  if (isLiveGridMode(previousMode)) syncActiveGridSlotFromEditor();
  livePhotoState.mode = mode;
  const grid = isLiveGridMode(mode);

  els.livePhotoModalCard?.classList.toggle("is-grid-mode", grid);
  els.livePhotoModeButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.liveMode === mode);
  });
  if (els.livePhotoModeHint) {
    els.livePhotoModeHint.textContent = mode === "grid-2x2"
      ? "4 段视频拼成 2×2 田字四宫格实况"
      : mode === "grid-4x1"
        ? "4 段视频横向并排拼成 4×1 实况"
        : "单段视频生成实况";
  }
  if (els.livePhotoSingleVideoSection) els.livePhotoSingleVideoSection.hidden = grid;
  if (els.livePhotoGridVideoSection) els.livePhotoGridVideoSection.hidden = !grid;
  if (els.livePhotoGridOverviewWrap) els.livePhotoGridOverviewWrap.hidden = !grid;
  if (els.livePhotoActiveCropHeader) els.livePhotoActiveCropHeader.hidden = !grid;
  if (els.livePhotoSingleLabelRow) els.livePhotoSingleLabelRow.hidden = grid || livePhotoState.labelPosition === "none";
  if (els.livePhotoGridLabelsRow) els.livePhotoGridLabelsRow.hidden = !grid || livePhotoState.labelPosition === "none";
  if (els.livePhotoAspectHeading) {
    els.livePhotoAspectHeading.textContent = grid ? "单格画面比例" : "画面比例";
  }
  if (els.livePhotoAspectSubhint) {
    els.livePhotoAspectSubhint.textContent = grid ? "4 格共用统一网格比例，每格可独立拖动取景" : "只裁切画面，不拉伸视频";
  }
  if (els.livePhotoSoundHint) {
    els.livePhotoSoundHint.textContent = grid
      ? "四宫格默认静音对比；勾选后保留第 ① 格原视频声音"
      : "实况在 iPhone 上长按播放时会有声音";
  }

  if (!livePhotoState.slots?.length) {
    livePhotoState.slots = createEmptyLiveGridSlots();
  }

  if (grid && previousMode === "single" && livePhotoState.file && !livePhotoState.slots[0]?.file && !options.skipCarrySingle) {
    const carryFile = livePhotoState.file;
    void probeVideoFileIntoSlot(livePhotoState.slots[0], carryFile, {
      start: Number(els.livePhotoStart.value) || 0,
      end: Number(els.livePhotoEnd?.value) || null,
      label: els.livePhotoSingleLabelInput?.value || "",
    }).then(() => {
      selectLivePhotoGridSlot(0, { skipSavePrevious: true });
    }).catch(() => undefined);
  }

  if (!options.preserveAspect) {
    if (mode === "grid-4x1" && (previousMode !== "grid-4x1" || livePhotoState.aspect === "original" || livePhotoState.aspect === "free")) {
      setLivePhotoAspect("0.5625");
    } else if (mode === "grid-2x2" && (previousMode === "grid-4x1" || livePhotoState.aspect === "free")) {
      setLivePhotoAspect("1.777778");
    } else {
      setLivePhotoAspect(livePhotoState.aspect, { preserveCropSize: true });
    }
  } else {
    setLivePhotoAspect(livePhotoState.aspect, { preserveCropSize: true });
  }

  if (grid) {
    if (!options.keepSoundChoice && previousMode === "single" && !livePhotoState.editingId && els.livePhotoSound) {
      els.livePhotoSound.checked = false;
      applyLivePhotoPreviewSound();
    }
    renderLivePhotoGridSlotsUi();
    selectLivePhotoGridSlot(livePhotoState.activeSlot || 0, { skipSavePrevious: true });
    startLivePhotoOverviewLoop();
  } else {
    if (livePhotoState.overviewFrame) {
      cancelAnimationFrame(livePhotoState.overviewFrame);
      livePhotoState.overviewFrame = 0;
    }
    if (!livePhotoState.file && livePhotoState.slots[0]?.file) {
      const first = livePhotoState.slots[0];
      livePhotoState.file = first.file;
      livePhotoState.objectUrl = first.objectUrl;
      livePhotoState.sourceDuration = first.sourceDuration;
      livePhotoState.sourceWidth = first.sourceWidth;
      livePhotoState.sourceHeight = first.sourceHeight;
      livePhotoState.crop = first.crop ? { ...first.crop } : null;
      els.livePhotoFileLabel.textContent = first.name;
      if (els.livePhotoFileSwap) els.livePhotoFileSwap.hidden = false;
      els.livePhotoPreview.classList.add("has-video");
      els.livePhotoVideo.src = first.objectUrl;
      els.livePhotoVideo.load();
    }
    syncLivePhotoTimingUi();
  }
  updateLivePhotoGenerateState();
}

function setLivePhotoLabelPosition(pos) {
  livePhotoState.labelPosition = LIVE_LABEL_POSITIONS.includes(String(pos)) ? String(pos) : "top-left";
  els.livePhotoLabelPosButtons.forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.liveLabelPos === livePhotoState.labelPosition);
  });
  const grid = isLiveGridMode();
  const hideInputs = livePhotoState.labelPosition === "none";
  if (els.livePhotoSingleLabelRow) els.livePhotoSingleLabelRow.hidden = grid || hideInputs;
  if (els.livePhotoGridLabelsRow) els.livePhotoGridLabelsRow.hidden = !grid || hideInputs;
  drawLivePhotoGridOverview();
}

function fillLivePhotoLabelsFromFilenames() {
  if (isLiveGridMode()) {
    livePhotoState.slots.forEach((slot) => {
      if (!slot?.name) return;
      slot.label = stripFileExtension(slot.name).slice(0, 36);
    });
    els.livePhotoSlotLabelInputs.forEach((input) => {
      const idx = Number(input.dataset.slotLabel);
      if (livePhotoState.slots[idx]?.label) {
        input.value = livePhotoState.slots[idx].label;
      }
    });
    if (livePhotoState.labelPosition === "none") setLivePhotoLabelPosition("top-left");
    renderLivePhotoGridSlotsUi();
    drawLivePhotoGridOverview();
  } else if (livePhotoState.file?.name && els.livePhotoSingleLabelInput) {
    els.livePhotoSingleLabelInput.value = stripFileExtension(livePhotoState.file.name).slice(0, 48);
    if (livePhotoState.labelPosition === "none") setLivePhotoLabelPosition("top-left");
  }
}

async function applyTxtFileToLivePhotoModal(file) {
  if (!file) return;
  const text = (await file.text()).slice(0, 20000);
  if (els.livePhotoTxtEnable) els.livePhotoTxtEnable.checked = true;
  if (els.livePhotoTxtPanel) els.livePhotoTxtPanel.hidden = false;
  if (els.livePhotoTxtFileLabel) els.livePhotoTxtFileLabel.textContent = `已加载：${file.name}（${formatTxtByteSize(file.size)}）`;
  if (els.livePhotoTxtNameInput) els.livePhotoTxtNameInput.value = file.name.slice(0, 72);
  if (els.livePhotoTxtContentInput) els.livePhotoTxtContentInput.value = text;
  livePhotoState.txtCard.byteSize = file.size;
  livePhotoState.txtCard.charCount = text.replace(/\s+/g, "").length;
  drawLivePhotoGridOverview();
}

async function loadMultipleVideosIntoGridModal(files, startSlot = 0) {
  const validFiles = [];
  for (const file of files) {
    const err = validateUploadedVideoFile(file);
    if (err) {
      setLivePhotoServiceMessage(err, "error");
      return;
    }
    validFiles.push(file);
  }
  if (!validFiles.length) return;
  if (!livePhotoState.slots?.length) livePhotoState.slots = createEmptyLiveGridSlots();

  const targetIndices = [];
  for (let i = 0; i < validFiles.length && targetIndices.length < LIVE_GRID_SLOT_COUNT; i += 1) {
    const emptyIdx = livePhotoState.slots.findIndex((s, idx) => idx >= startSlot && !s.file && !targetIndices.includes(idx));
    if (emptyIdx >= 0) {
      targetIndices.push(emptyIdx);
    } else {
      targetIndices.push((startSlot + i) % LIVE_GRID_SLOT_COUNT);
    }
  }

  setLivePhotoServiceMessage(`正在读取 ${targetIndices.length} 段视频画面…`);
  for (let i = 0; i < targetIndices.length; i += 1) {
    const slotIdx = targetIndices[i];
    try {
      await probeVideoFileIntoSlot(livePhotoState.slots[slotIdx], validFiles[i]);
    } catch (error) {
      setLivePhotoServiceMessage(error?.message || "视频读取失败。", "error");
    }
  }
  selectLivePhotoGridSlot(targetIndices[0], { skipSavePrevious: true });
  renderLivePhotoGridSlotsUi();
  startLivePhotoOverviewLoop();
}

async function openLivePhotoModalWithFiles(videoFiles, optionalTxtFile = null) {
  const list = Array.from(videoFiles || []);
  if (!list.length) return;
  livePhotoState.editingId = "";
  els.livePhotoGenerate.innerHTML = '<i data-lucide="image-plus"></i>插入图文';
  releaseAllLiveGridSlots();
  resetLivePhotoForm();
  els.livePhotoModal.classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();

  if (optionalTxtFile) {
    await applyTxtFileToLivePhotoModal(optionalTxtFile);
  }

  if (list.length > 1) {
    const preferredMode = isLiveGridMode(livePhotoState.mode) ? livePhotoState.mode : "grid-2x2";
    setLivePhotoMode(preferredMode, { skipCarrySingle: true });
    await loadMultipleVideosIntoGridModal(list.slice(0, LIVE_GRID_SLOT_COUNT), 0);
  } else {
    const single = list[0];
    const err = validateUploadedVideoFile(single);
    if (err) {
      setLivePhotoServiceMessage(err, "error");
      return;
    }
    setLivePhotoMode("single", { skipCarrySingle: true });
    releaseLivePhotoObjectUrl();
    livePhotoState.file = single;
    livePhotoState.sourceDuration = 0;
    livePhotoState.sourceWidth = 0;
    livePhotoState.sourceHeight = 0;
    livePhotoState.objectUrl = URL.createObjectURL(single);
    els.livePhotoVideo.src = livePhotoState.objectUrl;
    els.livePhotoPreview.classList.add("has-video");
    els.livePhotoFileLabel.textContent = single.name;
    if (els.livePhotoFileSwap) els.livePhotoFileSwap.hidden = false;
    els.livePhotoVideoMeta.textContent = `${formatLivePhotoFileSize(single.size)} · 正在读取视频…`;
    updateLivePhotoGenerateState();
    els.livePhotoVideo.load();
  }
}

function handleLivePhotoVideo(event) {
  const files = Array.from(event.target.files || []);
  if (!files.length) return;
  const fromToolbar = event.target === els.contentVideo;
  const fromGridBatch = event.target === els.livePhotoGridBatchInput;
  const fromSingleSlot = event.target === els.livePhotoSlotFileInput;
  event.target.value = "";

  if (fromSingleSlot) {
    const idx = clamp(livePhotoState.pendingSlotPick >= 0 ? livePhotoState.pendingSlotPick : livePhotoState.activeSlot, 0, LIVE_GRID_SLOT_COUNT - 1);
    livePhotoState.pendingSlotPick = -1;
    const err = validateUploadedVideoFile(files[0]);
    if (err) {
      setLivePhotoServiceMessage(err, "error");
      return;
    }
    void probeVideoFileIntoSlot(livePhotoState.slots[idx], files[0])
      .then(() => selectLivePhotoGridSlot(idx, { skipSavePrevious: true }))
      .catch((error) => setLivePhotoServiceMessage(error?.message || "视频读取失败。", "error"));
    return;
  }

  if (fromGridBatch || (isLiveGridMode() && !fromToolbar)) {
    void loadMultipleVideosIntoGridModal(files.slice(0, LIVE_GRID_SLOT_COUNT), 0);
    return;
  }

  if (fromToolbar || files.length > 1) {
    void openLivePhotoModalWithFiles(files);
    return;
  }

  const file = files[0];
  const err = validateUploadedVideoFile(file);
  if (err) {
    setLivePhotoServiceMessage(err, "error");
    return;
  }
  releaseLivePhotoObjectUrl();
  livePhotoState.file = file;
  livePhotoState.sourceDuration = 0;
  livePhotoState.sourceWidth = 0;
  livePhotoState.sourceHeight = 0;
  livePhotoState.singleEnd = null;
  if (els.livePhotoEnd) els.livePhotoEnd.value = "";
  livePhotoState.objectUrl = URL.createObjectURL(file);
  els.livePhotoVideo.src = livePhotoState.objectUrl;
  els.livePhotoPreview.classList.add("has-video");
  els.livePhotoFileLabel.textContent = file.name;
  if (els.livePhotoFileSwap) els.livePhotoFileSwap.hidden = false;
  els.livePhotoVideoMeta.textContent = `${formatLivePhotoFileSize(file.size)} · 正在读取视频…`;
  updateLivePhotoGenerateState();
  els.livePhotoModal.classList.remove("hidden");
  if (window.lucide) window.lucide.createIcons();
  els.livePhotoVideo.load();
}

function handleLivePhotoMetadata() {
  const duration = Number(els.livePhotoVideo.duration) || 0;
  if (!Number.isFinite(duration) || duration <= 0) {
    setLivePhotoServiceMessage("浏览器无法读取这个视频，请转换为 MP4 或 MOV 后再试。", "error");
    return;
  }
  livePhotoState.sourceDuration = duration;
  livePhotoState.sourceWidth = Number(els.livePhotoVideo.videoWidth) || 0;
  livePhotoState.sourceHeight = Number(els.livePhotoVideo.videoHeight) || 0;
  const source = livePhotoSourceBounds();
  if (isLiveGridMode()) {
    const activeSlot = livePhotoState.slots?.[livePhotoState.activeSlot];
    livePhotoState.crop = activeSlot?.crop ? { ...activeSlot.crop } : fitRectToAspect(fullCropRect(source), source, livePhotoAspectRatio());
  } else {
    livePhotoState.crop = livePhotoCropFromNormalized(livePhotoState.savedCrop) || fullCropRect(source);
    els.livePhotoVideoMeta.textContent = `${formatLivePhotoFileSize(livePhotoState.file?.size)} · ${formatLivePhotoDuration(duration)}`;
    setLivePhotoAspect(livePhotoState.aspect, { preserveCropSize: Boolean(livePhotoState.savedCrop) });
    if (isLiveOriginalDurationMode() && !livePhotoState.editingId) {
      els.livePhotoStart.value = "0";
      if (els.livePhotoEnd) els.livePhotoEnd.value = duration.toFixed(1);
      livePhotoState.singleEnd = Number(duration.toFixed(1));
    }
  }
  syncLivePhotoTimingUi();
  seekLivePhotoPreview(false);
  applyLivePhotoPreviewSound();
  void buildLivePhotoTrimStrip();
  els.livePhotoVideo.play().catch(() => {
    els.livePhotoVideo.muted = true;
    els.livePhotoVideo.play().catch(() => drawLivePhotoCropper());
  });
}

/**
 * 编辑器里的预览跟着「保留原视频声音」走，让人当场听得到。
 * 卡片列表里的预览是自动播放的，浏览器不允许带声音自动播放，所以那些保持静音。
 */
function applyLivePhotoPreviewSound() {
  if (!els.livePhotoVideo) return;
  const wantSound = els.livePhotoSound ? els.livePhotoSound.checked : true;
  els.livePhotoVideo.muted = !wantSound;
  if (wantSound) {
    els.livePhotoVideo.removeAttribute("muted");
    els.livePhotoVideo.volume = 1;
  } else {
    els.livePhotoVideo.setAttribute("muted", "");
  }
  // 取消静音后浏览器可能已经把播放挂起，重新推一把；失败就退回静音继续放画面。
  if (wantSound && els.livePhotoVideo.paused && livePhotoState.sourceDuration) {
    els.livePhotoVideo.play().catch(() => {
      els.livePhotoVideo.muted = true;
      els.livePhotoVideo.play().catch(() => {});
    });
  }
}

function keepLivePhotoPreviewInRange() {
  if (!livePhotoState.sourceDuration || els.livePhotoVideo.paused) return;
  const start = Math.max(0, Number(els.livePhotoStart.value) || 0);
  const end = activeVideoClipEnd(livePhotoState.sourceDuration);
  if (els.livePhotoVideo.currentTime >= end - 0.02) {
    els.livePhotoVideo.currentTime = start;
    els.livePhotoVideo.play().catch(() => {});
  }
  drawLivePhotoCropper();
}

async function ensureLivePhotoServiceReady() {
  livePhotoState.localReady = false;
  livePhotoState.serviceMode = "none";
  if (!/^(?:https?:|file:)$/.test(window.location.protocol)) return false;
  try {
    const response = await fetch(livePhotoApiUrl("/api/live-photo/status"), { cache: "no-store" });
    if (response.ok) {
      const status = await response.json();
      livePhotoState.localReady = Boolean(status.ready);
      if (livePhotoState.localReady) {
        livePhotoState.serviceMode = "local";
        return true;
      }
    }
  } catch {
    livePhotoState.localReady = false;
  }
  if (cloudLivePhotoAvailable()) {
    livePhotoState.serviceMode = "cloud";
    return true;
  }
  return false;
}

function resetLivePhotoForm(settings = {}) {
  const normalized = normalizeLiveMediaSettings(settings);
  livePhotoState.savedCrop = normalized.crop;
  livePhotoState.crop = livePhotoCropFromNormalized(normalized.crop);
  livePhotoState.customAspect = normalized.customAspect;
  els.livePhotoCustomRatio.value = String(normalized.customAspect);
  els.livePhotoCustomRatioOutput.value = normalized.customAspect.toFixed(2);
  livePhotoState.durationMode = normalized.durationMode;
  livePhotoState.duration = normalized.duration;
  livePhotoState.speed = normalized.speed;
  livePhotoState.singleEnd = normalized.end;
  livePhotoState.singleLabel = normalized.label;
  livePhotoState.overallBadge = normalized.overallBadge;
  livePhotoState.labelPosition = normalized.labelPosition;
  livePhotoState.txtCard = normalizeTxtCardSettings(normalized.txtCard);

  els.livePhotoStart.value = String(normalized.start);
  if (els.livePhotoEnd) els.livePhotoEnd.value = normalized.end !== null ? String(normalized.end) : "";
  els.livePhotoCover.value = String(normalized.coverOffset);
  if (els.livePhotoSingleLabelInput) els.livePhotoSingleLabelInput.value = normalized.label || "";
  if (els.livePhotoOverallBadgeInput) els.livePhotoOverallBadgeInput.value = normalized.overallBadge || "";
  els.livePhotoSlotLabelInputs.forEach((input) => {
    const idx = Number(input.dataset.slotLabel);
    input.value = normalized.cells[idx]?.label || "";
  });

  if (els.livePhotoTxtEnable) els.livePhotoTxtEnable.checked = Boolean(normalized.txtCard?.enabled);
  if (els.livePhotoTxtPanel) els.livePhotoTxtPanel.hidden = !normalized.txtCard?.enabled;
  if (els.livePhotoTxtNameInput) els.livePhotoTxtNameInput.value = normalized.txtCard?.fileName || "视频生成提示词.txt";
  if (els.livePhotoTxtTagInput) els.livePhotoTxtTagInput.value = normalized.txtCard?.tagText ?? "提示词文档";
  if (els.livePhotoTxtShowPreview) els.livePhotoTxtShowPreview.checked = normalized.txtCard?.showPreview !== false;
  if (els.livePhotoTxtContentInput) els.livePhotoTxtContentInput.value = normalized.txtCard?.rawText || "";
  if (els.livePhotoTxtRemarkInput) els.livePhotoTxtRemarkInput.value = normalized.txtCard?.remarkText ?? DEFAULT_TXT_REMARK;
  if (els.livePhotoTxtFileLabel) {
    els.livePhotoTxtFileLabel.textContent = normalized.txtCard?.enabled && normalized.txtCard?.fileName
      ? `当前文档：${normalized.txtCard.fileName}`
      : "上传本地 .txt 提示词文档（选填）";
  }

  setLivePhotoLabelPosition(normalized.labelPosition);
  syncLivePhotoTimingUi();
  setLivePhotoAspect(normalized.aspect, { preserveCropSize: Boolean(normalized.crop) });
  setLivePhotoMode(normalized.mode, { preserveAspect: true, skipCarrySingle: true, keepSoundChoice: true });
  if (els.livePhotoSound) els.livePhotoSound.checked = normalized.sound;
  applyLivePhotoPreviewSound();
  updateLivePhotoPreview();
}

async function openLivePhotoEditor(imageId) {
  const image = state.images[imageId];
  if (!image || image.kind !== "live") return;
  await hydrateLiveMediaForState();
  const normalized = normalizeLiveMediaSettings(image.liveSettings);

  if (isLiveGridMode(normalized.mode)) {
    const missingIdx = Array.from({ length: LIVE_GRID_SLOT_COUNT }, (_, idx) => idx).find((idx) => {
      const key = String(normalized.cells[idx]?.videoKey || (idx === 0 ? image.videoKey || imageId : ""));
      return !liveMediaFiles.get(key)?.blob;
    });
    if (missingIdx !== undefined) {
      els.status.textContent = `这组四宫格第 ${missingIdx + 1} 段原视频已经丢失，请重新上传视频。`;
      return;
    }
    releaseLivePhotoObjectUrl();
    releaseAllLiveGridSlots();
    livePhotoState.editingId = imageId;
    livePhotoState.activeSlot = 0;
    els.livePhotoGenerate.innerHTML = '<i data-lucide="check"></i>保存修改';
    resetLivePhotoForm(normalized);
    els.livePhotoModal.classList.remove("hidden");
    for (let idx = 0; idx < LIVE_GRID_SLOT_COUNT; idx += 1) {
      const cellCfg = normalized.cells[idx] || {};
      const key = String(cellCfg.videoKey || (idx === 0 ? image.videoKey || imageId : ""));
      const media = liveMediaFiles.get(key);
      await probeVideoFileIntoSlot(livePhotoState.slots[idx], media.blob, {
        name: cellCfg.videoName || media.name || `视频-${idx + 1}.mp4`,
        savedCrop: cellCfg.crop,
        start: cellCfg.start,
        end: cellCfg.end,
        label: cellCfg.label,
        existingVideoKey: key,
      });
    }
    selectLivePhotoGridSlot(0, { skipSavePrevious: true });
    startLivePhotoOverviewLoop();
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  const media = liveMediaFiles.get(String(image.videoKey || imageId));
  if (!media?.blob) {
    els.status.textContent = "这张实况的原视频已经丢失，请重新上传视频。";
    return;
  }
  releaseLivePhotoObjectUrl();
  releaseAllLiveGridSlots();
  livePhotoState.editingId = imageId;
  livePhotoState.file = media.blob;
  livePhotoState.sourceDuration = Number(image.videoDuration) || 0;
  livePhotoState.sourceWidth = Number(image.videoWidth) || 0;
  livePhotoState.sourceHeight = Number(image.videoHeight) || 0;
  livePhotoState.objectUrl = URL.createObjectURL(media.blob);
  els.livePhotoFileLabel.textContent = image.videoName || media.name || "视频素材";
  if (els.livePhotoFileSwap) els.livePhotoFileSwap.hidden = false;
  els.livePhotoVideoMeta.textContent = `${formatLivePhotoFileSize(media.blob.size)} · ${formatLivePhotoDuration(livePhotoState.sourceDuration)}`;
  els.livePhotoVideo.src = livePhotoState.objectUrl;
  els.livePhotoPreview.classList.add("has-video");
  els.livePhotoGenerate.innerHTML = '<i data-lucide="check"></i>保存修改';
  resetLivePhotoForm(normalized);
  els.livePhotoModal.classList.remove("hidden");
  els.livePhotoVideo.load();
  if (window.lucide) window.lucide.createIcons();
}

function closeLivePhotoModal() {
  if (livePhotoState.generating) return;
  els.livePhotoVideo.pause();
  els.livePhotoModal.classList.add("hidden");
  if (livePhotoState.overviewFrame) {
    cancelAnimationFrame(livePhotoState.overviewFrame);
    livePhotoState.overviewFrame = 0;
  }
  releaseLivePhotoObjectUrl();
  releaseAllLiveGridSlots();
  livePhotoState.file = null;
  livePhotoState.sourceDuration = 0;
  livePhotoState.sourceWidth = 0;
  livePhotoState.sourceHeight = 0;
  livePhotoState.crop = null;
  livePhotoState.savedCrop = null;
  livePhotoState.cropDrag = null;
  livePhotoState.singleEnd = null;
  if (livePhotoState.previewFrame) cancelAnimationFrame(livePhotoState.previewFrame);
  livePhotoState.previewFrame = 0;
  livePhotoState.editingId = "";
  els.contentVideo.value = "";
  els.livePhotoVideoInput.value = "";
  if (els.livePhotoGridBatchInput) els.livePhotoGridBatchInput.value = "";
  if (els.livePhotoSlotFileInput) els.livePhotoSlotFileInput.value = "";
  els.livePhotoGenerate.innerHTML = '<i data-lucide="image-plus"></i>插入图文';
}

function waitForLivePhotoSeek(video, target) {
  if (Math.abs(video.currentTime - target) < 0.03) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("封面帧读取超时。")), 8000);
    const done = () => {
      window.clearTimeout(timeout);
      video.removeEventListener("seeked", done);
      resolve();
    };
    video.addEventListener("seeked", done, { once: true });
    video.currentTime = target;
  });
}

async function captureLivePhotoCompositeCover(settings) {
  const pageSettings = readForm();
  const coverOffset = Math.max(0, Number(settings.coverOffset) || 0.2);

  if (settings.mode === "single" && !liveAssetNeedsCompositeChrome({ kind: "live", liveSettings: settings })) {
    const start = Math.max(0, Number(settings.start) || 0);
    const maxEnd = Number.isFinite(settings.end) ? settings.end : livePhotoState.sourceDuration;
    await waitForLivePhotoSeek(els.livePhotoVideo, Math.min(maxEnd, livePhotoState.sourceDuration, start + coverOffset));
    const canvas = document.createElement("canvas");
    const videoWidth = els.livePhotoVideo.videoWidth;
    const videoHeight = els.livePhotoVideo.videoHeight;
    const crop = livePhotoState.crop || fullCropRect({ width: videoWidth, height: videoHeight });
    const sx = clamp(crop.x, 0, videoWidth - 1);
    const sy = clamp(crop.y, 0, videoHeight - 1);
    const sw = clamp(crop.width, 1, videoWidth - sx);
    const sh = clamp(crop.height, 1, videoHeight - sy);
    const targetAspect = sw / sh;
    let outputWidth;
    let outputHeight;
    if (targetAspect >= 1) {
      outputWidth = Math.max(1, Math.min(1440, Math.round(sw)));
      outputHeight = Math.max(1, Math.round(outputWidth / targetAspect));
    } else {
      outputHeight = Math.max(1, Math.min(1440, Math.round(sh)));
      outputWidth = Math.max(1, Math.round(outputHeight * targetAspect));
    }
    canvas.width = outputWidth;
    canvas.height = outputHeight;
    const resizedContext = canvas.getContext("2d");
    resizedContext.imageSmoothingEnabled = true;
    resizedContext.imageSmoothingQuality = "high";
    resizedContext.drawImage(els.livePhotoVideo, sx, sy, sw, sh, 0, 0, outputWidth, outputHeight);
    return canvas.toDataURL("image/jpeg", 0.95);
  }

  let fallbackAspect = 16 / 9;
  if (settings.mode === "single") {
    const vw = els.livePhotoVideo.videoWidth || 16;
    const vh = els.livePhotoVideo.videoHeight || 9;
    const crop = livePhotoState.crop || fullCropRect({ width: vw, height: vh });
    fallbackAspect = crop.width / Math.max(1, crop.height);
  } else {
    const first = livePhotoState.slots.find((s) => s?.sourceWidth > 0 && s?.sourceHeight > 0);
    fallbackAspect = first ? first.sourceWidth / first.sourceHeight : (settings.mode === "grid-4x1" ? 9 / 16 : 16 / 9);
  }

  const layout = computeLiveCompositeLayout(settings, fallbackAspect);
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(layout.baseWidth * scale);
  canvas.height = Math.round(layout.totalHeight * scale);
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.scale(scale, scale);
  ctx.fillStyle = pageSettings.bgColor || "#ffffff";
  ctx.fillRect(0, 0, layout.baseWidth, layout.totalHeight);

  for (const cell of layout.cells) {
    let videoEl;
    let cropRect;
    if (settings.mode === "single") {
      videoEl = els.livePhotoVideo;
      const start = Math.max(0, Number(settings.start) || 0);
      const maxEnd = Number.isFinite(settings.end) ? settings.end : livePhotoState.sourceDuration;
      await waitForLivePhotoSeek(videoEl, Math.min(maxEnd, livePhotoState.sourceDuration, start + coverOffset)).catch(() => undefined);
      cropRect = livePhotoState.crop || fullCropRect({ width: videoEl.videoWidth, height: videoEl.videoHeight });
    } else {
      const slot = livePhotoState.slots[cell.index];
      videoEl = slot.videoEl;
      const start = slot.start || 0;
      const end = Number.isFinite(slot.end) ? slot.end : slot.sourceDuration;
      await waitForLivePhotoSeek(videoEl, Math.min(end, slot.sourceDuration, start + coverOffset)).catch(() => undefined);
      cropRect = slot.crop || fullCropRect({ width: slot.sourceWidth, height: slot.sourceHeight });
    }
    ctx.save();
    roundedRect(ctx, cell.x, cell.y, cell.width, cell.height, cell.radius);
    ctx.clip();
    ctx.drawImage(
      videoEl,
      cropRect.x,
      cropRect.y,
      cropRect.width,
      cropRect.height,
      cell.x,
      cell.y,
      cell.width,
      cell.height,
    );
    if (cell.topLeftLabel) {
      drawLiveOverlayCornerPill(ctx, cell, cell.topLeftLabel, false, 1);
    }
    ctx.restore();
  }

  if (layout.gridOverlayBadge) {
    drawLiveOverlayCornerPill(ctx, layout.gridBounds, layout.gridOverlayBadge, true, 1);
  }
  drawCompositeStaticChrome(ctx, layout, 0, 0, 1, settings, pageSettings);
  return canvas.toDataURL("image/jpeg", 0.94);
}

async function applyLivePhotoAsset(event) {
  event.preventDefault();
  if (!livePhotoSelectionIsValid() || livePhotoState.generating) return;
  livePhotoState.generating = true;
  updateLivePhotoGenerateState();
  setLivePhotoServiceMessage(isLiveGridMode() ? "正在保存 4 段视频素材并生成四宫格封面…" : "正在保存视频素材并生成封面帧…");
  try {
    const editing = Boolean(livePhotoState.editingId);
    const id = livePhotoState.editingId || createImportedImageId();
    const draftSettings = readLivePhotoEditorSettingsDraft();
    const primaryVideoKey = String(state.images[id]?.videoKey || id);

    if (isLiveGridMode(draftSettings.mode)) {
      const savedCells = [];
      for (let idx = 0; idx < LIVE_GRID_SLOT_COUNT; idx += 1) {
        const slot = livePhotoState.slots[idx];
        const cellKey = idx === 0 ? primaryVideoKey : `${id}::slot${idx}`;
        await writeLiveMediaBlob(cellKey, slot.file);
        replaceLiveMediaCache(cellKey, slot.file, slot.name || `video-${idx + 1}.mp4`);
        savedCells.push({
          ...draftSettings.cells[idx],
          slotIndex: idx,
          videoKey: cellKey,
          videoName: slot.name || `video-${idx + 1}.mp4`,
          videoType: slot.file.type || "video/mp4",
          videoDuration: slot.sourceDuration,
          videoWidth: slot.sourceWidth,
          videoHeight: slot.sourceHeight,
        });
      }
      draftSettings.cells = savedCells;
      const cover = await captureLivePhotoCompositeCover(draftSettings);
      const firstSlot = livePhotoState.slots[0];
      const modeTitle = draftSettings.mode === "grid-4x1" ? "4×1 横向四联实况" : "2×2 四宫格实况";
      state.images[id] = {
        ...(state.images[id] || {}),
        kind: "live",
        src: cover,
        name: `${modeTitle}${draftSettings.txtCard?.enabled ? " + TXT提示词" : ""}`,
        videoKey: primaryVideoKey,
        videoName: firstSlot.name || "video-1.mp4",
        videoType: firstSlot.file.type || "video/mp4",
        videoDuration: firstSlot.sourceDuration,
        videoWidth: firstSlot.sourceWidth,
        videoHeight: firstSlot.sourceHeight,
        liveSettings: draftSettings,
        crop: null,
        layout: state.images[id]?.layout || defaultNewImageLayout(),
      };
    } else {
      draftSettings.cells = [];
      const cover = await captureLivePhotoCompositeCover(draftSettings);
      await writeLiveMediaBlob(primaryVideoKey, livePhotoState.file);
      replaceLiveMediaCache(primaryVideoKey, livePhotoState.file, livePhotoState.file.name || state.images[id]?.videoName || "video.mov");
      state.images[id] = {
        ...(state.images[id] || {}),
        kind: "live",
        src: cover,
        name: state.images[id]?.name || `${livePhotoState.file.name || "视频"} · 实况`,
        videoKey: primaryVideoKey,
        videoName: livePhotoState.file.name || state.images[id]?.videoName || "video.mov",
        videoType: livePhotoState.file.type || "video/quicktime",
        videoDuration: livePhotoState.sourceDuration,
        videoWidth: livePhotoState.sourceWidth,
        videoHeight: livePhotoState.sourceHeight,
        liveSettings: draftSettings,
        crop: null,
        layout: state.images[id]?.layout || defaultNewImageLayout(),
      };
    }

    if (!editing) insertImageTagsAtCursor([`[[image:${id}]]`]);
    updateImageList();
    livePhotoState.generating = false;
    closeLivePhotoModal();
    await render();
    els.status.textContent = editing
      ? "已更新实况素材"
      : isLiveGridMode(draftSettings.mode)
        ? "已插入四宫格实况；右侧下载会在本机直接合成完整 Live Photo"
        : livePhotoBrowserRenderSupported()
          ? "已插入实况图片；右侧下载会在本机浏览器里直接合成"
          : "已插入实况图片；右侧下载会自动生成发布包";
  } catch (error) {
    setLivePhotoServiceMessage(error?.message || "实况素材保存失败。", "error");
  } finally {
    livePhotoState.generating = false;
    updateLivePhotoGenerateState();
  }
}

/* ===== 独立 TXT 提示词文档展示卡弹窗 ===== */

function readStandaloneTxtModalSettings() {
  const rawText = els.txtCardContentInput?.value || "";
  return normalizeTxtCardSettings({
    enabled: true,
    fileName: els.txtCardNameInput?.value || "视频生成提示词.txt",
    tagText: els.txtCardTagInput?.value ?? "提示词文档",
    showPreview: els.txtCardShowPreview ? els.txtCardShowPreview.checked : true,
    rawText,
    byteSize: txtCardModalState.byteSize || (rawText ? new TextEncoder().encode(rawText).length : 0),
    charCount: rawText ? rawText.replace(/\s+/g, "").length : txtCardModalState.charCount,
    remarkText: els.txtCardRemarkInput?.value ?? DEFAULT_TXT_REMARK,
  });
}

function refreshTxtCardModalPreview() {
  const canvas = els.txtCardPreviewCanvas;
  if (!canvas || els.txtCardModal?.classList.contains("hidden")) return;
  const txtSettings = readStandaloneTxtModalSettings();
  const pageSettings = readForm();
  const baseW = CARD_CONTENT_WIDTH;
  const baseH = measureTxtAttachmentCardHeight(txtSettings, baseW);
  const scale = 2;
  canvas.width = Math.round(baseW * scale);
  canvas.height = Math.round(baseH * scale);
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = pageSettings.bgColor || "#ffffff";
  ctx.fillRect(0, 0, baseW, baseH);
  drawTxtAttachmentCardAtRect(ctx, { x: 0, y: 0, width: baseW, height: baseH }, txtSettings, pageSettings);
}

function openTxtCardModal(editingId = "") {
  if (!els.txtCardModal) return;
  txtCardModalState.editingId = editingId || "";
  const existing = editingId ? state.images[editingId]?.txtSettings : null;
  const normalized = normalizeTxtCardSettings(existing || {
    enabled: true,
    fileName: "视频生成提示词.txt",
    tagText: "提示词文档",
    showPreview: true,
    rawText: "",
    remarkText: DEFAULT_TXT_REMARK,
  });
  txtCardModalState.byteSize = normalized.byteSize;
  txtCardModalState.charCount = normalized.charCount;
  if (els.txtCardNameInput) els.txtCardNameInput.value = normalized.fileName;
  if (els.txtCardTagInput) els.txtCardTagInput.value = normalized.tagText;
  if (els.txtCardShowPreview) els.txtCardShowPreview.checked = normalized.showPreview;
  if (els.txtCardContentInput) els.txtCardContentInput.value = normalized.rawText;
  if (els.txtCardRemarkInput) els.txtCardRemarkInput.value = normalized.remarkText;
  if (els.txtCardFileLabel) {
    els.txtCardFileLabel.textContent = editingId
      ? `当前文档：${normalized.fileName}（点击可更换 .txt 文件）`
      : "上传本地 .txt 提示词文件（自动读取文件名、大小与字数）";
  }
  if (els.txtCardApplyLabel) {
    els.txtCardApplyLabel.textContent = editingId ? "保存修改" : "插入文档展示卡";
  }
  els.txtCardModal.classList.remove("hidden");
  refreshTxtCardModalPreview();
  if (window.lucide) window.lucide.createIcons();
}

function openTxtCardEditor(imageId) {
  if (!state.images[imageId] || state.images[imageId].kind !== "txt") return;
  openTxtCardModal(imageId);
}

async function openTxtCardModalWithFile(file) {
  openTxtCardModal("");
  await handleStandaloneTxtFilePick(file);
}

async function handleStandaloneTxtFilePick(file) {
  if (!file) return;
  const text = (await file.text()).slice(0, 20000);
  txtCardModalState.byteSize = file.size;
  txtCardModalState.charCount = text.replace(/\s+/g, "").length;
  if (els.txtCardNameInput) els.txtCardNameInput.value = file.name.slice(0, 72);
  if (els.txtCardContentInput) els.txtCardContentInput.value = text;
  if (els.txtCardFileLabel) {
    els.txtCardFileLabel.textContent = `已加载：${file.name}（${formatTxtByteSize(file.size)} · ${txtCardModalState.charCount} 字）`;
  }
  refreshTxtCardModalPreview();
}

function closeTxtCardModal() {
  els.txtCardModal?.classList.add("hidden");
  txtCardModalState.editingId = "";
  if (els.txtCardFileInput) els.txtCardFileInput.value = "";
}

async function applyStandaloneTxtCard(event) {
  event.preventDefault();
  const editing = Boolean(txtCardModalState.editingId);
  const id = txtCardModalState.editingId || createImportedImageId();
  const txtSettings = readStandaloneTxtModalSettings();
  const src = renderTxtCardDataUrl(txtSettings);
  state.images[id] = {
    ...(state.images[id] || {}),
    kind: "txt",
    src,
    name: `${txtSettings.fileName} · 提示词展示卡`,
    txtSettings,
    crop: null,
    layout: state.images[id]?.layout || defaultNewImageLayout(),
  };
  if (!editing) insertImageTagsAtCursor([`[[image:${id}]]`]);
  updateImageList();
  closeTxtCardModal();
  await render();
  els.status.textContent = editing ? "已更新 TXT 提示词展示卡" : "已插入 TXT 提示词文档展示卡";
}

// 渲染序号：切换账号/项目时旧渲染可能晚于新渲染完成，
// 没有这个守卫时，旧账号的卡片会覆盖新账号的预览（表现为“切换后页面没刷新”）。
let renderSequence = 0;
const cardPreviewState = {
  canvases: new Set(),
  resizeObserver: null,
  visibilityObserver: null,
  frame: 0,
};

function cardPreviewPixelWidth(cssWidth, pixelRatio = window.devicePixelRatio || 1, zoom = window.visualViewport?.scale || 1) {
  const density = Math.max(0.1, Number(pixelRatio) || 1) * Math.max(0.1, Number(zoom) || 1);
  // 宽高使用同一比例且均为整数，避免改像素尺寸时改变卡片的布局高度。
  return Math.min(CARD_PREVIEW_MAX_WIDTH, Math.max(3, Math.ceil((Math.max(0, cssWidth) * density) / 3) * 3));
}

function createCardPreview(source) {
  const canvas = document.createElement("canvas");
  canvas.width = 3;
  canvas.height = 4;
  canvas.dataset.page = source.dataset.page;
  canvas._page = source._page;
  canvas._imageHits = source._imageHits;
  canvas._imageDropTargets = source._imageDropTargets;
  return canvas;
}

function paintCardPreview(canvas, pixelWidth) {
  if (!canvas._page || canvas.width === pixelWidth) return;
  canvas.width = pixelWidth;
  canvas.height = (pixelWidth / 3) * 4;
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  const scale = pixelWidth / CANVAS_WIDTH;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  // 从原始排版重绘字形，而不是把已栅格化的导出图片再次拉大。
  drawPageToContext(context, canvas._page);
}

function releaseCardPreview(canvas) {
  canvas.width = 3;
  canvas.height = 4;
}

function resetCardPreviews() {
  cardPreviewState.resizeObserver?.disconnect();
  cardPreviewState.visibilityObserver?.disconnect();
  window.cancelAnimationFrame(cardPreviewState.frame);
  cardPreviewState.frame = 0;
  cardPreviewState.canvases.forEach(releaseCardPreview);
  cardPreviewState.canvases.clear();
}

function refreshCardPreviews() {
  cardPreviewState.frame = 0;
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft || 0;
  const top = viewport?.offsetTop || 0;
  const right = left + (viewport?.width || window.innerWidth);
  const bottom = top + (viewport?.height || window.innerHeight);
  // 先批量读尺寸，再绘制；离开可视范围的预览释放像素，导出原稿单独保留。
  const targets = [...cardPreviewState.canvases].map((canvas) => {
    const rect = canvas.getBoundingClientRect();
    const visible = canvas._previewVisible !== false && rect.width > 0
      && rect.right > left - 160 && rect.left < right + 160
      && rect.bottom > top - 160 && rect.top < bottom + 160;
    const width = canvas._previewDevicePixels
      ? cardPreviewPixelWidth(canvas._previewDevicePixels, 1)
      : cardPreviewPixelWidth(rect.width);
    return { canvas, width: visible ? width : 3 };
  });
  targets.forEach(({ canvas, width }) => {
    if (width === 3) {
      if (canvas.width !== 3) releaseCardPreview(canvas);
    } else {
      paintCardPreview(canvas, width);
    }
  });
}

function scheduleCardPreviewRefresh() {
  if (!cardPreviewState.canvases.size || cardPreviewState.frame) return;
  cardPreviewState.frame = window.requestAnimationFrame(refreshCardPreviews);
}

function observeCardPreviews() {
  if (window.ResizeObserver) {
    cardPreviewState.resizeObserver ??= new ResizeObserver((entries) => {
      entries.forEach(({ target, devicePixelContentBoxSize }) => {
        target._previewDevicePixels = devicePixelContentBoxSize?.[0]?.inlineSize || 0;
      });
      scheduleCardPreviewRefresh();
    });
    cardPreviewState.canvases.forEach((canvas) => {
      try {
        const devicePixels = window.ResizeObserverEntry
          && "devicePixelContentBoxSize" in ResizeObserverEntry.prototype;
        cardPreviewState.resizeObserver.observe(canvas, { box: devicePixels ? "device-pixel-content-box" : "content-box" });
      } catch {
        cardPreviewState.resizeObserver.observe(canvas);
      }
    });
  }
  if (window.IntersectionObserver) {
    cardPreviewState.visibilityObserver ??= new IntersectionObserver((entries) => {
      entries.forEach(({ target, isIntersecting }) => { target._previewVisible = isIntersecting; });
      scheduleCardPreviewRefresh();
    }, { rootMargin: "160px" });
    cardPreviewState.canvases.forEach((canvas) => cardPreviewState.visibilityObserver.observe(canvas));
  }
  scheduleCardPreviewRefresh();
}

function watchCardPreviewDensity() {
  const query = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
  const changed = () => {
    query.removeEventListener("change", changed);
    watchCardPreviewDensity();
    scheduleCardPreviewRefresh();
  };
  query.addEventListener("change", changed);
}

async function render() {
  const seq = ++renderSequence;
  await Promise.all([hydrateLiveMediaForState(), hydrateImageSourcesForState()]);
  if (seq !== renderSequence) return;
  const settings = readForm();
  updateAppMode();
  updateArticleControls();
  if (state.appMode === "article") {
    renderArticlePreview(settings);
    saveState();
    window.dispatchEvent(new Event("preview-document-rendered"));
    return;
  }
  const pages = await buildPages(settings);
  if (seq !== renderSequence) return;
  state.canvases = pages.map((page, index) => renderPage(page, index, pages.length));
  drawPreview(state.canvases);
  saveState();
  scheduleLivePhotoPrewarm();
  window.dispatchEvent(new Event("preview-document-rendered"));
}

async function cancelStaleLivePhotoPrewarm(entry) {
  if (!entry || entry.stale) return;
  entry.stale = true;
  if (entry.cancel) {
    await entry.cancel().catch(() => undefined);
    return;
  }
  if (entry.promise) await entry.promise.catch(() => undefined);
}

async function prewarmLivePhotoCanvas(canvas, pageIndex) {
  const hits = liveImageHitsForCanvas(canvas);
  if (hits.length !== 1) return null;
  const imageId = String(hits[0].imageId);
  const image = state.images[imageId];
  if (!image || image.demoOnly || !liveMediaFiles.get(String(image.videoKey || imageId))?.blob) return null;

  const previous = livePhotoPrewarmState.jobs.get(imageId);
  if (previous?.canvas === canvas && (previous.promise || previous.result || previous.status === "failed")) {
    return previous.result || previous.promise;
  }
  if (previous) {
    await cancelStaleLivePhotoPrewarm(previous);
    if (livePhotoPrewarmState.jobs.get(imageId) === previous) livePhotoPrewarmState.jobs.delete(imageId);
  }

  const entry = {
    canvas,
    pageIndex,
    status: "preparing",
    result: null,
    promise: null,
    jobId: "",
    cancel: null,
    stale: false,
    error: "",
  };
  livePhotoPrewarmState.jobs.set(imageId, entry);
  entry.promise = (async () => {
    try {
      if (!(await ensureLivePhotoServiceReady())) throw new Error("云端实况服务暂时不可用。");
      if (livePhotoPrewarmState.jobs.get(imageId) !== entry) return null;
      const result = await generateLivePackageForCanvas(
        canvas,
        pageIndex,
        false,
        true,
        (stage, detail, cloudProgress, meta = {}) => {
          if (meta.jobId) entry.jobId = meta.jobId;
          if (meta.cancel) entry.cancel = meta.cancel;
          entry.status = stage === "complete" ? "complete" : "processing";
        },
      );
      if (livePhotoPrewarmState.jobs.get(imageId) !== entry || entry.stale) return null;
      entry.result = result;
      entry.status = "complete";
      entry.promise = null;
      els.status.textContent = "实况已在后台准备完成，点击下载时会直接使用。";
      return result;
    } catch (error) {
      if (livePhotoPrewarmState.jobs.get(imageId) === entry && !entry.stale) {
        entry.status = "failed";
        entry.error = error?.message || "后台实况准备失败。";
        entry.promise = null;
      }
      throw error;
    }
  })();
  els.status.textContent = "实况正在后台准备；你可以继续编辑内容。";
  return entry.promise;
}

function scheduleLivePhotoPrewarm() {
  window.clearTimeout(livePhotoPrewarmState.timer);
  livePhotoPrewarmState.timer = window.setTimeout(() => {
    livePhotoPrewarmState.timer = 0;
    if (!cloudLivePhotoAvailable() || !state.canvases.length) return;
    state.canvases.forEach((canvas, pageIndex) => {
      const hits = liveImageHitsForCanvas(canvas);
      if (hits.length === 1) void prewarmLivePhotoCanvas(canvas, pageIndex).catch(() => undefined);
    });
  }, 1200);
}

function drawPreview(canvases) {
  resetCardPreviews();
  els.pages.innerHTML = "";
  els.pages.className = "pages";
  els.articleSettings.hidden = true;
  if (previewImageSelection && !String(els.content.value || "").includes(`[[image:${previewImageSelection.imageId}]]`)) {
    previewImageSelection = null;
  }
  if (!canvases.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "暂无内容";
    els.pages.append(empty);
  }

  canvases.forEach((canvas, index) => {
    const liveHits = liveImageHitsForCanvas(canvas);
    const shell = document.createElement("article");
    shell.className = "page-shell";
    shell.classList.toggle("has-live", liveHits.length > 0);
    const frame = document.createElement("div");
    frame.className = "page-frame";
    const preview = createCardPreview(canvas);
    cardPreviewState.canvases.add(preview);
    frame.append(preview);
    frame.append(createImageEditLayer(preview));
    attachPreviewImageDropHandlers(frame);
    frame.addEventListener("pointerdown", (event) => {
      if (!event.target.closest(".preview-image-box")) clearPreviewImageSelection();
    });

    const actions = document.createElement("div");
    actions.className = "page-actions";
    const label = document.createElement("span");
    label.textContent = `${liveHits.length ? "实况" : "图片"} ${String(index + 1).padStart(2, "0")}`;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.pageExport = "true";
    button.title = liveHits.length
      ? needsLivePhotoStaticFallback() ? "查看实况导出选项" : "自动生成 Live Photo 发布包"
      : canvasContainsGif(canvas) ? "下载图片与 GIF 原稿 ZIP" : "下载 PNG 图片";
    button.setAttribute("aria-label", liveHits.length ? `导出第 ${index + 1} 张实况` : `下载第 ${index + 1} 张`);
    button.innerHTML = `<i data-lucide="${liveHits.length ? "aperture" : "download"}"></i>`;
    const filename = `layout-page-${String(index + 1).padStart(2, "0")}.png`;
    button.addEventListener("click", () => exportCanvasAutomatically(canvas, filename, index));
    actions.append(label, button);
    shell.append(frame, actions);
    els.pages.append(shell);
  });
  observeCardPreviews();

  const livePageCount = canvases.filter((canvas) => liveImageHitsForCanvas(canvas).length).length;
  els.pageCount.textContent = `${canvases.length} 张图片${livePageCount ? ` · ${livePageCount} 张实况` : ""}`;
  els.status.textContent = livePageCount && needsLivePhotoStaticFallback()
    ? `已生成 ${canvases.length} 张 · ${livePageCount} 张实况；当前站点尚未连接云端实况服务`
    : `已生成 ${canvases.length} 张${livePageCount ? `，其中 ${livePageCount} 张会自动导出 Live Photo` : ""}，高清尺寸 ${OUTPUT_CANVAS_WIDTH}x${OUTPUT_CANVAS_HEIGHT}`;
  syncExportBusyState();
  if (window.lucide) window.lucide.createIcons();
}

function imageHitIsPairable(hit) {
  if (!Number.isFinite(hit.sourceStart) || !Number.isFinite(hit.sourceEnd)) return false;
  const segment = els.content.value.slice(hit.sourceStart, hit.sourceEnd);
  return /^\s*\[\[image:[\w-]+\]\]\s*$/.test(segment);
}

// ===== 拼图调整弹窗 =====
// 拼图弹窗按草稿处理：打开时记下原样，关闭即回滚，只有「完成」才留下改动。
const pairEditor = {
  leftId: null,
  rightId: null,
  ratio: DEFAULT_PAIR_RATIO,
  originalRef: "",
  originalCrops: null,
  createdImageId: "",
};

function pairRefText(leftId, rightId, ratio) {
  const suffix = normalizePairRatio(ratio) === DEFAULT_PAIR_RATIO ? "" : `|${normalizePairRatio(ratio)}`;
  return `[[image:${leftId}|${rightId}${suffix}]]`;
}

/** 正文里已经没人引用这张图时，把它从素材里一并清掉，免得列表留空壳。 */
function dropUnreferencedImage(imageId) {
  if (!imageId || !state.images[imageId]) return;
  if (new RegExp(`\\[\\[image:(?:${imageId}\\b|[\\w-]+\\|${imageId}\\b)`).test(els.content.value)) return;
  delete state.images[imageId];
}

function pairModalIsOpen() {
  return Boolean(els.pairModal && !els.pairModal.classList.contains("hidden"));
}

function pairReferenceRegExp(leftId, rightId) {
  return new RegExp(`\\[\\[image:${leftId}\\|${rightId}(?:\\|[\\w-]+)?\\]\\]`);
}

// 把当前弹窗状态写回文本里的拼图引用
function writePairReference(nextLeftId, nextRightId, nextRatio) {
  const pattern = pairReferenceRegExp(pairEditor.leftId, pairEditor.rightId);
  if (!pattern.test(els.content.value)) return false;
  const ratioSuffix = nextRatio === DEFAULT_PAIR_RATIO ? "" : `|${nextRatio}`;
  els.content.value = els.content.value.replace(pattern, `[[image:${nextLeftId}|${nextRightId}${ratioSuffix}]]`);
  pairEditor.leftId = nextLeftId;
  pairEditor.rightId = nextRightId;
  pairEditor.ratio = nextRatio;
  requestRender();
  return true;
}

function drawPairEditorCell(canvas, imageId) {
  const data = state.images[imageId];
  if (!canvas || !data) return;
  const aspect = PAIR_RATIOS[pairEditor.ratio];
  // 单格比例 = (整体宽 - 中缝) / 2 : 整体高
  const cellAspect = (aspect - 5 / 780) / 2;
  const cssWidth = Math.min(250, Math.round(360 * cellAspect));
  const cssHeight = Math.round(cssWidth / cellAspect);
  canvas.width = cssWidth * 2;
  canvas.height = cssHeight * 2;
  canvas.style.width = `${cssWidth}px`;
  canvas.style.height = `${cssHeight}px`;
  void loadImage(data.src).then((img) => {
    if (!pairModalIsOpen()) return;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawSourceCoverImage(ctx, img, getImageSourceRect(img, data.crop), 0, 0, canvas.width, canvas.height);
  }).catch(() => undefined);
}

function refreshPairEditor() {
  if (!pairModalIsOpen()) return;
  els.pairRatioButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.pairRatio === pairEditor.ratio);
  });
  drawPairEditorCell(els.pairCanvasLeft, pairEditor.leftId);
  drawPairEditorCell(els.pairCanvasRight, pairEditor.rightId);
}

function openPairEditor(leftId, rightId, ratio = DEFAULT_PAIR_RATIO, options = {}) {
  if (!els.pairModal || !state.images[leftId] || !state.images[rightId]) return;
  pairEditor.leftId = leftId;
  pairEditor.rightId = rightId;
  pairEditor.ratio = normalizePairRatio(ratio);
  // 取消时要还原到这一刻：正文里的引用、两张图各自的裁剪、以及刚加进来的那张图。
  pairEditor.originalRef = options.originalRef || pairRefText(leftId, rightId, pairEditor.ratio);
  pairEditor.originalCrops = {
    [leftId]: state.images[leftId]?.crop || null,
    [rightId]: state.images[rightId]?.crop || null,
  };
  pairEditor.createdImageId = options.createdImageId || "";
  els.pairModal.classList.remove("hidden");
  refreshPairEditor();
  if (window.lucide) window.lucide.createIcons();
}

function hidePairModal() {
  els.pairModal?.classList.add("hidden");
  pairEditor.originalRef = "";
  pairEditor.originalCrops = null;
  pairEditor.createdImageId = "";
}

/** 「完成」：改动就地留下。 */
function commitPairEditor() {
  hidePairModal();
}

/** 关闭 / Esc / 点遮罩：回到打开弹窗前的样子。 */
function cancelPairEditor() {
  if (!pairModalIsOpen()) return;
  const current = pairRefText(pairEditor.leftId, pairEditor.rightId, pairEditor.ratio);
  if (pairEditor.originalRef && els.content.value.includes(current)) {
    els.content.value = els.content.value.replace(current, pairEditor.originalRef);
  }
  for (const [id, crop] of Object.entries(pairEditor.originalCrops || {})) {
    if (state.images[id]) state.images[id].crop = crop;
  }
  const created = pairEditor.createdImageId;
  hidePairModal();
  dropUnreferencedImage(created);
  updateImageList();
  requestRender();
}

/** 删掉其中一张，另一张退回普通单图。 */
function removePairImage(side) {
  const keepId = side === "left" ? pairEditor.rightId : pairEditor.leftId;
  const dropId = side === "left" ? pairEditor.leftId : pairEditor.rightId;
  if (!keepId || !dropId) return;
  const current = pairRefText(pairEditor.leftId, pairEditor.rightId, pairEditor.ratio);
  if (!els.content.value.includes(current)) {
    els.status.textContent = "这张拼图的引用已变化，请关闭后重新打开";
    return;
  }
  commitTextHistory();
  els.content.value = els.content.value.replace(current, `[[image:${keepId}]]`);
  commitTextHistory();
  hidePairModal();
  dropUnreferencedImage(dropId);
  updateImageList();
  requestRender();
  els.status.textContent = `已删除${side === "left" ? "左" : "右"}图，这里恢复成单张图片`;
}

function setPairRatio(ratio) {
  const next = normalizePairRatio(ratio);
  if (!writePairReference(pairEditor.leftId, pairEditor.rightId, next)) {
    pairEditor.ratio = next;
  }
  refreshPairEditor();
}

function swapPairImages() {
  writePairReference(pairEditor.rightId, pairEditor.leftId, pairEditor.ratio);
  refreshPairEditor();
}

// 点预览图片右侧的加号：选一张新图，替换源文本为 [[image:旧|新]] 拼图
async function addPairImageToHit(hit) {
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = "image/*";
  picker.addEventListener("change", async () => {
    const result = await addImageFiles(picker.files);
    const newId = result.ids[0];
    if (!newId) return;
    const value = els.content.value;
    const segment = value.slice(hit.sourceStart, hit.sourceEnd);
    let leftId = "";
    const replaced = segment.replace(
      /^(\s*)\[\[image:([\w-]+)\]\](\s*)$/,
      (whole, lead, id, tail) => {
        leftId = id;
        return `${lead}[[image:${id}|${newId}]]${tail}`;
      },
    );
    if (replaced === segment) {
      els.status.textContent = "这张图片的引用已变化，请重新选中后再拼图";
      return;
    }
    commitTextHistory();
    els.content.value = `${value.slice(0, hit.sourceStart)}${replaced}${value.slice(hit.sourceEnd)}`;
    commitTextHistory();
    updateImageList();
    requestRender();
    els.status.textContent = "已拼入第二张图；关闭弹窗可撤回，点「完成」才保留";
    openPairEditor(leftId, newId, DEFAULT_PAIR_RATIO, {
      originalRef: `[[image:${leftId}]]`,
      createdImageId: newId,
    });
  });
  picker.click();
}

function createImageEditLayer(canvas) {
  const layer = document.createElement("div");
  layer.className = "preview-image-edit-layer";

  for (const hit of canvas._imageHits || []) {
    const image = state.images[hit.imageId];
    const isLive = image?.kind === "live";
    const isTxt = image?.kind === "txt";
    const box = document.createElement("div");
    box.className = "preview-image-box";
    box.classList.toggle("is-live", isLive);
    box.classList.toggle("is-txt-card", isTxt);
    box.classList.toggle("is-selected", previewImageSelectionMatchesHit(hit));
    box.dataset.imageId = hit.imageId;
    box.dataset.baseWidth = String(hit.baseWidth || hit.width);
    box.dataset.maxWidth = String(hit.maxWidth || CARD_CONTENT_WIDTH);
    box.dataset.resizeMaxWidth = String(hit.resizeMaxWidth || hit.baseWidth || hit.width);
    box.dataset.sourceStart = String(hit.sourceStart);
    box.dataset.sourceEnd = String(hit.sourceEnd);
    box.tabIndex = 0;
    box.setAttribute("role", "button");
    box.setAttribute("aria-label", `选择${isLive ? "实况" : isTxt ? "TXT展示卡" : "图片"} ${image?.name || hit.imageId}`);
    box.setAttribute("aria-selected", previewImageSelectionMatchesHit(hit) ? "true" : "false");
    box.title = isLive || isTxt
      ? "点击选中后按 Backspace 删除；拖动可调整位置，右上角编辑，顶部调整对齐，右下角缩放"
      : "点击选中后按 Backspace 删除；拖动可调整位置，右上角裁剪，顶部调整对齐，右下角缩放";
    applyImageBoxStyle(box, hit);
    box.addEventListener("pointerdown", startPreviewImageMove);
    box.addEventListener("click", (event) => {
      selectPreviewImage({
        imageId: hit.imageId,
        sourceStart: hit.sourceStart,
        sourceEnd: hit.sourceEnd,
      });
      if (event.target === box) box.focus({ preventScroll: true });
    });
    box.addEventListener("focus", () => {
      selectPreviewImage({
        imageId: hit.imageId,
        sourceStart: hit.sourceStart,
        sourceEnd: hit.sourceEnd,
      });
    });

    if (isLive) {
      mountLivePreviewElementsIntoContainer(box, image, hit.imageId, "preview-live-cell-well", "preview-live-video");
      const badge = document.createElement("span");
      badge.className = "preview-live-badge";
      badge.innerHTML = '<i data-lucide="aperture"></i>LIVE';
      box.append(badge);
    } else if (isTxt) {
      const badge = document.createElement("span");
      badge.className = "preview-txt-badge";
      badge.innerHTML = '<i data-lucide="file-text"></i>TXT 展示卡';
      box.append(badge);
    }

    const alignBar = document.createElement("div");
    alignBar.className = "preview-image-align";
    [
      ["left", "align-start-horizontal", "左对齐"],
      ["center", "align-center-horizontal", "居中"],
      ["right", "align-end-horizontal", "右对齐"],
    ].forEach(([align, icon, label]) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.align = align;
      button.title = label;
      button.setAttribute("aria-label", label);
      button.innerHTML = `<i data-lucide="${icon}"></i>`;
      button.addEventListener("click", setPreviewImageAlign);
      alignBar.append(button);
    });

    const cropButton = document.createElement("button");
    cropButton.type = "button";
    cropButton.className = "preview-image-crop";
    cropButton.title = isLive ? "编辑当前实况" : isTxt ? "编辑 TXT 展示卡" : "裁剪当前图片";
    cropButton.setAttribute("aria-label", isLive ? "编辑当前实况" : isTxt ? "编辑 TXT 展示卡" : "裁剪当前图片");
    cropButton.innerHTML = `<i data-lucide="${isLive ? "aperture" : isTxt ? "file-text" : "crop"}"></i>`;
    cropButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (isLive) {
        openLivePhotoEditor(hit.imageId);
      } else if (isTxt) {
        openTxtCardEditor(hit.imageId);
      } else {
        openCropper("image", hit.imageId);
      }
    });

    const resize = document.createElement("span");
    resize.className = "preview-image-resize";
    resize.dataset.action = "resize";
    resize.addEventListener("pointerdown", startPreviewImageResize);

    box.append(alignBar, cropButton, resize);

    // 单图（内部 [[image:id]] 语法）右侧提供加号：再选一张拼在右边
    if (!isLive && !isTxt && imageHitIsPairable(hit)) {
      const pairButton = document.createElement("button");
      pairButton.type = "button";
      pairButton.className = "preview-image-pair";
      pairButton.title = "再拼一张图在右边";
      pairButton.setAttribute("aria-label", "再拼一张图在右边");
      pairButton.innerHTML = '<i data-lucide="plus"></i>';
      pairButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        void addPairImageToHit(hit);
      });
      box.append(pairButton);
    }
    layer.append(box);
  }

  // 拼图块：点击打开拼图调整弹窗（比例、互换、分别裁剪）
  for (const item of canvas._page?.items || []) {
    if (item.type !== "imagePair" || item.cells.length < 2) continue;
    const box = document.createElement("div");
    box.className = "preview-image-box preview-pair-box";
    box.tabIndex = 0;
    box.setAttribute("role", "button");
    box.setAttribute("aria-label", "调整拼图");
    box.title = "点击调整拼图比例、互换或分别裁剪";
    applyImageBoxStyle(box, item);
    const badge = document.createElement("span");
    badge.className = "preview-pair-badge";
    badge.innerHTML = '<i data-lucide="layout-grid"></i>调整拼图';
    box.append(badge);
    const openFromItem = () => {
      const segment = els.content.value.slice(item.sourceStart, item.sourceEnd);
      const parsed = resolveInternalImagePairBlock(segment.trim());
      if (parsed) {
        openPairEditor(parsed.ids[0], parsed.ids[1], parsed.ratio, { originalRef: segment.trim() });
      }
    };
    box.addEventListener("click", openFromItem);
    box.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openFromItem();
      }
    });
    layer.append(box);
  }

  return layer;
}

function previewImageSelectionMatchesHit(hit) {
  if (!previewImageSelection || String(previewImageSelection.imageId) !== String(hit?.imageId || "")) return false;
  if (!Number.isFinite(previewImageSelection.sourceStart) || !Number.isFinite(hit?.sourceStart)) return true;
  return previewImageSelection.sourceStart === hit.sourceStart
    && previewImageSelection.sourceEnd === hit.sourceEnd;
}

function selectPreviewImage(selection) {
  if (!selection?.imageId || !state.images[selection.imageId]) return;
  previewImageSelection = {
    imageId: String(selection.imageId),
    sourceStart: Number(selection.sourceStart),
    sourceEnd: Number(selection.sourceEnd),
  };
  document.querySelectorAll(".preview-image-box").forEach((box) => {
    const selected = previewImageSelectionMatchesHit({
      imageId: box.dataset.imageId,
      sourceStart: Number(box.dataset.sourceStart),
      sourceEnd: Number(box.dataset.sourceEnd),
    });
    box.classList.toggle("is-selected", selected);
    box.setAttribute("aria-selected", selected ? "true" : "false");
  });
}

function clearPreviewImageSelection() {
  previewImageSelection = null;
  document.querySelectorAll(".preview-image-box.is-selected").forEach((box) => {
    box.classList.remove("is-selected");
    box.setAttribute("aria-selected", "false");
  });
}

function isEditablePreviewDeleteTarget(target) {
  const element = target instanceof Element ? target : null;
  if (!element) return false;
  return Boolean(element.closest("input, textarea, select, [contenteditable='true']"));
}

function selectedPreviewImageHit(content) {
  if (!previewImageSelection) return null;
  const imageId = String(previewImageSelection.imageId || "");
  const tag = `[[image:${imageId}]]`;
  if (!tag || !content.includes(tag)) return null;
  const expectedStart = Number(previewImageSelection.sourceStart);
  const expectedEnd = Number(previewImageSelection.sourceEnd);
  if (Number.isFinite(expectedStart) && Number.isFinite(expectedEnd) && content.slice(expectedStart, expectedEnd) === tag) {
    return { imageId, sourceStart: expectedStart, sourceEnd: expectedEnd };
  }
  const candidates = Array.from(content.matchAll(new RegExp(`\\[\\[image:${escapeRegExp(imageId)}\\]\\]`, "g")), (match) => match.index);
  const fallbackStart = candidates.sort((a, b) => Number.isFinite(expectedStart)
    ? Math.abs(a - expectedStart) - Math.abs(b - expectedStart)
    : a - b)[0];
  return !Number.isFinite(fallbackStart)
    ? null
    : { imageId, sourceStart: fallbackStart, sourceEnd: fallbackStart + tag.length };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function cleanUpDeletedImageAsset(imageId, image) {
  if (image?.kind !== "live") return;
  const key = String(image.videoKey || imageId);
  const prewarm = livePhotoPrewarmState.jobs.get(imageId);
  if (prewarm) {
    prewarm.stale = true;
    livePhotoPrewarmState.jobs.delete(imageId);
    void cancelStaleLivePhotoPrewarm(prewarm).catch(() => undefined);
  }
  const cached = liveMediaFiles.get(key);
  if (cached?.url) URL.revokeObjectURL(cached.url);
  liveMediaFiles.delete(key);
  try {
    await deleteLiveMediaBlob(key);
  } catch {
    // The image has already been removed from the document; cache cleanup can retry later.
  }
}

async function deleteSelectedPreviewImage() {
  if (isBuiltInProjectId(state.currentProjectId)) {
    els.status.textContent = "内置说明书不可修改，请先点击左上角“+”新建内容";
    return;
  }
  const content = String(els.content.value || "");
  const selected = selectedPreviewImageHit(content);
  if (!selected) {
    clearPreviewImageSelection();
    return;
  }

  const removal = imageRemovalRange(content, selected.sourceStart, selected.sourceEnd);
  const image = state.images[selected.imageId];
  commitTextHistory();
  els.content.value = `${content.slice(0, removal.start)}${content.slice(removal.end)}`;
  const stillReferenced = els.content.value.includes(`[[image:${selected.imageId}]]`);
  if (!stillReferenced) delete state.images[selected.imageId];
  clearPreviewImageSelection();
  updateImageList();
  saveState();
  commitTextHistory();
  await render();
  if (!stillReferenced) void cleanUpDeletedImageAsset(selected.imageId, image);
  els.status.textContent = `已删除${image?.kind === "live" ? "实况" : "图片"}${image?.name ? `：${image.name}` : ""}`;
}

function handlePreviewImageDeleteKey(event) {
  if (event.isComposing || !["Backspace", "Delete"].includes(event.key)) return;
  if (isEditablePreviewDeleteTarget(event.target)) return;
  const activeElement = document.activeElement;
  const activeBox = activeElement?.closest?.(".preview-image-box");
  const targetBox = event.target?.closest?.(".preview-image-box");
  if (!previewImageSelection || (!activeBox && !targetBox)) return;
  if (activeElement?.matches?.("button, input, textarea, select")) return;
  if (isBuiltInProjectId(state.currentProjectId)) {
    event.preventDefault();
    els.status.textContent = "内置说明书不可修改，请先点击左上角“+”新建内容";
    return;
  }
  event.preventDefault();
  void deleteSelectedPreviewImage();
}

function attachPreviewImageDropHandlers(frame) {
  const indicator = document.createElement("div");
  indicator.className = "preview-image-drop-line";
  indicator.hidden = true;
  frame.append(indicator);
}

function startPreviewImageMove(event) {
  const box = event.currentTarget;
  selectPreviewImage({
    imageId: box.dataset.imageId,
    sourceStart: Number(box.dataset.sourceStart),
    sourceEnd: Number(box.dataset.sourceEnd),
  });
  if (event.button !== 0 || event.target.closest("button, .preview-image-resize")) return;
  box.focus({ preventScroll: true });
  const sourceStart = Number(box.dataset.sourceStart);
  const sourceEnd = Number(box.dataset.sourceEnd);
  if (!Number.isFinite(sourceStart) || !Number.isFinite(sourceEnd)) return;
  event.preventDefault();
  event.stopPropagation();
  const boxRect = box.getBoundingClientRect();
  previewImageDrag = {
    imageId: box.dataset.imageId,
    sourceStart,
    sourceEnd,
    box,
    pointerId: event.pointerId,
    dropFrame: null,
    startClientX: event.clientX,
    startClientY: event.clientY,
    lastClientY: event.clientY,
    grabOffsetY: event.clientY - boxRect.top,
    boxHeight: boxRect.height,
    direction: 0,
    active: false,
  };
  box.setPointerCapture?.(event.pointerId);
  document.addEventListener("pointermove", movePreviewImagePointer);
  document.addEventListener("pointerup", stopPreviewImagePointer, { once: true });
  document.addEventListener("pointercancel", stopPreviewImagePointer, { once: true });
}

function movePreviewImagePointer(event) {
  if (!previewImageDrag) return;
  event.preventDefault();
  const dx = event.clientX - previewImageDrag.startClientX;
  const dy = event.clientY - previewImageDrag.startClientY;
  if (!previewImageDrag.active && Math.hypot(dx, dy) < 5) return;
  previewImageDrag.active = true;
  previewImageDrag.totalDeltaY = dy;
  previewImageDrag.direction = event.clientY > previewImageDrag.lastClientY + 1
    ? 1
    : event.clientY < previewImageDrag.lastClientY - 1
      ? -1
      : previewImageDrag.direction || (dy >= 0 ? 1 : -1);
  previewImageDrag.lastClientY = event.clientY;
  previewImageDrag.box.classList.add("is-dragging");
  previewImageDrag.box.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
  autoScrollPreviewDuringImageDrag(event.clientY);

  const frame = previewFrameAtPoint(event.clientX, event.clientY);
  if (!frame) {
    if (previewImageDrag.dropFrame) clearPreviewImageDropFrame(previewImageDrag.dropFrame);
    previewImageDrag.dropFrame = null;
    return;
  }
  if (previewImageDrag.dropFrame && previewImageDrag.dropFrame !== frame) {
    clearPreviewImageDropFrame(previewImageDrag.dropFrame);
  }
  previewImageDrag.dropFrame = frame;
  const canvas = frame.querySelector("canvas");
  setPreviewImageDropTarget(frame, canvas, event.clientY, previewImageDrag.direction);
}

function stopPreviewImagePointer(event) {
  document.removeEventListener("pointermove", movePreviewImagePointer);
  document.removeEventListener("pointerup", stopPreviewImagePointer);
  document.removeEventListener("pointercancel", stopPreviewImagePointer);
  if (!previewImageDrag) return;
  const frame = previewImageDrag.dropFrame;
  const drag = previewImageDrag;
  drag.box?.releasePointerCapture?.(drag.pointerId);
  let moved = false;
  if (drag.active && frame?._imageDropTarget) {
    moved = movePreviewImageMarkdown(drag.imageId, drag.sourceStart, drag.sourceEnd, frame._imageDropTarget);
  }
  stopPreviewImageDrag();
  if (drag.active && !moved) els.status.textContent = "图片位置没有变化，拖过蓝色落点线后松手即可移动";
  event?.preventDefault();
}

function stopPreviewImageDrag() {
  if (previewImageDrag?.box) {
    previewImageDrag.box.classList.remove("is-dragging");
    previewImageDrag.box.style.removeProperty("transform");
  }
  previewImageDrag = null;
  document.querySelectorAll(".page-frame.is-image-drop-target").forEach(clearPreviewImageDropFrame);
}

function previewFrameAtPoint(clientX, clientY) {
  const direct = document.elementFromPoint(clientX, clientY)?.closest(".page-frame");
  if (direct) return direct;
  let closest = null;
  let closestDistance = Number.POSITIVE_INFINITY;
  for (const frame of document.querySelectorAll(".page-frame")) {
    const rect = frame.getBoundingClientRect();
    const dx = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
    const dy = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
    if (dx > 36 || dy > 44) continue;
    const distance = Math.hypot(dx, dy);
    if (distance < closestDistance) {
      closest = frame;
      closestDistance = distance;
    }
  }
  return closest;
}

function autoScrollPreviewDuringImageDrag(clientY) {
  const panel = document.querySelector(document.body.dataset.creationMode === "immersive" ? ".preview-native-surface" : ".preview-body");
  if (!panel || panel.scrollHeight <= panel.clientHeight) return;
  const rect = panel.getBoundingClientRect();
  const edge = 64;
  if (clientY < rect.top + edge) panel.scrollTop -= Math.ceil((rect.top + edge - clientY) / 3);
  if (clientY > rect.bottom - edge) panel.scrollTop += Math.ceil((clientY - (rect.bottom - edge)) / 3);
}

function clearPreviewImageDropFrame(frame) {
  frame.classList.remove("is-image-drop-target");
  frame._imageDropTarget = null;
  const indicator = frame.querySelector(".preview-image-drop-line");
  if (indicator) indicator.hidden = true;
}

function setPreviewImageDropTarget(frame, canvas, clientY, direction = 0) {
  if (!previewImageDrag || !canvas) return;
  const rect = frame.getBoundingClientRect();
  const leadingEdgeOffset = direction > 0
    ? previewImageDrag.boxHeight - previewImageDrag.grabOffsetY
    : direction < 0
      ? -previewImageDrag.grabOffsetY
      : 0;
  const probeClientY = clientY + leadingEdgeOffset * 0.4;
  const logicalY = clamp(((probeClientY - rect.top) / rect.height) * CANVAS_HEIGHT, 0, CANVAS_HEIGHT);
  const rawTargets = (canvas._imageDropTargets || []).filter((target) => {
    return target.sourceEnd <= previewImageDrag.sourceStart || target.sourceStart >= previewImageDrag.sourceEnd;
  });
  const targets = rawTargets;
  let dropTarget = null;
  const shortDirectionalMove = direction && Math.abs(previewImageDrag.totalDeltaY || 0) <= 96;
  if (shortDirectionalMove) {
    const adjacent = direction > 0
      ? targets
          .filter((target) => target.sourceStart >= previewImageDrag.sourceEnd)
          .sort((a, b) => a.sourceStart - b.sourceStart)[0]
      : targets
          .filter((target) => target.sourceEnd <= previewImageDrag.sourceStart)
          .sort((a, b) => b.sourceEnd - a.sourceEnd)[0];
    if (adjacent) {
      dropTarget = {
        ...adjacent,
        after: direction > 0,
        indicatorY: direction > 0 ? adjacent.y + adjacent.height : adjacent.y,
      };
    }
  }
  for (const target of dropTarget ? [] : targets) {
    if (logicalY < target.y + target.height / 2) {
      dropTarget = { ...target, after: false, indicatorY: target.y };
      break;
    }
  }
  if (!dropTarget && targets.length) {
    const target = targets[targets.length - 1];
    dropTarget = { ...target, after: true, indicatorY: target.y + target.height };
  }
  if (!dropTarget) {
    const bounds = canvas._page?.bounds || { top: CARD_SIDE_PADDING, bottom: CANVAS_HEIGHT - 62 };
    dropTarget = {
      sourceStart: els.content.value.length,
      sourceEnd: els.content.value.length,
      after: true,
      indicatorY: bounds.bottom,
    };
  }
  frame._imageDropTarget = dropTarget;
  frame.classList.add("is-image-drop-target");
  const indicator = frame.querySelector(".preview-image-drop-line");
  indicator.hidden = false;
  indicator.style.top = `${(clamp(dropTarget.indicatorY, 0, CANVAS_HEIGHT) / CANVAS_HEIGHT) * 100}%`;
}

function markdownLineStart(content, index) {
  if (index <= 0) return 0;
  return content.lastIndexOf("\n", index - 1) + 1;
}

function markdownLineEnd(content, index) {
  const newline = content.indexOf("\n", clamp(index, 0, content.length));
  return newline === -1 ? content.length : newline + 1;
}

function imageRemovalRange(content, sourceStart, sourceEnd) {
  const lineStart = markdownLineStart(content, sourceStart);
  const lineEnd = markdownLineEnd(content, sourceEnd);
  const line = content.slice(lineStart, lineEnd).replace(/\n$/, "");
  if (isMarkdownImageBlock(line.trim())) {
    let end = lineEnd;
    if (end < content.length) {
      const followingLineEnd = markdownLineEnd(content, end);
      if (!content.slice(end, followingLineEnd).trim()) end = followingLineEnd;
    }
    return { start: lineStart, end };
  }
  return {
    start: clamp(sourceStart, 0, content.length),
    end: clamp(sourceEnd, sourceStart, content.length),
  };
}

function movePreviewImageMarkdown(imageId, sourceStart, sourceEnd, target) {
  const content = els.content.value;
  const removal = imageRemovalRange(content, sourceStart, sourceEnd);
  const moveStart = removal.start;
  const moveEnd = removal.end;
  const lineLevelTarget = target.targetKind === "text-line";
  const targetIndex = lineLevelTarget
    ? (target.after ? target.sourceEnd : target.sourceStart)
    : target.after
      ? markdownLineEnd(content, target.sourceEnd)
      : markdownLineStart(content, target.sourceStart);
  if (targetIndex >= moveStart && targetIndex <= moveEnd) return false;

  commitTextHistory();
  let chunk = `[[image:${imageId}]]`;
  const withoutSource = `${content.slice(0, moveStart)}${content.slice(moveEnd)}`;
  let insertionIndex = targetIndex > moveEnd ? targetIndex - (moveEnd - moveStart) : targetIndex;
  insertionIndex = clamp(insertionIndex, 0, withoutSource.length);
  if (!lineLevelTarget) {
    if (insertionIndex > 0 && withoutSource[insertionIndex - 1] !== "\n") chunk = `\n${chunk}`;
    if (insertionIndex < withoutSource.length && withoutSource[insertionIndex] !== "\n") chunk = `${chunk}\n`;
    if (!chunk.endsWith("\n")) chunk = `${chunk}\n`;
  }
  els.content.value = `${withoutSource.slice(0, insertionIndex)}${chunk}${withoutSource.slice(insertionIndex)}`;
  const movedTag = `[[image:${imageId}]]`;
  const movedSourceStart = els.content.value.indexOf(movedTag, Math.max(0, insertionIndex - 1));
  previewImageSelection = {
    imageId: String(imageId),
    sourceStart: movedSourceStart,
    sourceEnd: movedSourceStart === -1 ? -1 : movedSourceStart + movedTag.length,
  };
  els.content.focus({ preventScroll: true });
  els.content.setSelectionRange(insertionIndex, insertionIndex + chunk.length);
  scrollTextareaToRange(insertionIndex);
  commitTextHistory();
  updateImageList();
  requestRender();
  window.setTimeout(() => {
    els.status.textContent = "图片已移动，左侧 Markdown 顺序已同步";
  }, 320);
  return true;
}

function applyImageBoxStyle(box, hit) {
  box.style.left = `${(hit.x / CANVAS_WIDTH) * 100}%`;
  box.style.top = `${(hit.y / CANVAS_HEIGHT) * 100}%`;
  box.style.width = `${(hit.width / CANVAS_WIDTH) * 100}%`;
  box.style.height = `${(hit.height / CANVAS_HEIGHT) * 100}%`;
}

function scrollTextareaToRange(index) {
  const before = els.content.value.slice(0, index);
  const lineIndex = before.split("\n").length - 1;
  const lineHeight = Number.parseFloat(getComputedStyle(els.content).lineHeight) || 28;
  const targetTop = Math.max(0, lineIndex * lineHeight - els.content.clientHeight / 2);
  els.content.scrollTop = targetTop;
}

function setPreviewImageAlign(event) {
  event.preventDefault();
  event.stopPropagation();
  const align = event.currentTarget.dataset.align;
  const box = event.currentTarget.closest(".preview-image-box");
  const imageId = box?.dataset.imageId;
  if (!imageId || !state.images[imageId] || !["left", "center", "right"].includes(align)) return;

  state.images[imageId].layout = {
    ...normalizeImageLayout(state.images[imageId].layout),
    align,
  };
  saveState();
  render();
  els.status.textContent = align === "left" ? "图片已左对齐" : align === "right" ? "图片已右对齐" : "图片已居中";
}

function startPreviewImageResize(event) {
  const box = event.currentTarget.closest(".preview-image-box");
  const frame = box?.closest(".page-frame");
  const imageId = box?.dataset.imageId;
  if (!box || !frame || !imageId || !state.images[imageId]) return;

  event.preventDefault();
  event.stopPropagation();
  const frameRect = frame.getBoundingClientRect();
  imageEditDrag = {
    imageId,
    box,
    startX: event.clientX,
    startY: event.clientY,
    startLayout: normalizeImageLayout(state.images[imageId].layout),
    startBox: {
      x: (Number.parseFloat(box.style.left) / 100) * CANVAS_WIDTH,
      y: (Number.parseFloat(box.style.top) / 100) * CANVAS_HEIGHT,
      width: (Number.parseFloat(box.style.width) / 100) * CANVAS_WIDTH,
      height: (Number.parseFloat(box.style.height) / 100) * CANVAS_HEIGHT,
      baseWidth: Number(box.dataset.baseWidth) || (Number.parseFloat(box.style.width) / 100) * CANVAS_WIDTH,
      maxWidth: Number(box.dataset.maxWidth) || CARD_CONTENT_WIDTH,
      resizeMaxWidth: Number(box.dataset.resizeMaxWidth) || Number(box.dataset.baseWidth) || (Number.parseFloat(box.style.width) / 100) * CANVAS_WIDTH,
    },
    canvasScaleX: CANVAS_WIDTH / frameRect.width,
    canvasScaleY: CANVAS_HEIGHT / frameRect.height,
  };
  box.classList.add("is-resizing");
  box.setPointerCapture?.(event.pointerId);
  document.addEventListener("pointermove", movePreviewImageResize);
  document.addEventListener("pointerup", stopPreviewImageResize, { once: true });
}

function movePreviewImageResize(event) {
  if (!imageEditDrag) return;
  event.preventDefault();
  const dx = (event.clientX - imageEditDrag.startX) * imageEditDrag.canvasScaleX;
  const dy = (event.clientY - imageEditDrag.startY) * imageEditDrag.canvasScaleY;
  const nextLayout = resizeImageLayout(imageEditDrag.startLayout, imageEditDrag.startBox, dx, dy);
  state.images[imageEditDrag.imageId].layout = nextLayout;

  const nextWidth = imageEditDrag.startBox.baseWidth * nextLayout.widthScale;
  const nextHeight = nextWidth * (imageEditDrag.startBox.height / imageEditDrag.startBox.width);
  const maxOffset = Math.max(0, imageEditDrag.startBox.maxWidth - nextWidth);
  const nextX = nextLayout.align === "left" ? CARD_SIDE_PADDING : nextLayout.align === "right" ? CARD_SIDE_PADDING + maxOffset : CARD_SIDE_PADDING + maxOffset / 2;
  applyImageBoxStyle(imageEditDrag.box, {
    x: nextX,
    y: imageEditDrag.startBox.y,
    width: nextWidth,
    height: nextHeight,
  });
}

function stopPreviewImageResize() {
  if (!imageEditDrag) return;
  document.removeEventListener("pointermove", movePreviewImageResize);
  const imageId = imageEditDrag.imageId;
  imageEditDrag.box.classList.remove("is-resizing");
  imageEditDrag = null;
  saveState();
  render();
  els.status.textContent = `已调整图片 ${state.images[imageId]?.name || imageId}`;
}

function resizeImageLayout(startLayout, startBox, dx, dy) {
  const heightDrivenDelta = dy * (startBox.width / Math.max(1, startBox.height));
  const deltaWidth = Math.abs(dx) >= Math.abs(heightDrivenDelta) ? dx : heightDrivenDelta;
  const nextWidth = clamp(startBox.width + deltaWidth, startBox.resizeMaxWidth * 0.25, startBox.resizeMaxWidth);
  return {
    ...startLayout,
    widthScale: nextWidth / startBox.baseWidth,
    widthPercent: null,
    fixedWidth: null,
    fixedHeight: null,
  };
}

function liveImageHitsForCanvas(canvas) {
  return (canvas?._imageHits || []).filter((hit) => state.images[hit.imageId]?.kind === "live");
}

function createLiveWellMaskBlob(width, height, radius = 16) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  context.fillStyle = "#000";
  context.fillRect(0, 0, width, height);
  context.fillStyle = "#fff";
  roundedRect(context, 0, 0, width, height, Math.min(radius, width / 2, height / 2));
  context.fill();
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function exportProgressElements(scope = "main") {
  if (scope === "handoff") {
    return {
      root: els.livePhotoHandoffProgress,
      title: els.livePhotoHandoffProgressTitle,
      detail: els.livePhotoHandoffProgressDetail,
      percent: els.livePhotoHandoffProgressPercent,
      meta: els.livePhotoHandoffProgressMeta,
      bar: els.livePhotoHandoffProgressBar,
      fill: els.livePhotoHandoffProgressFill,
    };
  }
  return {
    root: els.exportProgress,
    title: els.exportProgressTitle,
    detail: els.exportProgressDetail,
    percent: els.exportProgressPercent,
    meta: els.exportProgressMeta,
    bar: els.exportProgressBar,
    fill: els.exportProgressFill,
  };
}

function livePhotoHandoffDeviceText() {
  const userAgent = navigator.userAgent || "";
  const platform = /Mac/i.test(navigator.platform || userAgent) ? "Mac" : "当前设备";
  const browser = /Safari/i.test(userAgent) && !/(Chrome|Chromium|Edg)/i.test(userAgent)
    ? "Safari"
    : /Edg/i.test(userAgent)
      ? "Edge"
      : /(Chrome|Chromium)/i.test(userAgent)
        ? "Chrome"
        : "浏览器";
  return `已检测：${platform} · ${browser}`;
}

function livePhotoHandoffItemCopy(item) {
  const page = String(item.pageIndex + 1).padStart(2, "0");
  return item.type === "live"
    ? { page, label: "原生 Live Photo", extension: ".pvt", icon: "aperture" }
    : { page, label: "高清图片", extension: "PNG", icon: "image" };
}

function renderLivePhotoHandoffFiles() {
  if (!els.livePhotoHandoffFiles) return;
  const liveCount = livePhotoHandoffState.items.filter((item) => item.type === "live").length;
  const staticCount = livePhotoHandoffState.items.length - liveCount;
  if (livePhotoHandoffState.onlineFallback) {
    els.livePhotoHandoffFiles.innerHTML = `
      <div class="live-photo-package-card is-static-fallback">
        <div class="live-photo-package-lead">
          <span class="live-photo-package-icon"><i data-lucide="image" aria-hidden="true"></i></span>
          <span><strong>普通图片 .png</strong><small>当前在线站点只能导出静态图片，不能生成完整实况照片包。</small></span>
          <em>${livePhotoHandoffState.items.length} 张</em>
        </div>
      </div>
      <div class="live-photo-package-helper is-warning">
        <i data-lucide="info" aria-hidden="true"></i>
        <span><strong>为什么不是实况？</strong><small>在线站点还没有接入云端视频处理服务。这里下载的文件不会带“实况”标识。</small></span>
      </div>
    `;
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  // 用户要的是「我会拿到什么、接下来干什么」，不是 .pvt 里有哪几个文件。
  // 实现细节（JPG / MOV / 识别信息）一律不出现在界面上。
  const steps = `
    <ol class="live-photo-package-steps">
      <li><span>1</span>解压下载的 ZIP</li>
      <li><span>2</span>隔空投送给 iPhone</li>
      <li><span>3</span>在相册里长按播放</li>
    </ol>`;

  if (!livePhotoHandoffState.isBatch) {
    const single = livePhotoHandoffState.liveResults[0];
    const platform = single?.duration
      ? `${single.duration} 秒${Number(single.speed) > 1 ? ` · ${single.speed}× 倍速` : ""}`
      : "";
    els.livePhotoHandoffFiles.innerHTML = `
      <div class="live-photo-package-card">
        <div class="live-photo-package-row">
          <i data-lucide="aperture" aria-hidden="true"></i>
          <span><strong>实况照片</strong>${platform ? `<small>${platform}</small>` : ""}</span>
        </div>
      </div>
      ${steps}
    `;
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  const rows = [];
  if (liveCount) {
    rows.push(`<div class="live-photo-package-row">
      <i data-lucide="aperture" aria-hidden="true"></i>
      <span><strong>实况照片</strong></span>
      <em>${liveCount} 张</em>
    </div>`);
  }
  if (staticCount) {
    rows.push(`<div class="live-photo-package-row">
      <i data-lucide="image" aria-hidden="true"></i>
      <span><strong>高清图片</strong></span>
      <em>${staticCount} 张</em>
    </div>`);
  }
  els.livePhotoHandoffFiles.innerHTML = `
    <div class="live-photo-package-card">${rows.join("")}</div>
    ${liveCount ? steps : ""}
  `;
  if (window.lucide) window.lucide.createIcons();
}

function updateLivePhotoHandoffProgressSteps(activePageIndex = -1, completedPageIndexes = []) {
  if (!els.livePhotoHandoffProgressSteps) return;
  const completed = new Set(completedPageIndexes.map(Number));
  els.livePhotoHandoffProgressSteps.innerHTML = "";
  for (const item of livePhotoHandoffState.items) {
    const isComplete = completed.has(item.pageIndex);
    const isActive = item.pageIndex === activePageIndex && !isComplete;
    const copy = livePhotoHandoffItemCopy(item);
    const step = document.createElement("div");
    step.className = `handoff-progress-step${isComplete ? " is-complete" : isActive ? " is-active" : ""}`;
    step.innerHTML = `
      <span>${item.type === "live" ? "实况" : "图片"} ${copy.page}</span>
      <strong><i data-lucide="${isComplete ? "check" : isActive ? "loader-circle" : "clock-3"}" aria-hidden="true"></i>${isComplete ? "已完成" : isActive ? "处理中" : "等待中"}</strong>
    `;
    els.livePhotoHandoffProgressSteps.append(step);
  }
  if (window.lucide) window.lucide.createIcons();
}

function syncExportBusyState() {
  const mainBusy = exportProgressState.main.active;
  const handoffBusy = exportProgressState.handoff.active;
  const guideLocked = isBuiltInProjectId(state.currentProjectId);
  document.body.classList.toggle("export-busy", mainBusy || handoffBusy);
  [els.downloadZip, els.downloadArticle, els.portableExport].filter(Boolean).forEach((button) => {
    button.disabled = mainBusy || guideLocked;
    button.setAttribute("aria-disabled", button.disabled ? "true" : "false");
    button.title = guideLocked ? GUIDE_DOWNLOAD_MESSAGE : "";
  });
  document.querySelectorAll("[data-page-export]").forEach((button) => {
    if (!button.dataset.enabledTitle) button.dataset.enabledTitle = button.title || "下载当前页面";
    button.disabled = mainBusy || guideLocked;
    button.setAttribute("aria-disabled", button.disabled ? "true" : "false");
    button.title = guideLocked ? GUIDE_DOWNLOAD_MESSAGE : button.dataset.enabledTitle;
  });
  if (els.livePhotoHandoffClose) {
    els.livePhotoHandoffClose.disabled = handoffBusy;
    els.livePhotoHandoffClose.setAttribute("aria-disabled", handoffBusy ? "true" : "false");
  }
}

function exportElapsedSeconds(scope) {
  const startedAt = exportProgressState[scope]?.startedAt || Date.now();
  return Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
}

function refreshExportProgressMeta(scope) {
  const stateForScope = exportProgressState[scope];
  const elements = exportProgressElements(scope);
  if (!stateForScope.active || !elements.meta) return;
  const count = Number.isFinite(stateForScope.current) && Number.isFinite(stateForScope.total)
    ? `${stateForScope.current}/${stateForScope.total} · `
    : "";
  elements.meta.textContent = `${count}已用时 ${exportElapsedSeconds(scope)} 秒`;
}

function setExportProgressValue(scope, value) {
  const stateForScope = exportProgressState[scope];
  const elements = exportProgressElements(scope);
  if (!stateForScope || !elements.root) return;
  stateForScope.value = clamp(Math.round(finiteNumber(value, stateForScope.value || 0)), 0, 100);
  elements.percent.textContent = `${stateForScope.value}%`;
  elements.fill.style.width = `${stateForScope.value}%`;
  elements.bar.setAttribute("aria-valuemin", "0");
  elements.bar.setAttribute("aria-valuemax", "100");
  elements.bar.setAttribute("aria-valuenow", String(stateForScope.value));
  elements.bar.setAttribute("aria-valuetext", `已完成 ${stateForScope.value}%`);
}

function beginExportProgress(scope, options = {}) {
  const stateForScope = exportProgressState[scope];
  const elements = exportProgressElements(scope);
  if (!stateForScope || !elements.root || stateForScope.active) return false;
  window.clearTimeout(stateForScope.hideTimer);
  window.clearInterval(stateForScope.timer);
  stateForScope.active = true;
  stateForScope.startedAt = Date.now();
  stateForScope.current = Number.isFinite(options.current) ? options.current : null;
  stateForScope.total = Number.isFinite(options.total) ? options.total : null;
  stateForScope.value = 0;
  elements.root.hidden = false;
  elements.root.className = `export-progress${scope === "handoff" ? " export-progress-compact" : ""}`;
  elements.root.querySelector(".export-progress-icon").innerHTML = '<i data-lucide="loader-circle"></i>';
  elements.title.textContent = options.title || "正在准备导出";
  elements.detail.textContent = options.detail || "系统正在处理，请不要关闭页面。";
  setExportProgressValue(scope, Number.isFinite(options.value) ? options.value : 5);
  if (scope === "handoff") {
    updateLivePhotoHandoffProgressSteps(
      Number.isFinite(options.activePageIndex) ? options.activePageIndex : livePhotoHandoffState.items[0]?.pageIndex ?? -1,
      options.completedPageIndexes || [],
    );
  }
  refreshExportProgressMeta(scope);
  stateForScope.timer = window.setInterval(() => refreshExportProgressMeta(scope), 1000);
  syncExportBusyState();
  if (window.lucide) window.lucide.createIcons();
  return true;
}

function updateExportProgress(scope, options = {}) {
  const stateForScope = exportProgressState[scope];
  const elements = exportProgressElements(scope);
  if (!stateForScope?.active || !elements.root) return;
  if (options.title) elements.title.textContent = options.title;
  if (options.detail) elements.detail.textContent = options.detail;
  if (Number.isFinite(options.current)) stateForScope.current = options.current;
  if (Number.isFinite(options.total)) stateForScope.total = options.total;

  const hasCount = Number.isFinite(stateForScope.current) && Number.isFinite(stateForScope.total) && stateForScope.total > 0;
  const hasValue = Number.isFinite(options.value);
  const nextValue = hasValue
    ? options.value
    : hasCount
      ? (stateForScope.current / stateForScope.total) * 100
      : stateForScope.value;
  setExportProgressValue(scope, Math.max(stateForScope.value, nextValue));
  refreshExportProgressMeta(scope);
}

function finishExportProgress(scope, options = {}) {
  const stateForScope = exportProgressState[scope];
  const elements = exportProgressElements(scope);
  if (!stateForScope || !elements.root) return;
  const cancelled = options.cancelled === true;
  const success = !cancelled && options.success !== false;
  const elapsed = exportElapsedSeconds(scope);
  stateForScope.active = false;
  window.clearInterval(stateForScope.timer);
  stateForScope.timer = 0;
  elements.root.classList.remove("is-success", "is-error", "is-cancelled");
  elements.root.classList.add(cancelled ? "is-cancelled" : success ? "is-success" : "is-error");
  elements.root.querySelector(".export-progress-icon").innerHTML = `<i data-lucide="${cancelled ? "x" : success ? "check" : "circle-alert"}"></i>`;
  elements.title.textContent = options.title || (cancelled ? "已取消下载" : success ? "导出处理完成" : "导出没有完成");
  elements.detail.textContent = options.detail || (cancelled ? "没有写入或下载任何文件。" : success ? "文件已经准备好。" : "请根据提示处理后重试。");
  setExportProgressValue(scope, success ? 100 : cancelled ? 0 : stateForScope.value);
  elements.meta.textContent = `${cancelled ? "已取消" : success ? "完成" : "已停止"} · 用时 ${elapsed} 秒`;
  elements.bar.setAttribute("aria-valuetext", elements.detail.textContent);
  syncExportBusyState();
  if (window.lucide) window.lucide.createIcons();
  // 成功即收起——下载已经完成，不需要用户再看一段停留的完成态
  const delay = Number.isFinite(options.hideAfter) ? options.hideAfter : success ? 0 : cancelled ? 2400 : 5200;
  if (delay <= 0) {
    resetExportProgress(scope);
    return;
  }
  stateForScope.hideTimer = window.setTimeout(() => resetExportProgress(scope), delay);
}

function resetExportProgress(scope) {
  const stateForScope = exportProgressState[scope];
  const elements = exportProgressElements(scope);
  if (!stateForScope || !elements.root) return;
  window.clearInterval(stateForScope.timer);
  window.clearTimeout(stateForScope.hideTimer);
  stateForScope.active = false;
  stateForScope.timer = 0;
  stateForScope.hideTimer = 0;
  stateForScope.current = null;
  stateForScope.total = null;
  stateForScope.value = 0;
  elements.root.hidden = true;
  elements.root.className = `export-progress${scope === "handoff" ? " export-progress-compact" : ""}`;
  elements.percent.textContent = "0%";
  elements.fill.style.width = "0%";
  elements.bar.setAttribute("aria-valuenow", "0");
  if (scope === "handoff" && els.livePhotoHandoffProgressSteps) {
    els.livePhotoHandoffProgressSteps.innerHTML = "";
  }
  syncExportBusyState();
}

function waitForExportProgressPaint() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(resolve));
  });
}

function buildLiveTopBadgesOverlayBlob(cells, gridTopLeftLabel, gridBounds) {
  const hasCellBadges = cells.some((cell) => Boolean(cell.topLeftLabel));
  if (!hasCellBadges && !gridTopLeftLabel) return Promise.resolve(null);
  const canvas = document.createElement("canvas");
  canvas.width = LIVE_PAGE_WIDTH;
  canvas.height = LIVE_PAGE_HEIGHT;
  const ctx = canvas.getContext("2d");
  for (const cell of cells) {
    if (cell.topLeftLabel) {
      drawLiveOverlayCornerPill(ctx, cell.well, cell.topLeftLabel, false, 1.25);
    }
  }
  if (gridTopLeftLabel && gridBounds) {
    drawLiveOverlayCornerPill(ctx, gridBounds, gridTopLeftLabel, true, 1.25);
  }
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

async function generateLivePackageForCanvas(canvas, pageIndex, reveal = true, serviceChecked = false, onStage = null) {
  onStage?.("validate", "正在检查实况素材和页面设置…");
  const hits = liveImageHitsForCanvas(canvas);
  if (!hits.length) return null;
  if (hits.length > 1) throw new Error(`第 ${pageIndex + 1} 页包含多段独立实况块，请用四宫格拼图合并或拆到不同页面。`);
  const hit = hits[0];
  const image = state.images[hit.imageId];
  if (image?.demoOnly) {
    throw new Error("这是内置实况演示。请点击左上角“+”新建内容，再上传自己的视频后导出。");
  }
  const browserEngine = window.WriteThenPublishBrowserLivePhoto;
  const canRenderInBrowser = Boolean(browserEngine?.supported());
  if (!canRenderInBrowser && !serviceChecked && !(await ensureLivePhotoServiceReady())) {
    throw new Error("本机实况服务没有运行。请双击项目里的「启动写了就发.command」，保留终端窗口后再试。");
  }

  const settings = normalizeLiveMediaSettings(image.liveSettings);
  const scale = LIVE_PAGE_WIDTH / CANVAS_WIDTH;
  const useComposite = liveAssetNeedsCompositeChrome(image);
  const compositeLayout = useComposite
    ? computeLiveCompositeLayout(settings, primaryAspectForLiveImage(image, null))
    : null;

  const exportCells = [];
  if (isLiveGridMode(settings.mode) && compositeLayout) {
    for (const cellLayout of compositeLayout.cells) {
      const cellCfg = settings.cells[cellLayout.index] || {};
      const key = String(cellCfg.videoKey || (cellLayout.index === 0 ? image.videoKey || hit.imageId : ""));
      const media = liveMediaFiles.get(key);
      if (!media?.blob) {
        throw new Error(`四宫格第 ${cellLayout.index + 1} 段原视频已经丢失，请点击卡片右上角重新上传。`);
      }
      const wx = clamp(Math.round((hit.x + cellLayout.normX * hit.width) * scale), 0, LIVE_PAGE_WIDTH - 24);
      const wy = clamp(Math.round((hit.y + cellLayout.normY * hit.height) * scale), 0, LIVE_PAGE_HEIGHT - 24);
      const ww = clamp(Math.round((cellLayout.normW * hit.width * scale) / 2) * 2, 24, LIVE_PAGE_WIDTH - wx);
      const wh = clamp(Math.round((cellLayout.normH * hit.height * scale) / 2) * 2, 24, LIVE_PAGE_HEIGHT - wy);
      exportCells.push({
        videoBlob: media.blob,
        videoName: cellCfg.videoName || media.name || `video-${cellLayout.index + 1}.mp4`,
        videoWidth: Number(cellCfg.videoWidth) || 0,
        videoHeight: Number(cellCfg.videoHeight) || 0,
        well: {
          x: wx,
          y: wy,
          width: ww,
          height: wh,
          radius: Math.max(4, Math.round(cellLayout.normRadius * hit.width * scale)),
        },
        start: cellCfg.start ?? 0,
        end: cellCfg.end ?? null,
        crop: cellCfg.crop || null,
        focusX: settings.focusX,
        focusY: settings.focusY,
        topLeftLabel: cellLayout.topLeftLabel || "",
      });
    }
  } else {
    const media = liveMediaFiles.get(String(image.videoKey || hit.imageId));
    if (!media?.blob) {
      throw new Error(image.videoBackupSkipped
        ? "这段实况的原视频只保存在上传它的那台设备上（为节省云端空间不做备份）。请在那台设备导出，或在这里重新上传视频。"
        : "实况原视频已经丢失，请在左侧重新上传这段视频。");
    }
    const cellLayout = compositeLayout?.cells?.[0] || { normX: 0, normY: 0, normW: 1, normH: 1, normRadius: 13 / CARD_CONTENT_WIDTH, topLeftLabel: "" };
    const wx = clamp(Math.round((hit.x + cellLayout.normX * hit.width) * scale), 0, LIVE_PAGE_WIDTH - 40);
    const wy = clamp(Math.round((hit.y + cellLayout.normY * hit.height) * scale), 0, LIVE_PAGE_HEIGHT - 40);
    const ww = clamp(Math.round((cellLayout.normW * hit.width * scale) / 2) * 2, 40, LIVE_PAGE_WIDTH - wx);
    const wh = clamp(Math.round((cellLayout.normH * hit.height * scale) / 2) * 2, 40, LIVE_PAGE_HEIGHT - wy);
    exportCells.push({
      videoBlob: media.blob,
      videoName: image.videoName || media.name || "video.mov",
      videoWidth: Number(image.videoWidth) || 0,
      videoHeight: Number(image.videoHeight) || 0,
      well: {
        x: wx,
        y: wy,
        width: ww,
        height: wh,
        radius: Math.max(4, Math.round(cellLayout.normRadius * hit.width * scale)),
      },
      start: settings.start,
      end: settings.end,
      crop: settings.crop || null,
      focusX: settings.focusX,
      focusY: settings.focusY,
      topLeftLabel: cellLayout.topLeftLabel || "",
    });
  }

  const scaledGridBounds = compositeLayout
    ? {
        x: clamp(Math.round((hit.x + (compositeLayout.gridBounds.x / compositeLayout.baseWidth) * hit.width) * scale), 0, LIVE_PAGE_WIDTH),
        y: clamp(Math.round((hit.y + (compositeLayout.gridBounds.y / compositeLayout.totalHeight) * hit.height) * scale), 0, LIVE_PAGE_HEIGHT),
        width: clamp(Math.round((compositeLayout.gridBounds.width / compositeLayout.baseWidth) * hit.width * scale), 40, LIVE_PAGE_WIDTH),
        height: clamp(Math.round((compositeLayout.gridBounds.height / compositeLayout.totalHeight) * hit.height * scale), 40, LIVE_PAGE_HEIGHT),
      }
    : null;
  const gridTopLeftLabel = compositeLayout?.gridOverlayBadge || "";

  if (canRenderInBrowser) {
    const useMultiApi = exportCells.length > 1 || Boolean(exportCells[0].topLeftLabel) || Boolean(gridTopLeftLabel) || Number.isFinite(exportCells[0].end);
    const result = await browserEngine.renderLivePhoto({
      ...(useMultiApi
        ? {
            cells: exportCells,
            gridTopLeftLabel,
            gridBounds: scaledGridBounds,
          }
        : {
            videoBlob: exportCells[0].videoBlob,
            well: exportCells[0].well,
            start: exportCells[0].start,
            crop: exportCells[0].crop,
            focusX: exportCells[0].focusX,
            focusY: exportCells[0].focusY,
            videoWidth: exportCells[0].videoWidth,
            videoHeight: exportCells[0].videoHeight,
          }),
      pageCanvas: canvas,
      durationSeconds: settings.duration,
      speed: settings.speed,
      coverOffset: settings.coverOffset,
      sound: settings.sound,
      title: `${projectTitleFromData(readForm())}-第${pageIndex + 1}页`,
      onProgress: ({ progress, detail }) => onStage?.("package", detail, progress),
    });
    return {
      ok: true,
      provider: "browser",
      pageIndex,
      job_id: result.assetId,
      asset_id: result.assetId,
      archive_blob: result.blob,
      archive_name: result.archiveName,
      archive_bytes: result.blob.size,
      archive_parts: result.parts,
      duration: settings.duration,
      speed: settings.speed,
    };
  }

  onStage?.("page", `正在生成第 ${pageIndex + 1} 页高清卡片…`);
  const pageBlob = await canvasToLivePagePngBlob(canvas);
  if (!pageBlob) throw new Error("卡片页面生成失败，请调整内容后再试。");
  const title = `${projectTitleFromData(readForm())}-第${pageIndex + 1}页`;
  const overlayBlob = await buildLiveTopBadgesOverlayBlob(exportCells, gridTopLeftLabel, scaledGridBounds);

  if (exportCells.length > 1) {
    const payload = new FormData();
    payload.append("page", pageBlob, `page-${String(pageIndex + 1).padStart(2, "0")}.png`);
    payload.append("duration", String(settings.duration));
    payload.append("speed", String(settings.speed));
    payload.append("cover_offset", String(settings.coverOffset));
    payload.append("sound", settings.sound ? "1" : "0");
    payload.append("title", title);
    payload.append("reveal", reveal ? "1" : "0");
    if (overlayBlob) payload.append("overlay", overlayBlob, "badges-overlay.png");

    const cellSpecs = [];
    for (let idx = 0; idx < exportCells.length; idx += 1) {
      const cell = exportCells[idx];
      payload.append(`video_${idx}`, cell.videoBlob, cell.videoName);
      const cellMask = await createLiveWellMaskBlob(cell.well.width, cell.well.height, cell.well.radius);
      if (cellMask) payload.append(`mask_${idx}`, cellMask, `mask-${idx}.png`);
      cellSpecs.push({
        well_x: cell.well.x,
        well_y: cell.well.y,
        well_width: cell.well.width,
        well_height: cell.well.height,
        start: cell.start,
        ...(Number.isFinite(cell.end) ? { end: cell.end } : {}),
        focus_x: cell.focusX,
        focus_y: cell.focusY,
        ...(cell.crop ? {
          crop_x: cell.crop.x,
          crop_y: cell.crop.y,
          crop_width: cell.crop.width,
          crop_height: cell.crop.height,
        } : {}),
      });
    }
    payload.append("grid_cells", JSON.stringify(cellSpecs));
    onStage?.("package", "正在合成四宫格 JPG、MOV 与 .pvt…");
    const response = await fetch(livePhotoApiUrl("/api/live-photo/render"), { method: "POST", body: payload });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.error || `第 ${pageIndex + 1} 页四宫格实况生成失败。`);
    result.pageIndex = pageIndex;
    return result;
  }

  const singleCell = exportCells[0];
  const wellX = singleCell.well.x;
  const wellY = singleCell.well.y;
  const wellWidth = singleCell.well.width;
  const wellHeight = singleCell.well.height;
  const maskBlob = await createLiveWellMaskBlob(wellWidth, wellHeight, singleCell.well.radius);
  if (!maskBlob) throw new Error("实况圆角遮罩生成失败。");
  const manifest = {
    platform: settings.duration === 3 ? "wechat" : "xhs",
    duration: settings.duration,
    speed: settings.speed,
    start: singleCell.start,
    ...(Number.isFinite(singleCell.end) ? { end: singleCell.end } : {}),
    cover_offset: settings.coverOffset,
    focus_x: settings.focusX,
    focus_y: settings.focusY,
    well_x: wellX,
    well_y: wellY,
    well_width: wellWidth,
    well_height: wellHeight,
    title,
    sound: settings.sound ? "1" : "0",
    ...(singleCell.crop ? {
      crop_x: singleCell.crop.x,
      crop_y: singleCell.crop.y,
      crop_width: singleCell.crop.width,
      crop_height: singleCell.crop.height,
    } : {}),
  };
  if (livePhotoState.serviceMode === "cloud") {
    onStage?.("package", "正在安全上传原视频，云端不会压缩源文件…", 8);
    const result = await cloudApi().createCloudLivePhotoJob(
      {
        video: { blob: singleCell.videoBlob, name: singleCell.videoName },
        page: { blob: pageBlob, name: `page-${String(pageIndex + 1).padStart(2, "0")}.png` },
        mask: { blob: maskBlob, name: "live-well-mask.png" },
      },
      manifest,
      ({ detail, progress, jobId, cancel }) => onStage?.("package", detail, progress, { jobId, cancel }),
    );
    result.pageIndex = pageIndex;
    result.duration = settings.duration;
    result.speed = settings.speed;
    return result;
  }
  const payload = new FormData();
  payload.append("video", singleCell.videoBlob, singleCell.videoName);
  payload.append("page", pageBlob, `page-${String(pageIndex + 1).padStart(2, "0")}.png`);
  payload.append("mask", maskBlob, "live-well-mask.png");
  if (overlayBlob) payload.append("overlay", overlayBlob, "badges-overlay.png");
  for (const [key, value] of Object.entries(manifest)) {
    payload.append(key, String(value));
  }
  payload.append("reveal", reveal ? "1" : "0");
  onStage?.("package", "正在合成 JPG、MOV 与 .pvt，这一步可能需要一些时间…");
  const response = await fetch(livePhotoApiUrl("/api/live-photo/render"), { method: "POST", body: payload });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) throw new Error(result.error || `第 ${pageIndex + 1} 页实况发布包生成失败。`);
  result.pageIndex = pageIndex;
  return result;
}

async function prepareLivePhotoPackageForCanvas(canvas, pageIndex, reveal = false, serviceChecked = false, onStage = null) {
  const hits = liveImageHitsForCanvas(canvas);
  const imageId = hits.length === 1 ? String(hits[0].imageId) : "";
  const cached = imageId ? livePhotoPrewarmState.jobs.get(imageId) : null;
  if (cached?.canvas === canvas) {
    if (cached.result) {
      onStage?.("package", "已复用后台准备好的实况发布包。", 100);
      return { ...cached.result, pageIndex };
    }
    if (cached.promise) {
      try {
        const result = await cached.promise;
        if (result) return { ...result, pageIndex };
      } catch {
        if (livePhotoPrewarmState.jobs.get(imageId) === cached) livePhotoPrewarmState.jobs.delete(imageId);
      }
    }
  } else if (cached) {
    await cancelStaleLivePhotoPrewarm(cached);
    if (livePhotoPrewarmState.jobs.get(imageId) === cached) livePhotoPrewarmState.jobs.delete(imageId);
  }
  return generateLivePackageForCanvas(canvas, pageIndex, reveal, serviceChecked, onStage);
}

function closeLivePhotoHandoff() {
  if (exportProgressState.handoff.active) return;
  resetExportProgress("handoff");
  els.livePhotoHandoffModal.classList.add("hidden");
  els.livePhotoHandoffPreview.innerHTML = "";
  els.livePhotoHandoffThumbnails.innerHTML = "";
  els.livePhotoHandoffFiles.innerHTML = "";
  els.livePhotoHandoffDevice.hidden = true;
  els.livePhotoHandoffPreviewHint.hidden = true;
  livePhotoHandoffState.onlineFallback = false;
  livePhotoHandoffState.onlineEntries = [];
  livePhotoHandoffState.pendingEntries = [];
  livePhotoHandoffState.prepared = false;
}

function createLivePhotoHandoffPreviewFrame(pageIndex, compact = false) {
  const sourceCanvas = state.canvases[pageIndex];
  if (!sourceCanvas) return document.createElement("div");
  const frame = document.createElement("div");
  frame.className = "live-photo-handoff-preview-frame";
  const previewCanvas = document.createElement("canvas");
  previewCanvas.width = sourceCanvas.width;
  previewCanvas.height = sourceCanvas.height;
  previewCanvas.getContext("2d").drawImage(sourceCanvas, 0, 0);
  frame.append(previewCanvas);

  liveImageHitsForCanvas(sourceCanvas).forEach((hit) => {
    const image = state.images[hit.imageId];
    if (!image) return;
    const well = document.createElement("div");
    well.className = "live-photo-handoff-video-well";
    well.style.left = `${(hit.x / CANVAS_WIDTH) * 100}%`;
    well.style.top = `${(hit.y / CANVAS_HEIGHT) * 100}%`;
    well.style.width = `${(hit.width / CANVAS_WIDTH) * 100}%`;
    well.style.height = `${(hit.height / CANVAS_HEIGHT) * 100}%`;
    if (liveAssetNeedsCompositeChrome(image)) {
      well.style.background = "transparent";
    }
    const mounted = mountLivePreviewElementsIntoContainer(well, image, hit.imageId, "handoff-live-cell-well", "live-photo-handoff-video", compact);
    if (!compact && mounted) {
      const badge = document.createElement("span");
      badge.className = "live-photo-handoff-live-badge";
      badge.innerHTML = '<i data-lucide="aperture"></i>LIVE';
      well.append(badge);
    }
    frame.append(well);
  });
  return frame;
}

function selectLivePhotoHandoffPage(pageIndex) {
  const item = livePhotoHandoffState.items.find((entry) => entry.pageIndex === pageIndex) || livePhotoHandoffState.items[0] || null;
  if (!item) return;
  livePhotoHandoffState.selectedPageIndex = item.pageIndex;
  const result = item.type === "live" ? item.result : null;
  livePhotoHandoffState.selectedJobId = result?.job_id || "";
  els.livePhotoHandoffPreview.innerHTML = "";
  els.livePhotoHandoffPreview.append(createLivePhotoHandoffPreviewFrame(item.pageIndex));
  els.livePhotoHandoffThumbnails.querySelectorAll("[data-handoff-page]").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.handoffPage) === item.pageIndex);
  });
  if (livePhotoHandoffState.onlineFallback) {
    els.livePhotoHandoffReveal.disabled = true;
    els.livePhotoHandoffDownload.disabled = false;
  } else if (!livePhotoHandoffState.isBatch) {
    // 浏览器和云端生成的包都不在本机磁盘上，「在访达中显示」对它们没有意义。
    els.livePhotoHandoffReveal.disabled = !result || result.provider === "cloud" || result.provider === "browser";
    els.livePhotoHandoffDownload.disabled = !(result?.archive_url || result?.archive_blob);
  }
  if (window.lucide) window.lucide.createIcons();
}

async function fetchCloudLivePhotoArchive(result) {
  let response = await fetch(result.archive_url);
  if (!response.ok && result.cloud_access_token && cloudApi()?.getCloudLivePhotoJob) {
    const refreshed = await cloudApi().getCloudLivePhotoJob(result.job_id, result.cloud_access_token);
    if (refreshed.archive_url) {
      result.archive_url = refreshed.archive_url;
      result.archive_bytes = refreshed.archive_bytes || result.archive_bytes;
      response = await fetch(result.archive_url);
    }
  }
  if (!response.ok) throw new Error("云端实况下载地址已经失效，请重新生成。");
  return responseBlobWithProgress(response);
}

async function prepareCloudLivePhotoBatch() {
  if (!window.JSZip) throw new Error("浏览器没有加载 ZIP 组件，无法整理批量实况包。");
  const zip = new window.JSZip();
  for (const result of livePhotoHandoffState.liveResults) {
    const sourceBlob = await fetchCloudLivePhotoArchive(result);
    const sourceZip = await window.JSZip.loadAsync(sourceBlob);
    let copied = 0;
    const entries = [];
    sourceZip.forEach((path, entry) => {
      const marker = path.toLowerCase().indexOf(".pvt/");
      if (!entry.dir && marker >= 0) entries.push([path, entry, marker]);
    });
    for (const [path, entry, marker] of entries) {
      const relative = path.slice(Number(marker) + 5);
      if (!relative) continue;
      const data = await entry.async("arraybuffer");
      zip.file(`${String(result.pageIndex + 1).padStart(2, "0")}-实况.pvt/${relative}`, data);
      copied += 1;
    }
    if (!copied) throw new Error(`第 ${result.pageIndex + 1} 页云端包缺少完整 .pvt。`);
  }
  for (const file of livePhotoHandoffState.staticPackage?.files || []) {
    zip.file(`${String(file.pageIndex + 1).padStart(2, "0")}-图片.png`, file.blob);
  }
  const archiveBlob = await zip.generateAsync({
    type: "blob",
    compression: EXPORT_ZIP_COMPRESSION,
    mimeType: "application/zip",
  });
  if (!(await isZipBlob(archiveBlob))) throw new Error("云端批量 ZIP 整理失败。");
  return {
    ok: true,
    provider: "cloud",
    archive_blob: archiveBlob,
    archive_name: `${safeObsidianFileName(projectTitleFromData(readForm())) || "写了就发"}-全部内容.zip`,
    archive_bytes: archiveBlob.size,
    count: livePhotoHandoffState.items.length,
  };
}

/** 只有一张时收窄弹窗并改成上下排布——左右分栏会让右半边空一大片。 */
function syncLivePhotoHandoffDensity() {
  const card = els.livePhotoHandoffModal?.querySelector(".live-photo-handoff-card");
  if (!card) return;
  card.classList.toggle("is-single", livePhotoHandoffState.items.length <= 1);
}

/** 把浏览器生成的多页实况和普通页拼成一个 ZIP，全程不经过服务端。 */
async function prepareBrowserLivePhotoBatch() {
  if (!window.JSZip) throw new Error("打包组件没有加载，请刷新页面后重试。");
  const zip = new window.JSZip();
  for (const result of livePhotoHandoffState.liveResults) {
    const prefix = `${String(result.pageIndex + 1).padStart(2, "0")}-实况`;
    for (const part of result.archive_parts || []) {
      // .pvt 包直接与图片同级，不再在外面多套一层 ${prefix}/ 文件夹。
      zip.file(`${prefix}.pvt/${part.path.split("/").pop()}`, part.bytes);
    }
  }
  for (const file of livePhotoHandoffState.staticPackage?.files || []) {
    zip.file(`${String(file.pageIndex + 1).padStart(2, "0")}-图片.png`, file.blob);
  }
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  return {
    ok: true,
    provider: "browser",
    archive_blob: blob,
    archive_name: `${projectTitleFromData(readForm())}-全部内容.zip`,
    archive_bytes: blob.size,
  };
}

async function ensureLivePhotoBatchPrepared() {
  if (livePhotoHandoffState.batch) return livePhotoHandoffState.batch;
  if (livePhotoHandoffState.batchPreparing) return livePhotoHandoffState.batchPreparing;
  const prepare = async () => {
    if (livePhotoHandoffState.liveResults.some((result) => result.provider === "cloud")) {
      const result = await prepareCloudLivePhotoBatch();
      livePhotoHandoffState.batch = result;
      return result;
    }
    // 浏览器生成的实况没有服务端任务号，总包直接在本地拼。
    if (livePhotoHandoffState.liveResults.some((result) => result.provider === "browser")) {
      const result = await prepareBrowserLivePhotoBatch();
      livePhotoHandoffState.batch = result;
      return result;
    }
    const payload = new FormData();
    payload.append("title", projectTitleFromData(readForm()));
    payload.append(
      "jobs",
      JSON.stringify(livePhotoHandoffState.liveResults.map((result) => ({ job_id: result.job_id, page_index: result.pageIndex }))),
    );
    for (const file of livePhotoHandoffState.staticPackage?.files || []) {
      payload.append(`static_${file.pageIndex}`, file.blob, file.filename);
    }
    const response = await fetch(livePhotoApiUrl("/api/live-photo/batch"), { method: "POST", body: payload });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.error || "批量发布包整理失败。");
    livePhotoHandoffState.batch = result;
    return result;
  };
  livePhotoHandoffState.batchPreparing = prepare().finally(() => {
    livePhotoHandoffState.batchPreparing = null;
  });
  return livePhotoHandoffState.batchPreparing;
}

async function preparePendingLivePhotoHandoffBatch() {
  if (livePhotoHandoffState.prepared) return ensureLivePhotoBatchPrepared();
  const entries = livePhotoHandoffState.pendingEntries;
  if (!entries.length) return ensureLivePhotoBatchPrepared();

  const liveEntries = entries.filter(([, canvas]) => liveImageHitsForCanvas(canvas).length);
  const staticEntries = entries.filter(([, canvas]) => !liveImageHitsForCanvas(canvas).length);
  const browserLiveReady = Boolean(window.WriteThenPublishBrowserLivePhoto?.supported());
  if (!browserLiveReady && !(await ensureLivePhotoServiceReady())) {
    throw new Error("实况生成服务暂时不可用，请检查网络后重试。");
  }
  const invalid = liveEntries.find(([, canvas]) => liveImageHitsForCanvas(canvas).length > 1);
  if (invalid) throw new Error(`第 ${invalid[0] + 1} 页包含多段实况，请先拆到不同页面。`);

  const completedPageIndexes = [];
  const liveResults = [];
  const pendingPageIndexes = new Set();
  // 云端每页是一次互相独立的 GitHub Actions 运行，串行等待会把耗时按页数叠加；
  // 浏览器合成走同一块硬件编码器，开两路让解码和编码互相错开就够；
  // 本机 ffmpeg 是单机 CPU 密集任务，并发只会互相抢核，所以仍然逐页处理。
  const liveConcurrency = browserLiveReady
    ? Math.min(2, liveEntries.length)
    : livePhotoState.serviceMode === "cloud"
      ? Math.min(3, liveEntries.length)
      : 1;

  function refreshLiveBatchProgress(detail, stageRatio = 0) {
    const current = Math.min(...pendingPageIndexes, staticEntries[0]?.[0] ?? Infinity);
    updateLivePhotoHandoffProgressSteps(Number.isFinite(current) ? current : -1, completedPageIndexes);
    updateExportProgress("handoff", {
      title: "正在生成全部内容",
      detail,
      current: completedPageIndexes.length,
      total: entries.length,
      value: 8 + ((completedPageIndexes.length + stageRatio) / entries.length) * 72,
    });
  }

  async function processLiveEntry([pageIndex, canvas]) {
    pendingPageIndexes.add(pageIndex);
    refreshLiveBatchProgress(`正在处理第 ${pageIndex + 1} / ${entries.length} 页 · 原生 Live Photo`);
    try {
      const result = await prepareLivePhotoPackageForCanvas(canvas, pageIndex, false, true, (stage, detail, cloudProgress) => {
        const stageRatio = Number.isFinite(cloudProgress)
          ? Math.max(0.1, Number(cloudProgress) / 100)
          : stage === "validate" ? 0.1 : stage === "page" ? 0.35 : 0.68;
        refreshLiveBatchProgress(detail, stageRatio);
      });
      liveResults.push(result);
      completedPageIndexes.push(pageIndex);
    } finally {
      pendingPageIndexes.delete(pageIndex);
    }
    refreshLiveBatchProgress(`已完成第 ${pageIndex + 1} / ${entries.length} 页 · 原生 Live Photo`);
  }

  const liveQueue = [...liveEntries];
  await Promise.all(
    Array.from({ length: Math.max(1, liveConcurrency) }, async () => {
      while (liveQueue.length) {
        await processLiveEntry(liveQueue.shift());
      }
    }),
  );

  let staticPackage = null;
  if (staticEntries.length) {
    updateLivePhotoHandoffProgressSteps(staticEntries[0][0], completedPageIndexes);
    staticPackage = await prepareStaticCanvasSubset(staticEntries, (progress) => {
      if (progress.type === "page" && !completedPageIndexes.includes(progress.pageIndex)) {
        completedPageIndexes.push(progress.pageIndex);
      }
      const nextStatic = staticEntries.find(([pageIndex]) => !completedPageIndexes.includes(pageIndex))?.[0] ?? -1;
      updateLivePhotoHandoffProgressSteps(nextStatic, completedPageIndexes);
      updateExportProgress("handoff", {
        title: "正在生成全部内容",
        detail: progress.type === "archive"
          ? "全部页面已经生成，正在整理批量发布包…"
          : `正在处理第 ${progress.pageIndex + 1} / ${entries.length} 页 · 高清 PNG`,
        current: completedPageIndexes.length,
        total: entries.length,
        value: progress.type === "archive" ? 84 : 8 + (completedPageIndexes.length / entries.length) * 72,
      });
    });
  }

  livePhotoHandoffState.liveResults = liveResults.sort((a, b) => a.pageIndex - b.pageIndex);
  livePhotoHandoffState.staticPages = staticEntries.map(([pageIndex]) => pageIndex).sort((a, b) => a - b);
  livePhotoHandoffState.staticPackage = staticPackage;
  livePhotoHandoffState.items = [
    ...livePhotoHandoffState.liveResults.map((result) => ({ type: "live", pageIndex: result.pageIndex, result })),
    ...livePhotoHandoffState.staticPages.map((pageIndex) => ({ type: "static", pageIndex })),
  ].sort((a, b) => a.pageIndex - b.pageIndex);
  livePhotoHandoffState.pendingEntries = [];
  livePhotoHandoffState.prepared = true;
  livePhotoHandoffState.batch = null;
  livePhotoHandoffState.batchPreparing = null;
  renderLivePhotoHandoffThumbnails();
  renderLivePhotoHandoffFiles();
  selectLivePhotoHandoffPage(livePhotoHandoffState.items[0]?.pageIndex ?? -1);
  updateLivePhotoHandoffProgressSteps(-1, completedPageIndexes);
  updateExportProgress("handoff", {
    title: "正在整理全部内容",
    detail: "全部页面已经生成，正在准备系统发送…",
    current: entries.length,
    total: entries.length,
    value: 88,
  });
  return ensureLivePhotoBatchPrepared();
}

async function responseBlobWithProgress(response, onProgress = null) {
  const total = Number(response.headers.get("content-length")) || 0;
  if (!response.body?.getReader || total <= 0) return response.blob();
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress?.(loaded, total);
  }
  return new Blob(chunks, { type: response.headers.get("content-type") || "application/octet-stream" });
}

/** 只有本机服务生成的包才真的落在磁盘上；浏览器和云端生成的都由浏览器保存。 */
function livePhotoHandoffHasLocalFile() {
  const batchProvider = livePhotoHandoffState.batch?.provider;
  if (batchProvider === "cloud" || batchProvider === "browser") return false;
  const current = livePhotoHandoffState.liveResults.find(
    (result) => result.job_id === livePhotoHandoffState.selectedJobId,
  ) || livePhotoHandoffState.liveResults[0];
  return current?.provider !== "cloud" && current?.provider !== "browser";
}

async function revealLivePhotoHandoff() {
  const isBatch = livePhotoHandoffState.isBatch;
  if (!livePhotoHandoffHasLocalFile()) {
    els.status.textContent = "这个实况包由浏览器保存，请到浏览器的下载列表里查看。";
    return;
  }
  if (!isBatch && !livePhotoHandoffState.selectedJobId) return;
  let path = "/api/live-photo/reveal";
  let payload = { job_id: livePhotoHandoffState.selectedJobId };
  if (isBatch) {
    const batch = await ensureLivePhotoBatchPrepared();
    path = "/api/live-photo/batch-reveal";
    payload = { batch_id: batch.batch_id };
  }
  const response = await fetch(livePhotoApiUrl(path), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || !result.ok) {
    els.status.textContent = result.error || "无法在 Finder 中显示导出内容。";
    return;
  }
  els.status.textContent = isBatch ? "已在 Finder 中显示本次批量导出。" : "已在 Finder 中显示这个实况包。";
}

/** 当前选中的这一页是不是浏览器生成、且系统分享面板可用（面板里就有隔空投送）。 */
function browserShareTargetForHandoff() {
  const engine = window.WriteThenPublishBrowserLivePhoto;
  if (!engine?.canShareLive || livePhotoHandoffState.isBatch) return null;
  const result = livePhotoHandoffState.liveResults.find(
    (item) => item.job_id === livePhotoHandoffState.selectedJobId,
  ) || livePhotoHandoffState.liveResults[0];
  if (result?.provider !== "browser" || !result.archive_parts) return null;
  const stem = result.archive_name.replace(/\.zip$/i, "");
  return engine.canShareLive(result.archive_parts, stem) ? { result, stem } : null;
}

async function airdropLivePhotoHandoff() {
  // 浏览器生成的实况没有落在本机磁盘上，走系统分享面板把 JPG + MOV 一起送出去，
  // iOS 会按身份码把它们认成同一张实况。
  const shareTarget = browserShareTargetForHandoff();
  if (shareTarget) {
    els.livePhotoHandoffAirdrop.disabled = true;
    try {
      const shared = await window.WriteThenPublishBrowserLivePhoto.shareLive(
        shareTarget.result.archive_parts,
        shareTarget.stem,
        "实况照片",
      );
      els.status.textContent = shared
        ? "已打开系统分享面板，选择隔空投送就能直接发到 iPhone。"
        : "已取消分享。";
    } catch (error) {
      els.status.textContent = error?.message || "系统分享面板没有打开，请改用下载。";
    }
    els.livePhotoHandoffAirdrop.disabled = false;
    return;
  }
  if (livePhotoHandoffState.onlineFallback) {
    window.open(LIVE_PHOTO_LOCAL_GUIDE_URL, "_blank", "noopener,noreferrer");
    els.status.textContent = "已打开 macOS 本地版说明；完整 Live Photo 发布包需要在本机生成。";
    return;
  }
  const isBatch = livePhotoHandoffState.isBatch;
  if (!isBatch && !livePhotoHandoffState.selectedJobId) return;
  if (!beginExportProgress("handoff", {
    title: isBatch ? "正在生成全部内容" : "正在打开 AirDrop",
    detail: isBatch ? "完成后将自动打开 AirDrop。" : "正在把实况发布包交给 macOS…",
    value: isBatch ? 5 : 72,
    current: isBatch ? 0 : null,
    total: isBatch ? livePhotoHandoffState.items.length : null,
    activePageIndex: isBatch ? livePhotoHandoffState.items[0]?.pageIndex : -1,
  })) return;
  els.livePhotoHandoffAirdrop.disabled = true;
  els.livePhotoHandoffDownload.disabled = true;
  els.livePhotoHandoffReveal.disabled = true;
  if (window.lucide) window.lucide.createIcons();
  try {
    await waitForExportProgressPaint();
    let path = "/api/live-photo/airdrop";
    let payload = { job_id: livePhotoHandoffState.selectedJobId };
    if (isBatch) {
      const batch = await preparePendingLivePhotoHandoffBatch();
      path = "/api/live-photo/batch-airdrop";
      payload = { batch_id: batch.batch_id };
    }
    updateExportProgress("handoff", {
      title: "正在打开系统 AirDrop",
      detail: isBatch ? `正在发送全部 ${livePhotoHandoffState.items.length} 个项目…` : "正在发送这个实况发布包…",
      current: isBatch ? livePhotoHandoffState.items.length : null,
      total: isBatch ? livePhotoHandoffState.items.length : null,
      value: 97,
    });
    const response = await fetch(livePhotoApiUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.error || "无法打开 AirDrop 分享面板。");
    els.status.textContent = isBatch ? "整批内容已加入 AirDrop，请选择你的 iPhone。" : "AirDrop 分享面板已打开，请选择你的 iPhone。";
    updateExportProgress("handoff", {
      title: "AirDrop 已打开",
      detail: isBatch ? `全部 ${livePhotoHandoffState.items.length} 个项目已交给系统。` : "实况发布包已交给系统。",
      value: 100,
    });
    window.setTimeout(() => resetExportProgress("handoff"), 260);
  } catch (error) {
    els.status.textContent = error?.message || "无法打开 AirDrop 分享面板。";
    finishExportProgress("handoff", { success: false, title: "AirDrop 没有打开", detail: els.status.textContent });
  } finally {
    els.livePhotoHandoffAirdrop.disabled = false;
    els.livePhotoHandoffDownload.disabled = false;
    els.livePhotoHandoffReveal.disabled = isBatch ? !livePhotoHandoffState.batch : !livePhotoHandoffState.selectedJobId;
    els.livePhotoHandoffAirdrop.innerHTML = `<i data-lucide="share"></i>${isBatch ? "AirDrop 全部到手机" : "AirDrop"}`;
    if (window.lucide) window.lucide.createIcons();
  }
}

async function downloadOnlineLivePhotoAsImages() {
  const entries = livePhotoHandoffState.onlineEntries
    .map(([pageIndex, canvas]) => [pageIndex, canvas || state.canvases[pageIndex]])
    .filter(([, canvas]) => canvas);
  if (!entries.length) return;
  const filename = await requestExportFilename(
    defaultExportFilename(entries.length > 1 ? "zip" : "png", "-图片版"),
    entries.length > 1 ? `${entries.length} 张普通 PNG 图片打包下载，附带可编辑原稿。` : "下载一张普通 PNG 图片；视频原件可单独保存到可编辑原稿中。",
  );
  if (!filename) return;
  const baseName = filename.replace(/\.[^.]+$/, "");
  if (!beginExportProgress("handoff", {
    title: entries.length > 1 ? "正在生成全部图片版" : "正在生成当前图片版",
    detail: "在线版会把当前画面导出为高清 PNG，不会伪装成 Live Photo。",
    value: 5,
  })) return;

  let completed = false;
  els.livePhotoHandoffDownload.disabled = true;
  els.livePhotoHandoffAirdrop.disabled = true;
  els.livePhotoHandoffReveal.disabled = true;
  els.livePhotoHandoffDownload.innerHTML = '<i data-lucide="loader-circle"></i>正在生成图片版…';
  if (window.lucide) window.lucide.createIcons();

  try {
    if (entries.length === 1) {
      const [pageIndex, canvas] = entries[0];
      updateExportProgress("handoff", {
        title: "正在生成当前图片版",
        detail: `正在把第 ${pageIndex + 1} 页按当前画面导出为高清 PNG…`,
        value: 55,
      });
      const saved = await downloadCanvas(canvas, filename);
      if (!saved) {
        finishExportProgress("handoff", {
          cancelled: true,
          title: "已取消下载",
          detail: "没有写入任何文件，视频和排版仍保留在当前项目中。",
        });
        return;
      }
    } else {
      const packageResult = await prepareStaticCanvasSubset(entries, (progress) => {
        updateExportProgress("handoff", {
          title: `正在生成图片 ${progress.completed}/${progress.total}`,
          detail: progress.type === "archive" ? "图片已经生成，正在创建 ZIP…" : `第 ${progress.pageIndex + 1} 页已处理。`,
          current: progress.completed,
          total: progress.total,
          value: progress.type === "archive" ? 88 : 10 + (progress.completed / progress.total) * 70,
        });
      }, baseName);
      updateExportProgress("handoff", { title: "正在保存图片版", detail: "文件已经生成，正在交给浏览器下载…", value: 96 });
      if (packageResult?.type === "zip") {
        await saveBlob(packageResult.blob, filename);
      } else {
        for (const file of packageResult?.files || []) await saveBlob(file.blob, file.filename);
      }
    }

    completed = true;
    els.livePhotoHandoffDownload.innerHTML = '<i data-lucide="check"></i>图片版已下载';
    els.livePhotoHandoffHint.textContent = "下载的是普通图片，不包含“实况”标识；视频素材仍保留在当前项目中。";
    els.status.textContent = entries.length > 1
      ? `已下载 ${entries.length} 页普通图片版；完整 Live Photo 仍需 macOS 本地版生成。`
      : "已下载当前普通图片版；完整 Live Photo 仍需 macOS 本地版生成。";
    finishExportProgress("handoff", {
      title: "普通图片版已下载",
      detail: entries.length > 1 ? `已按原顺序导出 ${entries.length} 页图片。` : "当前页面已经导出为高清 PNG。",
    });
  } catch (error) {
    els.status.textContent = error?.message || "普通图片版导出失败。";
    finishExportProgress("handoff", { success: false, title: "图片版导出失败", detail: els.status.textContent });
  } finally {
    els.livePhotoHandoffDownload.disabled = false;
    els.livePhotoHandoffAirdrop.disabled = false;
    if (!completed) els.livePhotoHandoffDownload.innerHTML = '<i data-lucide="download"></i>下载普通图片版';
    if (window.lucide) window.lucide.createIcons();
  }
}

async function downloadLivePhotoBatch() {
  if (livePhotoHandoffState.onlineFallback) {
    await downloadOnlineLivePhotoAsImages();
    return;
  }
  const isBatch = livePhotoHandoffState.isBatch;
  const filename = await requestExportFilename(
    defaultExportFilename("zip", isBatch ? "" : "-实况"),
    isBatch ? "ZIP 包含全部实况、普通图片与可编辑原稿。" : "ZIP 包含完整实况照片及可编辑原稿。",
  );
  if (!filename) return;
  if (!beginExportProgress("handoff", {
    title: isBatch ? "正在生成全部内容" : "正在准备实况照片",
    detail: isBatch ? "系统正在处理 Live Photo 与普通图片…" : "正在整理完整 .pvt…",
    value: 5,
    current: isBatch ? 0 : null,
    total: isBatch ? livePhotoHandoffState.items.length : null,
    activePageIndex: isBatch ? livePhotoHandoffState.items[0]?.pageIndex : -1,
  })) return;
  els.livePhotoHandoffDownload.disabled = true;
  els.livePhotoHandoffAirdrop.disabled = true;
  els.livePhotoHandoffReveal.disabled = true;
  if (window.lucide) window.lucide.createIcons();
  try {
    await waitForExportProgressPaint();
    const archive = isBatch
      ? await preparePendingLivePhotoHandoffBatch()
      : livePhotoHandoffState.liveResults.find((result) => result.job_id === livePhotoHandoffState.selectedJobId)
        || livePhotoHandoffState.liveResults[0];
    if (!archive?.archive_url && !archive?.archive_blob) {
      throw new Error(isBatch ? "批量下载包没有准备完成。" : "实况下载包没有准备完成，请重新生成。");
    }
    updateExportProgress("handoff", {
      title: isBatch ? "正在下载全部内容" : "正在下载实况照片",
      detail: "下载包已经整理完成，正在传输 ZIP…",
      value: 40,
    });
    let archiveBlob = archive.archive_blob || null;
    if (!archiveBlob) {
      let response = await fetch(archive.archive_url);
      if (!response.ok && archive.provider === "cloud" && archive.cloud_access_token) {
        const refreshed = await cloudApi().getCloudLivePhotoJob(archive.job_id, archive.cloud_access_token);
        archive.archive_url = refreshed.archive_url || archive.archive_url;
        response = await fetch(archive.archive_url);
      }
      if (!response.ok) throw new Error(isBatch ? "批量压缩包下载失败。" : "实况照片压缩包下载失败。");
      archiveBlob = await responseBlobWithProgress(response, (loaded, total) => {
        updateExportProgress("handoff", {
          title: isBatch ? "正在下载全部内容" : "正在下载实况照片",
          detail: `已传输 ${(loaded / 1024 / 1024).toFixed(1)} MB / ${(total / 1024 / 1024).toFixed(1)} MB`,
          value: 40 + (loaded / total) * 50,
        });
      });
    }
    updateExportProgress("handoff", { title: "正在保存下载文件", detail: "传输完成，正在交给浏览器保存…", value: 96 });
    await saveBlob(archiveBlob, filename);
    els.livePhotoHandoffDownload.innerHTML = `<i data-lucide="check"></i>${isBatch ? "全部内容已下载" : "实况照片已下载"}`;
    els.livePhotoHandoffReveal.hidden = !livePhotoHandoffHasLocalFile();
    els.livePhotoHandoffHint.textContent = "";
    els.status.textContent = isBatch
      ? `已下载 ${livePhotoHandoffState.items.length} 页内容，ZIP 包含全部 .pvt、普通 PNG 和可编辑原稿。`
      : "实况照片 ZIP 已下载，解压后只有一个完整 .pvt。";
    updateLivePhotoHandoffProgressSteps(-1, livePhotoHandoffState.items.map((item) => item.pageIndex));
    finishExportProgress("handoff", {
      title: isBatch ? "全部内容下载完成" : "实况照片下载完成",
      detail: isBatch ? `已处理并下载 ${livePhotoHandoffState.items.length} 页内容。` : "完整实况照片包已经保存。",
    });
  } catch (error) {
    els.livePhotoHandoffDownload.disabled = false;
    els.livePhotoHandoffDownload.innerHTML = `<i data-lucide="download"></i>${isBatch ? "下载全部内容" : "下载实况照片"}`;
    els.status.textContent = error?.message || (isBatch ? "批量下载失败。" : "实况照片下载失败。");
    finishExportProgress("handoff", { success: false, title: isBatch ? "批量下载失败" : "实况照片下载失败", detail: els.status.textContent });
  }
  els.livePhotoHandoffAirdrop.disabled = false;
  els.livePhotoHandoffReveal.disabled = !livePhotoHandoffHasLocalFile()
    || (livePhotoHandoffState.isBatch ? !livePhotoHandoffState.batch : !livePhotoHandoffState.selectedJobId);
  if (window.lucide) window.lucide.createIcons();
}

function renderLivePhotoHandoffThumbnails() {
  els.livePhotoHandoffThumbnails.innerHTML = "";
  for (const item of livePhotoHandoffState.items) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "live-photo-handoff-thumbnail";
    button.dataset.handoffPage = String(item.pageIndex);
    button.append(createLivePhotoHandoffPreviewFrame(item.pageIndex, true));
    const label = document.createElement("span");
    label.textContent = `${item.type === "live" ? "实况" : "图片"} ${String(item.pageIndex + 1).padStart(2, "0")}`;
    button.append(label);
    button.addEventListener("click", () => selectLivePhotoHandoffPage(item.pageIndex));
    els.livePhotoHandoffThumbnails.append(button);
  }
}

function applyBatchLivePhotoHandoffCopy(liveCount, staticCount, total) {
  els.livePhotoHandoffTitle.textContent = "下载全部内容";
  els.livePhotoHandoffSummary.textContent = "";
  els.livePhotoHandoffDevice.hidden = true;
  els.livePhotoHandoffCount.textContent = "你会得到";
  els.livePhotoHandoffDetail.textContent = `${liveCount ? `${liveCount} 张实况照片` : ""}${liveCount && staticCount ? " · " : ""}${staticCount ? `${staticCount} 张图片` : ""}`;
  renderLivePhotoHandoffFiles();
  els.livePhotoHandoffAirdrop.hidden = true;
  els.livePhotoHandoffDownload.hidden = false;
  els.livePhotoHandoffDownload.disabled = false;
  els.livePhotoHandoffDownload.innerHTML = '<i data-lucide="download"></i>下载全部内容';
  els.livePhotoHandoffReveal.hidden = true;
  els.livePhotoHandoffReveal.innerHTML = '<i data-lucide="folder-open"></i>在 Finder 中找到';
  els.livePhotoHandoffHint.textContent = "";
  els.livePhotoHandoffPreviewHint.hidden = true;
  els.livePhotoHandoffThumbnails.hidden = false;
}

function showPendingLivePhotoBatchHandoff(entries) {
  resetExportProgress("main");
  resetExportProgress("handoff");
  livePhotoHandoffState.onlineFallback = false;
  livePhotoHandoffState.onlineEntries = [];
  livePhotoHandoffState.liveResults = [];
  livePhotoHandoffState.staticPages = entries
    .filter(([, canvas]) => !liveImageHitsForCanvas(canvas).length)
    .map(([pageIndex]) => pageIndex)
    .sort((a, b) => a - b);
  livePhotoHandoffState.staticPackage = null;
  livePhotoHandoffState.selectedJobId = "";
  livePhotoHandoffState.items = entries
    .map(([pageIndex, canvas]) => ({
      type: liveImageHitsForCanvas(canvas).length ? "live" : "static",
      pageIndex,
      result: null,
    }))
    .sort((a, b) => a.pageIndex - b.pageIndex);
  livePhotoHandoffState.isBatch = true;
  livePhotoHandoffState.batch = null;
  livePhotoHandoffState.batchPreparing = null;
  livePhotoHandoffState.pendingEntries = entries.map(([pageIndex, canvas]) => [pageIndex, canvas]);
  livePhotoHandoffState.prepared = false;
  renderLivePhotoHandoffThumbnails();

  const liveCount = livePhotoHandoffState.items.filter((item) => item.type === "live").length;
  const staticCount = livePhotoHandoffState.items.length - liveCount;
  applyBatchLivePhotoHandoffCopy(liveCount, staticCount, livePhotoHandoffState.items.length);
  syncLivePhotoHandoffDensity();
  els.livePhotoHandoffModal.classList.remove("hidden");
  selectLivePhotoHandoffPage(livePhotoHandoffState.items[0]?.pageIndex ?? -1);
  els.status.textContent = `已识别 ${livePhotoHandoffState.items.length} 页内容，可以下载完整 ZIP。`;
  if (window.lucide) window.lucide.createIcons();
}

function showLivePhotoHandoff(liveResults, staticEntries = [], staticPackage = null) {
  resetExportProgress("handoff");
  livePhotoHandoffState.onlineFallback = false;
  livePhotoHandoffState.onlineEntries = [];
  livePhotoHandoffState.liveResults = [...liveResults].sort((a, b) => a.pageIndex - b.pageIndex);
  livePhotoHandoffState.staticPages = staticEntries.map(([index]) => index).sort((a, b) => a - b);
  livePhotoHandoffState.staticPackage = staticPackage;
  livePhotoHandoffState.items = [
    ...livePhotoHandoffState.liveResults.map((result) => ({ type: "live", pageIndex: result.pageIndex, result })),
    ...livePhotoHandoffState.staticPages.map((pageIndex) => ({ type: "static", pageIndex })),
  ].sort((a, b) => a.pageIndex - b.pageIndex);
  livePhotoHandoffState.isBatch = livePhotoHandoffState.items.length > 1;
  livePhotoHandoffState.batch = null;
  livePhotoHandoffState.batchPreparing = null;
  livePhotoHandoffState.pendingEntries = [];
  livePhotoHandoffState.prepared = true;
  renderLivePhotoHandoffThumbnails();
  const liveCount = livePhotoHandoffState.liveResults.length;
  const staticCount = livePhotoHandoffState.staticPages.length;
  const total = livePhotoHandoffState.items.length;
  if (livePhotoHandoffState.isBatch) {
    applyBatchLivePhotoHandoffCopy(liveCount, staticCount, total);
  } else {
    const result = livePhotoHandoffState.liveResults[0];
    els.livePhotoHandoffDevice.hidden = true;
    els.livePhotoHandoffTitle.textContent = "下载实况照片";
    els.livePhotoHandoffSummary.textContent = "";
    els.livePhotoHandoffCount.textContent = "你会得到";
    els.livePhotoHandoffDetail.textContent = `1 张实况照片${result.archive_bytes ? ` · ${formatLivePhotoFileSize(result.archive_bytes)}` : ""}`;
    renderLivePhotoHandoffFiles();
    // 暂不暴露系统分享：canShare 会对 JPG+MOV 返回 true，但 Chrome/macOS 的面板里
    // 实测没有隔空投送，按钮点了等于没反应。等确认哪些浏览器真能投再放出来。
    els.livePhotoHandoffAirdrop.hidden = true;
    els.livePhotoHandoffDownload.hidden = false;
    els.livePhotoHandoffDownload.disabled = !(result.archive_url || result.archive_blob);
    els.livePhotoHandoffDownload.innerHTML = `<i data-lucide="download"></i>下载实况照片${result.archive_bytes ? `　${formatLivePhotoFileSize(result.archive_bytes)}` : ""}`;
    els.livePhotoHandoffReveal.hidden = true;
    els.livePhotoHandoffReveal.innerHTML = '<i data-lucide="folder-open"></i>在 Finder 中找到';
    els.livePhotoHandoffHint.textContent = "";
    els.livePhotoHandoffPreviewHint.hidden = false;
    els.livePhotoHandoffThumbnails.hidden = false;
  }
  syncLivePhotoHandoffDensity();
  els.livePhotoHandoffModal.classList.remove("hidden");
  selectLivePhotoHandoffPage(livePhotoHandoffState.items[0]?.pageIndex ?? -1);
  if (window.lucide) window.lucide.createIcons();
}

function showOnlineLivePhotoFallback(entries) {
  resetExportProgress("main");
  resetExportProgress("handoff");
  livePhotoHandoffState.onlineFallback = true;
  livePhotoHandoffState.onlineEntries = entries;
  livePhotoHandoffState.liveResults = [];
  livePhotoHandoffState.staticPages = [];
  livePhotoHandoffState.staticPackage = null;
  livePhotoHandoffState.selectedJobId = "";
  livePhotoHandoffState.items = entries
    .map(([pageIndex, canvas]) => ({
      type: liveImageHitsForCanvas(canvas).length ? "live" : "static",
      pageIndex,
      result: null,
    }))
    .sort((a, b) => a.pageIndex - b.pageIndex);
  livePhotoHandoffState.isBatch = livePhotoHandoffState.items.length > 1;
  livePhotoHandoffState.batch = null;
  livePhotoHandoffState.batchPreparing = null;
  livePhotoHandoffState.pendingEntries = [];
  livePhotoHandoffState.prepared = false;
  renderLivePhotoHandoffThumbnails();

  const liveCount = livePhotoHandoffState.items.filter((item) => item.type === "live").length;
  const staticCount = livePhotoHandoffState.items.length - liveCount;
  const total = livePhotoHandoffState.items.length;
  els.livePhotoHandoffDevice.hidden = true;
  els.livePhotoHandoffTitle.textContent = "在线实况下载尚未开放";
  els.livePhotoHandoffSummary.textContent = "当前在线站点还没有云端视频处理服务，不能生成完整 .pvt。";
  els.livePhotoHandoffCount.textContent = "暂时只能下载普通图片版";
  els.livePhotoHandoffDetail.textContent = `共 ${total} 页 · ${liveCount} 页包含实况${staticCount ? ` · ${staticCount} 张普通图片` : ""}`;
  renderLivePhotoHandoffFiles();
  els.livePhotoHandoffAirdrop.hidden = true;
  els.livePhotoHandoffDownload.hidden = false;
  els.livePhotoHandoffDownload.disabled = false;
  els.livePhotoHandoffDownload.innerHTML = `<i data-lucide="download"></i>${livePhotoHandoffState.isBatch ? "下载全部图片版" : "下载当前图片版"}`;
  els.livePhotoHandoffReveal.hidden = true;
  els.livePhotoHandoffReveal.disabled = true;
  els.livePhotoHandoffHint.textContent = livePhotoHandoffState.isBatch
    ? "ZIP 中包含普通 PNG 和可编辑原稿；图片不会显示“实况”标识。"
    : "当前图片版直接下载 PNG；可编辑原稿可在下载菜单中单独保存。";
  els.livePhotoHandoffPreviewHint.hidden = livePhotoHandoffState.isBatch;
  els.livePhotoHandoffThumbnails.hidden = false;
  syncLivePhotoHandoffDensity();
  els.livePhotoHandoffModal.classList.remove("hidden");
  selectLivePhotoHandoffPage(livePhotoHandoffState.items[0]?.pageIndex ?? -1);
  els.status.textContent = "在线版可以预览实况，但云端 .pvt 生成服务尚未接通。";
  if (window.lucide) window.lucide.createIcons();
}

function sanitizeExportBaseName(value) {
  return String(value || "").trim().replace(/\.(?:png|zip)$/i, "")
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "")
    .replace(/^[.\s]+|[.\s]+$/g, "").slice(0, 100).replace(/[.\s]+$/g, "");
}

function defaultExportFilename(extension, suffix = "", project = null) {
  const title = projectTitleFromData(project ? project.data : readForm());
  const base = sanitizeExportBaseName(title) || "写了就发";
  return `${base}${suffix}.${extension}`;
}

function canvasContainsGif(canvas) {
  return (canvas?._imageHits || []).some((hit) => {
    const image = state.images[hit.imageId];
    return image && (/\.gif$/i.test(image.name || "") || /^data:image\/gif[;,]/i.test(image.src || "")
      || image.type === "image/gif");
  });
}

let exportNamePending = false;

function requestExportFilename(suggestedFilename, description) {
  if (exportNamePending) return Promise.resolve(null);
  const dialog = els.exportNameDialog;
  const extension = /\.[^.]+$/.exec(suggestedFilename)?.[0] || ".png";
  els.exportNameInput.value = sanitizeExportBaseName(suggestedFilename);
  els.exportNameExtension.textContent = extension;
  els.exportNameDescription.textContent = description;
  els.exportNameError.textContent = "";
  dialog.returnValue = "";
  exportNamePending = true;
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      exportNamePending = false;
      resolve(dialog.returnValue || null);
    }, { once: true });
    dialog.showModal();
    els.exportNameInput.focus();
    els.exportNameInput.select();
  });
}

async function exportCanvasAutomatically(canvas, filename, pageIndex) {
  if (blockBuiltInGuideDownload()) return;
  const hits = liveImageHitsForCanvas(canvas);
  if (hits.length && needsLivePhotoStaticFallback()) {
    showOnlineLivePhotoFallback([[pageIndex, canvas]]);
    return;
  }
  if (!hits.length) {
    const withGif = canvasContainsGif(canvas);
    filename = await requestExportFilename(
      defaultExportFilename(withGif ? "zip" : "png", state.canvases.length > 1 ? `-${String(pageIndex + 1).padStart(2, "0")}` : ""),
      withGif ? "ZIP 包含当前图片与可编辑原稿，保留 GIF 原件。" : "下载一张高清 PNG 图片；可编辑原稿可在下载菜单中单独保存。",
    );
    if (!filename) return;
  }
  if (!beginExportProgress("main", {
    title: hits.length ? `正在处理第 ${pageIndex + 1} 页实况` : `正在导出第 ${pageIndex + 1} 张图片`,
    detail: "正在准备页面素材…",
    value: 5,
  })) return;
  if (!hits.length) {
    try {
      updateExportProgress("main", { title: `正在导出第 ${pageIndex + 1} 张图片`, detail: "正在生成高清 PNG…", value: 55 });
      const saved = await downloadCanvas(canvas, filename);
      finishExportProgress("main", {
        success: saved,
        title: saved ? "图片导出完成" : "图片生成失败",
        detail: saved ? filename : "请调整内容后重试。",
      });
    } catch (error) {
      els.status.textContent = error?.message || "图片下载失败，请稍后重试。";
      finishExportProgress("main", { success: false, title: "图片下载失败", detail: els.status.textContent });
    }
    return;
  }
  els.status.textContent = `正在生成第 ${pageIndex + 1} 页 Live Photo 发布包…`;
  try {
    const result = await prepareLivePhotoPackageForCanvas(canvas, pageIndex, false, false, (stage, detail, cloudProgress) => {
      updateExportProgress("main", {
        title: `正在处理第 ${pageIndex + 1} 页实况`,
        detail,
        value: Number.isFinite(cloudProgress)
          ? 8 + Number(cloudProgress) * 0.84
          : stage === "validate" ? 12 : stage === "page" ? 32 : 62,
      });
    });
    updateExportProgress("main", { title: "正在打开实况导出面板", detail: "Live Photo 发布包已经生成。", value: 95 });
    showLivePhotoHandoff([result]);
    els.status.textContent = result.provider === "cloud"
      ? `第 ${pageIndex + 1} 页云端实况包已生成，可以直接下载。`
      : `第 ${pageIndex + 1} 页实况包已生成，可在电脑中显示或直接 AirDrop。`;
    finishExportProgress("main", {
      title: "Live Photo 已生成",
      detail: result.provider === "cloud"
        ? "导出面板已经打开，可以下载完整实况包。"
        : "导出面板已经打开，可以在电脑中显示或 AirDrop。",
    });
  } catch (error) {
    els.status.textContent = error?.message || "Live Photo 发布包生成失败。";
    finishExportProgress("main", {
      success: false,
      title: "Live Photo 生成失败",
      detail: error?.message || "请检查网络或实况服务后重试。",
    });
  }
}

async function downloadCanvas(canvas, filename) {
  let blob = await canvasToLosslessPngBlob(canvas);
  if (!blob) {
    els.status.textContent = "图片生成失败，请调整内容后再试";
    return false;
  }
  if (/\.zip$/i.test(filename)) {
    if (!window.JSZip) throw new Error("ZIP 组件未加载，请刷新页面后下载。");
    const zip = new window.JSZip();
    zip.file(filename.replace(/\.zip$/i, ".png"), blob);
    blob = await zip.generateAsync({ type: "blob", compression: EXPORT_ZIP_COMPRESSION });
  }
  await saveBlob(blob, filename);
  els.status.textContent = `已交给浏览器下载 ${filename}`;
  return true;
}

async function prepareDownloadZip(blob, filename) {
  // 单个成品直接保存原始文件；只有明确生成的 ZIP 才附带可编辑原稿。
  if (!/\.zip$/i.test(filename)) return { blob, filename };
  if (!window.JSZip) throw new Error("ZIP 组件未加载，请刷新页面后下载。");
  const zip = await window.JSZip.loadAsync(blob);
  if (Object.keys(zip.files).some((path) => /(?:^|\/)manifest\.json$/.test(path))) return { blob, filename };
  // 发布图片/实况包同时包含可编辑原稿，同一个 ZIP 可直接导入复用。
  saveState();
  const project = state.projects.find((item) => item.id === state.currentProjectId);
  if (project && !isBuiltInProject(project)) {
    const root = `原稿/${projectFolderName(project)}`;
    // 发布包只需恢复当前正文；历史未使用的附件留在工作稿与完整原稿备份中。
    const publication = { ...project, data: { ...project.data, images: referencedProjectImages(project) } };
    await writePortableProject(publication, (path, value) => zip.file(`${root}/${path}`, value));
  }
  return {
    blob: await zip.generateAsync({ type: "blob", compression: "STORE", streamFiles: true }),
    filename,
  };
}

async function saveBlob(blob, filename, writable = null) {
  ({ blob, filename } = await prepareDownloadZip(blob, filename));
  if (writable) {
    await writable.write(blob);
    await writable.close();
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.download = filename;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const HTML2CANVAS_COLOR_PROPERTIES = [
  ["color", "color"],
  ["background-color", "backgroundColor"],
  ["border-top-color", "borderTopColor"],
  ["border-right-color", "borderRightColor"],
  ["border-bottom-color", "borderBottomColor"],
  ["border-left-color", "borderLeftColor"],
  ["outline-color", "outlineColor"],
  ["text-decoration-color", "textDecorationColor"],
];

function resolveExportColor(value, context) {
  const source = String(value || "").trim();
  if (!/\bcolor\(/i.test(source) || !context) return source;

  // html2canvas 1.x 不能解析浏览器已计算出的 color(srgb …)；
  // Canvas 2D 能识别同一颜色，把它读取为普通 rgba 后再交给 html2canvas。
  context.clearRect(0, 0, 1, 1);
  context.fillStyle = "#010203";
  context.fillStyle = source;
  if (context.fillStyle === "#010203" && source !== "#010203") return source;
  context.fillRect(0, 0, 1, 1);
  const [red, green, blue, alpha] = context.getImageData(0, 0, 1, 1).data;
  return `rgba(${red}, ${green}, ${blue}, ${Math.round((alpha / 255) * 10000) / 10000})`;
}

function normalizeArticleExportColors(clonedDocument) {
  const article = clonedDocument.querySelector(".article-preview");
  const clonedWindow = clonedDocument.defaultView;
  const colorCanvas = clonedDocument.createElement("canvas");
  colorCanvas.width = 1;
  colorCanvas.height = 1;
  const colorContext = colorCanvas.getContext("2d", { willReadFrequently: true });
  if (!article || !clonedWindow || !colorContext) return;

  [article, ...article.querySelectorAll("*")].forEach((element) => {
    const computed = clonedWindow.getComputedStyle(element);
    HTML2CANVAS_COLOR_PROPERTIES.forEach(([property, computedProperty]) => {
      const source = computed[computedProperty];
      const normalized = resolveExportColor(source, colorContext);
      if (normalized && normalized !== source) element.style.setProperty(property, normalized);
    });
  });
}

async function downloadArticleImage() {
  if (blockBuiltInGuideDownload()) return;
  const settings = readForm();
  if (state.appMode !== "article") {
    state.appMode = "article";
    updateAppMode();
  }
  renderArticlePreview(settings);

  const article = els.pages.querySelector(".article-preview");
  if (!article) {
    els.status.textContent = "长文生成失败，请先检查内容";
    return;
  }

  if (!window.html2canvas) {
    els.status.textContent = "长图下载组件未加载，请刷新页面后重试";
    return;
  }

  const filename = await requestExportFilename(defaultExportFilename("png", "-长图"), "下载一张高清 PNG 长图；可编辑原稿可在下载菜单中单独保存。");
  if (!filename) return;

  if (!beginExportProgress("main", {
    title: "正在生成长文图片",
    detail: "正在准备完整文章画面…",
    value: 5,
  })) return;

  try {
    updateExportProgress("main", { title: "正在生成高清长图", detail: "正在绘制完整文章…", value: 18 });
    els.status.textContent = "正在生成长图...";
    updateExportProgress("main", { title: "正在渲染完整长文", detail: "正在合成长文主题、文字和图片…", value: 42 });
    const canvas = await window.html2canvas(article, {
      // 编辑/导出按钮只是预览里的操作入口，不该被印进长图。
      ignoreElements: (node) => node.classList?.contains("article-live-actions"),
      // 导出副本里将 color-mix() 计算出的 color(srgb …) 转成 rgba，
      // 避免 html2canvas 1.x 在新版浏览器中报“不支持 color()”。
      onclone: normalizeArticleExportColors,
      backgroundColor: null,
      scale: Math.min(2, window.devicePixelRatio || 1),
      useCORS: true,
      imageTimeout: 15000,
      width: article.scrollWidth,
      height: article.scrollHeight,
      windowWidth: Math.max(document.documentElement.clientWidth, article.scrollWidth),
      windowHeight: Math.max(document.documentElement.clientHeight, article.scrollHeight),
    });
    updateExportProgress("main", { title: "正在生成 PNG", detail: "长文画面已渲染，正在转换为高清图片…", value: 82 });
    const blob = await canvasToLosslessPngBlob(canvas);
    if (!blob) throw new Error("长图生成失败，请调整内容后再试");
    updateExportProgress("main", { title: "正在保存长图", detail: "图片已经生成，正在写入下载位置…", value: 96 });
    await saveBlob(blob, filename);
    els.status.textContent = `已交给浏览器下载 ${filename}`;
    finishExportProgress("main", { title: "长图下载完成", detail: els.status.textContent });
  } catch (error) {
    els.status.textContent = error?.message || "长图下载失败，请稍后重试";
    finishExportProgress("main", { success: false, title: "长图下载失败", detail: els.status.textContent });
  }
}

function canvasToLosslessPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("图片生成失败，请刷新页面后重试。"));
      }, EXPORT_IMAGE_MIME);
    } catch (error) {
      if (error?.name === "SecurityError" || /tainted canvas/i.test(String(error?.message || ""))) {
        reject(new Error("当前内容包含浏览器不允许导出的网络图片。请重新上传头像或相关图片后再试。"));
        return;
      }
      reject(error);
    }
  });
}

// 实况合成时 ffmpeg 会把卡片缩到 1080x1440 再叠视频，所以按 1728x2304 上传纯属浪费：
// 云端要多传约 3MB，runner 还要再下载一次。这里先缩到成片尺寸，画质与服务端缩放等价。
function canvasToLivePagePngBlob(canvas) {
  const target = document.createElement("canvas");
  target.width = LIVE_PAGE_WIDTH;
  target.height = LIVE_PAGE_HEIGHT;
  const context = target.getContext("2d");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(canvas, 0, 0, LIVE_PAGE_WIDTH, LIVE_PAGE_HEIGHT);
  return canvasToLosslessPngBlob(target);
}

async function isZipBlob(blob) {
  const header = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  return header[0] === 0x50 && header[1] === 0x4b && (header[2] === 0x03 || header[2] === 0x05 || header[2] === 0x07);
}

async function downloadCanvasesIndividually(baseName, onProgress = null) {
  for (const [index, canvas] of state.canvases.entries()) {
    const filename = `${baseName}-${String(index + 1).padStart(2, "0")}.png`;
    await downloadCanvas(canvas, filename);
    onProgress?.(index + 1, state.canvases.length);
  }
}

async function prepareStaticCanvasSubset(entries, onProgress = null, baseName = "layout-page") {
  if (!entries.length) return null;
  const files = [];
  for (const [index, canvas] of entries) {
    const blob = await canvasToLosslessPngBlob(canvas);
    if (!blob) throw new Error(`第 ${index + 1} 页 PNG 生成失败。`);
    files.push({ blob, filename: `${baseName}-${String(index + 1).padStart(2, "0")}.png`, pageIndex: index });
    onProgress?.({ type: "page", pageIndex: index, completed: files.length, total: entries.length });
  }
  if (!window.JSZip) {
    return { type: "files", files, count: entries.length };
  }
  const zip = new window.JSZip();
  for (const file of files) {
    zip.file(file.filename, file.blob);
  }
  onProgress?.({ type: "archive", completed: files.length, total: entries.length });
  const blob = await zip.generateAsync({
    type: "blob",
    compression: EXPORT_ZIP_COMPRESSION,
    mimeType: "application/zip",
  });
  if (!(await isZipBlob(blob))) throw new Error("普通图片压缩包生成异常。");
  return { type: "zip", blob, filename: "graphic-layout-static-pages.zip", files, count: entries.length };
}

async function downloadAll() {
  if (blockBuiltInGuideDownload()) return;
  if (!state.canvases.length) return;
  const entries = state.canvases.map((canvas, index) => [index, canvas]);
  const liveEntries = entries.filter(([, canvas]) => liveImageHitsForCanvas(canvas).length);
  if (liveEntries.length && needsLivePhotoStaticFallback()) {
    showOnlineLivePhotoFallback(entries);
    return;
  }
  if (liveEntries.length) {
    showPendingLivePhotoBatchHandoff(entries);
    return;
  }
  if (entries.length === 1) {
    await exportCanvasAutomatically(entries[0][1], "", 0);
    return;
  }
  const zipFilename = await requestExportFilename(defaultExportFilename("zip"), `${entries.length} 张高清 PNG 图片，按页序打包，并附带可编辑原稿。`);
  if (!zipFilename) return;
  const baseName = zipFilename.replace(/\.zip$/i, "");
  if (!beginExportProgress("main", {
    title: "正在准备批量导出",
    detail: "正在识别普通图片和 Live Photo…",
    value: 5,
  })) return;

  if (!window.JSZip) {
    els.status.textContent = "ZIP 组件未加载，请刷新页面后下载。";
    finishExportProgress("main", { success: false, title: "ZIP 组件未加载", detail: els.status.textContent });
    return;
  }

  els.status.textContent = "正在打包图片...";
  try {
    const zip = new window.JSZip();
    for (const [index, canvas] of state.canvases.entries()) {
      updateExportProgress("main", {
        title: `正在生成高清图片 ${index + 1}/${state.canvases.length}`,
        detail: `正在处理第 ${index + 1} 页…`,
        current: index,
        total: state.canvases.length,
        value: 10 + (index / state.canvases.length) * 65,
      });
      const blob = await canvasToLosslessPngBlob(canvas);
      if (!blob) {
        els.status.textContent = "图片生成失败，请调整内容后再试";
        finishExportProgress("main", { success: false, title: "图片生成失败", detail: els.status.textContent });
        return;
      }
      const filename = `${baseName}-${String(index + 1).padStart(2, "0")}.png`;
      zip.file(filename, blob);
      updateExportProgress("main", {
        title: `已生成高清图片 ${index + 1}/${state.canvases.length}`,
        detail: `第 ${index + 1} 页已经处理完成。`,
        current: index + 1,
        total: state.canvases.length,
        value: 10 + ((index + 1) / state.canvases.length) * 65,
      });
    }
    updateExportProgress("main", { title: "正在压缩下载文件", detail: "所有图片已经生成，正在创建 ZIP 压缩包…", value: 85 });
    const blob = await zip.generateAsync({
      type: "blob",
      compression: EXPORT_ZIP_COMPRESSION,
      mimeType: "application/zip",
    });

    if (!(await isZipBlob(blob))) {
      els.status.textContent = "打包文件异常，已改为逐张下载";
      await downloadCanvasesIndividually(baseName);
      finishExportProgress("main", { success: false, title: "ZIP 打包异常", detail: "已改为逐张下载图片。" });
      return;
    }

    updateExportProgress("main", { title: "正在保存批量文件", detail: "ZIP 已生成，正在交给浏览器下载…", value: 96 });
    await saveBlob(blob, zipFilename);
    els.status.textContent = `已下载 ${zipFilename}，包含 ${state.canvases.length} 张图片与可编辑原稿`;
    finishExportProgress("main", { title: "批量下载完成", detail: els.status.textContent });
  } catch (error) {
    console.error(error);
    els.status.textContent = "打包失败，已改为逐张下载";
    await downloadCanvasesIndividually(baseName);
    finishExportProgress("main", { success: false, title: "批量打包失败", detail: "已尝试改为逐张下载图片。" });
  }
}

const requestRender = debounce(render, 120);

function positionToolPopover(menu) {
  const popover = menu.querySelector(".tool-popover");
  if (!popover) return;

  popover.style.left = "";
  popover.style.right = "";

  if (window.matchMedia("(max-width: 620px)").matches) return;

  const margin = 12;
  const menuRect = menu.getBoundingClientRect();
  const popoverRect = popover.getBoundingClientRect();
  let left = 0;

  const overflowRight = menuRect.left + popoverRect.width - (window.innerWidth - margin);
  if (overflowRight > 0) left -= overflowRight;

  const overflowLeft = menuRect.left + left - margin;
  if (overflowLeft < 0) left -= overflowLeft;

  popover.style.left = `${Math.round(left)}px`;
}

function positionOpenToolPopovers() {
  document.querySelectorAll(".tool-menu[open]").forEach(positionToolPopover);
}

function bindEvents() {
  els.exportNameClose.addEventListener("click", () => els.exportNameDialog.close(""));
  els.exportNameCancel.addEventListener("click", () => els.exportNameDialog.close(""));
  els.exportNameInput.addEventListener("input", () => { els.exportNameError.textContent = ""; });
  els.exportNameForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const base = sanitizeExportBaseName(els.exportNameInput.value);
    if (!base) {
      els.exportNameError.textContent = "请填写有效的文件名。";
      els.exportNameInput.focus();
      return;
    }
    els.exportNameDialog.close(`${base}${els.exportNameExtension.textContent}`);
  });
  document.querySelectorAll(".tool-menu").forEach((menu) => {
    const summary = menu.querySelector("summary");
    const popover = menu.querySelector(".tool-popover");
    summary?.addEventListener("click", () => {
      if (menu.open) return;
      document.querySelectorAll(".tool-menu").forEach((other) => {
        if (other !== menu) other.open = false;
      });
    });
    menu.addEventListener("toggle", () => {
      if (!menu.open) return;
      document.querySelectorAll(".tool-menu").forEach((other) => {
        if (other !== menu) other.open = false;
      });
      requestAnimationFrame(() => positionToolPopover(menu));
    });
  });

  document.addEventListener("pointerdown", (event) => {
    if (event.target.closest?.(".tool-menu, .selection-toolbar")) return;
    document.querySelectorAll(".tool-menu[open]").forEach((menu) => {
      menu.open = false;
    });
    hideSelectionToolbar();
  });

  window.addEventListener("resize", positionOpenToolPopovers);
  window.addEventListener("resize", applyPanelLayout);
  window.addEventListener("resize", scheduleCardPreviewRefresh);
  window.visualViewport?.addEventListener("resize", scheduleCardPreviewRefresh);
  window.visualViewport?.addEventListener("scroll", scheduleCardPreviewRefresh);
  watchCardPreviewDensity();

  els.panelResizers.forEach((resizer) => {
    resizer.addEventListener("pointerdown", startPanelResize);
  });

  document.querySelectorAll(".toolbar [data-format]").forEach((button) => {
    button.addEventListener("click", () => {
      wrapSelection(button.dataset.format);
      button.closest(".tool-menu")?.removeAttribute("open");
    });
  });

  els.modeButtons.forEach((button) => {
    button.addEventListener("click", (event) => setAppMode(event.currentTarget.dataset.appMode));
  });

  els.articleThemeButtons.forEach((button) => {
    button.addEventListener("click", (event) => setArticleOption("theme", event.currentTarget.dataset.articleTheme));
  });
  els.articleFontButtons.forEach((button) => {
    button.addEventListener("click", (event) => setArticleOption("font", event.currentTarget.dataset.articleFont));
  });
  els.articleSizeButtons.forEach((button) => {
    button.addEventListener("click", (event) => setArticleOption("size", event.currentTarget.dataset.articleSize));
  });
  els.articleColorButtons.forEach((button) => {
    button.addEventListener("click", (event) => setArticleOption("color", event.currentTarget.dataset.articleColor));
  });

  els.content.addEventListener("input", () => {
    scheduleTextHistoryCommit();
    requestRender();
    hideSelectionToolbar();
  });
  els.content.addEventListener("keydown", handleTextShortcut);
  document.addEventListener("keydown", handlePreviewImageDeleteKey);
  els.content.addEventListener("paste", handleEditorPaste);
  els.content.addEventListener("dragover", (event) => {
    if (Array.from(event.dataTransfer?.types || []).includes("Files")) event.preventDefault();
  });
  els.content.addEventListener("drop", handleEditorDrop);

  [
    els.displayName,
    els.handle,
    els.textColor,
    els.accentColor,
    els.bgColor,
    els.fontSize,
    els.lineHeight,
    els.zhFont,
    els.enFont,
    els.imageHeight,
    els.imageMarginTop,
    els.imageMarginBottom,
    els.articleImageMarginTop,
    els.articleImageMarginBottom,
  ].filter(Boolean).forEach((input) => {
    input.addEventListener("input", requestRender);
    input.addEventListener("change", requestRender);
  });

  els.inlineColor.addEventListener("input", () => {
    updatePendingCustomColor("color", els.inlineColor.value);
  });
  els.inlineBgColor.addEventListener("input", () => {
    updatePendingCustomColor("bg", els.inlineBgColor.value);
  });
  els.inlineColor.addEventListener("change", () => updatePendingCustomColor("color", els.inlineColor.value));
  els.inlineBgColor.addEventListener("change", () => updatePendingCustomColor("bg", els.inlineBgColor.value));
  document.addEventListener("pointerdown", handleSelectionInteractionStart, true);
  document.addEventListener("touchstart", handleSelectionInteractionStart, { capture: true, passive: true });
  document.addEventListener("selectionchange", () => {
    if (document.activeElement === els.content) claimTextareaSelection();
    if (!textareaSelectionCanShowToolbar()) {
      hideSelectionToolbar();
      return;
    }
    scheduleSelectionToolbar();
  });
  els.content.addEventListener("focus", () => claimTextareaSelection());
  els.content.addEventListener("select", () => {
    claimTextareaSelection();
    rescheduleSelectionToolbar();
  });
  els.content.addEventListener("mouseup", () => {
    claimTextareaSelection();
    rescheduleSelectionToolbar();
  });
  els.content.addEventListener("touchend", finishTouchSelection, { passive: true });
  els.content.addEventListener("touchcancel", finishTouchSelection, { passive: true });
  els.content.addEventListener("contextmenu", () => {
    claimTextareaSelection({ touch: true });
    finishTouchSelection();
  });
  els.content.addEventListener("keyup", (event) => {
    const key = event.key || "";
    if (event.shiftKey || key.startsWith("Arrow") || key === "Home" || key === "End" || (event.metaKey || event.ctrlKey) && key.toLowerCase() === "a") {
      claimTextareaSelection();
      rescheduleSelectionToolbar();
    }
  });
  els.content.addEventListener("focusout", (event) => {
    if (event.relatedTarget && els.selectionToolbar.contains(event.relatedTarget)) return;
    if (Date.now() < touchSelectionGraceUntil || Date.now() < selectionToolbarInteractionUntil) {
      window.setTimeout(scheduleSelectionToolbar, 180);
      return;
    }
    textareaOwnsSelection = false;
    hideSelectionToolbar();
  });
  els.content.addEventListener("scroll", hideSelectionToolbar);
  els.selectionColorBtn?.addEventListener("mousedown", keepTextareaSelection);
  els.selectionBgColorBtn?.addEventListener("mousedown", keepTextareaSelection);
  els.selectionUnderlineBtn?.addEventListener("mousedown", keepTextareaSelection);
  document.querySelectorAll("[data-custom-color-toggle]").forEach((summary) => {
    summary.addEventListener("mousedown", keepTextareaSelection);
  });
  document.querySelectorAll(".selection-custom-color-disclosure").forEach((details) => {
    details.addEventListener("toggle", () => {
      if (!details.open || els.selectionToolbar?.hidden) return;
      window.requestAnimationFrame(showSelectionToolbar);
    });
  });
  document.querySelectorAll(".selection-toolbar [data-format]").forEach((button) => {
    button.addEventListener("mousedown", keepTextareaSelection);
    button.addEventListener("click", () => {
      wrapSelection(button.dataset.format);
      if (button.dataset.format?.startsWith("underline-")) setSelectionPalette(null, false);
    });
  });
  els.selectionColorBtn?.addEventListener("click", () => {
    setSelectionPalette("color", els.selectionColorPalette.hidden);
  });
  els.selectionBgColorBtn?.addEventListener("click", () => {
    setSelectionPalette("bg", els.selectionBgPalette.hidden);
  });
  els.selectionUnderlineBtn?.addEventListener("click", () => {
    setSelectionPalette("underline", els.selectionUnderlinePalette.hidden);
  });
  els.selectionCustomColor?.addEventListener("input", () => {
    updatePendingCustomColor("color", els.selectionCustomColor.value);
  });
  els.selectionCustomColor?.addEventListener("change", () => {
    updatePendingCustomColor("color", els.selectionCustomColor.value);
  });
  els.selectionCustomBg?.addEventListener("input", () => {
    updatePendingCustomColor("bg", els.selectionCustomBg.value);
  });
  els.selectionCustomBg?.addEventListener("change", () => {
    updatePendingCustomColor("bg", els.selectionCustomBg.value);
  });
  document.querySelectorAll("[data-custom-color-action]").forEach((button) => {
    button.addEventListener("mousedown", keepTextareaSelection);
    button.addEventListener("click", () => {
      applyCustomColorChoice(button.dataset.colorKind, button.dataset.colorSave === "true");
    });
  });
  document.querySelectorAll("[data-clear-inline-style]").forEach((button) => {
    button.addEventListener("mousedown", keepTextareaSelection);
    button.addEventListener("click", () => {
      const kind = button.dataset.clearInlineStyle;
      if (!removeColorFromSelection(kind)) return;
      if (kind === "color") els.colorMenu.open = false;
      else els.bgColorMenu.open = false;
      setSelectionPalette(null, false);
    });
  });
  buildSelectionSwatches("color");
  buildSelectionSwatches("bg");
  els.contentImage.addEventListener("change", handleContentImage);
  els.copyPlainText?.addEventListener("click", () => void copyPlainTextToClipboard());
  els.emojiMenu?.addEventListener("toggle", () => {
    if (els.emojiMenu.open) buildEmojiGrid();
  });
  els.contentVideo.addEventListener("change", handleLivePhotoVideo);
  els.txtCardToolbarBtn?.addEventListener("click", () => openTxtCardModal(""));
  els.txtCardClose?.addEventListener("click", closeTxtCardModal);
  els.txtCardCancel?.addEventListener("click", closeTxtCardModal);
  els.txtCardModal?.addEventListener("click", (event) => {
    if (event.target === els.txtCardModal) closeTxtCardModal();
  });
  els.txtCardForm?.addEventListener("submit", (event) => void applyStandaloneTxtCard(event));
  els.txtCardFileInput?.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void handleStandaloneTxtFilePick(file);
  });
  [
    els.txtCardNameInput,
    els.txtCardTagInput,
    els.txtCardContentInput,
    els.txtCardRemarkInput,
  ].filter(Boolean).forEach((el) => el.addEventListener("input", refreshTxtCardModalPreview));
  els.txtCardShowPreview?.addEventListener("change", refreshTxtCardModalPreview);
  els.txtCardPresetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (els.txtCardRemarkInput) els.txtCardRemarkInput.value = btn.dataset.standaloneTxtPreset || "";
      refreshTxtCardModalPreview();
    });
  });
  els.connectObsidianVault?.addEventListener("click", connectObsidianVault);
  els.syncObsidianVault?.addEventListener("click", syncCurrentNoteToObsidian);
  els.obsidianVaultFolder?.addEventListener("change", handleObsidianVaultFolder);
  els.applyImageWidth?.addEventListener("click", applyImageWidthToAll);
  els.applyFixedImageSize?.addEventListener("click", applyFixedImageSizeToAll);
  els.avatarInput.addEventListener("change", handleAvatar);
  els.cropAvatar.addEventListener("click", () => openCropper("avatar"));
  els.cropClose.addEventListener("click", closeCropper);
  els.cropApply.addEventListener("click", applyCropper);
  els.cropReset.addEventListener("click", resetCropperTarget);
  els.cropModal.addEventListener("click", (event) => {
    if (event.target === els.cropModal) closeCropper();
  });
  els.pairClose?.addEventListener("click", cancelPairEditor);
  els.pairDone?.addEventListener("click", commitPairEditor);
  els.pairDropLeft?.addEventListener("click", () => removePairImage("left"));
  els.pairDropRight?.addEventListener("click", () => removePairImage("right"));
  els.pairSwap?.addEventListener("click", swapPairImages);
  els.pairCropLeft?.addEventListener("click", () => void openCropper("image", pairEditor.leftId));
  els.pairCropRight?.addEventListener("click", () => void openCropper("image", pairEditor.rightId));
  els.pairRatioButtons.forEach((button) => {
    button.addEventListener("click", () => setPairRatio(button.dataset.pairRatio));
  });
  els.pairModal?.addEventListener("click", (event) => {
    if (event.target === els.pairModal) cancelPairEditor();
  });
  els.wechatModal.addEventListener("click", (event) => {
    if (event.target === els.wechatModal) closeWechatModal();
  });
  els.livePhotoModal.addEventListener("click", (event) => {
    if (event.target === els.livePhotoModal) closeLivePhotoModal();
  });
  els.accountModal.addEventListener("click", (event) => {
    if (event.target === els.accountModal) closeAccountModal();
  });
  els.feedbackModal?.addEventListener("click", (event) => {
    if (event.target === els.feedbackModal) closeFeedbackModal();
  });
  els.welcomeBackModal?.addEventListener("click", (event) => {
    if (event.target === els.welcomeBackModal) closeWelcomeBack();
  });
  els.livePhotoHandoffModal.addEventListener("click", (event) => {
    if (event.target === els.livePhotoHandoffModal) closeLivePhotoHandoff();
  });
  els.wechatClose.addEventListener("click", closeWechatModal);
  els.wechatCancel.addEventListener("click", closeWechatModal);
  els.wechatTitle.addEventListener("input", updateWechatConfirmState);
  els.wechatCover.addEventListener("change", handleWechatCover);
  els.wechatConfirm.addEventListener("click", syncArticleToWechatDraft);
  els.livePhotoClose.addEventListener("click", closeLivePhotoModal);
  els.livePhotoCancel.addEventListener("click", closeLivePhotoModal);
  els.livePhotoHandoffClose.addEventListener("click", closeLivePhotoHandoff);
  els.livePhotoHandoffCancel.addEventListener("click", closeLivePhotoHandoff);
  els.livePhotoHandoffReveal.addEventListener("click", revealLivePhotoHandoff);
  els.livePhotoHandoffAirdrop.addEventListener("click", airdropLivePhotoHandoff);
  els.livePhotoHandoffDownload.addEventListener("click", downloadLivePhotoBatch);
  els.onboardingSkip.addEventListener("click", exitOnboardingToBlank);
  els.onboardingNext.addEventListener("click", advanceOnboarding);
  els.welcomeBackClose?.addEventListener("click", () => closeWelcomeBack());
  els.welcomeBackDirect?.addEventListener("click", () => closeWelcomeBack());
  els.welcomeBackTour?.addEventListener("click", () => closeWelcomeBack({ startTour: true }));
  els.account.addEventListener("click", toggleAccountMenu);
  els.feedback?.addEventListener("click", openFeedbackModal);
  els.feedbackClose?.addEventListener("click", closeFeedbackModal);
  els.feedbackCancel?.addEventListener("click", closeFeedbackModal);
  els.feedbackForm?.addEventListener("submit", submitFeedback);
  els.feedbackCopy?.addEventListener("click", copyFeedbackEmailDraft);
  els.feedbackEmail?.addEventListener("click", () => {
    updateFeedbackEmailLink();
    setFeedbackNotice("请在打开的邮件应用中发送反馈。截图需手动添加；如果没有打开邮件应用，可先复制反馈内容。");
  });
  els.feedbackMessage?.addEventListener("input", handleFeedbackFieldInput);
  els.feedbackContact?.addEventListener("input", handleFeedbackFieldInput);
  els.feedbackImageInput?.addEventListener("change", (event) => addFeedbackFiles(event.target.files));
  els.feedbackUploadDropzone?.addEventListener("dragenter", (event) => {
    event.preventDefault();
    els.feedbackUploadDropzone.classList.add("is-dragging");
  });
  els.feedbackUploadDropzone?.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  });
  els.feedbackUploadDropzone?.addEventListener("dragleave", (event) => {
    if (!els.feedbackUploadDropzone.contains(event.relatedTarget)) {
      els.feedbackUploadDropzone.classList.remove("is-dragging");
    }
  });
  els.feedbackUploadDropzone?.addEventListener("drop", (event) => {
    event.preventDefault();
    els.feedbackUploadDropzone.classList.remove("is-dragging");
    addFeedbackFiles(event.dataTransfer?.files);
  });
  els.accountMenuLogin?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openAccountModal();
  });
  els.accountMenuManage?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openAccountModal();
  });
  els.accountMenuSwitch?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openAccountModal();
  });
  els.accountMenuAdd?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    startAddingAccount();
  });
  els.accountMenuSignOut?.addEventListener("click", signOutAccount);
  els.accountMenuWhatsNew?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    closeAccountMenu();
    startWhatsNewTour();
  });
  els.portableExport?.addEventListener("click", () => void runPortableAction(els.portableExport, exportPortableProject));
  els.portableImportOpen?.addEventListener("click", () => openPortableImportModal("link"));
  els.importModeTabButtons.forEach((btn) => {
    btn.addEventListener("click", () => switchImportModalTab(btn.dataset.importTab));
  });
  els.feishuLinkFetchBtn?.addEventListener("click", () => void fetchAndAdaptFromLink());
  els.feishuLinkInput?.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void fetchAndAdaptFromLink();
    }
  });
  els.markdownFileInput?.addEventListener("change", (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length) void handleMarkdownFilesUpload(files);
  });
  els.feishuRawPasteInput?.addEventListener("paste", handleFeishuRawPasteEvent);
  els.feishuRawPasteInput?.addEventListener("input", () => {
    const raw = els.feishuRawPasteInput.value;
    feishuImportState.pendingAssets.clear();
    feishuImportState.pendingTxtCards.clear();
    feishuImportState.sourcePayload = {
      sourceType: "feishu-markdown",
      title: "",
      content: raw,
    };
    adaptCurrentImportSource();
  });
  [
    els.feishuRuleTitleMode,
    els.feishuRuleHeadingCap,
    els.feishuRuleCalloutMode,
    els.feishuRuleLinkMode,
    els.feishuRuleKeepHighlight,
    els.feishuRuleKeepColor,
    els.feishuRuleKeepUnderline,
    els.feishuRuleTodoEmoji,
    els.feishuRuleCompactBlank,
  ].filter(Boolean).forEach((control) => {
    control.addEventListener("change", () => adaptCurrentImportSource());
  });
  els.feishuCustomReplaceInput?.addEventListener("input", () => adaptCurrentImportSource());
  els.feishuResetRulesBtn?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const defaults = defaultFeishuAdaptRules();
    applyFeishuRulesToUi(defaults);
    saveStoredFeishuAdaptRules(defaults);
    adaptCurrentImportSource();
  });
  els.feishuAdaptedPreviewInput?.addEventListener("input", () => {
    feishuImportState.previewDirtyByUser = true;
    refreshFeishuAdaptStats();
    updateFeishuImportButtonsState();
  });
  els.feishuInsertAtCursorBtn?.addEventListener("click", () => void insertAdaptedContentAtCursor());
  els.feishuImportNewDraftBtn?.addEventListener("click", () => void importAdaptedContentAsNewDraft());
  els.portableImportClose?.addEventListener("click", closePortableImportModal);
  els.portableImportModal?.addEventListener("click", (event) => {
    if (event.target === els.portableImportModal) closePortableImportModal();
  });
  els.portableImportZip?.addEventListener("click", () => els.portableImportZipInput.click());
  els.portableImportZipInput?.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void previewPortableImport(() => inspectPortableZip(file), file.name, true);
  });
  els.portableImportFolder.hidden = true;
  els.portableImportFolder?.addEventListener("click", () => els.portableImportFolderInput.click());
  els.portableImportFolderInput?.addEventListener("change", (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (files.length) void previewPortableImport(() => inspectPortableFolder(files), files[0].webkitRelativePath.split("/")[0]);
  });
  els.portableImportChoiceSelect?.addEventListener("change", (event) => {
    selectPortableImportOption(Number(event.target.value));
  });
  els.portableImportDropzone?.addEventListener("dragover", (event) => {
    event.preventDefault();
    els.portableImportDropzone.classList.add("is-dragging");
  });
  els.portableImportDropzone?.addEventListener("dragleave", () => els.portableImportDropzone.classList.remove("is-dragging"));
  els.portableImportDropzone?.addEventListener("drop", (event) => void handlePortableImportDrop(event));
  els.portableImportConfirm?.addEventListener("click", () => void confirmPortableImport());
  els.cloudMigration?.addEventListener("click", openCloudMigrationModal);
  els.migrationTestOpen?.addEventListener("click", openMigrationTestLogin);
  els.migrationTestSignOut?.addEventListener("click", () => void signOutMigrationTest());
  els.migrationTestClose?.addEventListener("click", closeMigrationTestLogin);
  els.migrationTestModal?.addEventListener("click", (event) => {
    if (event.target === els.migrationTestModal) closeMigrationTestLogin();
  });
  els.migrationTestEmailForm?.addEventListener("submit", (event) => void signInMigrationTestWithEmail(event));
  els.migrationTestSignInMode?.addEventListener("click", () => setMigrationTestAuthMode("signin"));
  els.migrationTestSignUpMode?.addEventListener("click", () => setMigrationTestAuthMode("signup"));
  els.migrationTestGoogle?.addEventListener("click", () => void signInMigrationTestWithGoogle());
  els.cloudMigrationClose?.addEventListener("click", closeCloudMigrationModal);
  els.cloudMigrationRefresh?.addEventListener("click", () => void refreshCloudMigrationList());
  els.cloudMigrationAll?.addEventListener("click", () => void migrateAllCloudProjects());
  els.cloudMigrationBrowserDownload?.addEventListener("click", () => void migrateAllCloudProjects({ browserDownload: true }));

  els.cloudMigrationModal?.addEventListener("click", (event) => {
    if (event.target === els.cloudMigrationModal) closeCloudMigrationModal();
  });
  els.cloudMigrationList?.addEventListener("click", async (event) => {
    const button = event.target.closest("button[data-cloud-project-id]");
    if (!button || cloudState.migrationBusy) return;
    const project = cloudState.legacyProjects.find((item) => item.id === button.dataset.cloudProjectId);
    if (!project) return;
    setMigrationBusy(true);
    try {
      await runPortableAction(button, async () => {
        els.cloudMigrationStatus.textContent = `正在整理：${project.title}`;
        try {
          await exportPortableProject(project);
          els.cloudMigrationStatus.textContent = `${projectFolderName(project)}.zip 已交给浏览器下载；请在下载目录核对。`;
        } catch (error) {
          els.cloudMigrationStatus.textContent = error?.message || "旧稿下载失败。";
          throw error;
        }
      });
    } finally {
      setMigrationBusy(false);
    }
  });
  els.maintenanceWelcomeStart?.addEventListener("click", () => {
    finishMaintenanceWelcome();
    void chooseGuestMode();
  });
  els.maintenanceWelcomeMigrate?.addEventListener("click", () => {
    finishMaintenanceWelcome();
    openMigrationTestLogin();
  });
  els.maintenanceWelcomeAccount?.addEventListener("click", () => {
    finishMaintenanceWelcome();
    chooseLoginMode();
  });
  els.entryChoiceMigration?.addEventListener("click", openMigrationTestLogin);
  els.chooseGuest?.addEventListener("click", () => void chooseGuestMode());
  els.chooseLogin?.addEventListener("click", chooseLoginMode);
  els.accountClose.addEventListener("click", closeAccountModal);
  els.accountGuestFallback?.addEventListener("click", async () => {
    accountAuthAddMode = false;
    els.accountModal.classList.add("hidden");
    await chooseGuestMode();
  });
  els.accountAuthForm.addEventListener("submit", submitAccountAuth);
  els.accountSignInMode.addEventListener("click", () => setAccountAuthMode("signin"));
  els.accountSignUp.addEventListener("click", () => setAccountAuthMode("signup"));
  els.accountPasswordToggle?.addEventListener("click", () => {
    setAccountPasswordVisible(els.accountPassword.type === "password");
    els.accountPassword.focus();
  });
  els.accountResendConfirmation.addEventListener("click", resendAccountConfirmation);
  els.accountForgotPassword?.addEventListener("click", () => void requestPasswordReset());
  els.accountGoogle?.addEventListener("click", () => void signInWithGoogleAccount());
  els.accountSignOut.addEventListener("click", signOutAccount);
  els.accountAddAnother?.addEventListener("click", () => startAddingAccount());
  els.accountImportLocal.addEventListener("click", importLocalProjectsToAccount);
  document.addEventListener("pointerdown", (event) => {
    if (accountMenuIsOpen() && !els.accountDock?.contains(event.target)) closeAccountMenu();
    if (els.downloadMenu?.open && !els.downloadMenu.contains(event.target)) els.downloadMenu.open = false;
  });
  window.addEventListener("pageshow", (event) => {
    // 从 Google 页面点返回时，Safari/Chrome 可能恢复原页而不重新执行初始化。
    if (event.persisted) restoreCancelledGoogleOAuth();
  });
  window.addEventListener("resize", positionOnboardingStep);
  window.visualViewport?.addEventListener("resize", positionOnboardingStep);
  window.visualViewport?.addEventListener("scroll", positionOnboardingStep);
  window.addEventListener("scroll", positionOnboardingStep, true);
  els.livePhotoForm.addEventListener("submit", applyLivePhotoAsset);
  els.livePhotoVideoInput.addEventListener("change", handleLivePhotoVideo);
  els.livePhotoGridBatchInput?.addEventListener("change", handleLivePhotoVideo);
  els.livePhotoSlotFileInput?.addEventListener("change", handleLivePhotoVideo);
  els.livePhotoModeButtons.forEach((button) => {
    button.addEventListener("click", () => setLivePhotoMode(button.dataset.liveMode));
  });
  els.livePhotoLabelPosButtons.forEach((button) => {
    button.addEventListener("click", () => setLivePhotoLabelPosition(button.dataset.liveLabelPos));
  });
  els.livePhotoFillNamesBtn?.addEventListener("click", fillLivePhotoLabelsFromFilenames);
  els.livePhotoSlotLabelInputs.forEach((input) => {
    input.addEventListener("input", () => {
      const idx = Number(input.dataset.slotLabel);
      if (livePhotoState.slots[idx]) livePhotoState.slots[idx].label = input.value.trim().slice(0, 48);
      renderLivePhotoGridSlotsUi();
      drawLivePhotoGridOverview();
    });
  });
  els.livePhotoSingleLabelInput?.addEventListener("input", () => {
    livePhotoState.singleLabel = els.livePhotoSingleLabelInput.value.trim().slice(0, 48);
  });
  els.livePhotoOverallBadgeInput?.addEventListener("input", () => {
    livePhotoState.overallBadge = els.livePhotoOverallBadgeInput.value.trim().slice(0, 60);
    drawLivePhotoGridOverview();
  });
  els.livePhotoTxtEnable?.addEventListener("change", () => {
    if (els.livePhotoTxtPanel) els.livePhotoTxtPanel.hidden = !els.livePhotoTxtEnable.checked;
    drawLivePhotoGridOverview();
  });
  els.livePhotoTxtFileInput?.addEventListener("change", (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void applyTxtFileToLivePhotoModal(file);
  });
  [
    els.livePhotoTxtNameInput,
    els.livePhotoTxtTagInput,
    els.livePhotoTxtContentInput,
    els.livePhotoTxtRemarkInput,
  ].filter(Boolean).forEach((el) => el.addEventListener("input", drawLivePhotoGridOverview));
  els.livePhotoTxtShowPreview?.addEventListener("change", drawLivePhotoGridOverview);
  els.livePhotoTxtPresetButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (els.livePhotoTxtRemarkInput) els.livePhotoTxtRemarkInput.value = btn.dataset.txtRemarkPreset || "";
      drawLivePhotoGridOverview();
    });
  });
  els.livePhotoGridOverviewCanvas?.addEventListener("click", (event) => {
    const canvas = els.livePhotoGridOverviewCanvas;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = ((event.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((event.clientY - rect.top) / rect.height) * canvas.height;
    const hit = (livePhotoState.overviewCellRects || []).find(
      (cell) => x >= cell.x && x <= cell.x + cell.width && y >= cell.y && y <= cell.y + cell.height,
    );
    if (!hit) return;
    if (!livePhotoState.slots[hit.index]?.file) {
      livePhotoState.pendingSlotPick = hit.index;
      els.livePhotoSlotFileInput?.click();
      return;
    }
    selectLivePhotoGridSlot(hit.index);
  });
  els.livePhotoVideo.addEventListener("loadedmetadata", handleLivePhotoMetadata);
  els.livePhotoVideo.addEventListener("timeupdate", keepLivePhotoPreviewInRange);
  els.livePhotoVideo.addEventListener("play", animateLivePhotoCropper);
  els.livePhotoVideo.addEventListener("seeked", drawLivePhotoCropper);
  els.livePhotoCropCanvas.addEventListener("pointerdown", startLivePhotoCropDrag);
  els.livePhotoCropCanvas.addEventListener("pointermove", moveLivePhotoCropDrag);
  els.livePhotoCropCanvas.addEventListener("pointermove", updateLivePhotoCropCursor);
  els.livePhotoCropCanvas.addEventListener("pointerup", stopLivePhotoCropDrag);
  els.livePhotoCropCanvas.addEventListener("pointercancel", stopLivePhotoCropDrag);
  els.livePhotoDurationButtons.forEach((button) => {
    button.addEventListener("click", () => setLivePhotoDuration(button.dataset.liveDuration));
  });
  els.livePhotoSpeedButtons.forEach((button) => {
    button.addEventListener("click", () => setLivePhotoSpeed(button.dataset.liveSpeed));
  });
  els.livePhotoRatioButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setLivePhotoAspect(button.dataset.liveRatio);
      updateLivePhotoPreview();
    });
  });
  els.livePhotoCustomRatio.addEventListener("input", () => {
    livePhotoState.customAspect = clamp(finiteNumber(els.livePhotoCustomRatio.value, 0.75), 0.4, 2.5);
    els.livePhotoCustomRatioOutput.value = livePhotoState.customAspect.toFixed(2);
    if (livePhotoState.aspect === "free") {
      // 拖滑杆是明确要求按这个比例重排选区，所以这里才允许覆盖当前框。
      setLivePhotoAspect("free", { applyCustomRatio: true });
      updateLivePhotoPreview();
    }
  });
  bindLivePhotoTrimTrack();
  els.livePhotoCover.addEventListener("input", () => seekLivePhotoPreview(true));
  els.livePhotoSound?.addEventListener("change", applyLivePhotoPreviewSound);
  els.ratioButtons.forEach((button) => {
    button.addEventListener("click", () => setCropAspect(button.dataset.ratio));
  });
  els.cropCanvas.addEventListener("mousedown", startCropDrag);
  window.addEventListener("mousemove", moveCropDrag);
  window.addEventListener("mouseup", stopCropDrag);
  window.addEventListener("keydown", (event) => {
    // 让浏览器处理命名窗口的 Escape，避免同时关闭后方的实况面板。
    if (els.exportNameDialog.open) return;
    if (feedbackModalIsOpen()) {
      if (event.key === "Escape") closeFeedbackModal();
      else if (event.key === "Tab") trapModalFocus(event, els.feedbackModal);
      return;
    }
    if (!els.portableImportModal.classList.contains("hidden")) {
      if (event.key === "Escape") closePortableImportModal();
      else if (event.key === "Tab") trapModalFocus(event, els.portableImportModal);
      return;
    }
    if (event.key === "Escape" && !els.cropModal.classList.contains("hidden")) closeCropper();
    else if (event.key === "Escape" && pairModalIsOpen()) cancelPairEditor();
    if (event.key === "Escape" && !els.wechatModal.classList.contains("hidden")) closeWechatModal();
    if (event.key === "Escape" && !els.livePhotoModal.classList.contains("hidden")) closeLivePhotoModal();
    if (event.key === "Escape" && els.txtCardModal && !els.txtCardModal.classList.contains("hidden")) closeTxtCardModal();
    if (event.key === "Escape" && !els.livePhotoHandoffModal.classList.contains("hidden")) closeLivePhotoHandoff();
    if (event.key === "Escape" && !els.accountModal.classList.contains("hidden")) closeAccountModal();
    if (event.key === "Escape" && !els.migrationTestModal.classList.contains("hidden")) closeMigrationTestLogin();
    if (event.key === "Escape" && !els.cloudMigrationModal.classList.contains("hidden")) closeCloudMigrationModal();
    if (event.key === "Escape" && welcomeBackIsOpen()) closeWelcomeBack();
    if (event.key === "Escape" && accountMenuIsOpen()) closeAccountMenu();
    if (event.key === "Escape") {
      document.querySelectorAll(".tool-menu[open]").forEach((menu) => {
        menu.open = false;
      });
      hideSelectionToolbar();
    }
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "f") {
      const target = event.target;
      const insideEditor = target === document.body || target.closest?.(".editor-panel, .tool-menu");
      if (insideEditor) {
        event.preventDefault();
        els.searchMenu.open = true;
        document.querySelectorAll(".tool-menu").forEach((other) => {
          if (other !== els.searchMenu) other.open = false;
        });
        requestAnimationFrame(() => {
          positionToolPopover(els.searchMenu);
          els.find.focus();
          els.find.select();
        });
      }
    }
  });
  els.findNext.addEventListener("click", findNext);
  els.replaceOne.addEventListener("click", replaceCurrent);
  els.replaceAll.addEventListener("click", replaceAll);
  els.find.addEventListener("input", updateFindMatchCount);
  els.find.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    findNext();
  });
  els.replace.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (event.metaKey || event.ctrlKey) {
      replaceAll();
    } else {
      replaceCurrent();
    }
  });
  els.searchMenu?.addEventListener("toggle", () => {
    if (!els.searchMenu.open) return;
    requestAnimationFrame(() => {
      els.find.focus();
      if (els.find.value) els.find.select();
      updateFindMatchCount();
    });
  });
  els.historyToggle.addEventListener("click", toggleHistory);
  const compactWorkspace = window.matchMedia(COMPACT_WORKSPACE_QUERY);
  let desktopHistoryOpen;
  compactWorkspace.addEventListener("change", ({ matches }) => {
    if (matches) {
      desktopHistoryOpen = els.historySidebar.classList.contains("open");
      setHistoryOpen(false);
    } else {
      setHistoryOpen(Boolean(desktopHistoryOpen));
    }
  });
  els.projectHistory.addEventListener("click", (event) => {
    if (compactWorkspace.matches && event.target.closest(".history-open")) setHistoryOpen(false);
  });
  els.historyFilterButtons.forEach((button) => {
    button.addEventListener("click", () => setHistoryFilter(button.dataset.historyFilter));
  });
  els.newProject.addEventListener("click", async () => {
    await createNewProject();
    if (onboardingMode === "first-run" && onboardingIsOpen() && onboardingStepIndex === 1) showOnboardingStep(2);
  });
  els.convertMode.addEventListener("click", convertCurrentMode);
  els.headerModeToggle.addEventListener("click", toggleHeaderMode);
  els.themeToggle.addEventListener("click", toggleUiTheme);
  els.downloadZip.addEventListener("click", () => {
    els.downloadMenu.open = false;
    void downloadAll();
  });
  els.downloadArticle.addEventListener("click", () => {
    els.downloadMenu.open = false;
    void downloadArticleImage();
  });
  els.copyWechat.addEventListener("click", copyArticleToWechat);
  els.syncWechat.addEventListener("click", openWechatModal);
}

if (cloudApi()?.configured) document.body.classList.add("cloud-session-checking");
loadPanelLayout();
applyPanelLayout();
const initialFormState = loadState();
applyForm(initialFormState);
syncGuideReadOnlyMode();
resetTextHistory();
updateProjectHistory();
bindEvents();
void loadObsidianVaultConnection();
window.wtpAccountReady = initializeCloudAccount();
if (window.lucide) {
  window.lucide.createIcons();
}

// Additive preview controls reuse incumbent history functions.
document.querySelector("#previewUndoBtn").addEventListener("click", undoTextChange);
document.querySelector("#previewRedoBtn").addEventListener("click", redoTextChange);
