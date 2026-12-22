// Keep the visibility rule identical for detail pages, directories and sitemaps.
export const publicUpdates = `SELECT u.update_id,u.notification_id,u.job_id,u.update_type,u.update_title,
  u.description,u.official_url,u.effective_date,u.published_at,u.slug,u.seo_title,u.meta_description,u.indexable,
  j.slug AS job_slug,j.job_title,j.updated_at AS job_updated
  FROM job_updates u
  LEFT JOIN job_posts j ON j.job_id=u.job_id
  LEFT JOIN notifications n ON n.notification_id=COALESCE(NULLIF(u.notification_id,''),j.notification_id)
  WHERE u.published_at<>'' AND u.slug<>''
    AND (u.job_id='' OR j.publication_status='PUBLISHED')
    AND (COALESCE(NULLIF(u.notification_id,''),j.notification_id,'')='' OR n.publication_status='PUBLISHED')`;
