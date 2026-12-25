-- The live website rewrites /teams to the -mu origin. The legacy deployment
-- uses a different database. Keep this override local to Product Pass and
-- leave the shared Vault URL and other jobs alone. Preserve custom hosts.
select cron.schedule('toolkit-product-pass', '30 3,4 * * *', $job$
  select case
    when rtrim(base.decrypted_secret, '/') = 'https://unified-buildablelabs-toolkit.vercel.app'
    then (
      select net.http_post(
        url := 'https://unified-buildablelabs-toolkit-mu.vercel.app/teams/api/cron/product-pass',
        headers := jsonb_build_object('Authorization', 'Bearer ' || decrypted_secret, 'Content-Type', 'application/json'),
        body := '{}'::jsonb,
        timeout_milliseconds := 30000
      ) as request_id from vault.decrypted_secrets where name = 'toolkit_cron_secret'
    )
    else public.invoke_toolkit_cron(
      case when right(rtrim(base.decrypted_secret, '/'), 6) = '/teams'
        then '/api/cron/product-pass'
        else '/teams/api/cron/product-pass'
      end
    )
  end as request_id
  from vault.decrypted_secrets base where base.name = 'toolkit_app_url';
$job$);
