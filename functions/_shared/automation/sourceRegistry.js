/**
 * GovtMatch Autonomous Engine — Dynamic Recruitment Source Registry (Sections 5 & 6)
 * Covers UPSC, SSC, RRBs/RRCs, State PSCs & Boards, Banking, Insurance, PSUs,
 * Defence/Research/Space, ICAR/CSIR, Medical/AIIMS, IITs/NITs/Central Universities,
 * Police Boards, and Apprenticeship portals using verified official URLs only.
 */

import { sqlOne, sqlQuery } from '../databaseClient.js';
import { sanitizePublicUrl, isOfficialIndianHost } from './security.js';

export const FREQUENCY_BY_PRIORITY = Object.freeze({
  CRITICAL: 15,
  HIGH: 30,
  NORMAL: 60,
  LOW: 360,
  SEASONAL: 1440,
});

function src(
  source_id,
  organisation_name,
  abbreviation,
  {
    organisation_type = 'GOVERNMENT_BODY',
    recruitment_scope = 'CENTRAL',
    recruitment_category = 'Central Government',
    ministry_department = '',
    state = 'All India',
    official_website,
    recruitment_page_url,
    careers_page_url = '',
    results_page_url = '',
    admit_card_page_url = '',
    feed_url = '',
    source_kind = 'official',
    priority = 'NORMAL',
    monitoring_frequency_minutes = FREQUENCY_BY_PRIORITY[priority] || 60,
    extraction_rules = {},
  }
) {
  return {
    source_id,
    organisation_name,
    abbreviation,
    organisation_type,
    recruitment_scope,
    recruitment_category,
    ministry_department,
    state,
    official_website: official_website || new URL(recruitment_page_url).origin,
    recruitment_page_url,
    careers_page_url,
    results_page_url,
    admit_card_page_url,
    feed_url,
    source_kind,
    priority,
    monitoring_frequency_minutes,
    extraction_rules_json: JSON.stringify(extraction_rules || {}),
  };
}

export const DEFAULT_RECRUITMENT_SOURCES = [
  // Critical National & Constitutional Commissions
  src('upsc', 'Union Public Service Commission', 'UPSC', {
    organisation_type: 'CONSTITUTIONAL_BODY', priority: 'CRITICAL',
    ministry_department: 'Department of Personnel and Training',
    official_website: 'https://www.upsc.gov.in',
    recruitment_page_url: 'https://www.upsc.gov.in/advertisements/',
    careers_page_url: 'https://www.upsc.gov.in/active-examinations/',
    results_page_url: 'https://www.upsc.gov.in/examinations/written-results',
    admit_card_page_url: 'https://upsconline.nic.in/',
  }),
  src('ssc', 'Staff Selection Commission', 'SSC', {
    organisation_type: 'CENTRAL_RECRUITING_BODY', priority: 'CRITICAL',
    ministry_department: 'Ministry of Personnel, Public Grievances and Pensions',
    official_website: 'https://ssc.gov.in',
    recruitment_page_url: 'https://ssc.gov.in/home/notice-board',
    results_page_url: 'https://ssc.gov.in/home/results',
    admit_card_page_url: 'https://ssc.gov.in/',
  }),
  src('employment-news', 'Employment News', 'EmpNews', {
    organisation_type: 'GOVERNMENT_DIRECTORY', priority: 'HIGH',
    ministry_department: 'Ministry of Information and Broadcasting',
    official_website: 'https://employmentnews.gov.in',
    recruitment_page_url: 'https://employmentnews.gov.in/newemp/AllJobs.aspx',
  }),
  src('ncs', 'National Career Service', 'NCS', {
    organisation_type: 'GOVERNMENT_DIRECTORY', priority: 'HIGH',
    ministry_department: 'Ministry of Labour and Employment',
    official_website: 'https://www.ncs.gov.in',
    recruitment_page_url: 'https://www.ncs.gov.in/',
  }),
  src('india-jobs', 'National Portal of India Jobs', 'India.gov', {
    organisation_type: 'GOVERNMENT_DIRECTORY', priority: 'NORMAL',
    official_website: 'https://www.india.gov.in',
    recruitment_page_url: 'https://www.india.gov.in/category/jobs',
  }),

  // SSC Regional Portals
  ...([
    ['ssc-er', 'SSC Eastern Region', 'SSC ER', 'https://www.sscer.org/'],
    ['ssc-mpr', 'SSC Madhya Pradesh Region', 'SSC MPR', 'https://www.sscmpr.org/'],
    ['ssc-ner', 'SSC North Eastern Region', 'SSC NER', 'https://www.sscner.org.in/'],
    ['ssc-nwr', 'SSC North Western Region', 'SSC NWR', 'https://www.sscnwr.org/'],
    ['ssc-wr', 'SSC Western Region', 'SSC WR', 'https://www.sscwr.net/'],
    ['ssc-sr', 'SSC Southern Region', 'SSC SR', 'https://www.sscsr.gov.in/'],
  ]).map(([id, name, abbr, url]) => src(id, name, abbr, {
    organisation_type: 'REGIONAL_RECRUITING_BODY', priority: 'HIGH', recruitment_page_url: url,
  })),

  // Railways: Unified RRB + Regional RRBs + RRCs
  src('rrb-unified', 'Railway Recruitment Boards (Unified)', 'RRB', {
    organisation_type: 'RAILWAY_BOARD', recruitment_category: 'Railways', priority: 'CRITICAL',
    ministry_department: 'Ministry of Railways',
    official_website: 'https://rrb.indianrailways.gov.in',
    recruitment_page_url: 'https://rrb.indianrailways.gov.in/',
  }),
  ...([
    ['rrb-ahmedabad', 'RRB Ahmedabad', 'https://rrb.indianrailways.gov.in/ahmedabad', 'Gujarat'],
    ['rrb-ajmer', 'RRB Ajmer', 'https://rrb.indianrailways.gov.in/ajmer', 'Rajasthan'],
    ['rrb-bengaluru', 'RRB Bengaluru', 'https://rrb.indianrailways.gov.in/bengaluru', 'Karnataka'],
    ['rrb-bhopal', 'RRB Bhopal', 'https://rrb.indianrailways.gov.in/bhopal', 'Madhya Pradesh'],
    ['rrb-bhubaneswar', 'RRB Bhubaneswar', 'https://rrb.indianrailways.gov.in/bhubaneswar', 'Odisha'],
    ['rrb-bilaspur', 'RRB Bilaspur', 'https://rrb.indianrailways.gov.in/bilaspur', 'Chhattisgarh'],
    ['rrb-chandigarh', 'RRB Chandigarh', 'https://rrb.indianrailways.gov.in/chandigarh', 'Chandigarh'],
    ['rrb-chennai', 'RRB Chennai', 'https://rrb.indianrailways.gov.in/chennai', 'Tamil Nadu'],
    ['rrb-gorakhpur', 'RRB Gorakhpur', 'https://rrb.indianrailways.gov.in/gorakhpur', 'Uttar Pradesh'],
    ['rrb-guwahati', 'RRB Guwahati', 'https://rrb.indianrailways.gov.in/guwahati', 'Assam'],
    ['rrb-jammu', 'RRB Jammu-Srinagar', 'https://rrb.indianrailways.gov.in/jammu', 'Jammu and Kashmir'],
    ['rrb-kolkata', 'RRB Kolkata', 'https://rrb.indianrailways.gov.in/kolkata', 'West Bengal'],
    ['rrb-malda', 'RRB Malda', 'https://rrb.indianrailways.gov.in/malda', 'West Bengal'],
    ['rrb-mumbai', 'RRB Mumbai', 'https://rrb.indianrailways.gov.in/mumbai', 'Maharashtra'],
    ['rrb-muzaffarpur', 'RRB Muzaffarpur', 'https://rrb.indianrailways.gov.in/muzaffarpur', 'Bihar'],
    ['rrb-patna', 'RRB Patna', 'https://rrb.indianrailways.gov.in/patna', 'Bihar'],
    ['rrb-prayagraj', 'RRB Prayagraj', 'https://rrb.indianrailways.gov.in/prayagraj', 'Uttar Pradesh'],
    ['rrb-ranchi', 'RRB Ranchi', 'https://rrb.indianrailways.gov.in/ranchi', 'Jharkhand'],
    ['rrb-secunderabad', 'RRB Secunderabad', 'https://rrb.indianrailways.gov.in/secunderabad', 'Telangana'],
    ['rrb-siliguri', 'RRB Siliguri', 'https://rrb.indianrailways.gov.in/siliguri', 'West Bengal'],
    ['rrb-thiruvananthapuram', 'RRB Thiruvananthapuram', 'https://rrb.indianrailways.gov.in/thiruvananthapuram', 'Kerala'],
  ]).map(([id, name, url, st]) => src(id, name, 'RRB', {
    organisation_type: 'RAILWAY_BOARD', recruitment_category: 'Railways', priority: 'HIGH', state: st,
    ministry_department: 'Ministry of Railways', recruitment_page_url: url,
  })),
  ...([
    ['rrc-er', 'Railway Recruitment Cell Eastern Railway', 'RRC ER', 'https://rrcer.org/notice_board.html', 'West Bengal'],
    ['rrc-nr', 'Railway Recruitment Cell Northern Railway', 'RRC NR', 'https://www.rrcnr.org/', 'Delhi'],
    ['rrc-wr', 'Railway Recruitment Cell Western Railway', 'RRC WR', 'https://www.rrc-wr.com/', 'Maharashtra'],
    ['rrc-sr', 'Railway Recruitment Cell Southern Railway', 'RRC SR', 'https://www.rrcmas.in/', 'Tamil Nadu'],
    ['rrc-ser', 'Railway Recruitment Cell South Eastern Railway', 'RRC SER', 'https://www.rrcser.in/', 'West Bengal'],
    ['rrc-nwr', 'Railway Recruitment Cell North Western Railway', 'RRC NWR', 'https://www.rrcjaipur.in/', 'Rajasthan'],
    ['rrc-ncr', 'Railway Recruitment Cell North Central Railway', 'RRC NCR', 'https://www.rrcpryj.org/', 'Uttar Pradesh'],
    ['rrc-swr', 'Railway Recruitment Cell South Western Railway', 'RRC SWR', 'https://www.rrchubli.in/', 'Karnataka'],
  ]).map(([id, name, abbr, url, st]) => src(id, name, abbr, {
    organisation_type: 'RAILWAY_CELL', recruitment_category: 'Railways', priority: 'NORMAL', state: st,
    ministry_department: 'Ministry of Railways', recruitment_page_url: url,
  })),

  // Banking & Financial Regulators
  src('ibps', 'Institute of Banking Personnel Selection', 'IBPS', {
    organisation_type: 'BANKING_RECRUITER', recruitment_category: 'Banking', priority: 'CRITICAL',
    official_website: 'https://www.ibps.in', recruitment_page_url: 'https://www.ibps.in/',
  }),
  src('sbi', 'State Bank of India', 'SBI', {
    organisation_type: 'PUBLIC_SECTOR_BANK', recruitment_category: 'Banking', priority: 'CRITICAL',
    official_website: 'https://sbi.bank.in', recruitment_page_url: 'https://sbi.bank.in/web/careers',
  }),
  src('rbi', 'Reserve Bank of India', 'RBI', {
    organisation_type: 'REGULATORY_BODY', recruitment_category: 'Banking', priority: 'HIGH',
    official_website: 'https://www.rbi.org.in', recruitment_page_url: 'https://www.rbi.org.in/Scripts/Vacancies.aspx',
  }),
  src('nabard', 'NABARD', 'NABARD', {
    organisation_type: 'DEVELOPMENT_BANK', recruitment_category: 'Banking', priority: 'HIGH',
    official_website: 'https://www.nabard.org', recruitment_page_url: 'https://www.nabard.org/careers-notices1.aspx',
  }),
  src('sebi', 'Securities and Exchange Board of India', 'SEBI', {
    organisation_type: 'REGULATORY_BODY', recruitment_category: 'Banking', priority: 'HIGH',
    official_website: 'https://www.sebi.gov.in', recruitment_page_url: 'https://www.sebi.gov.in/',
  }),
  src('sidbi', 'Small Industries Development Bank of India', 'SIDBI', {
    organisation_type: 'DEVELOPMENT_BANK', recruitment_category: 'Banking', priority: 'NORMAL',
    official_website: 'https://www.sidbi.in', recruitment_page_url: 'https://www.sidbi.in/',
  }),
  src('eximbank', 'Export-Import Bank of India', 'EXIM Bank', {
    organisation_type: 'DEVELOPMENT_BANK', recruitment_category: 'Banking', priority: 'NORMAL',
    official_website: 'https://www.eximbankindia.in', recruitment_page_url: 'https://www.eximbankindia.in/careers',
  }),
  src('canara', 'Canara Bank', 'Canara Bank', {
    organisation_type: 'PUBLIC_SECTOR_BANK', recruitment_category: 'Banking', priority: 'NORMAL',
    official_website: 'https://www.canarabank.bank.in', recruitment_page_url: 'https://www.canarabank.bank.in/pages/Recruitment',
  }),
  src('bob', 'Bank of Baroda', 'BOB', {
    organisation_type: 'PUBLIC_SECTOR_BANK', recruitment_category: 'Banking', priority: 'NORMAL',
    official_website: 'https://bankofbaroda.bank.in', recruitment_page_url: 'https://bankofbaroda.bank.in/career',
  }),
  src('lic', 'Life Insurance Corporation of India', 'LIC', {
    organisation_type: 'INSURANCE_PSU', recruitment_category: 'Insurance', priority: 'HIGH',
    official_website: 'https://licindia.in', recruitment_page_url: 'https://licindia.in/careers',
  }),

  // Coal India & Subsidiaries + Maharatna/Navratna PSUs
  ...([
    ['coal-india', 'Coal India Limited', 'CIL', 'https://www.coalindia.in/career-cil/', 'HIGH'],
    ['ecl', 'Eastern Coalfields Limited', 'ECL', 'https://www.easterncoal.nic.in/', 'LOW'],
    ['bccl', 'Bharat Coking Coal Limited', 'BCCL', 'https://www.bcclweb.in/', 'LOW'],
    ['ccl', 'Central Coalfields Limited', 'CCL', 'https://www.centralcoalfields.in/', 'LOW'],
    ['ncl', 'Northern Coalfields Limited', 'NCL', 'https://www.nclcil.in/', 'LOW'],
    ['secl', 'South Eastern Coalfields Limited', 'SECL', 'https://www.secl-cil.in/', 'LOW'],
    ['wcl', 'Western Coalfields Limited', 'WCL', 'https://www.westerncoal.in/', 'LOW'],
    ['mcl', 'Mahanadi Coalfields Limited', 'MCL', 'https://www.mahanadicoal.in/', 'LOW'],
    ['cmpdi', 'Central Mine Planning & Design Institute', 'CMPDI', 'https://www.cmpdi.co.in/', 'LOW'],
    ['ntpc', 'NTPC Limited', 'NTPC', 'https://www.ntpc.co.in/careers', 'HIGH'],
    ['ongc', 'Oil and Natural Gas Corporation', 'ONGC', 'https://ongcindia.com/web/eng/career', 'HIGH'],
    ['iocl', 'Indian Oil Corporation Limited', 'IOCL', 'https://www.iocl.com/latest-job-opening', 'HIGH'],
    ['bpcl', 'Bharat Petroleum Corporation Limited', 'BPCL', 'https://www.bharatpetroleum.in/', 'NORMAL'],
    ['hpcl', 'Hindustan Petroleum Corporation Limited', 'HPCL', 'https://www.hindustanpetroleum.com/', 'NORMAL'],
    ['gail', 'GAIL (India) Limited', 'GAIL', 'https://www.gailonline.com/Vacancies.html', 'HIGH'],
    ['bhel', 'Bharat Heavy Electricals Limited', 'BHEL', 'https://www.bhel.com/', 'NORMAL'],
    ['bel', 'Bharat Electronics Limited', 'BEL', 'https://bel-india.in/', 'HIGH'],
    ['hal', 'Hindustan Aeronautics Limited', 'HAL', 'https://hal-india.co.in/', 'HIGH'],
    ['sail', 'Steel Authority of India Limited', 'SAIL', 'https://sailcareers.com/', 'NORMAL'],
    ['nlc', 'NLC India Limited', 'NLC', 'https://www.nlcindia.in/', 'NORMAL'],
    ['powergrid', 'Power Grid Corporation of India', 'POWERGRID', 'https://www.powergrid.in/en/job-opportunities', 'HIGH'],
    ['nhpc', 'NHPC Limited', 'NHPC', 'https://www.nhpcindia.com/', 'NORMAL'],
    ['railtel', 'RailTel Corporation of India', 'RailTel', 'https://www.railtel.in/current-job-openings.html', 'NORMAL'],
    ['ecil', 'Electronics Corporation of India Limited', 'ECIL', 'https://www.ecil.co.in/', 'NORMAL'],
    ['nmdc', 'NMDC Limited', 'NMDC', 'https://www.nmdc.co.in/', 'LOW'],
    ['nalco', 'National Aluminium Company', 'NALCO', 'https://nalcoindia.com/', 'LOW'],
  ]).map(([id, name, abbr, url, prio]) => src(id, name, abbr, {
    organisation_type: 'PSU', recruitment_scope: 'PSU', recruitment_category: 'PSU',
    priority: prio, recruitment_page_url: url,
  })),

  // Defence, Atomic Energy, Space & Scientific Research (DRDO, ISRO, BARC, NPCIL, CSIR, ICAR, AIIMS)
  src('drdo', 'Defence Research and Development Organisation', 'DRDO', {
    organisation_type: 'DEFENCE_RESEARCH', recruitment_category: 'Defence', priority: 'CRITICAL',
    ministry_department: 'Ministry of Defence',
    official_website: 'https://drdo.gov.in', recruitment_page_url: 'https://drdo.gov.in/drdo/offerings/vacancies',
  }),
  src('rac-drdo', 'Recruitment & Assessment Centre (DRDO)', 'RAC', {
    organisation_type: 'DEFENCE_RESEARCH', recruitment_category: 'Defence', priority: 'CRITICAL',
    ministry_department: 'Ministry of Defence',
    official_website: 'https://rac.gov.in', recruitment_page_url: 'https://rac.gov.in/',
  }),
  src('isro', 'Indian Space Research Organisation', 'ISRO', {
    organisation_type: 'SPACE_RESEARCH', recruitment_category: 'Research Institutions', priority: 'CRITICAL',
    ministry_department: 'Department of Space',
    official_website: 'https://www.isro.gov.in', recruitment_page_url: 'https://www.isro.gov.in/Careers.html',
  }),
  src('barc', 'Bhabha Atomic Research Centre', 'BARC', {
    organisation_type: 'ATOMIC_RESEARCH', recruitment_category: 'Research Institutions', priority: 'HIGH',
    ministry_department: 'Department of Atomic Energy',
    official_website: 'https://www.barc.gov.in', recruitment_page_url: 'https://www.barc.gov.in/careers/',
  }),
  src('npcil', 'Nuclear Power Corporation of India Limited', 'NPCIL', {
    organisation_type: 'ATOMIC_PSU', recruitment_scope: 'PSU', recruitment_category: 'PSU', priority: 'HIGH',
    ministry_department: 'Department of Atomic Energy',
    official_website: 'https://www.npcil.nic.in', recruitment_page_url: 'https://www.npcilcareers.co.in/',
  }),
  src('csir', 'Council of Scientific and Industrial Research', 'CSIR', {
    organisation_type: 'RESEARCH_COUNCIL', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Research Institutions', priority: 'HIGH',
    official_website: 'https://www.csir.res.in', recruitment_page_url: 'https://www.csir.res.in/career-opportunities/recruitment',
  }),
  src('icar', 'Indian Council of Agricultural Research / ASRB', 'ICAR', {
    organisation_type: 'AGRICULTURE_RESEARCH', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Agriculture', priority: 'HIGH',
    official_website: 'https://icar.org.in', recruitment_page_url: 'https://www.asrb.org.in/',
  }),
  src('icmr', 'Indian Council of Medical Research', 'ICMR', {
    organisation_type: 'MEDICAL_RESEARCH', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Healthcare', priority: 'NORMAL',
    official_website: 'https://www.icmr.gov.in', recruitment_page_url: 'https://www.icmr.gov.in/employment-opportunity',
  }),
  src('aiims-delhi', 'AIIMS Examinations & Recruitment', 'AIIMS', {
    organisation_type: 'MEDICAL_INSTITUTE', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Healthcare', priority: 'HIGH',
    official_website: 'https://www.aiimsexams.ac.in', recruitment_page_url: 'https://www.aiimsexams.ac.in/',
  }),
  src('esic', 'Employees State Insurance Corporation', 'ESIC', {
    organisation_type: 'STATUTORY_BODY', recruitment_category: 'Healthcare', priority: 'NORMAL',
    official_website: 'https://www.esic.gov.in', recruitment_page_url: 'https://www.esic.gov.in/recruitments',
  }),
  src('epfo', 'Employees Provident Fund Organisation', 'EPFO', {
    organisation_type: 'STATUTORY_BODY', recruitment_category: 'Central Government', priority: 'NORMAL',
    official_website: 'https://www.epfindia.gov.in', recruitment_page_url: 'https://www.epfindia.gov.in/',
  }),
  src('nta', 'National Testing Agency', 'NTA', {
    organisation_type: 'TESTING_AGENCY', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Autonomous Institutions', priority: 'HIGH',
    official_website: 'https://www.nta.ac.in', recruitment_page_url: 'https://www.nta.ac.in/',
  }),

  // Higher Education: CU-Chayan, IITs, NITs, IISc, Apprenticeship
  src('cu-chayan', 'CU-Chayan Central Universities Recruitment Portal', 'CU-Chayan', {
    organisation_type: 'UNIVERSITY_PORTAL', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Government Universities', priority: 'NORMAL',
    official_website: 'https://curec.samarth.ac.in', recruitment_page_url: 'https://curec.samarth.ac.in/',
  }),
  src('iisc', 'Indian Institute of Science', 'IISc', {
    organisation_type: 'INSTITUTE_OF_EMINENCE', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Government Universities', priority: 'NORMAL',
    state: 'Karnataka', official_website: 'https://iisc.ac.in', recruitment_page_url: 'https://iisc.ac.in/',
  }),
  src('iit-delhi', 'IIT Delhi', 'IITD', {
    organisation_type: 'IIT', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Government Universities', priority: 'LOW',
    state: 'Delhi', official_website: 'https://home.iitd.ac.in', recruitment_page_url: 'https://home.iitd.ac.in/jobs-iitd/index.php',
  }),
  src('nit-rourkela', 'NIT Rourkela', 'NITR', {
    organisation_type: 'NIT', recruitment_scope: 'AUTONOMOUS', recruitment_category: 'Government Universities', priority: 'LOW',
    state: 'Odisha', official_website: 'https://www.nitrkl.ac.in', recruitment_page_url: 'https://www.nitrkl.ac.in/',
  }),
  src('apprenticeship-india', 'Apprenticeship India (NAPS)', 'NAPS', {
    organisation_type: 'APPRENTICESHIP_PORTAL', recruitment_category: 'Government Apprenticeships', priority: 'NORMAL',
    ministry_department: 'Ministry of Skill Development and Entrepreneurship',
    official_website: 'https://www.apprenticeshipindia.gov.in', recruitment_page_url: 'https://www.apprenticeshipindia.gov.in/',
  }),
  src('nats', 'National Apprenticeship Training Scheme', 'NATS', {
    organisation_type: 'APPRENTICESHIP_PORTAL', recruitment_category: 'Government Apprenticeships', priority: 'NORMAL',
    ministry_department: 'Ministry of Education',
    official_website: 'https://nats.education.gov.in', recruitment_page_url: 'https://nats.education.gov.in/',
  }),

  // Defence Civilian & Police Recruitment
  src('indian-army-join', 'Join Indian Army', 'Army', {
    organisation_type: 'DEFENCE', recruitment_category: 'Defence', priority: 'HIGH',
    ministry_department: 'Ministry of Defence',
    official_website: 'https://joinindianarmy.nic.in', recruitment_page_url: 'https://joinindianarmy.nic.in/',
  }),
  src('indian-navy-join', 'Join Indian Navy', 'Navy', {
    organisation_type: 'DEFENCE', recruitment_category: 'Defence', priority: 'NORMAL',
    ministry_department: 'Ministry of Defence',
    official_website: 'https://www.joinindiannavy.gov.in', recruitment_page_url: 'https://www.joinindiannavy.gov.in/',
  }),
  src('rpf-railways', 'Railway Protection Force', 'RPF', {
    organisation_type: 'POLICE_FORCE', recruitment_category: 'Police', priority: 'NORMAL',
    ministry_department: 'Ministry of Railways',
    official_website: 'https://rpf.indianrailways.gov.in', recruitment_page_url: 'https://rpf.indianrailways.gov.in/',
  }),
  src('up-police-board', 'UP Police Recruitment & Promotion Board', 'UPPRPB', {
    organisation_type: 'POLICE_BOARD', recruitment_scope: 'STATE', recruitment_category: 'Police',
    state: 'Uttar Pradesh', priority: 'HIGH',
    official_website: 'https://uppbpb.gov.in', recruitment_page_url: 'https://uppbpb.gov.in/',
  }),

  // All 28 States + UT PSCs & Selection Boards
  ...([
    ['appsc', 'Andhra Pradesh PSC', 'APPSC', 'https://psc.ap.gov.in/', 'Andhra Pradesh'],
    ['tspsc', 'Telangana PSC', 'TGPSC', 'https://www.tgpsc.gov.in/', 'Telangana'],
    ['arunachal-psc', 'Arunachal Pradesh PSC', 'APPSC-AR', 'https://appsc.gov.in/', 'Arunachal Pradesh'],
    ['assam-psc', 'Assam PSC', 'APSC', 'https://apsc.nic.in/', 'Assam'],
    ['bihar-psc', 'Bihar PSC', 'BPSC', 'https://bpsc.bihar.gov.in/', 'Bihar'],
    ['cg-psc', 'Chhattisgarh PSC', 'CGPSC', 'https://psc.cg.gov.in/', 'Chhattisgarh'],
    ['goa-psc', 'Goa PSC', 'GPSC', 'https://gpsc.goa.gov.in/', 'Goa'],
    ['gujarat-psc', 'Gujarat PSC', 'GPSC-GJ', 'https://gpsc.gujarat.gov.in/', 'Gujarat'],
    ['haryana-psc', 'Haryana PSC', 'HPSC', 'https://hpsc.gov.in/', 'Haryana'],
    ['hp-psc', 'Himachal Pradesh PSC', 'HPPSC', 'https://www.hppsc.hp.gov.in/', 'Himachal Pradesh'],
    ['jharkhand-psc', 'Jharkhand PSC', 'JPSC', 'https://www.jpsc.gov.in/', 'Jharkhand'],
    ['karnataka-psc', 'Karnataka PSC', 'KPSC', 'https://kpsc.kar.nic.in/', 'Karnataka'],
    ['kerala-psc', 'Kerala PSC', 'Kerala PSC', 'https://www.keralapsc.gov.in/', 'Kerala'],
    ['mp-psc', 'Madhya Pradesh PSC', 'MPPSC', 'https://mppsc.mp.gov.in/', 'Madhya Pradesh'],
    ['maharashtra-psc', 'Maharashtra PSC', 'MPSC', 'https://mpsc.gov.in/', 'Maharashtra'],
    ['manipur-psc', 'Manipur PSC', 'MPSC-MN', 'https://mpscmanipur.gov.in/', 'Manipur'],
    ['meghalaya-psc', 'Meghalaya PSC', 'MPSC-ML', 'https://mpsc.meghalaya.gov.in/', 'Meghalaya'],
    ['mizoram-psc', 'Mizoram PSC', 'MPSC-MZ', 'https://mpsc.mizoram.gov.in/', 'Mizoram'],
    ['nagaland-psc', 'Nagaland PSC', 'NPSC', 'https://npsc.nagaland.gov.in/', 'Nagaland'],
    ['odisha-psc', 'Odisha PSC', 'OPSC', 'https://www.opsc.gov.in/', 'Odisha'],
    ['punjab-psc', 'Punjab PSC', 'PPSC', 'https://ppsc.gov.in/', 'Punjab'],
    ['rajasthan-psc', 'Rajasthan PSC', 'RPSC', 'https://rpsc.rajasthan.gov.in/', 'Rajasthan'],
    ['sikkim-psc', 'Sikkim PSC', 'SPSC', 'https://spsc.sikkim.gov.in/', 'Sikkim'],
    ['tn-psc', 'Tamil Nadu PSC', 'TNPSC', 'https://www.tnpsc.gov.in/', 'Tamil Nadu'],
    ['tripura-psc', 'Tripura PSC', 'TPSC', 'https://tpsc.tripura.gov.in/', 'Tripura'],
    ['up-psc', 'Uttar Pradesh PSC', 'UPPSC', 'https://uppsc.up.nic.in/', 'Uttar Pradesh'],
    ['wb-psc', 'West Bengal PSC', 'WBPSC', 'https://psc.wb.gov.in/', 'West Bengal'],
    ['jk-psc', 'Jammu & Kashmir PSC', 'JKPSC', 'https://jkpsc.nic.in/', 'Jammu and Kashmir'],
    ['dsssb', 'Delhi Subordinate Services Selection Board', 'DSSSB', 'https://dsssb.delhi.gov.in/', 'Delhi'],
    ['py-government', 'Puducherry Government', 'PY Govt', 'https://py.gov.in/', 'Puducherry'],
    ['chandigarh', 'Chandigarh Administration', 'CHD', 'https://chandigarh.gov.in/', 'Chandigarh'],
    ['ladakh', 'Ladakh Administration', 'Ladakh', 'https://ladakh.gov.in/', 'Ladakh'],
    ['andaman', 'Andaman & Nicobar Administration', 'AN', 'https://www.andaman.gov.in/', 'Andaman and Nicobar Islands'],
    ['dd-dnh', 'Dadra & Nagar Haveli and Daman & Diu', 'DNHDD', 'https://ddd.gov.in/', 'Dadra and Nagar Haveli and Daman and Diu'],
    ['lakshadweep', 'Lakshadweep Administration', 'LD', 'https://lakshadweep.gov.in/', 'Lakshadweep'],
  ]).map(([id, name, abbr, url, st]) => src(id, name, abbr, {
    organisation_type: 'STATE_PSC', recruitment_scope: 'STATE', recruitment_category: 'State Government',
    state: st, priority: 'HIGH', recruitment_page_url: url,
  })),

  // Discovery Lead Portals (resolve to official host PDFs/pages only)
  src('freejobalert', 'FreeJobAlert Discovery Leads', 'FJA', {
    organisation_type: 'DISCOVERY_LEAD', source_kind: 'discovery', priority: 'HIGH',
    official_website: 'https://www.freejobalert.com',
    recruitment_page_url: 'https://www.freejobalert.com/latest-notifications/',
  }),
  src('indgovtjobs', 'IndGovtJobs Discovery Leads', 'IGJ', {
    organisation_type: 'DISCOVERY_LEAD', source_kind: 'discovery', priority: 'NORMAL',
    official_website: 'https://www.indgovtjobs.in',
    recruitment_page_url: 'https://www.indgovtjobs.in/2015/10/Government-Jobs.html',
  }),
];

export async function seedDefaultSources(env) {
  await sqlQuery(
    env,
    `INSERT INTO recruitment_sources (
       source_id, organisation_name, abbreviation, organisation_type, recruitment_scope,
       recruitment_category, ministry_department, state, official_website, recruitment_page_url,
       careers_page_url, results_page_url, admit_card_page_url, feed_url, source_kind, priority,
       monitoring_frequency_minutes, extraction_rules_json, active, health_status, created_at, updated_at
     )
     SELECT x.source_id, x.organisation_name, x.abbreviation, x.organisation_type, x.recruitment_scope,
            x.recruitment_category, x.ministry_department, x.state, x.official_website, x.recruitment_page_url,
            x.careers_page_url, x.results_page_url, x.admit_card_page_url, x.feed_url, x.source_kind, x.priority,
            x.monitoring_frequency_minutes, x.extraction_rules_json::jsonb, TRUE, 'HEALTHY', now(), now()
     FROM jsonb_to_recordset($1::jsonb) AS x(
       source_id text, organisation_name text, abbreviation text, organisation_type text,
       recruitment_scope text, recruitment_category text, ministry_department text, state text,
       official_website text, recruitment_page_url text, careers_page_url text,
       results_page_url text, admit_card_page_url text, feed_url text, source_kind text,
       priority text, monitoring_frequency_minutes int, extraction_rules_json text
     )
     ON CONFLICT (source_id) DO NOTHING`,
    [JSON.stringify(DEFAULT_RECRUITMENT_SOURCES)]
  );
  return DEFAULT_RECRUITMENT_SOURCES.length;
}

export async function listRecruitmentSources(env, { scope = '', priority = '', active = null, limit = 500, offset = 0 } = {}) {
  const safeLimit = Math.max(1, Math.min(1000, Number(limit) || 500));
  const safeOffset = Math.max(0, Number(offset) || 0);
  const res = await sqlQuery(
    env,
    `SELECT *
     FROM recruitment_sources
     WHERE ($1 = '' OR recruitment_scope = $1)
       AND ($2 = '' OR priority = $2)
       AND ($3::boolean IS NULL OR active = $3)
     ORDER BY CASE priority
       WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 WHEN 'LOW' THEN 3 ELSE 4 END,
       organisation_name ASC
     LIMIT $4 OFFSET $5`,
    [String(scope || ''), String(priority || ''), active === null ? null : Boolean(active), safeLimit, safeOffset]
  );
  return res.rows || [];
}

export async function upsertRecruitmentSource(env, payload = {}) {
  const pageUrl = sanitizePublicUrl(payload.recruitment_page_url || '', undefined, {
    includeDiscoveryBoards: payload.source_kind === 'discovery',
  });
  if (!pageUrl) {
    throw Object.assign(new Error('Recruitment page URL must be a valid public HTTPS URL on an approved domain.'), {
      status: 400, code: 'INVALID_SOURCE_URL',
    });
  }
  const optionalUrl = (val) => val ? (sanitizePublicUrl(val, pageUrl, { includeDiscoveryBoards: payload.source_kind === 'discovery' }) || '') : '';
  const priority = ['CRITICAL', 'HIGH', 'NORMAL', 'LOW', 'SEASONAL'].includes(String(payload.priority || '').toUpperCase())
    ? String(payload.priority).toUpperCase()
    : 'NORMAL';
  const freq = Math.max(5, Math.min(10080, Number(payload.monitoring_frequency_minutes) || FREQUENCY_BY_PRIORITY[priority] || 60));
  const id = String(payload.source_id || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 80)
    || ('src_' + crypto.randomUUID().replace(/-/g, '').slice(0, 12));
  const rulesJson = typeof payload.extraction_rules_json === 'string'
    ? payload.extraction_rules_json
    : JSON.stringify(payload.extraction_rules || {});
  const sourceKind = payload.source_kind === 'discovery' || !isOfficialIndianHost(new URL(pageUrl).hostname) ? 'discovery' : 'official';

  return sqlOne(
    env,
    `INSERT INTO recruitment_sources (
       source_id, organisation_id, organisation_name, abbreviation, organisation_type,
       recruitment_scope, recruitment_category, ministry_department, state,
       official_website, recruitment_page_url, careers_page_url, results_page_url,
       admit_card_page_url, feed_url, source_kind, priority, monitoring_frequency_minutes,
       extraction_rules_json, active, next_check_at, created_at, updated_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20,now(),now(),now())
     ON CONFLICT (source_id) DO UPDATE SET
       organisation_id = EXCLUDED.organisation_id,
       organisation_name = EXCLUDED.organisation_name,
       abbreviation = EXCLUDED.abbreviation,
       organisation_type = EXCLUDED.organisation_type,
       recruitment_scope = EXCLUDED.recruitment_scope,
       recruitment_category = EXCLUDED.recruitment_category,
       ministry_department = EXCLUDED.ministry_department,
       state = EXCLUDED.state,
       official_website = EXCLUDED.official_website,
       recruitment_page_url = EXCLUDED.recruitment_page_url,
       careers_page_url = EXCLUDED.careers_page_url,
       results_page_url = EXCLUDED.results_page_url,
       admit_card_page_url = EXCLUDED.admit_card_page_url,
       feed_url = EXCLUDED.feed_url,
       source_kind = EXCLUDED.source_kind,
       priority = EXCLUDED.priority,
       monitoring_frequency_minutes = EXCLUDED.monitoring_frequency_minutes,
       extraction_rules_json = EXCLUDED.extraction_rules_json,
       active = EXCLUDED.active,
       updated_at = now()
     RETURNING *`,
    [
      id,
      String(payload.organisation_id || '').slice(0, 80),
      String(payload.organisation_name || '').trim().slice(0, 200),
      String(payload.abbreviation || '').trim().slice(0, 40),
      String(payload.organisation_type || 'GOVERNMENT_BODY').slice(0, 60),
      String(payload.recruitment_scope || 'CENTRAL').slice(0, 30),
      String(payload.recruitment_category || 'Central Government').slice(0, 80),
      String(payload.ministry_department || '').slice(0, 140),
      String(payload.state || 'All India').slice(0, 80),
      optionalUrl(payload.official_website) || new URL(pageUrl).origin,
      pageUrl,
      optionalUrl(payload.careers_page_url),
      optionalUrl(payload.results_page_url),
      optionalUrl(payload.admit_card_page_url),
      optionalUrl(payload.feed_url),
      sourceKind,
      priority,
      freq,
      rulesJson,
      payload.active !== false,
    ]
  );
}

/**
 * Concurrency-safe due source claim using atomic lease_owner + lease_until.
 */
export async function claimDueSources(env, { maxSources = 6, leaseOwner = crypto.randomUUID(), leaseMinutes = 5 } = {}) {
  const safeMax = Math.max(1, Math.min(25, Number(maxSources) || 6));
  // Use a MATERIALIZED CTE so PostgreSQL materializes LIMIT $3 once before updating rows.
  const res = await sqlQuery(
    env,
    `WITH claimed AS MATERIALIZED (
       SELECT source_id
       FROM recruitment_sources
       WHERE active = TRUE
         AND next_check_at <= now()
         AND (lease_until IS NULL OR lease_until < now())
       ORDER BY CASE priority
         WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 WHEN 'NORMAL' THEN 2 WHEN 'LOW' THEN 3 ELSE 4 END,
         next_check_at ASC, source_id ASC
       LIMIT $3::int
       FOR UPDATE SKIP LOCKED
     )
     UPDATE recruitment_sources AS s
     SET lease_owner = $1,
         lease_until = now() + ($2::int * INTERVAL '1 minute'),
         updated_at = now()
     FROM claimed
     WHERE s.source_id = claimed.source_id
       AND (s.lease_until IS NULL OR s.lease_until < now())
     RETURNING s.*`,
    [leaseOwner, Math.max(1, Number(leaseMinutes) || 5), safeMax]
  );
  return res.rows || [];
}

export async function recordSourceRunAndRelease(env, source, outcome = {}) {
  const ok = outcome.status === 'SUCCESS' || outcome.status === 'PARTIAL';
  const failures = ok ? 0 : Number(source.consecutive_failures || 0) + 1;
  const freq = Math.max(5, Number(source.monitoring_frequency_minutes) || FREQUENCY_BY_PRIORITY[source.priority] || 60);
  // Exponential backoff on repeated failures, capped at 24h
  const backoffMinutes = ok ? freq : Math.min(1440, freq * 2 ** Math.min(4, failures - 1));
  const health = failures >= 5 ? 'FAILING' : failures >= 2 ? 'DEGRADED' : 'HEALTHY';
  const hasChange = Number(outcome.new_documents || 0) > 0 || Number(outcome.changed_documents || 0) > 0;

  await sqlQuery(
    env,
    `UPDATE recruitment_sources
     SET last_checked_at = now(),
         next_check_at = now() + ($2::int * INTERVAL '1 minute'),
         last_success_at = CASE WHEN $3::boolean THEN now() ELSE last_success_at END,
         last_change_at = CASE WHEN $4::boolean THEN now() ELSE last_change_at END,
         consecutive_failures = $5,
         health_status = $6,
         lease_owner = '',
         lease_until = NULL,
         last_error = $7,
         last_etag = COALESCE(NULLIF($8, ''), last_etag),
         last_modified = COALESCE(NULLIF($9, ''), last_modified),
         last_content_hash = COALESCE(NULLIF($10, ''), last_content_hash),
         updated_at = now()
     WHERE source_id = $1`,
    [
      source.source_id,
      Math.round(backoffMinutes),
      ok,
      hasChange,
      failures,
      health,
      String(outcome.error || '').slice(0, 400),
      String(outcome.etag || '').slice(0, 400),
      String(outcome.modified || '').slice(0, 120),
      String(outcome.content_hash || '').slice(0, 128),
    ]
  );

  const runId = 'RUN_' + crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  await sqlQuery(
    env,
    `INSERT INTO source_monitoring_runs (
       run_id, source_id, trigger_type, status, pages_fetched, links_discovered,
       new_documents, changed_documents, errors_json, started_at, finished_at, duration_ms
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,now(),$11)`,
    [
      runId,
      source.source_id,
      String(outcome.trigger_type || 'CRON'),
      String(outcome.status || (ok ? 'SUCCESS' : 'FAILED')),
      Number(outcome.pages_fetched || 0),
      Number(outcome.links_discovered || 0),
      Number(outcome.new_documents || 0),
      Number(outcome.changed_documents || 0),
      JSON.stringify(outcome.errors || []),
      outcome.started_at || new Date().toISOString(),
      Math.max(0, Number(outcome.duration_ms || 0)),
    ]
  );
  return runId;
}

export async function listSourceRuns(env, sourceId = '', limit = 50) {
  const res = await sqlQuery(
    env,
    `SELECT r.*, s.organisation_name, s.abbreviation
     FROM source_monitoring_runs r
     LEFT JOIN recruitment_sources s ON s.source_id = r.source_id
     WHERE ($1 = '' OR r.source_id = $1)
     ORDER BY r.started_at DESC
     LIMIT $2`,
    [String(sourceId || ''), Math.max(1, Math.min(200, Number(limit) || 50))]
  );
  return res.rows || [];
}
