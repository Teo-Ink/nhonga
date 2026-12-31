-- SITE-01, second batch: four more demo photos that showed something else than
-- the listing. Only the demo catalogue has these addresses: where it was never
-- loaded (production) nothing matches and nothing changes.
UPDATE "product_image" SET "s3_key" = 'https://live.staticflickr.com/65535/52749995363_13226a29b3_b.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/8031/7937955100_20426c348c_b.jpg';
UPDATE "product_image" SET "s3_key" = 'https://live.staticflickr.com/65535/25935604587_c35f955ff8_b.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/4131/4972591434_24ed4eae0c_b.jpg';
UPDATE "product_image" SET "s3_key" = 'https://live.staticflickr.com/8298/7813212954_1cf99a57f9_b.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/7413/27254488060_a4c93c8e25_b.jpg';
UPDATE "product_image" SET "s3_key" = 'https://live.staticflickr.com/8163/7444974574_a312f481a2_b.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/8454/7993768362_324ae52f7e_b.jpg';
