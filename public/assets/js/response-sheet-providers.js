export const DIGIALM_HOSTS = Object.freeze(['cdn.digialm.com', 'ssc.digialm.com', 'rrb.digialm.com']);

export function isDigiAlmSheetUrl(url) {
  return url.protocol === 'https:' && DIGIALM_HOSTS.includes(url.hostname) &&
    !url.username && !url.password && !url.port &&
    /^\/+per\/g\d+\/pub\/\d+\/touchstone\/AssessmentQPHTMLMode1\//i.test(url.pathname);
}

export function isDigiAlmImageUrl(url) {
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  // DigiAlm also serves organisation banners from this public image directory.
  if (url.hostname === 'www.digialm.com') {
    return !url.search && /^\/EForms\/images\/onlineAppForm\/form\d+\/banner\.(?:jpe?g|png|webp|gif)$/i.test(url.pathname);
  }
  return DIGIALM_HOSTS.includes(url.hostname) && /^\/+per\/g\d+\/pub\/\d+\//i.test(url.pathname);
}
