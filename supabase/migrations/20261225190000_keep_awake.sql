-- The server goes to sleep when nobody uses the tool, and the next person waits about 1.5 seconds
-- longer while it wakes. One visit to the front page every 5 minutes keeps it awake. A signed-out
-- visit there runs both parts a signed-in page needs (the sign-in check in proxy.ts and the page
-- server), reads no data and sends nothing, so it carries no secret.
-- To switch it off: select cron.unschedule('toolkit-keep-awake');
select cron.schedule('toolkit-keep-awake', '*/5 * * * *', $job$
  select net.http_get(
    url := 'https://unified-buildablelabs-toolkit-mu.vercel.app/teams',
    headers := '{"User-Agent": "team-connect-keep-awake"}'::jsonb,
    timeout_milliseconds := 15000
  ) as request_id;
$job$);
