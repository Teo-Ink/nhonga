-- SITE-01, third batch: the smartphone and the capulana of the demo catalogue,
-- and the owner's «[TESTE] Capulana» and «[TESTE] Perfume de bolso». Demo data only.
UPDATE "product_image" SET "s3_key" = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/fb/20251110_180850_Samsung_Galaxy_A13_Front.jpg/1280px-20251110_180850_Samsung_Galaxy_A13_Front.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/671/21135682726_f8f6da6372_b.jpg';
UPDATE "product_image" SET "s3_key" = 'https://upload.wikimedia.org/wikipedia/commons/1/1e/African_print_material_shop.jpg' WHERE "s3_key" = 'https://live.staticflickr.com/2680/4277873044_9680cb5df3_b.jpg';
UPDATE "product_image" SET "s3_key" = 'https://upload.wikimedia.org/wikipedia/commons/1/1e/African_print_material_shop.jpg', "width" = 810, "height" = 1080 WHERE "s3_key" LIKE '/ph?%' AND "product_id" IN (SELECT "id" FROM "product" WHERE "title_pt" = '[TESTE] Capulana');
UPDATE "product_image" SET "s3_key" = 'https://upload.wikimedia.org/wikipedia/commons/6/67/Perfume%2C_knights_tale.jpg', "width" = 1200, "height" = 1600 WHERE "s3_key" LIKE '/ph?%' AND "product_id" IN (SELECT "id" FROM "product" WHERE "title_pt" = '[TESTE] Perfume de bolso');
