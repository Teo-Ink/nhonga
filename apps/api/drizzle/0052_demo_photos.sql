-- SITE-01: four demo photos showed something else than the listing (a saddle for
-- a handbag, a poster for a fridge). Only the demo catalogue has these addresses:
-- where it was never loaded (production) nothing matches and nothing changes.
UPDATE "product_image" SET "s3_key" = 'https://live.staticflickr.com/65535/51330638681_1e5642f21a_b.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/130/411317929_1a62e5343d_b.jpg';
UPDATE "product_image" SET "s3_key" = 'https://live.staticflickr.com/7106/6862198794_b860d26b32_b.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/3789/10312224554_1ceeca6906_b.jpg';
UPDATE "product_image" SET "s3_key" = 'https://live.staticflickr.com/4709/40456273501_9dbba3d64a_b.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/3558/3584418290_202ab5f954_b.jpg';
UPDATE "product_image" SET "s3_key" = 'https://live.staticflickr.com/65535/53097411519_42d7b84168_b.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/1/536241_9a2aa38767_b.jpg';
