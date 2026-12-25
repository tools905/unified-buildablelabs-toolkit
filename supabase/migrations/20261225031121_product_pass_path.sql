-- The toolkit is served under /teams. Allow the Vault base URL to include
-- that path or end at the host. Only update the Product Pass job.
select cron.schedule('toolkit-product-pass', '30 3,4 * * *', $job$
  select public.invoke_toolkit_cron(
    case when right(rtrim(decrypted_secret, '/'), 6) = '/teams'
      then '/api/cron/product-pass'
      else '/teams/api/cron/product-pass'
    end
  ) from vault.decrypted_secrets where name = 'toolkit_app_url';
$job$);
