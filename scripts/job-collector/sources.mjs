// Registry entries are starting points. A successful scan does not certify
// that a portal exposes every notice in its public HTML.
const entries = `
freejobalert|FreeJobAlert latest notifications|https://www.freejobalert.com/latest-notifications/|board
freejobalert-sarkari|FreeJobAlert Sarkari jobs|https://www.freejobalert.com/sarkarijob/|board
indgovtjobs|IndGovtJobs latest government jobs|https://www.indgovtjobs.in/2015/10/Government-Jobs.html|board
govtjobguru|GovtJobGuru latest government jobs|https://govtjobguru.in/government-jobs-openings/|board
india-jobs|National Portal of India jobs directory|https://www.india.gov.in/category/jobs|directory
employment-news|Employment News|https://employmentnews.gov.in/newemp/AllJobs.aspx|directory
ncs|National Career Service|https://www.ncs.gov.in/|directory
ssc|Staff Selection Commission notice board|https://ssc.gov.in/home/notice-board|central
ssc-central|SSC Central Region|https://www.ssccr.gov.in/|central
ssc-eastern|SSC Eastern Region|https://www.sscer.org/|central
ssc-kk|SSC Karnataka Kerala Region|https://www.ssckkr.kar.nic.in/|central
ssc-mpr|SSC Madhya Pradesh Region|https://www.sscmpr.org/|central
ssc-ner|SSC North Eastern Region|https://www.sscner.org.in/|central
ssc-nr|SSC Northern Region|https://www.sscnr.nic.in/|central
ssc-nwr|SSC North Western Region|https://www.sscnwr.org/|central
ssc-southern|SSC Southern Region|https://www.sscsr.gov.in/|central
ssc-western|SSC Western Region|https://www.sscwr.net/|central
upsc|Union Public Service Commission|https://www.upsc.gov.in/advertisements/|central
rrb-chandigarh|Railway Recruitment Board Chandigarh|https://rrb.indianrailways.gov.in/chandigarh|railway
rrb-india|Indian Railways recruitment portal|https://rrb.indianrailways.gov.in/|central
rrb-ahmedabad|RRB Ahmedabad|https://rrb.indianrailways.gov.in/ahmedabad|railway
rrb-ajmer|RRB Ajmer|https://rrb.indianrailways.gov.in/ajmer|railway
rrb-bengaluru|RRB Bengaluru|https://rrb.indianrailways.gov.in/bengaluru|railway
rrb-bhopal|RRB Bhopal|https://rrb.indianrailways.gov.in/bhopal|railway
rrb-bhubaneswar|RRB Bhubaneswar|https://rrb.indianrailways.gov.in/bhubaneswar|railway
rrb-bilaspur|RRB Bilaspur|https://rrb.indianrailways.gov.in/bilaspur|railway
rrb-chennai|RRB Chennai|https://rrb.indianrailways.gov.in/chennai|railway
rrb-gorakhpur|RRB Gorakhpur|https://rrb.indianrailways.gov.in/gorakhpur|railway
rrb-guwahati|RRB Guwahati|https://rrb.indianrailways.gov.in/guwahati|railway
rrb-jammu|RRB Jammu and Srinagar|https://rrb.indianrailways.gov.in/jammu|railway
rrb-kolkata|RRB Kolkata|https://rrb.indianrailways.gov.in/kolkata|railway
rrb-malda|RRB Malda|https://rrb.indianrailways.gov.in/malda|railway
rrb-mumbai|RRB Mumbai|https://rrb.indianrailways.gov.in/mumbai|railway
rrb-muzaffarpur|RRB Muzaffarpur|https://rrb.indianrailways.gov.in/muzaffarpur|railway
rrb-patna|RRB Patna|https://rrb.indianrailways.gov.in/patna|railway
rrb-prayagraj|RRB Prayagraj|https://rrb.indianrailways.gov.in/prayagraj|railway
rrb-ranchi|RRB Ranchi|https://rrb.indianrailways.gov.in/ranchi|railway
rrb-secunderabad|RRB Secunderabad|https://rrb.indianrailways.gov.in/secunderabad|railway
rrb-siliguri|RRB Siliguri|https://rrb.indianrailways.gov.in/siliguri|railway
rrb-thiruvananthapuram|RRB Thiruvananthapuram|https://rrb.indianrailways.gov.in/thiruvananthapuram|railway
rrc-eastern|Eastern Railway Recruitment Cell|https://rrcer.org/notice_board.html|railway
rrc-northern|Northern Railway Recruitment Cell|https://www.rrcnr.org/|railway
rrc-western|Western Railway Recruitment Cell|https://www.rrc-wr.com/|railway
rrc-southern|Southern Railway Recruitment Cell|https://www.rrcmas.in/|railway
rrc-south-eastern|South Eastern Railway Recruitment Cell|https://www.rrcser.in/|railway
rrc-north-western|North Western Railway Recruitment Cell|https://www.rrcjaipur.in/|railway
rrc-north-central|North Central Railway Recruitment Cell|https://www.rrcpryj.org/|railway
rrc-south-western|South Western Railway Recruitment Cell|https://www.rrchubli.in/|railway
ibps|Institute of Banking Personnel Selection|https://www.ibps.in/|bank
sbi|State Bank of India careers|https://sbi.bank.in/web/careers|bank
rbi|Reserve Bank of India vacancies|https://www.rbi.org.in/Scripts/Vacancies.aspx|bank
canara|Canara Bank careers|https://www.canarabank.bank.in/pages/Recruitment|bank
bank-baroda|Bank of Baroda careers|https://bankofbaroda.bank.in/career|bank
nabard|NABARD careers|https://www.nabard.org/careers-notices1.aspx|bank
sebi|SEBI recruitment|https://www.sebi.gov.in/|central
lic|LIC careers|https://licindia.in/careers|bank
nta|National Testing Agency|https://www.nta.ac.in/|central
esic|Employees State Insurance Corporation|https://www.esic.gov.in/recruitments|central
epfo|Employees Provident Fund Organisation|https://www.epfindia.gov.in/|central
isro|ISRO careers|https://www.isro.gov.in/Careers.html|science
drdo|DRDO careers|https://drdo.gov.in/drdo/offerings/vacancies|science
rac|Recruitment and Assessment Centre|https://rac.gov.in/|science
barc|BARC careers|https://www.barc.gov.in/careers/|science
csir|CSIR recruitment|https://www.csir.res.in/career-opportunities/recruitment|science
iisc|Indian Institute of Science careers|https://iisc.ac.in/|science
aiims-delhi|AIIMS New Delhi recruitment|https://www.aiimsexams.ac.in/|health
icmr|ICMR employment opportunities|https://www.icmr.gov.in/employment-opportunity|health
cci|Competition Commission of India|https://www.cci.gov.in/|central
upsc-capf|UPSC active examinations|https://www.upsc.gov.in/active-examinations/|central
coal-india|Coal India careers|https://www.coalindia.in/career-cil/|psu
ntpc|NTPC careers|https://www.ntpc.co.in/careers|psu
ongc|ONGC recruitment|https://ongcindia.com/web/eng/career|psu
ioc|Indian Oil careers|https://www.iocl.com/latest-job-opening|psu
gail|GAIL careers|https://www.gailonline.com/Vacancies.html|psu
bhel|BHEL careers|https://www.bhel.com/|psu
bel|BEL recruitment|https://bel-india.in/|psu
hal|HAL careers|https://hal-india.co.in/|psu
powergrid|Power Grid careers|https://www.powergrid.in/en/job-opportunities|psu
nhpc|NHPC recruitment|https://www.nhpcindia.com/|psu
railtel|RailTel current job openings|https://www.railtel.in/current-job-openings.html|psu
appsc|Andhra Pradesh PSC|https://psc.ap.gov.in/|state
tspsc|Telangana PSC|https://www.tgpsc.gov.in/|state
arunachal-psc|Arunachal Pradesh PSC|https://appsc.gov.in/|state
assam-psc|Assam PSC|https://apsc.nic.in/|state
bihar-psc|Bihar PSC|https://bpsc.bihar.gov.in/|state
cg-psc|Chhattisgarh PSC|https://psc.cg.gov.in/|state
goa-psc|Goa PSC|https://gpsc.goa.gov.in/|state
gujarat-psc|Gujarat PSC|https://gpsc.gujarat.gov.in/|state
haryana-psc|Haryana PSC|https://hpsc.gov.in/|state
hp-psc|Himachal Pradesh PSC|https://www.hppsc.hp.gov.in/|state
jharkhand-psc|Jharkhand PSC|https://www.jpsc.gov.in/|state
karnataka-psc|Karnataka PSC|https://kpsc.kar.nic.in/|state
kerala-psc|Kerala PSC|https://www.keralapsc.gov.in/|state
mp-psc|Madhya Pradesh PSC|https://mppsc.mp.gov.in/|state
maharashtra-psc|Maharashtra PSC|https://mpsc.gov.in/|state
manipur-psc|Manipur PSC|https://mpscmanipur.gov.in/|state
meghalaya-psc|Meghalaya PSC|https://mpsc.meghalaya.gov.in/|state
mizoram-psc|Mizoram PSC|https://mpsc.mizoram.gov.in/|state
nagaland-psc|Nagaland PSC|https://npsc.nagaland.gov.in/|state
odisha-psc|Odisha PSC|https://www.opsc.gov.in/|state
punjab-psc|Punjab PSC|https://ppsc.gov.in/|state
rajasthan-psc|Rajasthan PSC|https://rpsc.rajasthan.gov.in/|state
sikkim-psc|Sikkim PSC|https://spsc.sikkim.gov.in/|state
tn-psc|Tamil Nadu PSC|https://www.tnpsc.gov.in/|state
tripura-psc|Tripura PSC|https://tpsc.tripura.gov.in/|state
up-psc|Uttar Pradesh PSC|https://uppsc.up.nic.in/|state
wb-psc|West Bengal PSC|https://psc.wb.gov.in/|state
jk-psc|Jammu and Kashmir PSC|https://jkpsc.nic.in/|state
dsssb|Delhi Subordinate Services Selection Board|https://dsssb.delhi.gov.in/|state
py-government|Puducherry government|https://py.gov.in/|state
chandigarh|Chandigarh administration|https://chandigarh.gov.in/|state
ladakh|Ladakh administration|https://ladakh.gov.in/|state
andaman|Andaman and Nicobar administration|https://www.andaman.gov.in/|state
dd-dnh|Dadra and Nagar Haveli and Daman and Diu|https://ddd.gov.in/|state
lakshadweep|Lakshadweep administration|https://lakshadweep.gov.in/|state
`.trim().split('\n');

export const SOURCES = entries.map((line, priority) => {
  const [id, name, url, group] = line.split('|');
  return { id, name, url, group, priority, kind: group === 'board' ? 'discovery' : 'official' };
});

// Only these non-government hosts are treated as potentially official.
// Add a host after checking it against the organisation's own website.
export const APPROVED_ORGANISATION_HOSTS = [
  'sbi.co.in', 'ibps.in', 'nabard.org', 'sebi.gov.in', 'licindia.in',
  'rbi.org.in', 'canarabank.com', 'bankofbaroda.in', 'sbi.bank.in', 'canarabank.bank.in',
  'bankofbaroda.bank.in', 'bank.sbi', 'csir.res.in', 'aiimsexams.ac.in', 'nta.ac.in',
  'sscer.org', 'sscmpr.org', 'sscner.org.in', 'sscnwr.org', 'sscwr.net',
  'iisc.ac.in', 'coalindia.in', 'ntpc.co.in', 'ongcindia.com', 'iocl.com',
  'gailonline.com', 'bhel.com', 'bel-india.in', 'hal-india.co.in',
  'powergrid.in', 'nhpcindia.com', 'railtel.in', 'rrcer.org', 'rrcnr.org',
  'rrc-wr.com', 'rrcmas.in', 'rrcser.in', 'rrcjaipur.in', 'rrcpryj.org', 'rrchubli.in'
];

export function isOfficialHost(hostname) {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return host.endsWith('.gov.in') || host.endsWith('.nic.in') ||
    host.endsWith('.ac.in') || host.endsWith('.edu.in') || host.endsWith('.res.in') ||
    APPROVED_ORGANISATION_HOSTS.some(base => host === base || host.endsWith('.' + base));
}

export function isAllowedHost(hostname) {
  const host = hostname.toLowerCase();
  return isOfficialHost(host) || ['www.freejobalert.com', 'freejobalert.com',
    'www.indgovtjobs.in', 'indgovtjobs.in',
    'www.govtjobguru.in', 'govtjobguru.in'].includes(host);
}
