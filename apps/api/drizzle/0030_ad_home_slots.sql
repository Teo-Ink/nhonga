-- ADS-02: two more ad slots on the home page: the thin strip above everything
-- ('topstrip') and the large picture card beside the categories ('homecard').
ALTER TABLE "ad_campaign" DROP CONSTRAINT IF EXISTS "ad_campaign_placement_check";
ALTER TABLE "ad_campaign" ADD CONSTRAINT "ad_campaign_placement_check"
  CHECK ("placement" in ('leaderboard','mpu','inline','topstrip','homecard'));
