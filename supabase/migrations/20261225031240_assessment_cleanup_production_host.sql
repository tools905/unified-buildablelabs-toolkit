-- The shared Vault URL still points at the original deployment. Only the
-- Mumbai host serves the candidate database. Leave every other job and
-- the shared Vault settings alone. This migration does not run the job.
select cron.alter_job(
  job_id := jobid,
  command := $job$
    select net.http_post(
      url := 'https://unified-buildablelabs-toolkit-mu.vercel.app/teams/api/cron/assessment-cleanup',
      headers := jsonb_build_object('Content-Type','application/json','Authorization','Bearer ' || decrypted_secret),
      body := '{}'::jsonb, timeout_milliseconds := 30000
    ) as request_id from vault.decrypted_secrets where name='toolkit_cron_secret'
    limit 1;
  $job$
)
from cron.job
where jobname = 'toolkit-assessment-retention';
