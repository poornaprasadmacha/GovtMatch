import { getCachedPublicJobs } from '../../../_shared/dataCache.js';
import { jsonResponse } from '../../../_shared/security.js';
import { requireAuth } from '../../../_shared/authMiddleware.js';
import { executeDbAction } from '../../../_shared/database.js';
import { evaluateCandidateForJob } from '../../../_shared/eligibility.js';

export async function onRequestGet({ request, env, params }) {
  const auth = await requireAuth(request, env);
  if (auth.errorResponse) return auth.errorResponse;

  const [jobRes, profRes] = await Promise.all([
    executeDbAction(env, 'getJobDetails', { job_id: params.id }),
    executeDbAction(env, 'getUserFullProfile', {}, auth.actor),
  ]);

  if (jobRes?.data?.publication_status !== 'PUBLISHED') return jsonResponse({error:'NOT_FOUND', message:'Job unavailable.'}, 404);
  const job = jobRes.data;
  const bundle = profRes.data;
  const isPremium = Boolean(auth.actor.is_premium || bundle?.subscription?.is_active);

  const evalRes = evaluateCandidateForJob({
    userId: auth.actor.user_id,
    profile: bundle?.profile || {},
    qualifications: bundle?.qualifications || [],
    experience: bundle?.experience || [],
    certifications: bundle?.certifications || [],
    job,
    eligibilityRules: job.eligibility_rules || [],
    ageRelaxations: job.age_relaxations || [],
  });

  if(new URL(request.url).searchParams.get('siblings')==='1' && job.notification_id) {
    const listing=await getCachedPublicJobs(env,request.url).catch(()=>({data:[]}));
    evalRes.siblings=(listing.data||[]).filter(j=>j.notification_id===job.notification_id && j.publication_status==='PUBLISHED')
      .map(j=>({slug:j.slug,status:j.job_id===job.job_id?evalRes.overall_status:evaluateCandidateForJob({
        job:j,profile:bundle?.profile||{},qualifications:bundle?.qualifications||[],experience:bundle?.experience||[],
        certifications:bundle?.certifications||[],eligibilityRules:j.eligibility_rules||[],ageRelaxations:j.age_relaxations||[]
      }).overall_status}));
  }
  if (!isPremium) {
    return jsonResponse({
      data: {
        job_id: job.job_id,
        overall_status: evalRes.overall_status,
        stream_matches: evalRes.stream_matches,
        unlock_questions: evalRes.unlock_questions || [],
        stage2_relevance_score: evalRes.stage2_relevance_score || 0,
        siblings:evalRes.siblings, posts: evalRes.posts, selected_post: evalRes.selected_post,
        preview_only: true,
        message: 'Upgrade to GovtMatch Premium (₹49/year) for full condition-by-condition eligibility explanations.',
      },
    }, 200, { 'Cache-Control': 'private, no-store' });
  }

  return jsonResponse({ data: evalRes }, 200, { 'Cache-Control': 'private, no-store' });
}
