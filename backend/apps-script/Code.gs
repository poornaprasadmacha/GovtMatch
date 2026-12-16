/**
 * ============================================================================
 * GovtMatch by CEERAS - Complete Consolidated Google Apps Script Backend
 * ============================================================================
 * Version: 1.0.0
 * Timezone: Asia/Kolkata
 *
 * SETUP INSTRUCTIONS:
 * 1. Create a blank Google Spreadsheet.
 * 2. Open Extensions -> Apps Script.
 * 3. Paste this entire Code.gs file.
 * 4. Configure Script Properties (Project Settings -> Script Properties):
 *    - APPS_SCRIPT_SHARED_SECRET : Strong 64-char hex secret (matches Cloudflare)
 *    - SUPER_ADMIN_EMAIL         : Initial super administrator Google email
 *    - APP_URL                   : https://govtmatch.ceeras.in (or http://localhost:8788)
 *    - TIMEZONE                  : Asia/Kolkata
 *    - EMAIL_PROVIDER            : mailapp (or brevo / resend)
 *    - EMAIL_PROVIDER_API_KEY    : Optional external provider API key
 *    - SENDER_EMAIL              : noreply@govtmatch.ceeras.in
 *    - NOTIFICATION_PDF_FOLDER_ID: Optional Google Drive folder ID for PDF uploads
 * 5. Run setupGovtMatch() from the Apps Script editor and authorize permissions.
 * 6. Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).
 * ============================================================================
 */

var SCHEMA_VERSION = '1.0.0';
var DEFAULT_TIMEZONE = 'Asia/Kolkata';
var MAX_EXECUTION_MS = 270000; // 4.5 min safety guard for 6 min GAS limit

/**
 * Complete Schema Definition (27 Sheets)
 */
var SHEET_SCHEMAS = {
  Users: [
    'user_id', 'google_subject', 'email', 'full_name', 'avatar_url',
    'role', 'account_status', 'onboarding_completed', 'created_at',
    'updated_at', 'last_login_at', 'deleted_at'
  ],
  UserProfiles: [
    'profile_id', 'user_id', 'date_of_birth', 'gender', 'nationality',
    'domicile_state', 'central_category', 'state_category', 'obc_ncl_status',
    'pwbd_status', 'disability_category', 'ex_serviceman', 'government_employee',
    'departmental_candidate', 'other_conditions_json', 'profile_version', 'updated_at'
  ],
  UserQualifications: [
    'qualification_id', 'user_id', 'qualification_type', 'degree_name',
    'specialisation', 'institution', 'completion_status', 'passing_year',
    'completion_date', 'percentage', 'cgpa', 'cgpa_scale', 'study_mode',
    'recognition_status', 'created_at', 'updated_at'
  ],
  UserExperience: [
    'experience_id', 'user_id', 'organisation', 'designation',
    'employment_sector', 'employment_type', 'experience_domain',
    'start_date', 'end_date', 'currently_working', 'description',
    'created_at', 'updated_at'
  ],
  UserCertifications: [
    'certification_id', 'user_id', 'certification_type', 'certification_name',
    'score', 'paper', 'examination_year', 'issue_date', 'expiry_date', 'metadata_json'
  ],
  UserPreferences: [
    'user_id', 'preferred_states_json', 'recruitment_categories_json',
    'selection_process_json', 'employment_types_json', 'salary_preference',
    'email_enabled', 'email_frequency', 'deadline_alerts', 'saved_job_alerts',
    'applied_job_alerts', 'consent_version', 'consent_at', 'updated_at'
  ],
  Organisations: [
    'organisation_id', 'organisation_name', 'abbreviation', 'recruitment_category',
    'state', 'official_website', 'recruitment_page_url', 'organisation_status',
    'created_at', 'updated_at'
  ],
  Notifications: [
    'notification_id', 'organisation_id', 'advertisement_number', 'notification_title',
    'recruitment_year', 'notification_pdf_url', 'official_source_url', 'application_url',
    'notification_date', 'application_start_date', 'application_end_date',
    'application_end_time', 'publication_status', 'source_verified_at',
    'created_by', 'created_at', 'updated_at'
  ],
  JobPosts: [
    'job_id', 'notification_id', 'organisation_id', 'job_title', 'department',
    'recruitment_category', 'recruitment_scope', 'employment_type', 'locations_json',
    'total_vacancies', 'category_vacancies_json', 'minimum_age', 'maximum_age',
    'age_cutoff_date', 'qualification_summary', 'experience_summary', 'salary_min',
    'salary_max', 'salary_type', 'pay_level', 'selection_process_json',
    'application_fee_json', 'application_start_date', 'application_end_date',
    'application_end_time', 'additional_conditions', 'eligibility_rule_version',
    'publication_status', 'created_at', 'updated_at'
  ],
  EligibilityRules: [
    'rule_id', 'job_id', 'rule_version', 'rule_group_json',
    'source_page_reference', 'mandatory', 'verification_status',
    'created_by', 'created_at', 'updated_at'
  ],
  AgeRelaxations: [
    'relaxation_id', 'job_id', 'applicable_category', 'applicable_conditions_json',
    'relaxation_years', 'maximum_relaxed_age', 'combination_rules_json', 'source_reference'
  ],
  JobUpdates: [
    'update_id', 'notification_id', 'job_id', 'update_type', 'update_title',
    'description', 'official_url', 'effective_date', 'published_at', 'created_by'
  ],
  SavedJobs: [
    'saved_id', 'user_id', 'job_id', 'saved_at'
  ],
  Applications: [
    'application_id', 'user_id', 'job_id', 'application_status', 'applied_date',
    'application_reference', 'notes', 'created_at', 'updated_at'
  ],
  Plans: [
    'plan_id', 'plan_name', 'price_paise', 'currency', 'duration_value',
    'duration_unit', 'features_json', 'active', 'created_at', 'updated_at'
  ],
  Subscriptions: [
    'subscription_id', 'user_id', 'plan_id', 'payment_id', 'start_date',
    'expiry_date', 'status', 'created_at', 'updated_at'
  ],
  Payments: [
    'payment_record_id', 'user_id', 'plan_id', 'razorpay_order_id',
    'razorpay_payment_id', 'amount_paise', 'currency', 'payment_status',
    'verification_status', 'refund_status', 'created_at', 'verified_at'
  ],
  PaymentEvents: [
    'event_id', 'provider', 'event_type', 'provider_payment_id',
    'provider_order_id', 'payload_hash', 'processing_status',
    'received_at', 'processed_at'
  ],
  EmailQueue: [
    'queue_id', 'user_id', 'email_type', 'job_ids_json', 'deduplication_key',
    'scheduled_at', 'priority', 'processing_status', 'retry_count',
    'next_retry_at', 'created_at', 'processed_at'
  ],
  EmailLogs: [
    'email_log_id', 'queue_id', 'user_id', 'email_type',
    'delivery_status', 'provider_message_id', 'error_code', 'sent_at'
  ],
  Admins: [
    'admin_id', 'user_id', 'email', 'admin_role', 'active', 'created_at', 'updated_at'
  ],
  AuditLogs: [
    'audit_id', 'actor_user_id', 'actor_role', 'action_type',
    'target_type', 'target_id', 'metadata_json', 'created_at'
  ],
  Reports: [
    'report_id', 'user_id', 'job_id', 'report_type',
    'description', 'status', 'created_at', 'resolved_at'
  ],
  Sessions: [
    'session_id_hash', 'user_id', 'created_at', 'expires_at', 'revoked_at'
  ],
  RequestNonces: [
    'nonce', 'expires_at', 'processed_at'
  ],
  Settings: [
    'setting_key', 'setting_value', 'description', 'updated_at'
  ],
  Masters: [
    'master_type', 'master_code', 'display_name', 'parent_code', 'sort_order', 'active'
  ]
};

/**
 * ============================================================================
 * 1. IDEMPOTENT DATABASE SETUP
 * ============================================================================
 */
function setupGovtMatch() {
  var props = PropertiesService.getScriptProperties();
  var ss = null;
  var storedId = props.getProperty('SPREADSHEET_ID');

  if (storedId) {
    try {
      ss = SpreadsheetApp.openById(storedId);
    } catch (e) {
      ss = SpreadsheetApp.getActiveSpreadsheet();
    }
  } else {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  }

  if (!ss) {
    throw new Error('Open this script from inside your target Google Spreadsheet (Extensions -> Apps Script).');
  }

  props.setProperty('SPREADSHEET_ID', ss.getId());
  if (!props.getProperty('TIMEZONE')) {
    props.setProperty('TIMEZONE', DEFAULT_TIMEZONE);
  }
  ss.setSpreadsheetTimeZone(DEFAULT_TIMEZONE);

  var sheetNames = Object.keys(SHEET_SCHEMAS);
  for (var i = 0; i < sheetNames.length; i++) {
    var name = sheetNames[i];
    var headers = SHEET_SCHEMAS[name];
    ensureSheetWithHeaders_(ss, name, headers);
  }

  applyDataValidationsAndFormats_(ss);
  seedMasterData_(ss);
  seedDefaultPlan_(ss);
  seedDefaultSettings_(ss);
  seedInitialSuperAdmin_(ss, props);
  setupScheduledTriggers_();

  var validation = validateDatabaseSetup_(ss);
  Logger.log('GovtMatch setup complete: ' + JSON.stringify(validation));
  return validation;
}

function ensureSheetWithHeaders_(ss, sheetName, expectedHeaders) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  }

  var lastCol = sheet.getLastColumn();
  if (sheet.getLastRow() === 0 || lastCol === 0) {
    sheet.getRange(1, 1, 1, expectedHeaders.length).setValues([expectedHeaders]);
  } else {
    var existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    var missing = [];
    for (var i = 0; i < expectedHeaders.length; i++) {
      if (existingHeaders.indexOf(expectedHeaders[i]) === -1) {
        missing.push(expectedHeaders[i]);
      }
    }
    if (missing.length > 0) {
      sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
    }
  }

  sheet.setFrozenRows(1);
  var headerRange = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), expectedHeaders.length));
  headerRange
    .setBackground('#102A43')
    .setFontColor('#FFFFFF')
    .setFontWeight('bold')
    .setFontFamily('Inter')
    .setFontSize(10);
}

function applyDataValidationsAndFormats_(ss) {
  setListValidation_(ss, 'Users', 'role', ['USER', 'PREMIUM', 'ADMIN', 'SUPER_ADMIN']);
  setListValidation_(ss, 'Users', 'account_status', ['ACTIVE', 'SUSPENDED', 'DELETED']);
  setListValidation_(ss, 'Notifications', 'publication_status', ['DRAFT', 'UNDER_REVIEW', 'PUBLISHED', 'ARCHIVED', 'CANCELLED']);
  setListValidation_(ss, 'JobPosts', 'publication_status', ['DRAFT', 'UNDER_REVIEW', 'PUBLISHED', 'ARCHIVED', 'CANCELLED']);
  setListValidation_(ss, 'JobPosts', 'recruitment_scope', ['CENTRAL', 'STATE', 'PSU', 'AUTONOMOUS']);
  setListValidation_(ss, 'Payments', 'payment_status', ['CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED']);
  setListValidation_(ss, 'Payments', 'verification_status', ['PENDING', 'VERIFIED', 'FAILED']);
  setListValidation_(ss, 'Subscriptions', 'status', ['ACTIVE', 'EXPIRED', 'CANCELLED']);
  setListValidation_(ss, 'EmailQueue', 'processing_status', ['PENDING', 'PROCESSING', 'SENT', 'FAILED', 'CANCELLED']);
  setListValidation_(ss, 'Admins', 'admin_role', ['ADMIN', 'SUPER_ADMIN']);
  setListValidation_(ss, 'Reports', 'status', ['OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED']);

  // Format numeric currency/paise columns
  formatColumnNumber_(ss, 'Plans', 'price_paise', '#,##0');
  formatColumnNumber_(ss, 'Payments', 'amount_paise', '#,##0');
  formatColumnNumber_(ss, 'JobPosts', 'total_vacancies', '#,##0');
}

function setListValidation_(ss, sheetName, colName, values) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return;
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var colIdx = headers.indexOf(colName) + 1;
  if (colIdx <= 0) return;
  var rule = SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(true).build();
  var maxRows = Math.max(sheet.getMaxRows() - 1, 100);
  sheet.getRange(2, colIdx, Math.min(maxRows, 1000), 1).setDataValidation(rule);
}

function formatColumnNumber_(ss, sheetName, colName, numFormat) {
  var sheet = ss.getSheetByName(sheetName);
  if (!sheet) return;
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var colIdx = headers.indexOf(colName) + 1;
  if (colIdx <= 0) return;
  sheet.getRange(2, colIdx, Math.min(Math.max(sheet.getMaxRows() - 1, 100), 1000), 1).setNumberFormat(numFormat);
}

function seedMasterData_(ss) {
  var states = [
    ['STATE', 'AP', 'Andhra Pradesh', 'IN', 1, true],
    ['STATE', 'AR', 'Arunachal Pradesh', 'IN', 2, true],
    ['STATE', 'AS', 'Assam', 'IN', 3, true],
    ['STATE', 'BR', 'Bihar', 'IN', 4, true],
    ['STATE', 'CG', 'Chhattisgarh', 'IN', 5, true],
    ['STATE', 'GA', 'Goa', 'IN', 6, true],
    ['STATE', 'GJ', 'Gujarat', 'IN', 7, true],
    ['STATE', 'HR', 'Haryana', 'IN', 8, true],
    ['STATE', 'HP', 'Himachal Pradesh', 'IN', 9, true],
    ['STATE', 'JH', 'Jharkhand', 'IN', 10, true],
    ['STATE', 'KA', 'Karnataka', 'IN', 11, true],
    ['STATE', 'KL', 'Kerala', 'IN', 12, true],
    ['STATE', 'MP', 'Madhya Pradesh', 'IN', 13, true],
    ['STATE', 'MH', 'Maharashtra', 'IN', 14, true],
    ['STATE', 'MN', 'Manipur', 'IN', 15, true],
    ['STATE', 'ML', 'Meghalaya', 'IN', 16, true],
    ['STATE', 'MZ', 'Mizoram', 'IN', 17, true],
    ['STATE', 'NL', 'Nagaland', 'IN', 18, true],
    ['STATE', 'OD', 'Odisha', 'IN', 19, true],
    ['STATE', 'PB', 'Punjab', 'IN', 20, true],
    ['STATE', 'RJ', 'Rajasthan', 'IN', 21, true],
    ['STATE', 'SK', 'Sikkim', 'IN', 22, true],
    ['STATE', 'TN', 'Tamil Nadu', 'IN', 23, true],
    ['STATE', 'TS', 'Telangana', 'IN', 24, true],
    ['STATE', 'TR', 'Tripura', 'IN', 25, true],
    ['STATE', 'UP', 'Uttar Pradesh', 'IN', 26, true],
    ['STATE', 'UK', 'Uttarakhand', 'IN', 27, true],
    ['STATE', 'WB', 'West Bengal', 'IN', 28, true],
    ['UT', 'AN', 'Andaman and Nicobar Islands', 'IN', 29, true],
    ['UT', 'CH', 'Chandigarh', 'IN', 30, true],
    ['UT', 'DN', 'Dadra and Nagar Haveli and Daman and Diu', 'IN', 31, true],
    ['UT', 'DL', 'Delhi', 'IN', 32, true],
    ['UT', 'JK', 'Jammu and Kashmir', 'IN', 33, true],
    ['UT', 'LA', 'Ladakh', 'IN', 34, true],
    ['UT', 'LD', 'Lakshadweep', 'IN', 35, true],
    ['UT', 'PY', 'Puducherry', 'IN', 36, true]
  ];

  var qualifications = [
    ['QUALIFICATION', '8TH', '8th Standard', '', 1, true],
    ['QUALIFICATION', '10TH', '10th / SSC', '', 2, true],
    ['QUALIFICATION', '12TH', '12th / Intermediate', '', 3, true],
    ['QUALIFICATION', 'ITI', 'ITI', '', 4, true],
    ['QUALIFICATION', 'POLY_DIPLOMA', 'Polytechnic Diploma', '', 5, true],
    ['QUALIFICATION', 'OTHER_DIPLOMA', 'Other Diploma', '', 6, true],
    ['QUALIFICATION', 'BACHELOR', "Bachelor's Degree", '', 7, true],
    ['QUALIFICATION', 'ENGINEERING', 'Engineering Degree', '', 8, true],
    ['QUALIFICATION', 'PROFESSIONAL', 'Professional Degree', '', 9, true],
    ['QUALIFICATION', 'MASTER', "Master's Degree", '', 10, true],
    ['QUALIFICATION', 'PG_DIPLOMA', 'PG Diploma', '', 11, true],
    ['QUALIFICATION', 'MPHIL', 'M.Phil.', '', 12, true],
    ['QUALIFICATION', 'PHD', 'Ph.D.', '', 13, true],
    ['QUALIFICATION', 'OTHER', 'Other Recognised Qualification', '', 14, true]
  ];

  var categories = [
    ['RECRUITMENT_CATEGORY', 'CENTRAL', 'Central Government', '', 1, true],
    ['RECRUITMENT_CATEGORY', 'STATE', 'State Government', '', 2, true],
    ['RECRUITMENT_CATEGORY', 'PSU', 'PSU', '', 3, true],
    ['RECRUITMENT_CATEGORY', 'RAILWAYS', 'Railways', '', 4, true],
    ['RECRUITMENT_CATEGORY', 'BANKING', 'Banking', '', 5, true],
    ['RECRUITMENT_CATEGORY', 'INSURANCE', 'Insurance', '', 6, true],
    ['RECRUITMENT_CATEGORY', 'RESEARCH', 'Research Institutions', '', 7, true],
    ['RECRUITMENT_CATEGORY', 'UNIVERSITIES', 'Government Universities', '', 8, true],
    ['RECRUITMENT_CATEGORY', 'DEFENCE', 'Defence', '', 9, true],
    ['RECRUITMENT_CATEGORY', 'POLICE', 'Police', '', 10, true],
    ['RECRUITMENT_CATEGORY', 'JUDICIARY', 'Judiciary', '', 11, true],
    ['RECRUITMENT_CATEGORY', 'HEALTHCARE', 'Healthcare', '', 12, true],
    ['RECRUITMENT_CATEGORY', 'AGRICULTURE', 'Agriculture', '', 13, true],
    ['RECRUITMENT_CATEGORY', 'AUTONOMOUS', 'Autonomous Institutions', '', 14, true],
    ['RECRUITMENT_CATEGORY', 'APPRENTICESHIP', 'Government Apprenticeships', '', 15, true],
    ['RECRUITMENT_CATEGORY', 'CONTRACTUAL', 'Contractual Government Employment', '', 16, true],
    ['RECRUITMENT_CATEGORY', 'GOVT_FUNDED', 'Government-Funded Institutions', '', 17, true]
  ];

  var appStatuses = [
    ['APP_STATUS', 'INTERESTED', 'Interested', '', 1, true],
    ['APP_STATUS', 'SAVED', 'Saved', '', 2, true],
    ['APP_STATUS', 'PLANNING', 'Planning to apply', '', 3, true],
    ['APP_STATUS', 'APPLIED', 'Applied', '', 4, true],
    ['APP_STATUS', 'FEE_PAID', 'Fee paid', '', 5, true],
    ['APP_STATUS', 'CORRECTION_PENDING', 'Correction pending', '', 6, true],
    ['APP_STATUS', 'ADMIT_CARD', 'Admit card released', '', 7, true],
    ['APP_STATUS', 'EXAM_SCHEDULED', 'Exam scheduled', '', 8, true],
    ['APP_STATUS', 'EXAM_COMPLETED', 'Exam completed', '', 9, true],
    ['APP_STATUS', 'ANSWER_KEY', 'Answer key released', '', 10, true],
    ['APP_STATUS', 'RESULT_AWAITED', 'Result awaited', '', 11, true],
    ['APP_STATUS', 'SHORTLISTED', 'Shortlisted', '', 12, true],
    ['APP_STATUS', 'INTERVIEW_SCHEDULED', 'Interview scheduled', '', 13, true],
    ['APP_STATUS', 'DOC_VERIFICATION', 'Document verification', '', 14, true],
    ['APP_STATUS', 'SELECTED', 'Selected', '', 15, true],
    ['APP_STATUS', 'NOT_SELECTED', 'Not selected', '', 16, true],
    ['APP_STATUS', 'WITHDRAWN', 'Withdrawn', '', 17, true]
  ];

  var allRows = states.concat(qualifications, categories, appStatuses);
  var sheet = ss.getSheetByName('Masters');
  var existing = readSheetObjects_(sheet);
  var existingKeys = {};
  for (var i = 0; i < existing.length; i++) {
    existingKeys[existing[i].master_type + '::' + existing[i].master_code] = true;
  }

  var toInsert = [];
  for (var j = 0; j < allRows.length; j++) {
    var key = allRows[j][0] + '::' + allRows[j][1];
    if (!existingKeys[key]) {
      toInsert.push(allRows[j]);
    }
  }
  if (toInsert.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, toInsert.length, 6).setValues(toInsert);
  }
}

function seedDefaultPlan_(ss) {
  var sheet = ss.getSheetByName('Plans');
  var plans = readSheetObjects_(sheet);
  for (var i = 0; i < plans.length; i++) {
    if (plans[i].plan_id === 'PLAN_ANNUAL_49') return;
  }
  var now = nowIso_();
  var features = [
    'Personalised eligible government job recommendations',
    'Condition-by-condition eligibility explanations',
    'Advanced eligibility filters',
    'Daily or weekly eligible job email digests',
    'Application deadline reminders (7, 3, and 1 day)',
    'Unlimited saved jobs and private application tracker',
    'Exam, admit card, answer key, and result updates',
    'Personal recruitment calendar with .ics export'
  ];
  appendRowFromObject_(sheet, {
    plan_id: 'PLAN_ANNUAL_49',
    plan_name: 'GovtMatch Premium',
    price_paise: 4900,
    currency: 'INR',
    duration_value: 1,
    duration_unit: 'YEAR',
    features_json: JSON.stringify(features),
    active: true,
    created_at: now,
    updated_at: now
  });
}

function seedDefaultSettings_(ss) {
  var sheet = ss.getSheetByName('Settings');
  var existing = readSheetObjects_(sheet);
  var map = {};
  for (var i = 0; i < existing.length; i++) map[existing[i].setting_key] = true;

  var defaults = [
    ['schema_version', SCHEMA_VERSION, 'GovtMatch Google Sheets database schema version'],
    ['timezone', DEFAULT_TIMEZONE, 'Primary operating timezone'],
    ['currency', 'INR', 'Platform payment currency'],
    ['email_batch_size', '25', 'Emails processed per scheduled run'],
    ['email_quota_reserve', '15', 'Daily MailApp quota reserved for critical transactional emails'],
    ['email_send_window_start_ist', '06', 'Earliest IST hour for digest emails'],
    ['email_send_window_end_ist', '22', 'Latest IST hour for digest emails'],
    ['demo_mode', 'false', 'Never enable demo mode in production']
  ];
  var now = nowIso_();
  var rows = [];
  for (var j = 0; j < defaults.length; j++) {
    if (!map[defaults[j][0]]) {
      rows.push([defaults[j][0], defaults[j][1], defaults[j][2], now]);
    }
  }
  if (rows.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, 4).setValues(rows);
  }
}

function seedInitialSuperAdmin_(ss, props) {
  var superEmail = (props.getProperty('SUPER_ADMIN_EMAIL') || '').trim().toLowerCase();
  if (!superEmail) return;
  var sheet = ss.getSheetByName('Admins');
  var admins = readSheetObjects_(sheet);
  for (var i = 0; i < admins.length; i++) {
    if (String(admins[i].email || '').toLowerCase() === superEmail) return;
  }
  var now = nowIso_();
  appendRowFromObject_(sheet, {
    admin_id: generateId_('ADM'),
    user_id: '',
    email: superEmail,
    admin_role: 'SUPER_ADMIN',
    active: true,
    created_at: now,
    updated_at: now
  });
}

function setupScheduledTriggers_() {
  var existing = ScriptApp.getProjectTriggers();
  var existingHandlers = {};
  for (var i = 0; i < existing.length; i++) {
    existingHandlers[existing[i].getHandlerFunction()] = true;
  }

  if (!existingHandlers['processEmailQueue']) {
    ScriptApp.newTrigger('processEmailQueue').timeBased().everyMinutes(15).create();
  }
  if (!existingHandlers['generateDailyJobDigests']) {
    ScriptApp.newTrigger('generateDailyJobDigests').timeBased().everyDays(1).atHour(7).inTimezone(DEFAULT_TIMEZONE).create();
  }
  if (!existingHandlers['generateWeeklyJobDigests']) {
    ScriptApp.newTrigger('generateWeeklyJobDigests').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).inTimezone(DEFAULT_TIMEZONE).create();
  }
  if (!existingHandlers['generateDeadlineReminders']) {
    ScriptApp.newTrigger('generateDeadlineReminders').timeBased().everyDays(1).atHour(8).inTimezone(DEFAULT_TIMEZONE).create();
  }
  if (!existingHandlers['processMembershipExpirations']) {
    ScriptApp.newTrigger('processMembershipExpirations').timeBased().everyDays(1).atHour(1).inTimezone(DEFAULT_TIMEZONE).create();
  }
  if (!existingHandlers['generateMembershipRenewalReminders']) {
    ScriptApp.newTrigger('generateMembershipRenewalReminders').timeBased().everyDays(1).atHour(9).inTimezone(DEFAULT_TIMEZONE).create();
  }
  if (!existingHandlers['cleanupExpiredSessions']) {
    ScriptApp.newTrigger('cleanupExpiredSessions').timeBased().everyDays(1).atHour(2).inTimezone(DEFAULT_TIMEZONE).create();
  }
  if (!existingHandlers['cleanupExpiredRequestNonces']) {
    ScriptApp.newTrigger('cleanupExpiredRequestNonces').timeBased().everyHours(6).create();
  }
  if (!existingHandlers['reconcilePendingPayments']) {
    ScriptApp.newTrigger('reconcilePendingPayments').timeBased().everyHours(1).create();
  }
}

function validateDatabaseSetup_(ss) {
  var required = Object.keys(SHEET_SCHEMAS);
  var missing = [];
  for (var i = 0; i < required.length; i++) {
    if (!ss.getSheetByName(required[i])) missing.push(required[i]);
  }
  return {
    spreadsheet_id: ss.getId(),
    timezone: ss.getSpreadsheetTimeZone(),
    schema_version: SCHEMA_VERSION,
    total_sheets_required: required.length,
    missing_sheets: missing,
    trigger_count: ScriptApp.getProjectTriggers().length,
    valid: missing.length === 0
  };
}

/**
 * ============================================================================
 * 2. WEB APP ENTRYPOINTS & HMAC AUTHENTICATION
 * ============================================================================
 */
function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params.action === 'unsubscribe' && params.token) {
    return handleSignedUnsubscribeGet_(params.token);
  }
  return ContentService
    .createTextOutput(JSON.stringify({
      success: true,
      service: 'GovtMatch by CEERAS Apps Script Backend',
      status: 'ok',
      timezone: DEFAULT_TIMEZONE
    }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonOut_({ success: false, error: 'EMPTY_REQUEST', message: 'Missing request body.' });
    }

    var req = JSON.parse(e.postData.contents);
    var authCheck = verifySignedRequest_(req);
    if (!authCheck.valid) {
      return jsonOut_({ success: false, error: 'UNAUTHORIZED', message: authCheck.reason });
    }

    var action = String(req.action || '');
    var handler = ACTION_HANDLERS[action];
    if (!handler) {
      return jsonOut_({ success: false, error: 'UNKNOWN_ACTION', message: 'Unsupported action: ' + action });
    }

    var result = handler(req.payload || {}, req.actor || {});
    return jsonOut_({ success: true, data: result });
  } catch (err) {
    Logger.log('doPost error: ' + err.stack);
    return jsonOut_({
      success: false,
      error: err.code || 'BACKEND_ERROR',
      message: err.message || 'An internal backend error occurred.'
    });
  }
}

function verifySignedRequest_(req) {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('APPS_SCRIPT_SHARED_SECRET');
  if (!secret) {
    return { valid: false, reason: 'APPS_SCRIPT_SHARED_SECRET is not configured in Script Properties.' };
  }

  var timestamp = Number(req.timestamp || 0);
  var nonce = String(req.nonce || '');
  var action = String(req.action || '');
  var signature = String(req.signature || '');
  var payloadJson = JSON.stringify(req.payload || {});

  if (!timestamp || !nonce || !action || !signature) {
    return { valid: false, reason: 'Incomplete signed request envelope.' };
  }

  var nowMs = Date.now();
  if (Math.abs(nowMs - timestamp) > 300000) {
    return { valid: false, reason: 'Signed request timestamp expired.' };
  }

  var canonical = timestamp + '.' + nonce + '.' + action + '.' + payloadJson;
  var expectedSig = computeHmacSha256Hex_(secret, canonical);
  if (!constantTimeEqual_(signature.toLowerCase(), expectedSig.toLowerCase())) {
    return { valid: false, reason: 'Invalid HMAC signature.' };
  }

  // Replay protection via RequestNonces under LockService
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var nonceSheet = ss.getSheetByName('RequestNonces');
    var nonces = readSheetObjects_(nonceSheet);
    for (var i = 0; i < nonces.length; i++) {
      if (nonces[i].nonce === nonce) {
        return { valid: false, reason: 'Replay attack detected: nonce already used.' };
      }
    }
    appendRowFromObject_(nonceSheet, {
      nonce: nonce,
      expires_at: new Date(nowMs + 600000).toISOString(),
      processed_at: nowIso_()
    });
  } finally {
    lock.releaseLock();
  }

  return { valid: true };
}

/**
 * ============================================================================
 * 3. ACTION ROUTER & AUTHORIZATION
 * ============================================================================
 */
var ACTION_HANDLERS = {
  health: handleHealth_,
  getPublicStats: handleGetPublicStats_,
  getMasters: handleGetMasters_,
  upsertGoogleUser: handleUpsertGoogleUser_,
  createSession: handleCreateSession_,
  validateSession: handleValidateSession_,
  revokeSession: handleRevokeSession_,
  deleteUserAccount: handleDeleteUserAccount_,
  getUserFullProfile: handleGetUserFullProfile_,
  updateUserProfile: handleUpdateUserProfile_,
  upsertQualification: handleUpsertQualification_,
  deleteQualification: handleDeleteQualification_,
  upsertExperience: handleUpsertExperience_,
  deleteExperience: handleDeleteExperience_,
  upsertCertification: handleUpsertCertification_,
  deleteCertification: handleDeleteCertification_,
  updateUserPreferences: handleUpdateUserPreferences_,
  listPublicJobs: handleListPublicJobs_,
  getJobDetails: handleGetJobDetails_,
  listUpdates: handleListUpdates_,
  getDashboardSummary: handleGetDashboardSummary_,
  saveJob: handleSaveJob_,
  unsaveJob: handleUnsubscribeOrUnsaveJob_,
  listSavedJobs: handleListSavedJobs_,
  listApplications: handleListApplications_,
  upsertApplication: handleUpsertApplication_,
  deleteApplication: handleDeleteApplication_,
  submitReport: handleSubmitReport_,
  listPlans: handleListPlans_,
  getSubscriptionStatus: handleGetSubscriptionStatus_,
  listPayments: handleListPayments_,
  createPendingPayment: handleCreatePendingPayment_,
  activatePaymentAndSubscription: handleActivatePaymentAndSubscription_,
  recordPaymentEvent: handleRecordPaymentEvent_,
  updatePaymentRefund: handleUpdatePaymentRefund_,
  // Admin actions (strict server-side role enforcement)
  getAdminDashboard: handleGetAdminDashboard_,
  listOrganisations: handleListOrganisations_,
  upsertOrganisation: handleUpsertOrganisation_,
  listAdminNotifications: handleListAdminNotifications_,
  upsertNotification: handleUpsertNotification_,
  publishNotification: handlePublishNotification_,
  archiveNotification: handleArchiveNotification_,
  listAdminJobs: handleListAdminJobs_,
  upsertJobPost: handleUpsertJobPost_,
  saveEligibilityRules: handleSaveEligibilityRules_,
  saveAgeRelaxations: handleSaveAgeRelaxations_,
  createJobUpdate: handleCreateJobUpdate_,
  uploadNotificationPdf: handleUploadNotificationPdf_,
  listAdminUsers: handleListAdminUsers_,
  listAdminPayments: handleListAdminPayments_,
  listAdminSubscriptions: handleListAdminSubscriptions_,
  listEmailQueue: handleListEmailQueue_,
  retryEmailQueueItem: handleRetryEmailQueueItem_,
  listReports: handleListReports_,
  resolveReport: handleResolveReport_,
  listAdmins: handleListAdmins_,
  upsertAdmin: handleUpsertAdmin_,
  listAuditLogs: handleListAuditLogs_,
  getSettings: handleGetSettings_,
  updateSetting: handleUpdateSetting_
};

function requireAdmin_(actor, requireSuper) {
  if (!actor || !actor.email) {
    var err = new Error('Administrator authentication required.');
    err.code = 'FORBIDDEN';
    throw err;
  }
  var email = String(actor.email).toLowerCase().trim();
  var props = PropertiesService.getScriptProperties();
  var superEnvEmail = String(props.getProperty('SUPER_ADMIN_EMAIL') || '').toLowerCase().trim();
  if (superEnvEmail && email === superEnvEmail) {
    return { email: email, admin_role: 'SUPER_ADMIN', user_id: actor.user_id || '' };
  }
  var ss = getSpreadsheet_();
  var admins = readSheetObjects_(ss.getSheetByName('Admins'));
  for (var i = 0; i < admins.length; i++) {
    var a = admins[i];
    if (String(a.email || '').toLowerCase().trim() === email && String(a.active) !== 'false') {
      if (requireSuper && a.admin_role !== 'SUPER_ADMIN') {
        var e2 = new Error('Super Administrator privileges required.');
        e2.code = 'FORBIDDEN';
        throw e2;
      }
      return a;
    }
  }
  var e3 = new Error('Access denied: administrator privileges not found.');
  e3.code = 'FORBIDDEN';
  throw e3;
}

/**
 * ============================================================================
 * 4. HEALTH, STATS, AUTH & USER HANDLERS
 * ============================================================================
 */
function handleHealth_() {
  var ss = getSpreadsheet_();
  return {
    status: 'ok',
    schema_version: SCHEMA_VERSION,
    timezone: ss.getSpreadsheetTimeZone(),
    mail_quota_remaining: MailApp.getRemainingDailyQuota(),
    timestamp: nowIso_()
  };
}

function handleGetPublicStats_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('gm_public_stats');
  if (cached) {
    try { return JSON.parse(cached); } catch (e) {}
  }
  var ss = getSpreadsheet_();
  var jobs = readSheetObjects_(ss.getSheetByName('JobPosts'));
  var orgs = readSheetObjects_(ss.getSheetByName('Organisations'));
  var updates = readSheetObjects_(ss.getSheetByName('JobUpdates'));
  var publishedJobs = jobs.filter(function(j) { return j.publication_status === 'PUBLISHED'; });
  var nowStr = todayIstStr_();
  var sevenDaysStr = addDaysIso_(nowStr, 7);
  var closingSoon = publishedJobs.filter(function(j) {
    return j.application_end_date && j.application_end_date >= nowStr && j.application_end_date <= sevenDaysStr;
  });
  var result = {
    published_jobs: publishedJobs.length,
    closing_soon: closingSoon.length,
    central_jobs: publishedJobs.filter(function(j) { return j.recruitment_scope === 'CENTRAL'; }).length,
    state_jobs: publishedJobs.filter(function(j) { return j.recruitment_scope === 'STATE'; }).length,
    psu_jobs: publishedJobs.filter(function(j) { return j.recruitment_category === 'PSU' || j.recruitment_scope === 'PSU'; }).length,
    organisations_count: orgs.length,
    updates_count: updates.length
  };
  try { cache.put('gm_public_stats', JSON.stringify(result), 120); } catch (e) {}
  return result;
}

function invalidatePublicCache_() {
  try {
    CacheService.getScriptCache().removeAll(['gm_public_stats', 'gm_public_jobs', 'gm_public_updates']);
  } catch (e) {}
}

function handleGetMasters_() {
  var ss = getSpreadsheet_();
  return readSheetObjects_(ss.getSheetByName('Masters')).filter(function(m) {
    return String(m.active) !== 'false';
  });
}

function handleUpsertGoogleUser_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var sheet = ss.getSheetByName('Users');
    var users = readSheetObjects_(sheet);
    var sub = String(payload.google_subject || '').trim();
    var email = String(payload.email || '').toLowerCase().trim();
    if (!sub || !email) throw new Error('google_subject and email are required.');

    var now = nowIso_();
    var foundIdx = -1;
    for (var i = 0; i < users.length; i++) {
      if (users[i].google_subject === sub || String(users[i].email).toLowerCase() === email) {
        foundIdx = i;
        break;
      }
    }

    var adminRole = resolveAdminRoleForEmail_(ss, email);
    var isNew = foundIdx === -1;

    if (isNew) {
      var userId = generateId_('USR');
      var newUser = {
        user_id: userId,
        google_subject: sub,
        email: email,
        full_name: sanitizeCell_(payload.full_name || ''),
        avatar_url: sanitizeCell_(payload.avatar_url || ''),
        role: adminRole || 'USER',
        account_status: 'ACTIVE',
        onboarding_completed: false,
        created_at: now,
        updated_at: now,
        last_login_at: now,
        deleted_at: ''
      };
      appendRowFromObject_(sheet, newUser);
      // Queue welcome email
      queueEmailInternal_(ss, userId, 'WELCOME', [], 'WELCOME_' + userId, 2);
      return { user: newUser, is_new: true, admin_role: adminRole };
    } else {
      var existing = users[foundIdx];
      if (existing.account_status === 'DELETED') {
        throw new Error('This account has been deleted.');
      }
      var effectiveRole = adminRole || existing.role || 'USER';
      // Upgrade role to PREMIUM if active subscription exists
      if (!adminRole && hasActiveSubscription_(ss, existing.user_id)) {
        effectiveRole = 'PREMIUM';
      }
      var updates = {
        google_subject: sub,
        email: email,
        full_name: sanitizeCell_(payload.full_name || existing.full_name),
        avatar_url: sanitizeCell_(payload.avatar_url || existing.avatar_url),
        role: effectiveRole,
        updated_at: now,
        last_login_at: now
      };
      updateRowByIndex_(sheet, foundIdx + 2, updates);
      var merged = Object.assign({}, existing, updates);
      return { user: merged, is_new: false, admin_role: adminRole };
    }
  } finally {
    lock.releaseLock();
  }
}

function handleCreateSession_(payload) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Sessions');
  appendRowFromObject_(sheet, {
    session_id_hash: payload.session_id_hash,
    user_id: payload.user_id,
    created_at: nowIso_(),
    expires_at: payload.expires_at,
    revoked_at: ''
  });
  return { created: true };
}

function handleValidateSession_(payload) {
  var ss = getSpreadsheet_();
  var sessions = readSheetObjects_(ss.getSheetByName('Sessions'));
  var hash = String(payload.session_id_hash || '');
  var now = nowIso_();
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].session_id_hash === hash) {
      if (sessions[i].revoked_at) return { valid: false, reason: 'REVOKED' };
      if (sessions[i].expires_at && sessions[i].expires_at < now) return { valid: false, reason: 'EXPIRED' };
      var users = readSheetObjects_(ss.getSheetByName('Users'));
      var user = users.find(function(u) { return u.user_id === sessions[i].user_id; });
      if (!user || user.account_status !== 'ACTIVE') return { valid: false, reason: 'INACTIVE_USER' };
      var adminRole = resolveAdminRoleForEmail_(ss, user.email);
      var hasPremium = hasActiveSubscription_(ss, user.user_id);
      return { valid: true, user: user, admin_role: adminRole, is_premium: hasPremium };
    }
  }
  return { valid: false, reason: 'NOT_FOUND' };
}

function handleRevokeSession_(payload) {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Sessions');
  var sessions = readSheetObjects_(sheet);
  for (var i = 0; i < sessions.length; i++) {
    if (sessions[i].session_id_hash === payload.session_id_hash) {
      updateRowByIndex_(sheet, i + 2, { revoked_at: nowIso_() });
    }
  }
  return { revoked: true };
}

function handleDeleteUserAccount_(payload, actor) {
  var userId = actor.user_id;
  if (!userId) throw new Error('Authentication required.');
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var now = nowIso_();
    // Anonymize user record while retaining payment records if legally required
    var uSheet = ss.getSheetByName('Users');
    var users = readSheetObjects_(uSheet);
    for (var i = 0; i < users.length; i++) {
      if (users[i].user_id === userId) {
        updateRowByIndex_(uSheet, i + 2, {
          full_name: 'Deleted User',
          avatar_url: '',
          account_status: 'DELETED',
          deleted_at: now,
          updated_at: now
        });
      }
    }
    // Revoke all sessions
    var sSheet = ss.getSheetByName('Sessions');
    var sessions = readSheetObjects_(sSheet);
    for (var j = 0; j < sessions.length; j++) {
      if (sessions[j].user_id === userId && !sessions[j].revoked_at) {
        updateRowByIndex_(sSheet, j + 2, { revoked_at: now });
      }
    }
    // Disable email preferences
    var pSheet = ss.getSheetByName('UserPreferences');
    var prefs = readSheetObjects_(pSheet);
    for (var k = 0; k < prefs.length; k++) {
      if (prefs[k].user_id === userId) {
        updateRowByIndex_(pSheet, k + 2, { email_enabled: false, updated_at: now });
      }
    }
    logAudit_(ss, userId, actor.role || 'USER', 'ACCOUNT_DELETED', 'USER', userId, {});
    return { deleted: true };
  } finally {
    lock.releaseLock();
  }
}

/**
 * ============================================================================
 * 5. PROFILE, QUALIFICATIONS, EXPERIENCE, PREFERENCES
 * ============================================================================
 */
function handleGetUserFullProfile_(payload, actor) {
  var userId = actor.user_id;
  if (!userId) throw new Error('Authentication required.');
  var ss = getSpreadsheet_();
  var users = readSheetObjects_(ss.getSheetByName('Users'));
  var user = users.find(function(u) { return u.user_id === userId; });
  var profiles = readSheetObjects_(ss.getSheetByName('UserProfiles'));
  var profile = profiles.find(function(p) { return p.user_id === userId; }) || null;
  var qualifications = readSheetObjects_(ss.getSheetByName('UserQualifications')).filter(function(q) { return q.user_id === userId; });
  var experience = readSheetObjects_(ss.getSheetByName('UserExperience')).filter(function(e) { return e.user_id === userId; });
  var certifications = readSheetObjects_(ss.getSheetByName('UserCertifications')).filter(function(c) { return c.user_id === userId; });
  var preferences = readSheetObjects_(ss.getSheetByName('UserPreferences')).find(function(p) { return p.user_id === userId; }) || null;
  var subscription = getActiveOrLatestSubscription_(ss, userId);

  return {
    user: user,
    profile: profile,
    qualifications: qualifications,
    experience: experience,
    certifications: certifications,
    preferences: preferences,
    subscription: subscription
  };
}

function handleUpdateUserProfile_(payload, actor) {
  var userId = actor.user_id;
  if (!userId) throw new Error('Authentication required.');
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var now = nowIso_();
    if (payload.full_name) {
      var uSheet = ss.getSheetByName('Users');
      var users = readSheetObjects_(uSheet);
      for (var u = 0; u < users.length; u++) {
        if (users[u].user_id === userId) {
          updateRowByIndex_(uSheet, u + 2, {
            full_name: sanitizeCell_(payload.full_name),
            onboarding_completed: payload.onboarding_completed !== undefined ? Boolean(payload.onboarding_completed) : users[u].onboarding_completed,
            updated_at: now
          });
        }
      }
    } else if (payload.onboarding_completed !== undefined) {
      var uSheet2 = ss.getSheetByName('Users');
      var users2 = readSheetObjects_(uSheet2);
      for (var u2 = 0; u2 < users2.length; u2++) {
        if (users2[u2].user_id === userId) {
          updateRowByIndex_(uSheet2, u2 + 2, { onboarding_completed: Boolean(payload.onboarding_completed), updated_at: now });
        }
      }
    }

    var pSheet = ss.getSheetByName('UserProfiles');
    var profiles = readSheetObjects_(pSheet);
    var idx = -1;
    for (var i = 0; i < profiles.length; i++) {
      if (profiles[i].user_id === userId) { idx = i; break; }
    }
    var record = {
      date_of_birth: sanitizeCell_(payload.date_of_birth || ''),
      gender: sanitizeCell_(payload.gender || ''),
      nationality: sanitizeCell_(payload.nationality || 'Indian'),
      domicile_state: sanitizeCell_(payload.domicile_state || ''),
      central_category: sanitizeCell_(payload.central_category || ''),
      state_category: sanitizeCell_(payload.state_category || ''),
      obc_ncl_status: sanitizeCell_(payload.obc_ncl_status || ''),
      pwbd_status: sanitizeCell_(payload.pwbd_status || 'NO'),
      disability_category: sanitizeCell_(payload.disability_category || ''),
      ex_serviceman: sanitizeCell_(payload.ex_serviceman || 'NO'),
      government_employee: sanitizeCell_(payload.government_employee || 'NO'),
      departmental_candidate: sanitizeCell_(payload.departmental_candidate || 'NO'),
      other_conditions_json: JSON.stringify(payload.other_conditions || {}),
      updated_at: now
    };
    if (idx === -1) {
      record.profile_id = generateId_('PRF');
      record.user_id = userId;
      record.profile_version = 1;
      appendRowFromObject_(pSheet, record);
    } else {
      record.profile_version = Number(profiles[idx].profile_version || 1) + 1;
      updateRowByIndex_(pSheet, idx + 2, record);
      record.profile_id = profiles[idx].profile_id;
      record.user_id = userId;
    }
    return record;
  } finally {
    lock.releaseLock();
  }
}

function handleUpsertQualification_(payload, actor) {
  return upsertOwnedRow_('UserQualifications', 'qualification_id', 'QUL', actor.user_id, payload, [
    'qualification_type', 'degree_name', 'specialisation', 'institution',
    'completion_status', 'passing_year', 'completion_date', 'percentage',
    'cgpa', 'cgpa_scale', 'study_mode', 'recognition_status'
  ]);
}

function handleDeleteQualification_(payload, actor) {
  return deleteOwnedRow_('UserQualifications', 'qualification_id', payload.qualification_id, actor.user_id);
}

function handleUpsertExperience_(payload, actor) {
  return upsertOwnedRow_('UserExperience', 'experience_id', 'EXP', actor.user_id, payload, [
    'organisation', 'designation', 'employment_sector', 'employment_type',
    'experience_domain', 'start_date', 'end_date', 'currently_working', 'description'
  ]);
}

function handleDeleteExperience_(payload, actor) {
  return deleteOwnedRow_('UserExperience', 'experience_id', payload.experience_id, actor.user_id);
}

function handleUpsertCertification_(payload, actor) {
  return upsertOwnedRow_('UserCertifications', 'certification_id', 'CRT', actor.user_id, payload, [
    'certification_type', 'certification_name', 'score', 'paper',
    'examination_year', 'issue_date', 'expiry_date', 'metadata_json'
  ]);
}

function handleDeleteCertification_(payload, actor) {
  return deleteOwnedRow_('UserCertifications', 'certification_id', payload.certification_id, actor.user_id);
}

function handleUpdateUserPreferences_(payload, actor) {
  var userId = actor.user_id;
  if (!userId) throw new Error('Authentication required.');
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('UserPreferences');
  var rows = readSheetObjects_(sheet);
  var now = nowIso_();
  var idx = -1;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].user_id === userId) { idx = i; break; }
  }
  var data = {
    user_id: userId,
    preferred_states_json: JSON.stringify(payload.preferred_states || []),
    recruitment_categories_json: JSON.stringify(payload.recruitment_categories || []),
    selection_process_json: JSON.stringify(payload.selection_process || []),
    employment_types_json: JSON.stringify(payload.employment_types || []),
    salary_preference: sanitizeCell_(payload.salary_preference || ''),
    email_enabled: Boolean(payload.email_enabled),
    email_frequency: sanitizeCell_(payload.email_frequency || 'DAILY'),
    deadline_alerts: Boolean(payload.deadline_alerts),
    saved_job_alerts: Boolean(payload.saved_job_alerts),
    applied_job_alerts: Boolean(payload.applied_job_alerts),
    consent_version: sanitizeCell_(payload.consent_version || '1.0'),
    consent_at: payload.email_enabled ? (payload.consent_at || now) : '',
    updated_at: now
  };
  if (idx === -1) appendRowFromObject_(sheet, data);
  else updateRowByIndex_(sheet, idx + 2, data);
  return data;
}

/**
 * ============================================================================
 * 6. PUBLIC JOBS, SAVED JOBS, APPLICATIONS, REPORTS
 * ============================================================================
 */
function handleListPublicJobs_(payload) {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('gm_public_jobs');
  if (cached) {
    try { return JSON.parse(cached); } catch (e) {}
  }
  var ss = getSpreadsheet_();
  var jobs = readSheetObjects_(ss.getSheetByName('JobPosts')).filter(function(j) {
    return j.publication_status === 'PUBLISHED';
  });
  var orgs = readSheetObjects_(ss.getSheetByName('Organisations'));
  var orgMap = indexBy_(orgs, 'organisation_id');
  var notifs = readSheetObjects_(ss.getSheetByName('Notifications'));
  var notifMap = indexBy_(notifs, 'notification_id');
  var rules = readSheetObjects_(ss.getSheetByName('EligibilityRules'));
  var relaxations = readSheetObjects_(ss.getSheetByName('AgeRelaxations'));

  var enriched = jobs.map(function(j) {
    var org = orgMap[j.organisation_id] || {};
    var notif = notifMap[j.notification_id] || {};
    return Object.assign({}, j, {
      organisation_name: org.organisation_name || '',
      organisation_abbr: org.abbreviation || '',
      advertisement_number: notif.advertisement_number || '',
      notification_pdf_url: notif.notification_pdf_url || '',
      official_source_url: notif.official_source_url || '',
      application_url: notif.application_url || '',
      source_verified_at: notif.source_verified_at || '',
      eligibility_rules: rules.filter(function(r) { return r.job_id === j.job_id; }),
      age_relaxations: relaxations.filter(function(a) { return a.job_id === j.job_id; })
    });
  });

  try {
    var json = JSON.stringify(enriched);
    if (json.length < 95000) cache.put('gm_public_jobs', json, 120);
  } catch (e) {}
  if (payload && payload.include_all) return enriched;
  return enriched;
}

function handleGetJobDetails_(payload) {
  var jobId = String(payload.job_id || '');
  var all = handleListPublicJobs_({});
  var job = all.find(function(j) { return j.job_id === jobId; });
  if (!job) throw new Error('Job post not found.');
  var ss = getSpreadsheet_();
  var updates = readSheetObjects_(ss.getSheetByName('JobUpdates')).filter(function(u) {
    return u.job_id === jobId || u.notification_id === job.notification_id;
  });
  job.updates = updates;
  return job;
}

function handleListUpdates_() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('gm_public_updates');
  if (cached) {
    try { return JSON.parse(cached); } catch (e) {}
  }
  var ss = getSpreadsheet_();
  var updates = readSheetObjects_(ss.getSheetByName('JobUpdates'));
  updates.sort(function(a, b) { return String(b.published_at || '').localeCompare(String(a.published_at || '')); });
  try {
    var json = JSON.stringify(updates);
    if (json.length < 95000) cache.put('gm_public_updates', json, 120);
  } catch (e) {}
  return updates;
}

function handleGetDashboardSummary_(payload, actor) {
  var userId = actor.user_id;
  if (!userId) throw new Error('Authentication required.');
  var ss = getSpreadsheet_();
  var fullProfile = handleGetUserFullProfile_({}, actor);
  var jobs = handleListPublicJobs_({});
  var saved = readSheetObjects_(ss.getSheetByName('SavedJobs')).filter(function(s) { return s.user_id === userId; });
  var apps = readSheetObjects_(ss.getSheetByName('Applications')).filter(function(a) { return a.user_id === userId; });
  var updates = handleListUpdates_().slice(0, 15);
  return {
    profileBundle: fullProfile,
    jobs: jobs,
    savedJobs: saved,
    applications: apps,
    updates: updates
  };
}

function handleSaveJob_(payload, actor) {
  var userId = actor.user_id;
  var jobId = String(payload.job_id || '');
  if (!userId || !jobId) throw new Error('user_id and job_id are required.');
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('SavedJobs');
  var rows = readSheetObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].user_id === userId && rows[i].job_id === jobId) {
      return rows[i];
    }
  }
  var item = { saved_id: generateId_('SAV'), user_id: userId, job_id: jobId, saved_at: nowIso_() };
  appendRowFromObject_(sheet, item);
  return item;
}

function handleUnsubscribeOrUnsaveJob_(payload, actor) {
  var userId = actor.user_id;
  var jobId = String(payload.job_id || '');
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('SavedJobs');
  var rows = readSheetObjects_(sheet);
  for (var i = rows.length - 1; i >= 0; i--) {
    if (rows[i].user_id === userId && rows[i].job_id === jobId) {
      sheet.deleteRow(i + 2);
    }
  }
  return { removed: true };
}

function handleListSavedJobs_(payload, actor) {
  var ss = getSpreadsheet_();
  return readSheetObjects_(ss.getSheetByName('SavedJobs')).filter(function(s) { return s.user_id === actor.user_id; });
}

function handleListApplications_(payload, actor) {
  var ss = getSpreadsheet_();
  return readSheetObjects_(ss.getSheetByName('Applications')).filter(function(a) { return a.user_id === actor.user_id; });
}

function handleUpsertApplication_(payload, actor) {
  return upsertOwnedRow_('Applications', 'application_id', 'APP', actor.user_id, payload, [
    'job_id', 'application_status', 'applied_date', 'application_reference', 'notes'
  ]);
}

function handleDeleteApplication_(payload, actor) {
  return deleteOwnedRow_('Applications', 'application_id', payload.application_id, actor.user_id);
}

function handleSubmitReport_(payload, actor) {
  var ss = getSpreadsheet_();
  var item = {
    report_id: generateId_('RPT'),
    user_id: actor.user_id || 'anonymous',
    job_id: sanitizeCell_(payload.job_id || ''),
    report_type: sanitizeCell_(payload.report_type || 'INCORRECT_INFO'),
    description: sanitizeCell_(payload.description || ''),
    status: 'OPEN',
    created_at: nowIso_(),
    resolved_at: ''
  };
  appendRowFromObject_(ss.getSheetByName('Reports'), item);
  return item;
}

/**
 * ============================================================================
 * 7. PLANS, RAZORPAY PAYMENTS & SUBSCRIPTIONS
 * ============================================================================
 */
function handleListPlans_() {
  var ss = getSpreadsheet_();
  return readSheetObjects_(ss.getSheetByName('Plans')).filter(function(p) { return String(p.active) !== 'false'; });
}

function handleGetSubscriptionStatus_(payload, actor) {
  var ss = getSpreadsheet_();
  return getActiveOrLatestSubscription_(ss, actor.user_id);
}

function handleListPayments_(payload, actor) {
  var ss = getSpreadsheet_();
  return readSheetObjects_(ss.getSheetByName('Payments')).filter(function(p) { return p.user_id === actor.user_id; });
}

function handleCreatePendingPayment_(payload, actor) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var sheet = ss.getSheetByName('Payments');
    var now = nowIso_();
    var item = {
      payment_record_id: generateId_('PAY'),
      user_id: actor.user_id,
      plan_id: payload.plan_id,
      razorpay_order_id: payload.razorpay_order_id,
      razorpay_payment_id: '',
      amount_paise: Number(payload.amount_paise),
      currency: payload.currency || 'INR',
      payment_status: 'CREATED',
      verification_status: 'PENDING',
      refund_status: 'NONE',
      created_at: now,
      verified_at: ''
    };
    appendRowFromObject_(sheet, item);
    return item;
  } finally {
    lock.releaseLock();
  }
}

function handleActivatePaymentAndSubscription_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var ss = getSpreadsheet_();
    var paySheet = ss.getSheetByName('Payments');
    var payments = readSheetObjects_(paySheet);
    var orderId = String(payload.razorpay_order_id || '');
    var paymentId = String(payload.razorpay_payment_id || '');
    var now = nowIso_();

    var payIdx = -1;
    for (var i = 0; i < payments.length; i++) {
      if (payments[i].razorpay_order_id === orderId) { payIdx = i; break; }
    }
    if (payIdx === -1) throw new Error('Order record not found: ' + orderId);
    var payRec = payments[payIdx];

    if (payload.user_id && payRec.user_id !== payload.user_id) {
      throw new Error('Order ownership mismatch.');
    }

    // Idempotency: if already verified with this paymentId, return existing subscription
    if (payRec.verification_status === 'VERIFIED' && payRec.razorpay_payment_id === paymentId) {
      return {
        payment: payRec,
        subscription: getActiveOrLatestSubscription_(ss, payRec.user_id),
        idempotent: true
      };
    }

    // Verify amount and currency match plan
    var plans = readSheetObjects_(ss.getSheetByName('Plans'));
    var plan = plans.find(function(p) { return p.plan_id === payRec.plan_id; });
    if (!plan || Number(plan.price_paise) !== Number(payload.amount_paise)) {
      throw new Error('Payment amount mismatch.');
    }

    updateRowByIndex_(paySheet, payIdx + 2, {
      razorpay_payment_id: paymentId,
      payment_status: 'CAPTURED',
      verification_status: 'VERIFIED',
      verified_at: now
    });

    // Activate or extend annual subscription (calendar year with leap-year handling)
    var subSheet = ss.getSheetByName('Subscriptions');
    var subs = readSheetObjects_(subSheet);
    var activeIdx = -1;
    var todayStr = todayIstStr_();
    for (var j = 0; j < subs.length; j++) {
      if (subs[j].user_id === payRec.user_id && subs[j].status === 'ACTIVE' && subs[j].expiry_date >= todayStr) {
        activeIdx = j;
        break;
      }
    }

    var startDate = todayStr;
    var newExpiry;
    var subRecord;
    if (activeIdx !== -1) {
      // Extend existing active membership without losing remaining days
      var baseDate = subs[activeIdx].expiry_date;
      newExpiry = addCalendarYearsIso_(baseDate, Number(plan.duration_value || 1));
      updateRowByIndex_(subSheet, activeIdx + 2, {
        payment_id: payRec.payment_record_id,
        expiry_date: newExpiry,
        updated_at: now
      });
      subRecord = Object.assign({}, subs[activeIdx], { expiry_date: newExpiry, payment_id: payRec.payment_record_id });
    } else {
      newExpiry = addCalendarYearsIso_(startDate, Number(plan.duration_value || 1));
      subRecord = {
        subscription_id: generateId_('SUB'),
        user_id: payRec.user_id,
        plan_id: payRec.plan_id,
        payment_id: payRec.payment_record_id,
        start_date: startDate,
        expiry_date: newExpiry,
        status: 'ACTIVE',
        created_at: now,
        updated_at: now
      };
      appendRowFromObject_(subSheet, subRecord);
    }

    // Update user role to PREMIUM unless ADMIN/SUPER_ADMIN
    var uSheet = ss.getSheetByName('Users');
    var users = readSheetObjects_(uSheet);
    for (var u = 0; u < users.length; u++) {
      if (users[u].user_id === payRec.user_id && users[u].role === 'USER') {
        updateRowByIndex_(uSheet, u + 2, { role: 'PREMIUM', updated_at: now });
      }
    }

    queueEmailInternal_(ss, payRec.user_id, 'PAYMENT_CONFIRMATION', [], 'PAYCONF_' + paymentId, 1);
    return { payment: payRec, subscription: subRecord, idempotent: false };
  } finally {
    lock.releaseLock();
  }
}

function handleRecordPaymentEvent_(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var ss = getSpreadsheet_();
    var sheet = ss.getSheetByName('PaymentEvents');
    var events = readSheetObjects_(sheet);
    for (var i = 0; i < events.length; i++) {
      if (events[i].payload_hash === payload.payload_hash) {
        return { duplicate: true, event: events[i] };
      }
    }
    var item = {
      event_id: generateId_('EVT'),
      provider: 'RAZORPAY',
      event_type: payload.event_type,
      provider_payment_id: payload.provider_payment_id || '',
      provider_order_id: payload.provider_order_id || '',
      payload_hash: payload.payload_hash,
      processing_status: 'PROCESSED',
      received_at: nowIso_(),
      processed_at: nowIso_()
    };
    appendRowFromObject_(sheet, item);
    return { duplicate: false, event: item };
  } finally {
    lock.releaseLock();
  }
}

function handleUpdatePaymentRefund_(payload) {
  var ss = getSpreadsheet_();
  var paySheet = ss.getSheetByName('Payments');
  var payments = readSheetObjects_(paySheet);
  for (var i = 0; i < payments.length; i++) {
    if (payments[i].razorpay_payment_id === payload.razorpay_payment_id) {
      updateRowByIndex_(paySheet, i + 2, {
        refund_status: payload.refund_status || 'REFUNDED',
        payment_status: 'REFUNDED'
      });
      var subSheet = ss.getSheetByName('Subscriptions');
      var subs = readSheetObjects_(subSheet);
      for (var j = 0; j < subs.length; j++) {
        if (subs[j].payment_id === payments[i].payment_record_id) {
          updateRowByIndex_(subSheet, j + 2, { status: 'CANCELLED', updated_at: nowIso_() });
        }
      }
    }
  }
  return { updated: true };
}

/**
 * ============================================================================
 * 8. ADMIN PORTAL HANDLERS
 * ============================================================================
 */
function handleGetAdminDashboard_(payload, actor) {
  requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var users = readSheetObjects_(ss.getSheetByName('Users'));
  var subs = readSheetObjects_(ss.getSheetByName('Subscriptions'));
  var notifs = readSheetObjects_(ss.getSheetByName('Notifications'));
  var jobs = readSheetObjects_(ss.getSheetByName('JobPosts'));
  var payments = readSheetObjects_(ss.getSheetByName('Payments'));
  var emails = readSheetObjects_(ss.getSheetByName('EmailQueue'));
  var todayStr = todayIstStr_();
  var sevenDays = addDaysIso_(todayStr, 7);

  var verifiedRevenuePaise = 0;
  var refundsCount = 0;
  for (var i = 0; i < payments.length; i++) {
    if (payments[i].verification_status === 'VERIFIED' && payments[i].payment_status === 'CAPTURED') {
      verifiedRevenuePaise += Number(payments[i].amount_paise || 0);
    }
    if (payments[i].payment_status === 'REFUNDED') refundsCount++;
  }

  return {
    total_users: users.filter(function(u) { return u.account_status !== 'DELETED'; }).length,
    new_registrations_7d: users.filter(function(u) { return String(u.created_at || '').slice(0, 10) >= addDaysIso_(todayStr, -7); }).length,
    free_users: users.filter(function(u) { return u.role === 'USER' && u.account_status === 'ACTIVE'; }).length,
    active_premium_users: subs.filter(function(s) { return s.status === 'ACTIVE' && s.expiry_date >= todayStr; }).length,
    expired_memberships: subs.filter(function(s) { return s.status === 'EXPIRED' || (s.status === 'ACTIVE' && s.expiry_date < todayStr); }).length,
    published_notifications: notifs.filter(function(n) { return n.publication_status === 'PUBLISHED'; }).length,
    draft_notifications: notifs.filter(function(n) { return n.publication_status === 'DRAFT' || n.publication_status === 'UNDER_REVIEW'; }).length,
    active_job_posts: jobs.filter(function(j) { return j.publication_status === 'PUBLISHED'; }).length,
    closing_soon: jobs.filter(function(j) { return j.publication_status === 'PUBLISHED' && j.application_end_date >= todayStr && j.application_end_date <= sevenDays; }).length,
    payments_received: payments.filter(function(p) { return p.verification_status === 'VERIFIED'; }).length,
    verified_revenue_inr: Math.round(verifiedRevenuePaise / 100),
    refunds: refundsCount,
    pending_emails: emails.filter(function(e) { return e.processing_status === 'PENDING'; }).length,
    failed_emails: emails.filter(function(e) { return e.processing_status === 'FAILED'; }).length
  };
}

function handleListOrganisations_(payload, actor) {
  requireAdmin_(actor, false);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('Organisations'));
}

function handleUpsertOrganisation_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Organisations');
  var rows = readSheetObjects_(sheet);
  var now = nowIso_();
  var id = payload.organisation_id;
  var data = {
    organisation_name: sanitizeCell_(payload.organisation_name),
    abbreviation: sanitizeCell_(payload.abbreviation),
    recruitment_category: sanitizeCell_(payload.recruitment_category),
    state: sanitizeCell_(payload.state || 'All India'),
    official_website: sanitizeCell_(payload.official_website || ''),
    recruitment_page_url: sanitizeCell_(payload.recruitment_page_url || ''),
    organisation_status: sanitizeCell_(payload.organisation_status || 'ACTIVE'),
    updated_at: now
  };
  if (id) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].organisation_id === id) {
        updateRowByIndex_(sheet, i + 2, data);
        logAudit_(ss, admin.user_id || admin.email, admin.admin_role, 'UPDATE_ORG', 'ORGANISATION', id, data);
        return Object.assign({}, rows[i], data);
      }
    }
  }
  data.organisation_id = generateId_('ORG');
  data.created_at = now;
  appendRowFromObject_(sheet, data);
  logAudit_(ss, admin.user_id || admin.email, admin.admin_role, 'CREATE_ORG', 'ORGANISATION', data.organisation_id, data);
  return data;
}

function handleListAdminNotifications_(payload, actor) {
  requireAdmin_(actor, false);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('Notifications'));
}

function handleUpsertNotification_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Notifications');
  var rows = readSheetObjects_(sheet);
  var now = nowIso_();
  var id = payload.notification_id;
  var data = {
    organisation_id: sanitizeCell_(payload.organisation_id),
    advertisement_number: sanitizeCell_(payload.advertisement_number),
    notification_title: sanitizeCell_(payload.notification_title),
    recruitment_year: sanitizeCell_(payload.recruitment_year),
    notification_pdf_url: sanitizeCell_(payload.notification_pdf_url || ''),
    official_source_url: sanitizeCell_(payload.official_source_url || ''),
    application_url: sanitizeCell_(payload.application_url || ''),
    notification_date: sanitizeCell_(payload.notification_date || ''),
    application_start_date: sanitizeCell_(payload.application_start_date || ''),
    application_end_date: sanitizeCell_(payload.application_end_date || ''),
    application_end_time: sanitizeCell_(payload.application_end_time || '23:59'),
    publication_status: sanitizeCell_(payload.publication_status || 'DRAFT'),
    source_verified_at: sanitizeCell_(payload.source_verified_at || now),
    updated_at: now
  };
  if (id) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].notification_id === id) {
        updateRowByIndex_(sheet, i + 2, data);
        logAudit_(ss, admin.email, admin.admin_role, 'UPDATE_NOTIFICATION', 'NOTIFICATION', id, {});
        return Object.assign({}, rows[i], data);
      }
    }
  }
  // Check duplicate advertisement_number for same organisation
  for (var d = 0; d < rows.length; d++) {
    if (rows[d].organisation_id === data.organisation_id && rows[d].advertisement_number === data.advertisement_number && data.advertisement_number) {
      throw new Error('Duplicate advertisement number for this organisation.');
    }
  }
  data.notification_id = generateId_('NTF');
  data.created_by = admin.email;
  data.created_at = now;
  appendRowFromObject_(sheet, data);
  logAudit_(ss, admin.email, admin.admin_role, 'CREATE_NOTIFICATION', 'NOTIFICATION', data.notification_id, {});
  return data;
}

function handlePublishNotification_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var nSheet = ss.getSheetByName('Notifications');
  var notifs = readSheetObjects_(nSheet);
  var notifId = String(payload.notification_id || '');
  var now = nowIso_();
  var found = null;

  for (var i = 0; i < notifs.length; i++) {
    if (notifs[i].notification_id === notifId) {
      found = notifs[i];
      if (!found.notification_title || !found.official_source_url) {
        throw new Error('Notification title and official source URL are required before publishing.');
      }
      updateRowByIndex_(nSheet, i + 2, { publication_status: 'PUBLISHED', source_verified_at: now, updated_at: now });
      break;
    }
  }
  if (!found) throw new Error('Notification not found.');

  var jSheet = ss.getSheetByName('JobPosts');
  var jobs = readSheetObjects_(jSheet);
  var publishedJobIds = [];
  for (var j = 0; j < jobs.length; j++) {
    if (jobs[j].notification_id === notifId && jobs[j].publication_status !== 'CANCELLED') {
      updateRowByIndex_(jSheet, j + 2, { publication_status: 'PUBLISHED', updated_at: now });
      publishedJobIds.push(jobs[j].job_id);
    }
  }

  // Queue matching job alerts for active premium subscribers
  queueMatchingAlertsForJobs_(ss, publishedJobIds);
  invalidatePublicCache_();
  logAudit_(ss, admin.email, admin.admin_role, 'PUBLISH_NOTIFICATION', 'NOTIFICATION', notifId, { published_jobs: publishedJobIds });
  return { published: true, notification_id: notifId, job_ids: publishedJobIds };
}

function handleArchiveNotification_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var status = payload.status === 'CANCELLED' ? 'CANCELLED' : 'ARCHIVED';
  var now = nowIso_();
  var nSheet = ss.getSheetByName('Notifications');
  var notifs = readSheetObjects_(nSheet);
  for (var i = 0; i < notifs.length; i++) {
    if (notifs[i].notification_id === payload.notification_id) {
      updateRowByIndex_(nSheet, i + 2, { publication_status: status, updated_at: now });
    }
  }
  var jSheet = ss.getSheetByName('JobPosts');
  var jobs = readSheetObjects_(jSheet);
  for (var j = 0; j < jobs.length; j++) {
    if (jobs[j].notification_id === payload.notification_id) {
      updateRowByIndex_(jSheet, j + 2, { publication_status: status, updated_at: now });
    }
  }
  invalidatePublicCache_();
  logAudit_(ss, admin.email, admin.admin_role, 'ARCHIVE_NOTIFICATION', 'NOTIFICATION', payload.notification_id, { status: status });
  return { updated: true, status: status };
}

function handleListAdminJobs_(payload, actor) {
  requireAdmin_(actor, false);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('JobPosts'));
}

function handleUpsertJobPost_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('JobPosts');
  var rows = readSheetObjects_(sheet);
  var now = nowIso_();
  var id = payload.job_id;
  var data = {
    notification_id: sanitizeCell_(payload.notification_id),
    organisation_id: sanitizeCell_(payload.organisation_id),
    job_title: sanitizeCell_(payload.job_title),
    department: sanitizeCell_(payload.department || ''),
    recruitment_category: sanitizeCell_(payload.recruitment_category || ''),
    recruitment_scope: sanitizeCell_(payload.recruitment_scope || 'CENTRAL'),
    employment_type: sanitizeCell_(payload.employment_type || 'Permanent'),
    locations_json: JSON.stringify(payload.locations || ['All India']),
    total_vacancies: Number(payload.total_vacancies || 0),
    category_vacancies_json: JSON.stringify(payload.category_vacancies || {}),
    minimum_age: payload.minimum_age !== '' && payload.minimum_age !== undefined ? Number(payload.minimum_age) : '',
    maximum_age: payload.maximum_age !== '' && payload.maximum_age !== undefined ? Number(payload.maximum_age) : '',
    age_cutoff_date: sanitizeCell_(payload.age_cutoff_date || ''),
    qualification_summary: sanitizeCell_(payload.qualification_summary || ''),
    experience_summary: sanitizeCell_(payload.experience_summary || 'Fresher eligible'),
    salary_min: payload.salary_min !== '' && payload.salary_min !== undefined ? Number(payload.salary_min) : '',
    salary_max: payload.salary_max !== '' && payload.salary_max !== undefined ? Number(payload.salary_max) : '',
    salary_type: sanitizeCell_(payload.salary_type || 'Pay Level'),
    pay_level: sanitizeCell_(payload.pay_level || ''),
    selection_process_json: JSON.stringify(payload.selection_process || []),
    application_fee_json: JSON.stringify(payload.application_fee || {}),
    application_start_date: sanitizeCell_(payload.application_start_date || ''),
    application_end_date: sanitizeCell_(payload.application_end_date || ''),
    application_end_time: sanitizeCell_(payload.application_end_time || '23:59'),
    additional_conditions: sanitizeCell_(payload.additional_conditions || ''),
    publication_status: sanitizeCell_(payload.publication_status || 'DRAFT'),
    updated_at: now
  };
  if (id) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].job_id === id) {
        data.eligibility_rule_version = Number(rows[i].eligibility_rule_version || 1) + 1;
        updateRowByIndex_(sheet, i + 2, data);
        invalidatePublicCache_();
        logAudit_(ss, admin.email, admin.admin_role, 'UPDATE_JOB', 'JOB', id, {});
        return Object.assign({}, rows[i], data);
      }
    }
  }
  data.job_id = generateId_('JOB');
  data.eligibility_rule_version = 1;
  data.created_at = now;
  appendRowFromObject_(sheet, data);
  logAudit_(ss, admin.email, admin.admin_role, 'CREATE_JOB', 'JOB', data.job_id, {});
  return data;
}

function handleSaveEligibilityRules_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('EligibilityRules');
  var rows = readSheetObjects_(sheet);
  var jobId = String(payload.job_id || '');
  var now = nowIso_();
  var nextVersion = 1;
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].job_id === jobId) {
      nextVersion = Math.max(nextVersion, Number(rows[i].rule_version || 1) + 1);
    }
  }
  var rule = {
    rule_id: generateId_('RUL'),
    job_id: jobId,
    rule_version: nextVersion,
    rule_group_json: JSON.stringify(payload.rule_group || {}),
    source_page_reference: sanitizeCell_(payload.source_page_reference || ''),
    mandatory: payload.mandatory !== false,
    verification_status: 'VERIFIED',
    created_by: admin.email,
    created_at: now,
    updated_at: now
  };
  appendRowFromObject_(sheet, rule);
  // Bump rule version on JobPosts
  var jSheet = ss.getSheetByName('JobPosts');
  var jobs = readSheetObjects_(jSheet);
  for (var j = 0; j < jobs.length; j++) {
    if (jobs[j].job_id === jobId) {
      updateRowByIndex_(jSheet, j + 2, { eligibility_rule_version: nextVersion, updated_at: now });
    }
  }
  logAudit_(ss, admin.email, admin.admin_role, 'SAVE_RULES', 'JOB', jobId, { version: nextVersion });
  return rule;
}

function handleSaveAgeRelaxations_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('AgeRelaxations');
  var rows = readSheetObjects_(sheet);
  var jobId = String(payload.job_id || '');
  for (var i = rows.length - 1; i >= 0; i--) {
    if (rows[i].job_id === jobId) sheet.deleteRow(i + 2);
  }
  var list = payload.relaxations || [];
  var inserted = [];
  for (var j = 0; j < list.length; j++) {
    var rec = {
      relaxation_id: generateId_('RLX'),
      job_id: jobId,
      applicable_category: sanitizeCell_(list[j].applicable_category || ''),
      applicable_conditions_json: JSON.stringify(list[j].applicable_conditions || {}),
      relaxation_years: Number(list[j].relaxation_years || 0),
      maximum_relaxed_age: list[j].maximum_relaxed_age ? Number(list[j].maximum_relaxed_age) : '',
      combination_rules_json: JSON.stringify(list[j].combination_rules || {}),
      source_reference: sanitizeCell_(list[j].source_reference || '')
    };
    appendRowFromObject_(sheet, rec);
    inserted.push(rec);
  }
  logAudit_(ss, admin.email, admin.admin_role, 'SAVE_AGE_RELAXATIONS', 'JOB', jobId, { count: inserted.length });
  return inserted;
}

function handleCreateJobUpdate_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var now = nowIso_();
  var update = {
    update_id: generateId_('UPD'),
    notification_id: sanitizeCell_(payload.notification_id || ''),
    job_id: sanitizeCell_(payload.job_id || ''),
    update_type: sanitizeCell_(payload.update_type || 'Corrigendum'),
    update_title: sanitizeCell_(payload.update_title || ''),
    description: sanitizeCell_(payload.description || ''),
    official_url: sanitizeCell_(payload.official_url || ''),
    effective_date: sanitizeCell_(payload.effective_date || todayIstStr_()),
    published_at: now,
    created_by: admin.email
  };
  appendRowFromObject_(ss.getSheetByName('JobUpdates'), update);

  // If deadline extended, update JobPosts application_end_date
  if (payload.new_application_end_date && payload.job_id) {
    var jSheet = ss.getSheetByName('JobPosts');
    var jobs = readSheetObjects_(jSheet);
    for (var i = 0; i < jobs.length; i++) {
      if (jobs[i].job_id === payload.job_id) {
        updateRowByIndex_(jSheet, i + 2, { application_end_date: payload.new_application_end_date, updated_at: now });
      }
    }
  }

  // Queue update emails for users who saved or applied to this job
  if (payload.job_id) {
    queueUpdateAlertsForJob_(ss, payload.job_id, update);
  }
  invalidatePublicCache_();
  logAudit_(ss, admin.email, admin.admin_role, 'CREATE_JOB_UPDATE', 'JOB', payload.job_id || payload.notification_id, update);
  return update;
}

function handleUploadNotificationPdf_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var props = PropertiesService.getScriptProperties();
  var folderId = props.getProperty('NOTIFICATION_PDF_FOLDER_ID');
  if (!folderId) throw new Error('NOTIFICATION_PDF_FOLDER_ID is not configured in Script Properties.');
  var base64 = String(payload.base64 || '');
  var filename = String(payload.filename || 'notification.pdf').replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!/\.pdf$/i.test(filename)) throw new Error('Only PDF files are allowed.');
  var bytes = Utilities.base64Decode(base64);
  if (bytes.length > 10 * 1024 * 1024) throw new Error('PDF exceeds 10 MB limit.');
  // Verify %PDF header magic bytes
  if (bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70) {
    throw new Error('Invalid PDF file signature.');
  }
  var blob = Utilities.newBlob(bytes, 'application/pdf', filename);
  var folder = DriveApp.getFolderById(folderId);
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  logAudit_(getSpreadsheet_(), admin.email, admin.admin_role, 'UPLOAD_PDF', 'DRIVE_FILE', file.getId(), { filename: filename });
  return { file_id: file.getId(), url: file.getUrl(), download_url: 'https://drive.google.com/uc?export=download&id=' + file.getId() };
}

function handleListAdminUsers_(payload, actor) {
  requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  return readSheetObjects_(ss.getSheetByName('Users')).map(function(u) {
    return {
      user_id: u.user_id, email: u.email, full_name: u.full_name,
      role: u.role, account_status: u.account_status,
      onboarding_completed: u.onboarding_completed, created_at: u.created_at, last_login_at: u.last_login_at
    };
  });
}

function handleListAdminPayments_(payload, actor) {
  requireAdmin_(actor, false);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('Payments'));
}

function handleListAdminSubscriptions_(payload, actor) {
  requireAdmin_(actor, false);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('Subscriptions'));
}

function handleListEmailQueue_(payload, actor) {
  requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  return {
    queue: readSheetObjects_(ss.getSheetByName('EmailQueue')).slice(-100).reverse(),
    logs: readSheetObjects_(ss.getSheetByName('EmailLogs')).slice(-100).reverse(),
    remaining_daily_quota: MailApp.getRemainingDailyQuota()
  };
}

function handleRetryEmailQueueItem_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('EmailQueue');
  var rows = readSheetObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].queue_id === payload.queue_id) {
      updateRowByIndex_(sheet, i + 2, { processing_status: 'PENDING', next_retry_at: nowIso_() });
      logAudit_(ss, admin.email, admin.admin_role, 'RETRY_EMAIL', 'EMAIL_QUEUE', payload.queue_id, {});
      return { retried: true };
    }
  }
  throw new Error('Queue item not found.');
}

function handleListReports_(payload, actor) {
  requireAdmin_(actor, false);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('Reports'));
}

function handleResolveReport_(payload, actor) {
  var admin = requireAdmin_(actor, false);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Reports');
  var rows = readSheetObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].report_id === payload.report_id) {
      updateRowByIndex_(sheet, i + 2, { status: payload.status || 'RESOLVED', resolved_at: nowIso_() });
      logAudit_(ss, admin.email, admin.admin_role, 'RESOLVE_REPORT', 'REPORT', payload.report_id, { status: payload.status });
      return { updated: true };
    }
  }
  throw new Error('Report not found.');
}

function handleListAdmins_(payload, actor) {
  requireAdmin_(actor, false);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('Admins'));
}

function handleUpsertAdmin_(payload, actor) {
  var superAdmin = requireAdmin_(actor, true);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Admins');
  var rows = readSheetObjects_(sheet);
  var email = String(payload.email || '').toLowerCase().trim();
  if (!email) throw new Error('Email is required.');
  var now = nowIso_();
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].email).toLowerCase() === email) {
      updateRowByIndex_(sheet, i + 2, {
        admin_role: payload.admin_role || 'ADMIN',
        active: payload.active !== false,
        updated_at: now
      });
      logAudit_(ss, superAdmin.email, 'SUPER_ADMIN', 'UPDATE_ADMIN', 'ADMIN', email, payload);
      return { updated: true };
    }
  }
  var rec = {
    admin_id: generateId_('ADM'),
    user_id: '',
    email: email,
    admin_role: payload.admin_role || 'ADMIN',
    active: payload.active !== false,
    created_at: now,
    updated_at: now
  };
  appendRowFromObject_(sheet, rec);
  logAudit_(ss, superAdmin.email, 'SUPER_ADMIN', 'ADD_ADMIN', 'ADMIN', email, rec);
  return rec;
}

function handleListAuditLogs_(payload, actor) {
  requireAdmin_(actor, false);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('AuditLogs')).slice(-200).reverse();
}

function handleGetSettings_(payload, actor) {
  requireAdmin_(actor, true);
  return readSheetObjects_(getSpreadsheet_().getSheetByName('Settings'));
}

function handleUpdateSetting_(payload, actor) {
  var superAdmin = requireAdmin_(actor, true);
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Settings');
  var rows = readSheetObjects_(sheet);
  var now = nowIso_();
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].setting_key === payload.setting_key) {
      updateRowByIndex_(sheet, i + 2, { setting_value: sanitizeCell_(payload.setting_value), updated_at: now });
      logAudit_(ss, superAdmin.email, 'SUPER_ADMIN', 'UPDATE_SETTING', 'SETTING', payload.setting_key, payload);
      return { updated: true };
    }
  }
  appendRowFromObject_(sheet, {
    setting_key: sanitizeCell_(payload.setting_key),
    setting_value: sanitizeCell_(payload.setting_value),
    description: sanitizeCell_(payload.description || ''),
    updated_at: now
  });
  return { created: true };
}

/**
 * ============================================================================
 * 9. EMAIL AUTOMATION, QUEUE PROCESSING & SCHEDULED TRIGGERS
 * ============================================================================
 */
function queueEmailInternal_(ss, userId, emailType, jobIds, dedupKey, priority) {
  var qSheet = ss.getSheetByName('EmailQueue');
  var existing = readSheetObjects_(qSheet);
  for (var i = 0; i < existing.length; i++) {
    if (existing[i].deduplication_key === dedupKey && existing[i].processing_status !== 'FAILED') {
      return null;
    }
  }
  var now = nowIso_();
  var item = {
    queue_id: generateId_('EML'),
    user_id: userId,
    email_type: emailType,
    job_ids_json: JSON.stringify(jobIds || []),
    deduplication_key: dedupKey,
    scheduled_at: now,
    priority: priority || 3,
    processing_status: 'PENDING',
    retry_count: 0,
    next_retry_at: now,
    created_at: now,
    processed_at: ''
  };
  appendRowFromObject_(qSheet, item);
  return item;
}

function queueMatchingAlertsForJobs_(ss, jobIds) {
  if (!jobIds || jobIds.length === 0) return;
  var todayStr = todayIstStr_();
  var subs = readSheetObjects_(ss.getSheetByName('Subscriptions')).filter(function(s) {
    return s.status === 'ACTIVE' && s.expiry_date >= todayStr;
  });
  var prefs = indexBy_(readSheetObjects_(ss.getSheetByName('UserPreferences')), 'user_id');
  var jobs = readSheetObjects_(ss.getSheetByName('JobPosts')).filter(function(j) {
    return jobIds.indexOf(j.job_id) !== -1;
  });
  var profiles = indexBy_(readSheetObjects_(ss.getSheetByName('UserProfiles')), 'user_id');

  for (var i = 0; i < subs.length; i++) {
    var uid = subs[i].user_id;
    var pref = prefs[uid];
    if (!pref || String(pref.email_enabled) !== 'true') continue;
    var prof = profiles[uid];
    if (!prof || !prof.date_of_birth) continue;

    // Prefilter by recruitment category if configured
    var prefCats = safeParseJson_(pref.recruitment_categories_json, []);
    var matchedIds = [];
    for (var j = 0; j < jobs.length; j++) {
      if (prefCats.length === 0 || prefCats.indexOf(jobs[j].recruitment_category) !== -1) {
        matchedIds.push(jobs[j].job_id);
      }
    }
    if (matchedIds.length > 0) {
      queueEmailInternal_(ss, uid, 'JOB_DIGEST', matchedIds, 'DIGEST_' + uid + '_' + todayStr, 3);
    }
  }
}

function queueUpdateAlertsForJob_(ss, jobId, update) {
  var saved = readSheetObjects_(ss.getSheetByName('SavedJobs')).filter(function(s) { return s.job_id === jobId; });
  var apps = readSheetObjects_(ss.getSheetByName('Applications')).filter(function(a) { return a.job_id === jobId; });
  var prefs = indexBy_(readSheetObjects_(ss.getSheetByName('UserPreferences')), 'user_id');
  var userIds = {};
  saved.forEach(function(s) { userIds[s.user_id] = true; });
  apps.forEach(function(a) { userIds[a.user_id] = true; });

  Object.keys(userIds).forEach(function(uid) {
    var pref = prefs[uid];
    if (pref && String(pref.email_enabled) === 'true') {
      queueEmailInternal_(ss, uid, 'RECRUITMENT_UPDATE', [jobId], 'UPD_' + update.update_id + '_' + uid, 2);
    }
  });
}

function processEmailQueue() {
  var startTime = Date.now();
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    var ss = getSpreadsheet_();
    var settings = getSettingsMap_(ss);
    var batchSize = Number(settings.email_batch_size || 25);
    var reserve = Number(settings.email_quota_reserve || 15);
    var qSheet = ss.getSheetByName('EmailQueue');
    var queue = readSheetObjects_(qSheet);
    var users = indexBy_(readSheetObjects_(ss.getSheetByName('Users')), 'user_id');
    var jobs = indexBy_(readSheetObjects_(ss.getSheetByName('JobPosts')), 'job_id');
    var logSheet = ss.getSheetByName('EmailLogs');
    var now = nowIso_();
    var processed = 0;

    for (var i = 0; i < queue.length && processed < batchSize; i++) {
      if (Date.now() - startTime > MAX_EXECUTION_MS) break;
      var item = queue[i];
      if (item.processing_status !== 'PENDING') continue;
      if (item.next_retry_at && item.next_retry_at > now) continue;

      var remainingQuota = MailApp.getRemainingDailyQuota();
      var isCritical = item.priority <= 1;
      if (!isCritical && remainingQuota <= reserve) {
        Logger.log('Daily MailApp quota reserve reached; deferring non-critical emails.');
        break;
      }
      if (remainingQuota <= 0) break;

      var user = users[item.user_id];
      if (!user || !user.email || user.account_status !== 'ACTIVE') {
        updateRowByIndex_(qSheet, i + 2, { processing_status: 'CANCELLED', processed_at: now });
        continue;
      }

      try {
        var jobIds = safeParseJson_(item.job_ids_json, []);
        var itemJobs = jobIds.map(function(id) { return jobs[id]; }).filter(Boolean);
        var rendered = buildEmailContent_(item.email_type, user, itemJobs);
        var providerRes = sendEmailViaProvider_(user.email, rendered.subject, rendered.html);

        updateRowByIndex_(qSheet, i + 2, { processing_status: 'SENT', processed_at: nowIso_() });
        appendRowFromObject_(logSheet, {
          email_log_id: generateId_('ELG'),
          queue_id: item.queue_id,
          user_id: item.user_id,
          email_type: item.email_type,
          delivery_status: 'SUBMITTED',
          provider_message_id: providerRes.messageId || '',
          error_code: '',
          sent_at: nowIso_()
        });
        processed++;
      } catch (err) {
        var retries = Number(item.retry_count || 0) + 1;
        var nextStatus = retries >= 4 ? 'FAILED' : 'PENDING';
        var backoffMin = Math.pow(2, retries) * 15;
        updateRowByIndex_(qSheet, i + 2, {
          processing_status: nextStatus,
          retry_count: retries,
          next_retry_at: new Date(Date.now() + backoffMin * 60000).toISOString()
        });
        appendRowFromObject_(logSheet, {
          email_log_id: generateId_('ELG'),
          queue_id: item.queue_id,
          user_id: item.user_id,
          email_type: item.email_type,
          delivery_status: 'FAILED',
          provider_message_id: '',
          error_code: String(err.message || err).slice(0, 120),
          sent_at: nowIso_()
        });
      }
    }
  } finally {
    lock.releaseLock();
  }
}

function sendEmailViaProvider_(toEmail, subject, htmlBody) {
  var props = PropertiesService.getScriptProperties();
  var provider = (props.getProperty('EMAIL_PROVIDER') || 'mailapp').toLowerCase();
  var apiKey = props.getProperty('EMAIL_PROVIDER_API_KEY') || '';
  var sender = props.getProperty('SENDER_EMAIL') || 'support@ceeras.in';

  if (provider === 'resend' && apiKey) {
    var resp = UrlFetchApp.fetch('https://api.resend.com/emails', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + apiKey },
      payload: JSON.stringify({ from: 'GovtMatch by CEERAS <' + sender + '>', to: [toEmail], subject: subject, html: htmlBody })
    });
    var parsed = JSON.parse(resp.getContentText());
    return { messageId: parsed.id || 'resend' };
  }

  if (provider === 'brevo' && apiKey) {
    var bResp = UrlFetchApp.fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'post',
      contentType: 'application/json',
      headers: { 'api-key': apiKey },
      payload: JSON.stringify({
        sender: { name: 'GovtMatch by CEERAS', email: sender },
        to: [{ email: toEmail }],
        subject: subject,
        htmlContent: htmlBody
      })
    });
    var bParsed = JSON.parse(bResp.getContentText());
    return { messageId: bParsed.messageId || 'brevo' };
  }

  MailApp.sendEmail({
    to: toEmail,
    subject: subject,
    htmlBody: htmlBody,
    name: 'GovtMatch by CEERAS'
  });
  return { messageId: 'mailapp_' + Date.now() };
}

function buildEmailContent_(emailType, user, jobs) {
  var props = PropertiesService.getScriptProperties();
  var appUrl = props.getProperty('APP_URL') || 'https://govtmatch.ceeras.in';
  var unsubUrl = ScriptApp.getService().getUrl() + '?action=unsubscribe&token=' + encodeURIComponent(createUnsubscribeToken_(user.user_id));
  var firstName = (user.full_name || 'Candidate').split(' ')[0];

  var subject = 'GovtMatch by CEERAS Notification';
  var preheader = 'Update from GovtMatch by CEERAS';
  var bodyRows = '';

  if (emailType === 'WELCOME') {
    subject = 'Welcome to GovtMatch by CEERAS';
    preheader = 'Complete your eligibility profile to see exact Central, State, and PSU matches.';
    bodyRows = '<h1 style="margin:0 0 12px;font-size:20px;line-height:1.25;color:#102A43;">Welcome to GovtMatch, ' + escapeHtml_(firstName) + '</h1>' +
      '<p style="margin:0 0 14px;">Your account on <strong>GovtMatch by CEERAS</strong> is ready. Complete your eligibility profile so our deterministic engine can evaluate your exact age on cut-off dates, qualifications, and category relaxations.</p>' +
      '<p style="margin:20px 0 4px;"><a href="' + appUrl + '/onboarding" class="email-btn" style="display:inline-block;padding:13px 22px;background:#027F81;color:#FFFFFF;text-decoration:none;border-radius:6px;font-size:15px;font-weight:600;">Complete Eligibility Profile</a></p>';
  } else if (emailType === 'PAYMENT_CONFIRMATION') {
    subject = 'GovtMatch Premium Membership Activated';
    preheader = 'Payment of INR 49 verified. Your GovtMatch Premium annual membership is active.';
    bodyRows = '<span style="display:inline-block;padding:3px 9px;background:#ECFDF5;border:1px solid #BBF7D0;color:#15803D;font-size:12px;font-weight:600;border-radius:4px;margin-bottom:10px;">Payment Verified</span>' +
      '<h1 style="margin:0 0 10px;font-size:20px;line-height:1.25;color:#102A43;">GovtMatch Premium Activated</h1>' +
      '<p style="margin:0 0 14px;">Hello ' + escapeHtml_(firstName) + ', your payment of <strong>INR 49</strong> has been verified and your <strong>GovtMatch Premium</strong> annual membership is active.</p>' +
      '<p style="margin:20px 0 4px;"><a href="' + appUrl + '/membership" class="email-btn" style="display:inline-block;padding:13px 22px;background:#027F81;color:#FFFFFF;text-decoration:none;border-radius:6px;font-size:15px;font-weight:600;">View Membership &amp; Receipt</a></p>';
  } else if (emailType === 'DEADLINE_REMINDER') {
    subject = 'Application Deadline Reminder - GovtMatch by CEERAS';
    preheader = 'Action required: application closing soon for your saved or tracked government job(s).';
    bodyRows = '<span style="display:inline-block;padding:3px 9px;background:#FFFBEB;border:1px solid #FDE68A;color:#B45309;font-size:12px;font-weight:600;border-radius:4px;margin-bottom:10px;">Deadline Reminder</span>' +
      '<h1 style="margin:0 0 10px;font-size:20px;line-height:1.25;color:#102A43;">Application Closing Soon</h1>' +
      '<p style="margin:0 0 14px;color:#475569;">Hello ' + escapeHtml_(firstName) + ', the following saved or tracked government jobs have upcoming closing dates:</p>' + renderJobsTableHtml_(jobs, appUrl);
  } else if (emailType === 'RECRUITMENT_UPDATE') {
    subject = 'Recruitment Update - GovtMatch by CEERAS';
    preheader = 'Official update published for a recruitment you saved or applied to.';
    bodyRows = '<h1 style="margin:0 0 10px;font-size:20px;line-height:1.25;color:#102A43;">Recruitment Update</h1>' +
      '<p style="margin:0 0 14px;color:#475569;">Hello ' + escapeHtml_(firstName) + ', an update has been published for a recruitment you are tracking:</p>' + renderJobsTableHtml_(jobs, appUrl);
  } else if (emailType === 'MEMBERSHIP_EXPIRY_REMINDER') {
    subject = 'GovtMatch Premium Renewal Reminder';
    preheader = 'Your annual GovtMatch Premium membership is due to expire in 7 days.';
    bodyRows = '<h1 style="margin:0 0 10px;font-size:20px;line-height:1.25;color:#102A43;">Renewal Reminder</h1>' +
      '<p style="margin:0 0 14px;">Hello ' + escapeHtml_(firstName) + ', your annual GovtMatch Premium membership is due to expire soon. Renew manually for INR 49/year to continue receiving personalised alerts.</p>' +
      '<p style="margin:20px 0 4px;"><a href="' + appUrl + '/pricing" class="email-btn" style="display:inline-block;padding:13px 22px;background:#027F81;color:#FFFFFF;text-decoration:none;border-radius:6px;font-size:15px;font-weight:600;">Renew Membership</a></p>';
  } else {
    subject = 'Eligible Government Jobs Digest - GovtMatch by CEERAS';
    preheader = 'New government recruitment notifications matched to your GovtMatch profile.';
    bodyRows = '<h1 style="margin:0 0 10px;font-size:20px;line-height:1.25;color:#102A43;">Eligible Government Jobs Digest</h1>' +
      '<p style="margin:0 0 14px;color:#475569;">Hello ' + escapeHtml_(firstName) + ', these active recruitment notifications match your eligibility profile and preferences:</p>' + renderJobsTableHtml_(jobs, appUrl) +
      '<p style="margin:20px 0 4px;"><a href="' + appUrl + '/eligible-jobs" class="email-btn" style="display:inline-block;padding:13px 22px;background:#027F81;color:#FFFFFF;text-decoration:none;border-radius:6px;font-size:15px;font-weight:600;">View All Eligible Matches</a></p>';
  }

  var html = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">' +
    '<meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark">' +
    '<style>@media only screen and (max-width:600px){.email-wrap{padding:12px 8px !important;}.email-body{padding:20px 16px !important;}.email-btn{display:block !important;width:100% !important;text-align:center !important;box-sizing:border-box !important;}}</style></head>' +
    '<body style="margin:0;padding:0;background:#F5F8FA;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif;color:#172B3A;">' +
    '<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">' + escapeHtml_(preheader) + '</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="email-wrap" style="background:#F5F8FA;padding:24px 12px;"><tr><td align="center">' +
    '<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border-radius:10px;overflow:hidden;">' +
    '<tr><td style="padding:20px 24px;background-color:#0A2540;background-image:linear-gradient(135deg,#0A2540 0%,#016567 60%,#027F81 100%);color:#FFFFFF;">' +
    '<strong style="font-size:19px;letter-spacing:-0.3px;">Govt<span style="color:#5EEAD4;">Match</span></strong> <span style="font-size:11px;color:#CBD5E1;letter-spacing:1.2px;text-transform:uppercase;">by CEERAS</span></td></tr>' +
    '<tr><td class="email-body" style="padding:26px 24px;font-size:15px;line-height:1.6;">' + bodyRows + '</td></tr>' +
    '<tr><td style="padding:16px 24px;border-top:1px solid #E2E8F0;font-size:12px;line-height:1.5;color:#64748B;background:#F8FAFC;">' +
    '<p style="margin:0 0 8px;">GovtMatch by CEERAS is an independent platform not affiliated with any government authority. Verify details using official notifications.</p>' +
    '<a href="' + appUrl + '/preferences" style="color:#027F81;text-decoration:underline;">Manage Email Preferences</a> &nbsp;|&nbsp; <a href="' + unsubUrl + '" style="color:#64748B;text-decoration:underline;">Unsubscribe</a>' +
    '</td></tr></table></td></tr></table></body></html>';

  return { subject: subject, html: html };
}

function renderJobsTableHtml_(jobs, appUrl) {
  if (!jobs || jobs.length === 0) return '<p>Visit your dashboard for the latest opportunities.</p>';
  var html = '';
  for (var i = 0; i < jobs.length; i++) {
    var j = jobs[i];
    html += '<table role="presentation" width="100%" cellpadding="14" cellspacing="0" style="border:1px solid #E2E8F0;border-left:3px solid #027F81;border-radius:6px;background:#F8FAFC;margin:0 0 12px;">' +
      '<tr><td>' +
      '<div style="font-size:12px;color:#016567;font-weight:600;margin-bottom:4px;">' + escapeHtml_(j.recruitment_category || 'Government') + ' &nbsp;|&nbsp; Closing: ' + escapeHtml_(j.application_end_date || 'See notification') + '</div>' +
      '<div style="font-size:16px;font-weight:700;color:#102A43;line-height:1.3;margin-bottom:6px;">' + escapeHtml_(j.job_title) + '</div>' +
      (j.qualification_summary ? '<div style="font-size:13px;color:#475569;margin-bottom:8px;">' + escapeHtml_(j.qualification_summary) + '</div>' : '') +
      '<a href="' + appUrl + '/job?id=' + encodeURIComponent(j.job_id) + '" style="font-size:13px;color:#027F81;font-weight:600;text-decoration:underline;">View Eligibility &amp; Official Links &rarr;</a>' +
      '</td></tr></table>';
  }
  return html;
}

function generateDailyJobDigests() {
  var ss = getSpreadsheet_();
  var today = todayIstStr_();
  var published = readSheetObjects_(ss.getSheetByName('JobPosts')).filter(function(j) {
    return j.publication_status === 'PUBLISHED' && (!j.application_end_date || j.application_end_date >= today);
  }).slice(0, 10).map(function(j) { return j.job_id; });
  if (published.length > 0) queueMatchingAlertsForJobs_(ss, published);
}

function generateWeeklyJobDigests() {
  var ss = getSpreadsheet_();
  var today = todayIstStr_();
  var subs = readSheetObjects_(ss.getSheetByName('Subscriptions')).filter(function(s) {
    return s.status === 'ACTIVE' && s.expiry_date >= today;
  });
  var prefs = indexBy_(readSheetObjects_(ss.getSheetByName('UserPreferences')), 'user_id');
  var jobs = readSheetObjects_(ss.getSheetByName('JobPosts')).filter(function(j) {
    return j.publication_status === 'PUBLISHED' && (!j.application_end_date || j.application_end_date >= today);
  }).slice(0, 12).map(function(j) { return j.job_id; });
  if (jobs.length === 0) return;

  subs.forEach(function(s) {
    var pref = prefs[s.user_id];
    if (pref && String(pref.email_enabled) === 'true' && pref.email_frequency === 'WEEKLY') {
      queueEmailInternal_(ss, s.user_id, 'JOB_DIGEST', jobs, 'WEEKLY_' + s.user_id + '_' + today, 3);
    }
  });
}

function generateDeadlineReminders() {
  var ss = getSpreadsheet_();
  var today = todayIstStr_();
  var targets = [addDaysIso_(today, 7), addDaysIso_(today, 3), addDaysIso_(today, 1)];
  var jobs = indexBy_(readSheetObjects_(ss.getSheetByName('JobPosts')), 'job_id');
  var saved = readSheetObjects_(ss.getSheetByName('SavedJobs'));
  var apps = readSheetObjects_(ss.getSheetByName('Applications'));
  var prefs = indexBy_(readSheetObjects_(ss.getSheetByName('UserPreferences')), 'user_id');

  var userJobs = {};
  saved.forEach(function(s) { userJobs[s.user_id] = userJobs[s.user_id] || []; userJobs[s.user_id].push(s.job_id); });
  apps.forEach(function(a) { userJobs[a.user_id] = userJobs[a.user_id] || []; userJobs[a.user_id].push(a.job_id); });

  Object.keys(userJobs).forEach(function(uid) {
    var pref = prefs[uid];
    if (!pref || String(pref.email_enabled) !== 'true' || String(pref.deadline_alerts) !== 'true') return;
    var dueJobs = [];
    userJobs[uid].forEach(function(jid) {
      var j = jobs[jid];
      if (j && j.publication_status === 'PUBLISHED' && targets.indexOf(j.application_end_date) !== -1 && dueJobs.indexOf(jid) === -1) {
        dueJobs.push(jid);
      }
    });
    if (dueJobs.length > 0) {
      queueEmailInternal_(ss, uid, 'DEADLINE_REMINDER', dueJobs, 'DDL_' + uid + '_' + today + '_' + dueJobs.join(','), 2);
    }
  });
}

function processMembershipExpirations() {
  var ss = getSpreadsheet_();
  var today = todayIstStr_();
  var subSheet = ss.getSheetByName('Subscriptions');
  var subs = readSheetObjects_(subSheet);
  var uSheet = ss.getSheetByName('Users');
  var users = readSheetObjects_(uSheet);
  var now = nowIso_();

  for (var i = 0; i < subs.length; i++) {
    if (subs[i].status === 'ACTIVE' && subs[i].expiry_date && subs[i].expiry_date < today) {
      updateRowByIndex_(subSheet, i + 2, { status: 'EXPIRED', updated_at: now });
      for (var u = 0; u < users.length; u++) {
        if (users[u].user_id === subs[i].user_id && users[u].role === 'PREMIUM') {
          updateRowByIndex_(uSheet, u + 2, { role: 'USER', updated_at: now });
        }
      }
    }
  }
}

function generateMembershipRenewalReminders() {
  var ss = getSpreadsheet_();
  var targetDate = addDaysIso_(todayIstStr_(), 7);
  var subs = readSheetObjects_(ss.getSheetByName('Subscriptions'));
  subs.forEach(function(s) {
    if (s.status === 'ACTIVE' && s.expiry_date === targetDate) {
      queueEmailInternal_(ss, s.user_id, 'MEMBERSHIP_EXPIRY_REMINDER', [], 'RENEW_' + s.subscription_id + '_' + targetDate, 2);
    }
  });
}

function cleanupExpiredSessions() {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Sessions');
  var rows = readSheetObjects_(sheet);
  var now = nowIso_();
  for (var i = rows.length - 1; i >= 0; i--) {
    if ((rows[i].expires_at && rows[i].expires_at < now) || rows[i].revoked_at) {
      sheet.deleteRow(i + 2);
    }
  }
}

function cleanupExpiredRequestNonces() {
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('RequestNonces');
  var rows = readSheetObjects_(sheet);
  var now = nowIso_();
  for (var i = rows.length - 1; i >= 0; i--) {
    if (rows[i].expires_at && rows[i].expires_at < now) {
      sheet.deleteRow(i + 2);
    }
  }
}

function reconcilePendingPayments() {
  // Marks very old (>24h) unverified CREATED payment orders as FAILED
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName('Payments');
  var rows = readSheetObjects_(sheet);
  var cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  for (var i = 0; i < rows.length; i++) {
    if (rows[i].payment_status === 'CREATED' && rows[i].verification_status === 'PENDING' && rows[i].created_at < cutoff) {
      updateRowByIndex_(sheet, i + 2, { payment_status: 'FAILED', verification_status: 'FAILED' });
    }
  }
}

function createUnsubscribeToken_(userId) {
  var secret = PropertiesService.getScriptProperties().getProperty('APPS_SCRIPT_SHARED_SECRET') || 'fallback';
  var payload = userId + '.' + Date.now();
  var sig = computeHmacSha256Hex_(secret, payload);
  return Utilities.base64EncodeWebSafe(payload + '.' + sig);
}

function handleSignedUnsubscribeGet_(token) {
  try {
    var raw = Utilities.newBlob(Utilities.base64DecodeWebSafe(token)).getDataAsString();
    var parts = raw.split('.');
    if (parts.length !== 3) throw new Error('Invalid token');
    var secret = PropertiesService.getScriptProperties().getProperty('APPS_SCRIPT_SHARED_SECRET') || 'fallback';
    var expected = computeHmacSha256Hex_(secret, parts[0] + '.' + parts[1]);
    if (!constantTimeEqual_(parts[2], expected)) throw new Error('Invalid signature');

    var ss = getSpreadsheet_();
    var pSheet = ss.getSheetByName('UserPreferences');
    var prefs = readSheetObjects_(pSheet);
    for (var i = 0; i < prefs.length; i++) {
      if (prefs[i].user_id === parts[0]) {
        updateRowByIndex_(pSheet, i + 2, { email_enabled: false, updated_at: nowIso_() });
      }
    }
    return HtmlService.createHtmlOutput('<div style="font-family:Inter,Arial,sans-serif;max-width:520px;margin:40px auto;padding:24px;border:1px solid #E2E8F0;border-radius:8px;"><h2 style="color:#102A43;">Unsubscribed</h2><p>You have been unsubscribed from optional GovtMatch by CEERAS recruitment emails.</p></div>');
  } catch (e) {
    return HtmlService.createHtmlOutput('<p>Invalid or expired unsubscribe link.</p>');
  }
}

/**
 * ============================================================================
 * 10. SHARED UTILITIES & DATA ACCESS HELPERS
 * ============================================================================
 */
function getSpreadsheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function readSheetObjects_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return [];
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var result = [];
  for (var r = 1; r < values.length; r++) {
    var obj = {};
    var empty = true;
    for (var c = 0; c < headers.length; c++) {
      var val = values[r][c];
      if (val instanceof Date) {
        val = Utilities.formatDate(val, DEFAULT_TIMEZONE, 'yyyy-MM-dd');
      }
      if (val !== '' && val !== null && val !== undefined) empty = false;
      obj[headers[c]] = val;
    }
    if (!empty) result.push(obj);
  }
  return result;
}

function appendRowFromObject_(sheet, obj) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var row = headers.map(function(h) {
    var v = obj[h] !== undefined ? obj[h] : '';
    return sanitizeCell_(v);
  });
  sheet.appendRow(row);
}

function updateRowByIndex_(sheet, rowIndex, updates) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var range = sheet.getRange(rowIndex, 1, 1, headers.length);
  var current = range.getValues()[0];
  for (var i = 0; i < headers.length; i++) {
    var key = headers[i];
    if (updates.hasOwnProperty(key)) {
      current[i] = sanitizeCell_(updates[key]);
    }
  }
  range.setValues([current]);
}

function upsertOwnedRow_(sheetName, idField, prefix, userId, payload, allowedFields) {
  if (!userId) throw new Error('Authentication required.');
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(sheetName);
  var rows = readSheetObjects_(sheet);
  var now = nowIso_();
  var recId = payload[idField];
  var data = {};
  allowedFields.forEach(function(f) {
    if (payload.hasOwnProperty(f)) data[f] = sanitizeCell_(payload[f]);
  });
  data.updated_at = now;

  if (recId) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i][idField] === recId && rows[i].user_id === userId) {
        updateRowByIndex_(sheet, i + 2, data);
        return Object.assign({}, rows[i], data);
      }
    }
    throw new Error('Record not found or access denied.');
  }
  data[idField] = generateId_(prefix);
  data.user_id = userId;
  data.created_at = now;
  appendRowFromObject_(sheet, data);
  return data;
}

function deleteOwnedRow_(sheetName, idField, recId, userId) {
  if (!userId || !recId) throw new Error('Record ID and authentication required.');
  var ss = getSpreadsheet_();
  var sheet = ss.getSheetByName(sheetName);
  var rows = readSheetObjects_(sheet);
  for (var i = rows.length - 1; i >= 0; i--) {
    if (rows[i][idField] === recId && rows[i].user_id === userId) {
      sheet.deleteRow(i + 2);
      return { deleted: true };
    }
  }
  throw new Error('Record not found or access denied.');
}

function resolveAdminRoleForEmail_(ss, email) {
  var e = String(email || '').toLowerCase().trim();
  var superEmail = String(PropertiesService.getScriptProperties().getProperty('SUPER_ADMIN_EMAIL') || '').toLowerCase().trim();
  if (superEmail && e === superEmail) return 'SUPER_ADMIN';
  var admins = readSheetObjects_(ss.getSheetByName('Admins'));
  for (var i = 0; i < admins.length; i++) {
    if (String(admins[i].email || '').toLowerCase().trim() === e && String(admins[i].active) !== 'false') {
      return admins[i].admin_role || 'ADMIN';
    }
  }
  return null;
}

function hasActiveSubscription_(ss, userId) {
  var sub = getActiveOrLatestSubscription_(ss, userId);
  return Boolean(sub && sub.is_active);
}

function getActiveOrLatestSubscription_(ss, userId) {
  var subs = readSheetObjects_(ss.getSheetByName('Subscriptions')).filter(function(s) { return s.user_id === userId; });
  if (subs.length === 0) return { status: 'NONE', is_active: false };
  subs.sort(function(a, b) { return String(b.expiry_date || '').localeCompare(String(a.expiry_date || '')); });
  var latest = subs[0];
  var today = todayIstStr_();
  var isActive = latest.status === 'ACTIVE' && latest.expiry_date >= today;
  return Object.assign({}, latest, { is_active: isActive });
}

function logAudit_(ss, actorId, actorRole, actionType, targetType, targetId, meta) {
  appendRowFromObject_(ss.getSheetByName('AuditLogs'), {
    audit_id: generateId_('AUD'),
    actor_user_id: actorId,
    actor_role: actorRole,
    action_type: actionType,
    target_type: targetType,
    target_id: targetId,
    metadata_json: JSON.stringify(meta || {}),
    created_at: nowIso_()
  });
}

function getSettingsMap_(ss) {
  var rows = readSheetObjects_(ss.getSheetByName('Settings'));
  var map = {};
  rows.forEach(function(r) { map[r.setting_key] = r.setting_value; });
  return map;
}

function sanitizeCell_(val) {
  if (typeof val !== 'string') return val;
  var clean = val.replace(/\r/g, ' ');
  if (/^[=+\-@\t]/.test(clean)) return "'" + clean;
  return clean;
}

function computeHmacSha256Hex_(secret, msg) {
  var sigBytes = Utilities.computeHmacSha256Signature(msg, secret);
  return sigBytes.map(function(b) {
    var v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? '0' + v : v;
  }).join('');
}

function constantTimeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var res = 0;
  for (var i = 0; i < a.length; i++) {
    res |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return res === 0;
}

function generateId_(prefix) {
  return prefix + '_' + Utilities.getUuid().replace(/-/g, '').slice(0, 16).toUpperCase();
}

function nowIso_() {
  return new Date().toISOString();
}

function todayIstStr_() {
  return Utilities.formatDate(new Date(), DEFAULT_TIMEZONE, 'yyyy-MM-dd');
}

function addDaysIso_(isoDate, days) {
  var parts = isoDate.split('-').map(Number);
  var d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days));
  return d.toISOString().slice(0, 10);
}

/**
 * Add calendar years with explicit leap-year Feb 29 handling.
 * Example: 2024-02-29 + 1 year -> 2025-02-28 (or Feb 29 if target year is leap).
 */
function addCalendarYearsIso_(isoDate, years) {
  var parts = isoDate.split('-').map(Number);
  var targetYear = parts[0] + years;
  var month = parts[1];
  var day = parts[2];
  var isLeap = (targetYear % 4 === 0 && targetYear % 100 !== 0) || targetYear % 400 === 0;
  if (month === 2 && day === 29 && !isLeap) {
    day = 28;
  }
  return targetYear + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
}

function indexBy_(arr, key) {
  var map = {};
  for (var i = 0; i < arr.length; i++) map[arr[i][key]] = arr[i];
  return map;
}

function safeParseJson_(str, fallback) {
  try { return JSON.parse(str); } catch (e) { return fallback; }
}

function escapeHtml_(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
