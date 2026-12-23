/**
 * GovtMatch — Canonical SEO Catalog: URLs, Slugs, Landings, Organisations, Tools & Guides
 */

import { ALL_LOCATIONS } from './masters.js';

export const SITE_URL = 'https://govtmatch.ceeras.in';
export const SITE_NAME = 'GovtMatch';
export const ASSET_VERSION = '20261231f';

export function getCanonicalBase(env) {
  return String(env?.APP_URL || SITE_URL).trim().replace(/\/+$/, '');
}

export function slugify(input, maxLen = 84) {
  const cleaned = String(input || '')
    .toLowerCase()
    .replace(/b\.?\s*tech/gi, 'btech')
    .replace(/b\.?\s*e\.?(?=\s|$|[^a-z])/gi, 'be')
    .replace(/m\.?\s*tech/gi, 'mtech')
    .replace(/m\.?\s*sc/gi, 'msc')
    .replace(/b\.?\s*sc/gi, 'bsc')
    .replace(/b\.?\s*com/gi, 'bcom')
    .replace(/m\.?\s*com/gi, 'mcom')
    .replace(/b\.?\s*ed/gi, 'bed')
    .replace(/b\.?\s*pharm/gi, 'bpharm')
    .replace(/m\.?\s*pharm/gi, 'mpharm')
    .replace(/ph\.?\s*d/gi, 'phd')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleaned) return '';
  return cleaned.slice(0, maxLen).replace(/-+$/g, '');
}

export function buildJobSlug(job) {
  if (job?.slug && String(job.slug).trim()) return slugify(job.slug, 110);
  const org = slugify(job?.organisation_abbr || job?.organisation_name || 'govt', 20);
  const title = slugify(job?.job_title, 56) || 'recruitment';
  const yearMatch = /\b(202[4-9]|203[0-5])\b/.exec(`${job?.job_title || ''} ${job?.recruitment_year || ''} ${job?.application_start_date || ''} ${job?.created_at || ''}`);
  const year = yearMatch ? yearMatch[1] : '';
  const name = title === org || title.startsWith(org + '-') ? title : org + '-' + title;
  return year && !name.split('-').includes(year) ? name + '-' + year : name;
}

export function buildOrgSlug(org) {
  if (org?.slug && String(org.slug).trim()) return slugify(org.slug, 72);
  return slugify(org?.abbreviation || org?.organisation_name || org?.organisation_id || 'organisation', 72);
}

export function buildUpdateSlug(upd) {
  if (upd?.slug && String(upd.slug).trim()) return slugify(upd.slug, 100);
  return slugify(upd?.update_title, 86) || 'recruitment-update';
}

export function getCanonicalJobPath(job) {
  return `/jobs/${buildJobSlug(job)}`;
}

export const CATEGORY_LANDINGS = {
  'latest': {
    slug: 'latest',
    title: 'Latest Government Jobs',
    h1: 'Latest Government Jobs',
    description: 'Verified Indian government recruitment notifications across Central, State, PSU, Railway, and Banking sectors.',
    emptyTitle: 'No active latest government job notifications published yet',
    filter: { sort: 'latest' },
  },
  'central-government': {
    slug: 'central-government',
    title: 'Central Government Jobs',
    h1: 'Central Government Jobs',
    description: 'Verified Central Government job notifications across UPSC, SSC, Ministries, Defence, Research, and Central departments.',
    emptyTitle: 'No active Central Government job notifications right now',
    filter: { scope: 'CENTRAL' },
  },
  'state-government': {
    slug: 'state-government',
    title: 'State Government Jobs',
    h1: 'State Government Jobs',
    description: 'Verified State Government and State PSC recruitment notifications across Indian states and union territories.',
    emptyTitle: 'No active State Government job notifications right now',
    filter: { scope: 'STATE' },
  },
  'psu': {
    slug: 'psu',
    title: 'PSU Recruitment | Maharatna & Navratna Jobs',
    h1: 'PSU Recruitment',
    description: 'Verified Public Sector Undertaking (PSU) vacancies across BHEL, BEL, NTPC, ONGC, GAIL, IOCL, HAL, SAIL, PGCIL, and Coal India.',
    emptyTitle: 'No active PSU recruitment notifications right now',
    filter: { scope: 'PSU' },
  },
  'banking': {
    slug: 'banking',
    title: 'Government Banking Jobs | SBI, IBPS, RBI & NABARD',
    h1: 'Government Banking Jobs',
    description: 'Verified government bank PO, Clerk, SO, RBI Grade B, NABARD, and public insurance recruitment notifications.',
    emptyTitle: 'No active government banking notifications right now',
    filter: { category: 'Banking' },
  },
  'railway': {
    slug: 'railway',
    title: 'Railway Recruitment | RRB & RRC Government Jobs',
    h1: 'Railway Government Jobs',
    description: 'Verified Indian Railways RRB and RRC notifications including Technical, NTPC, JE, ALP, and Group D vacancies.',
    emptyTitle: 'No active Railway recruitment notifications right now',
    filter: { category: 'Railways' },
  },
  'freshers': {
    slug: 'freshers',
    title: 'Government Jobs for Freshers',
    h1: 'Government Jobs for Freshers',
    description: 'Government recruitment notifications requiring zero prior work experience across 10th, 12th, ITI, Diploma, B.Tech, and Graduate levels.',
    emptyTitle: 'No active fresher government jobs right now',
    filter: { fresher: true },
  },
  'without-interview': {
    slug: 'without-interview',
    title: 'Government Jobs Without Interview',
    h1: 'Government Jobs Without Interview',
    description: 'Government recruitment exams selecting candidates purely through written test, CBT, or merit without a personal interview round.',
    emptyTitle: 'No active no-interview notifications right now',
    filter: { no_interview: true },
  },
  'without-gate': {
    slug: 'without-gate',
    title: 'PSU & Government Engineering Jobs Without GATE',
    h1: 'Government & PSU Jobs Without GATE',
    description: 'Engineering and technical government recruitment notifications that do not require a GATE score.',
    emptyTitle: 'No active non-GATE notifications right now',
    filter: { no_gate: true },
  },
  'cbt-only': {
    slug: 'cbt-only',
    title: 'CBT-Only Government Jobs',
    h1: 'CBT-Only Government Jobs',
    description: 'Verified government recruitments conducted via Computer-Based Test (CBT).',
    emptyTitle: 'No active CBT-only notifications right now',
    filter: { cbt_only: true },
  },
  'closing-soon': {
    slug: 'closing-soon',
    title: 'Government Jobs Closing Soon',
    h1: 'Closing Soon',
    description: 'Active Indian government job applications closing within the next 7 days.',
    emptyTitle: 'No active applications closing within the next 7 days',
    filter: { closing_soon: true },
  },
  'apprenticeships': {
    slug: 'apprenticeships',
    title: 'Government Apprenticeships | PSU, Railway & NAPS Training',
    h1: 'Government Apprenticeships',
    description: 'Verified Indian Railways Act Apprentice, PSU Graduate/Technician Apprentice, and DRDO/ISRO apprenticeship notifications.',
    emptyTitle: 'No active government apprenticeship notifications right now',
    filter: { apprenticeships: true },
  },
  'engineering': {
    slug: 'engineering',
    title: 'Government Engineering Jobs | B.Tech, B.E. & Diploma',
    h1: 'Government Engineering Jobs',
    description: 'Verified Central, State, PSU, ISRO, DRDO, and Railway technical notifications for Engineering Graduates and Diploma holders.',
    emptyTitle: 'No active government engineering notifications right now',
    filter: { engineering: true },
  },
  'it-jobs': {
    slug: 'it-jobs',
    title: 'Government IT Jobs | Software, Cyber & Computer Science',
    h1: 'Government IT Jobs',
    description: 'Verified Government and PSU recruitment notifications for IT, Computer Science, Software Engineering, and Cybersecurity professionals.',
    emptyTitle: 'No active government IT notifications right now',
    filter: { it_jobs: true },
  },
  'graduates': {
    slug: 'graduates',
    title: 'Government Jobs for Graduates | UPSC, SSC & Banking',
    h1: 'Government Jobs for Graduates',
    description: 'Verified Indian government jobs open to university graduates across Civil Services, SSC CGL, Banking PO, and State PSC notifications.',
    emptyTitle: 'No active graduate government notifications right now',
    filter: { graduates: true },
  },
  'experienced': {
    slug: 'experienced',
    title: 'Government Jobs for Experienced Professionals',
    h1: 'Government Jobs for Experienced Candidates',
    description: 'Verified lateral-entry, specialist officer, senior PSU executive, and experienced technical government recruitment notifications.',
    emptyTitle: 'No active experienced government notifications right now',
    filter: { experienced: true },
  },
};

export const QUALIFICATION_LANDINGS = {
  '10th-pass': {
    slug: '10th-pass',
    label: '10th Pass',
    title: '10th Pass Government Jobs | SSC MTS, Railways & Defence',
    h1: '10th Pass Government Jobs',
    description: 'Verified government jobs accepting 10th / SSC / Matriculation qualification across Central, State, Railways, and Defence notifications.',
    matchTerms: ['10th', 'ssc', 'matric', 'sslc', 'high school'],
  },
  '12th-pass': {
    slug: '12th-pass',
    label: '12th Pass',
    title: '12th Pass Government Jobs | CHSL, Police, Clerk & Defence',
    h1: '12th Pass Government Jobs',
    description: 'Verified government job vacancies for 12th / Intermediate / HSC passed candidates across Central and State departments.',
    matchTerms: ['12th', 'intermediate', 'hsc', '10+2', 'higher secondary'],
  },
  'iti': {
    slug: 'iti',
    label: 'ITI',
    title: 'ITI Government Jobs | Railways, PSU Technician & Apprenticeships',
    h1: 'ITI Government Jobs',
    description: 'Technician, Tradesman, and PSU Apprenticeship government notifications requiring NCVT/SCVT ITI qualification.',
    matchTerms: ['iti', 'ncvt', 'scvt', 'trade certificate'],
  },
  'diploma': {
    slug: 'diploma',
    label: 'Diploma',
    title: 'Diploma Government Jobs | JE & Technical Recruitment',
    h1: 'Diploma Government Jobs',
    description: 'Verified Junior Engineer (JE), Technical Assistant, and PSU diploma-level recruitment notifications across India.',
    matchTerms: ['diploma', 'polytechnic'],
  },
  'polytechnic': {
    slug: 'polytechnic',
    label: 'Polytechnic Diploma',
    title: 'Polytechnic Diploma Government Jobs',
    h1: 'Polytechnic Diploma Government Jobs',
    description: 'Central, State, and PSU technical posts open to 3-year Polytechnic Engineering Diploma holders.',
    matchTerms: ['polytechnic', 'diploma'],
  },
  'any-degree': {
    slug: 'any-degree',
    label: 'Any Degree / Graduate',
    title: 'Any Degree Government Jobs',
    h1: 'Any Degree & Graduate Government Jobs',
    description: 'Verified UPSC, SSC CGL, Banking, and State PSC government jobs open to graduates from any recognised discipline.',
    matchTerms: ['any degree', 'graduate', 'bachelor', "bachelor's"],
  },
  'btech': {
    slug: 'btech',
    label: 'B.Tech',
    title: 'B.Tech Government Jobs | PSU & Technical Recruitment',
    h1: 'B.Tech Government Jobs',
    description: 'Verified Central, PSU, DRDO, ISRO, BEL, and technical officer government notifications accepting B.Tech degrees.',
    matchTerms: ['b.tech', 'btech', 'b.e.', 'be', 'engineering degree'],
  },
  'be': {
    slug: 'be',
    label: 'B.E.',
    title: 'B.E. Government Jobs | Engineering Recruitment',
    h1: 'B.E. Government Jobs',
    description: 'Active Indian government and PSU notifications accepting Bachelor of Engineering (B.E.) qualifications.',
    matchTerms: ['b.e.', 'be', 'b.tech', 'btech', 'engineering degree'],
  },
  'bsc': {
    slug: 'bsc',
    label: 'B.Sc',
    title: 'B.Sc Government Jobs | Research, Lab & Graduate Posts',
    h1: 'B.Sc Government Jobs',
    description: 'Government notifications accepting Bachelor of Science (B.Sc) across CSIR, ICAR, Laboratories, and Graduate exams.',
    matchTerms: ['b.sc', 'bsc', 'bachelor'],
  },
  'bcom': {
    slug: 'bcom',
    label: 'B.Com',
    title: 'B.Com Government Jobs | Accounts, Audit & Banking Posts',
    h1: 'B.Com Government Jobs',
    description: 'Accounts Officer, Audit, Banking, and Finance government jobs open to B.Com graduates.',
    matchTerms: ['b.com', 'bcom', 'commerce'],
  },
  'bca': {
    slug: 'bca',
    label: 'BCA',
    title: 'BCA Government Jobs | IT & Computer Posts',
    h1: 'BCA Government Jobs',
    description: 'Government IT Officer, Programmer, and Computer Operator vacancies open to BCA graduates.',
    matchTerms: ['bca', 'computer application'],
  },
  'bba': {
    slug: 'bba',
    label: 'BBA',
    title: 'BBA Government Jobs | Management & Graduate Recruitment',
    h1: 'BBA Government Jobs',
    description: 'Graduate and administrative government recruitment notifications eligible for BBA holders.',
    matchTerms: ['bba', 'management', 'graduate'],
  },
  'mca': {
    slug: 'mca',
    label: 'MCA',
    title: 'MCA Government Jobs | NIC, IT Officer & Scientist B Posts',
    h1: 'MCA Government Jobs',
    description: 'Technical Officer, Programmer, and IT Scientist government recruitments accepting Master of Computer Applications (MCA).',
    matchTerms: ['mca', 'master of computer'],
  },
  'mba': {
    slug: 'mba',
    label: 'MBA',
    title: 'MBA Government Jobs | PSU Management Trainee & Banking',
    h1: 'MBA Government Jobs',
    description: 'PSU Management Trainee, HR, Finance, Marketing, and Specialist Officer notifications accepting MBA / PGDM.',
    matchTerms: ['mba', 'pgdm', 'management'],
  },
  'mtech': {
    slug: 'mtech',
    label: 'M.Tech',
    title: 'M.Tech Government Jobs | ISRO, DRDO & Research Posts',
    h1: 'M.Tech Government Jobs',
    description: 'Postgraduate engineering and research recruitment notifications across ISRO, DRDO, CSIR, BARC, and PSUs.',
    matchTerms: ['m.tech', 'mtech', 'm.e.', 'me'],
  },
  'msc': {
    slug: 'msc',
    label: 'M.Sc',
    title: 'M.Sc Government Jobs | Scientific & Research Posts',
    h1: 'M.Sc Government Jobs',
    description: 'Scientific Assistant, Scientist, Forensic, and PSU notifications open to M.Sc postgraduates.',
    matchTerms: ['m.sc', 'msc'],
  },
  'nursing': {
    slug: 'nursing',
    label: 'Nursing',
    title: 'Nursing Government Jobs | AIIMS NORCET, ESIC & Staff Nurse',
    h1: 'Nursing Government Jobs',
    description: 'Verified B.Sc Nursing and GNM Staff Nurse / Nursing Officer government recruitment notifications.',
    matchTerms: ['nursing', 'gnm', 'b.sc nursing'],
  },
  'pharmacy': {
    slug: 'pharmacy',
    label: 'Pharmacy',
    title: 'Pharmacy Government Jobs | Pharmacist & Drug Inspector',
    h1: 'Pharmacy Government Jobs',
    description: 'Central, Railway, AIIMS, ESIC, and State government jobs for B.Pharm, D.Pharm, and M.Pharm candidates.',
    matchTerms: ['pharm', 'b.pharm', 'd.pharm', 'm.pharm', 'pharmacist'],
  },
};

export const BRANCH_LANDINGS = {
  'computer-science': {
    slug: 'computer-science',
    label: 'Computer Science & Engineering (CSE)',
    title: 'Government Jobs for Computer Science Engineers',
    h1: 'Government Jobs for Computer Science Engineers',
    description: 'Verified PSU, NIC, ISRO, DRDO, BEL, Banking IT Officer, and B.Tech CSE fresher government recruitment notifications.',
    matchTerms: ['computer science', 'cse', 'computer engineering', 'software', 'it', 'information technology', 'ai', 'cybersecurity', 'data science'],
  },
  'information-technology': {
    slug: 'information-technology',
    label: 'Information Technology (IT)',
    title: 'Government IT Jobs | Software & IT Recruitment',
    h1: 'Government IT & Software Engineer Jobs',
    description: 'Active Indian government IT, Programmer, Cybersecurity, and Specialist Officer vacancies for IT graduates.',
    matchTerms: ['information technology', 'it', 'computer science', 'cse', 'software'],
  },
  'electronics-communication': {
    slug: 'electronics-communication',
    label: 'Electronics & Communication (ECE)',
    title: 'Government Jobs for Electronics Engineers',
    h1: 'Government Jobs for Electronics (ECE) Engineers',
    description: 'ISRO, DRDO, BEL, ECIL, BARC, and PSU notifications for Electronics and Communication Engineering candidates.',
    matchTerms: ['electronics', 'ece', 'communication', 'telecommunication'],
  },
  'electrical-engineering': {
    slug: 'electrical-engineering',
    label: 'Electrical Engineering (EE / EEE)',
    title: 'Government Jobs for Electrical Engineers',
    h1: 'Government Jobs for Electrical Engineers',
    description: 'PGCIL, NTPC, BHEL, NHPC, SSC JE, and State Electricity Board vacancies for Electrical & EEE graduates.',
    matchTerms: ['electrical', 'eee', 'ee'],
  },
  'mechanical-engineering': {
    slug: 'mechanical-engineering',
    label: 'Mechanical Engineering (ME)',
    title: 'Government Jobs for Mechanical Engineers',
    h1: 'Government Jobs for Mechanical Engineers',
    description: 'Active Central, PSU, Defence, and Railway JE/SSE jobs for Mechanical Engineering degree and diploma holders.',
    matchTerms: ['mechanical', 'mech'],
  },
  'civil-engineering': {
    slug: 'civil-engineering',
    label: 'Civil Engineering (CE)',
    title: 'Government Jobs for Civil Engineers',
    h1: 'Government Jobs for Civil Engineers',
    description: 'Verified CPWD, SSC JE, NHAI, NBCC, Coal India, and State Public Works jobs for Civil Engineers.',
    matchTerms: ['civil'],
  },
  'btech-cse': {
    slug: 'btech-cse',
    label: 'B.Tech CSE',
    title: 'Government Jobs for B.Tech CSE | NIC, BEL, ISRO & IT Officer',
    h1: 'Government Jobs for B.Tech CSE Candidates',
    description: 'Verified PSU, Central, DRDO, ISRO, NIC, and Specialist Officer jobs explicitly accepting B.Tech Computer Science and Engineering.',
    matchTerms: ['computer science', 'cse', 'computer engineering'],
  },
};

export const EXPERIENCE_LANDINGS = {
  'freshers': {
    slug: 'freshers',
    label: 'Freshers (0 Experience)',
    title: 'Government Jobs for Freshers | Zero Experience Recruitment',
    h1: 'Government Jobs for Freshers',
    description: 'Verified government and PSU recruitments explicitly open to freshers without mandatory prior work experience.',
    emptyTitle: 'No active zero-experience fresher notifications right now',
  },
  'experienced': {
    slug: 'experienced',
    label: 'Experienced Professionals',
    title: 'Government Jobs for Experienced Professionals | Lateral & Specialist',
    h1: 'Government Jobs for Experienced Professionals',
    description: 'Verified Specialist Officer, Deputy Manager, Lateral Entry, and Senior PSU recruitments requiring verified prior work experience.',
    emptyTitle: 'No active experience-mandatory notifications right now',
  },
  'it-experienced': {
    slug: 'it-experienced',
    label: 'Experienced IT Professionals',
    title: 'Government IT Jobs for Experienced Candidates',
    h1: 'Government IT Jobs for Experienced Candidates',
    description: 'Verified Government Banking IT, PSU Systems, Software, and Security roles for experienced technology professionals.',
    emptyTitle: 'No active experienced government IT jobs right now',
  },
  '2-years': {
    slug: '2-years',
    label: '2+ Years Experience',
    title: 'Government Jobs Requiring Two Years of Experience',
    h1: 'Government Jobs Requiring 2 Years Experience',
    description: 'Verified Central, PSU, Banking SO, and technical officer recruitments specifying around 2 years of post-qualification experience.',
    emptyTitle: 'No active 2-year experience notifications right now',
  },
  'cybersecurity': {
    slug: 'cybersecurity',
    label: 'Cybersecurity & InfoSec',
    title: 'Government Cybersecurity Jobs | InfoSec, SOC & CERT-In Roles',
    h1: 'Government Cybersecurity Jobs',
    description: 'Verified Indian Government, CERT-In, RBI, Banking, and PSU notifications explicitly requiring Information Security or Cybersecurity domain experience.',
    emptyTitle: 'No active government cybersecurity notifications right now',
  },
  'software-engineer': {
    slug: 'software-engineer',
    label: 'Software Engineer',
    title: 'Government Software Engineer Jobs | Developer & Systems Roles',
    h1: 'Government Software Engineer Jobs',
    description: 'Verified NIC, CDAC, BEL, Banking IT, and PSU Software Developer / Systems Engineering recruitment notifications.',
    emptyTitle: 'No active government software engineer notifications right now',
  },
  'diploma-freshers': {
    slug: 'diploma-freshers',
    label: 'Diploma Freshers',
    title: 'Government Jobs for Diploma Freshers | Junior Engineer & Trainee',
    h1: 'Government Jobs for Diploma Freshers',
    description: 'Verified Junior Engineer, Diploma Trainee, and Senior Technical Assistant notifications accepting Polytechnic Diploma holders with zero prior experience.',
    emptyTitle: 'No active Diploma fresher notifications right now',
  },
};

export const PRIORITY_STATE_CODES = ['AP', 'TS', 'TN', 'KA', 'MH', 'UP', 'BR', 'RJ', 'MP', 'DL'];

export const STATE_LANDINGS = Object.fromEntries(
  ALL_LOCATIONS.map((loc) => {
    const slug = slugify(loc.name, 60);
    return [
      slug,
      {
        slug,
        code: loc.code,
        name: loc.name,
        type: loc.type,
        priority: PRIORITY_STATE_CODES.includes(loc.code),
        title: `${loc.name} Government Jobs | GovtMatch`,
        h1: `${loc.name} Government Jobs`,
        description: `Verified State Government notifications in ${loc.name} and Central or PSU openings with postings in ${loc.name}.`,
      },
    ];
  })
);

export const PRIORITY_ORGANISATIONS = [
  { slug: 'ssc', abbr: 'SSC', name: 'Staff Selection Commission', category: 'Central', sectors: ['central'], website: 'https://ssc.gov.in', logo: null },
  { slug: 'upsc', abbr: 'UPSC', name: 'Union Public Service Commission', category: 'Central', sectors: ['central'], website: 'https://upsc.gov.in', logo: null },
  { slug: 'rrb', abbr: 'RRB', name: 'Railway Recruitment Boards', category: 'Railways', sectors: ['railways', 'central'], website: 'https://indianrailways.gov.in', logo: '/assets/images/organisations/rrb.svg' },
  { slug: 'isro', abbr: 'ISRO', name: 'Indian Space Research Organisation', category: 'Research', sectors: ['research', 'central'], website: 'https://www.isro.gov.in/Careers.html', logo: '/assets/images/organisations/isro.svg' },
  { slug: 'drdo', abbr: 'DRDO', name: 'Defence Research and Development Organisation', category: 'Defence', sectors: ['defence', 'research', 'central'], website: 'https://www.drdo.gov.in', logo: null },
  { slug: 'barc', abbr: 'BARC', name: 'Bhabha Atomic Research Centre', category: 'Research', sectors: ['research', 'central'], website: 'https://www.barc.gov.in', logo: null },
  { slug: 'bel', abbr: 'BEL', name: 'Bharat Electronics Limited', category: 'PSU', sectors: ['psu', 'defence'], website: 'https://bel-india.in', logo: '/assets/images/organisations/bel.webp' },
  { slug: 'bhel', abbr: 'BHEL', name: 'Bharat Heavy Electricals Limited', category: 'PSU', sectors: ['psu'], website: 'https://careers.bhel.in', logo: '/assets/images/organisations/bhel.svg' },
  { slug: 'coal-india', abbr: 'Coal India', name: 'Coal India Limited', category: 'PSU', sectors: ['psu'], website: 'https://www.coalindia.in', logo: null },
  { slug: 'ntpc', abbr: 'NTPC', name: 'NTPC Limited', category: 'PSU', sectors: ['psu'], website: 'https://careers.ntpc.co.in', logo: '/assets/images/organisations/ntpc.svg' },
  { slug: 'ongc', abbr: 'ONGC', name: 'Oil and Natural Gas Corporation', category: 'PSU', sectors: ['psu'], website: 'https://ongcindia.com', logo: '/assets/images/organisations/ongc.svg' },
  { slug: 'gail', abbr: 'GAIL', name: 'GAIL (India) Limited', category: 'PSU', sectors: ['psu'], website: 'https://gailonline.com', logo: '/assets/images/organisations/gail.svg' },
  { slug: 'iocl', abbr: 'IOCL', name: 'Indian Oil Corporation Limited', category: 'PSU', sectors: ['psu'], website: 'https://iocl.com', logo: '/assets/images/organisations/iocl.svg' },
  { slug: 'hal', abbr: 'HAL', name: 'Hindustan Aeronautics Limited', category: 'PSU', sectors: ['psu', 'defence'], website: 'https://hal-india.co.in', logo: '/assets/images/organisations/hal.webp' },
  { slug: 'sail', abbr: 'SAIL', name: 'Steel Authority of India Limited', category: 'PSU', sectors: ['psu'], website: 'https://sailcareers.com', logo: '/assets/images/organisations/sail.svg' },
  { slug: 'pgcil', abbr: 'PGCIL', name: 'Power Grid Corporation of India', category: 'PSU', sectors: ['psu'], website: 'https://www.powergrid.in', logo: null },
  { slug: 'avnl', abbr: 'AVNL', name: 'Armoured Vehicles Nigam Limited', category: 'PSU', sectors: ['psu', 'defence'], website: 'https://avnl.co.in', logo: null },
  { slug: 'ecil', abbr: 'ECIL', name: 'Electronics Corporation of India Limited', category: 'PSU', sectors: ['psu', 'defence'], website: 'https://www.ecil.co.in', logo: '/assets/images/organisations/ecil.svg' },
  { slug: 'icar', abbr: 'ICAR', name: 'Indian Council of Agricultural Research', category: 'Research', sectors: ['research', 'central'], website: 'https://icar.org.in', logo: '/assets/images/organisations/icar.svg' },
  { slug: 'csir', abbr: 'CSIR', name: 'Council of Scientific and Industrial Research', category: 'Research', sectors: ['research', 'central'], website: 'https://www.csir.res.in', logo: '/assets/images/organisations/csir.webp' },
  { slug: 'sbi', abbr: 'SBI', name: 'State Bank of India', category: 'Banking', sectors: ['banking'], website: 'https://sbi.co.in/web/careers', logo: '/assets/images/organisations/sbi.svg' },
  { slug: 'ibps', abbr: 'IBPS', name: 'Institute of Banking Personnel Selection', category: 'Banking', sectors: ['banking'], website: 'https://www.ibps.in', logo: '/assets/images/organisations/ibps.webp' },
  { slug: 'rbi', abbr: 'RBI', name: 'Reserve Bank of India', category: 'Banking', sectors: ['banking'], website: 'https://opportunities.rbi.org.in', logo: '/assets/images/organisations/rbi.svg' },
  { slug: 'nabard', abbr: 'NABARD', name: 'National Bank for Agriculture and Rural Development', category: 'Banking', sectors: ['banking'], website: 'https://www.nabard.org', logo: null },
  { slug: 'exim-bank', abbr: 'EXIM Bank', name: 'Export-Import Bank of India', category: 'Banking', sectors: ['banking'], website: 'https://www.eximbankindia.in', logo: '/assets/images/organisations/exim-bank.webp' },
  { slug: 'aiims', abbr: 'AIIMS', name: 'All India Institute of Medical Sciences', category: 'Central', sectors: ['central'], website: 'https://www.aiimsexams.ac.in', logo: '/assets/images/organisations/aiims.webp' },
  { slug: 'esic', abbr: 'ESIC', name: 'Employees State Insurance Corporation', category: 'Central', sectors: ['central'], website: 'https://www.esic.gov.in', logo: null },
  { slug: 'epfo', abbr: 'EPFO', name: 'Employees Provident Fund Organisation', category: 'Central', sectors: ['central'], website: 'https://www.epfindia.gov.in', logo: null },
  { slug: 'fci', abbr: 'FCI', name: 'Food Corporation of India', category: 'PSU', sectors: ['psu', 'central'], website: 'https://fci.gov.in', logo: null },
];

export function getOrganisationLogoPath(orgSlugOrAbbr) {
  const s = slugify(orgSlugOrAbbr || '', 72);
  if (!s) return null;
  const match = PRIORITY_ORGANISATIONS.find((o) => o.slug === s || slugify(o.abbr, 30) === s);
  return match?.logo || null;
}

export const TOOLS_CATALOG = {
  'eligibility-checker': {
    slug: 'eligibility-checker',
    icon: 'icon-check-circle',
    title: 'Eligibility Checker',
    short: 'Filter active jobs by qualification and sector',
    description: 'Check which Central, State, and PSU government jobs match your date of birth, education, category, and experience.',
    h1: 'Eligibility Checker',
    formula: 'Select your primary qualification and recruitment sector to view matching notifications, or create an account to evaluate age, branch, marks, and experience rule by rule.',
  },
  'age-calculator': {
    slug: 'age-calculator',
    icon: 'icon-clock',
    title: 'Age Calculator',
    short: 'Exact age and category upper limit check',
    description: 'Calculate your exact years, months, and days plus applicable category age limits for Indian government exams.',
    h1: 'Age Calculator',
    formula: 'Age is calculated in exact calendar years, months, and days on the target date, accounting for leap-year February 29 birthdates.',
  },
  'cutoff-age-calculator': {
    slug: 'cutoff-age-calculator',
    icon: 'icon-calendar',
    title: 'Age as on Cut-off Date Calculator',
    short: 'Verify age on an official notification cut-off date',
    description: 'Verify your exact age on an official government notification cut-off date including Feb 29 leap-year precision.',
    h1: 'Cut-off Age Calculator',
    formula: 'Government notifications evaluate age strictly on the published crucial cut-off date rather than the application submission date. Upper relaxation years are added only when specified in the notice.',
  },
  'salary-calculator': {
    slug: 'salary-calculator',
    icon: 'icon-briefcase',
    title: 'Salary Calculator',
    short: '7th CPC pay level, DA, HRA and gross pay',
    description: 'Estimate monthly government pay using 7th CPC Pay Level basic pay, DA percentage, HRA city class, and Transport Allowance.',
    h1: 'Salary Calculator',
    formula: 'Estimated Gross Pay = Basic Pay + Dearness Allowance (DA %) + House Rent Allowance (HRA % by city class X/Y/Z) + Transport Allowance. NPS deduction is 10% of (Basic + DA).',
  },
  'exam-marks-calculator': {
    slug: 'exam-marks-calculator',
    icon: 'icon-sliders',
    title: 'Exam Marks Calculator',
    short: 'Total score, accuracy and percentage',
    description: 'Calculate exact score, accuracy rate, and percentage marks for SSC, UPSC, RRB, and State PSC examinations.',
    h1: 'Exam Marks Calculator',
    formula: 'Net Score = (Correct × Marks per Question) − (Wrong × Marks per Question × Negative Fraction). Accuracy = Correct ÷ Total Attempted × 100.',
  },
  'negative-marking-calculator': {
    slug: 'negative-marking-calculator',
    icon: 'icon-sliders',
    title: 'Negative Marking Calculator',
    short: 'Net marks with 1/4, 1/3 or custom penalty',
    description: 'Calculate net marks after 1/3, 1/4, or custom negative marking deductions in competitive government exams.',
    h1: 'Negative Marking Calculator',
    formula: 'Common Indian exam penalties: 1/4 (0.25) in SSC / IBPS / RBI, and 1/3 (0.33) in UPSC / RRB CBT.',
  },
  'experience-calculator': {
    slug: 'experience-calculator',
    icon: 'icon-briefcase',
    title: 'Experience Calculator',
    short: 'Merge overlapping employment dates',
    description: 'Compute total work experience in years, months, and days across multiple roles without double-counting overlapping dates.',
    h1: 'Experience Calculator',
    formula: 'Overlapping employment periods are merged chronologically before summing days so concurrent roles are never double-counted.',
  },
  'post-qualification-experience-calculator': {
    slug: 'post-qualification-experience-calculator',
    icon: 'icon-file',
    title: 'Post-Qualification Experience',
    short: 'Experience earned after result declaration date',
    description: 'Verify experience strictly earned after your essential degree or diploma result declaration date.',
    h1: 'Post-Qualification Experience Calculator',
    formula: 'Only employment days served on or after your essential qualification completion / result declaration date are counted.',
  },
  'exam-calendar': {
    slug: 'exam-calendar',
    icon: 'icon-calendar',
    title: 'Exam Calendar',
    short: 'Upcoming application closing dates',
    description: 'Track active application closing dates, correction windows, and official exam dates published on GovtMatch.',
    h1: 'Exam Calendar',
    formula: 'Dates shown reflect published recruitment notifications on GovtMatch. Verify exact closing times in each official PDF.',
  },
  'qualification-job-finder': {
    slug: 'qualification-job-finder',
    icon: 'icon-search',
    title: 'Job Finder',
    short: 'Browse jobs by degree or trade',
    description: 'Select your qualification, branch, and state to discover matching active Central, State, and PSU notifications.',
    h1: 'Qualification Job Finder',
    formula: 'Each qualification page lists only notifications that explicitly accept that degree, diploma, or trade.',
  },
};

export const GUIDES_CATALOG = {
  'government-jobs-after-btech': {
    slug: 'government-jobs-after-btech',
    title: 'Government Jobs After B.Tech in India | PSU, GATE & Non-GATE',
    description: 'Practical guide to Central Government, PSU, ISRO, DRDO, NIC, SSC JE, and Banking IT jobs for B.Tech and B.E. graduates.',
    category: 'Career & Education Guides',
    published_at: '2026-12-01',
    updated_at: '2026-12-17',
    summary: 'A structured overview of verified government and PSU career pathways for B.Tech / B.E. graduates across GATE-based, exam-based, and fresher entry tracks.',
    sections: [
      {
        heading: '1. Direct Exam Recruitments Without GATE',
        body: 'Major technical bodies such as ISRO (ICRB), BEL, ECIL, BARC (OCES/DGFS), NIC (Scientist B / Scientific Technical Assistant), and SSC JE / RRB SSE conduct independent Computer-Based Tests or written examinations without requiring a GATE score.',
      },
      {
        heading: '2. PSU Recruitments Through GATE',
        body: 'Maharatna and Navratna PSUs including NTPC, ONGC, GAIL, IOCL, PGCIL, BHEL, and Coal India frequently shortlist Graduate Engineer Trainees (GET) using valid GATE scores in relevant engineering papers.',
      },
      {
        heading: '3. General Graduate Government Exams',
        body: 'B.Tech holders are equally eligible for UPSC Civil Services, SSC CGL, RBI Grade B, IBPS PO/SO, and State PSC Group 1 & 2 services where any recognised Bachelor degree meets the educational baseline.',
      },
    ],
    sources: [
      { label: 'UPSC Official Portal', url: 'https://upsc.gov.in' },
      { label: 'SSC Official Portal', url: 'https://ssc.gov.in' },
      { label: 'ISRO Careers', url: 'https://www.isro.gov.in/Careers.html' },
    ],
    relatedPaths: ['/jobs/qualification/btech', '/jobs/branch/computer-science', '/jobs/without-gate', '/tools/eligibility-checker'],
  },
  'government-jobs-after-diploma': {
    slug: 'government-jobs-after-diploma',
    title: 'Government Jobs After Polytechnic Diploma | JE & PSU Vacancies',
    description: 'How 3-year Polytechnic Diploma holders can qualify for SSC JE, RRB JE, PSU Diploma Trainee, and State Technical exams.',
    category: 'Career & Education Guides',
    published_at: '2026-12-01',
    updated_at: '2026-12-17',
    summary: 'Verified overview of Junior Engineer, Diploma Trainee, and Technical Assistant notifications across Central, Railway, State, and PSU organisations.',
    sections: [
      {
        heading: '1. Junior Engineer (JE) Examinations',
        body: 'SSC JE (Civil, Mechanical, Electrical), RRB JE, and State Staff Selection Boards recruit diploma engineers into Central Public Works, Railways, MES, and State Irrigation/PWD departments.',
      },
      {
        heading: '2. PSU Diploma Trainee & Technician Posts',
        body: 'PSUs such as PGCIL, NTPC, BHEL, SAIL, BEL, HAL, and DRDO (CEPTAM STA-B) open regular Diploma Trainee and Senior Technical Assistant vacancies without requiring work experience.',
      },
      {
        heading: '3. Important Rule on Higher Qualifications',
        body: 'Many notifications specify a 3-year Engineering Diploma as mandatory and do not treat B.Tech alone as an automatic substitute unless the notification explicitly permits higher degrees.',
      },
    ],
    sources: [
      { label: 'SSC JE Portal', url: 'https://ssc.gov.in' },
      { label: 'DRDO CEPTAM', url: 'https://www.drdo.gov.in' },
    ],
    relatedPaths: ['/jobs/qualification/diploma', '/jobs/qualification/polytechnic', '/jobs/psu', '/tools/eligibility-checker'],
  },
  'how-to-calculate-age-for-government-recruitment': {
    slug: 'how-to-calculate-age-for-government-recruitment',
    title: 'How to Calculate Exact Age & Cut-off Dates for Government Recruitment',
    description: 'Learn how Indian recruiting agencies evaluate minimum age, upper age limits, cut-off dates, and category relaxations.',
    category: 'Eligibility Rules',
    published_at: '2026-12-01',
    updated_at: '2026-12-17',
    summary: 'Step-by-step explanation of crucial age cut-off dates, inclusive vs exclusive date-of-birth bounds, and why category relaxations vary by recruitment.',
    sections: [
      {
        heading: '1. Always Use the Notification Crucial Cut-off Date',
        body: 'Age is calculated strictly on the official crucial date stated in the advertisement (for example, 1 August, 1 July, or the closing date of applications), not the date you submit the form.',
      },
      {
        heading: '2. Inclusive Date-of-Birth Ranges',
        body: 'Most notifications print exact "not born earlier than" and "not born later than" dates. Always verify both dates against the General/Unreserved baseline before applying category relaxation.',
      },
      {
        heading: '3. Category & Special Age Relaxations Are Recruitment-Specific',
        body: 'Central rules often specify 3 years for OBC-NCL and 5 years for SC/ST, while State PSCs, Defence, and certain PSU contracts follow different upper caps or lower relaxations. Always verify the exact notification clause.',
      },
    ],
    sources: [
      { label: 'DoPT Government Orders', url: 'https://dopt.gov.in' },
    ],
    relatedPaths: ['/tools/cutoff-age-calculator', '/tools/age-calculator', '/jobs/latest'],
  },
  'psu-jobs-without-gate': {
    slug: 'psu-jobs-without-gate',
    title: 'PSU Jobs Without GATE | Engineers & Graduates Guide',
    description: 'Discover which Indian PSUs and research organisations recruit Engineers, IT specialists, and Trainees without a GATE score.',
    category: 'PSU Recruitment',
    published_at: '2026-12-01',
    updated_at: '2026-12-17',
    summary: 'Overview of Public Sector Undertakings and national research institutes conducting independent written tests, CBT exams, or interviews without GATE.',
    sections: [
      {
        heading: '1. PSUs Conducting Independent Computer-Based Tests',
        body: 'Organisations such as BEL (Probationary Engineer), BHEL (Engineer Trainee in selected cycles), Coal India (Management Trainee via CBT), ECIL, and HAL frequently run their own online CBT recruitment drives.',
      },
      {
        heading: '2. Research & Defence Organisations',
        body: 'ISRO Scientist/Engineer (ICRB), DRDO Scientist B (non-GATE / direct channels where notified), and BARC OCES/DGFS run parallel non-GATE CBT entry tracks.',
      },
    ],
    sources: [
      { label: 'BEL Careers', url: 'https://bel-india.in' },
      { label: 'Coal India Careers', url: 'https://www.coalindia.in' },
    ],
    relatedPaths: ['/jobs/without-gate', '/jobs/psu', '/organisations/bel', '/organisations/bhel'],
  },
  'government-jobs-without-interviews': {
    slug: 'government-jobs-without-interviews',
    title: 'Government Jobs Without Interview | Written & CBT Exams',
    description: 'Guide to Group B Non-Gazetted, Group C, SSC, Railway, and Clerk government posts where selection does not involve an interview.',
    category: 'Selection Process',
    published_at: '2026-12-01',
    updated_at: '2026-12-17',
    summary: 'Following Central Government reforms, most Group C and non-gazetted Group B posts select candidates solely on written/CBT merit and required skill tests.',
    sections: [
      {
        heading: '1. SSC, Railways & Clerical Cadres',
        body: 'SSC CGL (almost all posts), SSC CHSL, SSC MTS, RRB NTPC, RRB JE, and IBPS Clerical recruitments base final merit on CBT / Tier examination scores without personal interviews.',
      },
      {
        heading: '2. Skill or Document Verification Stages',
        body: 'Posts such as Stenographer, Data Entry Operator, or Junior Assistant may require typing/skill qualifying tests and document verification, which are non-interview stages.',
      },
    ],
    sources: [
      { label: 'SSC Official Portal', url: 'https://ssc.gov.in' },
    ],
    relatedPaths: ['/jobs/without-interview', '/jobs/cbt-only', '/organisations/ssc'],
  },
  'government-jobs-for-freshers': {
    slug: 'government-jobs-for-freshers',
    title: 'Government Jobs for Freshers | Zero-Experience Entry Pathways',
    description: 'How fresh 10th, 12th, Diploma, B.Tech, and Graduate candidates can find verified zero-experience government jobs.',
    category: 'Fresher Recruitment',
    published_at: '2026-12-01',
    updated_at: '2026-12-17',
    summary: 'Unlike corporate lateral hiring, most major Indian government examinations and PSU Trainee cadres welcome final-result completed freshers.',
    sections: [
      {
        heading: '1. Trainee & Entry-Level Officer Drives',
        body: 'Management Trainee, Graduate Engineer Trainee (GET), Probationary Officer (PO), SSC CGL/CHSL, and Assistant posts explicitly state zero required prior work experience.',
      },
      {
        heading: '2. Check Result Declaration Cut-off Dates',
        body: 'Final-year students must carefully check whether the notification requires passing certificates on or before the closing date or allows provisional degree submission at document verification.',
      },
    ],
    sources: [
      { label: 'UPSC Official Portal', url: 'https://upsc.gov.in' },
      { label: 'IBPS Portal', url: 'https://www.ibps.in' },
    ],
    relatedPaths: ['/jobs/freshers', '/jobs/latest', '/tools/eligibility-checker'],
  },
  'understanding-government-job-reservation-categories': {
    slug: 'understanding-government-job-reservation-categories',
    title: 'Understanding Government Job Reservation Categories: Central OBC-NCL vs State Rules',
    description: 'Key eligibility differences between UR, EWS, Central OBC-NCL, State OBC, SC, ST, and PwBD rules in Indian recruitment.',
    category: 'Eligibility Rules',
    published_at: '2026-12-01',
    updated_at: '2026-12-17',
    summary: 'Clear reference explaining why Central OBC-NCL eligibility is separate from State OBC lists and how EWS, PwBD, and Ex-Servicemen rules work.',
    sections: [
      {
        heading: '1. Central List vs State List Recognition',
        body: 'A caste or community listed under a State Government OBC category does not automatically qualify for Central Government OBC-NCL benefits unless it is also included in the Central OBC list and backed by a valid Non-Creamy Layer certificate.',
      },
      {
        heading: '2. Financial Year Validity for EWS & OBC-NCL',
        body: 'Income and asset certificates for EWS and NCL status for OBC must be issued for the exact financial year stipulated in the official notification.',
      },
    ],
    sources: [
      { label: 'NCBC Central OBC List', url: 'https://www.ncbc.nic.in' },
    ],
    relatedPaths: ['/onboarding', '/tools/eligibility-checker', '/jobs/central-government'],
  },
};
