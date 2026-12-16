/**
 * GovtMatch by CEERAS - Master Reference Data
 * Shared between Cloudflare Functions and Frontend modules.
 */

export const INDIAN_STATES = [
  { code: 'AP', name: 'Andhra Pradesh', type: 'STATE' },
  { code: 'AR', name: 'Arunachal Pradesh', type: 'STATE' },
  { code: 'AS', name: 'Assam', type: 'STATE' },
  { code: 'BR', name: 'Bihar', type: 'STATE' },
  { code: 'CG', name: 'Chhattisgarh', type: 'STATE' },
  { code: 'GA', name: 'Goa', type: 'STATE' },
  { code: 'GJ', name: 'Gujarat', type: 'STATE' },
  { code: 'HR', name: 'Haryana', type: 'STATE' },
  { code: 'HP', name: 'Himachal Pradesh', type: 'STATE' },
  { code: 'JH', name: 'Jharkhand', type: 'STATE' },
  { code: 'KA', name: 'Karnataka', type: 'STATE' },
  { code: 'KL', name: 'Kerala', type: 'STATE' },
  { code: 'MP', name: 'Madhya Pradesh', type: 'STATE' },
  { code: 'MH', name: 'Maharashtra', type: 'STATE' },
  { code: 'MN', name: 'Manipur', type: 'STATE' },
  { code: 'ML', name: 'Meghalaya', type: 'STATE' },
  { code: 'MZ', name: 'Mizoram', type: 'STATE' },
  { code: 'NL', name: 'Nagaland', type: 'STATE' },
  { code: 'OD', name: 'Odisha', type: 'STATE' },
  { code: 'PB', name: 'Punjab', type: 'STATE' },
  { code: 'RJ', name: 'Rajasthan', type: 'STATE' },
  { code: 'SK', name: 'Sikkim', type: 'STATE' },
  { code: 'TN', name: 'Tamil Nadu', type: 'STATE' },
  { code: 'TS', name: 'Telangana', type: 'STATE' },
  { code: 'TR', name: 'Tripura', type: 'STATE' },
  { code: 'UP', name: 'Uttar Pradesh', type: 'STATE' },
  { code: 'UK', name: 'Uttarakhand', type: 'STATE' },
  { code: 'WB', name: 'West Bengal', type: 'STATE' },
];

export const UNION_TERRITORIES = [
  { code: 'AN', name: 'Andaman and Nicobar Islands', type: 'UT' },
  { code: 'CH', name: 'Chandigarh', type: 'UT' },
  { code: 'DN', name: 'Dadra and Nagar Haveli and Daman and Diu', type: 'UT' },
  { code: 'DL', name: 'Delhi', type: 'UT' },
  { code: 'JK', name: 'Jammu and Kashmir', type: 'UT' },
  { code: 'LA', name: 'Ladakh', type: 'UT' },
  { code: 'LD', name: 'Lakshadweep', type: 'UT' },
  { code: 'PY', name: 'Puducherry', type: 'UT' },
];

export const ALL_LOCATIONS = [...INDIAN_STATES, ...UNION_TERRITORIES];

export const QUALIFICATION_TYPES = [
  '8th Standard',
  '10th / SSC',
  '12th / Intermediate',
  'ITI',
  'Polytechnic Diploma',
  'Other Diploma',
  "Bachelor's Degree",
  'Engineering Degree',
  'Professional Degree',
  "Master's Degree",
  'PG Diploma',
  'M.Phil.',
  'Ph.D.',
  'Other Recognised Qualification',
];

export const DEGREE_NAMES = [
  '8th Pass', '10th / Matric', '12th / HSC', 'ITI Trade Certificate', 'Diploma',
  'B.A.', 'B.Com.', 'B.Sc.', 'BCA', 'BBA', 'B.E.', 'B.Tech', 'B.Ed.', 'B.Pharm.',
  'MBBS', 'LLB', 'MCA', 'MBA', 'M.A.', 'M.Com.', 'M.Sc.', 'M.E.', 'M.Tech',
  'M.Ed.', 'M.Pharm.', 'LLM', 'PG Diploma', 'M.Phil.', 'Ph.D.', 'Other',
];

export const SPECIALISATIONS = [
  'Computer Science and Engineering',
  'Information Technology',
  'Computer Engineering',
  'Artificial Intelligence',
  'Data Science',
  'Cybersecurity',
  'Electronics and Communication',
  'Electrical Engineering',
  'Mechanical Engineering',
  'Civil Engineering',
  'Chemical Engineering',
  'Instrumentation',
  'Agriculture',
  'Biotechnology',
  'Mathematics',
  'Physics',
  'Chemistry',
  'Commerce',
  'Economics',
  'Management',
  'English',
  'Law',
  'Nursing',
  'Pharmacy',
  'General / All Streams',
  'Other',
];

export const BRANCH_ALIASES = {
  'Computer Science and Engineering': ['CSE', 'Computer Science', 'CS', 'Comp Sci', 'Computer Science & Engineering'],
  'Information Technology': ['IT', 'Info Tech', 'Information Tech'],
  'Computer Engineering': ['CE', 'Comp Engg', 'Computer Engg'],
  'Electronics and Communication': ['ECE', 'Electronics & Communication Engineering', 'Electronics and Communication Engineering'],
  'Electrical Engineering': ['EE', 'EEE', 'Electrical & Electronics Engineering'],
  'Mechanical Engineering': ['ME', 'Mech', 'Mechanical'],
  'Civil Engineering': ['CE_CIVIL', 'Civil'],
  'Chemical Engineering': ['CHE', 'Chemical'],
  'Instrumentation': ['IE', 'Instrumentation Engineering', 'ICE'],
};

export const RESERVATION_CATEGORIES = [
  { code: 'UR', label: 'UR / General' },
  { code: 'EWS', label: 'EWS' },
  { code: 'OBC', label: 'OBC' },
  { code: 'OBC_NCL', label: 'OBC-NCL' },
  { code: 'SC', label: 'SC' },
  { code: 'ST', label: 'ST' },
  { code: 'PREFER_NOT', label: 'Prefer not to disclose' },
];

export const RECRUITMENT_CATEGORIES = [
  'Central Government',
  'State Government',
  'PSU',
  'Railways',
  'Banking',
  'Insurance',
  'Research Institutions',
  'Government Universities',
  'Defence',
  'Police',
  'Judiciary',
  'Healthcare',
  'Agriculture',
  'Autonomous Institutions',
  'Government Apprenticeships',
  'Contractual Government Employment',
  'Government-Funded Institutions',
];

export const SELECTION_PROCESS_OPTIONS = [
  'CBT Only',
  'Written Examination Only',
  'No Interview',
  'Interview Only',
  'Written Examination and Interview',
  'GATE-based Selection',
  'Merit-based Selection',
  'Skill Test',
  'Physical Test',
];

export const EMPLOYMENT_TYPES = [
  'Permanent',
  'Contractual',
  'Fixed-Term',
  'Apprenticeship',
  'Trainee',
];

export const APPLICATION_STATUSES = [
  'Interested',
  'Saved',
  'Planning to apply',
  'Applied',
  'Fee paid',
  'Correction pending',
  'Admit card released',
  'Exam scheduled',
  'Exam completed',
  'Answer key released',
  'Result awaited',
  'Shortlisted',
  'Interview scheduled',
  'Document verification',
  'Selected',
  'Not selected',
  'Withdrawn',
];

export const UPDATE_TYPES = [
  'Application Opening',
  'Application Deadline Extension',
  'Corrigendum',
  'Vacancy Revision',
  'Eligibility Revision',
  'Correction Window',
  'Examination Schedule',
  'Examination Postponement',
  'Admit Card',
  'Answer Key',
  'Result',
  'Shortlist',
  'Interview',
  'Document Verification',
  'Final Selection',
  'Recruitment Cancellation',
];
